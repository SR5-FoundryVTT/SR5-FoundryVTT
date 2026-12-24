import { MatrixSpottingFlow } from '../vision/augmentedReality/MatrixSpottingFlow';
import { Helpers } from '../helpers';
import { SR5Item } from '../item/SR5Item';
import { FLAGS, SR, SYSTEM_NAME } from '../constants';
import { ModifiableValue } from '../mods/ModifiableValue';
import { DataDefaults } from '../data/DataDefaults';
import { SkillFieldPrep } from './prep/functions/SkillFieldPrep';
import { SR5 } from "../config";
import { CharacterPrep } from "./prep/CharacterPrep";
import { SpiritPrep } from "./prep/SpiritPrep";
import { SpritePrep } from "./prep/SpritePrep";
import { VehiclePrep } from "./prep/VehiclePrep";
import { DocumentSituationModifiers } from "../rules/DocumentSituationModifiers";
import { SkillRules } from "../rules/SkillRules";
import { ICPrep } from "./prep/ICPrep";
import { InventoryFlow } from "./flows/InventoryFlow";
import { ModifierFlow } from "./flows/ModifierFlow";
import { TestCreator } from "../tests/TestCreator";
import { AttributeOnlyTest } from "../tests/AttributeOnlyTest";
import { RecoveryRules } from "../rules/RecoveryRules";
import { CombatRules } from '../rules/CombatRules';
import { allApplicableDocumentEffects, allApplicableItemsEffects } from '../effects';
import { ConditionRules, DefeatedStatus } from '../rules/ConditionRules';
import { TeamworkMessageData } from './flows/TeamworkFlow';
import { SR5ActiveEffect } from '../effect/SR5ActiveEffect';
import { ActionRollType, DamageType } from '../types/item/Action';
import { AttributeFieldType, AttributesType, EdgeAttributeFieldType } from '../types/template/Attributes';
import { LimitFieldType } from '../types/template/Limits';
import { ConditionType } from '../types/template/Condition';
import { OverflowTrackType, TrackType } from '../types/template/ConditionMonitors';
import { ActorArmorType } from '../types/template/Armor';
import { InventoryType } from '../types/actor/Common';
import { SkillRollOptions } from '../types/rolls/ActorRolls';
import { FireModeType } from '../types/flags/ItemFlags';
import { Migrator } from '../migrator/Migrator';
import { OverwatchStorage } from '../storage/OverwatchStorage';
import { DamageApplicationFlow } from './flows/DamageApplicationFlow';
import { MatrixNetworkFlow } from '../item/flows/MatrixNetworkFlow';
import { ActorMarksFlow } from './flows/ActorMarksFlow';
import { SetMarksOptions } from '../storage/MarksStorage';
import { ActorRollDataFlow } from './flows/ActorRollDataFlow';
import { MatrixICFlow } from './flows/MatrixICFlow';
import { ActorArmorFlow } from './flows/ActorArmorFlow';
import { RollDataOptions } from '../item/Types';
import { RiggerFlow } from '../flows/RiggerFlow';
import { MatrixRebootFlow } from '../flows/MatrixRebootFlow';
import { PackItemFlow } from '../item/flows/PackItemFlow';
import { MatrixRules } from '@/module/rules/MatrixRules';
import { MatrixTargetingFlow } from '@/module/flows/MatrixTargetingFlow';
import { StorageFlow } from '@/module/flows/StorageFlow';
import { ActorOwnershipFlow } from '@/module/actor/flows/ActorOwnershipFlow';
import { LinksHelpers } from '@/module/utils/links';
import type { InitiativeModeOptions } from '../combat/SR5Combatant';
import { CreateActorFlow } from './flows/CreateActorFlow';
import type { SR5ActorCreateOptions } from './flows/CreateActorFlow';
import { SkillNamingFlow } from '@/module/flows/SkillNamingFlow';
import { SkillFieldType } from '../types/template/Skills';
import { IconAssign } from 'src/module/apps/iconAssigner/IconAssign';

interface TypedItemMap extends Omit<Map<Item.ConfiguredSubType, SR5Item[]>, 'get' | 'set'> {
    get: <K extends Item.ConfiguredSubType>(key: K) => SR5Item<K>[] | undefined;
    set: <K extends Item.ConfiguredSubType>(key: K, value: SR5Item<K>[]) => this;
}

/**
 * The general Shadowrun actor implementation, which currently handles all actor types.
 *
 * To easily access ActorData without any typing issues us the SR5Actor.asType("IC") helpers.
 * They are set up in a way that will handle both error management and type narrowing.
 * Example:
 * <pre><code>
 *     const actor = game.actors.get('randomId');
 *     const IC = actor.asType("IC");
 *     if (!IC) return;
 *     // IC.type === 'IC'
 *     // IC.system as ICData
 * </code></pre>
 *
 */
export class SR5Actor<SubType extends Actor.ConfiguredSubType = Actor.ConfiguredSubType> extends Actor<SubType> {
    // This is the default inventory name and label for when no other inventory has been created.
    defaultInventory: InventoryType = {
        name: 'Carried',
        type: '',
        label: 'SR5.Labels.Inventory.Carried',
        itemIds: [],
        showAll: false
    }
    // This is a dummy inventory
    allInventories: InventoryType = {
        name: 'All',
        type: 'all',
        label: 'SR5.Labels.Inventory.All',
        itemIds: [],
        showAll: true
    }

    // Allow users to access to tests creation.
    tests: typeof TestCreator = TestCreator;

    // Holds all operations related to this actors inventory.
    inventory: InventoryFlow;
    // Holds all operations related to fetching an actors modifiers.
    modifiers: ModifierFlow;

    // Quick access for all items of a type.
    itemsForType = new Map<Item.ConfiguredSubType, SR5Item[]>() as TypedItemMap;

    constructor(data: Actor.CreateData<SubType>, context?: Actor.ConstructionContext) {
        super(data, context);

        this.inventory = new InventoryFlow(this);
        this.modifiers = new ModifierFlow(this);
    }

    getOverwatchScore() {
        return OverwatchStorage.getOverwatchScore(this);
    }

    async setOverwatchScore(value) {
        return OverwatchStorage.setOverwatchScore(this, value);
    }

    static override migrateData(source: any) {
        Migrator.migrate("Actor", source);
        return super.migrateData(source);
    }

    static override getDefaultArtwork(actorData?: Actor.CreateData): Actor.GetDefaultArtworkReturn {
        const fallback = super.getDefaultArtwork(actorData);
        if (!actorData || actorData.img) return fallback;

        const assignedImage = IconAssign.iconAssign(actorData);
        if (!assignedImage) return fallback;

        return { img: assignedImage, texture: { src: assignedImage } };
    }

    /** Share skill pack reads across a creation. */
    static override async createDocuments(
        data: Actor.CreateInput[],
        operation?: Actor.Database.CreateDocumentsOperation,
    ) {
        return PackItemFlow.withSkillPackCache(async () => await super.createDocuments(data, operation));
    }

    /**
     * Lifecycle hook called before an actor document is created.
     *
     * NOTE: Hook is both called for creating and cloning / duplicating actor documents.
     *
     * @param data The initial data object provided to the document creation request
     * @param options Additional options which modify the creation request
     * @param user The User requesting the document creation
     */
    override async _preCreate(...args: Parameters<Actor<SubType>['_preCreate']>) {
        const [data, options] = args;
        await super._preCreate(...args);

        // A copy of a projecting actor has no astral form of its own.
        if (this.getFlag(SYSTEM_NAME, FLAGS.AstralProjecting)) {
            this.updateSource({
                system: { initiative: { perception: 'meatspace' } },
                [`flags.${SYSTEM_NAME}.-=${FLAGS.AstralProjecting}`]: null,
            } as any);
        }

        // Abort skill creation data injection when duplicating
        if (foundry.utils.getProperty(data, '_stats.duplicateSource')) return;

        // Inject after duplication, leaving duplicated tests
        CreateActorFlow.injectEmbeddedItemActionTests(this);

        // Abort if a skillset was already assigned (e.g. during Chummer import)
        if (foundry.utils.getProperty(data, 'system.skillset')) return;
        // Abort when the creation request opted out of default skills
        if ((options as SR5ActorCreateOptions | undefined)?.skipDefaultSkills) return;
        await CreateActorFlow.addDefaultActorSkillset(this, data);
    }

    override async update(
        data: Actor.UpdateInput,
        operation?: Actor.Database.UpdateOneDocumentOperation,
    ) {
        await Migrator.updateMigratedDocument(this);
        return super.update(data, operation);
    }

    override async _preUpdate(...args: Parameters<Actor['_preUpdate']>) {
        if (this.isType('vehicle')) {
            (args[1] as unknown as Record<string, unknown>)._sr5PrevDriverUuid = this.system.driver;
        }
        return super._preUpdate(...args);
    }

    override _onUpdate(...args: Parameters<Actor['_onUpdate']>) {
        super._onUpdate(...args);

        if (this.isType('vehicle')) {
            const [changed, options] = args;
            const changedSystem = (changed as { system?: { controlMode?: unknown; driver?: unknown } }).system;
            if (changedSystem?.controlMode !== undefined || changedSystem?.driver !== undefined) {
                const driver = this.getVehicleDriver();
                if (driver?.sheet?.rendered) void driver.sheet.render();

                const prevUuid = (options as unknown as Record<string, unknown>)?._sr5PrevDriverUuid as string | undefined;
                if (prevUuid && prevUuid !== this.system.driver) {
                    const prevDriver = fromUuidSync(prevUuid);
                    if (prevDriver instanceof SR5Actor && prevDriver.sheet?.rendered) void prevDriver.sheet.render();
                }
            }
        }
    }

    override async updateEmbeddedDocuments<EmbeddedName extends Actor.Embedded.Name>(
        embeddedName: EmbeddedName,
        updates: foundry.abstract.Document.UpdateDataForName<EmbeddedName>[] = [],
        operation?: foundry.abstract.Document.Database.UpdateOperationForName<EmbeddedName>,
    ) {
        await Migrator.updateMigratedEmbeddedDocuments(this, embeddedName, updates);
        return super.updateEmbeddedDocuments(embeddedName, updates, operation);
    }

