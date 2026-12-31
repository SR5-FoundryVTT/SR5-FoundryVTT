import { SR5 } from "../config";
import { SR5Item } from "../item/SR5Item";
import { TestCreator } from './TestCreator';
import { DamageType } from '../types/item/Action';
import { DataDefaults } from "../data/DataDefaults";
import { FireModeRules, ShotgunChoke } from "../rules/FireModeRules";
import { FireModeType } from '../types/flags/ItemFlags';
import { SuccessTest, SuccessTestData, TestOptions } from "./SuccessTest";
import { DeepPartial } from "fvtt-types/utils";
import { TestDialogLike } from '../apps/dialogs/TestDialog';
import { RangesTemplateType, TargetRangeTemplateType } from '../types/template/Weapon';
import { WeaponRangeTestBehavior, WeaponRangeTestDataFragment } from '../rules/WeaponRangeRules';
import { WeaponRangeOverlayFlow } from './flows/WeaponRangeOverlayFlow';
import { SuppressiveFireTemplateFlow } from './flows/SuppressiveFireTemplateFlow';
import { ShotgunTemplateFlow } from './flows/ShotgunTemplateFlow';
import { BlastTemplateFlow } from './flows/BlastTemplateFlow';

export interface RangedAttackTestData extends SuccessTestData, WeaponRangeTestDataFragment {
    damage: DamageType
    fireModes: FireModeType[]
    fireMode: FireModeType
    // index of selected fireMode in fireModes
    fireModeSelected: number
    suppressiveFireWidth: number
    shotgunChoke: ShotgunChoke
    ranges: RangesTemplateType
    range: number
    targetRanges: TargetRangeTemplateType[]
    // index of selected target range in targetRanges
    targetRangesSelected: number
    // Distance to target in meters.
    distance: number
    // Use the Sensor of a vehicle instead of the Accuracy of its weapon.
    passiveTargeting: boolean
}


export class RangedAttackTest extends SuccessTest<RangedAttackTestData> {
    declare item: SR5Item;
    public rangeOverlayFlow = new WeaponRangeOverlayFlow(this);
    public suppressiveFireTemplateFlow = new SuppressiveFireTemplateFlow(this);
    public shotgunTemplateFlow = new ShotgunTemplateFlow(this);
    public blastTemplateFlow = new BlastTemplateFlow(this, {
        prepareTargetData: () => WeaponRangeTestBehavior.prepareTargetData(this),
    });

    override _prepareData(data: DeepPartial<RangedAttackTestData>, options: Partial<TestOptions>): RangedAttackTestData {
        const prepared: DeepPartial<RangedAttackTestData> = super._prepareData(data, options);

        prepared.fireModes = [];
        // A restored attack keeps the mode it was fired with but no rounds, as those have already been fired.
        prepared.fireMode = {defense: 0, label: '', ...prepared.fireMode, value: 0};
        prepared.suppressiveFireWidth = prepared.suppressiveFireWidth ?? 10;
        prepared.shotgunChoke = prepared.shotgunChoke ?? 'medium';
        prepared.passiveTargeting ??= false;
        WeaponRangeTestBehavior.prepareData(this, prepared);

        return prepared as RangedAttackTestData;
    }

    override _testDialogListeners() {
        return [...super._testDialogListeners(), {
            query: '#reset-progressive-recoil',
            on: 'click',
            callback: this._handleResetProgressiveRecoil.bind(this)
        }, ...this.rangeOverlayFlow.dialogListeners(), ...this.suppressiveFireTemplateFlow.dialogListeners(() => this.data.suppressiveFireWidth), ...this.shotgunTemplateFlow.dialogListeners(() => this.data.ranges, () => this.data.shotgunChoke), ...this.blastTemplateFlow.dialogListeners()]
    }

    override async _cleanUpAfterDialogCancel() {
        this.rangeOverlayFlow.remove();
        await this.suppressiveFireTemplateFlow.cancelPreview();
        await this.shotgunTemplateFlow.cancelPreview();
        await this.blastTemplateFlow.cancelPreview();
        await super._cleanUpAfterDialogCancel();
    }

    override async _cleanUpAfterDialog() {
        this.rangeOverlayFlow.remove();
        await this.suppressiveFireTemplateFlow.finalizePreview();
        await this.shotgunTemplateFlow.finalizePreview();
        await this.blastTemplateFlow.finalizePreview();
        await super._cleanUpAfterDialog();
    }

