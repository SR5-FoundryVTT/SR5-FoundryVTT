import { QuenchBatchContext } from "@ethaks/fvtt-quench";
import { DataStorage, DataStorageContent } from "@/module/data/DataStorage";
import { FLAGS } from "@/module/constants";
import { SocketMessage } from "@/module/sockets";
import { SocketMessageFlow } from "@/module/flows/SocketMessageFlow";
import { OverwatchStorage } from "@/module/storage/OverwatchStorage";
import { OverwatchScoreTracker } from "@/module/apps/gmtools/OverwatchScoreTracker";
import { NetworkStorage } from "@/module/storage/NetworkStorage";
import { MarksStorage } from "@/module/storage/MarksStorage";
import { MatrixNetworkFlow } from "@/module/item/flows/MatrixNetworkFlow";
import { Helpers } from "@/module/helpers";
import { SR5Item } from "@/module/item/SR5Item";
import { SR5Actor } from "@/module/actor/SR5Actor";
import { SR5TestFactory } from "src/unittests/utils";

/**
 * Coverage for the global data storage backing everything without a FoundryVTT document.
 *
 * NOTE: These tests write the real world setting. Everything lives under one dedicated top
 * level key and the whole storage is snapshotted and restored, so a failed run can't take
 * the worlds extended tests or marks with it.
 *
 * Player writes are simulated by having the local user report a player's role and delivering
 * the captured socket messages afterwards. The server still sees a GM.
 *
 * Not covered, deliberately:
 * - validate(), whose only real behaviour is overwriting the setting with an empty object.
 *   That is exactly the destructive path that mustn't run against a live world.
 */