    /**
     * General data preparation order.
     * Check base, embeddedEntities and derived methods (see super.prepareData implementation for order)
     * Only implement data preparation here that doesn't fall into the other three categories.
     */
    override prepareData() {
        super.prepareData();
    }

    /**
     *  Prepare base data. Be careful that this ONLY included data not in need for item access.
     *  Check Actor and ClientDocumentMixin.prepareData for order of data prep.
     *
     *  Shadowrun data preparation is separate from the actor entity see the different <>Prep classes like
     *  CharacterPrep
     */
    override prepareBaseData() {
        super.prepareBaseData();

        this.prepareItemsForType();
        this.prepareSkills();

        if (this.isType('character'))
            CharacterPrep.prepareBaseData(this.system);
        else if (this.isType('spirit'))
            SpiritPrep.prepareBaseData(this.system);
        else if (this.isType('sprite'))
            SpritePrep.prepareBaseData(this.system);
        else if (this.isType('vehicle'))
            VehiclePrep.prepareBaseData(this.system);
        else if (this.isType('ic'))
            ICPrep.prepareBaseData(this.system);
    }

    /**
     * prepare embedded entities. Check ClientDocumentMixin.prepareData for order of data prep.
     */
    override prepareEmbeddedDocuments() {
        // This will apply ActiveEffects, which is okay for modify (custom) effects, however add/multiply on .value will be
        // overwritten.
        super.prepareEmbeddedDocuments();

        // NOTE: Hello there! Should you ever be in need of calling the grand parents methods, maybe to avoid applyActiveEffects,
        //       look at this beautiful piece of software and shiver in it's glory.
        // ClientDocumentMixin(class {}).prototype.prepareEmbeddedDocuments.apply(this);
    }

    /**
     * Should some ActiveEffects need to be excluded from the general application, do so here.
     * @param {string} phase The application phase under which changes are to be applied.
     * @override
     */
    override applyActiveEffects(phase?: ActiveEffect.ChangePhase) {
        phase ??= 'initial';

        // Errors during change application will stop that process and cause a broken sheet.
        try {
            super.applyActiveEffects(phase);
        } catch (error) {
            console.error(`Shadowrun5e | Some effect changes could not be applied and might cause issues. Check effects of actor (${this.name}) / id (${this.id})`);
            console.error(error);
            ui.notifications?.error(`See browser console (F12): Some effect changes could not be applied and might cause issues. Check effects of actor (${this.name}) / id (${this.id})`);
        }
    }

    /**
     * Get all ActiveEffects applicable to this actor.
     *
     * The system uses a custom method of determining what ActiveEffect is applicable that doesn't
     * use default FoundryVTT allApplicableEffect.
     *
     * The system has additional support for:
     * - taking actor effects from items (apply-To actor)
     * - having effects apply that are part of a targeted action against this actor (apply-To targeted_actor)
     *
     * NOTE: FoundryVTT applyActiveEffects will check for disabled effects.
     */
    override *allApplicableEffects() {
        for (const effect of allApplicableDocumentEffects(this, { applyTo: ['actor', 'targeted_actor'], includeInactive: true })) {
            yield effect;
        }

        for (const effect of allApplicableItemsEffects(this, { applyTo: ['actor'], includeInactive: true })) {
            yield effect;
        }
    }

    /**
     * All active effects of this actor and its items, whatever they apply to.
     *
     * Foundry reads this list to draw the icons on the token and in the combat tracker. Its own version
     * uses allApplicableEffects, which only returns effects that change the actor itself. Effects on tests or
     * modifiers, such as Running, need their icon as well.
     *
     * Effects meant only for another, targeted actor are left out.
     */
    override get appliedEffects(): ActiveEffect.Stored[] {
        const effects = [...allApplicableDocumentEffects(this), ...allApplicableItemsEffects(this)] as ActiveEffect.Stored[];
        return effects.filter(effect => effect.active && effect.appliesToLocalActor);
    }

    /**
     * All active effects with a limited duration, see appliedEffects.
     */
    override get temporaryEffects(): ActiveEffect.Stored[] {
        return this.appliedEffects.filter(effect => effect.isTemporary);
    }

    /**
     * prepare embedded entities. Check ClientDocumentMixin.prepareData for order of data prep.
     *
     * At the moment general actor data preparation has been moved to derived data preparation, due it's dependence
     * on prepareEmbeddedEntities and prepareEmbeddedItems for items modifying attribute values and more.
     */
    override prepareDerivedData() {
        super.prepareDerivedData();

        const items = this.items as unknown as SR5Item[];
        // General actor data preparation has been moved to derived data, as it depends on prepared item data.
        if (this.isType('character'))
            CharacterPrep.prepareDerivedData(this.system, items);
        else if (this.isType('spirit'))
            SpiritPrep.prepareDerivedData(this.system, items);
        else if (this.isType('sprite'))
            SpritePrep.prepareDerivedData(this.system, items);
        else if (this.isType('vehicle'))
            VehiclePrep.prepareDerivedData(this.system, items);
        else if (this.isType('ic'))
            // The network only knows the actor an unlinked token was made from.
            ICPrep.prepareDerivedData(this.system, items, this.hasHost() || !!this.token?.baseActor?.hasHost());
    }

    /**
     * Prepare simple to use hash maps to retrieve specific items quickly.
     *
     * The typical map would match the item type to their items on this actor.
     */
    prepareItemsForType() {
        this.itemsForType = new Map();

        // Prepare with all item types to avoid errors beacuse an actor misses a type.
        for (const type of Object.keys(game.model.Item) as Item.ConfiguredSubType[]) {
            this.itemsForType.set(type, []);
        }

        for (const item of this.items) {
            const items = this.itemsForType.get(item.type)!;
            items.push(item);
            this.itemsForType.set(item.type, items);
        }
    }

    /**
     * Prepare skill items for easy use and access.
     */
    prepareSkills() {
        const skills = this.itemsForType.get('skill');
        if (!skills) return;

        this.system.skills = SkillFieldPrep.prepareActorSkills(skills);
    }

    /*
     * Some actors have skills, some don't. While others don't have skills but derive skill values from their ratings.
     */
    findActiveSkill(skillName?: string): SkillFieldType | undefined {
        if (!skillName) return;

        const skills = this.getActiveSkills();
        const skill = skills[skillName];
        if (skill) return skill;
    }

    findAttribute(id?: string): AttributeFieldType | undefined {
        if (id === undefined) return;
        const attributes = this.getAttributes();
        if (!attributes) return;
        return attributes[id] as AttributeFieldType | undefined;
    }

    findVehicleStat(statName: string): AttributeFieldType | undefined {
        return this.getVehicleStats()?.[statName] as AttributeFieldType | undefined;
    }

    findLimitFromAttribute(this: SR5Actor, attributeName?: string): LimitFieldType | undefined {
        if (attributeName === undefined) return undefined;
        const attribute = this.findAttribute(attributeName);
        if (!attribute?.limit) return undefined;
        return this.findLimit(attribute.limit);
    }

    findLimit(this: SR5Actor, limitName?: string): LimitFieldType | undefined {
        if (!limitName || !('limits' in this.system)) return undefined;
        return this.system.limits?.[limitName] as LimitFieldType | undefined;
    }

    getWoundModifier(this: SR5Actor): number {
        if (!this.system.wounds?.value) return 0;
        return -1 * this.system.wounds.value;
    }

    /** Use edge on actors that have an edge attribute.
     *
     * NOTE: This doesn't only include characters but spirits, critters and more.
     */
    async useEdge(this: SR5Actor, by = -1) {
        const edge = this.getEdge();
        if (edge?.value === 0) return;
        // NOTE: There used to be a bug which could lower edge usage below zero. Let's quietly ignore and reset. :)
        const usesLeft = edge.uses > 0 ? edge.uses : by * -1;

        const uses = Math.min(edge.value, usesLeft + by);

        await this.update({ system: { attributes: { edge: { uses } } } });
    }

    getEdge(this: SR5Actor): EdgeAttributeFieldType {
        return this.system.attributes.edge;
    }

    /**
     * Return armor worn by this actor.
     *
     * @param damage If given will be applied to the armor to get modified armor.
     * @returns Armor or modified armor.
     */
    getArmor(damage?: DamageType): ActorArmorType {
        const armor = ("armor" in this.system) ? this.system.armor : undefined;
        return ActorArmorFlow.getArmor(armor, damage);
    }

    getMatrixDevice(this: SR5Actor) {
        return this.system.matrix?.device ? this.items.get(this.system.matrix.device) : undefined;
    }

    /**
     * Reboot this actors living or device based persona.
     */
    async rebootPersona() {
        return MatrixRebootFlow.rebootPersona(this);
    }

    /**
     * Given a persona actor, check if this persona is visible to this actor.
     *
     * This can change change based on distance, if the persona is running silent and if it's been found
     * throuhgh matrix perception or other means.
     *
     * TODO: Matrix Perception for silent personas
     * TODO: Visible through marks placed by silent persona on this actor
     *
     * @param persona The persona to check visibility for.
     */
    matrixPersonaIsVisible(persona: SR5Actor) {
        const matrixData = this.matrixData();
        if (!matrixData) return false;

        const targetMatrixData = persona.matrixData();
        if (!targetMatrixData) return false;

        // Assume each actor only has the one token.
        const deckerToken = this.getToken();
        const targetToken = persona.getToken();
        // No decker token, means sidebar actor is looking. Should see all token targets...
        if (!MatrixTargetingFlow.canSeeIcon(this, persona)) return false;
        if (!deckerToken) return true;
        // No target token, means something is broken, as we expect token personas here.
        if (!targetToken) {
            console.error(`Shadowrun5e | Persona ${persona.name} has no token, but is being checked for token visibility. This should not happen, as the persona parameter is expected to be taken from a token actor.`);
            return false;
        }

        if (MatrixSpottingFlow.knows(this, persona)) return true;
        if (persona.isRunningSilent() || MatrixSpottingFlow.isLost(this, persona)) return false;
        if (!MatrixTargetingFlow.sharesHost(this, persona) && Helpers.measureTokenDistance(deckerToken, targetToken) > 100) return false;
        MatrixSpottingFlow.spot(this, persona);
        return true;
    }
    getFullDefenseAttribute(this: SR5Actor): AttributeFieldType | undefined {
        if (this.isType('vehicle')) {
            return this.findVehicleStat('pilot');
        } else if (this.isType('character')) {
            let att = this.system.full_defense_attribute;
            if (!att) att = 'willpower';
            return this.findAttribute(att);
        }
        return undefined;
    }

