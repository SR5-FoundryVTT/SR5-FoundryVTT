import {ModifiableValue} from "../mods/ModifiableValue";
import {CombatRules} from "../rules/CombatRules";
import {MeleeRules} from "../rules/MeleeRules";
import {MeleeAttackData} from "./MeleeAttackTest";
import {RangedAttackTestData} from "./RangedAttackTest";
import {TestCreator} from "./TestCreator";
import {DefenseTest, DefenseTestData} from "./DefenseTest";
import ModifierTypes = Shadowrun.ModifierTypes;
import { Translation } from '../utils/strings';
import { ActiveDefenseRules } from "../rules/ActiveDefenseRules";
import { DeepPartial } from "fvtt-types/utils";
import { SuccessTestData, TestOptions } from "./SuccessTest";
import { SR5Item } from "../item/SR5Item";
import { MinimalActionType, OpposedTestType } from "../types/item/Action";
import { CombatSpellRules } from "../rules/CombatSpellRules";
import { RiggingRules } from "../rules/RiggingRules";
import { SpellCastingTestData } from "./SpellCastingTest";
import { AlchemyRules } from "../rules/AlchemyRules";
import { ActorRollDataFlow } from "../actor/flows/ActorRollDataFlow";
import { isAstralForm } from "../vision/astralProjection/AstralProjectionState";
import { SR5Actor } from "../actor/SR5Actor";
import { OpposedTestData } from "./OpposedTest";

export interface PhysicalDefenseTestData extends DefenseTestData {
    // Dialog input for cover modifier
    cover: number
    // Melee weapon reach modification.
    isMeleeAttack: boolean
    defenseReach: number
}

export type PhysicalDefenseNoDamageCondition = {
    test: () => boolean,
    label: Translation,
}

export class PhysicalDefenseTest<T extends PhysicalDefenseTestData = PhysicalDefenseTestData> extends DefenseTest<T> {

    override _prepareData(data: DeepPartial<T>, options?: Partial<TestOptions>): T {
        const prepared = super._prepareData(data, options);

        prepared.cover = 0;
        prepared.activeDefense = '';
        prepared.activeDefenses = {};
        prepared.isMeleeAttack = false;
        prepared.defenseReach = 0;

        return prepared;
    }

    override get _dialogTemplate(): string {
        return 'systems/shadowrun5e/dist/templates/apps/dialogs/physical-defense-test-dialog.hbs';
    }

    /**
     * Only a body can be attacked physically, and it keeps its own attributes during projection. See SR5#313,315.
     */
    static override usesPhysicalBody(): boolean {
        return true;
    }

    /**
     * Whether an attack on a projecting character is aimed at its astral form instead of the body left behind.
     *
     * Both share one actor, so only the attack can tell them apart.
     */
    static attacksAstralForm(attack: SuccessTestData, actor: SR5Actor): boolean {
        if (attack.action?.skill === 'astral_combat') return true;
        const targets = (attack.targetUuids ?? [])
            .map(uuid => fromUuidSync(uuid as any) as unknown)
            .filter((target): target is TokenDocument => target instanceof TokenDocument && target.actor === actor);
        return targets.length > 0 && targets.every(target => isAstralForm(target));
    }

    /**
     * SR5#315 an astral form defends with Intuition + Logic, unless the attack configures something else.
     */
    static override async _getOpposedActionTestData(
        againstData: SuccessTestData,
        document: SR5Actor | SR5Item,
        previousMessageId: string,
    ): Promise<OpposedTestData | undefined> {
        const { opposed } = againstData;
        if (opposed && !opposed.attribute && !opposed.attribute2 && !opposed.skill
            && document instanceof SR5Actor && document.isType('character')
            && ActorRollDataFlow.isAstrallyProjecting(document) && this.attacksAstralForm(againstData, document)) {
            againstData = { ...againstData, opposed: { ...opposed, attribute: 'intuition', attribute2: 'logic' } };
        }
        return super._getOpposedActionTestData(againstData, document, previousMessageId);
    }

    /**
     * Whether the attack hits a body whose mind is projecting. The body is in a coma-like state (SR5#313), so it
     * is unaware of the attack and only cover can protect it (SR5#189).
     */
    get isAbandonedBody(): boolean {
        const actor = this.actor;
        return !!actor?.isType('character')
            && ActorRollDataFlow.isAstrallyProjecting(actor)
            && !PhysicalDefenseTest.attacksAstralForm(this.data.against, actor);
    }

    /**
     * Remove the defense pool of an abandoned body. Applied as a modifier of its own, so the dialog can disable
     * it. Only cover and dice added by hand come after it, see applyPoolCoverModifier.
     */
    applyAbandonedBodyDefense() {
        const pool = new ModifiableValue(this.data.pool);
        if (!this.isAbandonedBody) return pool.remove('SR5.AbandonedBody');
        pool.addUnique('SR5.AbandonedBody', 0, {
            type: 'override',
            priority: ModifiableValue.Priority.MANUAL - 2,
            source: 'SR5 313',
        });
    }

