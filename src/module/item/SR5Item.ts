import { RangedWeaponRules } from './../rules/RangedWeaponRules';
import { SR5Actor } from '../actor/SR5Actor';
import { createItemChatMessage } from '../chat';
import { DEFAULT_ROLL_NAME, FLAGS, SYSTEM_NAME } from '../constants';
import { DataDefaults } from '../data/DataDefaults';
import { Helpers } from '../helpers';
import { ModifiableValue } from '../mods/ModifiableValue';
import { TestCreator } from '../tests/TestCreator';
import type { OpposedTest } from '../tests/OpposedTest';
import { HostPrep } from './prep/HostPrep';
import { LinksHelpers } from '../utils/links';
import { TechnologyPrep } from './prep/functions/TechnologyPrep';
import { SinPrep } from './prep/SinPrep';
import { ActionPrep } from './prep/functions/ActionPrep';
import { RangePrep } from './prep/functions/RangePrep';
import { AdeptPowerPrep } from './prep/AdeptPowerPrep';
import { PreparationPrep } from './prep/PreparationPrep';
import { PreparationDecayFlow } from '../flows/PreparationDecayFlow';
import { ArmorPrep } from './prep/functions/ArmorPrep';

import { UpdateActionFlow } from './flows/UpdateActionFlow';
import { UpdateSkillFlow } from './flows/UpdateSkillFlow';
import { ActionResultType, ActionRollType, DamageType } from '../types/item/Action';
import { ItemAvailabilityFlow } from './flows/ItemAvailabilityFlow';
import { WarePrep } from './prep/WarePrep';
import { ConditionType } from '../types/template/Condition';
import { ComplexFormLevelType, FireModeType, FireRangeType, SpellForceType } from '../types/flags/ItemFlags';
import { Migrator } from '../migrator/Migrator';
import { MatrixNetworkFlow } from './flows/MatrixNetworkFlow';
import { ItemRollDataFlow } from './flows/ItemRollDataFlow';
import { ItemMarksFlow } from './flows/ItemMarksFlow';
import { ActorMarksFlow } from '../actor/flows/ActorMarksFlow';
import { AttributeFieldType } from '../types/template/Attributes';
import { RollDataOptions } from './Types';
import { SetMarksOptions } from '../storage/MarksStorage';
import { MatrixDeviceFlow } from './flows/MatrixDeviceFlow';
import { StorageFlow } from '@/module/flows/StorageFlow';
import { RiggerFlow } from '@/module/flows/RiggerFlow';
import { ModifiableValueType } from '../types/template/Base';
import { IconAssign } from 'src/module/apps/iconAssigner/IconAssign';
import { allApplicableDocumentEffects } from '../effects';
import { SR5ActiveEffect } from '../effect/SR5ActiveEffect';
import GetEmbeddedDocumentOptions = foundry.abstract.Document.GetEmbeddedDocumentOptions;
import { AoeFlow } from './flows/AoeFlow';
import { RiggingRules } from '@/module/rules/RiggingRules';

type OneOrMany<T> = T | T[];
const { fromUuid, fromUuidSync, mergeObject, expandObject } = foundry.utils;

/**
 * Implementation of Shadowrun5e items (owned, unowned and nested).
 *
 *       tamIf here: The current legacy nested items approach has been cleaned up a bit but is still causing some issues
 *       with typing and ease of use.
 *
 *       SR5Item.items currently overwrites foundries internal DocumentCollection mechanism of nested documents. Partially
 *       due to legacy reasons and since Foundry 0.8 SR5Item.update can't be used for nested items in items anymore.
 *
 *        At the moment this means, that this.actor can actually be an SR5Actor as well as an SR5Item, depending on who
 *       'owns' the nested item as they are created using Item.createOwned during the nested item prep phase.
 *
 *       For this reason SR5Item.actorOwner has been introduced to allow access to the actual owning actor, no matter
 *       how deep nested into other items an item is.
 *
 *       Be wary of SR5Item.actor for this reason!
 */
export class SR5Item<SubType extends Item.ConfiguredSubType = Item.ConfiguredSubType> extends Item<SubType> {
    //Those declarations must be initialized on prepareData, otherwise they will be undefined

    // Item.items isn't the Foundry default ItemCollection but is overwritten within
    // prepareNestedItems to allow for embedded items in items in actors.
    declare items: SR5Item[];
    declare descriptionHTML: string | undefined;
    // Item Sheet labels for quick info on an item dropdown.
    declare labels: { roll?: string; opposedRoll?: string };

    static override getDefaultArtwork(itemData?: Item.CreateData): Item.GetDefaultArtworkReturn {
        const fallback = super.getDefaultArtwork(itemData);
        if (!itemData || itemData.img) return fallback;

        const assignedImage = IconAssign.iconAssign(itemData);
        if (!assignedImage) return fallback;

        return { img: assignedImage };
    }


    /**
     * Helper property to get an actual actor for an owned or embedded item. You'll need this for when you work with
     * embeddedItems, as they are created with the containing item as their parent.
     *
     * NOTE: Item#actor only resolves a parent that is an actor, so a nested item's actor is always null. Walk the
     *       parent chain instead to reach the actor owning the outermost item.
     */
    get actorOwner(): SR5Actor | undefined {
        // An owned item will have an actor.
        if (this.actor instanceof SR5Actor) return this.actor;
        // A nested item has an item as its parent, which might itself have an actor owner.
        // Typescript only knows about actor parents, so widen before narrowing to an item.
        const parent: unknown = this.parent;
        if (parent instanceof SR5Item) return parent.actorOwner;
        // An unowned item has no actor.
        return undefined;
    }

    // Flag Functions
    getLastFireMode(): FireModeType {
        return this.getFlag(SYSTEM_NAME, FLAGS.LastFireMode) || DataDefaults.createData('fire_mode');
    }

    async setLastFireMode(fireMode: FireModeType) {
        return this.setFlag(SYSTEM_NAME, FLAGS.LastFireMode, fireMode);
    }

    getLastSpellForce(): SpellForceType {
        return this.getFlag(SYSTEM_NAME, FLAGS.LastSpellForce) || { value: 0 };
    }

    async setLastSpellForce(force: SpellForceType) {
        return this.setFlag(SYSTEM_NAME, FLAGS.LastSpellForce, force);
    }

    getLastComplexFormLevel(): ComplexFormLevelType {
        return this.getFlag(SYSTEM_NAME, FLAGS.LastComplexFormLevel) || { value: 0 };
    }

    async setLastComplexFormLevel(level: ComplexFormLevelType) {
        return this.setFlag(SYSTEM_NAME, FLAGS.LastComplexFormLevel, level);
    }

    getLastFireRangeMod(): FireRangeType {
        return this.getFlag(SYSTEM_NAME, FLAGS.LastFireRange) || { value: 0 };
    }

    async setLastFireRangeMod(environmentalMod: FireRangeType) {
        return this.setFlag(SYSTEM_NAME, FLAGS.LastFireRange, environmentalMod);
    }

    static override migrateData(source: any) {
        Migrator.migrate('Item', source);
        return super.migrateData(source);
    }

    /**
     * Return an Array of the Embedded Item Data
     */
    getNestedItems(): Item.Source[] {
        return this.getFlag(SYSTEM_NAME, FLAGS.EmbeddedItems) ?? [];
    }