    /**
     * Get the Attribute to add when making a Full Matrix Defense
     */
    getMatrixFullDefenseAttribute(this: SR5Actor): AttributeFieldType | undefined {
        if (this.isType('vehicle')) {
            return this.findVehicleStat('pilot');
        } else if (this.isType('character')) {
            let att = this.system.matrix_full_defense_attribute;
            if (!att) att = 'willpower';
            return this.findAttribute(att);
        }
        return undefined;
    }

    getEquippedWeapons(): SR5Item[] {
        return this.items.filter((item: SR5Item) => item.isEquipped() && item.isType('weapon'));
    }

    /**
     * Amount of recoil compensation this actor has available (without the weapon used).
     */
    recoilCompensation(this: SR5Actor): number {
        return this.system.values && "recoil_compensation" in this.system.values ? this.system.values.recoil_compensation.value : 0;
    }

    /**
     * Current recoil compensation with current recoil included.
     *
     * @returns A positive number or zero.
    */
    get currentRecoilCompensation(): number {
        return Math.max(this.recoilCompensation() - this.recoil(), 0);
    }

    /**
     * Amount of progressive recoil this actor has accrued.
     */
    recoil(this: SR5Actor): number {
        return this.system.values && "recoil" in this.system.values ? this.system.values.recoil.value : 0;
    }

    getAttributes(this: SR5Actor): AttributesType {
        return this.system.attributes;
    }

    /**
     * Return the given attribute, no matter its source.
     *
     * For characters and similar this will check their attributes.
     * For Matrix Users, it will return the matrix attribute.
     * For vehicles this will also return their vehicle stats.

     * @param name An attribute or other stats name.
     * @param options
     * @returns Note, this can return undefined. It is not typed that way, as it broke many things. :)
     */
    getAttribute(name: string, options?: { rollData?: SR5Actor['system'] }): AttributeFieldType {
        const rollData = options?.rollData ?? this.getRollData({copySystem: true});
        // First check vehicle stats, as they don't always exist.
        const stats = rollData.vehicle_stats ?? this.getVehicleStats();
        if (stats?.[name]) return stats[name] as AttributeFieldType;

        // Finally, check general attributes.
        const attributes = rollData.attributes ?? this.getAttributes();
        return attributes[name] as AttributeFieldType;
    }

    getLimit(this: SR5Actor, name: string): LimitFieldType | undefined {
        return this.system.limits?.[name] as LimitFieldType | undefined;
    }

    /**
     * Determine if this actor is a grunt enemy.
     *
     * @returns true will determine it to be a grunt.
     */
    isGrunt(this: SR5Actor): boolean {
        return Boolean(this.system.is_npc && this.system.npc?.is_grunt);
    }

    /** Return actor type, which can be different kind of actors from 'character' to 'vehicle'.
     *  Please check SR5ActorType for reference.
     */
    isType<ST extends readonly Actor.ConfiguredSubType[]>(this: SR5Actor, ...types: ST): this is SR5Actor<ST[number]> {
        return types.includes(this.type);
    }

    asType<ST extends readonly Actor.ConfiguredSubType[]>(this: SR5Actor, ...types: ST): SR5Actor<ST[number]> | undefined {
        return types.some((t) => this.isType(t)) ? this : undefined;
    }

    /**
     * Determine if this actor is able to have natural damage recovery.
     * @returns true in case of possible natural recovery.
     */
    get hasNaturalRecovery(): boolean {
        return this.isType('character');
    }

    getVehicleTypeSkillName() {
        if (!("vehicleType" in this.system)) return;

        switch (this.system.vehicleType) {
            case 'air':
                return 'pilot_aircraft';
            case 'ground':
                return 'pilot_ground_craft';
            case 'water':
                return 'pilot_watercraft';
            case 'aerospace':
                return 'pilot_aerospace';
            case 'walker':
                return 'pilot_walker';
            case 'exotic':
                return 'pilot_exotic_vehicle';
        }
    }

    getVehicleTypeSkill(): SkillFieldType | undefined {
        if (!this.isType('vehicle')) return;

        const name = this.getVehicleTypeSkillName();
        return this.findActiveSkill(name);
    }

    get hasSkills(): boolean {
        return this.getSkills() !== undefined;
    }

    getSkills(this: SR5Actor) {
        return this.system.skills;
    }

    getActiveSkills(this: SR5Actor) {
        return this.system.skills.active;
    }

    getSkillGroups(this: SR5Actor) {
        return this.items.filter(item => item.isType('skill') && item.system.type === 'group') as SR5Item<'skill'>[];
    }

    getMasterUuid(): string | undefined {
        if (!this.isType('vehicle')) return;

        return this.system.master;
    }

    async setMasterUuid(masterLink: string | undefined): Promise<void> {
        if (!this.isType('vehicle')) return;

        await this.update({ system: { master: masterLink } });
    }

    /**
     * Determine if this actor can be part of a network.
     */
    get canBeSlave(): boolean {
        return this.isType('vehicle');
    }

    /**
     * Determine if this actor can be a matrix icon.
     */
    get canBeMatrixIcon(): boolean {
        if (this.isType('vehicle')) return true;
        if (this.hasPersona) return true;

        return false;
    }

    /**
     * Determine if this actor is connected to any matrix network
     * @returns true, if connected to a network
     */
    get hasNetwork() {
        return MatrixNetworkFlow.isSlave(this);
    }

    /**
     * The network (host/grid) this matrix actor is connected to.
     */
    get network() {
        return MatrixNetworkFlow.getMaster(this);
    }

    /**
     * Connect this actor to a host / grid
     *
     * @param network Must be an item of matching type
     */
    async connectNetwork(network: SR5Item) {
        await MatrixNetworkFlow.addSlave(network, this);

        if (this.isType('ic')) {
            await MatrixICFlow.connectToHost(network, this);
        }
    }

    /**
     * The Dice Pool Modifier for being connected to a Public Grid
     * - this function does not check IF we are connected, simply the dice pool modifier
     */
    getPublicGridModifier(this: SR5Actor) {
        const modifier = this.modifiers.totalFor('public_grid');
        return MatrixRules.publicGridModifier() + modifier;
    }

    /**
     * Disconnect this actor from a host / grid
     */
    async disconnectNetwork() {
        // General disconnection handling.
        await MatrixNetworkFlow.disconnectNetwork(this);

        // Actor type specific disconnection handling.
        switch (this.type) {
            case 'ic':
                await MatrixICFlow.disconnectFromHost(this);
                break;
        }
    }

    /**
     * Determine if this actors matrix icon is running silent.
     */
    isRunningSilent(): boolean {
        const matrixData = this.matrixData();
        if (!matrixData) return false;
        return matrixData.running_silent;
    }

    /**
     * Is this technology item any kind of offline?
     */
    isOfflineIcon(): boolean {
        if (this.isMatrixActor) return false;

        const matrixDevice = this.getMatrixDevice();
        if (!matrixDevice) return true;
        return matrixDevice.isOfflineIcon();
    }

    /**
     * Get if this actor can take biofeedback damage
     * - this takes into account VR status and actor type
     */
    get canTakeBiofeedbackDamage(): boolean {
        // we can't take biofeedback damage if we aren't using VR
        if (!this.isUsingVR) return false;
        // IC and Sprites can't take biofeedback damage
        return !this.isType('ic', 'sprite');
    }

    takesBiofeedbackDamageFrom(damage: DamageType) {
        if (!this.canTakeBiofeedbackDamage) return false;
        if (damage.type.value === 'matrix' && damage.biofeedback) {
            return true;
        }
        // TODO determine when jumped in to take biofeedback damage?
        return false;
    }

    /**
     * Determine if an actor can choose a special trait using the special field.
     */
    get hasSpecial(): boolean {
        return ['character', 'sprite', 'spirit'].includes(this.type);
    }

    /**
     * Determine if an actor can alter the special trait
     */
    get canAlterSpecial(): boolean {
        return this.hasSpecial && ['character'].includes(this.type);
    }

    /**
     * Determine if an actor can choose a full defense attribute
     */
    get hasFullDefense(): boolean {
        return ['character', 'vehicle', 'spirit'].includes(this.type);
    }

    /**
     * Determine if an actor is awakened / magical in some kind.
     */
    isAwakened(this: SR5Actor): boolean {
        return this.system.special === 'magic';
    }

    /**
     * This actor is emerged as a matrix native actor (Technomancers, Sprites)
     *
     */
    isEmerged(this: SR5Actor): boolean {
        if (this.isType('sprite')) return true;
        if (this.isType('character') && this.system.special === 'resonance') return true;

        return false;
    }

    /**
     * Return the full pool of a skill including attribute and possible specialization bonus.
     * @param name The name of the skill. Note that this can differ from what is shown in the skill list. If you're
     *                unsure about the id and want to search
     * @param options An object to change the behavior.
     *                The property specialization will trigger the pool value to be raised by a specialization modifier
     *                The property byLabel will cause the param skillId to be interpreted as the shown i18n label.
     */
    getPool(name: string, options = { specialization: false, byLabel: false }): number {
        const skillField = options.byLabel ? this.getSkillByLabel(name) : this.getSkill(name);
        if (!skillField) return 0;

        if (!skillField?.attribute) return 0;
        if (!SkillRules.allowRoll(skillField)) return 0;

        const attribute = this.getAttribute(skillField.attribute);

        if (SkillRules.mustDefaultToRoll(skillField) && SkillRules.allowDefaultingRoll(skillField)) {
            return SkillRules.defaultingModifier + attribute.value;
        }

        const specializationBonus = options.specialization ? SR.skill.SPECIALIZATION_MODIFIER : 0;
        return skillField.value + attribute.value + specializationBonus;
    }

