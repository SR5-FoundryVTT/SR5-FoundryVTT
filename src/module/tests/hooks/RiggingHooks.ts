import { SuccessTest, SuccessTestData } from '@/module/tests/SuccessTest';
import { RiggingTestDataFlow } from '@/module/tests/flows/RiggingTestDataFlow';
import { ActiveSensorLockFlow } from '@/module/flows/ActiveSensorLockFlow';
import { SR5Actor } from '@/module/actor/SR5Actor';
import { ActionRollType } from '@/module/types/item/Action';
import { SR5Item } from '@/module/item/SR5Item';
import { VehicleSkillFlow } from '@/module/actor/flows/VehicleSkillFlow';

export const RiggingHooks = {
    registerHooks: () => {
        // Every other limit modifier applies to the limit of passive targeting.
        Hooks.on('sr5_testPrepareBaseValues', RiggingHooks.onTestPrepareBaseValues_AddSensorTargeting.bind(this));
        Hooks.on('sr5_testPrepareBaseValues', RiggingHooks.onTestPrepareBaseValues_AddControlRigModifier.bind(this));
        Hooks.on('sr5_testPrepareBaseValues', RiggingHooks.onTestPrepareBaseValues_AddRealityModifier.bind(this));
        Hooks.on('sr5_testPrepareBaseValues', RiggingHooks.onTestPrepareBaseValues_AddEvasionAutosoft.bind(this));
        Hooks.on('sr5_testPrepareBaseValues', RiggingHooks.onTestPrepareBaseValues_AddMatrixModifier.bind(this));
        Hooks.on('sr5_testPrepareBaseValues', RiggingHooks.onTestPrepareBaseValues_AddVehicleHandlingDamageModifier.bind(this));
        Hooks.on('sr5_testPrepareBaseValues', RiggingHooks.onTestPrepareBaseValues_ApplySensorLockPenalty.bind(this));
        Hooks.on('sr5_beforePrepareTestDataWithAction', RiggingHooks.onBeforePrepareTestDataWithAction_ReplaceAttributesForMental.bind(this));
        Hooks.on('sr5_beforePrepareTestDataWithAction', RiggingHooks.onBeforePrepareTestDataWithAction_LimitDefenseAgainstRamming.bind(this));
        Hooks.on('sr5_beforePrepareTestDataWithAction', RiggingHooks.onBeforePrepareTestDataWithAction_ReplaceDefenseForAutopilot.bind(this));
        Hooks.on('sr5_beforePrepareTestDataWithAction', RiggingHooks.onBeforePrepareTestDataWithAction_ReplaceWeaponSkill.bind(this));
        Hooks.on('sr5_afterPrepareTestDataWithAction', RiggingHooks.onAfterPrepareTestDataWithAction_WarnAboutAutosoft.bind(this));

        Hooks.on('updateActor', actor => { VehicleSkillFlow.refreshSheets(actor); });
        for (const hook of ['createItem', 'updateItem', 'deleteItem'] as const) {
            Hooks.on(hook, (item: SR5Item) => { VehicleSkillFlow.refreshSheets(item.actorOwner); });
        }
    },

    onTestPrepareBaseValues_AddSensorTargeting: (test: SuccessTest) => {
        RiggingTestDataFlow.addPassiveTargetingLimit(test);
        RiggingTestDataFlow.addSignatureModifier(test);
    },

    onTestPrepareBaseValues_AddControlRigModifier: (test: SuccessTest) => {
        RiggingTestDataFlow.addControlRigModifier(test);
    },

    onTestPrepareBaseValues_AddRealityModifier: (test: SuccessTest) => {
        RiggingTestDataFlow.addRealityModifier(test);
    },

    onTestPrepareBaseValues_AddEvasionAutosoft: (test: SuccessTest) => {
        RiggingTestDataFlow.addEvasionAutosoftModifier(test);
    },

    onTestPrepareBaseValues_AddMatrixModifier: (test: SuccessTest) => {
        RiggingTestDataFlow.addMatrixModifier(test);
    },

    onTestPrepareBaseValues_AddVehicleHandlingDamageModifier: (test: SuccessTest) => {
        RiggingTestDataFlow.addVehicleHandlingDamageModifier(test);
    },

    onTestPrepareBaseValues_ApplySensorLockPenalty: (test: SuccessTest) => {
        ActiveSensorLockFlow.applySensorLockDefensePenalty(test);
    },

    onBeforePrepareTestDataWithAction_ReplaceAttributesForMental: (action: ActionRollType, document: SR5Item|SR5Actor) => {
        RiggingTestDataFlow.replacePhysicalAttributesForMentalDriver(action, document);
    },

    onBeforePrepareTestDataWithAction_LimitDefenseAgainstRamming: (
        action: ActionRollType, document: SR5Item | SR5Actor, againstData?: SuccessTestData
    ) => {
        RiggingTestDataFlow.limitDefenseAgainstRamming(action, document, againstData);
    },

    onBeforePrepareTestDataWithAction_ReplaceDefenseForAutopilot: (
        action: ActionRollType, document: SR5Item | SR5Actor, againstData?: SuccessTestData
    ) => {
        RiggingTestDataFlow.replaceDefenseForAutopilot(action, document, againstData);
    },

    onBeforePrepareTestDataWithAction_ReplaceWeaponSkill: (action: ActionRollType, document: SR5Item | SR5Actor) => {
        RiggingTestDataFlow.replaceWeaponSkillForVehicle(action, document);
    },

    onAfterPrepareTestDataWithAction_WarnAboutAutosoft: (
        data: SuccessTestData, action: ActionRollType, document: SR5Item | SR5Actor
    ) => {
        RiggingTestDataFlow.warnAboutMissingTargetingAutosoft(data, action, document);
    },

}