    /**
     * Set the embedded item data
     * @param items
     */
    async setNestedItems(items: Item.Source[]) {
        return this.setFlag(SYSTEM_NAME, FLAGS.EmbeddedItems, items);
    }

    async clearNestedItems() {
        return this.unsetFlag(SYSTEM_NAME, FLAGS.EmbeddedItems);
    }

    get hasOpposedRoll(): boolean {
        const action = this.getAction();
        if (!action) return false;
        return !!action.opposed.test;
    }

    get hasRoll(): boolean {
        const action = this.getAction();
        return !!(action && action.type !== '' && (action.skill || action.attribute || action.attribute2 || action.dice_pool_mod));
    }

    /**
     * Determine if this action item has a specific action category configured.
     */
    hasActionCategory(category: Shadowrun.ActionCategories) {
        const action = this.asType('action');
        if (!action) return false;
        return action.system.action.categories.includes(category);
    }

    /**
     * Determine if a blast area should be placed using FoundryVTT area templates.
     */
    get hasBlastTemplate(): boolean {
        return this.isAreaOfEffect();
    }

    /**
     * This function is run on construction of the item and prepares all data for the item.
     */
    override prepareData(this: SR5Item) {
        this.prepareNestedItems();
        super.prepareData();
    }

    override prepareBaseData(): void {
        super.prepareBaseData();

        // Description labels might have changed since last data prep.
        // NOTE: this here is likely unused and heavily legacy.
        this.labels = {};

        // Collect the equipped modifying nested items.
        const equippedMods = this.getEquippedMods();
        const equippedAmmo = this.getEquippedAmmo();

        // Prepare technology data for all item types sharing it.
        const technology = this.getTechnologyData();
        if (technology) {
            TechnologyPrep.prepareConditionMonitor(technology);
            TechnologyPrep.prepareConceal(technology, equippedMods);
            TechnologyPrep.prepareMatrixAttributes(this.system);
            TechnologyPrep.prepareMentalAttributes(this.system);
        }

        const action = this.getAction();
        if (action) {
            ActionPrep.prepareData(action, this, equippedMods, equippedAmmo);
        }

        if (this.isRangedWeapon() && this.system.range.rc) {
            RangePrep.prepareData(this.system.range, equippedMods);
        }

        // Switch item data preparation between types...
        // ... this is ongoing work to clean up SR5item.prepareData
        if ('armor' in this.system)
            ArmorPrep.prepareData(this, equippedMods);

        if (this.isType('host'))
            HostPrep.prepareBaseData(this.system);
        else if (this.isType('adept_power'))
            AdeptPowerPrep.prepareBaseData(this.system);
        else if (this.isType('sin'))
            SinPrep.prepareBaseData(this.system);
        else if (this.isType('bioware', 'cyberware'))
            WarePrep.prepareBaseData(this.system, equippedMods);
        else if (this.isType('preparation')) {
            PreparationPrep.prepareBaseData(this.system);
            PreparationDecayFlow.track(this);
        }
    }

    override prepareDerivedData(this: SR5Item): void {
        super.prepareDerivedData();
        this.applyItemActiveEffects();

        if (this.isType('bioware', 'cyberware'))
            WarePrep.prepareDerivedData(this.system, this.getEquippedMods());

        const technology = this.getTechnologyData();
        if (technology) {
            ModifiableValue.calcTotal(technology.conceal);
            TechnologyPrep.prepareCost(technology);
            TechnologyPrep.prepareEssence(technology);
            TechnologyPrep.prepareAvailability(technology);
            TechnologyPrep.calculateAttributes(this.system.attributes!);
        }

        const action = this.getAction();
        if (action) ActionPrep.calculateValues(action);
        if (this.isRangedWeapon() && this.system.range.rc)
            ModifiableValue.calcTotal(this.system.range.rc);

        if (this.isType('host'))
            HostPrep.prepareDerivedData(this.system);
    }

    /**
     * Apply this item's own item effects, and the parent item effects of its nested items.
     * Nested items only change their parent while equipped.
     */
    private applyItemActiveEffects() {
        for (const effect of allApplicableDocumentEffects(this, { applyTo: ['item'], includeInactive: true }))
            this.applyEffectChanges(effect, effect.changesForApplyTo('item'));

        for (const item of this.items) {
            for (const effect of allApplicableDocumentEffects(item, { applyTo: ['parent_item'], includeInactive: true }))
                this.applyEffectChanges(effect, effect.changesForApplyTo('parent_item'), item.isEquipped());
        }
    }

    private applyEffectChanges(effect: SR5ActiveEffect, changes: ReturnType<SR5ActiveEffect['changesForApplyTo']>, active = true) {
        // prepareData can run more than once without a reset() in between, and ModifiableField.applyChange
        // only pushes entries. Clear this effect's prior contributions from each targeted ModifiableValue
        // before re-applying, so repeated passes don't double them.
        const source = ModifiableValue.effectSource(effect);
        for (const change of changes) {
            const altered = { ...change } as unknown as ActiveEffect.ChangeData;
            SR5ActiveEffect.alterChange(this, altered);
            const value = SR5ActiveEffect.getModifiableValue(this, altered.key ?? '');
            if (value) ModifiableValue.removeFromSource(value, source);
        }

        if (!active || effect.disabled || effect.isSuppressed) return;

        for (const change of changes) {
            try {
                SR5ActiveEffect.applyChange(this, { ...change, effect } as unknown as ActiveEffect.ChangeData);
            } catch (error) {
                console.error(`Shadowrun5e | Some effect changes could not be applied and might cause issues. Check effects of item (${this.name}) / id (${this.id})`);
                console.error(error);
                ui.notifications?.error(`See browser console (F12): Some effect changes could not be applied and might cause issues. Check effects of item (${this.name}) / id (${this.id})`);
            }
        }
    }

    async postItemCard() {
        const options = {
            actor: this.actor,
            description: await this.getChatData(),
            item: this,
            previewTemplate: this.hasBlastTemplate,
            tests: this.getActionTests(),
        };
        return createItemChatMessage(options);
    }

    /**
     * Cast the action of this item as a Test.
     *
     * @param event A PointerEvent by user interaction.
     * @param actor
     */
    async castAction(event?: Event, actor?: SR5Actor) {

        // Only show the item's description by user intention or by lack of testability.
        let dontRollTest = TestCreator.shouldPostItemDescription(event);
        if (dontRollTest) return this.postItemCard();

        // Should be right here so that TestCreator.shouldPostItemDescription(event); can prevent execution beforehand. 
        if (!Hooks.call('SR5_CastItemAction', this)) return;

        dontRollTest = !this.hasRoll;

        if (dontRollTest) return this.postItemCard();

        if (!actor) {
            actor = this.actor ?? undefined;
        }

        // A preparation rolls on its own Force and Potency, it doesn't need an actor. SR5#306.
        if (!actor && !this.isType('preparation')) return;

        const showDialog = !TestCreator.shouldHideDialog(event);
        const test = await TestCreator.fromItem(this, actor, { showDialog });
        await test?.execute();
        return undefined;
    }

    /**
     * Create display only information for this item. Used on sheets, chat messages and more.
     * Both actor and item sheets.
     *
     * The original naming leans on the dnd5e systems use of it for chat messages.
     * NOTE: This is very legacy, difficult to read and should be improved upon.
     */
    async getChatData(htmlOptions: foundry.applications.ux.TextEditor.EnrichmentOptions = {}) {
        const system = foundry.utils.duplicate(this.system) as SR5Item['system'];

        system.description.value = await foundry.applications.ux.TextEditor.implementation.enrichHTML(system.description.value, htmlOptions);

        return system;
    }