    /**
     * Find a skill either by id or label.
     *
     * @param name Either the name or translated label (not the SR5.<label>-string)
     * @param options.byLabel when true search will try to match given skillId with the translated label
     * @param options.byId when true search for an actual item id in the derived system skill data.
     */
    getSkill(this: SR5Actor, name: string, options?: { byLabel?: boolean, byId?: boolean, rollData?: SR5Actor['system'] }) {
        // Retrieve skills from either roll or system data.
        const rollData = options?.rollData ?? this.getRollData({copySystem: true});
        const skills = rollData?.skills ?? this.getSkills();

        if (options?.byLabel)
            return this.getSkillByLabel(name, skills);
        if (options?.byId)
            return this.getSkillById(name, skills);

        return this.getSkillByKey(name, skills) ?? this.getSkillByName(name, skills) ?? this.getSkillByLabel(name, skills);
    }

    /**
     * Return the skill field matching the canonical skill key used in action data.
     *
     * For legacy skills this is typically the normalized compendium name, e.g.
     * `heavy_weapons`, while custom skills also share the same normalization.
     */
    getSkillByKey(key: string, skills: SR5Actor['system']['skills'] = this.getSkills()): SkillFieldType | undefined {
        if (!key) return;

        const activeSkill = skills.active[key];
        if (activeSkill) return activeSkill;

        for (const category of Object.values(skills.knowledge)) {
            const skill = category[key];
            if (skill) return skill;
        }

        return skills.language[key];
    }

    /**
     * Return the skill field matching given skill name.
     *
     * @param name Item id of a skill on the actor, used to create a skill field.
     */
    getSkillByName(name: string, skills: SR5Actor['system']['skills']): SkillFieldType | undefined {
        if (!name) return;

        let skillField = Object.values(skills.active).find(skill => skill.name === name);
        if (skillField) return skillField;
        skillField = Object.values(skills.knowledge).flatMap(category => Object.values(category)).find(skill => skill.name === name);
        if (skillField) return skillField;
        skillField = Object.values(skills.language).find(skill => skill.name === name);
        if (skillField) return skillField;
    }

    /**
     * Return the skill field matching the given skill item id
     *
     * @param id The skill item id to be looked for in the dervied system skill data.
     */
    getSkillById(id: string, skills: SR5Actor['system']['skills'] = this.getSkills()): SkillFieldType | undefined {
        if (!id) return;

        let skillField = Object.values(skills.active).find(skill => skill.id === id);
        if (skillField) return skillField;
        skillField = Object.values(skills.knowledge).flatMap(category => Object.values(category)).find(skill => skill.id === id);
        if (skillField) return skillField;
        skillField = Object.values(skills.language).find(skill => skill.id === id);
        if (skillField) return skillField;
    }

    /**
     * Search all skills for a matching already localized skill label.
     * NOTE: You should use getSkill if you have the skillId ready. Only use this for ease of use!
     *
     * @param label The translated output of the skill label or the name of the skill in question.
     * @return The first skill found with a matching translated label or name.
     */
    getSkillByLabel(label: string, skills: SR5Actor['system']['skills'] = this.getSkills()): SkillFieldType | undefined {
        if (!label) return;

        const possibleMatch = (skill: SkillFieldType): string => skill.label || skill.name;

        for (const skill of Object.values(skills.language)) {
            if (label === possibleMatch(skill))
                return skill;
        }

        for (const categoryKey in skills.knowledge) {
            const categorySkills = skills.knowledge[categoryKey] as SkillFieldType[];
            for (const skill of Object.values(categorySkills)) {
                if (label === possibleMatch(skill))
                    return skill;
            }
        }

        for (const skill of Object.values(skills.active)) {
            if (label === possibleMatch(skill))
                return skill;
        }
        return undefined;
    }

    /**
     * Prompt the current user for a generic roll.
     */
    async promptRoll() {
        await this.tests.promptSuccessTest();
    }

    /**
     * The general action process has currently no good way of injecting device ratings into the mix.
     * So, let's trick a bit.
     *
     * @param options
     */
    async rollDeviceRating(this: SR5Actor, options?: Shadowrun.ActorRollOptions) {
        const rating = this.system.matrix?.rating || 0;

        const showDialog = this.tests.shouldShowDialog(options?.event);
        const testCls = this.tests._getTestClass('SuccessTest')!;
        const test = new testCls(TestCreator._minimalTestData(), { actor: this }, { showDialog });

        // Build pool values.
        const pool = new ModifiableValue(test.pool);
        pool.add('SR5.Labels.ActorSheet.DeviceRating', rating);
        pool.add('SR5.Labels.ActorSheet.DeviceRating', rating);

        // Build modifiers values.
        ModifiableValue.setUnique(test.data.pool, 'SR5.ModifierTypes.Global', this.modifiers.totalFor('global'));

        return test.execute();
    }

    /**
     * Get an action from any pack with the given name, configured for this actor and let the caller handle it..
     *
     * @param packName The name of the item pack to search.
     * @param actionName The name within that pack.
     * @param options Success Test options
     * @returns the test instance after configuration and before it's execution.
     */
    async packActionTest(packName: Shadowrun.PackName, actionName: Shadowrun.PackActionName, options?: Shadowrun.ActorRollOptions) {
        const showDialog = this.tests.shouldShowDialog(options?.event);
        return this.tests.fromPackAction(packName, actionName, this, { showDialog });
    }

    /**
     * Roll an action from any pack with the given name.
     *
     * @param packName The name of the item pack to search.
     * @param actionName The name within that pack.
     * @param options Success Test options
     * @returns the test instance after it's been executed
     */
    async rollPackAction(packName: Shadowrun.PackName, actionName: Shadowrun.PackActionName, options?: Shadowrun.ActorRollOptions) {
        const test = await this.packActionTest(packName, actionName, options);

        if (!test) return console.error('Shadowrun 5e | Rolling pack action failed');

        return test.execute();
    }

    /**
     * Get an action as defined within the systems general action pack.
     *
     * @param actionName The action with in the general pack.
     * @param options Success Test options
     */
    async generalActionTest(actionName: Shadowrun.PackActionName, options?: Shadowrun.ActorRollOptions) {
        return this.packActionTest(SR5.packNames.GeneralActionsPack as Shadowrun.PackName, actionName, options);
    }

    /**
     * Get an action as defined within the systems general action pack.
     *
     * @param actionName The action with in the general pack.
     * @param options Success Test options
     */
    async matrixActionTest(actionName: Shadowrun.PackActionName, options?: Shadowrun.ActorRollOptions) {
        return this.packActionTest(SR5.packNames.MatrixActionsPack as Shadowrun.PackName, actionName, options);
    }

    /**
     * Create an action test for an action defined within the systems vehicle action pack.
     *
     * @param actionName The action within the vehicle pack.
     * @param options Success Test options
     */
    async vehicleActionTest(actionName: Shadowrun.PackActionName, options?: Shadowrun.ActorRollOptions) {
        return this.packActionTest(SR5.packNames.VehicleActionsPack as Shadowrun.PackName, actionName, options);
    }

    /**
     * Roll an action as defined within the systems general action pack.
     *
     * @param actionName The action with in the general pack.
     * @param options Success Test options
     */
    async rollGeneralAction(actionName: Shadowrun.PackActionName, options?: Shadowrun.ActorRollOptions) {
        const generalPackName = PackItemFlow.getGeneralActionsPackName();
        return this.rollPackAction(generalPackName, actionName, options);
    }

    /**
     * Roll an action as defined within the systems matrix action pack.
     *
     * @param actionName The action with in the general pack.
     * @param options Success Test options
     */
    async rollMatrixAction(actionName: Shadowrun.PackActionName, options?: Shadowrun.ActorRollOptions) {
        return this.rollPackAction(SR5.packNames.MatrixActionsPack as Shadowrun.PackName, actionName, options);
    }

    /**
     * Roll an action as defined within the systems vehicle action pack.
     *
     * @param actionName The action within the vehicle pack.
     * @param options Success Test options
     */
    async rollVehicleAction(actionName: Shadowrun.PackActionName, options?: Shadowrun.ActorRollOptions) {
        return this.rollPackAction(SR5.packNames.VehicleActionsPack as Shadowrun.PackName, actionName, options);
    }

    /**
     * Roll a skill test for a specific skill
     * @param name The skill name to be rolled
     * @param options Optional options to configure the roll.
     * @param options.byLabel true to search the skill by label as displayed on the sheet.
     * @param options.specialization true to configure the skill test to use a specialization.
     */
    async rollSkill(name: string, options: SkillRollOptions = {}) {
        console.info(`Shadowrun5e | Rolling skill test for ${name}`);

        const action = this.skillActionData(name, options);
        if (!action) return;
        if (options.threshold) {
            action.threshold = options.threshold
        }

        const showDialog = this.tests.shouldShowDialog(options.event);
        const test = await this.tests.fromAction(action, this, { showDialog });
        if (!test) return;

        return test.execute();
    }

    /**
     * Roll a general attribute test with one or two attributes.
     *
     * @param name The attributes name as defined within data
     * @param options Change general roll options.
     */
    async rollAttribute(name, options: Shadowrun.ActorRollOptions = {}) {
        console.info(`Shadowrun5e | Rolling attribute ${name} test from ${this.constructor.name}`);

        // Prepare test from action.
        const action = DataDefaults.createData('action_roll', { attribute: name, test: AttributeOnlyTest.name });
        const showDialog = this.tests.shouldShowDialog(options.event);
        const test = await this.tests.fromAction(action, this, { showDialog });
        if (!test) return;

        return test.execute();
    }

    /**
     * Build vehicle pilot action data for handling/speed click-roll behavior.
     */
    vehiclePilotActionData(limit: 'handling' | 'speed'): ActionRollType | undefined {
        if (!this.isType('vehicle')) return;

        const skillName = this.getVehicleTypeSkillName();
        if (!skillName) return;

        const action = this.skillActionData(skillName);
        if (!action) return;

        action.limit.attribute = limit;

        return action;
    }