    get canTargetPassively(): boolean {
        return !!this.actor?.isType('vehicle');
    }

    get canPlaceSuppressiveFireTemplate(): boolean {
        return this.suppressiveFireTemplateFlow.canPlace;
    }

    get canPlaceShotgunTemplate(): boolean {
        return this.item?.asType('weapon')?.system.range.ranges.category === 'shotgunFlechette';
    }

    get canPlaceBlastTemplate(): boolean {
        return this.blastTemplateFlow.canPlace;
    }

    /**
     * User want's to manually reset progressive recoil before casting the attack test.
     */
    async _handleResetProgressiveRecoil(event: JQuery.Event, test: TestDialogLike) {
        event.preventDefault();
        event.stopPropagation();

        if (!this.actor) return;
        await this.actor.clearProgressiveRecoil();

        // Refresh test values.
        this.prepareBaseValues();
        this.calculateBaseValues();

        // Inform user about changes.
        test.render();
    }

    override get canBeExtended() {
        return false;
    }

    _selectFireMode(index: number) {
        this.data.fireMode = foundry.utils.deepClone(this.data.fireModes[index]);
    }

    get fireModeOptions(): { value: number, label: string }[] {
        return this.data.fireModes.map((fireMode, index) => ({
            value: index,
            label: game.i18n.localize(fireMode.label)
        }));
    }

    get suppressiveFireWidthOptions(): { value: number, label: string }[] {
        const suppressiveFireArcs = FireModeRules.suppressiveFireArcs();
        return [
            { value: suppressiveFireArcs.enhanced, label: game.i18n.localize('SR5.SuppressiveFire.Modes.Enhanced') },
            { value: suppressiveFireArcs.normal, label: game.i18n.localize('SR5.SuppressiveFire.Modes.Normal') },
        ];
    }

    get shotgunChokeOptions(): { value: ShotgunChoke, label: string }[] {
        return [
            { value: 'narrow', label: game.i18n.localize('SR5.Shotgun.Choke.Narrow') },
            { value: 'medium', label: game.i18n.localize('SR5.Shotgun.Choke.Medium') },
            { value: 'wide', label: game.i18n.localize('SR5.Shotgun.Choke.Wide') },
        ];
    }

    get fireModeSummary(): { ammo: string, recoil: string, rc: number, defense: number, rounds: number, action: string } {
        const ammo = this.item.system.ammo?.current;
        const fireMode = this.data.fireMode;

        return {
            ammo: `${ammo?.value ?? 0}/${ammo?.max ?? 0}`,
            recoil: `${this.recoilBeforeAttack} → ${this.recoilAfterAttack}`,
            rc: this.item.totalRecoilCompensation,
            defense: fireMode.defense,
            rounds: fireMode.value,
            action: game.i18n.localize(SR5.actionTypes[fireMode.action])
        };
    }

    /**
     * Weapon fire modes will affect recoil during test.
     * 
     * To show the user the effect of recoil, it's applied during selection but progressive recoil is only ever fully applied
     * after the test is executed.
     */
    _prepareFireMode() {        
        // No fire modes selectable on dialog for invalid item provided.
        const weapon = this.item.asType('weapon');
        if (!weapon) return;

        this.data.fireModes = FireModeRules.availableFireModes(weapon.system.range.modes);

        // To avoid problems when no firemode is configured on the weapon, add at least one to what's available
        if (this.data.fireModes.length === 0) {
            this.data.fireModes.push(SR5.fireModes[0]);
            ui.notifications?.warn('SR5.Warnings.NoFireModeConfigured', {localize: true});
        }

        // Current firemode selected
        const lastFireMode = this.item.getLastFireMode() || DataDefaults.createData('fire_mode');
        // Try pre-selection based on last fire mode.
        this.data.fireModeSelected = this.data.fireModes.findIndex(available => lastFireMode.label === available.label);
        if (this.data.fireModeSelected === -1) this.data.fireModeSelected = 0;
        this._selectFireMode(this.data.fireModeSelected);
    }

    override get testCategories(): Shadowrun.ActionCategories[] {
        return ['attack', 'attack_ranged']
    }

    override get testModifiers(): Shadowrun.ModifierTypes[] {
        return ['global', 'wounds', 'environmental', 'recoil'];
    }