    getActionTestName(): string {
        const testName = this.getRollName();
        return testName || game.i18n.localize('SR5.ItemTypes.Action');
    }

    /**
     * Any item implementation can define a set of modifiers to be applied when used within an opposed test.
     *
     * NOTE: This is a legacy method of applied modifiers to opposed tests but works fine for now.
     *
     * @param mod The pool to modify.
     * @param opposedTest The opposed test the modifiers are applied to.
     */
    getOpposedTestMod(mod: ModifiableValueType, opposedTest: OpposedTest): ModifiableValue {
        const value = new ModifiableValue(mod);

        AoeFlow.applyModifier(value, this, opposedTest);
        
        return value;
    }

    getBlastData(): { radius: number, dropoff: number } | undefined {
        if (this.isType('spell') && this.isAreaOfEffect()) {
            // By default spell distance is equal to it's Force.
            let distance = this.getLastSpellForce().value;

            // Extended spells have a longer range.
            if (this.system.extended) distance *= 10;

            return {
                radius: distance,
                dropoff: 0,
            };

        } else if (this.isGrenade()) {
            return {
                radius: this.system.thrown.blast.radius,
                dropoff: this.system.thrown.blast.dropoff,
            };
        } else if (this.hasExplosiveAmmo) {
            const item = this.getEquippedAmmo();
            const ammo = item?.asType('ammo');

            if (!ammo) return { radius: 0, dropoff: 0 };

            const distance = ammo.system.blast.radius;
            const dropoff = ammo.system.blast.dropoff;

            return {
                radius: distance,
                dropoff,
            };
        }
        return undefined;
    }

    getEquippedAmmo(): SR5Item<'ammo'> | undefined {
        const equippedAmmos = (this.items || [])
            .filter((item) => item.isType('ammo') && item.isEquipped()) as SR5Item<'ammo'>[];
        return equippedAmmos[0];
    }

    getEquippedMods(): SR5Item<'modification'>[] {
        const type = this.modificationType();
        if (!type) return [];
        return this.items.filter((item) =>
            item.isType('modification') &&
            item.system.type === type &&
            item.isEquipped()
        ) as SR5Item<'modification'>[];
    }

    get hasExplosiveAmmo(): boolean {
        const ammo = this.getEquippedAmmo();
        if (!ammo) return false;
        return ammo.system.blast.radius > 0;
    }

    /**
     * Toggle equipment state of a single Modification item.
     * @param id Modification item id to be equip toggled
     */
    async equipModification(id: string | null, expectedType: Item.SystemOfType<'modification'>['type'] | null = null) {
        if (!id) return;

        const type = expectedType ?? this.modificationType();
        if (!type) return;

        const nestedItem = this.getOwnedItem(id);
        if (!nestedItem?.isType('modification')) return;
        if (nestedItem.system.type !== type) return;

        await this.equipNestedItem(id, 'modification', { unequipOthers: false, toggle: true });
    }

    /**
     * Check if weapon has enough ammunition.
     *
     * @param rounds The amount of rounds to be fired
     * @returns Either the weapon has no ammo at all or not enough.
     */
    hasAmmo(rounds = 0): boolean {
        return this.ammoLeft() >= rounds;
    }

    /**
     * Amount of ammunition this weapon has currently available
     */
    ammoLeft(this: SR5Item): number {
        return this.system.ammo?.current.value || 0;
    }

    /**
     * Use the weapons ammunition with the amount of bullets fired.
     * @param fired Amount of bullets fired.
     */
    async useAmmo(fired) {
        if (!this.isType('weapon')) return;

        const value = Math.max(0, this.system.ammo.current.value - fired);
        return this.update({ system: { ammo: { current: { value } } } });
    }

    /**
     * Can this item (weapon, melee, ranged, whatever) use ammunition?
     *
     * @returns true, for weapons with ammunition.
     */
    usesAmmo(): boolean {
        if (this.isType('weapon'))
            return Boolean(this.system.ammo.current.max);
        return false;
    }

    /**
     * Unload the ammo within a weapon
     * - this removes all the ammo within the weapon and loads it back into the equipped ammo
     */
    async unloadAmmo() {
        const weapon = this.asType('weapon');
        if (!weapon) return;

        const current = weapon.system.ammo.current.value;

        // don't bother unloading ammo that doesn't exist
        if (current === 0) return;

        const ammo = this.getEquippedAmmo();

        if (ammo) {
            const ammoQty = ammo.system.technology.quantity;

            const newQty = ammoQty + current;

            // update the ammo quantity to its previous value
            await ammo.update({ system: { technology: { quantity: Math.max(0, newQty) } } });
        }

        await this.update({
            system: {
                ammo: {
                    // update our ammo count to 0 on the weapon
                    current: { value: 0 },
                },
            },
        });
    }

    /**
     * Reload this weapon according to information in:
     * - its current clips
     * - its available spare clips (when given)
     * - its equipped ammo
     *
     * This method will only reload the weapon to the max amount of ammo available.
     *
     * TODO: Currently only the minimal amount of bullets is reloaded. For weapons using ejectable clips, this should be full clip capacity.
     */
    async reloadAmmo(isPartial: boolean) {
        const weapon = this.asType('weapon');
        if (!weapon) return;

        // Determine how many bullets can be reloaded based on clip type and agility.
        const maxPartial = RangedWeaponRules.partialReload(
            weapon.system.ammo.clip_type,
            this.actor?.getAttribute('agility').value,
        );

        // Fallback to full reload if there is no partial reload.
        if (maxPartial === -1) isPartial = false;

        const ammo = this.getEquippedAmmo();
        const current = weapon.system.ammo.current.value;
        const max = weapon.system.ammo.current.max;

        // Number of bullets missing from the weapon.
        const missing = Math.max(0, max - current);
        // How many bullets would be reloaded in a partial reload.
        const partialAmount = Math.min(missing, maxPartial);
        // Use available ammo quantity, or fallback to max if ammo isn't enforced.
        const available = ammo?.system.technology.quantity ?? max;

        // Validate ammunition and clip availability.
        if (!isPartial && weapon.system.ammo.spare_clips.value === 0 && weapon.system.ammo.spare_clips.max > 0) {
            // Should this ever be enforced, change info to warn.
            ui.notifications?.info('SR5.Warnings.CantReloadWithoutSpareClip', { localize: true });
        }

        const ammoQty = ammo?.system.technology.quantity ?? 0;
        if (ammo && ammoQty === 0) {
            ui.notifications?.warn('SR5.Warnings.CantReloadAtAllDueToAmmo', { localize: true });
            return;
        }
        if (ammo && ammoQty < missing) {
            if (isPartial && partialAmount !== -1 && ammoQty < partialAmount)
                ui.notifications.info('SR5.Warnings.CantReloadPartialDueToAmmo', { localize: true });
            else
                ui.notifications.info('SR5.Warnings.CantReloadFullyDueToAmmo', { localize: true });
        }

        // Prepare what can be reloaded.
        const reloaded = Math.min(
            missing,
            available,
            isPartial ? partialAmount : Infinity,
        );

        await this.update({
            system: {
                ammo: {
                    current: { value: current + reloaded },
                    // Adding single rounds, or reloading a full weapon, takes no clip.
                    ...(!isPartial && reloaded > 0 && weapon.system.ammo.spare_clips.max > 0 && {
                        spare_clips: { value: Math.max(0, weapon.system.ammo.spare_clips.value - 1) },
                    }),
                },
            },
        });

        await ammo?.update({ system: { technology: { quantity: Math.max(0, ammoQty - reloaded) } } });
    }