    /**
     * Roll a vehicle pilot test using reaction + related pilot skill with a selected limit.
     */
    async rollVehiclePilotByLimit(limit: 'handling' | 'speed', options: Shadowrun.ActorRollOptions = {}) {
        const action = this.vehiclePilotActionData(limit);
        if (!action) return;

        const showDialog = this.tests.shouldShowDialog(options.event);
        const test = await this.tests.fromAction(action, this, { showDialog });
        if (!test) return;

        return test.execute();
    }

    /**
     * Roll an item action for this actor.
     * @param item The item action to roll
     * @param options General Roll options.
     */
    async rollItem(item: SR5Item, options: Shadowrun.ActorRollOptions = {}) {
        const showDialog = this.tests.shouldShowDialog(options.event);
        const test = await this.tests.fromItem(item, this, { showDialog });
        if (!test) return;

        return test.execute();
    }

    /**
     * Get a test from an item and let the caller handle execution.
     * @param item The action item to create the test from
     * @param options General roll options
     * @returns A test instance ready for execution.
     */
    async testFromItem(item: SR5Item, options: Shadowrun.ActorRollOptions = {}) {
        const showDialog = this.tests.shouldShowDialog(options.event);
        return this.tests.fromItem(item, this, { showDialog });
    }

    /**
     * Roll a skill test for a specific skill
     * @param skillId The id or label for the skill. When using a label, the appropriate option must be set.
     * @param options Optional options to configure the roll.
     * @param options.byLabel true to search the skill by label as displayed on the sheet.
     * @param options.specialization true to configure the skill test to use a specialization.
     */
    async startTeamworkTest(skillId: string, options?: ChatMessage.Database.CreateOperation) {
        console.info(`Shadowrun5e | Starting teamwork test for ${skillId}`);

        // Prepare message content.
        const templateData = {
            title: "Teamwork " + Helpers.getSkillTranslation(skillId),
            // Note: While ChatData uses ids, this uses full documents.
            speaker: {
                actor: this,
                token: this.token
            },
            participants: []
        };
        const content = await foundry.applications.handlebars.renderTemplate('systems/shadowrun5e/dist/templates/rolls/teamwork-test-message.hbs', templateData);
        // Prepare the actual message.
        const messageData = {
            user: game.user.id,
            speaker: {
                actor: this.id!,
                alias: game.user.name,
                token: this.token?.id ?? null
            },
            content,
            // Manually build flag data to give renderChatMessage hook flag access.
            // This test data is needed for all subsequent testing based on this chat messages.
            flags: {
                // Add test data to message to allow ChatMessage hooks to access it.
                [SYSTEM_NAME]: { [FLAGS.Test]: { skill: skillId } },
                'core.canPopout': true
            },
            sound: CONFIG.sounds.notification,
        } as const;

        const message = await ChatMessage.create(messageData, options);

        if (!message) return;

        return message;
    }

    /**
     * Roll a skill test for a specific skill
     * @param skillId The id or label for the skill. When using a label, the appropriate option must be set.
     * @param options Optional options to configure the roll.
     * @param options.byLabel true to search the skill by label as displayed on the sheet.
     * @param options.specialization true to configure the skill test to use a specialization.
     */
    async rollTeamworkTest(skillId: string, teamworkData: TeamworkMessageData, options: SkillRollOptions = {}) {
        console.info(`Shadowrun5e | Rolling teamwork test for ${skillId}`);

        const action = this.skillActionData(skillId, options);
        if (!action) return;
        if (!teamworkData.criticalGlitch) {
            ModifiableValue.addBase(action.limit, 'Teamwork', teamworkData.additionalLimit);
        }

        // Assistants add at most as many dice as the leader's skill rating, see SR5#49.
        const rating = this.getSkill(skillId, { byLabel: options.byLabel })?.value ?? 0;
        action.dice_pool_mod.push(
            DataDefaults.createData('change_entry', {
                name: "Teamwork",
                value: Math.min(teamworkData.additionalDice ?? 0, rating),
            })
        );

        const showDialog = this.tests.shouldShowDialog(options.event);
        const test = await this.tests.fromAction(action, this, { showDialog });
        if (!test) return;

        return test.execute();
    }

    /**
     * Is the given attribute id a matrix attribute
     */
    _isMatrixAttribute(attribute: string): boolean {
        return Object.hasOwn(SR5.matrixAttributes, attribute);
    }

    /**
     * Add matrix modifier values to the given modifier parts from whatever Value as part of
     * matrix success test.
     *
     * @param parts The Value.mod field as a PartsList
     * @param atts The attributes used for the success test.
     */
    _addMatrixParts(this: SR5Actor, parts: ModifiableValue, atts: string | string[]) {
        if (Helpers.isMatrix(atts)) {
            if (!this.system.matrix) return;

            // Apply general matrix modifiers based on commlink/cyberdeck status.
            const matrix = this.system.matrix;
            if (matrix.hot_sim) parts.addUnique('SR5.HotSim', 2);
            if (matrix.running_silent) parts.addUnique('SR5.RunningSilent', -2);
        }
    }

    /**
     * Remove matrix modifier values to the given modifier part
     *
     * @param parts A Value.mod field as a PartsList
     */
    _removeMatrixParts(parts: ModifiableValue) {
        ['SR5.HotSim', 'SR5.RunningSilent'].forEach(part => parts.remove(part));
    }

    /**
     * Build an action for the given skill id based on it's configured values.
     *
     * All action values are derived from the SkillField instead of the skill item
     * as field values can be modified by effect changes.
     *
     * @param name Any skill, no matter if active, knowledge or language
     * @param options Options on how to handle this action roll
     */
    skillActionData(name: string, options: SkillRollOptions = {}): ActionRollType | undefined {
        const byLabel = options.byLabel || false;
        const skill = this.getSkill(name, { byLabel });
        if (!skill) {
            console.error(`Shadowrun 5e | Skill ${name} is not registered of actor ${this.id}`);
            return;
        }

        const attribute = this.getAttribute(skill.attribute);
        const limit = skill.limit || attribute?.limit || '';
        const spec = options.specialization || false;
        const skillKey = SkillNamingFlow.nameToKey(skill.name) || name;

        // NOTE: Using id here might be an issue, as getSkill can inject other actors skills, causing neither
        //       the skill id to not be found on this actor. This can happen for vehicle / driver relationships.
        const getOpposedAction = (id: string) => {
            const item = this.items.get(id) as SR5Item<'skill'> | undefined;
            if (!item?.isType('skill')) return;
            // Copy to avoid any downstream changes causing skill data changes.
            return foundry.utils.deepClone(item.system.skill.action.opposed);
        }

        const action = DataDefaults.createData('action_roll', {
            skill: skillKey,
            spec,
            attribute: skill.attribute,
            limit: {
                attribute: limit,
                base_formula_operator: 'add',
            },

            test: 'SkillTest'
        });

        // Retrieve opposed from skill item, making sure not to break on missing skill id
        const opposed = getOpposedAction(skill.id);
        if (opposed) action.opposed = opposed;

        return action;
    }

    /**
     * Returns the most appropriate token document for the actor.
     *
     * Priority:
     * 1. Synthetic token (if this actor is synthetic).
     * 2. A controlled linked token on the canvas.
     * 3. Any linked token on the canvas.
     * 4. Null if no token is available.
     *
     * @returns The token document if available, otherwise null.
     */
    getToken(): TokenDocument | null {
        // This is a synthetic actor, return its token.
        if (this.token) return this.token;

        const linkedTokens = this.getActiveTokens(true);
        const controlled = canvas.tokens?.controlled?.find(t => linkedTokens.includes(t));

        // controlled & linked -> linked
        return controlled?.document ?? linkedTokens[0]?.document ?? null;
    }

    hasActivePlayerOwner(): boolean {
        const players = this.getActivePlayerOwners();
        return players.length > 0;
    }

    getActivePlayer(): User | null {
        if (!game.users) return null;
        if (!this.hasPlayerOwner) return null;

        for (const user of game.users.contents) {
            if (!user.active || user.isGM) {
                continue;
            }
            if (this.id === user.character?.id) {
                return user;
            }
        }

        return null;
    }

    getActivePlayerOwners(): User[] {
        return Helpers.getPlayersWithPermission(this, 'OWNER', true);
    }

    __addDamageToTrackValue(damage: DamageType, track: TrackType | OverflowTrackType | ConditionType): TrackType | OverflowTrackType | ConditionType {
        if (damage.value === 0) return track;
        if (track.value === track.max) return track;

        //  Avoid cross referencing.
        track = foundry.utils.duplicate(track) as TrackType | OverflowTrackType | ConditionType;

        track.value += damage.value;
        if (track.value > track.max) {
            // dev error, not really meant to be ever seen by users. Therefore no localization.
            console.error("Damage did overflow the track, which shouldn't happen at this stage. Damage has been set to max. Please use applyDamage.")
            track.value = track.max;
        }

        return track;
    }

    async _addDamageToDeviceTrack(damage: DamageType, device: SR5Item) {
        if (!device) return;

        let condition = device.getCondition();
        if (!condition) return damage;

        if (damage.value === 0) return;
        if (condition.value === condition.max) return;

        condition = this.__addDamageToTrackValue(damage, condition);

        await device.update({ system: { technology: { condition_monitor: condition } } });

    }

    /**
     * Apply damage to an actors main damage monitor / track.
     *
     * This includes physical and stun for meaty actors and matrix for matrix actors.
     *
     * Applying damage will also reduce the initiative score of an active combatant.
     *
     * Handles rule 'Changing Initiative' on SR5#160.
     *
     * @param damage The damage to be taken.
     * @param track The track to apply that damage to.
     */
    async _addDamageToTrack(damage: DamageType, track: TrackType | OverflowTrackType | ConditionType) {
        if (damage.value === 0) return;
        if (track.value === track.max) return;

        // Allow a wound modifier difference to be calculated after damage has been dealt.
        const woundsBefore = this.getWoundModifier();

        // Apply damage to track and trigger derived value calculation.
        track = this.__addDamageToTrackValue(damage, track);
        await this.update({ system: { track: { [damage.type.value]: track } } });

        // Apply any wounds modifier delta to an active combatant.
        const woundsAfter = this.getWoundModifier();
        const iniAdjustment = CombatRules.initiativeScoreWoundAdjustment(woundsBefore, woundsAfter);

        // Only actors that can have a wound modifier, will have a delta.
        if (iniAdjustment < 0 && game.combat)
            await game.combat.adjustActorInitiative(this, iniAdjustment);
    }

