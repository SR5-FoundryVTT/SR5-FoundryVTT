import {DefenseTest, DefenseTestData} from "./DefenseTest";
import {SpellCastingTest, SpellCastingTestData} from "./SpellCastingTest";
import {SR5Item} from "../item/SR5Item";
import {SR5Actor} from "../actor/SR5Actor";
import {DataDefaults} from "../data/DataDefaults";
import {CombatSpellRules} from "../rules/CombatSpellRules";
import {TestCreator} from "./TestCreator";
import ModifierTypes = Shadowrun.ModifierTypes;
import { ActionRollType, MinimalActionType } from "../types/item/Action";
import { DeepPartial } from "fvtt-types/utils";
import { Translation } from "../utils/strings";

export interface CombatSpellDefenseTestData extends DefenseTestData {
    against: SpellCastingTestData
}

export class CombatSpellDefenseTest extends DefenseTest<CombatSpellDefenseTestData> {
    declare against: SpellCastingTest;

    /** Only mana spells affect an astral form (SR5#314), and those aren't resisted with physical attributes. */
    static override usesPhysicalBody(): boolean {
        return true;
    }

    override get successLabel(): Translation {
        return 'SR5.TestResults.SpellResisted';
    }

    /**
     * A combat spell defense test changes it's behaviour based on the spell it's defending against.
     *
     * @param item A spell item.
     * @param actor The actor to defend with.
     */
    static override _getDocumentTestAction(item: SR5Item, actor: SR5Actor): DeepPartial<MinimalActionType> {
        const action = DataDefaults.createData('minimal_action', super._getDocumentTestAction(item, actor));

        const spell = item.asType('spell', 'preparation')?.system;
        if (!spell) return action;

        const itemAction = CombatSpellRules.defenseTestAction(spell.type, spell.combat.type);
        return TestCreator._mergeMinimalActionDataInOrder(action as ActionRollType, itemAction);
    }

    override prepareBaseValues() {
        super.prepareBaseValues();
        this.calculateCombatSpellDamage();
    }

    override get testCategories(): Shadowrun.ActionCategories[] {
        const spell = this.item?.asType('spell', 'preparation')?.system;
        if (!spell) return [];

        // Defending against a indirect physical spell, is a physical defense test.
        if (spell.type === 'physical' && spell.combat.type === 'indirect') {
            return ['defense'];
        }

        return [];
    }

    override get testModifiers(): ModifierTypes[] {
        const spell = this.item?.asType('spell', 'preparation')?.system;
        if (!spell) return ['global'];

        if (spell.type === 'mana' && spell.combat.type === 'direct') {
            return ['global'];
        }
        if (spell.type === 'physical' && spell.combat.type === 'direct') {
            return ['global'];
        }
        if (spell.combat.type === 'indirect') {
            return ['global', 'defense', 'multi_defense', 'wounds'];
        }

        return ['global'];
    }

    /**
     * A combat spells damage depends on
     */
    calculateCombatSpellDamage() {
        const spell = this.item?.asType('spell', 'preparation')?.system;
        if (!spell) return;

        this.data.incomingDamage = CombatSpellRules.calculateBaseDamage(spell.combat.type, this.data.incomingDamage, this.data.against.force);
    }

    override async processResults() {
        await super.processResults();

        await this.applyActorEffectsForDefense();
    }


    /**
     * A success on a defense test is a MISS on the initial attack.
     */
    override async processSuccess() {
        this.data.modifiedDamage = CombatSpellRules.modifyDamageAfterMiss(this.data.incomingDamage);

        await super.processSuccess();
    }

    /**
     * A failure on a defense test is a HIT on the initial attack.
     */
    override async processFailure() {
        const spell = this.item?.asType('spell', 'preparation')?.system;
        if (!spell) return;
        if (!this.actor) return;

        this.data.modifiedDamage = CombatSpellRules.modifyDamageAfterHit(this.actor, spell.type, spell.combat.type,
            this.data.incomingDamage, this.against.hits.value, this.hits.value);

        await super.processFailure();
    }

    /**
     * Combat Spell Defense allows a resist test for the defending actor.
     */
    override async afterFailure() {
        await super.afterFailure();

        const spell = this.item?.asType('spell', 'preparation')?.system;
        if (!spell) return;

        // Only allow a defense test for indirect combat spells.
        if (CombatSpellRules.allowDamageResist(spell.combat.type)) {
            const test = await TestCreator.fromOpposedTestResistTest(this, this.data.options);
            if (!test) return;
            await test.execute();
        }
    }

    /**
     * Increase the actors multi defense modifier for indirect combat spells.
     */
    // oxlint-disable-next-line typescript/require-await -- Awaited by the test flow and overridden by sibling tests.
    async applyActorEffectsForDefense() {
        if (!this.actor) return;
        // Using Edge on a defense isn't another defense.
        if (this.beforeEdge) return;

        const spell = this.item?.asType('spell', 'preparation')?.system;

        if (spell?.category !== 'combat' || spell.combat.type === 'direct')
            return;

        void this.actor.calculateNextDefenseMultiModifier();
    }
}