    async equipNestedItem(id: string | null, type: string, options: { unequipOthers?: boolean, toggle?: boolean } = {}) {
        const unequipOthers = options.unequipOthers || false;
        const toggle = options.toggle || false;

        // Collect all item data and update at once.
        const updateData: Item.UpdateData[] = [];
        const ammoItems = this.items.filter(item => item.type === type);

        for (const item of ammoItems) {
            if (!unequipOthers && item.id !== id) continue;
            const equip = toggle ? !item.system.technology?.equipped : id === item.id;

            updateData.push({ _id: item.id, system: { technology: { equipped: equip } } });
        }

        if (updateData) await this.updateNestedItems(updateData);
    }

    /**
     * Equip one ammo item exclusively.
     *
     * @param id Item id of the to be exclusively equipped ammo item.
     */
    async equipAmmo(id: string) {
        // first unload the current ammo
        await this.unloadAmmo();
        const equippedAmmo = this.getEquippedAmmo();
        if (id === equippedAmmo?.id) {
            await equippedAmmo.update({ system: { technology: { equipped: false } } });
        } else {
            // then equip the new ammo
            await this.equipNestedItem(id, 'ammo', { unequipOthers: true });
        }
    }

    async addNewLicense() {
        if (!this.isType('sin')) return;

        // NOTE: This might be related to Foundry data serialization sometimes returning arrays as ordered HashMaps...
        const licenses = foundry.utils.getType(this.system.licenses) === 'Object' ?
            Object.values(this.system.licenses) :
            [...this.system.licenses];

        if (!licenses) return;

        // Add the new license to the list
        licenses.push(DataDefaults.createData('license'));

        await this.update({ system: { licenses } });
    }

    /**
     * This method is used to add a new network to a SIN item.
     *
     * @param item The network item to add to this SIN.
     */
    async addNewNetwork(item: SR5Item) {
        const sin = this.asType('sin');
        if (!sin) return;
        if (!item.uuid) return;
        if (!item.isNetwork()) return;

        sin.system.networks.push(item.uuid);
        await this.update({ system: { networks: sin.system.networks } });
    }

    modificationType(): Item.SystemOfType<'modification'>['type'] | null {
        if (this.isType('weapon')) return 'weapon';
        if (this.isType('armor')) return 'armor';
        if (this.isType('bioware', 'cyberware')) return 'ware';
        return null;
    }

    /**
     * SIN Item - remove a single license within this SIN
     *
     * @param index The license list index
     */
    async removeLicense(index: number) {
        if (this.isType('sin')) {
            const licenses = [...this.system.licenses];
            licenses.splice(index, 1);
            await this.update({ system: { licenses } });
        }
    }

    /**
     * The item can be stored on a token on the current or another, given, scene.
     *
     * The chat message must contain a data attribute containing a 'SceneId.TokenId' mapping.
     * See chat.ts#getTokenSceneId for further context.
     */
    static getItemFromMessage(html: JQuery): SR5Item | undefined {
        if (!game?.scenes || !game.ready || !canvas || !canvas.ready || !canvas.scene) return;

        const card = html.find('.chat-card');
        let actor: Actor.Implementation | undefined | null;
        const sceneTokenId = card.data('tokenId');
        if (sceneTokenId) actor = Helpers.getSceneTokenActor(sceneTokenId);
        else actor = game.actors?.get(card.data('actorId'));

        if (!actor) return;
        const itemId = card.data('itemId');
        return actor.items.get(itemId);
    }

    static getTargets() {
        if (!game.ready || !game.user) return;
        const { character } = game.user;
        const { controlled } = canvas.tokens;
        const targets = controlled.reduce<SR5Actor[]>((arr, t) => t.actor ? [...arr, t.actor] : arr, []);
        if (character instanceof SR5Actor && controlled.length === 0) targets.push(character);
        if (!targets.length) throw new Error(`You must designate a specific Token as the roll target`);
        return targets;
    }

    getActionTests() {
        if (!this.hasRoll) return [];

        return [{
            label: this.getActionTestName(),
            uuid: this.uuid,
        }];
    }

    /**
     * Retrieve the action result for this item if it is of type 'action'.
     * @returns The action result, or undefined if not applicable.
     */
    getActionResult(): ActionResultType | undefined {
        return this.isType('action') ? this.system.result : undefined;
    }

    /**
     * Create an item in this item
     * @param effectData
     */
    // oxlint-disable-next-line typescript/require-await -- Public Promise based item API, callers await it.
    async createNestedActiveEffect(effectData: ActiveEffect.Stored | ActiveEffect.Stored[]) {
        if (!Array.isArray(effectData)) effectData = [effectData];

        for (const effect of effectData) {
            effect._id ??= foundry.utils.randomID();
            this.effects.set(effect._id, effect);
        }

        this.prepareNestedItems();
        this.prepareData();
        this.render(false);

        return true;
    }

    /**
     * Create an item in this item
     */
    async createNestedItem(itemData: Item.Source | Item.Source[]) {
        if (!Array.isArray(itemData)) itemData = [itemData];
        // weapons, armor, cyberware and bioware accept nested items
        if (this.isType('weapon', 'armor', 'cyberware', 'bioware')) {
            const currentItems = foundry.utils.deepClone(this.getNestedItems());

            for (const ogItem of itemData) {
                const item = foundry.utils.deepClone(ogItem);
                item._id = foundry.utils.randomID();
                if (item.type === 'modification' || (this.type === 'weapon' && item.type === 'ammo')) {
                    for (const effect of item.effects) effect._id ??= foundry.utils.randomID();

                    currentItems.push(item);
                }
            }

            await this.setNestedItems(currentItems);
        }
        this.prepareNestedItems();
        this.prepareData();
        this.render(false);

        return true;
    }

    /**
     * Prepare embeddedItems
     */
    prepareNestedItems() {
        this.items ??= [];

        const items = this.getNestedItems();
        if (!items) return;

        // Reduce items to id:item HashMap style
        const loaded = this.items.reduce<Record<string, SR5Item>>((object, item) => {
            object[item.id as string] = item;
            return object;
        }, {});

        // Merge and overwrite existing owned items with new changes.
        const tempItems = items.map((item) => {
            // Set user permissions to owner, to allow none-GM users to edit their own nested items.
            const data = game.user ? { ownership: { [game.user.id]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER } } : {};
            item = mergeObject(item, data) as Item.Source;

            // Case: MODIFY => Update existing item.
            if (item._id! in loaded) {
                const currentItem = loaded[item._id!];

                // Update DocumentData directly, since we're not really having database items here.
                currentItem.updateSource(item);
                currentItem.prepareData();
                return currentItem;

                // Case: CREATE => Create new item.
            } else {
                // @ts-expect-error "base" is allowed on Item.Source.type but not on Item.CreateData.type and parent as Item
                // NOTE: It's important to deliver the item as the item parent document, even though this is meant for actor owners.
                //       The legacy approach for embeddedItems (within another item) relies upon this.actor
                //       returning an SR5Item instance to call .updateEmbeddedEntities, while Foundry expects an actor
                return new SR5Item(item, { parent: this });
            }
        });

        this.items = tempItems;
    }