    /**
     * Apply damage to an actors physical overflow damage monitor / track.
     *
     * @param damage The damage to overflow.
     * @param track The track to overflow the damage into.
     * @returns
     */
    async _addDamageToOverflow(damage: DamageType, track: OverflowTrackType) {
        if (damage.value === 0) return;
        if (track.overflow.value === track.overflow.max) return;

        //  Avoid cross referencing.
        const overflow = foundry.utils.duplicate(track.overflow);

        // Don't over apply damage to the track overflow.
        overflow.value += damage.value;
        overflow.value = Math.min(overflow.value, overflow.max);

        await this.update({ system: { track: { [damage.type.value]: { overflow } } } });
    }

    /**
     * Heal damage on a given damage track. Be aware that healing damage doesn't equate to recovering damage
     * and will not adhere to the recovery rules.
     *
     * @param track What track should be healed?
     * @param healing How many boxes of healing should be done?
     */
    async healDamage(this: SR5Actor, track: DamageType['type']['value'], healing: number) {
        console.log(`Shadowrun5e | Healing ${track} damage of ${healing} for actor`, this);

        const trackField = this.system?.track?.[track] as TrackType | undefined;
        if (!trackField) return;
        const update: { value: number, overflow?: { value: number } } = { value: 0 };

        // Overflow boxes are the last damage taken and heal first.
        if (track === 'physical') {
            const overflow = (trackField as OverflowTrackType).overflow.value;
            const healedOverflow = Math.min(overflow, healing);
            update.overflow = { value: overflow - healedOverflow };
            healing -= healedOverflow;
        }
        update.value = Math.max(trackField.value - healing, 0);

        await this.update({ system: { track: { [track]: update } } });
        await this.applyDefeatedStatus();
    }

    async healStunDamage(healing: number) {
        await this.healDamage('stun', healing);
    }

    async healPhysicalDamage(healing: number) {
        await this.healDamage('physical', healing);
    }

    get canRecoverPhysicalDamage(): boolean {
        const stun = this.getStunTrack();
        if (!stun) return false
        return RecoveryRules.canHealPhysicalDamage(stun.value);
    }

    /**
     * Apply damage of any type to this actor. This should be the main entry method to applying damage.
     *
     * @param damage Damage to be applied
     */
    async addDamage(damage: DamageType) {
        await DamageApplicationFlow.addDamage(this, damage);
        await this.applyDefeatedStatus();
    }

    /**
     * Directly set the matrix damage track of this actor to a set amount.
     *
     * This is mainly used for manual user input on an actor sheet.
     *
     * This is done by resetting all tracked damage and applying one manual damage set.
     *
     * @param value The matrix damage to be applied.
     */
    async setMatrixDamage(value: number) {
        return DamageApplicationFlow.setMatrixDamage(this, value);
    }

    getStunTrack(this: SR5Actor): TrackType | undefined {
        return this.system.track && 'stun' in this.system.track ? this.system.track.stun : undefined;
    }

    getPhysicalTrack(this: SR5Actor): OverflowTrackType | undefined {
        return this.system.track && 'physical' in this.system.track ? this.system.track.physical : undefined;
    }

    /**
     * The matrix depends on actor type and possibly equipped matrix device.
     *
     * Use this method for whenever you need to access this actors matrix damage track as it's source might differ.
     */
    getMatrixTrack(this: SR5Actor): ConditionType | undefined {
        // Some actors will have a direct matrix track.
        if (this.system.track && "matrix" in this.system.track)
            return this.system.track.matrix;

        // Some actors will have a personal matrix condition monitor, like a device condition monitor.
        if (this.system.matrix)
            return this.system.matrix.condition_monitor;

        // Fallback to equipped matrix device.
        const device = this.getMatrixDevice();
        if (!device) return undefined;

        return device.getCondition();
    }

    /**
     * Get a set of all status effect IDs currently applied to this actor.
     * This collects all unique status IDs from the actor's active effects.
     */
    getStatusEffectsId() {
        return new Set([...(this.effects ?? [])].flatMap(e => [...e.statuses]));
    }

    /**
     * Depending on this actors defeated status, apply the correct effect and status.
     *
     * A status is only added when the actor is connected to a token.
     *
     * @param defeated Optional defeated status to be used. Will be determined if not given.
     */
    async applyDefeatedStatus(defeated?: DefeatedStatus) {
        // TODO: combat-utility-belt seems to replace the default status effects, causing some issue I don't yet understand.
        // thus a setting is added so GMs can turn it off if they handle it in another way

        if (!game.settings.get(SYSTEM_NAME, FLAGS.UseDamageCondition)) return;

        defeated ??= ConditionRules.determineDefeatedStatus(this);

        // Remove unapplicable defeated status, also from actors without a token on the viewed scene.
        await this.removeDefeatedStatus(defeated);

        if (!this.getToken()) return;

        // Apply the appropriate combatant status.
        if (defeated.unconscious || defeated.dying || defeated.dead) {
            await Promise.all(this.combatants.map(async c => c.update({ defeated: true })));
        } else {
            await Promise.all(this.combatants.map(async c => c.update({ defeated: false })));
            return;
        }
        const newStatus = defeated.dead ? 'dead' : 'unconscious';
        const effect = CONFIG.statusEffects.find(e => e.id === newStatus);

        // Avoid applying defeated status multiple times.
        if (!effect || this.effects.some(e => e.statuses.size === 1 && e.statuses.has(effect.id)))
            return;

        // Set effect as active, as we've already made sure it isn't.
        await this.toggleStatusEffect(newStatus, { overlay: true, active: true });
    }

    /**
     * Remove defeated status effects from this actor, depending on current status.
     *
     * @param defeated Optional defeated status to be used. Will be determined if not given.
     */
    async removeDefeatedStatus(defeated?: DefeatedStatus) {
        defeated = defeated ?? ConditionRules.determineDefeatedStatus(this);

        const removeStatus: string[] = [];
        if ((!defeated.unconscious && !defeated.dying) || defeated.dead) removeStatus.push('unconscious');
        if (!defeated.dead) removeStatus.push('dead');

        // Remove out old defeated effects.
        if (removeStatus.length) {
            const existing = this.effects.reduce<string[]>((arr, e) => {
                if ((e.statuses.size === 1) && e.statuses.some(status => removeStatus.includes(status))) arr.push(e.id);
                return arr;
            }, []);

            if (existing.length) await this.deleteEmbeddedDocuments('ActiveEffect', existing);
        }
    }

    /** Reduce the initiative of the actor in the currently open / selected combat.
     * Should a tokens actor be in multiple combats it will also only affect the currently open combat,
     * since that is what's set in game.combat
     *
     * TODO: There is an issue with linked actors that have multiple tokens placed, with each in different combats.
     *       The defense test needs to be done using the correct token, not just by the actor (from the sidebar).
     *       One could argue this to be correct behavior, just confusing with normal linked actor / token usage.
     */
    async changeCombatInitiative(modifier: number) {
        // No change needed for nothing to change.
        if (modifier === 0) return;

        const { combat } = game;
        if (!combat) {
            console.debug(`Shadowrun 5e | ${this.name} is in no active combat, so their initiative score stays as it is.`);
            return;
        }
        const combatant = combat.getActorCombatant(this);

        // Token might not be part of active combat.
        if (!combatant?.initiative) return;

        // While not prohibiting, inform user about missing resource.
        if (combatant.initiative + modifier < 0) {
            ui.notifications?.warn('SR5.MissingRessource.Initiative', { localize: true });
        }

        await combatant.adjustInitiative(modifier);
    }

    async setInitiativeMode(mode: InitiativeModeOptions): Promise<void> {
        if (!this.isType('character', 'spirit')) return;

        const currentPerception = this.system.initiative.perception;
        const fromMode = currentPerception !== 'matrix' ? currentPerception
            : (this.isUsingHotSim ? 'hot_sim' : 'cold_sim');

        if (fromMode === mode) return;

        const isMatrixMode = mode === 'cold_sim' || mode === 'hot_sim';
        const updateData = {
            system: {
                initiative: { perception: isMatrixMode ? 'matrix' : mode },
                // Matrix initiative uses VR. Clear both flags when leaving it so its
                // modifiers do not continue to apply in meatspace or astral mode.
                ...(this.system.matrix && {
                    matrix: {
                        vr: isMatrixMode,
                        hot_sim: mode === 'hot_sim',
                    },
                }),
            },
        } as const;

        await this.update(updateData);

        if (!this.inCombat) return;

        await Promise.all(
            this.combatants.map(async combatant => await combatant.applyModeChange(fromMode, mode))
        );
    }

    /**
     * Determine if this actor is an active combatant in the current combat.
     *
     * @returns true if the actor is a combatant with an initiative score, false otherwise.
     */
    get combatActive(): boolean {
        if (!game.combat) return false;
        const combatants = game.combat.getCombatantsByActor(this as Actor.Stored);
        return combatants.length > 0 && combatants.some(c => c.initiative != null);
    }

    get combatants() {
        if (!this.combatActive) return [];
        return game.combat!.getCombatantsByActor(this as Actor.Stored);
    }

    /**
     * Return the initiative score for a currently active combat
     *
     * @returns The score or zero.
     */
    get combatInitiativeScore(): number {
        if (!game.combat) return 0;
        const combatant = game.combat.getActorCombatant(this);
        return combatant?.initiative ?? 0;
    }

    getVehicleStats(this: SR5Actor) {
        return this.system.vehicle_stats;
    }