export const shadowrunDataStorage = (context: QuenchBatchContext) => {
    const { describe, it, before, after, afterEach } = context;
    const assert: Chai.AssertStatic = context.assert;

    // Every test writes below this, so nothing else in the storage is ever a target.
    const ROOT = 'quenchDataStorage';
    const key = (...path: string[]) => [ROOT, ...path].join('.');

    let snapshot: DataStorageContent;

    before(() => {
        snapshot = foundry.utils.deepClone(DataStorage.storage());
    });

    afterEach(async () => {
        await DataStorage.unset(ROOT);
    });

    after(async () => {
        await DataStorage.save(snapshot);
        // changedKeys keeps its baseline in module state, shared with the live
        // sr5e.storageChanged listener. Left as the tests saw it, the next real write would
        // report the wrong changed keys to every open application.
        DataStorage.changedKeys(DataStorage.storage());
    });

    describe('Setting and reading values', () => {
        it('creates the intermediate objects of a deep key', async () => {
            await DataStorage.set(key('nested', 'deep'), { value: 5 });

            assert.deepEqual(DataStorage.get(key('nested', 'deep')), { value: 5 });
            assert.deepEqual(DataStorage.get(key('nested')), { deep: { value: 5 } });
        });

        it('reports a missing key as undefined', () => {
            assert.isUndefined(DataStorage.get(key('missing')));
            assert.isUndefined(DataStorage.get(key('missing', 'deeper')));
        });

        it('leaves the siblings of a written key alone', async () => {
            await DataStorage.set(key('first'), 'one');
            await DataStorage.set(key('second'), 'two');
            await DataStorage.set(key('first'), 'changed');

            assert.strictEqual(DataStorage.get(key('first')), 'changed');
            assert.strictEqual(DataStorage.get(key('second')), 'two');
        });
    });

    describe('Unsetting values', () => {
        it('removes only the target key, keeping its parent and siblings', async () => {
            await DataStorage.set(key('records', 'first'), { name: 'First' });
            await DataStorage.set(key('records', 'second'), { name: 'Second' });

            await DataStorage.unset(key('records', 'first'));

            assert.isUndefined(DataStorage.get(key('records', 'first')));
            assert.deepEqual(DataStorage.get(key('records', 'second')), { name: 'Second' });
            // The parent object survives as an object, rather than being dropped with its key.
            assert.deepEqual(DataStorage.get(key('records')), { second: { name: 'Second' } });
        });

        it('does nothing for a key that leads nowhere', async () => {
            await DataStorage.set(key('kept'), 'value');

            // No parent at all, and a parent that isn't an object. Neither may throw, as
            // storage is shared and a caller can't know what another one already removed.
            await DataStorage.unset(key('missing', 'deeper'));
            await DataStorage.unset(key('kept', 'deeper'));
            await DataStorage.unset('');

            assert.strictEqual(DataStorage.get(key('kept')), 'value');
        });
    });

    describe('Change detection', () => {
        /**
         * The keys reported to applications for a write.
         *
         * Goes through the hook rather than calling changedKeys, as the setting onChange
         * consumes each diff and re-baselines. A second caller only ever sees an empty list,
         * which is what 'call it once per storage change' in changedKeys means.
         */
        const changesFrom = async (write: () => Promise<unknown>): Promise<string[]> => {
            let reported: string[] = [];
            const hook = Hooks.on('sr5e.storageChanged', keys => { reported = keys; });
            await write();
            Hooks.off('sr5e.storageChanged', hook);
            return reported;
        };

        it('reports added, modified and removed top level keys', async () => {
            assert.include(await changesFrom(async () => DataStorage.set(key('value'), 1)), ROOT);
            assert.include(await changesFrom(async () => DataStorage.set(key('value'), 2)), ROOT);
            assert.include(await changesFrom(async () => DataStorage.unset(ROOT)), ROOT);
        });

        it('reports a change below the top level key as that key', async () => {
            await DataStorage.set(key('first'), 1);

            // A second key under the same root is still one changed top level key, as that
            // is the granularity applications re-render on.
            const reported = await changesFrom(async () => DataStorage.set(key('second'), 2));

            assert.include(reported, ROOT);
        });

        it('re-baselines on every call, so one change is only reported once', async () => {
            await DataStorage.set(key('value'), 1);

            // Whatever the pending change was, taking it clears it for the next caller.
            DataStorage.changedKeys(DataStorage.storage());
            assert.isEmpty(DataStorage.changedKeys(DataStorage.storage()));
        });
    });

    describe('GM socket handlers', () => {
        const message = (type: string, data: object): Shadowrun.SocketMessageData => ({ type, data });

        it('applies a set request from a player', async () => {
            await DataStorage._handleSetDataStorageSocketMessage(
                message(FLAGS.SetDataStorage, { key: key('fromPlayer'), value: { hits: 3 } }));

            assert.deepEqual(DataStorage.get(key('fromPlayer')), { hits: 3 });
        });

        it('applies an unset request from a player', async () => {
            await DataStorage.set(key('fromPlayer'), { hits: 3 });

            await DataStorage._handleUnsetDataStorageSocketMessage(
                message(FLAGS.UnsetDataStorage, { key: key('fromPlayer') }));

            assert.isUndefined(DataStorage.get(key('fromPlayer')));
        });
    });

    /** Run an action as a player and return the socket messages it sent, as the GM receives them. */
    const asPlayer = async (action: () => Promise<unknown>): Promise<Shadowrun.SocketMessageData[]> => {
        const sent: Shadowrun.SocketMessageData[] = [];
        const emit = SocketMessage.emitForGM;
        const user = game.user!;
        SocketMessage.emitForGM = (type, data) => { sent.push(JSON.parse(JSON.stringify({ type, data }))); };
        // Shadows the prototype method that both isGM and the ownership checks go through.
        user.hasRole = (role: keyof typeof CONST.USER_ROLES | CONST.USER_ROLES) =>
            (typeof role === 'string' ? CONST.USER_ROLES[role] : role) <= CONST.USER_ROLES.PLAYER;

        try {
            await action();
        } finally {
            delete (user as any).hasRole;
            SocketMessage.emitForGM = emit;
        }
        return sent;
    };

    const deliver = async (sent: Shadowrun.SocketMessageData[]) => {
        for (const message of sent) {
            if (message.type === FLAGS.SetDataStorage) await DataStorage._handleSetDataStorageSocketMessage(message);
            if (message.type === FLAGS.UnsetDataStorage) await DataStorage._handleUnsetDataStorageSocketMessage(message);
            if (message.type === FLAGS.UpdateDataStorage) await DataStorage._handleUpdateDataStorageSocketMessage(message);
            if (message.type === FLAGS.UpdateDocumentsAsGM) await SocketMessageFlow.handleUpdateDocumentsAsGMMessage(message);
        }
    };

    const storageKey = (uuid: string) => Helpers.uuidForStorage(uuid);

    describe('Operations changing several entries', () => {
        const items = (...ids: string[]) => ids.map(id => ({ uuid: `Item.quench${id}` }) as SR5Item);
        const slavesOf = (master: SR5Item) => NetworkStorage.getStorage()[storageKey(master.uuid!)!];

        /** Deliver to the GM, counting how often the storage is saved for it. */
        const countSaves = async (sent: Shadowrun.SocketMessageData[]) => {
            const save = DataStorage.save;
            let saves = 0;
            DataStorage.save = async storage => { saves++; await save(storage); };
            try {
                await deliver(sent);
            } finally {
                DataStorage.save = save;
            }
            return saves;
        };

        it('moves a device between networks with one message and one save', async () => {
            const [master, oldMaster, slave] = items('f', 'g', 'h');
            await NetworkStorage.addSlave(oldMaster, slave);

            const sent = await asPlayer(async () => NetworkStorage.addSlave(master, slave, true));

            assert.lengthOf(sent, 1);
            assert.strictEqual(await countSaves(sent), 1);
            assert.deepEqual(slavesOf(master), [storageKey(slave.uuid!)!]);
            assert.deepEqual(slavesOf(oldMaster), []);
        });

        it('removes a device from all networks with one message and one save', async () => {
            const [first, second, slave] = items('i', 'j', 'k');
            await NetworkStorage.addSlave(first, slave);
            await NetworkStorage.addSlave(second, slave);

            const sent = await asPlayer(async () => NetworkStorage.removeFromNetworks(slave));

            assert.lengthOf(sent, 1);
            assert.strictEqual(await countSaves(sent), 1);
            assert.deepEqual(slavesOf(first), []);
            assert.deepEqual(slavesOf(second), []);
        });

        it('clears mark relations with one message and one save', async () => {
            const [target, kept, ...placers] = items('l', 'm', 'n', 'o').map(item => item.uuid!);
            const relations = (uuid: string) => MarksStorage.getStorage()[storageKey(uuid)!];
            const store = async (uuid: string, marked: string[]) =>
                DataStorage.set(`${MarksStorage.key}.${storageKey(uuid)}`, marked);
            await store(target, [kept]);
            await store(placers[0], [target]);
            await store(placers[1], [target, kept]);

            const sent = await asPlayer(async () => MarksStorage.clearRelations(target));

            assert.lengthOf(sent, 1);
            assert.strictEqual(await countSaves(sent), 1);
            assert.isUndefined(relations(target));
            assert.isUndefined(relations(placers[0]));
            assert.deepEqual(relations(placers[1]), [kept]);
        });
    });

    describe('Player writes keep what others wrote in the meantime', () => {
        const factory = new SR5TestFactory();
        after(async () => { await factory.destroy(); });

        it('Overwatch scores', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const other = await factory.createActor({ type: 'character' });
            const untracked = await factory.createActor({ type: 'character' });
            await OverwatchStorage.setOverwatchScore(actor, 1);
            await OverwatchStorage.trackActor(untracked);

            const sent = await asPlayer(async () => {
                await OverwatchStorage.setOverwatchScore(actor, 5);
                // The player's own next read already sees the write.
                assert.strictEqual(OverwatchStorage.getOverwatchScore(actor), 5);
                await OverwatchStorage.untrackActor(untracked);
            });
            await OverwatchStorage.setOverwatchScore(other, 3);
            await deliver(sent);

            assert.strictEqual(OverwatchStorage.getOverwatchScore(actor), 5);
            assert.strictEqual(OverwatchStorage.getOverwatchScore(other), 3);
            assert.isFalse(OverwatchStorage.isTrackedActor(untracked));
        });

        it('networks', async () => {
            const [master, oldMaster, otherMaster] = ['a', 'b', 'c'].map(id => ({ uuid: `Item.quench${id}` }) as SR5Item);
            const [slave, otherSlave] = ['d', 'e'].map(id => ({ uuid: `Item.quench${id}` }) as SR5Item);
            await NetworkStorage.addSlave(oldMaster, slave);

            const sent = await asPlayer(async () => NetworkStorage.addSlave(master, slave, true));
            await NetworkStorage.addSlave(otherMaster, otherSlave);
            await deliver(sent);

            const networks = NetworkStorage.getStorage();
            assert.deepEqual(networks[storageKey(master.uuid!)!], [storageKey(slave.uuid!)]);
            assert.deepEqual(networks[storageKey(oldMaster.uuid!)], []);
            assert.deepEqual(networks[storageKey(otherMaster.uuid!)], [storageKey(otherSlave.uuid!)]);
        });

        it('mark relations', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const other = await factory.createActor({ type: 'character' });
            const target = await factory.createActor({ type: 'character' });
            const relations = (document: SR5Actor) => MarksStorage.getStorage()[storageKey(document.uuid!)];
            await DataStorage.set(`${MarksStorage.key}.${storageKey(actor.uuid!)}`, [target.uuid]);

            const sent = await asPlayer(async () => MarksStorage.storeRelations(actor.uuid!, []));
            await DataStorage.set(`${MarksStorage.key}.${storageKey(other.uuid!)}`, [target.uuid]);
            await deliver(sent);

            assert.isUndefined(relations(actor));
            assert.deepEqual(relations(other), [target.uuid!]);
        });
    });

    describe('Deleted documents', () => {
        const factory = new SR5TestFactory();
        after(async () => { await factory.destroy(); });

        /** An actor the simulated player has no ownership of. */
        const createForeignActor = async () => {
            const actor = await factory.createActor({ type: 'character' });
            // Creation makes the creating user an owner, so take that away afterwards.
            await actor.update({ ownership: { [game.user!.id!]: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE } });
            return actor;
        };

        /** Foundry refuses a player's update of a document they don't own. */
        const refuseUpdates = (document: SR5Actor | SR5Item) => {
            document.update = (async () => { throw new Error('User lacks permission to update'); }) as any;
            return () => { delete (document as any).update; };
        };

        it('are dropped from the Overwatch tracker', async () => {
            const actor = await factory.createActor({ type: 'character' });
            await OverwatchStorage.trackActor(actor);
            const deleted = ['Actor_quenchDeleted', 'Actor_quenchGone'];
            for (const key of deleted)
                await DataStorage.set(`${OverwatchStorage.key}.${key}`, { score: 2 });

            const tracker = new OverwatchScoreTracker();
            try {
                await tracker.render({ force: true });

                assert.isTrue(tracker.rendered);
                assert.notInclude(tracker.actors, null);
                assert.include(tracker.actors, actor);
                for (const key of deleted)
                    assert.isUndefined(OverwatchStorage.getStorage()[key]);
            } finally {
                if (tracker.rendered) await tracker.close();
            }
        });

        it('can be deleted by a player while other icons have marks on them', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const [device] = await actor.createEmbeddedDocuments('Item', [{ type: 'device', name: '#QUENCH Commlink' }]) as SR5Item[];
            const foreign = await createForeignActor();
            const scene = await factory.createScene({});
            const [token] = await scene.createEmbeddedDocuments('Token', [{ name: '#QUENCH', actorId: foreign.id, actorLink: false }]);
            const tokenActor = token.actor as SR5Actor;
            const uuid = device.uuid!;

            for (const placer of [foreign, tokenActor])
                await placer.setMarks(device, 1);

            const restore = [foreign, tokenActor].map(refuseUpdates);
            let sent: Shadowrun.SocketMessageData[] = [];
            try {
                sent = await asPlayer(async () => {
                    assert.isFalse(foreign.isOwner);
                    await device.delete();
                });
            } finally {
                restore.forEach(undo => undo());
            }
            await deliver(sent);

            assert.isUndefined(actor.items.get(device.id!));
            for (const placer of [foreign, tokenActor]) {
                assert.strictEqual(placer.getMarksPlaced(uuid), 0, placer.uuid!);
                assert.notInclude(MarksStorage.getStorage()[storageKey(placer.uuid!)!] ?? [], uuid);
            }
        });

        it('can be deleted by a player while they are the master of a foreign device', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const [master] = await actor.createEmbeddedDocuments('Item',
                [{ type: 'device', name: '#QUENCH Commlink', system: { category: 'commlink' } }]) as SR5Item[];
            const foreign = await createForeignActor();
            const [slave] = await foreign.createEmbeddedDocuments('Item', [{ type: 'device', name: '#QUENCH Device' }]) as SR5Item[];
            await MatrixNetworkFlow.addSlave(master, slave);
            assert.lengthOf(NetworkStorage.getSlaves(master), 1, 'Network set up');
            const masterKey = storageKey(master.uuid!)!;

            const restore = refuseUpdates(slave);
            let sent: Shadowrun.SocketMessageData[] = [];
            try {
                sent = await asPlayer(async () => master.delete());
            } finally {
                restore();
            }
            await deliver(sent);

            assert.isUndefined(actor.items.get(master.id!));
            assert.isUndefined(NetworkStorage.getStorage()[masterKey]);
            assert.include(sent.map(message => message.type), FLAGS.UpdateDocumentsAsGM);
        });

        it('leave their master network, when they are a device with their own slaves', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const [master, device, slave] = await actor.createEmbeddedDocuments('Item', [
                { type: 'device', name: '#QUENCH Master', system: { category: 'commlink' } },
                { type: 'device', name: '#QUENCH Device' },
                { type: 'device', name: '#QUENCH Slave' },
            ]) as SR5Item[];
            await MatrixNetworkFlow.addSlave(master, device);
            await MatrixNetworkFlow.addSlave(device, slave);
            const masterKey = storageKey(master.uuid!)!;
            const deviceKey = storageKey(device.uuid!)!;
            const deviceUuid = device.uuid!;

            const sent = await asPlayer(async () => device.delete());
            await deliver(sent);

            // The GM can receive this after the deletion, so it mustn't be asked to update the device.
            const relayed = sent.filter(message => message.type === FLAGS.UpdateDocumentsAsGM)
                .flatMap(message => (message.data as { uuid: string }[]).map(data => data.uuid));
            assert.notInclude(relayed, deviceUuid);

            assert.deepEqual(NetworkStorage.getStorage()[masterKey], []);
            assert.isUndefined(NetworkStorage.getStorage()[deviceKey]);
        });

        it('are not reconnected to their last grid, when an actor in a host is deleted', async () => {
            const actor = await Actor.create({ name: '#QUENCH Drone', type: 'vehicle' }) as SR5Actor;
            const grid = await factory.createItem({ type: 'grid' }) as SR5Item;
            const host = await factory.createItem({ type: 'host' }) as SR5Item;
            await MatrixNetworkFlow.addSlave(grid, actor);
            await MatrixNetworkFlow.addSlave(host, actor);
            const actorKey = storageKey(actor.uuid!)!;

            await actor.delete();

            assert.notInclude(NetworkStorage.getStorage()[storageKey(grid.uuid!)!] ?? [], actorKey);
            assert.notInclude(NetworkStorage.getStorage()[storageKey(host.uuid!)!] ?? [], actorKey);
        });

        it('lose their network entry, even when none of the listed devices exist', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const masters = await actor.createEmbeddedDocuments('Item', [
                { type: 'device', name: '#QUENCH Stale', system: { category: 'commlink' } },
                { type: 'device', name: '#QUENCH Empty', system: { category: 'commlink' } },
            ]) as SR5Item[];
            const [staleKey, emptyKey] = masters.map(master => storageKey(master.uuid!)!);
            await DataStorage.set(`${NetworkStorage.key}.${staleKey}`, ['Item_quenchGone']);
            await DataStorage.set(`${NetworkStorage.key}.${emptyKey}`, []);

            for (const master of masters) await master.delete();

            assert.notProperty(NetworkStorage.getStorage(), staleKey);
            assert.notProperty(NetworkStorage.getStorage(), emptyKey);
        });
    });
}