    // TODO: Rework to either use custom embeddedCollection or Map
    getOwnedItem(itemId): SR5Item | undefined {
        const items = this.items;
        if (!items) return;
        return items.find((item) => item.id === itemId);
    }

    async updateNestedEffects(changes: OneOrMany<ActiveEffect.UpdateInput>) {
        if (!this._isNestedItem) return;

        changes = Array.isArray(changes) ? changes : [changes];
        if (!changes || changes.length === 0) return;

        for (const change of changes) {
            const effectId = typeof change._id === 'string' ? change._id : '';
            const effect = this.effects.get(effectId);
            if (!effect) continue;

            // We need to delete the _id from the change data, otherwise mergeObject
            // will merge the _id into the existing effect and cause all kinds of issues.
            delete change._id;

            effect.updateSource(expandObject(change));
            effect.render(false);
        }

        const parent = this.parent as unknown as SR5Item;
        await parent.updateNestedItems(this.toObject(false));
        this.render(false);
    }

    async updateNestedItems(changes: OneOrMany<Item.UpdateInput>) {
        const items = foundry.utils.duplicate(this.getNestedItems()) as Item.Source[];
        const changesArray = Array.isArray(changes) ? changes : [changes];

        for (const change of changesArray) {
            const existing = items.find(i => i._id === change._id);
            if (!existing) continue;

            // We need to delete the _id from the change data, otherwise mergeObject
            // will merge the _id into the existing effect and cause all kinds of issues.
            delete change._id;

            mergeObject(existing, expandObject(change));
        }

        await this.setNestedItems(items);
        this.prepareNestedItems();
        this.prepareData();
        this.render(false);
    }

    /**
     * Remove an owned item
     * @param deleted
     * @returns {Promise<boolean>}
     */
    async deleteOwnedItem(deleted: string): Promise<boolean> {
        const items = foundry.utils.duplicate(this.getNestedItems()) as Item.Source[];
        if (!items) return false;

        const idx = items.findIndex((i) => i._id === deleted);
        if (idx === -1) throw new Error(`Shadowrun5e | Couldn't find owned item ${deleted}`);
        items.splice(idx, 1);
        // we need to clear the items when one is deleted or it won't actually be deleted
        await this.clearNestedItems();
        await this.setNestedItems(items);
        this.prepareNestedItems();
        this.prepareData();
        this.render(false);
        return true;
    }

    /**
     * Use the items source field and try different means of opening it.
     */
    async openSource() {
        const source = this.getSource();
        await LinksHelpers.openSource(source);
    }

    get sourceIsUrl(): boolean {
        const source = this.getSource();
        return LinksHelpers.isURL(source);
    }

    get sourceIsPDF(): boolean {
        const source = this.getSource();
        return LinksHelpers.isPDF(source);
    }

    get sourceIsUuid(): boolean {
        const source = this.getSource();
        return LinksHelpers.isUuid(source);
    }

    get hasSource(): boolean {
        const source = this.getSource();
        return !!source;
    }

    _canDealDamage(): boolean {
        // NOTE: Double negation to force boolean comparison casting.
        const action = this.getAction();
        if (!action) return false;
        return !!action.damage.type.base;
    }

    /**
     * Apply damage to any type of technology item.
     *
     * @param damage Damage to be applied.
     */
    async addDamage(damage: DamageType) {
        if (damage.type.value === 'matrix')
            return this.addMatrixDamage(damage);
    }

    /**
     * Apply matrix damage to a technology item.
     *
     * @param damage The matrix damage to be applied.
     */
    async addMatrixDamage(damage: DamageType) {
        if (damage.type.value !== 'matrix') return;

        const track = this.getConditionMonitor();
        if (!track) return;

        await this.setMatrixDamage(track.value + damage.value);
    }

    /**
     * Set the matrix damage on a technology item
     *
     * @param value the matrix damage to set the condition monitor to
     */
    async setMatrixDamage(value: number) {
        const track = this.getConditionMonitor();
        if (!track) return;

        const toApply = Math.min(value, track.max);

        await this.update({ system: { technology: { condition_monitor: { value: toApply } } } });

        // A rigger needs their commlink or RCC to stay jumped in.
        if (this.actorOwner) await RiggerFlow.ejectWhenDestroyed(this.actorOwner);
    }

    getAction(this: SR5Item): ActionRollType | undefined {
        return this.system.action;
    }

    getTechnologyData(this: SR5Item) {
        return this.system.technology;
    }

    getMasterUuid() {
        return this.getTechnologyData()?.master;
    }

    parseAvailibility(avail: string) {
        return ItemAvailabilityFlow.parseAvailability(avail);
    }

    async setMasterUuid(masterUuid: string | undefined): Promise<void> {
        await this.update({ system: { technology: { master: masterUuid } } });
    }

    getRollName(): string {
        if (this.isRangedWeapon()) {
            return game.i18n.localize('SR5.RangeWeaponAttack');
        }
        if (this.isMeleeWeapon()) {
            return game.i18n.localize('SR5.MeleeWeaponAttack');
        }
        if (this.isCombatSpell()) {
            return game.i18n.localize('SR5.Spell.Attack');
        }
        if (this.isType('spell')) {
            return game.i18n.localize('SR5.Spell.Cast');
        }
        if (this.hasRoll) {
            return this.name;
        }

        return DEFAULT_ROLL_NAME;
    }

    isType<ST extends readonly Item.ConfiguredSubType[]>(this: SR5Item, ...types: ST): this is SR5Item<ST[number]> {
        return types.includes(this.type);
    }

    asType<ST extends readonly Item.ConfiguredSubType[]>(this: SR5Item, ...types: ST): SR5Item<ST[number]> | undefined {
        return types.some((t) => this.isType(t)) ? this : undefined;
    }

    /**
     * An attack with this weapon will create an area of effect / blast.
     *
     * There is a multitude of possibilities as to HOW an item can create an AoE,
     * both directly connected to the item and / or some of it's nested items.
     *
     */
    isAreaOfEffect(): boolean {
        return (this.isType('weapon') && this.system.category === 'thrown' && this.system.thrown.blast.radius > 0)
            || (this.isType('weapon') && (this.getEquippedAmmo()?.system.blast?.radius ?? 0) > 0)
            || this.asType('spell', 'preparation')?.system.range === 'los_a'
            || (this.isType('ammo') && this.system.blast.radius > 0);
    }

    isGrenade(): this is SR5Item<'weapon'> & { system: { category: 'thrown' } } {
        return this.isThrownWeapon() && (this.system.thrown?.blast.radius ?? 0) > 0;
    }

    isThrownWeapon(): this is SR5Item<'weapon'> & { system: { category: 'thrown' } } {
        return this.isType('weapon') && this.system.category === 'thrown';
    }

    isRangedWeapon(): this is SR5Item<'weapon'> & { system: { category: 'range' } } {
        return this.isType('weapon') && this.system.category === 'range';
    }

    isMeleeWeapon(): this is SR5Item<'weapon'> & { system: { category: 'melee' } } {
        return this.isType('weapon') && this.system.category === 'melee';
    }

