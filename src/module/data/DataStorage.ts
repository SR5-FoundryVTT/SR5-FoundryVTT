import { FLAGS, SYSTEM_NAME } from "../constants";
import { SocketMessage } from "../sockets";

/**
 * The complete global storage.
 *
 * Open ended on purpose: sections are claimed by whatever module needs one, and the known
 * ones are described by Shadowrun.Storage. Values are whatever survives a JSON round trip
 * through the world setting.
 */
export type DataStorageContent = Partial<Shadowrun.Storage> & Record<string, unknown>;

/**
 * Payloads of the socket messages a player sends to have a GM write for them.
 */
export interface DataStorageSetMessageData {
    key: string;
    value: unknown;
}

export interface DataStorageUnsetMessageData {
    key: string;
}

/**
 * Several changes to apply with a single write of the storage.
 */
export interface DataStorageChanges {
    set?: Record<string, unknown>;
    unset?: string[];
}

/**
 * Serialized top level sections of the last seen storage, to tell which ones an update
 * touched. The setting onChange only ever hands over the complete storage.
 */
let lastSeenSections: Record<string, string> = {};

/**
 * Handle the global storage setting for the system.
 * 
 * This allows you to store data globally, without a FoundryVTT document, and retrieve it later.
 * Since it's stored within a world setting, this will handle the GM socket updates for you.
 * 
 * NOTE: Foundry doesn't do it's typical differential merge on updates, nor does it handle unset / delete.
 * 
 * Usage:
 * > const mydata = game.shadowrun5e.storage.get('key1.key2');
 * > mydata.subValue = 'new value';
 * > await game.shadowrun5e.storage.set('key1.key2', mydata);
 */
