import { SuccessTest } from '@/module/tests/SuccessTest';
import { RiggingRules } from '@/module/rules/RiggingRules';
import { MatrixTestDataFlow } from '@/module/tests/flows/MatrixTestDataFlow';
import { ModifiableValue } from '@/module/mods/ModifiableValue';
import { AttributeRules } from '@/module/rules/AttributeRules';
import { SR5Actor } from '@/module/actor/SR5Actor';
import { SR5Item } from '@/module/item/SR5Item';
import { ActionRollType } from '@/module/types/item/Action';
import { MonitorRules } from '@/module/rules/MonitorRules';
import { ValueFieldType } from '@/module/types/template/Base';

/** Calculate a value as if it didn't have one of its changes. */
const totalWithout = (field: ValueFieldType, name: string) => {
    const copy = foundry.utils.deepClone(field);
    ModifiableValue.remove(copy, name);
    return ModifiableValue.calcTotal(copy, { min: 0 });
};

export const RiggingTestDataFlow = {

    /**
     * Apply Evasion autosoft rating to autonomous drone defense / sensor lock defense tests.
     * SR5 Core p. 269, p. 270 / Rigger 5.0 p. 127
     */
    addEvasionAutosoftModifier: (test: SuccessTest) => {
        const vehicle = test.actor?.asType('vehicle');
        if (!vehicle || vehicle.system.controlMode !== 'autopilot') return;

        const isSensorLockDefense = test.type === 'OpposedActiveSensorLockTest';
        const isOpposedVehicle = test.type === 'OpposedVehicleTest';
        const hasDefenseCategory = test.hasTestCategory('defense') || test.testCategories?.includes('defense');
        const isHandlingDefense = hasDefenseCategory && test.data.action?.limit?.attribute === 'handling';
        const isFullDefense = hasDefenseCategory && (test.data as any).activeDefense === 'full_defense';
        const isGeneralDefense = hasDefenseCategory && !test.data.action?.skill;

        if (!isSensorLockDefense && !isOpposedVehicle && !isHandlingDefense && !isFullDefense && !isGeneralDefense) return;

        const evasion = RiggingRules.getEffectiveAutosoft(vehicle, 'evasion');
        if (evasion.rating <= 0) return;

        if (!isSensorLockDefense && !isFullDefense && test.data.action?.skill) {
            const existingSkillRating = vehicle.findActiveSkill(test.data.action.skill)?.value || 0;
            if (existingSkillRating >= evasion.rating) return;
        }

        const label = evasion.name || game.i18n.localize('SR5.AutosoftTypes.Evasion');
        ModifiableValue.addUnique(test.data.pool, label, evasion.rating);
        ModifiableValue.calcTotal(test.data.pool);
    },

    /**
     * Apply the control rig of a rigger who is jumped in. SR5#452 'Control Rig'
     */
    addControlRigModifier: (test: SuccessTest) => {
        const vehicle = test.actor?.asType('vehicle');
        if (!vehicle?.isControlledByDriver('rigger')) return;
        const rating = vehicle.getVehicleDriver()?.getControlRigRating() ?? 0;
        if (rating <= 0) return;

        const { action, limit, pool, threshold } = test.data;

        // Every limit of the vehicle is higher, SR5#266 'Rigging and Limits'.
        if (limit.value > 0) {
            ModifiableValue.addUnique(limit, 'SR5.ControlRig', rating);
            ModifiableValue.calcTotal(limit);
        }

        // Only vehicle skills get more dice.
        if (RiggingRules.isVehicleSkill(action.skill)) {
            ModifiableValue.addUnique(pool, 'SR5.ControlRig', rating);
            ModifiableValue.calcTotal(pool);
        }

        // Vehicle Tests have a lower threshold, with a minimum of 1. The threshold of an opposing test are hits.
        if (RiggingRules.isPilotSkill(action.skill) && !test.opposing) {
            const reduction = Math.min(rating, totalWithout(threshold, 'SR5.ControlRig') - 1);
            ModifiableValue.setUnique(threshold, 'SR5.ControlRig', -Math.max(reduction, 0));
            ModifiableValue.calcTotal(threshold, { min: 0 });
        }
    },

    /**
     * Driving with the help of augmented or virtual reality raises the limit. SR5#201 'Piloting using AR/VR'
     */
    addRealityModifier: (test: SuccessTest) => {
        const vehicle = test.actor?.asType('vehicle');
        if (!vehicle?.isControlledByDriver('remote', 'rigger')) return;

        const { action, limit } = test.data;
        if (!['handling', 'speed'].includes(action.limit.attribute) || limit.value <= 0) return;

        // Riggers who are jumped in are always in virtual reality.
        const isInVR = vehicle.isControlledByDriver('rigger') || vehicle.getVehicleDriver()?.isUsingVR;
        ModifiableValue.setUnique(limit, 'SR5.Rigger.VirtualReality', isInVR ? 2 : 0);
        ModifiableValue.setUnique(limit, 'SR5.Rigger.AugmentedReality', isInVR ? 0 : 1);
        ModifiableValue.calcTotal(limit);
    },

    /**
     * Add Matrix Modifiers to a test that is being done by a Rigger in a Vehicle (Jumped In)
     * @param test
     */
    addMatrixModifier: (test: SuccessTest) => {
        const vehicle = test.actor?.asType('vehicle');
        if (!vehicle?.isControlledByDriver('rigger')) return;
        const driver = vehicle.getVehicleDriver();
        if (!driver) return;
        if (RiggingRules.isConsideredMatrixAction(test.data)) {
            const pool = new ModifiableValue(test.data.pool);
            MatrixTestDataFlow.addMatrixModifiersToPool(driver, pool, true, false, RiggingRules.hotSimModifier());
        }
    },

    /**
     * Apply vehicle damage penalties to handling-based limits on roll data only.
     */
    addVehicleHandlingDamageModifier: (test: SuccessTest) => {
        const vehicle = test.actor?.asType('vehicle');
        if (!vehicle) return;
        if (test.data.action.limit.attribute !== 'handling') return;
        // A test is calculated more than once, so its limit can already contain this penalty.
        const limit = totalWithout(test.data.limit, 'SR5.Vehicle.DamagedVehicle');
        if (limit <= 0) return;

        const { modifiers, track } = vehicle.system;

        if (track.physical.disabled) return;

        const woundBoxesThreshold = MonitorRules.woundModifierBoxesThreshold(modifiers.wound_tolerance);
        const wounds = MonitorRules.wounds(track.physical.value, woundBoxesThreshold, modifiers.pain_tolerance_physical);
        const woundModifier = Math.max(1 - limit, MonitorRules.woundModifier(wounds));

        ModifiableValue.setUnique(test.data.limit, 'SR5.Vehicle.DamagedVehicle', woundModifier);
    },

    /**
     * Replace physical attributes with mental attributes for rigger/remote driver
     */
    replacePhysicalAttributesForMentalDriver: (action: ActionRollType, document?: SR5Actor|SR5Item) => {
        if (!document) return;
        const actor = document instanceof SR5Actor ? document : document.actorOwner;
        if (!actor?.isControlledByDriver('rigger', 'remote')) return;
        AttributeRules.replacePhysicalAttributesWithMentalAttributes(action);
    }
}