    /**
     * Defending against a preparation that can't be dodged. See AlchemyRules.canBeDodged.
     */
    get isUnavoidableContactPreparation(): boolean {
        const item = this.against.item;
        return !!item?.isType('preparation')
            && !AlchemyRules.canBeDodged(item.system.trigger, item.system.combat.type);
    }

    override prepareBaseValues() {
        super.prepareBaseValues();
        this.applyActiveDefenseLimit();
        this.applyAbandonedBodyDefense();

        // Keep the defense link in the chain so damage can continue to its resistance test, but
        // don't permit dodge dice.
        if (this.isUnavoidableContactPreparation) {
            this.data.pool.base = 0;
            this.data.pool.changes = [];
            ModifiableValue.calcTotal(this.data.pool, { min: 0 });
        }

        // Spells and the preparations storing them share their spell data.
        const spell = this.against.item?.asType('spell', 'preparation')?.system;
        if (spell?.category === 'combat' && spell.combat.type === 'indirect') {
            const casting = this.data.against as SpellCastingTestData;
            this.data.incomingDamage = CombatSpellRules.calculateIndirectDamage(this.data.incomingDamage, casting.force);
        }

        if (this.actor && this.data.against.type === 'RammingTest') {
            RiggingRules.applyRammingArmorPenetration(this.data.incomingDamage, this.actor);
        }
    }

    static override _getDefaultTestAction(): DeepPartial<MinimalActionType> {
        return { attribute: 'reaction', attribute2: 'intuition' };
    }

    /**
     * Should the attributes and skill configured on the attack be used to defend against it?
     *
     * Indirect combat spells are always dodged. Their configuration can still hold how to resist the spell
     * from when it was a direct or non-combat spell.
     */
    static _usesConfiguredDefense(attackItem?: SR5Item): boolean {
        const spell = attackItem?.asType('spell', 'preparation')?.system;
        return !(spell?.category === 'combat' && spell.combat.type === 'indirect');
    }

    static override _getConfiguredOpposedAction(opposed: OpposedTestType, attackItem?: SR5Item): DeepPartial<MinimalActionType> {
        if (this._usesConfiguredDefense(attackItem)) return opposed;
        return { ...opposed, skill: '', attribute: '', attribute2: '', armor: false };
    }

    override get testCategories(): Shadowrun.ActionCategories[] {
        if (this.isUnavoidableContactPreparation) return [];
        return ['defense']
    }

    override get testModifiers(): ModifierTypes[] {
        return ['global', 'wounds', 'defense', 'multi_defense'];
    }

    override async prepareDocumentData() {
        this.prepareActiveDefense();
        this.prepareMeleeReach();
        await super.prepareDocumentData();
    }

    /**
     * Depending on the weapon used for attack different active defenses are available.
     */
    prepareActiveDefense() {
        if (!this.actor) return;
        const actor = this.actor;

        const weapon = this.against.item;
        if (weapon === undefined) return;
        if (this.isUnavoidableContactPreparation || this.isAbandonedBody) return;
        
        this.data.activeDefenses = ActiveDefenseRules.availableActiveDefenses(weapon, actor);

        // Filter available active defenses by available ini score.
        this._filterActiveDefenses();
    }

    prepareMeleeReach() {
        if (!this.against.item) return;
        this.data.isMeleeAttack = this.against.item.isMeleeWeapon();
        if (!this.data.isMeleeAttack) return;

        if (!this.actor) return;

        // Take the highest equipped melee reach to defend with...
        // NOTE: ... this should be a choice of the player
        // TODO: This is a legacy selection approach as there wasn't a way to access to used item in the original attack test.
        //       Instead this might be replaced with a direct reference with this.against.item.system.defenseReach?
        const equippedMeleeWeapons = this.actor.getEquippedWeapons().filter((weapon) => weapon.isMeleeWeapon());
        equippedMeleeWeapons.forEach(weapon => {
            this.data.defenseReach = Math.max(this.data.defenseReach, weapon.getReach());
        });

        if ('reach' in this.actor.system.modifiers)
            this.data.defenseReach += this.actor.system.modifiers.reach || 0;

        const attackData = this.against.data as MeleeAttackData;
        const incomingReach = attackData.reach || 0;
        const defenseReach = this.data.defenseReach;
        this.data.defenseReach = MeleeRules.defenseReachModifier(incomingReach, defenseReach);
    }

    override applyPoolModifiers() {
        this.applyPoolCoverModifier();
        this.applyPoolActiveDefenseModifier();
        this.applyPoolMeleeReachModifier();
        this.applyPoolRangedFireModModifier();
        super.applyPoolModifiers();
    }

    applyPoolCoverModifier() {
        // Cast dialog selection to number, when necessary.
        this.data.cover = foundry.utils.getType(this.data.cover) === 'string' ?
            Number(this.data.cover) :
            this.data.cover;

        // Cover still protects an abandoned body, so it applies after the rest of the pool is removed.
        const options = this.isAbandonedBody ? { priority: ModifiableValue.Priority.MANUAL - 1 } : {};

        // Apply zero modifier also, to sync pool.mod and modifiers.mod
        ModifiableValue.setUnique(this.data.pool, 'SR5.Cover', this.data.cover, options);
    }

