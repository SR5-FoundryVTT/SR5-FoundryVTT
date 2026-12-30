import { Migrators } from './Migrators.spec';
import { shadowrunCombat } from './sr5.Combat.spec';
import { shadowrunDamage } from './sr5.Damage.spec';
import { shadowrunTestValueResolution } from './sr5.TestValueResolution.spec';
import { shadowrunMarks } from './sr5.Marks.spec';
import { shadowrunRolling } from './sr5.SR5Roll.spec';
import { shadowrunSR5RangedWeaponRules } from './sr5.RangedWeapon.spec';
import { regionsTesting } from './Regions.spec';
import { shadowrunAttackTesting } from './sr5.AttackTests.spec';
import { shadowrunRulesModifiers } from './sr5.Modifiers.spec';
import { shadowrunSR5Item } from './sr5.SR5Item.spec';
import { shadowrunAoeFlow } from './sr5.AoeFlow.spec';
import { shadowrunMatrix } from './sr5.Matrix.spec';
import { shadowrunMatrixOpposedDeviceDialog } from './sr5.MatrixOpposedDeviceDialog.spec';
import { shadowrunSR5CharacterDataPrep } from './sr5.CharacterDataPrep.spec';
import { shadowrunSR5SpiritDataPrep } from './sr5.SpiritDataPrep.spec';
import { shadowrunSR5SpriteDataPrep } from './sr5.SpriteDataPrep.spec';
import { shadowrunSR5ICDataPrep } from './sr5.ICDataPrep.spec';
import { shadowrunSR5VehicleDataPrep } from './sr5.VehicleDataPrep.spec';
import { shadowrunSR5ActiveEffect } from './sr5.ActiveEffect.spec';
import { shadowrunDynamicValueEvaluator } from './sr5.DynamicValueEvaluator.spec';
import { shadowrunEffectDuration } from './sr5.EffectDuration.spec';
import { shadowrunFoundryRendering } from './sr5.FoundryRendering.spec';
import { shadowrunExtendedTests } from './sr5.ExtendedTest.spec';
import { shadowrunTesting } from './sr5.Testing.spec';
import { shadowrunEdgeReroll } from './sr5.EdgeReroll.spec';
import { shadowrunInventoryFlow } from './sr5.Inventory.spec';
import { weaponParserBaseTesting } from './sr5.WeaponParser.spec';
import { spiritParserTesting } from './sr5.SpiritParser.spec';
import { complexFormParserTesting } from './sr5.ComplexFormParser.spec';
import { itemImportTesting } from './sr5.ItemImport.spec';
import { characterImporterTesting } from './actorImport/sr5.CharacterImporter.spec';
import { spiritImporterTesting } from './actorImport/sr5.SpiritImporter.spec';
import { actorItemParsersTesting } from './actorImport/sr5.ActorItemParsers.spec';
import { spriteImporterTesting } from './actorImport/sr5.SpriteImporter.spec';
import { shadowrunSR5ItemDataPrep } from './sr5.ItemDataPrep.spec';
import { shadowrunMatrixTesting } from './sr5.MatrixTesting.spec';
import { shadowrunDriver } from './sr5.Driver.spec';
import { shadowrunInitiative } from './sr5.Initiative.spec';
import { shadowrunTeamwork } from './sr5.Teamwork.spec';
import { shadowrunNPC } from './sr5.NPC.spec';
import { itemSkillTesting } from './ItemSkill.spec';
import { itemImportValuesTesting } from './sr5.ItemImportValues.spec';
import { shadowrunOpposedCompileSpriteTesting } from './sr5.OpposedCompileSprite.spec';
import { shadowrunOpposedCallInMessageActionTesting } from './sr5.OpposedCallInMessageAction.spec';
import { actorArmorFlowTesting } from './sr5.ActorArmorFlow.spec';
import { shadowrunDiceSoNiceTesting } from './sr5.DiceSoNice.spec';
import { scatterRulesTesting } from './ScatterRules.spec';
import { shadowrunDataStorage } from './sr5.DataStorage.spec';
import { shadowrunChatMessageLayoutTesting } from './sr5.ChatMessageLayout.spec';
import { shadowrunFoundryUi } from './sr5.FoundryUi.spec';
import { shadowrunAlchemy } from './sr5.Alchemy.spec';
import { shadowrunSheets } from './sr5.Sheets.spec';
import { shadowrunMacros } from './sr5.Macros.spec';
import { importedGearTesting } from './sr5.ImportedGear.spec';
import { shadowrunAutosofts } from './sr5.Autosofts.spec';
import { shadowrunJumpIn } from './sr5.JumpIn.spec';
import { shadowrunVehicleActions } from './sr5.VehicleActions.spec';
import { shadowrunVehicleTests } from './sr5.VehicleTests.spec';
import { shadowrunRiggerImport } from './sr5.RiggerImport.spec';

