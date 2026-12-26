import {SuccessTest, SuccessTestData, TestOptions} from "./SuccessTest";
import {DataDefaults} from "../data/DataDefaults";
import {ComplexFormRules} from "../rules/ComplexFormRules";
import {ModifiableValue} from "../mods/ModifiableValue";
import {FadeRules} from "../rules/FadeRules";
import { MatrixRules } from "../rules/MatrixRules";
import { SR5Actor } from "../actor/SR5Actor";
import ModifierTypes = Shadowrun.ModifierTypes;
import { DamageType, MinimalActionType } from "../types/item/Action";
import { DeepPartial } from "fvtt-types/utils";
export interface ComplexFormTestData extends SuccessTestData {
    level: number;
    fade: number;

    fadeDamage: DamageType;

    // If the technomancer and the target reside on the same grid.
    sameGrid: boolean;
    // Disallow changing sameGrid in the dialog, when it's known from their networks.
    sameGridDisabled: boolean;
}

/**
 * Handles threading complex forms as described on SR5#251.
 */
export class ComplexFormTest extends SuccessTest<ComplexFormTestData> {

    override _prepareData(data: DeepPartial<ComplexFormTestData>, options: Partial<TestOptions>): ComplexFormTestData {
        const prepared = super._prepareData(data, options);

        // Restore previous values or set defaults.
        prepared.level ||= 0;
        prepared.fade ||= 0;
        prepared.fadeDamage ||= DataDefaults.createData('damage');
        prepared.sameGrid ??= true;
        prepared.sameGridDisabled ??= false;

        return prepared;
    }

    override get _dialogTemplate()  {
        return 'systems/shadowrun5e/dist/templates/apps/dialogs/complexform-test-dialog.hbs';
    }

    override get _chatMessageTemplate(): string {
        return 'systems/shadowrun5e/dist/templates/rolls/success-test-message.hbs';
    }

    /**
     * This test type can't be extended.
     */
    override get canBeExtended() {
        return false;
    }

    static override _getDefaultTestAction(): DeepPartial<MinimalActionType> {
        return { skill: 'software', attribute: 'resonance' };
    }

    override get testCategories(): Shadowrun.ActionCategories[] {
        return ['complex_form'];
    }

    override get testModifiers(): ModifierTypes[] {
        return ['global', 'wounds', 'noise'];
    }

    /**
     * Threading takes the penalties for grids, but not the bonus for hot-sim. See SR5#250-251.
     */
    prepareGridModifiers() {
        const pool = new ModifiableValue(this.data.pool);
        const publicGridModifier = this.actor?.network?.isPublicGrid() ? this.actor.getPublicGridModifier() : 0;
        const differentGridModifier = this.data.sameGrid ? 0 : MatrixRules.differentGridModifier();

        pool.setUnique('SR5.PublicGrid', publicGridModifier);
        pool.setUnique('SR5.ModifierTypes.DifferentGrid', differentGridModifier);
    }

    override async prepareDocumentData() {
        this.prepareInitialLevelValue();
        await super.prepareDocumentData();
    }

    /**
     * Set a level value based on the items history or viable suggestions.
     */
    prepareInitialLevelValue() {
        if (!this.item) return;

        const lastUsedLevel = this.item.getLastComplexFormLevel();
        const suggestedLevel = ComplexFormRules.calculateMinimalLevel(this.item.system.fade || 0);
        this.data.level = lastUsedLevel.value || suggestedLevel;
    }

    override prepareBaseValues() {
        super.prepareBaseValues();
        // The general flow clears the modifiers of Matrix actions, so these come after it.
        this.prepareSameGrid();
        this.prepareGridModifiers();
        this.prepareLevelValue();
        this.prepareLimitValue();
    }

    /**
     * Compare the grids of the technomancer and a single target, when both are connected to one.
     */
    prepareSameGrid() {
        if (this.targets.length !== 1) return;

        const target = this.targets[0] instanceof TokenDocument ? this.targets[0].actor : this.targets[0];
        const grid = this.actor?.network;
        const targetGrid = target instanceof SR5Actor ? target.network : null;
        if (!grid?.isType('grid') || !targetGrid?.isType('grid')) return;

        this.data.sameGrid = grid.uuid === targetGrid.uuid;
        this.data.sameGridDisabled = true;
    }

    /**
     * Assert user input doesn't create unusable level values.
     */
    prepareLevelValue() {
        const resonance = this.actor?.getAttribute('resonance')?.value;
        this.data.level = ComplexFormRules.calculateLevel(this.data.level, resonance);
    }

    /**
     * Derive limit value based on complex form rules.
     */
    prepareLimitValue() {
        const level = Number(this.data.level);
        ModifiableValue.addUniqueBase(
            this.data.limit, 'SR5.Level', ComplexFormRules.calculateLimit(level)
        );
    }

    override calculateBaseValues() {
        super.calculateBaseValues();
        this.calculateFadeValue();
    }

    calculateFadeValue() {
        const level = Number(this.data.level);
        const fade = Number(this.item?.system.fade || 0);
        this.data.fade = ComplexFormRules.calculateFade(level, fade);
    }

    calculateFadeDamage() {
        if (!this.actor) return DataDefaults.createData('value_field');

        const fade = Number(this.data.fade);
        const resonance = this.actor.getAttribute('resonance').value;

        this.data.fadeDamage = FadeRules.calcFadeDamage(fade, this.hits.value, resonance);
    }

    override async processResults() {
        this.calculateFadeDamage();

        await super.processResults();
    }

    override async afterTestComplete() {
        await this.saveLastUsedLevel();

        await super.afterTestComplete();
    }

    /**
     * Allow the currently used level value for this complex form item to be reused next time.
     */
    async saveLastUsedLevel() {
        if (!this.item) return;

        await this.item.setLastComplexFormLevel({value: this.data.level});
    }
}