    get coverOptions(): { value: number, label: string }[] {
        return [
            { value: 0, label: game.i18n.localize('SR5.NoCover') },
            { value: 2, label: `(+2) ${game.i18n.localize('SR5.PartialCover')}` },
            { value: 4, label: `(+4) ${game.i18n.localize('SR5.GoodCover')}` }
        ];
    }

    applyPoolActiveDefenseModifier() {
        const defense = this.data.activeDefenses[this.data.activeDefense] || {label: 'SR5.ActiveDefense', value: 0, init: 0};

        // Apply zero modifier also, to sync pool.mod and modifiers.mod
        ModifiableValue.setUnique(this.data.pool, 'SR5.ActiveDefense', defense.value);
    }

    /**
     * Defending without a skill has no limit, so it depends on the active defense selected.
     */
    applyActiveDefenseLimit() {
        const limit = this.actor?.getLimit('physical');
        if (!limit) return;

        const defense = this.data.activeDefenses[this.data.activeDefense];
        ModifiableValue.setUnique(
            this.data.limit, limit.label, defense?.limit === 'physical' ? limit.value : 0,
            { priority: ModifiableValue.Priority.BASE }
        );
    }

    applyPoolMeleeReachModifier() {
        if (!this.data.isMeleeAttack) return;

        ModifiableValue.setUnique(this.data.pool, 'SR5.Weapon.Reach', this.data.defenseReach);
    }

    /**
     * When defending against a ranged attack, see if any fire mode defense modifiers must be applied
     */
    applyPoolRangedFireModModifier() {
        if (!this.against.item) return;
        if (!this.against.item.isRangedWeapon()) return;

        // The weapon can have been fired in another mode since. Only attacks saved without a mode depend on it.
        const attackFireMode = (this.against.data as Partial<RangedAttackTestData>).fireMode;
        const fireMode = attackFireMode?.label ? attackFireMode : this.against.item.getLastFireMode();

        if (!fireMode.defense) return;

        ModifiableValue.setUnique(this.data.pool, fireMode.label, Number(fireMode.defense));
    }

    override get success() {
        if (this.isUnavoidableContactPreparation) return false;
        return CombatRules.attackMisses(this.against.hits.value, this.hits.value);
    }

    override get failure() {
        if (this.isUnavoidableContactPreparation) return true;
        return CombatRules.attackHits(this.against.hits.value, this.hits.value);
    }


    // Order is important in this array to determine which label is shown, determined by the first test whose function returns a truthy value
    private readonly noDamageConditions: PhysicalDefenseNoDamageCondition[] = [
        {
            test: () => !!this.actor && CombatRules.doesNoPhysicalDamageToVehicle(this.data.incomingDamage, this.actor),
            label: "SR5.TestResults.AttackDoesNoPhysicalDamageToVehicle",
        },
        {
            test: () => !!this.actor && CombatRules.isBlockedByVehicleArmor(this.data.incomingDamage, this.against.hits.value, this.hits.value, this.actor),
            label: "SR5.TestResults.AttackBlockedByVehicleArmor",
        },
        {
            test: () => !!this.actor && CombatRules.isBlockedByHardenedArmor(this.data.incomingDamage, this.against.hits.value, this.hits.value, this.actor),
            label: "SR5.TestResults.AttackBlockedByHardenedArmor",
        }
    ];

    private getNoDamageCondition(): PhysicalDefenseNoDamageCondition|undefined {
        return this.noDamageConditions.find(({ test }) => test());
    }

    override get failureLabel(): Translation {
        return this.getNoDamageCondition()?.label || super.failureLabel;
    }

    override async processResults() {
        await super.processResults();

        await this.applyActorEffectsForDefense();
    }

    override async processSuccess() {
        this.data.modifiedDamage = CombatRules.modifyDamageAfterMiss(this.data.incomingDamage);

        await super.processSuccess();
    }

    override async processFailure() {
        if (!this.actor) return;

        if(this.getNoDamageCondition()) {
            this.data.modifiedDamage = CombatRules.modifyDamageAfterMiss(this.data.incomingDamage, true);
        } else {
            this.data.modifiedDamage = CombatRules.modifyDamageAfterHit(this.actor, this.against.hits.value, this.hits.value, this.data.incomingDamage);
        }

        await super.processFailure();
    }

    override async afterFailure() {
        await super.afterFailure();

        // If attack hits but does no damage, don't perform the follow-up physical resist test
        if(this.getNoDamageCondition()) {
            return;
        }

        const test = await TestCreator.fromOpposedTestResistTest(this, this.data.options);
        if (!test) return;
        await test.execute();
    }

    /**
     * Increase the actors multi defense modifier.
     */
    async applyActorEffectsForDefense() {
        if (!this.actor) return;
        if (this.isUnavoidableContactPreparation || this.isAbandonedBody) return;
        // Using Edge on a defense isn't another defense.
        if (this.beforeEdge) return;

        return this.actor.calculateNextDefenseMultiModifier();
    }
}