export const DataStorage = {
    /**
     * Determine which top level storage keys changed compared to the last check.
     *
     * Each call becomes the baseline for the next, so call it once per storage change only.
     *
     * @param storage The current complete storage.
     * @returns The changed (added, removed or modified) top level keys.
     */
    changedKeys: function (storage: DataStorageContent | undefined): string[] {
        const sections: Record<string, string> = {};
        for (const [key, value] of Object.entries(storage ?? {})) {
            sections[key] = JSON.stringify(value);
        }

        const keys = new Set([...Object.keys(sections), ...Object.keys(lastSeenSections)]);
        const changed = [...keys].filter(key => sections[key] !== lastSeenSections[key]);

        lastSeenSections = sections;
        return changed;
    },

    /**
     * Assure a usable data storage, even if data is lost.
     */
    validate: async function () {
        console.debug('Shadowrun 5e | Validating global data storage.');
        const storage: unknown = DataStorage.storage();
        if (!storage || typeof storage !== 'object') {
            ui.notifications?.error('Shadowrun 5e | Global data storage has been reset. Please check the console (F12) for more information.');
            console.error('Shadowrun 5e | Global data storage could not be loaded. Resetting to empty object. This might cause some game information to be deleted.', storage);
            await game.settings.set(SYSTEM_NAME, FLAGS.GlobalDataStorage, {});
        }

        // Baseline, so the first update after startup only reports what really changed.
        DataStorage.changedKeys(DataStorage.storage());
    },

    /**
     * Retrieve the top level storage object.
     * 
     * @returns object
     */
    storage: function(): DataStorageContent {
        return game.settings.get(SYSTEM_NAME, FLAGS.GlobalDataStorage);
    },

    /**
     * Overwrite the global data storage with a new object.
     *
     * @param storage The complete global storage. This will fully overwrite the current storage.
     */
    save: async function(storage: DataStorageContent) {
        await game.settings.set(SYSTEM_NAME, FLAGS.GlobalDataStorage, storage);
    },

    /**
     * Retrieve a storage key from the global data storage in a FoundryVTT typical way.
     *
     * The stored shape is only known to the caller, so give the expected type: nothing
     * validates that what comes back matches it.
     *
     * @param key A object property string 'key1.key2'
     * @returns The stored value, or undefined if not found
     */
    get: function <T = unknown>(key: string): T | undefined {
        return foundry.utils.getProperty(this.storage(), key) as T | undefined;
    },

    /**
     * Store a value in the global data storage.
     *
     * Players lack the permission to write world settings and hand it to an active GM.
     * Write the most specific key possible: the GM replaces whatever is stored below it.
     *
     * @param key A object property string 'key1.key2'
     * @param value Any value to store. Take care to not overwrite complete objects, if unwanted.
     */
    set: async function (key: string, value: unknown): Promise<void> {
        if (!game.user?.isGM) {
            console.debug('Shadowrun 5e | Requesting GM to set a value in global data storage.', key, value);
            SocketMessage.emitForGM(FLAGS.SetDataStorage, { key, value });
            // Alter the local copy to avoid this user reading the old value until the GM has saved:
            // a following read and write of the same list would drop this change. The GM's save
            // replaces the local copy again, so the order of these two statements doesn't matter.
            foundry.utils.setProperty(this.storage(), key, value);
            return;
        }

        const storage = this.storage();
        console.debug('Shadowrun 5e | Setting a value in global data storage.', key, value, storage);
        foundry.utils.setProperty(storage, key, value);
        await DataStorage.save(storage);
        console.debug('Shadowrun 5e | Value set in global data storage.', storage);
    },

    /**
     * Remove a key from the global data storage.
     *
     * Foundry doesn't handle unset on settings, so the containing object is rewritten.
     *
     * @param key A object property string 'key1.key2'
     */
    unset: async function (key: string): Promise<void> {
        if (!game.user?.isGM) {
            console.debug('Shadowrun 5e | Requesting GM to unset a value in global data storage.', key);
            // Sent even if the local copy lacks the key, as that copy can lag behind the GM's.
            SocketMessage.emitForGM(FLAGS.UnsetDataStorage, { key });
            // Alter the local copy to avoid this user still reading the removed key until the GM has saved.
            DataStorage._removeKey(this.storage(), key);
            return;
        }

        const storage = this.storage();

        console.debug('Shadowrun 5e | Unsetting a value in global data storage.', key, storage);
        if (DataStorage._removeKey(storage, key)) await DataStorage.save(storage);
    },

    /**
     * Set and remove several keys with one socket message and one write of the storage.
     *
     * Use this instead of set / unset in loops. Every write sends the complete storage to all
     * users, and a GM save arriving between two player writes would revert the player's local
     * copy of the later ones for a moment.
     *
     * @param changes Keys as taken by set and unset.
     */
    update: async function (changes: DataStorageChanges): Promise<void> {
        const set = Object.entries(changes.set ?? {});
        const unset = changes.unset ?? [];
        if (!set.length && !unset.length) return;

        const storage = this.storage();

        if (!game.user?.isGM) {
            console.debug('Shadowrun 5e | Requesting GM to update global data storage.', changes);
            SocketMessage.emitForGM(FLAGS.UpdateDataStorage, changes);
        } else {
            console.debug('Shadowrun 5e | Updating global data storage.', changes, storage);
        }

        // For players this alters the local copy only, to avoid reading old values until the GM has saved.
        for (const [key, value] of set) foundry.utils.setProperty(storage, key, value);
        for (const key of unset) DataStorage._removeKey(storage, key);

        if (game.user?.isGM) await DataStorage.save(storage);
    },

    /**
     * Delete a key from the given storage object.
     *
     * @returns false, when the key doesn't lead into an object.
     */
    _removeKey: function (storage: DataStorageContent, key: string): boolean {
        const path = key.split('.');
        const property = path.pop();
        if (!property) return false;

        const parent = path.length ? foundry.utils.getProperty(storage, path.join('.')) : storage;
        if (!parent || typeof parent !== 'object') return false;

        delete (parent as Record<string, unknown>)[property];
        return true;
    },

    /**
     * Handle socket messages around setting data storage as GM only.
     * @param message.data.key The set method key param
     * @param message.data.value The set method value param
     */
    _handleSetDataStorageSocketMessage: async function (message: Shadowrun.SocketMessageData) {
        if (!game.user?.isGM) return;

        const { key, value } = message.data as DataStorageSetMessageData;
        await DataStorage.set(key, value);
    },

    /**
     * Handle socket messages around unsetting data storage as GM only.
     * @param message.data.key The unset method key param
     */
    _handleUnsetDataStorageSocketMessage: async function (message: Shadowrun.SocketMessageData) {
        if (!game.user?.isGM) return;

        const { key } = message.data as DataStorageUnsetMessageData;
        await DataStorage.unset(key);
    },

    /**
     * Handle socket messages around updating data storage as GM only.
     * @param message.data The update method changes param
     */
    _handleUpdateDataStorageSocketMessage: async function (message: Shadowrun.SocketMessageData) {
        if (!game.user?.isGM) return;

        await DataStorage.update(message.data as DataStorageChanges);
    }
}