    isCombatSpell(): this is SR5Item<'spell'> & { system: { category: 'combat' } } {
        return this.isType('spell') && this.system.category === 'combat';
    }

    get isSummoning(): boolean {
        return this.isType('call_in_action') && this.system.actor_type === 'spirit';
    }

    get isCompilation(): boolean {
        return this.isType('call_in_action') && this.system.actor_type === 'sprite';
    }

    /**
     * Retrieve the actor document linked to this item.
     * e.g.: Contact items provide linked actors
     */
    async getLinkedActor(this: SR5Item): Promise<SR5Actor | undefined> {
        const uuid = this.system.linkedActor;

        if (uuid && this.isType('contact') && foundry.utils.parseUuid(uuid)?.documentType === 'Actor')
            return fromUuid(uuid) as Promise<SR5Actor>;

        return undefined;
    }

    /**
     * Calculate the total essence loss for bioware or cyberware items.
     * Uses the adjusted essence value if available, otherwise falls back to the base essence.
     * Multiplies by the quantity of the item.
     *
     * @returns The total essence loss as a number.
     */
    getEssenceLoss(this: SR5Item<'bioware' | 'cyberware' | 'modification'>): number {
        const tech = this.system.technology;
        const quantity = Number(tech?.quantity) || 1;

        let essenceLoss = 0;
        if (this.isType('bioware', 'cyberware')) {
            essenceLoss = tech.essence.value;
        } else if (this.isType('modification') && this.system.type === 'ware') {
            essenceLoss = this.system.essence;
        }

        if (isNaN(essenceLoss)) essenceLoss = 0;
        return essenceLoss * quantity;
    }

    get ASDF() {
        const device = this.asType('device');
        if (device) {
            const asdf = device.getASDF();
            return Object.values(asdf).map(x => new Handlebars.SafeString(`${x.value || '-'}`));
        }
        return [];
    }

    getASDF(this: SR5Item<'device'>) {
        // matrix attributes are set up as an object
        const matrix = {
            attack: {
                value: 0,
                device_att: '',
            },
            sleaze: {
                value: 0,
                device_att: '',
            },
            data_processing: {
                value: this.getRating(),
                device_att: '',
            },
            firewall: {
                value: this.getRating(),
                device_att: '',
            },
        } as Record<Shadowrun.MatrixAttribute, {value: number; device_att: '' | 'att1' | 'att2' | 'att3' | 'att4'}>;

        // This if statement should cover all types of devices, meaning the "getRating" calls above are always overwritten
        if (['cyberdeck', 'rcc', 'commlink'].includes(this.system.category)) {
            const atts = this.system.atts;
            if (atts) {
                for (const [key, att] of Object.entries(atts)) {
                    // only apply the atts if the value is over zero
                    // this was causing the previous values to always be overwritten
                    if (att.value <= 0 || !att.att) continue;
                    matrix[att.att].value = att.value;
                    matrix[att.att].device_att = key;
                }
            }
        }

        return matrix;
    }

    canBeEquipped(this: SR5Item): boolean {
        // critter and sprite powers use their optional state as their equipped state
        if (this.isType('critter_power', 'sprite_power')) return true;
        // currently only technology items with technology can be equipped
        return !!this.getTechnologyData();
    }

    isEquipped(this: SR5Item): boolean {
        if (this.isType('critter_power', 'sprite_power')) {
            return this.system.optional !== 'disabled_option';
        }
        return this.system.technology?.equipped ?? false;
    }

    getSource(this: SR5Item): string {
        return this.system.description?.source ?? '';
    }

    async setSource(this: SR5Item, source: string) {
        await this.update({ system: { description: { source } } });
        this.render(true);
    }

    getConditionMonitor(this: SR5Item): ConditionType {
        return this.system.technology?.condition_monitor || DataDefaults.createData('condition_monitor');
    }

    get targetWeaponLabel(): string {
        if (!this.isType('program') || !this.system.targetWeapon) return '';
        const tw = this.system.targetWeapon;
        if (tw.startsWith('Actor.') || tw.startsWith('Compendium.') || tw.startsWith('Item.')) {
            const doc = fromUuidSync(tw) as SR5Item | null;
            if (doc && doc instanceof SR5Item && doc.isType('weapon') && doc.name) return doc.name;
        }
        return tw;
    }

    getRating(this: SR5Item): number {
        return this.system.technology?.rating || 0;
    }

    /**
     * Determine if this item can contain armor.
     * This can happen both for actual armor and items containing armor data.
     * @returns true, if this item can provide armor values.
     */
    hasArmor(this: SR5Item) {
        const armor = this.system.armor;
        return this.isType('armor') || !!armor;
    }

    /**
     * Amount of current recoil left after recoil compensation.
     */
    get unhandledRecoil(): number {
        if (!this.isRangedWeapon() || !this.actor) return 0;
        return Math.max(this.actor.recoil() - this.totalRecoilCompensation, 0);
    }

    /**
     * Amount of recoil compensation totally available when using weapon
     *
     * This includes both actor and item recoil compensation.
     */
    get totalRecoilCompensation(): number {
        if (!this.isRangedWeapon()) return 0;
        return RangedWeaponRules.recoilCompensation(this);
    }

    /**
     * Current TOTAL recoil compensation with current recoil included.
     *
     * This includes both the items and it's parent actors recoil compensation and total progressive recoil.
     *
     * @returns A positive number or zero.
     */
    get currentRecoilCompensation(): number {
        if (!this.actor || !this.isRangedWeapon()) return 0;
        return Math.max(this.totalRecoilCompensation - this.actor.recoil(), 0);
    }

    getReach(this: SR5Item): number {
        if (this.isMeleeWeapon())
            return this.system.melee.reach ?? 0;
        return 0;
    }

    getCondition(): NonNullable<SR5Item['system']['technology']>['condition_monitor'] | undefined {
        return this.getTechnologyData()?.condition_monitor;
    }

    hasOpposedTest(): boolean {
        if (!this.hasOpposedRoll) return false;
        const action = this.getAction();
        if (!action) return false;
        return action.opposed.test !== '';
    }

    /**
     * A host type item can store IC actors to spawn in order, use this method to add into that.
     * @param ic: The IC actor to add to this host item.
     */
    async addIC(ic: SR5Actor) {
        const host = this.asType('host');
        if (!host) return;
        const icData = ic.asType('ic');
        if (!icData) return;

        await MatrixNetworkFlow.addSlave(this, ic);
    }

    /**
     * A host type item can contain IC in an order. Use this function remove IC at the said position
     * @param index The position in the IC order to be removed
     */
    async removeIC(ic: SR5Actor) {
        const host = this.asType('host');
        if (!host) return;
        const icData = ic.asType('ic');
        if (!icData) return;

        await MatrixNetworkFlow.removeSlave(this, ic);
    }

    /**
     * Get all active IC actors of a host
     */
    getIC() {
        const host = this.asType('host');
        if (!host) return [];

        // return host.system.ic.map(uuid => fromUuidSync(uuid)) as SR5Actor[];
        const slaves = MatrixNetworkFlow.getSlaves(this);
        // We can´t use isIC as both devices and actors might be returned
        return slaves.filter(slave => slave.type === 'ic');
    }

