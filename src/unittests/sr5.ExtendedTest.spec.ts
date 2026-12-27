import { QuenchBatchContext } from "@ethaks/fvtt-quench";
import { SR5TestFactory } from "./utils";
import { ExtendedTestFlow } from "@/module/flows/ExtendedTestFlow";
import { ExtendedTestDueFlow } from "@/module/flows/ExtendedTestDueFlow";
import { ExtendedTestRules } from "@/module/rules/ExtendedTestRules";
import { ExtendedTestStorage } from "@/module/storage/ExtendedTestStorage";
import { WorldTimeFlow } from "@/module/flows/WorldTimeFlow";
import { intervalToSeconds } from "@/module/utils/timeUnits";
import { documentSelectOptions } from "@/module/utils/folderOptions";
import { ExtendedTestRecord } from "@/module/types/flows/ExtendedTest";
import { SocketMessage } from "@/module/sockets";
import { SuccessTest } from "@/module/tests/SuccessTest";
import { TestCreator } from "@/module/tests/TestCreator";
import { ModifiableValue } from "@/module/mods/ModifiableValue";
import { FLAGS, SR, SYSTEM_NAME } from "@/module/constants";

export const shadowrunExtendedTests = (context: QuenchBatchContext) => {
    const { describe, it, beforeEach, afterEach, after } = context;
    const assert: Chai.AssertStatic = context.assert;

    const factory = new SR5TestFactory();
    after(async () => { await factory.destroy(); });

    const createdIds: string[] = [];

    const createRecord = async (params: Partial<Parameters<typeof ExtendedTestFlow.create>[0]> = {}) => {
        const record = await ExtendedTestFlow.create({
            name: 'Quench Extended Test',
            dicePool: 20,
            threshold: 4,
            interval: { value: 1, unit: 'hours' },
            ...params,
        });
        createdIds.push(record.id);
        return record;
    };

    /** A record built in memory, for the rules and predicates that are pure over one. */
    const baseRecord = (overrides: Partial<ExtendedTestRecord> = {}): ExtendedTestRecord => ({
        id: 'test',
        name: 'Test',
        notes: '',
        creatorUserId: 'creator',
        testType: 'SuccessTest',
        dicePool: 10,
        cumulativeModifier: true,
        cumulativeRollCount: 0,
        threshold: 5,
        accumulatedHits: 0,
        rollCount: 0,
        interval: { value: 1, unit: 'hours' },
        advanceTimeOnRoll: false,
        status: 'active',
        continuationGranted: false,
        permissions: { visibility: 'gmAndOwner', visibleUsers: [], editUsers: [], rollUsers: [] },
        createdAt: 0,
        createdWorldTime: 0,
        updatedAt: 0,
        rolls: [],
        log: [],
        ...overrides,
    });

    afterEach(async () => {
        while (createdIds.length) {
            await ExtendedTestStorage.delete(createdIds.pop()!);
        }
    });

    describe('Extended Test Storage', () => {
        it('round trips records and keeps other records intact on delete', async () => {
            const first = await createRecord({ name: 'First' });
            const second = await createRecord({ name: 'Second' });

            assert.strictEqual(ExtendedTestStorage.get(first.id)?.name, 'First');
            assert.strictEqual(ExtendedTestStorage.get(second.id)?.name, 'Second');

            first.accumulatedHits = 3;
            await ExtendedTestStorage.setRecord(first);

            assert.strictEqual(ExtendedTestStorage.get(first.id)?.accumulatedHits, 3);
            assert.strictEqual(ExtendedTestStorage.get(second.id)?.accumulatedHits, 0);

            await ExtendedTestStorage.delete(first.id);
            assert.isUndefined(ExtendedTestStorage.get(first.id));
            assert.strictEqual(ExtendedTestStorage.get(second.id)?.name, 'Second');
        });
    });

    describe('Folder Select Options', () => {
        /**
         * Only the three fields the helper reads, so a folder tree can be described inline
         * without creating documents. Ancestors are ordered nearest first, as Foundry does.
         */
        const folder = (name: string, ...ancestors: { name: string }[]) =>
            ({ id: name, name, ancestors });
        const doc = (name: string, parent: any = null) => ({ uuid: `Actor.${name}`, name, folder: parent });

        it('lists documents under their folders, in tree order', () => {
            const runners = folder('Runners');
            const npcs = folder('NPCs', runners);

            const options = documentSelectOptions([
                doc('Loose Actor'),
                doc('Silent NPC', npcs),
                doc('Byte', runners),
                doc('Aria', runners),
            ]);

            assert.deepEqual(options.map(option => option.label), [
                'Runners', '├─ Aria', '├─ Byte', '└─ NPCs', '\u00A0\u00A0\u00A0└─ Silent NPC', 'Loose Actor',
            ]);
            // Headers can't be picked, and carry no value to submit.
            assert.deepEqual(options.filter(option => option.disabled).map(option => option.value), ['', '']);
        });

        it('lists only the folders the given documents reach', () => {
            const runners = folder('Runners');
            const npcs = folder('NPCs', runners);
            // Never passed a document, so it has no reason to be offered.
            const empty = folder('Empty');
            doc('Hidden', empty);

            // A parent holding nothing itself still appears, its child needs the path.
            const options = documentSelectOptions([doc('Silent NPC', npcs)], 'Actor.Silent NPC');

            assert.deepEqual(options.map(option => option.label), ['Runners', '└─ NPCs', '\u00A0\u00A0\u00A0└─ Silent NPC']);
            assert.deepEqual(options.filter(option => option.selected).map(option => option.value), ['Actor.Silent NPC']);
        });
    });

    describe('Extended Test Rules', () => {
        /**
         * A test data snapshot as ExtendedTestFlow._prepareRollData leaves it: pool.value is
         * the total actually rolled, with the cumulative modifier of that roll among changes.
         */
        const snapshotTestData = (value: number, extendedModifier: number) => ({
            pool: {
                base: value - extendedModifier, value,
                changes: [{ name: 'SR5.ExtendedTest', value: extendedModifier, enabled: true }],
            },
        }) as unknown as ExtendedTestRecord['testData'];

        it('applies the cumulative dice pool modifier per roll', () => {
            const record = baseRecord();
            assert.strictEqual(ExtendedTestRules.nextPool(record), 10);
            record.rollCount = 3;
            record.cumulativeRollCount = 3;
            assert.strictEqual(ExtendedTestRules.nextPool(record), 7);
            record.rollCount = 15;
            record.cumulativeRollCount = 15;
            assert.strictEqual(ExtendedTestRules.nextPool(record), 0);
            record.cumulativeModifier = false;
            assert.strictEqual(ExtendedTestRules.nextPool(record), 10);

            record.cumulativeModifier = true;
            record.cumulativeRollCount = 2;
            assert.strictEqual(ExtendedTestRules.nextPool(record), 8);
        });

        it('prefers the test data snapshot pool over the starting pool', () => {
            // Manually created records have no snapshot and use plain starting pool math.
            assert.strictEqual(ExtendedTestRules.nextPool(baseRecord({ rollCount: 2, cumulativeRollCount: 2 })), 8);

            // A snapshot rolled as the second roll carries a -1 of its own. The third roll
            // replaces it with -2, so a base 5 pool ends up at 3.
            const snapshot = baseRecord({
                rollCount: 2,
                cumulativeRollCount: 2,
                testData: snapshotTestData(4, -1),
            });
            assert.strictEqual(ExtendedTestRules.nextPool(snapshot), 3);
        });

        it('recalculates the snapshot instead of using its cached pool value', () => {
            const snapshot = baseRecord({
                rollCount: 2,
                cumulativeRollCount: 2,
                testData: snapshotTestData(999, -1),
            });
            snapshot.testData!.pool.base = 5;

            assert.strictEqual(ExtendedTestRules.nextPool(snapshot), 3);
        });

        it('drops the snapshot modifier when the cumulative modifier is turned off', () => {
            // The snapshot still carries the -2 it was rolled with, but the next roll will
            // remove it entirely, so the manager has to show the full pool.
            const record = baseRecord({
                rollCount: 3,
                cumulativeRollCount: 3,
                cumulativeModifier: false,
                testData: snapshotTestData(8, -2),
            });

            assert.strictEqual(ExtendedTestRules.nextPool(record), 10);
        });

        it('detects completion and continuation', () => {
            const record = baseRecord({ accumulatedHits: 5 });
            assert.isTrue(ExtendedTestRules.isComplete(record));
            assert.isFalse(ExtendedTestRules.canContinue(record));

            // An empty pool ends the test until its modifier is manually corrected.
            const exhausted = baseRecord({ rollCount: 10, cumulativeRollCount: 10 });
            assert.isFalse(ExtendedTestRules.canContinue(exhausted));

            const running = baseRecord({ accumulatedHits: 3, rollCount: 2 });
            assert.isFalse(ExtendedTestRules.isComplete(running));
            assert.isTrue(ExtendedTestRules.canContinue(running));
        });

        it('calculates progress towards the threshold', () => {
            assert.strictEqual(ExtendedTestRules.progress(baseRecord({ accumulatedHits: 2, threshold: 4 })), 50);
            assert.strictEqual(ExtendedTestRules.progress(baseRecord({ accumulatedHits: 8, threshold: 4 })), 100);
            assert.isUndefined(ExtendedTestRules.progress(baseRecord({ threshold: 0 })));
        });

        it('uses saved threshold changes to calculate the effective target', () => {
            const record = baseRecord({
                threshold: 5,
                accumulatedHits: 4,
                testData: {
                    threshold: {
                        base: 5, value: 4,
                        changes: [{ name: 'T', value: -1, type: 'add', priority: 0, enabled: true, invalidated: false, source: '' }],
                    },
                } as any,
            });

            assert.strictEqual(ExtendedTestRules.threshold(record), 4);
            assert.isTrue(ExtendedTestRules.isComplete(record));
            assert.strictEqual(ExtendedTestRules.progress(record), 100);
        });

        it('converts intervals to seconds, including combat rounds', () => {
            assert.strictEqual(intervalToSeconds({ value: 2, unit: 'minutes' }), 120);
            assert.strictEqual(intervalToSeconds({ value: 1, unit: 'days' }), 86400);
            assert.strictEqual(intervalToSeconds({ value: 0, unit: 'hours' }), 0);
            const roundSeconds = CONFIG.time.roundTime || SR.combat.ROUND_TIME_SECONDS;
            assert.strictEqual(intervalToSeconds({ value: 2, unit: 'rounds' }), 2 * roundSeconds);
        });

        it('calculates elapsed intervals from world time', () => {
            const record = baseRecord({ createdWorldTime: 0, interval: { value: 1, unit: 'hours' } });
            assert.strictEqual(ExtendedTestRules.intervalsElapsed(record, 0), 0);
            assert.strictEqual(ExtendedTestRules.intervalsElapsed(record, 3599), 0);
            assert.strictEqual(ExtendedTestRules.intervalsElapsed(record, 7200), 2);
            record.lastRollWorldTime = 7200;
            assert.strictEqual(ExtendedTestRules.intervalsElapsed(record, 10800), 1);
        });

        it('ends the test on a critical glitch', () => {
            const record = baseRecord({
                rolls: [{
                    hits: 1, glitch: true, criticalGlitch: true, poolUsed: 10,
                    timestamp: 0, worldTime: 0, userId: 'creator',
                }],
                rollCount: 1,
                accumulatedHits: 1,
            });

            assert.isTrue(ExtendedTestRules.isCriticalGlitchEnd(record));
            ExtendedTestFlow._applyStatusTransitions(record);
            assert.strictEqual(record.status, 'failed');
            assert.isTrue(record.log.some(entry => entry.detail === 'criticalGlitch'));
        });

        it('fails a record once its pool runs out', () => {
            const open = baseRecord({ threshold: 0, rollCount: 10, cumulativeRollCount: 10 });
            assert.isFalse(ExtendedTestRules.canContinue(open));

            ExtendedTestFlow._applyStatusTransitions(open);
            assert.strictEqual(open.status, 'failed');
            assert.strictEqual(open.log.at(-1)?.detail, 'poolExhausted');

            const thresholded = baseRecord({ rollCount: 10, cumulativeRollCount: 10 });
            ExtendedTestFlow._applyStatusTransitions(thresholded);
            assert.strictEqual(thresholded.status, 'failed');
        });

        it('only allows a roll once the interval has passed', () => {
            const record = baseRecord({ interval: { value: 1, unit: 'hours' }, lastRollWorldTime: 0 });

            // The first roll is always allowed, no time needs to pass for it.
            assert.isTrue(ExtendedTestRules.intervalAllowsRoll(record, 0));

            record.rollCount = 1;
            assert.isFalse(ExtendedTestRules.intervalAllowsRoll(record, 3599));
            assert.isTrue(ExtendedTestRules.intervalAllowsRoll(record, 3600));

            // Records without an interval are never gated.
            record.interval = { value: 0, unit: 'hours' };
            assert.isTrue(ExtendedTestRules.intervalAllowsRoll(record, 0));
        });

        it('re-anchors the interval when world time is rewound past the last roll', () => {
            const record = baseRecord({
                interval: { value: 1, unit: 'hours' },
                lastRollWorldTime: 7200,
                rollCount: 1,
            });

            // Without the rewind allowance the elapsed clamp would lock this record forever.
            assert.strictEqual(ExtendedTestRules.intervalsElapsed(record, 3600), 0);
            assert.isTrue(ExtendedTestRules.intervalAllowsRoll(record, 3600));
        });

        it('keeps rules and permission changes with the record owner', () => {
            const record = baseRecord({
                permissions: { visibility: 'public', visibleUsers: [], editUsers: ['editor'], rollUsers: [] },
            });
            const editor = { id: 'editor', isGM: false } as User;
            const creator = { id: 'creator', isGM: false } as User;

            assert.isTrue(ExtendedTestRules.canEdit(record, editor));
            assert.isFalse(ExtendedTestRules.canManage(record, editor));
            assert.isFalse(ExtendedTestRules.canDelete(record, editor));

            assert.isTrue(ExtendedTestRules.canManage(record, creator));
            assert.isTrue(ExtendedTestRules.canManage(record, game.user));
        });

        it('handles permissions for the GM user', () => {
            // Quench runs as GM: full access regardless of visibility.
            const record = baseRecord({ permissions: { visibility: 'gmOnly', visibleUsers: [], editUsers: [], rollUsers: [] } });
            assert.isTrue(ExtendedTestRules.canView(record, game.user));
            assert.isTrue(ExtendedTestRules.canEdit(record, game.user));
            assert.isTrue(ExtendedTestRules.canRoll(record, game.user));
            assert.isTrue(ExtendedTestRules.canDelete(record, game.user));
        });

        it('respects visibility for non-creator users', () => {
            const user = { id: 'someone', isGM: false } as User;
            const publicRecord = baseRecord({ permissions: { visibility: 'public', visibleUsers: [], editUsers: [], rollUsers: [] } });
            const gmOnlyRecord = baseRecord({ permissions: { visibility: 'gmOnly', visibleUsers: [], editUsers: [], rollUsers: [] } });
            const selectedRecord = baseRecord({ permissions: { visibility: 'selectedUsers', visibleUsers: ['someone'], editUsers: [], rollUsers: [] } });

            assert.isTrue(ExtendedTestRules.canView(publicRecord, user));
            assert.isFalse(ExtendedTestRules.canEdit(publicRecord, user));
            assert.isFalse(ExtendedTestRules.canRoll(publicRecord, user));
            assert.isFalse(ExtendedTestRules.canView(gmOnlyRecord, user));
            assert.isTrue(ExtendedTestRules.canView(selectedRecord, user));

            const creator = { id: 'creator', isGM: false } as User;
            assert.isTrue(ExtendedTestRules.canView(gmOnlyRecord, creator));
            assert.isTrue(ExtendedTestRules.canEdit(gmOnlyRecord, creator));
            assert.isTrue(ExtendedTestRules.canRoll(gmOnlyRecord, creator));
        });
    });

    describe('Extended Test Due Messages', () => {
        const HOUR = 3600;

        it('announces a record once an interval has passed', () => {
            const record = baseRecord({ rollCount: 1, lastRollWorldTime: 0 });

            assert.isFalse(ExtendedTestDueFlow.shouldAnnounce(record, HOUR - 1));
            assert.isTrue(ExtendedTestDueFlow.shouldAnnounce(record, HOUR));
        });

        it('announces a pending roll only once, however world time moves', () => {
            const record = baseRecord({ rollCount: 1, lastRollWorldTime: 0, dueAnnouncedRollCount: 1 });

            // A GM rewinding and re-advancing must not repeat the card.
            assert.isFalse(ExtendedTestDueFlow.shouldAnnounce(record, HOUR));
            assert.isFalse(ExtendedTestDueFlow.shouldAnnounce(record, HOUR * 20));

            // Rolling re-arms it.
            record.rollCount = 2;
            record.lastRollWorldTime = HOUR * 20;
            assert.isTrue(ExtendedTestDueFlow.shouldAnnounce(record, HOUR * 21));
        });

        it('stays quiet for records that cannot be rolled', () => {
            const due = { rollCount: 1, lastRollWorldTime: 0 };

            assert.isFalse(ExtendedTestDueFlow.shouldAnnounce(baseRecord({ ...due, status: 'paused' }), HOUR));
            assert.isFalse(ExtendedTestDueFlow.shouldAnnounce(baseRecord({ ...due, status: 'completed' }), HOUR));
            // Without an interval nothing is ever due.
            assert.isFalse(ExtendedTestDueFlow.shouldAnnounce(baseRecord({ ...due, interval: { value: 0, unit: 'hours' } }), HOUR));
        });

        it('whispers only to users allowed to roll the record', () => {
            const record = baseRecord({
                permissions: { visibility: 'selectedUsers', visibleUsers: ['viewer'], editUsers: [], rollUsers: ['roller'] },
            });

            const recipients = ExtendedTestDueFlow.recipients(record);
            const canRoll = (id: string) => {
                const user = game.users?.get(id);
                return !!user && ExtendedTestRules.canRoll(record, user);
            };

            assert.isTrue(recipients.every(canRoll));
            // Every GM is allowed to roll, so a GM running this has to be among them.
            if (game.user?.isGM) assert.include(recipients, game.user.id);
        });
    });

    describe('Extended Test Flow', () => {
        it('registers a managed record from a first extended roll', async () => {
            const before = new Set(Object.keys(ExtendedTestStorage.getAll()));

            const test = TestCreator.fromPool({ pool: 20, threshold: 4 }, { showDialog: false, showMessage: false });
            test.data.extendedInterval = { value: 30, unit: 'minutes' };

            await test.execute();
            assert.isTrue(test.extended);

            // The globally registered hook listener persists the record asynchronously, poll for it.
            let newIds: string[] = [];
            for (let i = 0; i < 20 && !newIds.length; i++) {
                await new Promise(resolve => setTimeout(resolve, 100));
                newIds = Object.keys(ExtendedTestStorage.getAll()).filter(id => !before.has(id));
            }
            assert.lengthOf(newIds, 1);
            createdIds.push(...newIds);
            const record = ExtendedTestStorage.get(newIds[0])!;

            assert.strictEqual(record.threshold, 4);
            assert.strictEqual(record.interval.value, 30);
            assert.strictEqual(record.interval.unit, 'minutes');
            assert.isAtLeast(record.rollCount, 1);
            assert.isAtLeast(record.rolls.length, 1);
            assert.strictEqual(record.accumulatedHits, test.extendedHits.value);
        });

        it('rolls a managed record, accumulates hits and reduces the pool', async () => {
            const record = await createRecord({ dicePool: 20, threshold: 40 });

            const test = await ExtendedTestFlow.roll(record.id, { showDialog: false, showMessage: false });
            assert.isDefined(test);

            const updated = ExtendedTestStorage.get(record.id)!;
            assert.strictEqual(updated.rollCount, 1);
            assert.strictEqual(updated.rolls.length, 1);
            assert.strictEqual(updated.rolls[0].poolUsed, 20);
            assert.strictEqual(updated.accumulatedHits, updated.rolls[0].hits);
            // Cumulative -1: next roll uses 19 dice.
            assert.strictEqual(ExtendedTestRules.nextPool(updated), 19);

            const secondTest = await ExtendedTestFlow.roll(record.id, { showDialog: false, showMessage: false });
            assert.isDefined(secondTest);
            const secondUpdate = ExtendedTestStorage.get(record.id)!;
            assert.strictEqual(secondUpdate.rollCount, 2);
            assert.strictEqual(secondUpdate.rolls[1].poolUsed, 19);
            assert.strictEqual(
                secondUpdate.accumulatedHits,
                secondUpdate.rolls[0].hits + secondUpdate.rolls[1].hits
            );
        });

        it('completes the record when the threshold is reached', async () => {
            // Threshold 1 with pool 30 nearly guarantees completion; loop until terminal status.
            const record = await createRecord({ dicePool: 30, threshold: 1 });

            for (let i = 0; i < 40; i++) {
                const current = ExtendedTestStorage.get(record.id)!;
                if (current.status !== 'active') break;
                await ExtendedTestFlow.roll(record.id, { showDialog: false, showMessage: false });
            }

            const finished = ExtendedTestStorage.get(record.id)!;
            assert.include(['completed', 'failed'], finished.status);
            if (finished.status === 'completed') {
                assert.isAtLeast(finished.accumulatedHits, finished.threshold);
            }
        });

        it('allows one manual roll after reactivating an exhausted record', async () => {
            const record = await createRecord({ dicePool: 0, threshold: 100, interval: { value: 0, unit: 'minutes' } });

            await ExtendedTestFlow.roll(record.id, { showDialog: false, showMessage: false });
            assert.strictEqual(ExtendedTestStorage.get(record.id)!.status, 'failed');

            await ExtendedTestFlow.reactivate(record.id);
            assert.isTrue(ExtendedTestStorage.get(record.id)!.continuationGranted);
            await ExtendedTestFlow.roll(record.id, { showDialog: false, showMessage: false });

            const current = ExtendedTestStorage.get(record.id)!;
            assert.strictEqual(current.status, 'failed');
            assert.strictEqual(current.rollCount, 1);
            assert.isFalse(current.continuationGranted);
        });

        it('handles pause, resume, complete and cancel transitions', async () => {
            const record = await createRecord();

            await ExtendedTestFlow.pause(record.id);
            assert.strictEqual(ExtendedTestStorage.get(record.id)!.status, 'paused');

            await ExtendedTestFlow.resume(record.id);
            assert.strictEqual(ExtendedTestStorage.get(record.id)!.status, 'active');

            await ExtendedTestFlow.complete(record.id);
            assert.strictEqual(ExtendedTestStorage.get(record.id)!.status, 'completed');

            await ExtendedTestFlow.cancel(record.id);
            assert.strictEqual(ExtendedTestStorage.get(record.id)!.status, 'cancelled');
        });

        it('brings an ended record back to active through reactivate', async () => {
            const record = await createRecord();

            await ExtendedTestFlow.cancel(record.id);
            assert.isTrue(ExtendedTestRules.isTerminal(ExtendedTestStorage.get(record.id)!));

            await ExtendedTestFlow.reactivate(record.id);
            assert.strictEqual(ExtendedTestStorage.get(record.id)!.status, 'active');

            // Only ended records reactivate; an active one is left alone.
            await ExtendedTestFlow.pause(record.id);
            await ExtendedTestFlow.reactivate(record.id);
            assert.strictEqual(ExtendedTestStorage.get(record.id)!.status, 'paused');
        });

        it('updates editable fields and logs the change', async () => {
            const record = await createRecord();

            await ExtendedTestFlow.update(record.id, { name: 'Renamed', threshold: 12 });
            const updated = ExtendedTestStorage.get(record.id)!;

            assert.strictEqual(updated.name, 'Renamed');
            assert.strictEqual(updated.threshold, 12);
            assert.isTrue(updated.log.some(entry => entry.action === 'update'));
        });

        it('logs only the fields a resubmitted form actually changed', async () => {
            const record = await createRecord();

            // The config dialog submits every field it renders, changed or not.
            await ExtendedTestFlow.update(record.id, {
                name: record.name,
                notes: record.notes,
                actorUuid: record.actorUuid,
                dicePool: record.dicePool,
                accumulatedHits: 2,
                threshold: record.threshold,
                interval: { ...record.interval },
                cumulativeModifier: record.cumulativeModifier,
                advanceTimeOnRoll: record.advanceTimeOnRoll,
                permissions: foundry.utils.deepClone(record.permissions),
            });

            const updated = ExtendedTestStorage.get(record.id)!;
            const entry = updated.log.filter(entry => entry.action === 'update').at(-1);
            assert.strictEqual(entry?.detail, 'accumulatedHits');
        });

        it('completes the record when hits are corrected up to the threshold', async () => {
            const record = await createRecord({ threshold: 4 });

            await ExtendedTestFlow.update(record.id, { accumulatedHits: 4 });
            const updated = ExtendedTestStorage.get(record.id)!;

            assert.strictEqual(updated.accumulatedHits, 4);
            assert.strictEqual(updated.status, 'completed');
        });

        it('resumes a completed record when its threshold is raised above its hits', async () => {
            const record = await createRecord({ threshold: 4 });
            await ExtendedTestFlow.update(record.id, { accumulatedHits: 4 });

            await ExtendedTestFlow.update(record.id, { threshold: 5 });
            const updated = ExtendedTestStorage.get(record.id)!;

            assert.strictEqual(updated.status, 'active');
            assert.isTrue(updated.log.some(entry => entry.action === 'resume'));
        });

        it('applies a roll result onto the current record state', async () => {
            const record = await createRecord({ dicePool: 12, threshold: 40 });

            await ExtendedTestFlow._applyRollResult(record.id, {
                hits: 3, glitch: false, criticalGlitch: false, poolUsed: 12,
                timestamp: Date.now(), worldTime: game.time.worldTime, userId: game.user.id,
            }, undefined as never);

            const updated = ExtendedTestStorage.get(record.id)!;
            assert.strictEqual(updated.rollCount, 1);
            assert.strictEqual(updated.accumulatedHits, 3);
            assert.strictEqual(ExtendedTestRules.nextPool(updated), 11);
            assert.strictEqual(updated.status, 'active');
        });

        it('rejects a result when the record was ended while the roll dialog was open', async () => {
            const record = await createRecord({ dicePool: 12, threshold: 40 });
            record.status = 'cancelled';
            await ExtendedTestStorage.setRecord(record);

            await ExtendedTestFlow._applyRollResult(record.id, {
                hits: 3, glitch: false, criticalGlitch: false, poolUsed: 12,
                timestamp: Date.now(), worldTime: game.time.worldTime, userId: game.user.id,
            }, undefined as never);

            const unchanged = ExtendedTestStorage.get(record.id)!;
            assert.strictEqual(unchanged.rollCount, 0);
            assert.strictEqual(unchanged.accumulatedHits, 0);
            assert.strictEqual(unchanged.status, 'cancelled');
        });

        it('applies the cumulative modifier as a modifier, not into the pool base', async () => {
            const record = await createRecord({ dicePool: 12, threshold: 40 });
            record.cumulativeRollCount = 2;

            const data = ExtendedTestFlow._prepareRollData(record)!;
            const change = data.pool.changes.find(entry => entry.name === 'SR5.ExtendedTest')!;

            assert.isDefined(change, 'the extended modifier is a change on the pool');
            assert.strictEqual(change.value, -2);
            // Base priority would fold it into the pool itself and hide it as its own line.
            assert.notStrictEqual(change.priority, Number.MIN_SAFE_INTEGER);
            assert.strictEqual(data.pool.base, 12);
            assert.strictEqual(data.pool.value, 10);

            // The first roll carries no modifier at all, rather than a zero valued one.
            record.cumulativeRollCount = 0;
            const first = ExtendedTestFlow._prepareRollData(record)!;
            assert.isUndefined(first.pool.changes.find(entry => entry.name === 'SR5.ExtendedTest'));
            assert.strictEqual(first.pool.value, 12);
        });

        it('uses an edited threshold base with the saved modifiers in the roll snapshot', async () => {
            const record = await createRecord({ threshold: 4 });
            record.testData = TestCreator.fromPool({ pool: 12, threshold: 10 }, {
                showDialog: false,
                showMessage: false,
            }).data;
            record.testData.threshold.changes.push({
                name: 'Threshold modifier', value: -1, type: 'add', priority: 20,
                enabled: true, invalidated: false, source: '',
            });

            const data = ExtendedTestFlow._prepareRollData(record)!;
            assert.strictEqual(data.threshold.base, 4);
            assert.lengthOf(data.threshold.changes, 1);
            assert.strictEqual(ModifiableValue.calcTotal(data.threshold, { min: 0 }), 3);
        });

        it('ends a record when a roll critically glitches', async () => {
            const record = await createRecord({ dicePool: 12, threshold: 40 });

            await ExtendedTestFlow._applyRollResult(record.id, {
                hits: 1, glitch: true, criticalGlitch: true, poolUsed: 12,
                timestamp: Date.now(), worldTime: game.time.worldTime, userId: game.user.id,
            }, undefined as never);

            assert.strictEqual(ExtendedTestStorage.get(record.id)!.status, 'failed');
        });
    });

    describe('Edge on a managed roll', () => {
        const randomUniform = CONFIG.Dice.randomUniform;
        const emitForGM = SocketMessage.emitForGM;
        const rollRecord = ExtendedTestFlow.roll;
        const messageIds: string[] = [];
        let faces: number[] = [];
        let messageHook = 0;

        const chat = { showDialog: false, showMessage: true };

        beforeEach(() => {
            faces = [];
            // Dice show the faces a test has set, and a 2 after that: neither a hit nor a glitch.
            CONFIG.Dice.randomUniform = () => 1 - ((faces.shift() ?? 2) - 0.5) / 6;
            messageHook = Hooks.on('createChatMessage', (message: ChatMessage) => { messageIds.push(message.id!); });
        });

        afterEach(async () => {
            CONFIG.Dice.randomUniform = randomUniform;
            SocketMessage.emitForGM = emitForGM;
            ExtendedTestFlow.roll = rollRecord;
            delete (game.user as any).hasRole;
            Hooks.off('createChatMessage', messageHook);
            await ChatMessage.deleteDocuments(messageIds.splice(0).filter(id => game.messages.has(id)));
        });

        const createActor = async () => factory.createActor({
            type: 'character', system: { attributes: { edge: { base: 3, uses: 3 } } } as any,
        });

        const fromMessage = async (uuid: string | undefined) =>
            (await TestCreator.fromMessage(foundry.utils.parseUuid(uuid!)!.id))!;

        /** Results are stored by a hook listener, which nothing can wait for. */
        const until = async (condition: () => boolean) => {
            for (let i = 0; i < 80 && !condition(); i++) await new Promise(resolve => setTimeout(resolve, 25));
        };

        const secondChance = async (uuid: string | undefined, ...showing: number[]) => {
            const test = await fromMessage(uuid);
            faces = showing;
            await test.executeWithSecondChance();
            return test;
        };

        /** The first roll of an extended test, which registers its own record. */
        const firstRoll = async (threshold: number, ...showing: number[]) => {
            const before = new Set(Object.keys(ExtendedTestStorage.getAll()));
            const actor = await createActor();
            const test = TestCreator.fromPool({ pool: 10, threshold }, chat);
            test.actor = actor;
            test.data.sourceActorUuid = actor.uuid;
            test.data.extendedInterval = { value: 1, unit: 'hours' };
            faces = showing;
            await test.execute();

            const added = () => Object.keys(ExtendedTestStorage.getAll()).filter(id => !before.has(id));
            await until(() => added().length > 0);
            createdIds.push(...added());
            assert.lengthOf(added(), 1);
            const id = added()[0];
            const stored = () => game.messages.get(foundry.utils.parseUuid(test.data.messageUuid!)!.id)
                ?.getFlag(SYSTEM_NAME, FLAGS.Test) as any;
            await until(() => stored()?.data.extendedManagedId === id);
            return { test, id, added };
        };

        it('stores the record on the message of the first roll', async () => {
            const { test, id } = await firstRoll(20, 5, 5, 5);
            assert.strictEqual((await fromMessage(test.data.messageUuid)).data.extendedManagedId, id);
        });

        it('counts the first hits once and keeps the record of the first roll', async () => {
            const { test, id, added } = await firstRoll(20, 5, 5, 5);
            const rerolled = await secondChance(test.data.messageUuid, 5, 5);
            assert.strictEqual(rerolled.hits.value, 5);
            assert.strictEqual(rerolled.extendedHits.value, 5);

            await until(() => ExtendedTestStorage.get(id)!.accumulatedHits !== 3);
            const record = ExtendedTestStorage.get(id)!;
            assert.strictEqual(record.accumulatedHits, 5);
            assert.strictEqual(record.rollCount, 1);
            assert.strictEqual(record.cumulativeRollCount, 1);
            assert.lengthOf(record.rolls, 1);
            assert.strictEqual(record.rolls[0].hits, 5);
            assert.strictEqual(record.rolls[0].messageUuid, rerolled.data.messageUuid);
            assert.strictEqual(record.status, 'active');
            assert.lengthOf(added(), 1);
        });

        it('finds the record of a first roll whose message does not name it', async () => {
            const { test, id, added } = await firstRoll(20, 5, 5, 5);
            const message = game.messages.get(foundry.utils.parseUuid(test.data.messageUuid!)!.id)!;
            const data = foundry.utils.deepClone(message.getFlag(SYSTEM_NAME, FLAGS.Test)) as any;
            data.data.extendedManagedId = null;
            await message.setFlag(SYSTEM_NAME, FLAGS.Test, data);

            const extended: string[] = [];
            ExtendedTestFlow.roll = async (recordId: string) => { extended.push(recordId); return undefined; };
            const extend = SuccessTest.chatMessageContextOptions($(), [{}] as any)
                .find((option: any) => option.label === game.i18n.localize('SR5.Extend')) as any;
            const li = document.createElement('li');
            li.dataset.messageId = message.id!;
            await extend.onClick(new PointerEvent('click'), li);
            assert.deepEqual(extended, [id]);

            await secondChance(message.uuid, 5, 5);
            await until(() => ExtendedTestStorage.get(id)!.accumulatedHits !== 3);
            assert.strictEqual(ExtendedTestStorage.get(id)!.accumulatedHits, 5);
            assert.lengthOf(added(), 1);
        });

        it('updates the record after a later roll, completing it', async () => {
            const actor = await createActor();
            const record = await createRecord({ dicePool: 10, threshold: 6, actorUuid: actor.uuid });
            faces = [5, 5];
            await ExtendedTestFlow.roll(record.id, chat);
            faces = [5, 5, 5];
            const second = (await ExtendedTestFlow.roll(record.id, chat))!;
            const before = ExtendedTestStorage.get(record.id)!;
            assert.strictEqual(before.accumulatedHits, 5);
            assert.strictEqual(before.status, 'active');

            const rerolled = await secondChance(second.data.messageUuid, 5);
            assert.strictEqual(rerolled.extendedHits.value, 6);

            await until(() => ExtendedTestStorage.get(record.id)!.status !== 'active');
            const updated = ExtendedTestStorage.get(record.id)!;
            assert.strictEqual(updated.accumulatedHits, 6);
            assert.strictEqual(updated.rollCount, 2);
            assert.deepEqual(updated.rolls.map(roll => roll.hits), [2, 4]);
            assert.strictEqual(updated.status, 'completed');
        });

        it('leaves a paused record paused', async () => {
            const actor = await createActor();
            const record = await createRecord({ dicePool: 10, threshold: 20, actorUuid: actor.uuid });
            faces = [5];
            const test = (await ExtendedTestFlow.roll(record.id, chat))!;
            await ExtendedTestFlow.pause(record.id);

            await secondChance(test.data.messageUuid, 5, 5);
            await until(() => ExtendedTestStorage.get(record.id)!.accumulatedHits !== 1);
            assert.strictEqual(ExtendedTestStorage.get(record.id)!.accumulatedHits, 3);
            assert.strictEqual(ExtendedTestStorage.get(record.id)!.status, 'paused');
        });

        it('completes a record that failed for want of dice when Edge reaches the threshold', async () => {
            const actor = await createActor();
            const record = await createRecord({ dicePool: 1, threshold: 1, actorUuid: actor.uuid });
            const test = (await ExtendedTestFlow.roll(record.id, chat))!;
            assert.strictEqual(ExtendedTestStorage.get(record.id)!.status, 'failed');

            await secondChance(test.data.messageUuid, 5);
            await until(() => ExtendedTestStorage.get(record.id)!.status !== 'failed');
            assert.strictEqual(ExtendedTestStorage.get(record.id)!.status, 'completed');
        });

        it('has the GM store the result of a player', async () => {
            const actor = await createActor();
            const record = await createRecord({ dicePool: 10, threshold: 20, actorUuid: actor.uuid });
            faces = [5, 5, 5];
            const test = (await ExtendedTestFlow.roll(record.id, chat))!;

            const sent: any[] = [];
            SocketMessage.emitForGM = ((type: string, data: any) => { sent.push({ type, data }); }) as any;
            (game.user as any).hasRole = (role: any) => 
                (typeof role === 'string' ? CONST.USER_ROLES[role] : role) <= CONST.USER_ROLES.PLAYER;
            await secondChance(test.data.messageUuid, 5, 5);
            await until(() => sent.some(message => message.type === FLAGS.ApplyExtendedTestRoll));
            delete (game.user as any).hasRole;

            const messages = sent.filter(message => message.type === FLAGS.ApplyExtendedTestRoll);
            assert.lengthOf(messages, 1);
            assert.strictEqual(ExtendedTestStorage.get(record.id)!.accumulatedHits, 3);

            // The same result arriving twice changes nothing.
            for (let i = 0; i < 2; i++) await ExtendedTestFlow._handleApplyRollSocketMessage(messages[0], game.user.id!);
            const updated = ExtendedTestStorage.get(record.id)!;
            assert.strictEqual(updated.accumulatedHits, 5);
            assert.strictEqual(updated.rollCount, 1);
            assert.lengthOf(updated.rolls, 1);
        });
    });

    describe('World Time Flow', () => {
        // As the Time Control application hands them over, all zero based.
        const components = (month: number, dayOfMonth: number) =>
            ({ year: 2077, month, dayOfMonth, hour: 12, minute: 4, second: 17 });

        // 2077 is a non leap year in either numbering, so the offset can't skew these.
        it('resolves month and day of month into the day of the year', () => {
            assert.strictEqual(WorldTimeFlow.withDayOfYear(components(0, 0)).day, 0);
            assert.strictEqual(WorldTimeFlow.withDayOfYear(components(0, 11)).day, 11);
            // Days of January, then January and February, before the given month.
            assert.strictEqual(WorldTimeFlow.withDayOfYear(components(1, 0)).day, 31);
            assert.strictEqual(WorldTimeFlow.withDayOfYear(components(2, 0)).day, 59);

            const resolved = WorldTimeFlow.withDayOfYear(components(11, 11));
            assert.strictEqual(resolved.day, 345);

            // Kept, calendar modules may read those instead of the day of the year.
            assert.strictEqual(resolved.month, 11);
            assert.strictEqual(resolved.dayOfMonth, 11);
        });

        it('round trips an absolute date through world time', () => {
            const time = WorldTimeFlow.componentsToTime(components(11, 11));
            const parsed = game.time.calendar.timeToComponents(time);

            // Raw components carry the epoch year, not the calendar year.
            assert.strictEqual(parsed.year, 2077 - WorldTimeFlow.yearZero);
            assert.strictEqual(parsed.month, 11);
            assert.strictEqual(parsed.dayOfMonth, 11);
            assert.strictEqual(parsed.hour, 12);
            assert.strictEqual(parsed.minute, 4);
            assert.strictEqual(parsed.second, 17);
        });

        it('keeps components without a month untouched', () => {
            // Interval shifts pass plain seconds and never carry a month.
            const shift = { day: 3, hour: 2 };
            assert.deepEqual(WorldTimeFlow.withDayOfYear(shift), shift);
        });

        it('resolves the start date into the configured Shadowrun era', () => {
            const worldTime = WorldTimeFlow.componentsToTime(SR.time.START_DATE);
            const shown = WorldTimeFlow.components(worldTime);

            assert.strictEqual(shown.year, 2075);
            assert.strictEqual(shown.month, 0);
            assert.strictEqual(shown.dayOfMonth, 0);
            assert.strictEqual(WorldTimeFlow.format(worldTime), '2075-01-01 00:00:00');
        });

        // The guard that keeps a running campaign from being reset to the start date.
        it('leaves an already initialized world time alone', async () => {
            const before = game.time.worldTime;
            assert.isTrue(game.settings.get(SYSTEM_NAME, FLAGS.WorldTimeInitialized));

            await WorldTimeFlow.initialize();

            assert.strictEqual(game.time.worldTime, before);
        });

        it('reports years in the numbering of the world calendar', () => {
            const yearZero = WorldTimeFlow.yearZero;
            const raw = game.time.calendar.timeToComponents(game.time.worldTime);

            assert.strictEqual(WorldTimeFlow.components().year, raw.year + yearZero);
        });

        it('round trips a displayed year back to the same world time', () => {
            const worldTime = WorldTimeFlow.componentsToTime(components(11, 11));
            const shown = WorldTimeFlow.components(worldTime);

            assert.strictEqual(shown.year, 2077);
            assert.strictEqual(shown.month, 11);
            assert.strictEqual(shown.dayOfMonth, 11);
            assert.strictEqual(WorldTimeFlow.format(worldTime), '2077-12-12 12:04:17');
        });
    });

    describe('SuccessTest extended interval integration', () => {
        it('marks a test as extended through the interval field', () => {
            const test = TestCreator.fromPool({ pool: 5 }, { showDialog: false, showMessage: false });
            assert.deepEqual(test.data.extendedInterval, { value: 0, unit: 'minutes' });
            assert.isFalse(test.extended);

            test.data.extendedInterval = { value: 1, unit: 'hours' };
            assert.isTrue(test.extended);
        });

        it('opts out of extending when the interval is zeroed', () => {
            const test = TestCreator.fromPool({ pool: 5 }, { showDialog: false, showMessage: false });

            // An action derived test arrives marked extended with a default interval.
            test.data.extended = true;
            test.data.extendedInterval = { value: 1, unit: 'minutes' };
            assert.isTrue(test.extended);

            // Zeroing the interval in the dialog turns it back into a normal test.
            test.data.extendedInterval = { value: 0, unit: 'minutes' };
            assert.isFalse(test.extended);

            // Legacy messages from before the interval existed still extend.
            test.data.extendedRoll = true;
            assert.isTrue(test.extended);
        });

        it('takes the interval from the action it was created with', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const item = await factory.createItem({
                type: 'action',
                system: { action: { test: 'SuccessTest', attribute: 'body', extended: { value: 1, unit: 'hours' } } },
            });

            const test = await TestCreator.fromItem(item, actor, { showDialog: false, showMessage: false });

            assert.isTrue(test?.data.extended);
            assert.deepEqual(test?.data.extendedInterval, { value: 1, unit: 'hours' });
            assert.isTrue(test?.extended);
        });

        it('stays a normal test for an action without an interval', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const item = await factory.createItem({
                type: 'action',
                system: { action: { test: 'SuccessTest', attribute: 'body' } },
            });

            const test = await TestCreator.fromItem(item, actor, { showDialog: false, showMessage: false });

            assert.isFalse(test?.data.extended);
            assert.strictEqual(test?.data.extendedInterval.value, 0);
            assert.isFalse(test?.extended);
        });
    });
};