    override async prepareDocumentData(){
        WeaponRangeTestBehavior.prepareDocumentData(this, (weapon) => weapon.system.range.ranges);
        this._prepareFireMode();

        await super.prepareDocumentData();
    }

    override get _dialogTemplate(): string {
        return 'systems/shadowrun5e/dist/templates/apps/dialogs/ranged-attack-test-dialog.hbs';
    }

    /**
     * If a suppression fire mode is used, ignore action opposed test configuration.
     */
    override get _opposedTestClass() {
        if (this.data.fireMode.suppression) return TestCreator._getTestClass(SR5.suppressionDefenseTest);
        return super._opposedTestClass;
    }

    /**
     * Save selections made back to documents.
     */
    override async saveUserSelectionAfterDialog() {
        if (!this.actor) return;
        if (!this.item) return;

        // Save fire mode selection
        await this.item.setLastFireMode(this.data.fireMode);
        await WeaponRangeTestBehavior.saveUserSelectionAfterDialog(this);
    }

    /**
     * Apply test selections made by user in dialog.
     */
    override prepareBaseValues() {
        if (!this.actor) return;
        if (!this.item) return;

        // Use selection for actual fireMode, overwriting possible previous selection for item.
        this._selectFireMode(this.data.fireModeSelected);
        
        // Alter fire mode by ammunition constraints.
        this.data.fireMode.defense = FireModeRules.fireModeDefenseModifier(this.data.fireMode, this.item.ammoLeft());

        const ammoLeft = this.item.ammoLeft();
        const bulletsFired = Math.min(this.data.fireMode.value, ammoLeft);

        // If not enough ammo left, reduce fire mode to what can actually be fired.
        // This will affect recoil and defense modifiers.
        if (bulletsFired)
            this.data.fireMode.value = bulletsFired;

        WeaponRangeTestBehavior.prepareBaseValues(this);

        super.prepareBaseValues();
    }

    /**
     * Ranged attack tests allow for temporarily changing of modifiers without altering the document.
     */
    override prepareTestModifiers() {
        WeaponRangeTestBehavior.prepareTestModifiers(this);
    }

    /**
     * Enough resources according to test configuration?
     * 
     * Ranged weapons need ammunition in enough quantity.
     * 
     * NOTE: In this case it's only checked if at least ONE bullet exists.
     *       It's done this way as no matter the fire mode, you can fire it.
     */
    override canConsumeDocumentResources() {
        // Ammo consumption. Edge used afterwards doesn't fire again.
        const usesAmmo = !this.evaluated && this.item?.isRangedWeapon() && this.data.fireMode.value !== 0;
        if (usesAmmo && !this.item.hasAmmo(1)) {
            ui.notifications?.error('SR5.MissingRessource.Ammo', {localize: true});
            return false;
        }

        return super.canConsumeDocumentResources();
    }

    /**
     * Ranged Attacks not only can consume edge but also reduce ammunition.
     */
    override async consumeDocumentRessources() {        
        if (!await super.consumeDocumentRessources()) return false;
        if (!await this.consumeWeaponAmmo()) return false;

        return true;
    }

    /**
     * Reduce ranged weapon ammunition according to the fire mode used.
     */
    async consumeWeaponAmmo(): Promise<boolean> {
        if (this.evaluated) return true;
        if (!this.item) return true;
        if (!this.item.isRangedWeapon()) return true;

        const fireMode = this.data.fireMode;
        if (fireMode.value === 0) return true;

        // Notify user about some but not no ammo. Still fire though.
        if (!this.item.hasAmmo(fireMode.value)) {
            ui.notifications?.warn('SR5.MissingRessource.SomeAmmo', {localize: true});
        }

        await this.item.useAmmo(fireMode.value);
        await this.actor?.addProgressiveRecoil(fireMode);

        return true;
    }

    override async processResults() {
        await super.processResults();

        await WeaponRangeTestBehavior.processResults(this);
    }

    /**
     * Template helper for showing recoil before attack
     */
    get recoilBeforeAttack(): number {
        if (!this.actor) return 0;
        return this.actor.recoil();
    }

    /**
     * Template helper for showing recoil after attack
     */
    get recoilAfterAttack(): number {
        if (!this.actor) return 0;
        
        const fireMode = this.data.fireMode;
        const fireModeRecoil = fireMode.recoil ? fireMode.value : 0;
        return this.actor.recoil() + fireModeRecoil;
    }
}