    /**
     * Check if the actor is controlled by a driver
     * @param controlModes (optional) - rigger, manual, or remote
     *  - if not provided, will test against all 3
     */
    isControlledByDriver(this: SR5Actor, ...controlModes: Exclude<Actor.SystemOfType<'vehicle'>['controlMode'], 'autopilot'>[]) {
        const vehicle = this.asType('vehicle');
        if (!vehicle) return false;
        if (!vehicle.hasDriver()) return false;
        // if we're in autopilot, the driver is not in control
        if (vehicle.system.controlMode === 'autopilot') return false;
        // if no control modes were provided, this assumes any control mode, we already checked autopilot so return true
        if (controlModes.length === 0) return true;
        // finally, verify the list provided includes our current control mode
        return controlModes.includes(vehicle.system.controlMode);
    }

    /** Add another actor as the driver of a vehicle to allow for their values to be used in testing.
     *
     * @param uuid An actors id. Should be a character able to drive a vehicle
     */
    async addVehicleDriver(uuid: string) {
        if (!this.isType('vehicle')) return;
        // don't allow adding yourself
        if (uuid === this.uuid) {
            ui.notifications?.warn('SR5.Notifications.VehicleCannotBeOwnDriver', { localize: true });
            return;
        }

        const driver = await fromUuid(uuid) as SR5Actor;
        if (!driver) return;

        // NOTE: In THEORY almost all actor types can drive a vehicle.
        // ... drek, in theory a drone could drive another vehicle even...

        await this.update({ system: { driver: driver.uuid } });
    }

    async removeVehicleDriver() {
        if (!this.isType('vehicle') || !this.hasDriver()) return;
        await this.update({ system: { driver: '' } });
    }

    hasDriver(): boolean {
        if (!this.isType('vehicle')) return false;

        return this.system.driver.length > 0;
    }

    /**
     * Get the Driver of a vehicle (if it is a vehicle)
     * - TODO this is used to determine ownership of a vehicle, we may want to make an actual ownership field or something in the future
     */
    getVehicleDriver(): SR5Actor | undefined {
        if (!this.isType('vehicle') || !this.hasDriver()) return;

        const driver = fromUuidSync(this.system.driver);
        // If no driver id is set, we won't get an actor and should explicitly return undefined.
        if (!driver || !(driver instanceof SR5Actor)) return undefined;
        return driver;
    }

    private _resolveJumpTargets(targetVehicle?: SR5Actor): { vehicle: SR5Actor | null; driver: SR5Actor | null } {
        const vehicle = targetVehicle || (this.isType('vehicle') ? this : null);
        const driver = this.isType('vehicle') ? (this.getVehicleDriver() || null) : this;
        return { vehicle, driver };
    }

    /**
     * Jump a rigger/character actor into a vehicle actor, or jump into a specified vehicle.
     */
    async jumpIn(targetVehicle?: SR5Actor) {
        const { vehicle, driver } = this._resolveJumpTargets(targetVehicle);
        if (vehicle && driver) {
            await RiggerFlow.jumpIn(driver, vehicle);
        }
    }

    /**
     * Jump out of a vehicle actor.
     */
    async jumpOut(targetVehicle?: SR5Actor) {
        const { vehicle, driver } = this._resolveJumpTargets(targetVehicle);
        if (vehicle) {
            await RiggerFlow.jumpOut(driver, vehicle);
        }
    }

    /**
     * Trigger forced ejection & dump shock for a jumped-in vehicle.
     */
    async ejectDriver(isDeviceDestroyed = false) {
        if (this.isType('vehicle')) {
            await RiggerFlow.ejectDriver(this, isDeviceDestroyed);
        }
    }

    /**
     * Toggle jump-in / jump-out state between driver and vehicle.
     */
    async toggleJumpIn(targetVehicle?: SR5Actor) {
        const { vehicle, driver } = this._resolveJumpTargets(targetVehicle);
        if (vehicle) {
            await RiggerFlow.toggleJumpIn(driver, vehicle);
        }
    }

    /**
     * Get the Technomancer that "owns" a sprite
     * - this is used to determine ownership for technomancers
     */
    getTechnomancer(this: SR5Actor): SR5Actor | undefined {
        if (!this.isType('sprite') || !this.hasTechnomancer()) return undefined;
        const actor = fromUuidSync(this.system.technomancerUuid);
        if (actor && actor instanceof SR5Actor) return actor;
        return undefined;
    }

    /**
     * Get the summoner of a spirit
     */
    getSummoner(this: SR5Actor): SR5Actor | undefined {
        if (!this.isType('spirit') || !this.system.summonerUuid) return undefined;
        const actor = fromUuidSync(this.system.summonerUuid);
        if (actor && actor instanceof SR5Actor) return actor;
        return undefined;
    }

    getControlRigRating(): number {
        if (!this.isType('character')) return 0;
        return ModifiableValue.calcTotal(this.system.values.control_rig_rating);
    }

    /**
     * Will return true if this ic type actor has been connected to a host.
     */
    hasHost(): boolean {
        if (!this.isType('ic')) return false;
        return MatrixNetworkFlow.isSlave(this);
    }

    /*
     * Is this actor currently using the VR matrix mode?
     */
    get isUsingVR(): boolean {
        const matrixData = this.matrixData();
        if (!matrixData) return false;
        return matrixData.vr;
    }

    /*
     * Is this actor currently using VR hot sim?
     *
     * An actor must be using VR to be able to use hot sim.
     */
    get isUsingHotSim(): boolean {
        if (!this.isUsingVR) return false;
        const matrixData = this.matrixData();
        if (!matrixData) return false;
        return matrixData.hot_sim;
    }

    /*
     * Is this actors persona currently being link locked?
     */
    get isLinkLocked(): boolean {
        const matrixData = this.matrixData();
        if (!matrixData) return false;
        return matrixData.link_locked;
    }

    /**
     * Add an actor as this spirit actor's summoner.
     * @param actor A character actor to be used as summoner
     */
    async addSummoner(actor: SR5Actor) {
        if (!this.isType('spirit') || !actor.isType('character')) return;
        await this.update({ system: { summonerUuid: actor.uuid } });
    }

    /**
     * Remove a summoner from this spirit actor.
     */
    async removeSummoner() {
        if (!this.isType('spirit')) return;
        await this.update({ system: { summonerUuid: null } });
    }

    /**
     * Add an actor as this sprites technomancers.
     * @param actor A character actor to be used as technomancer
     */
    async addTechnomancer(actor: SR5Actor) {
        if (!this.isType('sprite') || !actor.isType('character')) return;
        await this.update({ system: { technomancerUuid: actor.uuid } });
    }

    hasTechnomancer(this: SR5Actor) {
        return this.isType('sprite') && !!this.system.technomancerUuid;
    }

    /**
     * Remove a technomancer from this sprite actor.
     */
    async removeTechnomancer() {
        if (!this.isType('sprite')) return;
        await this.update({ system: { technomancerUuid: '' } });
    }

    /**
     * Get all situational modifiers from this actor.
     * NOTE: These will return selections only without higher level selections applied.
     *       You'll have to manually trigger .applyAll or apply what's needed.
     *
     * @param sourceToken Token at which to sample transient Region modifiers. Pass the originating
     * token when this actor has several placed tokens. If omitted or null, uses this.getToken().
     */
    getSituationModifiers(sourceToken?: TokenDocument | null): DocumentSituationModifiers {
        return DocumentSituationModifiers.getDocumentModifiers(this, sourceToken);
    }

    /**
     * Set all situational modifiers for this actor
     *
     * @param modifiers The DocumentSituationModifiers instance to save source modifiers from.
     *                  The actor will not be checked, so be careful.
     */
    async setSituationModifiers(modifiers: DocumentSituationModifiers) {
        await DocumentSituationModifiers.setDocumentModifiers(this, modifiers.source);
    }

    /**
     * Check if the current actor has matrix capabilities.
     */
    get isMatrixActor() {
        return 'matrix' in this.system;
    }

    /**
  * Check if the current actor has a Matrix persona.
  */
    get hasPersona(): boolean {
        return this.hasActorPersona() || this.hasDevicePersona();
    }

    /**
     * Check if the current actor is a matrix first class citizen.
     *
     * @returns true, when the actor lives in the matrix.
     */
    hasActorPersona(this: SR5Actor): boolean {
        return this.isType('vehicle', 'ic') || this.isEmerged();
    }

    /**
     * Check if the current actor has a normal persona given by an matrix device.
     *
     * @returns true, when the actor has an active persona.
     */
    hasDevicePersona(this: SR5Actor): boolean {
        const device = this.getMatrixDevice();
        return device !== undefined && !device.isLivingPersona();
    }

    /**
     * Check if the current actor has a active living persona.
     * If a technomancer uses a matrix device to connect with, they don't have a living persona!
     *
     * @returns true, when a technomancer uses their living persona
     */
    hasLivingPersona(this: SR5Actor): boolean {
        return !this.hasDevicePersona() && this.isEmerged();
    }

    /**
     * Retrieve all matrix devices of this actor that are equipped and set to wireless.
     */
    wirelessDevices() {
        return this.items.filter(item => item.isMatrixDevice && item.isEquipped() && item.isWireless());
    }

    hasWirelessDevices() {
        return this.wirelessDevices().length > 0;
    }

    /**
     * Check if this persona has any other wireless devices outside of the main persona device.
     */
    hasNonPersonaWirelessDevices() {
        const wirelessDevices = this.wirelessDevices();
        if (!this.hasPersona) return false;
        if (this.hasLivingPersona()) return wirelessDevices.length > 0;

        const personaDevice = this.getMatrixDevice();
        return wirelessDevices.some(device => device.id !== personaDevice?.id);
    }

    matrixData(this: SR5Actor) {
        return this.system.matrix;
    }

    /**
     * Change the amount of marks on the target by the amount of marks given, while adhering to min/max values.
     *
     *
     * @param target The Document the marks are placed on. This can be an actor (character, technomancer, IC) OR an item (Host)
     * @param marks The amount of marks to be placed
     * @param options Additional options that may be needed
     * @param options.overwrite Replace the current marks amount instead of changing it
     */
    async setMarks(target: SR5Actor | SR5Item | undefined, marks: number, options: SetMarksOptions = {}) {
        await ActorMarksFlow.setMarks(this, target, marks, options);
    }

