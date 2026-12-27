import { SuccessTest } from '@/module/tests/SuccessTest';
import { RiggingRules } from '@/module/rules/RiggingRules';
import { MatrixTestDataFlow } from '@/module/tests/flows/MatrixTestDataFlow';
import { ModifiableValue } from '@/module/mods/ModifiableValue';
import { AttributeRules } from '@/module/rules/AttributeRules';
import { SR5Actor } from '@/module/actor/SR5Actor';
import { SR5Item } from '@/module/item/SR5Item';
import { ActionRollType } from '@/module/types/item/Action';
import { MonitorRules } from '@/module/rules/MonitorRules';

export const RiggingTestDataFlow = {

    /**
     * Add modifiers to test for having a control rig
     * - mainly defined on SR5 pg266, more explained on SR5 pg 452
     * @param test
     */
    addControlRigModifier: (test: SuccessTest) => {
        const vehicle = test.actor?.asType('vehicle');
        if (!vehicle?.isControlledByDriver('rigger')) return;
        const driver = vehicle.getVehicleDriver();
        if (!driver) return;
        const rating = driver.getControlRigRating();
        // if the rating is greater than 0 and a limit is already in place, add the control rig
        if (rating > 0 && test.data.limit.value > 0) {
            // add the control rig rating as a limit bonus to tests
            ModifiableValue.addUnique(test.data.limit, game.i18n.localize('SR5.ControlRig'), rating);
            ModifiableValue.calcTotal(test.data.limit);
            // SR5 pg 452 says you add the control rig rating to vehicle tests
            ModifiableValue.addUnique(test.data.pool, game.i18n.localize('SR5.ControlRig'), rating);
            ModifiableValue.calcTotal(test.data.pool);
        }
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
        if (test.data.limit.value <= 0) return;

        const { modifiers, track } = vehicle.system;

        if (track.physical.disabled) return;

        const woundBoxesThreshold = MonitorRules.woundModifierBoxesThreshold(modifiers.wound_tolerance);
        const wounds = MonitorRules.wounds(track.physical.value, woundBoxesThreshold, modifiers.pain_tolerance_physical);
        const woundModifier = Math.max(1 - test.data.limit.value, MonitorRules.woundModifier(wounds));

        ModifiableValue.setUnique(test.data.limit, 'SR5.Vehicle.DamagedVehicle', woundModifier);
    },

    /**
     * Replace the attributes used in an action to use the Mental attribute equivalent
     * - this test verifies the actor in the roll is a vehicle being controlled remote or rigger
     * @param action
     * @param document
     */
    replacePhysicalAttributesForMentalDriver: (action: ActionRollType, document?: SR5Actor|SR5Item) => {
        if (!document) return;
        const actor = document instanceof SR5Actor ? document : document.actorOwner;
        if (!actor?.isControlledByDriver('rigger', 'remote')) return;
        AttributeRules.replacePhysicalAttributesWithMentalAttributes(action);
    },
}