    /**
     * Retrieve slaved devices but not slaved personas.
     *
     * @returns A list of slaved devices.
     */
    // oxlint-disable-next-line typescript/require-await -- Public Promise based item API, kept async for consistency.
    async getDevices() {
        const host = this.asType('host');
        if (!host) return [];

        const slaves = MatrixNetworkFlow.getSlaves(this);
        // TODO: There are more than only devices that can be matrix devices.
        return slaves.filter(slave => slave.type === 'device') as SR5Item[];
    }

    get _isNestedItem(): boolean {
        return Object.hasOwn(this, 'parent') && this.parent instanceof SR5Item;
    }

    /**
     * Hook into the Item.update process for embedded items.
     *
     * @param data changes made to the SR5ItemData
     */
    async updateNestedItem(data: Item.UpdateInput): Promise<this> {
        if (!this.parent || this.parent instanceof SR5Actor) return this;
        // Inform the parent item about changes to one of it's embedded items.
        // TODO: updateOwnedItem needs the id of the update item. hand the item itself over, to the hack within updateOwnedItem for this.
        data._id = this.id;

        // Shadowrun Items can contain other items, while Foundry Items can't. Use the system local implementation for items.
        await (this.parent as SR5Item).updateNestedItems(data);

        // After updating all item embedded data, rerender the sheet to trigger the whole rerender workflow.
        // Otherwise changes in the template of an hiddenItem will show for some fields, while not rerendering all
        // #if statements (hidden fields for other values, won't show)
        await this.sheet?.render(false);

        return this;
    }

    override async update(data: Item.UpdateInput, options?: Item.Database.UpdateOneDocumentOperation) {
        // Item.item => Embedded item into another item!
        if (this._isNestedItem)
            return this.updateNestedItem(data);

        await Migrator.updateMigratedDocument(this);
        // Actor.item => Directly owned item by an actor!
        return super.update(data, options);
    }

    override async updateEmbeddedDocuments<EmbeddedName extends Item.Embedded.Name>(
        embeddedName: EmbeddedName,
        updates: foundry.abstract.Document.UpdateDataForName<EmbeddedName>[] = [],
        operation?: foundry.abstract.Document.Database.UpdateOperationForName<EmbeddedName>,
    ) {
        await Migrator.updateMigratedEmbeddedDocuments(this, embeddedName, updates);
        return super.updateEmbeddedDocuments(embeddedName, updates, operation);
    }

    isWireless(this: SR5Item): boolean {
        return this.isMatrixDevice &&
            (this.system.technology?.wireless === 'online' || this.isRunningSilent());
    }

    isRunningSilent(): boolean {
        return this.isMatrixDevice && (this as SR5Item).system.technology?.wireless === 'silent';
    }

    isLivingPersona(this: SR5Item) {
        return this.isType('device') && this.system.category === 'living_persona';
    }

    canBeWireless(this: SR5Item): boolean {
        return this.isMatrixDevice && this.system.technology?.wireless !== 'none';
    }

    isPublicGrid(this: SR5Item) {
        return this.isType('grid') && this.system.category === 'public';
    }

    isNetwork(this: SR5Item): this is SR5Item<'grid' | 'host'> {
        return this.isType('host', 'grid');
    }

    isOfflineIcon(): boolean {
        const technologyData = this.getTechnologyData();
        if (!technologyData) return false;
        return technologyData.wireless === 'none' || technologyData.wireless === 'offline';
    }

    /**
     * Determine if an item has taken Matrix Damage
     */
    get isDamaged(): boolean {
        const monitor = this.getConditionMonitor();
        // if the monitor max isn't greater than 0, assume it isn't damaged
        return monitor.max > 0 && monitor.value > 0;
    }

    /**
     * Determine if an item's Matrix Condition Monitor is filled
     */
    get isBroken(): boolean {
        const monitor = this.getConditionMonitor();
        // if the monitor max isn't greater than 0, assume it isn't broken
        return monitor.max > 0 && monitor.value >= monitor.max;
    }

    /**
     * Determine if this item is part of a WAN / PAN network.
     *
     * @returns true, when item is part of any network, false if not.
     */
    get isSlave(): boolean {
        if (!this.isMatrixDevice) return false;
        return !!this.master;
    }

    /**
     * Should this matrix item be visible to a player?
     */
    matrixIconVisibleToPlayer(this: SR5Item): boolean {
        return this.system.matrix?.visible === true;
    }

    /**
     * Place a Matrix Mark for this Item.
     *
     * @param target The Document the marks are placed on. This can be an actor (character, technomancer, IC) OR an item (Host)
     * @param marks Amount of marks to be placed.
     * @param options Additional options that may be needed.
     *
     */
    async setMarks(target: SR5Actor | SR5Item | undefined, marks: number, options?: SetMarksOptions) {
        await ItemMarksFlow.setMarks(this, target, marks, options);
    }

    /**
     * Get the marks placed for a single target
     * @param uuid The id of that target
     * @returns Amount of marks
     */
    getMarksPlaced(uuid: string): number {
        return ItemMarksFlow.getMarksPlaced(this, uuid);
    }

    /**
     * Get all marks placed by this item.
     * @returns The set of marks
     */
    get marksData() {
        return ItemMarksFlow.getMarksData(this);
    }

    /**
     * Remove ALL marks placed by this item.
     * TODO: Use MarksFlow global storage
     */
    async clearMarks() {
        await ItemMarksFlow.clearMarks(this);
    }

    /**
     * Remove marks placed on one target document.
     * @param uuid Of the target document.
     */
    async clearMark(uuid: string) {
        await ItemMarksFlow.clearMark(this, uuid);
    }

    /**
     * Configure the given matrix item to be controlled by this item in a PAN/WAN.
     * @param slave The matrix item to be connected.
     * @param options.triggerUpdates - trigger updates to the documents to rerender the sheets
     */
    async addSlave(slave: SR5Actor | SR5Item, options?: { triggerUpdate?: boolean }) {
        await MatrixNetworkFlow.addSlave(this, slave, options);
    }

    /**
     * In case this item is a network master, remove the slave from the network.
     * @param slave The matrix item to be disconnected.
     */
    async removeSlave(slave: SR5Actor | SR5Item) {
        await MatrixNetworkFlow.removeSlave(this, slave);
    }

    async removeAllSlaves() {
        await MatrixNetworkFlow.removeAllSlaves(this);
    }

    /**
     * Return all documents marked by this host and it's IC.
     *
     * For other items, fall back to no documents.
     *
     * @returns Foundry Documents with marks placed.
     */
    getAllMarkedDocuments(): Shadowrun.MarkedDocument[] {
        if (!this.isType('host')) return [];

        const marksData = this.marksData;
        if (!marksData) return [];

        return ActorMarksFlow.getMarkedDocuments(marksData);
    }

    /**
     * Return the network master item when connected to a PAN or WAN.
     *
     * @returns The master item or undefined if not connected to a network.
     */
    get master() {
        return MatrixNetworkFlow.getMaster(this);
    }

    /**
     * Return the persona document for this matrix device.
     *
     * @returns
     */
    get persona() {
        const technologyData = this.getTechnologyData();
        if (!technologyData) return;

        return this.actorOwner;
    }

    /**
     * Return all network device items within a possible PAN or WAN.
     */
    get slaves() {
        return MatrixNetworkFlow.getSlaves(this);
    }

    /**
     * Only devices can control a network.
     */
    get canBeMaster(): boolean {
        return this.isType('device', 'host', 'grid');
    }

