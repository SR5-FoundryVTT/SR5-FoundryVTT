import type { OpposedTest } from '@/module/tests/OpposedTest';
import { SuccessTest, SuccessTestData } from '@/module/tests/SuccessTest';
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
     * Weapons on a vehicle are fired with Gunnery, whatever skill they need in someone's hands. SR5#183 'Gunnery'
     */
    replaceWeaponSkillForVehicle: (action: ActionRollType, document?: SR5Actor | SR5Item) => {
        const actor = document instanceof SR5Actor ? document : document?.actorOwner;
        if (!actor?.isType('vehicle') || !['RangedAttackTest', 'ThrownAttackTest'].includes(action.test)) return;

        action.skill = 'gunnery';
    },

    /**
     * Drones can't attack untrained, they need a Targeting autosoft for their weapon. SR5#183 'Gunnery'
     */
    warnAboutMissingTargetingAutosoft: (data: SuccessTestData, action: ActionRollType, document?: SR5Actor | SR5Item) => {
        if (!['RangedAttackTest', 'ThrownAttackTest', 'MeleeAttackTest'].includes(action.test)) return;
        const drone = document instanceof SR5Actor ? document.asType('vehicle') : undefined;
        if (drone?.system.controlMode !== 'autopilot') return;

        const rollData = drone.getRollData({ action, testData: data, copySystem: true });
        if (drone.getSkill(action.skill, { rollData })?.value) return;

        ui.notifications?.warn('SR5.Warnings.DroneNeedsTargetingAutosoft', { localize: true });
    },

    /**
     * Let a vehicle on autopilot defend itself with Pilot instead of Reaction + Intuition.
     */
    replaceDefenseForAutopilot: (action: ActionRollType, document?: SR5Actor | SR5Item, againstData?: SuccessTestData) => {
        if (!againstData || action.skill || action.attribute !== 'reaction' || action.attribute2 !== 'intuition') return;
        const vehicle = document instanceof SR5Actor ? document.asType('vehicle') : undefined;
        if (vehicle?.system.controlMode !== 'autopilot') return;

        RiggingRules.applyResolvedAction(action, RiggingRules.AutopilotDefense);
    },

    /**
     * Drivers evade a ramming vehicle with their own vehicle, so its Handling limits them. SR5#203 'Ramming'
     */
    limitDefenseAgainstRamming: (action: ActionRollType, document?: SR5Actor | SR5Item, againstData?: SuccessTestData) => {
        if (againstData?.type !== 'RammingTest') return;
        if (!(document instanceof SR5Actor) || !document.isType('vehicle')) return;

        action.limit.attribute = 'handling';
    },

    /**
     * Evasion is the autosoft a vehicle on autopilot defends itself with.
     */
    addEvasionAutosoftModifier: (test: SuccessTest) => {
        const vehicle = test.actor?.asType('vehicle');
        if (!vehicle || !(test.opposing || test.type === 'EvadeDetectionTest')) return;
        if (!RiggingRules.isAutopilotDefense(test.data.action)) return;

        const evasion = RiggingRules.getEffectiveAutosoft(vehicle, 'evasion');
        if (evasion.rating <= 0) return;

        const label = evasion.name || game.i18n.localize('SR5.AutosoftTypes.Evasion');
        ModifiableValue.addUnique(test.data.pool, label, evasion.rating);
        ModifiableValue.calcTotal(test.data.pool);
    },

    /**
     * With passive targeting the Sensor of a vehicle replaces the Accuracy of its weapon. SR5#184 'Passive Targeting'
     */
    addPassiveTargetingLimit: (test: SuccessTest) => {
        const vehicle = test.actor?.asType('vehicle');
        if (!vehicle || !('passiveTargeting' in test.data)) return;

        const sensor = test.data.passiveTargeting ? vehicle.system.vehicle_stats.sensor.value : 0;
        ModifiableValue.setUnique(test.data.limit, 'SR5.Rigger.PassiveTargeting', sensor, { type: 'override', priority: 0 });
        ModifiableValue.calcTotal(test.data.limit, { min: 0 });
    },

    /**
     * The signature of a target changes the dice of the sensors that look for it. SR5#184 'Signature Table'
     */
    addSignatureModifier: (test: SuccessTest) => {
        let target: SR5Actor | null | undefined;
        if (test.type === 'OpposedEvadeDetectionTest') {
            target = (test as OpposedTest).against.actor;
        } else if (test.data.action.opposed.test === 'OpposedActiveSensorLockTest' || 'passiveTargeting' in test.data) {
            const isSensorUsed = !('passiveTargeting' in test.data) || !!test.data.passiveTargeting;
            const document = isSensorUsed && test.targets.length === 1 ? test.targets[0] : undefined;
            target = document instanceof TokenDocument ? document.actor : undefined;
        } else {
            return;
        }

        ModifiableValue.setUnique(test.data.pool, 'SR5.Rigger.Signature', target ? RiggingRules.getSignatureModifier(target) : 0);
        ModifiableValue.calcTotal(test.data.pool, { min: 0 });
    },

    /**
     * The terrain a vehicle is in raises the threshold of its Vehicle Tests, but not those against somebody else's hits.
     */
    addTerrainModifier: (test: SuccessTest) => {
        const vehicle = test.actor?.asType('vehicle');
        if (!vehicle || test.opposed || test.opposing || !RiggingRules.isPilotSkill(test.data.action.skill)) return;

        ModifiableValue.setUnique(test.data.threshold, 'SR5.Vehicle.Terrain', RiggingRules.TerrainModifiers[vehicle.system.terrain]);
        ModifiableValue.calcTotal(test.data.threshold, { min: 0 });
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