    /**
     * Remove ALL marks placed by this actor and maybe disconnect from host / grid if necessary.
     */
    async clearMarks() {
        // Keep marks for later use
        const marks = this.marksData;
        await ActorMarksFlow.clearMarks(this);

        // Check if marks have been used to connect to host/grid
        // TODO: Refactor into MatrixNetworkFlow
        const network = this.network;
        if (!network) return;
        if (!marks) return;

        for (const { uuid } of marks)
            if (network.uuid === uuid)
                return this.disconnectNetwork();
    }

    /**
     * Remove ONE mark. If you want to delete all marks, use clearMarks instead.
     */
    async clearMark(uuid: string) {
        await ActorMarksFlow.clearMark(this, uuid);

        // Check if marks have been used to connect to host/grid
        // TODO: Refactor into MatrixNetworkFlow
        const network = this.network;
        if (!network) return;

        if (this.network?.uuid === uuid)
            return this.disconnectNetwork();
    }

    /**
     * Get all marks placed by this actor.
     * @returns
     */
    get marksData() {
        return this.matrixData()?.marks;
    }

    /**
     * Get amount of Matrix marks placed by this actor on this target.
     *
     * @param uuid Target uuid
     * @returns Amount of marks placed
     */
    getMarksPlaced(uuid: string) {
        return ActorMarksFlow.getMarksPlaced(this, uuid);
    }

    /**
     * Determine if this actor is the owner of the given UUID
     * - this will check for items and for actors in the case of Vehicles/Drones
     * @param uuid - uuid of the instance to check
     */
    isOwnerOf(uuid: string): boolean {
        return ActorOwnershipFlow.isOwnerOf(this, uuid);
    }

    /**
     * Return the document used to store marks placed for this actor.
     *
     * For a normal character/technomancer this will be the actor itself, though for others this can differ.
     *
     * These special cases are possible:
     * - IC with a host connected will provide the host item
     * - IC without a host will provide itself
     * - A vehicle within a PAN will provide the controlling actor
     *
     * @returns The document to retrieve all marks this actor has access to.
     */
    _getDocumentWithMarks(): SR5Actor | SR5Item | undefined | null {
        // CASE - IC marks are stored on their host item.
        if (this.isType('ic')) {
            return this.network;
        }
        // CASE - Vehicle marks are stored on their master actor.
        if (this.isType('vehicle')) {
            const master = this.master;
            return master?.actorOwner;
        }

        // DEFAULT CASE
        return this;
    }

    /**
     * Check if this actor is part of a Matrix network as a slave.
     */
    get hasMaster(): boolean {
        return this.canBeSlave && !!this.getMasterUuid();
    }

    /**
     * Get the master device of this matrix actor.
     *
     * This applies only to actors that act as matrix devices (vehicles).
     */
    get master(): SR5Item | null {
        return MatrixNetworkFlow.getMaster(this);
    }

    /**
     * Retrieve all documents this actor has a mark placed on, directly or indirectly.
     */
    getAllMarkedDocuments(): Shadowrun.MarkedDocument[] {
        const marksDevice = this._getDocumentWithMarks();
        if (!marksDevice) return [];
        const marks = marksDevice.marksData;
        if (!marks) return [];

        return ActorMarksFlow.getMarkedDocuments(marks);
    }

    /**
     * How many previous attacks has this actor been subjected to?
     *
     * @returns A positive number or zero.
     */
    previousAttacks(this: SR5Actor): number {
        return Math.max('multi_defense' in this.system.modifiers ? this.system.modifiers.multi_defense * -1 : 0, 0);
    }

    /**
     * Apply a new consecutive defense multiplier based on the amount of attacks given
     *
     * @param previousAttacks Attacks within a combat turn. If left out, will guess based on current modifier.
     */
    async calculateNextDefenseMultiModifier(previousAttacks: number = this.previousAttacks()) {
        console.debug('Shadowrun 5e | Applying consecutive defense modifier for. Last amount of attacks: ', previousAttacks);

        const automateDefenseMod = game.settings.get(SYSTEM_NAME, FLAGS.AutomateMultiDefenseModifier);
        if (!automateDefenseMod || !this.combatActive) return;

        const multiDefenseModi = CombatRules.defenseModifierForPreviousAttacks(previousAttacks + 1);
        await this.update({ system: { modifiers: { multi_defense: multiDefenseModi } } });
    }

    /**
     * Remove the consecutive defense per turn modifier.
     */
    async removeDefenseMultiModifier(this: SR5Actor) {
        const automateDefenseMod = game.settings.get(SYSTEM_NAME, FLAGS.AutomateMultiDefenseModifier);
        if (!automateDefenseMod || !this.combatActive) return;

        if (!('multi_defense' in this.system.modifiers) || this.system.modifiers.multi_defense === 0) return;

        console.debug('Shadowrun 5e | Removing consecutive defense modifier.', this);
        await this.update({ system: { modifiers: { multi_defense: 0 } } });
    }

    /**
     * Add a firemode recoil to the progressive recoil.
     *
     * @param fireMode Ranged Weapon firemode used to attack with.
     */
    async addProgressiveRecoil(fireMode: FireModeType) {
        const automateProgressiveRecoil = game.settings.get(SYSTEM_NAME, FLAGS.AutomateProgressiveRecoil);
        if (!automateProgressiveRecoil) return;

        if (!this.hasPhysicalBody) return;
        if (!fireMode.recoil) return;

        await this.addRecoil(fireMode.value);
    }

    /**
     * Add a flat value on top of existing progressive recoil
     * @param additional New recoil to be added, negative to reduce it
     */
    async addRecoil(this: SR5Actor, additional: number) {
        if (!this.system.values || !('recoil' in this.system.values)) return;
        // Build on the stored value, as effects apply on top of it.
        const base = Math.max(this.system.values.recoil.base + additional, 0);
        await this.update({ system: { values: { recoil: { base } } } });
    }

    /**
     * Clear whatever progressive recoil this actor holds.
     */
    async clearProgressiveRecoil(this: SR5Actor) {
        if (!this.hasPhysicalBody) return;
        if (!this.system.values || !('recoil' in this.system.values) || this.system.values.recoil.base === 0) return;
        await this.update({ system: { values: { recoil: { base: 0 } } } });
    }

    /**
     * Determine if the actor has a physical body
     *
     * @returns true, if the actor can interact with the physical plane
     */
    get hasPhysicalBody(): boolean {
        return this.isType('character', 'spirit', 'vehicle');
    }

    /**
     * Reset damage, edge, etc. and prepare this actor for a new run.
     */
    async resetRunData() {
        console.log(`Shadowrun 5e | Resetting actor ${this.name} (${this.id}) for a new run`);

        const updateData: Record<string, any> = {};

        if (this.isType('character', 'spirit', 'vehicle')) {
            updateData['system.track.physical.value'] = 0;
            updateData['system.track.physical.overflow.value'] = 0;
        }

        if (this.isType('character', 'spirit')) {
            updateData['system.track.stun.value'] = 0;
        }

        if (this.isType('character')) {
            updateData['system.attributes.edge.uses'] = this.getEdge().value;
        }

        if (this.isMatrixActor) await this.setMatrixDamage(0);
        if (this.hasPhysicalBody) {
            updateData['system.values.recoil.base'] = 0;
        }

        if (updateData) await this.update(updateData);
        await this.applyDefeatedStatus();

        return this.clearMarks();
    }

    /**
     * Will unequip all other items of the same type as the given item.
     *
     * It's not necessary for the given item to be equipped.
     *
     * @param toggledItem Input item that will be equipped while unequipping all others of the same type.
     */
    async equipOnlyOneItemOfType(toggledItem: SR5Item) {
        // Allow unequipping of the only equipped item.
        // This will leave all items as unequipped.
        if (toggledItem.isEquipped()) {
            await toggledItem.update({ system: { technology: { equipped: false } } });
            return
        }

        // Unequipp all other items, while equipping the given item.
        const sameTypeItems = this.items.filter(item => item.type === toggledItem.type);

        // For a set of items, assure only the selected is equipped.
        await this.updateEmbeddedDocuments('Item', sameTypeItems.map(item => ({
            _id: item.id,
            system: { technology: { equipped: item.id === toggledItem.id } }
        })));
    }

    icType(this: SR5Actor) {
        if (this.isType('ic')) {
            return this.system?.icType ?? '';
        }
        return '';
    }

    /**
     * Transparently build a set of roll data based on this actors type and status.
     *
     * Values for testing can depend on other actors and items.
     *
     * NOTE: Since getRollData is sync by default, we can´t retrieve compendium documents,
     *       resulting in fromUuidSync calls.
     *
     * @param options System specific options influencing roll data.
     */
    override getRollData(options: RollDataOptions = {}) {
        // Create a system data copy to avoid cross-contamination.
        // Vehicles always need one, since values of their driver and autosofts are injected. Foundry calls this
        // without options, even during data preparation, and would otherwise store those values on the vehicle.
        const copySystem = options.copySystem || this.isType('vehicle');
        const rollData = copySystem ? this.system.toObject(false) : super.getRollData();
        return ActorRollDataFlow.getRollData(this, rollData, options);
    }

    /**
     * Get the amount of damage each extra mark does when getting attacked in the matrix
     */
    getExtraMarkDamageModifier() {
        return MatrixRules.getExtraMarkDamageModifier() + this.modifiers.totalFor('mark_damage');
    }
    /**
     * Handle system specific things when this actor is being deleted
     * - NOTE that this does not apply to Token Actors. Those are handled through SR5TokenDocument
     * @param args
     */
    override async _preDelete(...args: Parameters<Actor["_preDelete"]>) {
        await StorageFlow.deleteStorageReferences(this);
        return super._preDelete(...args);
    }

    getSource() {
        return this.system.description.source ?? '';
    }

    get hasSource(): boolean {
        return !!this.getSource()
    }

    async openSource() {
        const source = this.getSource();
        await LinksHelpers.openSource(source);
    }

    favorites() {
        return new Set(this.system.favorites);
    }

    hiddenItems() {
        return new Set(this.system.hidden_items);
    }

    hasItemOfType(...types: Item.ConfiguredSubType[]): boolean {
        return this.items.filter(i => i.isType(...types)).length > 0;
    }
}
