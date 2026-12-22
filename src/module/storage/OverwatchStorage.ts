import { SR5Actor } from "../actor/SR5Actor";
import { DataStorage } from "../data/DataStorage";
import { Helpers } from "../helpers";

/**
 * General functionality around storing overwatch score values in global storage.
 */
export const OverwatchStorage = {
    // The global data storage key for overwatch scores.
    key: 'matrix.ow',

    /**
     * Set a specific overwatch score for a given actor
     */
    async setOverwatchScore(actor: SR5Actor, score: number) {
        if (isNaN(score)) return;
        if (!actor.uuid) return;
        const uuid = Helpers.uuidForStorage(actor.uuid);
        await DataStorage.set(`${OverwatchStorage.key}.${uuid}`, { score });
    },

    /**
     * Retrieve the overwatch score for a given actor.
     */
    getOverwatchScore(actor: SR5Actor): number {
        if (!actor.uuid) return 0;
        const uuid = Helpers.uuidForStorage(actor.uuid);
        const ow = OverwatchStorage.getStorage();
        return ow[uuid]?.score ?? 0;
    },

    /**
     * Track an actor for overwatch score.
     */
    async trackActor(actor: SR5Actor) {
        if (!actor.uuid) return;
        const uuid = Helpers.uuidForStorage(actor.uuid);
        return DataStorage.set(`${OverwatchStorage.key}.${uuid}`, { score: 0 });
    },

    /**
     * Untrack an actor for overwatch score.
     */
    async untrackActor(actor: SR5Actor) {
        if (!actor.uuid) return;
        const uuid = Helpers.uuidForStorage(actor.uuid);
        return DataStorage.unset(`${OverwatchStorage.key}.${uuid}`);
    },

    /**
     * Retrieve all actors that are currently tracked.
     */
    trackedActors() {
        const ow = OverwatchStorage.getStorage();
        const uuids = Object.keys(ow).map(uuid => Helpers.uuidFromStorage(uuid));
        const documents = uuids.map(uuid => ({uuid, document: fromUuidSync(uuid)}));
        
        // Remove any deleted actors.
        const deletedActors = documents.filter(({document}) => document === null);
        if (deletedActors.length > 0) {
            deletedActors.forEach(({uuid}) => {
                const uuidStorage = Helpers.uuidForStorage(uuid);
                delete ow[uuidStorage];
            });
            // Ignore promise, as this can be handled in background.
            void DataStorage.set(OverwatchStorage.key, ow);
        }

        return documents.filter(document => document !== null).map(({document}) => document) as SR5Actor[];
    },

    /**
     * Determine if the given actor is tracked for overwatch score.
     */
    isTrackedActor(actor: SR5Actor) {
        if (!actor.uuid) return false;
        const uuid = Helpers.uuidForStorage(actor.uuid);
        const ow = OverwatchStorage.getStorage();
        return ow[uuid] !== undefined;
    },

    /**
     * Helper to retrieve valid storage.
     */
    getStorage(): Shadowrun.Storage['matrix']['ow'] {
        return DataStorage.get<Shadowrun.Storage['matrix']['ow']>(OverwatchStorage.key) ?? {};
    },

    /**
     * Helper to clear all overwatch scores.
     */
    async clear() {
        await DataStorage.set(OverwatchStorage.key, {});
    },
}