import { Quench, QuenchRegisterBatchFunction, QuenchRegisterBatchOptions } from '@ethaks/fvtt-quench';
import { shadowrunRiggerTesting } from '@/unittests/sr5.RiggerTesting.spec';
import { shadowrunMatrixDamageResist } from '@/unittests/sr5.MatrixDamageResist.spec';
import { shadowrunVisionFoundation } from '@/unittests/sr5.VisionFoundation.spec';
import { shadowrunVisionPhysical } from '@/unittests/sr5.VisionPhysical.spec';
import { shadowrunVisionAstralPerception } from '@/unittests/sr5.VisionAstralPerception.spec';
import { shadowrunVisionProjection } from '@/unittests/sr5.VisionProjection.spec';
import { shadowrunVisionAstralRegions } from '@/unittests/sr5.VisionAstralRegions.spec';
import { shadowrunVisionEnvironmentalRegions } from '@/unittests/sr5.VisionEnvironmentalRegions.spec';

const QUENCH_TIMEOUT_MS = 5000;

const registerBatch = (
    quench: Quench,
    key: Parameters<Quench['registerBatch']>[0],
    fn: QuenchRegisterBatchFunction,
    options?: QuenchRegisterBatchOptions,
) => {
    quench.registerBatch(key, async function (context) {
        this.timeout(QUENCH_TIMEOUT_MS);

        return fn.call(this, context);
    }, options);
};

/**
 * Register FoundryVTT Quench test batches...
 *
 * @params quench Quench unittest registry
 * https://github.com/Ethaks/FVTT-Quench
 */
