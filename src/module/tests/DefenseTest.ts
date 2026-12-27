import {OpposedTest, OpposedTestData} from "./OpposedTest";
import { DeepPartial } from "fvtt-types/utils";
import { TestOptions } from "./SuccessTest";
import {DataDefaults} from "../data/DataDefaults";
import { Translation } from '../utils/strings';
import { DamageType } from "../types/item/Action";
import { SYSTEM_NAME, FLAGS } from "../constants";
import { CombatRules } from "../rules/CombatRules";


export interface DefenseTestData extends OpposedTestData {
    // Damage value of the attack
    incomingDamage: DamageType
    // Modified damage value of the attack after this defense (success or failure)
    modifiedDamage: DamageType
    // Dialog input for active defense modifier
    activeDefense: string
    activeDefenses: Record<string, { label: Translation, value: number|undefined, initMod: number, weapon?: string, limit?: 'physical', disabled?: boolean }>

    // Should this defense test cause an initiative modifier to be applied, use this value
    // It's also used for display in chat.
    iniMod: number|undefined
}


/**
 * A semi abstract class to be used by other classes as a common extension interface.
 *
 * Handle general damage data as well as general defense rules.
 */
export class DefenseTest<T extends DefenseTestData = DefenseTestData> extends OpposedTest<T> {

    override _prepareData(data: DeepPartial<T>, options?: Partial<TestOptions>): T {
        const prepared = super._prepareData(data, options);

        // The damage of a restored test already includes what was added to the attack, like the Force of a spell.
        if (prepared.evaluated && prepared.incomingDamage) return prepared;

        const damage = prepared.against ? prepared.against.damage : DataDefaults.createData('damage');

        prepared.incomingDamage = foundry.utils.duplicate(damage) as DamageType;
        prepared.modifiedDamage = foundry.utils.duplicate(damage) as DamageType;

        return prepared;
    }

    override get _chatMessageTemplate() {
        return 'systems/shadowrun5e/dist/templates/rolls/success-test-message.hbs'
    }

    override get successLabel(): Translation {
        return 'SR5.TestResults.AttackDodged';
    }

    override get failureLabel(): Translation {
        return 'SR5.TestResults.AttackHits';
    }

    override get testCategories(): Shadowrun.ActionCategories[] {
        return ['defense'];
    }
    
    override prepareBaseValues() {
        // The active defense can have been deselected. Restored tests don't prepare again and keep their cost.
        this.data.iniMod = undefined;
        super.prepareBaseValues();
    }

    override calculateBaseValues() {
        super.calculateBaseValues();
        this.applyIniModFromActiveDefense();
    }

    /**
     * This test has changed the initiative score of its caster.
     */
    get hasChangedInitiative(): boolean {
        return this.data.iniMod !== undefined;
    }

    get initiativeModifier(): number {
        return this.data.iniMod || 0;
    }

    
    override canConsumeDocumentResources() {
        // Check if the actor is in active combat situation and has enough initiative score left.
        // Edge used afterwards doesn't pay for the active defense again.
        if (!this.evaluated && this.actor && this.data.iniMod && game.combat) {
            const initiative = game.combat.getActorCombatant(this.actor)?.initiative ?? null;

            if (initiative !== null && initiative + this.data.iniMod < 0) {
                ui.notifications?.warn('SR5.MissingRessource.Initiative', {localize: true});
                return false;
            }
        }

        return super.canConsumeDocumentResources();
    }

    /**
     * Based in combatants ini score, pre-filter available active defense modes.
     *
     * This behaviour can be disabled using the must have ressources setting.
     */
    _filterActiveDefenses() {
        if (!this.actor) return;

        // Don't validate ini costs when costs are to be ignored.
        const mustHaveRessouces = game.settings.get(SYSTEM_NAME, FLAGS.MustHaveRessourcesOnTest);
        if (!mustHaveRessouces) return;

        // TODO: Check ressource setting.
        const iniScore = this.actor.combatInitiativeScore;
        Object.values(this.data.activeDefenses).forEach(mode =>
            { mode.disabled = CombatRules.canUseActiveDefense(iniScore, mode.initMod) }
        )
    }

    get activeDefenseOptions(): { value: string, label: string, disabled: boolean }[] {
        return Object.entries(this.data.activeDefenses).map(([value, mode]) => {
            const label = `(+${mode.value ?? 0}) ${game.i18n.localize(mode.label)}${mode.weapon ? ` - ${mode.weapon}` : ''}`;

            return {
                value,
                label,
                disabled: !!mode.disabled
            };
        });
    }

    /**
     * Should an active defense be selected apply the initiative modifier to the defenders combat initiative.
     */
    applyIniModFromActiveDefense() {
        if (!this.actor) return;
        if (!this.data.activeDefense) return;

        const activeDefense = this.data.activeDefenses[this.data.activeDefense];
        if (!activeDefense) return;

        // Use DefenseTest general iniMod behaviour.
        this.data.iniMod = activeDefense.initMod;
    }

    override _prepareResultActionsTemplateData() {
        const actions = super._prepareResultActionsTemplateData();

        // Don't add an action if no active defense was selected.
        if (!this.data.activeDefense) return actions;

        const activeDefense = this.data.activeDefenses[this.data.activeDefense];
        if (!activeDefense) return actions;

        actions.push({
            action: 'modifyCombatantInit',
            label: 'SR5.InitiativeMod',
            value: String(activeDefense.initMod)
        });

        return actions;
    }
}