    /**
     * Assume all items with that are technology (therefore have a rating) are active matrix devices.
     */
    get canBeSlave(): boolean {
        return this.isMatrixDevice;
    }

    /**
     * Determine if this icon can be used as a matrix icon.
     */
    get canBeMatrixIcon(): boolean {
        return this.isMatrixDevice;
    }

    get isMatrixDevice(): boolean {
        const technologyData = this.getTechnologyData();
        return !!technologyData;
    }

    /**
     * Determine if this device is used as the owning actors active persona device to connect to the matrix.
     * @returns true, if this device is used as the active persona device.
     */
    isActivePersonaDevice() {
        const actor = this.actorOwner;
        if (!actor) return false;
        const personaDevice = actor.getMatrixDevice() as SR5Item | undefined;
        if (!personaDevice) return false;
        return personaDevice.id === this.id;
    }

    /**
     * Is this matrix device part of an active network?
     */
    get hasMaster(): boolean {
        const technologyData = this.getTechnologyData();
        if (!technologyData) return false;

        return !!technologyData.master;
    }

    /**
     * Disconnect any kind of item from a PAN or WAN.
     */
    async disconnectFromNetwork() {
        if (this.canBeMaster) await MatrixNetworkFlow.removeAllSlaves(this);
        if (this.canBeSlave) await MatrixNetworkFlow.removeSlaveFromMaster(this);
    }

    /**
     * Return the given attribute, no matter its source.
     *
     * This might be an actual attribute or another value type used as one during testing.
     *
     * @param name An attribute or other stats name.
     * @returns Either an AttributeField or undefined, if the attribute doesn't exist on this document.
     */
    getAttribute(name: string, options: { rollData?: SR5Item['system'] } = {}): AttributeFieldType | undefined {
        const rollData = options.rollData || this.getRollData();
        // Attributes for hosts work only within their own attributes.
        if (this.isType('host')) {
            const rollData = this.getRollData();
            return rollData.attributes?.[name] as AttributeFieldType | undefined;
        }

        return rollData.attributes?.[name] as AttributeFieldType | undefined;
    }

    /**
     * Change a matrix attribute to a new slot and switch it's place with the previous attribute residing there.
     *
     * @param changedSlot 'att1', ... 'att4'
     * @param changedAttribute 'attack'
     */
    async changeMatrixAttributeSlot(this: SR5Item, changedSlot: string, changedAttribute: Shadowrun.MatrixAttribute) {
        if (!this.system.atts) return;
        const updateData = MatrixDeviceFlow.changeMatrixAttribute(this.system.atts, changedSlot, changedAttribute);
        return this.update(updateData);
    }

    /**
     * Transparently build a set of roll data based on this items type and network status.
     *
     * Values for testing can depend on other actors and items.
     *
     * NOTE: Since getRollData is sync by default, we can't retrieve compendium documents here, resulting in fromUuidSync calls down
     *       the line.
     */
    override getRollData(options: RollDataOptions = {}) {
        // Create a system data copy to avoid cross-contamination
        const rollData = options.copySystem ? this.system.toObject(false) : super.getRollData();
        return ItemRollDataFlow.getRollData(this, rollData, options);
    }

    override async _preCreate(...args: Parameters<Item['_preCreate']>) {
        const [data] = args;
        const result = await super._preCreate(...args);
        if (result === false) return false;

        const actionChanges = {};
        UpdateActionFlow.injectActionTestsIntoChangeData(this.type, data, actionChanges, this);
        this.updateSource(actionChanges);
        return result;
    }

    /**
     * Reset everything that needs to be reset between two runs.
     */
    async resetRunData() {
        if (this.isNetwork()) {
            await this.removeImprovisedDevices();
        }

        return this.clearMarks();
    }

    /**
     * Delete all improvised devices connected to this host or grid.
     */
    async removeImprovisedDevices() {
        if (!this.isNetwork()) return 0;
        return MatrixNetworkFlow.removeImprovisedDevices(this);
    }

    /**
     * Make sure all item data is in a persistent and valid status.
     *
     * This is preferred to altering data on the fly in the prepareData methods flow.
     */
    override async _preUpdate(...args: Parameters<Item['_preUpdate']>) {
        const [changed, options] = args;
        // Some Foundry core updates will no diff and just replace everything. This doesn't match with the
        // differential approach of action test injection. (NOTE: Changing ownership of a document)
        if (options.diff && options.recursive) {
            // Change used action test implementation when necessary.
            // Sheets submit every field, so only values that differ count as changes.
            const differences = foundry.utils.diffObject(this.toObject(), foundry.utils.expandObject(changed));
            UpdateActionFlow.injectActionTestsIntoChangeData(this.type, differences, changed, this);
            await UpdateActionFlow.onUpdateAlterActionData(changed, this);
            UpdateSkillFlow.injectSkillCategoryDefaults(changed, this);
        }

        if (this.isType('device') && this.system.category === 'rcc') {
            const sys = changed.system as { sharing?: number; noise_reduction?: number; technology?: { rating?: number } } | undefined;
            if (sys && (sys.sharing !== undefined || sys.noise_reduction !== undefined || sys.technology?.rating !== undefined)) {
                const currentRating = sys.technology?.rating !== undefined
                    ? Math.max(0, Number(sys.technology.rating) || 0)
                    : this.getRating();
                const rawSharing = sys.sharing !== undefined ? Number(sys.sharing) : Number(this.system.sharing || 0);
                const rawNoise = sys.noise_reduction !== undefined ? Number(sys.noise_reduction) : Number(this.system.noise_reduction || 0);
                const changedField = sys.sharing !== undefined && sys.noise_reduction === undefined
                    ? 'sharing'
                    : (sys.noise_reduction !== undefined && sys.sharing === undefined ? 'noise_reduction' : 'both');

                const clamped = RiggingRules.clampRCCAllocation(currentRating, rawSharing, rawNoise, changedField);
                if (sys.sharing !== undefined || clamped.sharing !== Number(this.system.sharing || 0)) {
                    sys.sharing = clamped.sharing;
                }
                if (sys.noise_reduction !== undefined || clamped.noise_reduction !== Number(this.system.noise_reduction || 0)) {
                    sys.noise_reduction = clamped.noise_reduction;
                }
            }
        }

        return super._preUpdate(...args);
    }

    /**
     * Handle system specific things before this item is deleted
     * @param args
     */
    override async _preDelete(...args: Parameters<Item['_preDelete']>) {
        await StorageFlow.deleteStorageReferences(this);
        return super._preDelete(...args);
    }

    /**
     * Override getEmbeddedDocument to support Nested Items
     */
    override getEmbeddedDocument(
        embeddedName: 'Item' | 'items',
        id: string,
        options?: GetEmbeddedDocumentOptions
    ): Item.Implementation | undefined;
    override getEmbeddedDocument(
        embeddedName: 'ActiveEffect' | 'effects',
        id: string,
        options?: GetEmbeddedDocumentOptions
    ): ReturnType<Item['getEmbeddedCollection']>;
    override getEmbeddedDocument(
        embeddedName: 'ActiveEffect' | 'effects' | 'Item' | 'items',
        id: string,
        options?: GetEmbeddedDocumentOptions
    ) {
        if (embeddedName === 'Item' || embeddedName === 'items') {
            return this.getOwnedItem(id);
        }
        return super.getEmbeddedDocument(embeddedName, id, options);
    }
}
