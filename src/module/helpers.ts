import { BiofeedbackDamageType, DamageType } from './types/item/Action';
import { SR5Actor } from "./actor/SR5Actor";
import { DeleteConfirmationDialog } from "./apps/dialogs/DeleteConfirmationDialog";
import { PromptDialogData, PromptDialog } from './apps/dialogs/PromptDialog';
import { DEFAULT_ID_LENGTH, FLAGS, LENGTH_UNIT, LENGTH_UNIT_TO_METERS_MULTIPLIERS, SYSTEM_NAME } from "./constants";
import { DataDefaults } from "./data/DataDefaults";
import { SR5Item } from './item/SR5Item';
import { ModifiableValue } from './mods/ModifiableValue';
import { SuccessTestData } from "./tests/SuccessTest";
import { Translation } from './utils/strings';
import { AttributeFieldType } from "./types/template/Attributes";
import { SkillFieldType } from "./types/template/Skills";
import { ModifiedDamageType } from "./types/rolls/ActorRolls";
import { RangeTemplateType } from "./types/template/Weapon";
import { MatrixTestData, OpposedMatrixTestData } from './tests/MatrixTest';

import ApplicationV2 = foundry.applications.api.ApplicationV2;

type OneOrMany<T> = T | T[];

interface ConfirmDeletionOptions {
    askForConfirmation?: boolean;
}

export class Helpers {
    /**
     * Round a number to a given number of decimal places.
     *
     * @param value The number to round.
     * @param decimals The number of decimal places (default: 3).
     * @returns The rounded number.
     */
    static roundTo(value: number, decimals = 3): number {
        const multiplier = Math.pow(10, decimals);
        return Math.round(value * multiplier) / multiplier;
    }

    static listItemId(event: { currentTarget: HTMLElement }): string {
        return event.currentTarget.closest<HTMLElement>('.list-item')!.dataset.itemId as string;
    }

    static listItemUuid(event: { currentTarget: HTMLElement }): string {
        return event.currentTarget.closest<HTMLElement>('.list-item')!.dataset.uuid as string;
    }

    static listHeaderId(event: { currentTarget: HTMLElement }): string {
        return event.currentTarget.closest<HTMLElement>('.list-header')!.dataset.itemId as string;
    }

    static eventUuid(event: { currentTarget?: HTMLElement | null }): string {
        return event.currentTarget?.dataset?.uuid ?? '';
    }