export const quenchRegister = (quench: Quench) => {
    if (!quench) return;

    console.info('Shadowrun 5e | Registering quench unittests');
    console.warn(
        'Shadowrun 5e | Be aware that FoundryVTT will tank in update performance when a lot of documents are in collections. This is the case if you have all Chummer items imported and might cause tests to cross the 5000ms quench timeout threshold. Clear those collections in a test world. :)',
    );

    registerBatch(quench, 'shadowrun5e.system.macros', shadowrunMacros, {
        displayName: 'SHADOWRUN5e: Macros Test',
    });
    registerBatch(quench, 'shadowrun5e.rules.matrix', shadowrunMatrix, {
        displayName: 'SHADOWRUN5e: Matrix Rules Test',
    });
    registerBatch(quench, 'shadowrun5e.vision.foundation', shadowrunVisionFoundation, {
        displayName: 'SHADOWRUN5e: Vision Foundation',
    });
    registerBatch(quench, 'shadowrun5e.vision.physical', shadowrunVisionPhysical, {
        displayName: 'SHADOWRUN5e: Physical Vision',
    });
    registerBatch(quench, 'shadowrun5e.vision.astral_perception', shadowrunVisionAstralPerception, {
        displayName: 'SHADOWRUN5e: Astral Perception',
    });
    registerBatch(quench, 'shadowrun5e.vision.projection', shadowrunVisionProjection, {
        displayName: 'SHADOWRUN5e: Astral Projection',
    });
    registerBatch(quench, 'shadowrun5e.vision.astral_regions', shadowrunVisionAstralRegions, {
        displayName: 'SHADOWRUN5e: Astral Regions',
    });
    registerBatch(quench, 'shadowrun5e.vision.environmental_regions', shadowrunVisionEnvironmentalRegions, {
        displayName: 'SHADOWRUN5e: Environmental Regions',
    });
    registerBatch(quench, 'shadowrun5e.apps.matrix_opposed_device_dialog', shadowrunMatrixOpposedDeviceDialog, {
        displayName: 'SHADOWRUN5e: Matrix Opposed Device Dialog Test',
    });
    registerBatch(quench, 'shadowrun5e.rules.modifiers', shadowrunRulesModifiers, {
        displayName: 'SHADOWRUN5e: Modifiers Rules Test',
    });
    registerBatch(quench, 'shadowrun5e.rules.ranged_weapon', shadowrunSR5RangedWeaponRules, {
        displayName: 'SHADOWRUN5e: Ranged Weapon Rules Test',
    });
    registerBatch(quench, 'shadowrun5e.canvas.regions', regionsTesting, {
        displayName: 'SHADOWRUN5e: Region Test',
    });
    registerBatch(quench, 'shadowrun5e.rules.scatter', scatterRulesTesting, {
        displayName: 'SHADOWRUN5e: Scatter Rules Test',
    });
    registerBatch(quench, 'shadowrun5e.characterImporter', characterImporterTesting, {
        displayName: 'SHADOWRUN5e: Chummer Character Importer',
    });
    registerBatch(quench, 'shadowrun5e.characterImporterItems', actorItemParsersTesting, {
        displayName: 'SHADOWRUN5e: Chummer Character Importer Items',
    });
    registerBatch(quench, 'shadowrun5e.spiritImporter', spiritImporterTesting, {
        displayName: 'SHADOWRUN5e: Chummer Spirit Importer',
    });
    registerBatch(quench, 'shadowrun5e.spriteImporter', spriteImporterTesting, {
        displayName: 'SHADOWRUN5e: Chummer Sprite Importer',
    });
    registerBatch(quench, 'shadowrun5e.combat.turns', shadowrunCombat, {
        displayName: 'SHADOWRUN5e: Combat Turns Test',
    });
    registerBatch(quench, 'shadowrun5e.flows.teamwork', shadowrunTeamwork, {
        displayName: 'SHADOWRUN5e: Teamwork Test',
    });
    registerBatch(quench, 'shadowrun5e.entities.items', shadowrunSR5Item, { displayName: 'SHADOWRUN5e: SR5Item Test' });
    registerBatch(quench, 'shadowrun5e.entities.effects', shadowrunSR5ActiveEffect, {
        displayName: 'SHADOWRUN5e: SR5ActiveEffect Test',
    });
    registerBatch(quench, 'shadowrun5e.entities.effects.duration', shadowrunEffectDuration, {
        displayName: 'SHADOWRUN5e: ActiveEffect Duration Test',
    });
    registerBatch(quench, 'shadowrun5e.effect.dynamic_values', shadowrunDynamicValueEvaluator, {
        displayName: 'SHADOWRUN5e: Dynamic Value Evaluator Test',
    });
    registerBatch(quench, 'shadowrun5e.foundry_rendering', shadowrunFoundryRendering, {
        displayName: 'SHADOWRUN5e: Foundry Rendering',
    });
    registerBatch(quench, 'shadowrun5e.flows.extended_test', shadowrunExtendedTests, {
        displayName: 'SHADOWRUN5e: Extended Test Test',
    });
    registerBatch(quench, 'shadowrun5e.data.storage', shadowrunDataStorage, {
        displayName: 'SHADOWRUN5e: DataStorage Test',
    });
    registerBatch(quench, 'shadowrun5e.data_prep.character', shadowrunSR5CharacterDataPrep, {
        displayName: 'SHADOWRUN5e: SR5CharacterDataPreparation Test',
    });
    registerBatch(quench, 'shadowrun5e.data_prep.sprite', shadowrunSR5SpriteDataPrep, {
        displayName: 'SHADOWRUN5e: SR5CSpriteDataPreparation Test',
    });
    registerBatch(quench, 'shadowrun5e.data_prep.spirit', shadowrunSR5SpiritDataPrep, {
        displayName: 'SHADOWRUN5e: SR5SpiritDataPreparation Test',
    });
    registerBatch(quench, 'shadowrun5e.data_prep.ic', shadowrunSR5ICDataPrep, {
        displayName: 'SHADOWRUN5e: SR5ICDataPreparation Test',
    });
    registerBatch(quench, 'shadowrun5e.data_prep.vehicle', shadowrunSR5VehicleDataPrep, {
        displayName: 'SHADOWRUN5e: SR5VehicleDataPreparation Test',
    });
    registerBatch(quench, 'shadowrun5e.data_prep.item', shadowrunSR5ItemDataPrep, {
        displayName: 'SHADOWRUN5e: SR5ItemDataPreparation Test',
    });
    registerBatch(quench, 'shadowrun5e.flow.aoe', shadowrunAoeFlow, {
        displayName: 'SHADOWRUN5e: AoE Defense Modifier',
    });
    registerBatch(quench, 'shadowrun5e.flow.marks', shadowrunMarks, {
        displayName: 'SHADOWRUN5e: Matrix Marks Test',
    });
    registerBatch(quench, 'shadowrun5e.flow.inventory', shadowrunInventoryFlow, {
        displayName: 'SHADOWRUN5e: InventoryFlow Test',
    });
    registerBatch(quench, 'shadowrun5e.flow.driver', shadowrunDriver, {
        displayName: 'SHADOWRUN5e: Driver Flow Test',
    });
    registerBatch(quench, 'shadowrun5e.flow.rigger', shadowrunRiggerTesting, {
        displayName: 'SHADOWRUN5e: Rigger Flow Testing',
    });
    registerBatch(quench, 'shadowrun5e.flow.autosofts', shadowrunAutosofts, {
        displayName: 'SHADOWRUN5e: Autosofts and RCC',
    });
    registerBatch(quench, 'shadowrun5e.flow.jump_in', shadowrunJumpIn, { displayName: 'SHADOWRUN5e: Jumping In' });
    registerBatch(quench, 'shadowrun5e.flow.vehicle_tests', shadowrunVehicleTests, { displayName: 'SHADOWRUN5e: Vehicle Tests' });
    registerBatch(quench, 'shadowrun5e.flow.vehicle_actions', shadowrunVehicleActions, {
        displayName: 'SHADOWRUN5e: Vehicle Actions',
    });
    registerBatch(quench, 'shadowrun5e.flow.tests', shadowrunTesting, { displayName: 'SHADOWRUN5e: SuccessTest Test' });
    registerBatch(quench, 'shadowrun5e.flow.edge_reroll', shadowrunEdgeReroll, { displayName: 'SHADOWRUN5e: Edge after a roll' });
    registerBatch(quench, 'shadowrun5e.flow.tests_attack', shadowrunAttackTesting, {
        displayName: 'SHADOWRUN5e: Attack Test',
    });
    registerBatch(quench, 'shadowrun5e.flow.test_value_resolution', shadowrunTestValueResolution, { displayName: 'SHADOWRUN5e: Test Value Resolution' });
    registerBatch(quench, 'shadowrun5e.flow.tests_matrix', shadowrunMatrixTesting, { displayName: 'SHADOWRUN5e: Matrix Test' });
    registerBatch(quench, 'shadowrun5e.flow.tests_resist_matrix', shadowrunMatrixDamageResist, {
        displayName: 'SHADOWRUN5e: Resist Matrix Test'
    });
    registerBatch(quench, 'shadowrun5e.flow.sr5roll', shadowrunRolling, { displayName: 'SHADOWRUN5e: SR5Roll' });
    registerBatch(quench, 'shadowrun5e.integration.dice_so_nice', shadowrunDiceSoNiceTesting, {
        displayName: 'SHADOWRUN5e: Dice So Nice Integration',
    });
    registerBatch(quench, 'shadowrun5e.foundry_ui', shadowrunFoundryUi, {
        displayName: 'SHADOWRUN5e: Foundry Interface',
    });
    registerBatch(quench, 'shadowrun5e.chat.message_layout', shadowrunChatMessageLayoutTesting, {
        displayName: 'SHADOWRUN5e: Chat Message Layout',
    });
    registerBatch(quench, 'shadowrun5e.parser.weapon', weaponParserBaseTesting, {
        displayName: 'SHADOWRUN5e: Data Importer Weapon Parsing',
    });
    registerBatch(quench, 'shadowrun5e.parser.spirit', spiritParserTesting, {
        displayName: 'SHADOWRUN5e: Data Importer Spirit Parsing',
    });
    registerBatch(quench, 'shadowrun5e.parser.complex_form', complexFormParserTesting, {
        displayName: 'SHADOWRUN5e: Data Importer Complex Form Parsing',
    });
    registerBatch(quench, 'shadowrun5e.parser.gear', importedGearTesting, {
        displayName: 'SHADOWRUN5e: Imported Gear Test',
    });
    registerBatch(quench, 'shadowrun5e.parser.item_import', itemImportTesting, {
        displayName: 'SHADOWRUN5e: Data Importer Items',
    });
    registerBatch(quench, 'shadowrun5e.parser.rigger', shadowrunRiggerImport, {
        displayName: 'SHADOWRUN5e: Rigger Import',
    });
    registerBatch(quench, 'shadowrun5e.flow.initiative', shadowrunInitiative, { displayName: 'SHADOWRUN5e: Initiative' });
    registerBatch(quench, 'shadowrun5e.flow.damage', shadowrunDamage, {
        displayName: 'SHADOWRUN5e: Damage Application',
    });
    registerBatch(quench, 'shadowrun5e.actor.npc', shadowrunNPC, {
        displayName: 'SHADOWRUN5e: NPC Character Test',
    });
    registerBatch(quench, 'shadowrun5e.item.skill', itemSkillTesting, {
        displayName: 'SHADOWRUN5e: Item Skill Flow Test',
    });
    registerBatch(quench, 'shadowrun5e.parser.values', itemImportValuesTesting, {
        displayName: 'SHADOWRUN5e: Data Importer Values',
    });
    registerBatch(quench, 'shadowrun5e.opposed.compile_sprite', shadowrunOpposedCompileSpriteTesting, {
        displayName: 'SHADOWRUN5e: Opposed Compile Sprite Flow',
    });
    registerBatch(quench, 'shadowrun5e.opposed.call_in_message_action', shadowrunOpposedCallInMessageActionTesting, {
        displayName: 'SHADOWRUN5e: Opposed Call-In Message Action Flow',
    });
    registerBatch(quench, 'shadowrun5e.actor.armor_flow', actorArmorFlowTesting, {
        displayName: 'SHADOWRUN5e: Actor Armor Flow Test',
    });
    registerBatch(quench, 'shadowrun5e.rules.alchemy', shadowrunAlchemy, {
        displayName: 'SHADOWRUN5e: Alchemy Preparations',
    });
    registerBatch(quench, 'shadowrun5e.sheets', shadowrunSheets, {
        displayName: 'SHADOWRUN5e: Sheets',
    });
    registerBatch(quench, 'shadowrun5e.migrators', Migrators, {
        displayName: 'SHADOWRUN5e: Migrators Test',
    });
};
