import { SuccessTest, SuccessTestData } from '@/module/tests/SuccessTest';
import { RiggingTestDataFlow } from '@/module/tests/flows/RiggingTestDataFlow';
import { ActiveSensorLockFlow } from '@/module/flows/ActiveSensorLockFlow';
import { SR5Actor } from '@/module/actor/SR5Actor';
import { ActionRollType } from '@/module/types/item/Action';
import { SR5Item } from '@/module/item/SR5Item';

/**
 * Applies the rules for vehicles to tests. The rules of one hook run in the order they're listed in.
 */
export const RiggingHooks = {
    registerHooks: () => {
        Hooks.on('sr5_testPrepareBaseValues', RiggingHooks.onTestPrepareBaseValues);
        Hooks.on('sr5_beforePrepareTestDataWithAction', RiggingHooks.onBeforePrepareTestDataWithAction);
        Hooks.on('sr5_afterPrepareTestDataWithAction', RiggingHooks.onAfterPrepareTestDataWithAction);
    },

    onTestPrepareBaseValues: (test: SuccessTest) => {
        // Every other limit modifier applies to the limit of passive targeting.
        RiggingTestDataFlow.addPassiveTargetingLimit(test);
        RiggingTestDataFlow.addSignatureModifier(test);
        RiggingTestDataFlow.addControlRigModifier(test);
        RiggingTestDataFlow.addRealityModifier(test);
        RiggingTestDataFlow.addEvasionAutosoftModifier(test);
        RiggingTestDataFlow.addMatrixModifier(test);
        RiggingTestDataFlow.addVehicleHandlingDamageModifier(test);
        ActiveSensorLockFlow.applySensorLockDefensePenalty(test);
    },

    onBeforePrepareTestDataWithAction: (
        action: ActionRollType, document?: SR5Item | SR5Actor, againstData?: SuccessTestData
    ) => {
        RiggingTestDataFlow.replacePhysicalAttributesForMentalDriver(action, document);
        RiggingTestDataFlow.limitDefenseAgainstRamming(action, document, againstData);
        RiggingTestDataFlow.replaceDefenseForAutopilot(action, document, againstData);
        RiggingTestDataFlow.replaceWeaponSkillForVehicle(action, document);
    },

    onAfterPrepareTestDataWithAction: (
        data: SuccessTestData, action: ActionRollType, document?: SR5Item | SR5Actor
    ) => {
        RiggingTestDataFlow.warnAboutMissingTargetingAutosoft(data, action, document);
    },
};