    // replace 'SR5.'s on keys with 'SR5_DOT_'
    static onSetFlag(data: unknown): unknown {
        if (!data || typeof data !== 'object') return data;
        const newData: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(data)) {
            const newKey = key.replace('SR5.', 'SR5_DOT_');
            newData[newKey] = this.onSetFlag(value);
        }
        return newData;
    }

    // replace 'SR5_DOT_' with 'SR5.' on keys
    static onGetFlag(data: unknown): unknown {
        if (!data || typeof data !== 'object') return data;
        const newData: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(data)) {
            const newKey = key.replace('SR5_DOT_', 'SR5.');
            newData[newKey] = this.onGetFlag(value);
        }
        return newData;
    }

    static isMatrix(atts: boolean | OneOrMany<string | AttributeFieldType | SkillFieldType>): boolean {
        if (!atts) return false;
        if (typeof atts === 'boolean') return atts;
        // array of labels to check for on the incoming data
        const matrixLabels = [
            'SR5.MatrixAttrFirewall',
            'SR5.MatrixAttrDataProc',
            'SR5.MatrixAttrSleaze',
            'SR5.MatrixAttrAttack',
            'SR5.Skill.Computer',
            'SR5.Skill.Hacking',
            'SR5.Skill.Cybercombat',
            'SR5.Skill.ElectronicWarfare',
            'SR5.Skill.Software',
        ];
        if (!Array.isArray(atts)) atts = [atts];
        atts = atts.filter((att) => att);
        // iterate over the attributes and return true if we find a matrix att
        for (const att of atts) {
            const label = typeof att === 'object' ? att.label : att;
            if (matrixLabels.includes(label)) {
                return true;
            }
        }
        // if we don't find anything return false
        return false;
    }

    static setupCustomCheckbox(app: ApplicationV2, html: JQuery) {
        const setContent = (el) => {
            const checkbox = $(el).children('input[type=checkbox]');
            const checkmark = $(el).children('.checkmark');
            if ($(checkbox).prop('checked')) {
                $(checkmark).addClass('fa-check-circle');
                $(checkmark).removeClass('fa-circle');
            } else {
                $(checkmark).addClass('fa-circle');
                $(checkmark).removeClass('fa-check-circle');
            }
        };
        html.find('label.checkbox').each(function (this: HTMLElement) {
            setContent(this);
        });
        html.find('label.checkbox').on('click', (event) => setContent(event.currentTarget));
    }

    static label(str: string) {
        // Gracefully fail if for falsy values.
        if (!str) return '';

        const frags = str.split('_');
        for (let i = 0; i < frags.length; i++) {
            frags[i] = frags[i].charAt(0).toUpperCase() + frags[i].slice(1);
        }
        frags.forEach((frag, idx) => {
            if (frag === 'Processing') frags[idx] = 'Proc.';
            if (frag === 'Mechanic') frags[idx] = 'Mech.';
        });
        return frags.join(' ');
    }

    static orderKeys<T extends object>(obj: T): T {
        const record = obj as Record<string, unknown>;
        const keys = Object.keys(record).sort(function keyOrder(k1, k2) {
            if (k1 < k2) return -1;
            if (k1 > k2) return +1;
            return 0;
        });

        let i;
        const after: Record<string, unknown> = {};
        for (i = 0; i < keys.length; i++) {
            after[keys[i]] = record[keys[i]];
            delete record[keys[i]];
        }

        for (i = 0; i < keys.length; i++) {
            record[keys[i]] = after[keys[i]];
        }
        return obj;
    }

    static hasModifiers(event?: Pick<KeyboardEvent, 'shiftKey' | 'altKey' | 'ctrlKey' | 'metaKey'> | null) {
        return event && (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey);
    }

    static filter(obj, comp: (entry: [string, unknown]) => boolean) {
        const retObj = {};
        if (typeof obj === 'object' && obj !== null) {
            Object.entries(obj).forEach(([key, value]) => {
                if (comp([key, value])) retObj[key] = value;
            });
        }
        return retObj;
    }

    static addLabels(obj, label) {
        if (typeof obj === 'object' && obj !== null) {
            if (!Object.hasOwn(obj, 'label') && Object.hasOwn(obj, 'value') && label !== '') {
                obj.label = label;
            }
            Object.entries(obj)
                .filter(([, value]) => typeof value === 'object')
                .forEach(([key, value]) => { Helpers.addLabels(value, key); });
        }
    }

    /* Handle Shadowrun style shortened attribute names with typical three letter shortening. */
    static shortenAttributeLocalization(label: string, length = 3): string {
        const name = game.i18n.localize(label as Translation);

        if (length <= 0) {
            return name;
        }

        if (name.length < length) {
            length = name.length;
        }

        return name.slice(0, length).toUpperCase();
    }

    // TODO: Foundry 0.9 Should TokenDocument be used instead of Token?
    // TODO: Check canvas.scene.tokens
    /**
     * Retrieve a Token by its ID from the current canvas.
     * @param id The token's ID. If omitted, returns the first controlled token or undefined.
     * @returns The Token instance or undefined if not found.
     */
    static getToken(id?: string): foundry.canvas.placeables.Token | undefined {
        if (!canvas || !canvas.ready || !canvas.tokens) return undefined;

        if (id) return canvas.tokens.placeables.find(token => token.id === id);

        // If no id is provided, return the first controlled token if available
        return canvas.tokens.controlled.length > 0 ? canvas.tokens.controlled[0] : undefined;
    }

    /**
     * Use this helper to get a tokens actor from any given scene id.
     * @param sceneTokenId A mixed id with the format '<sceneId>.<tokenid>
     */
    static getSceneTokenActor(sceneTokenId: string): SR5Actor | null {
        const [sceneId, tokenId] = Helpers.deconstructSceneTokenId(sceneTokenId);
        const token = Helpers.getSceneTokenDocument(sceneId, tokenId);
        if (!token) return null;
        return token.actor;
    }

    static deconstructSceneTokenId(sceneTokenId: string): [sceneId: string, tokenId: string] {
        return sceneTokenId.split('.') as [sceneId: string, tokenId: string];
    }

    static getSceneTokenDocument(sceneId, tokenId): TokenDocument | undefined {
        const scene = game.scenes?.get(sceneId);
        if (!scene) return undefined;
        const token = scene.tokens.get(tokenId);
        if (!token) return undefined;

        return token;
    }

    static getUserTargets(user?: User | null): foundry.canvas.placeables.Token[] {
        user = user || game.user;

        if (!user) return []

        return Array.from(user.targets);
    }

    static userHasTargets(user?: User | null): boolean {
        user = user || game.user;

        if (!user) return false;

        return user.targets.size > 0;
    }

    /**
     * Measure the distance between the centers of two tokens of a scene in length units,
     * factoring in both 2D distance and 3D elevation difference.
     *
     * The scene's distance unit is converted to meters.
     *
     * If wall-height is installed and using tokenHeight, it will be used for elevation.
     *
     * @param tokenOrigin
     * @param tokenDest
     * @returns Distance in whole meters
     */
    static measureTokenDistance(tokenOrigin: TokenDocument, tokenDest: TokenDocument): number {
        const scene = tokenOrigin?.parent;
        if (!scene || !tokenDest) return 0;

        // 2d coordinates and distance
        const { x: originX, y: originY } = tokenOrigin.getCenterPoint();
        const { x: destX, y: destY } = tokenDest.getCenterPoint();
        const origin2D = { x: originX, y: originY };
        const dest2D = { x: destX, y: destY };

        // Use gridSpace to measure in grids instead of distance. This will give results parity to FoundryVTTs canvas ruler.
        // all three declare the same signature, so measure through one of them no matter the scene's grid type.
        const grid = scene.grid as foundry.grid.SquareGrid;
        const distanceInGridUnits2D = grid.measurePath([origin2D, dest2D]);

        // 3d coordinates and distance
        const originLOSHeight = Helpers.getTokenLOSHeight(tokenOrigin);
        const destLOSHeight = Helpers.getTokenLOSHeight(tokenDest);
        const elevationDifference = (tokenOrigin.elevation + originLOSHeight) - (tokenDest.elevation + destLOSHeight);
        const origin3D = new PIXI.Point(0, 0);
        const dest3D = new PIXI.Point(distanceInGridUnits2D.distance, elevationDifference);

        const distanceInGridUnits3D = Helpers.measurePointDistance(origin3D, dest3D);

        return Helpers.convertLengthUnit(distanceInGridUnits3D, grid.units);
    }

    /**
     * Measure distance between two points on a grid in length units.
     *
     * @param origin
     * @param destination
     * @returns Distance without a unit.
     */
    static measurePointDistance(origin: PIXI.Point, destination: PIXI.Point): number {
        const sideA = origin.x + destination.x;
        const sideB = origin.y + destination.y;
        return Math.sqrt(Math.pow(sideA, 2) + Math.pow(sideB, 2))
    }

    /**
     * Determine a tokens line of sight height.
     *
     * Default Foundry will use 0, while wall-height might have defined another value on the token.
     *
     * The auto height generation of wall-height isn't supported.
     *
     * @param token
     * @returns
     */
    static getTokenLOSHeight(token: TokenDocument): number {
        return (token.flags['wall-height'] as { tokenHeight?: number } | undefined)?.tokenHeight ?? 0;
    }

    /**
     * How many meters one grid distance unit of a scene has.
     *
     * A missing or unknown unit is read as meters, the default unit of the system.
     */
    static getMetersPerUnit(unit: string): number {
        const multiplier = LENGTH_UNIT_TO_METERS_MULTIPLIERS[unit.trim().toLowerCase()];
        if (multiplier === undefined)
            console.debug(`Shadowrun 5e | Distance can't be converted from ${unit} to ${LENGTH_UNIT}. If empty, the scene unit configuration is missing.`);

        return multiplier ?? 1;
    }

    /** How many pixels one meter takes up on the viewed scene. */
    static getPixelsPerMeter(): number {
        return canvas.dimensions!.distancePixels / Helpers.getMetersPerUnit(canvas.grid!.units);
    }

    /** Convert a length to whole meters. */
    static convertLengthUnit(length: number, fromUnit: string): number {
        return Math.round(length * Helpers.getMetersPerUnit(fromUnit));
    }

    static getControlledTokens(): foundry.canvas.placeables.Token[] {
        if (!canvas || !canvas.ready || !canvas.tokens) return [];
        return canvas.tokens.controlled;
    }

    /**
     * Determine if the current user has any tokens selected.
     * @returns true if one or more tokens have been selected.
     */
    static userHasControlledTokens(): boolean {
        if (!canvas || !canvas.ready || !canvas.tokens) return false;
        return canvas.tokens.controlled.length > 0;
    }

    /**
     * Return all actors connected to all user controlled tokens.
     * @returns An array token actors.
     */
    static getControlledTokenActors(): SR5Actor[] {
        if (!canvas?.ready) return []

        const tokens = Helpers.getControlledTokens();
        return tokens.map(token => token.actor) as SR5Actor[];
    }

    /**
     * return all tokens a user has targeted at the moment.
     * @returns An array tokens.
     */
    static getTargetedTokens(): foundry.canvas.placeables.Token[] {
        if (!canvas.ready || !game.user) return [];

        return Array.from(game.user.targets);
    }

    /**
     * Return either all user selected token actors or the users game character actor.
     * @returns An array of actors.
     */
    static getSelectedActorsOrCharacter(): SR5Actor[] {
        if (!game.user) return [];

        const actors = Helpers.getControlledTokenActors();

        // Try to default to a users character.
        if (actors.length === 0 && game.user.character?.uuid) {
            const character = fromUuidSync(game.user.character.uuid);
            if (character && character instanceof SR5Actor) actors.push(character);
        }

        return actors;
    }

    static async getMatrixTestTargetDocuments(testData: MatrixTestData | OpposedMatrixTestData): Promise<(SR5Item | SR5Actor | TokenDocument)[]> {
        const documents = await this.getTestTargetDocuments(testData);

        if (testData.iconUuid) {
            const document = await fromUuid(testData.iconUuid) as SR5Item | SR5Actor | TokenDocument;

            if (document instanceof SR5Item) {
                documents.unshift(document);
            }

            if (document instanceof SR5Actor) {
                documents.unshift(document);
            }
        }

        return documents;
    }

    /**
     * Given a SuccessTestData subset fetch all target actors.
     *
     * TODO: TEST this whole function with all use cases....
     * TODO: CHECK THIS ASSUMPTION?
     * BEWARE: A target will always be token based BUT linked actors provide an actor uuid instead of
     * pointing to their token actors.
     *
     * @param testData The test data containing target uuids.
     * @returns A list of documents targeted by the original test.
     */
    static async getTestTargetDocuments(testData: SuccessTestData): Promise<(SR5Actor | SR5Item | TokenDocument)[]> {
        const documents: (SR5Actor | SR5Item | TokenDocument)[] = [];
        for (const uuid of testData.targetUuids) {
            const document = await fromUuid(uuid);

            if (document instanceof SR5Item) {
                documents.push(document);
                continue;
            }

            if (document instanceof SR5Actor) {
                documents.push(document);
                continue;
            }

            // In case of a Token, extract it's synthetic actor.
            if (document instanceof TokenDocument) {
                if (!document.actor) continue;
                documents.push(document.actor);
                continue;
            }

            // Inform about unexpected document types.
            console.error(`Shadowrun5e | testData with targets containt UUID ${uuid} which doesn't provide an actor or syntheic actor`, document);
        }
        return documents;
    }

    /**
     * Check given test for actors to use for opposed tests.
     *
     * @param testData The test to use for actor selection
     * @returns A list of actors that should be used for an opposed test.
     */
    static async getOpposedTestTargets(testData: SuccessTestData): Promise<(SR5Actor | SR5Item | TokenDocument)[]> {
        const overwriteSelectionWithTarget = game.settings.get(SYSTEM_NAME, FLAGS.DefaultOpposedTestActorSelection) as boolean;

        // Honor user preference of using test targets, if any are set.
        if (overwriteSelectionWithTarget && testData.targetUuids.length > 0) {
            return Helpers.getTestTargetDocuments(testData);
        }

        // Otherwise fallback to default behavior
        return Helpers.getSelectedActorsOrCharacter();
    }

    /**
     * Get Matrix targets from a test
     * @param testData
     */
    static async getOpposedMatrixTestTargets(testData: MatrixTestData): Promise<(SR5Item | SR5Actor | TokenDocument)[]> {
        const overwriteSelectionWithTarget = game.settings.get(SYSTEM_NAME, FLAGS.DefaultOpposedTestActorSelection) as boolean;

        // Honor user preference of using test targets, if any are set.
        if (overwriteSelectionWithTarget && testData.iconUuid !== '')
            return Helpers.getMatrixTestTargetDocuments(testData);

        // Otherwise fallback to default behavior
        return Helpers.getOpposedTestTargets(testData);
    }

    static createRangeDescription(label: Translation, distance: number, modifier: number): RangeTemplateType {
        const localizedLabel = game.i18n.localize(label);
        return { label: localizedLabel, distance, modifier }
    }

    /**
     * Depending on the system setting allow GMs to define if they want to always display the name within the actor
     * or within the token.
     *
     * This can be relevant for when GMs either manually or by module change the tokens name, while the actors name
     * is untouched and might even be detrimental to share with players.
     *
     * @param doc Any document that can be targeted by a Success Test
     * @returns A string representing this documents name.
     */
    static getChatSpeakerName(doc: unknown): string {
        if (!doc || typeof doc !== "object") return '';

        if (doc instanceof SR5Item) return doc.name;

        const useTokenNameForChatOutput = game.settings.get(SYSTEM_NAME, FLAGS.ShowTokenNameForChatOutput);
        const token = doc instanceof TokenDocument ? doc : doc instanceof SR5Actor ? doc.getToken() : null;

        if (useTokenNameForChatOutput && token) return token.name;
        return "name" in doc && typeof doc.name === "string" ? doc.name : "";
    }

    /**
     * Given an actor this will display either the actor or token name, when there is any.
     *
     * The use token name setting is also respected.
     *
     * @param doc Any document that can be targeted by a Success Test
     * @returns A path pointing to an image.
     */
    static getChatSpeakerImg(doc: unknown): string {
        if (!doc || typeof doc !== "object") return '';

        if (doc instanceof SR5Item) return doc.img!;

        const useTokenForChatOutput = game.settings.get(SYSTEM_NAME, FLAGS.ShowTokenNameForChatOutput);
        const token = doc instanceof TokenDocument ? doc : doc instanceof SR5Actor ? doc.getToken() : null;

        if (useTokenForChatOutput && token) return token.texture.src || '';
        return "img" in doc && typeof doc.img === "string" ? doc.img : "";
    }

    static createDamageData(
        value: number,
        type: DamageType['type']['value'],
        ap = 0,
        element: DamageType['element']['value'] = '',
        biofeedback: BiofeedbackDamageType = '',
        normalWeapon = false,
        sourceItem?: SR5Item
    ): DamageType {
        const damage = DataDefaults.createData('damage');
        damage.base = value;
        damage.value = value;
        damage.type.base = type;
        damage.type.value = type;
        damage.ap.base = ap;
        damage.ap.value = ap;
        damage.element.base = element;
        damage.element.value = element;
        damage.biofeedback = biofeedback;
        damage.normal_weapon = normalWeapon;

        if (sourceItem?.actor) {
            damage.source = {
                actorId: sourceItem.actor.id as string,
                itemType: sourceItem.type,
                itemId: sourceItem.id as string,
                itemName: sourceItem.name
            };
        }

        return damage;
    }

    /**
     * Retrieves the item causing the damage, if there is any.
     * This only works for embedded items at the moment
     */
    static findDamageSource(damageData: DamageType): SR5Item | undefined {
        if (!game.actors) return undefined;

        if (!damageData.source) return undefined;

        const actorId = damageData.source.actorId;
        const actorSource = game.actors.get(actorId)

        if (!actorSource) return undefined;

        // First search the actor itself for the item
        const itemId = damageData.source.itemId;
        const actorItem = actorSource.items.get(itemId);
        if (actorItem) {
            return actorItem;
        }

        // If we did not find anything on the actor, search the active tokens (the item might only exist on a non linked token)
        // This will not work if we are on a different scene or the token got deleted, which is expected when you put an
        // item on a token without linking it.
        const tokens = actorSource.getActiveTokens();
        let tokenItem: SR5Item | undefined;
        tokens.forEach(token => {
            if (!token.actor) return;

            const foundItem = token.actor.items.get(itemId);
            if (foundItem) {
                tokenItem = foundItem;
            }
        });

        return tokenItem;
    }

    /** Modifies given damage value and returns both original and modified damage
     *
     * For better readability reduceDamageByHits wraps this method to avoid negative params in the call signature.
     * so instead of
     * > modifyDamageByHits(incoming, -hits, label)
     * do this instead
     * > reduceDamageByHits(incoming, hits, label)
     *
     * @param incoming A DamageType value to be modified from
     * @param hits Positive or negative hits to change the damage value with.
     * @param modificationLabel The translatable label for the modification
     */
    static modifyDamageByHits(incoming: DamageType, hits: number, modificationLabel: string): ModifiedDamageType {
        const modified = foundry.utils.duplicate(incoming) as DamageType;

        const mod = new ModifiableValue(modified);
        mod.addUnique(modificationLabel, hits);
        mod.calcTotal({ min: 0 });

        return { incoming, modified };
    }

    /** Reduces given damage value and returns both original and modified damage.
     *
     * Should you want RAISE the damage value, use modifyDamageByHits directly.
     *
     * @param incoming A DamageType value to be modified from
     * @param hits Positive hits to reduce the damage value with! Should the hits amount be negative, use modifyDamageByHits.
     * @param modificationLabel The translatable label for the modification
     */
    static reduceDamageByHits(incoming: DamageType, hits: number, modificationLabel: string): ModifiedDamageType {
        if (hits < 0) hits = 0;
        return Helpers.modifyDamageByHits(incoming, -hits, modificationLabel);
    }

    /**
     * Check if the user holds a key bound to an action of the system.
     *
     * The default keys are named after flags of the event, like shiftKey. A key chosen by the user is stored
     * as its key code instead and can need modifiers.
     */
    static isKeybindingHeld(action: string, event: Event): boolean {
        const keyboard = game.keyboard!;
        const isModifierHeld = (modifier: string) => keyboard.isModifierActive(modifier as 'SHIFT');
        return game.keybindings.get(SYSTEM_NAME, action).some(({ key, modifiers }) =>
            event[key] === true || (keyboard.downKeys.has(key) && !!modifiers?.every(isModifierHeld)));
    }

    /**
     * Ask user for confirmation if something should be permanantly deleted.
     * @param options.askForConfirmation Wheter not actually ask. This is a unittest switch.
     */
    static async confirmDeletion(options: ConfirmDeletionOptions = {askForConfirmation: true}): Promise<boolean> {
        if (!options.askForConfirmation) return true;
        const dialog = new DeleteConfirmationDialog();
        await dialog.select();
        return !dialog.canceled && dialog.selectedButton === 'delete';
    }

    /**
     * Creates a data entry for a skill field with a random ID.
     *
     * @param skillDataPath The data path where the skill should be added (e.g., 'data.skills.active').
     * @param skillField The skill field data to insert.
     * @param idLength The length of the generated random ID.
     * @returns An object containing the generated ID and the update data, or undefined if the path is invalid.
     */
    static getRandomIdSkillFieldDataEntry(
        skillDataPath: string,
        skillField: SkillFieldType,
        idLength: number = DEFAULT_ID_LENGTH
    ): { id: string, updateSkillData: Record<string, Record<string, SkillFieldType>> } | undefined {
        if (!skillDataPath || skillDataPath.length === 0) return undefined;

        const id = foundry.utils.randomID(idLength);
        const updateSkillData = {
            [skillDataPath]: { [id]: skillField }
        };

        return { id, updateSkillData }
    }

    /**
     * A simple helper to get an data entry for updating with Entity.update
     *
     * @param path The main data path as a doted string relative from the type data (not document data).
     * @param value Whatever needs to be stored.
     *
     */
    static getUpdateDataEntry(path: string, value: unknown): Record<string, unknown> {
        return { [path]: value };
    }

    /**
     * A simple helper to delete existing document data keys with Entity.update
     *
     * @param path The main data path as doted string relative from the item type data (not document data). data.skills.active
     * @param key The single sub property within the path that's meant to be deleted. 'test'
     *
     * @return An expected return object could look like this: {'data.skills.active': {'-=Pistols': null}} and would
     *         remove the Pistols key from the 'data.skills.active' path within Entity.system.skills.active.
     */
    static getDeleteKeyUpdateData(path: string, key: string): Record<string, Record<string, null>> {
        // Entity.update utilizes the mergeObject function within Foundry.
        // That functions documentation allows property deletion using the -= prefix before property key.
        return { [path]: { [`-=${key}`]: null } };
    }

    /**
     * Alphabetically sort any SR5 config object with a key to label structure.
     *
     * Sorting should be aware of UTF-8, however please blame JavaScript if it's not. :)
     *
     * @param configValues The config value to be sorted
     * @param asc Set to true for ascending sorting order and to false for descending order.
     * @return Sorted config values given by the configValues parameter
     */
    static sortConfigValuesByTranslation(configValues: Record<string, Translation>, asc = true) {
        // Filter entries instead of values to have a store of ids for easy rebuild.
        const sortedEntries = Object.entries(configValues).sort(([, a], [, b]) => {
            const comparatorA = game.i18n.localize(a);
            const comparatorB = game.i18n.localize(b);
            const comparison = comparatorA.localeCompare(comparatorB);

            // Multiply by -1 to instantly invert the sort direction
            return asc ? comparison : -comparison;
        });

        return Object.fromEntries(sortedEntries);
    }

    /**
     * Return a list of users with the given permission for the given document.
     *
     * @param document A foundry Document implementation.
     * @param permission A foundry access permission
     * @param active If true, will only return users that are also currently active.
     */
    static getPlayersWithPermission(
        document: SR5Actor | SR5Item,
        permission: keyof typeof CONST.DOCUMENT_OWNERSHIP_LEVELS,
        active = true
    ): User[] {
        if (!game.users) return [];

        return game.users.filter(user => {
            if (user.isGM) return false;
            if (!document.testUserPermission(user, permission)) return false;
            // Check for active state.
            if (active && !user.active) return false;

            return true;
        });
    }

    /**
     * Fetch entities from global or pack collections using data acquired by Foundry Drag&Drop process
     * @param data Foundry Drop Data
     */
    static async getEntityFromDropData(data: { type: 'Actor' | 'Item', pack: string, id: string }): Promise<SR5Actor | SR5Item | undefined> {
        if (!game.actors || !game.items) return undefined;

        if (data.pack && data.type === 'Actor')
            return Helpers.getEntityFromCollection(data.pack, data.id) as Promise<SR5Actor>;

        if (data.pack && data.type === 'Item')
            return Helpers.getEntityFromCollection(data.pack, data.id) as Promise<SR5Item>;

        if (data.type === 'Actor')
            return game.actors.get(data.id);

        if (data.type === 'Item')
            return game.items.get(data.id);

        return undefined;
    }

    /**
     * Fetch entities from a pack collection
     * @param collection The pack name as stored in the collection property
     * @param id The entity id in that collection
     */
    static async getEntityFromCollection(collection: string, id: string): Promise<ClientDocument | null | undefined> {
        const pack = game.packs.find((p) => p.collection === collection);
        return pack?.getDocument(id);
    }

    /**
     * Return true if all given keys are present in the given object.
     * Values don't matter for this comparison.
     */
    static objectHasKeys(obj: object, keys: string[]): boolean {
        for (const key of keys) {
            if (!Object.hasOwn(obj, key)) return false;
        }

        return true;
    }

    /**
     * Show the DocumentSheet of whatever entity link uuid.
     *
     * This function is designed to work in cojunction with the content-link CSS-class used by Foundry opening
     * the given id. Because of this only entity-links with uuid dataset entries should trigger.
     *
     * @param event A PointerEvent by user interaction.
     */
    static async renderEntityLinkSheet(event: Event | JQuery.ClickEvent) {
        const element = $(event.currentTarget as HTMLElement);
        const uuid = element.data('uuid');
        await Helpers.renderDocumentSheet(uuid);
    }

    /**
     * Fetch a Document using the FoundryVTT UUID and render it's connected sheet.
     *
     * @param uuid Generated by Document.uuid property.
     * @param resolveTokenToActor Should the uuid resolve to a TokenDocument, rather render it's actor.
     */
    static async renderDocumentSheet(uuid: string, resolveTokenToActor = true) {
        if (!uuid) return;
        let document: unknown = await fromUuid(uuid);
        if (!document) return;
        if (document instanceof TokenDocument && resolveTokenToActor && document.actor)
            document = document.actor;
        if (document instanceof SR5Actor || document instanceof SR5Item)
            await document?.sheet?.render(true);
    }

    /**
     * Sanitize keys to not use characters used within FoundryVTT Document#update and expandObject methods.
     *
     * @param key The key, maybe containing prohibited characters
     * @param replace The characters to replaces prohibited characters with
     * @returns key without
     */
    static sanitizeDataKey(key: string, replace = ''): string {
        const spicyCharacters = ['.', '-='];
        for (const character of spicyCharacters)
            key = key.replaceAll(character, replace);
        return key;
    }

    /**
     * This method tries to get an owned actor of the user.
     * If none are found it will return null
     * If exactly one is found, it will automatically return the found actor
     * If several are found it prompts the user to choose on of the available actors
     * @returns an actor
     */
    static async chooseFromAvailableActors() {
        const availableActors = game.actors?.filter(e => e.isOwner && e.hasPlayerOwner) ?? [];

        if (availableActors.length === 0) {
            return undefined;
        }

        if (availableActors.length === 1) {
            return availableActors[0]
        } else {
            const data: PromptDialogData = {
                title: game.i18n.localize('SR5.Skill.Teamwork.ParticipantActor'),
                templateData: { actors: availableActors },
                templatePath: 'systems/shadowrun5e/dist/templates/apps/dialogs/choose-actor-dialog.hbs',
                buttons: {
                    confirm: {
                        label: game.i18n.localize('SR5.Dialogs.Common.Ok')
                    },
                    cancel: {
                        label: game.i18n.localize('SR5.Dialogs.Common.Cancel')
                    }
                },
                default: 'confirm',
                // oxlint-disable-next-line typescript/require-await -- Dialog callback contract expects a Promise.
                onAfterClose: async html => {
                    const selected = html.find('select[name="actor"]').val();
                    return { actorId: selected };
                }
            };

            const dialog = new PromptDialog(data, {
                position: {
                    width: 420,
                    height: 'auto',
                }
            });

            const selection = await dialog.select() as { actorId?: unknown };
            if (dialog.canceled || dialog.selectedButton !== 'confirm') return undefined;

            const chosenActor = selection.actorId as string | undefined;
            if (!chosenActor) return undefined;

            return game.actors.get(chosenActor);
        }
    }

    /**
     * A method to capitalize the first letter of a given string.
     * This allows to transform skill and attribute ids to the corresponding translation sub-keys
     * See @see getSkillTranslation @see getAttributeTranslaton
     * @param string
     * @returns the string with a capitalized first letter
     */
    static capitalizeFirstLetter(string: string) {
        return string.charAt(0).toUpperCase() + string.slice(1);
    }

    /**
     * Translates a skill id or name, like unarmed_combat
     * @param skill
     * @returns the translation or the given skill when it is unknown
     */
    static getSkillTranslation(skill: string): string {
        return Helpers.localizeName(skill, 'SR5.Skill');
    }

    /**
     * Translate an attribute
     * @param attribute
     * @returns translation
     */
    static getAttributeTranslation(attribute: string): string {
        return game.i18n.localize(`SR5.Attr${this.capitalizeFirstLetter(attribute)}` as Translation)
    }

    /**
     * Transform uuid into a format that can be stored as keys in Foundry without object splitting.
     */
    static uuidForStorage(uuid: string) {
        return uuid.replaceAll('.', '_');
    }

    /**
     * Reforms a transformed uuid back into a usable format.
     */
    static uuidFromStorage(uuid: string) {
        return uuid.replaceAll('_', '.');
    }

    /**
     * Sort a list of documents by name in ascending alphabetical order.
     *
     * @param a Any type of document data
     * @param b Any type of document data
     * @returns
     */
    static sortByName(a: { name: string }, b: { name: string }) {
        if (a.name > b.name) return 1;
        if (a.name < b.name) return -1;
        return 0;
    }

    /**
     * Slugify a name to match it's label counterpart in the i18n files.
     * For that it needs to be PascalCase and without spaces.
     *
     * This can happen when displaying a packs document name translated on
     * sheet, as the document name will be human readable and in English, while
     * on sheet it should be match the display language.
     */
    static transformToLabel(name: string) {
        return name
            // Remove issues with splitting whitespaces.
            .trim()
            // Normalize string
            .toLowerCase()
            .replace(/[_-]+/g, ' ')
            // PascalCase
            .split(' ')
            .map(word => {
                return word.charAt(0).toUpperCase() + word.slice(1);
            })
            // Return and remove all non-alphanumerics
            .join('')
            .replace(/[^a-zA-Z0-9]/g, '');
    }

    /**
     * Localize any document name with using i18n.
     * If no localization can be made, return the name as is.
     * 
     * @param name The name of the document.
     * @param baseLabel The base label to use for localization.
     */
    static localizeName(name: string, baseLabel = 'SR5') {
        if (!baseLabel) return name;

        const label = Helpers.buildLabel(baseLabel, name);
        const translation = game.i18n.localize(label);
        return translation === label ? name : translation;
    }

    static buildLabel(baseLabel: string, subLabel: string) {
        const slug = Helpers.transformToLabel(subLabel);
        return `${baseLabel}.${slug}` as Translation;
    }
}
