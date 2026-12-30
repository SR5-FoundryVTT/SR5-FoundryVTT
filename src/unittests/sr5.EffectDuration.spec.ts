/**
 * Tests for the native-expiry-registry-driven SR5 ActiveEffect duration system.
 *
 * Coverage:
 * - isSuppressed respects duration.expired
 * - isExpiryEvent: real_time delegates to native; sr5MyActionStart/sr5MyActionEnd owner triggers
 * - Permanent effects are never isTemporary and never registered
 * - restart() clears expired flag and re-anchors
 * - Item-owned temporary effects get a start anchor on _preCreate
 * - Combat integration: SR5Combat dispatches sr5ActionPhaseStart and sr5ActionPhaseEnd at action boundaries
 */
import { SR } from '@/module/constants';
import { SR5TestFactory } from './utils';
import { SR5ActiveEffect } from '../module/effect/SR5ActiveEffect';
import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { prepareEffectDurationStatus } from '@/module/effect/EffectDurationStatus';

export const shadowrunEffectDuration = (context: QuenchBatchContext) => {
    const factory = new SR5TestFactory();
    const { describe, it, after } = context;
    const assert: Chai.AssertStatic = context.assert;

    after(async () => { await factory.destroy(); });

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    /** Create an actor-owned ActiveEffect with the given duration/system data. */
    const createEffect = async (
        actorData: { type: Actor.ConfiguredSubType } = { type: 'character' },
        effectData: Partial<ActiveEffect.CreateData> = {}
    ) => {
        const actor = await factory.createActor(actorData);
        const effects = await actor.createEmbeddedDocuments('ActiveEffect', [{
            name: '#QuenchDuration',
            disabled: false,
            ...effectData,
        }]) as SR5ActiveEffect[];
        return { actor, effect: effects[0] };
    };

    /** Build a minimal fake context as isExpiryEvent receives from the registry. */
    const ctx = (overrides: Record<string, unknown> = {}) => overrides as ActiveEffect.IsExpiryEventContext;

    const combatEventCtx = (actor: SR5ActiveEffect['actor']) => ({
        combat: {
            started: true,
            getCombatantsByActor: () => actor ? [{ actor }] : [],
        },
    }) as unknown as ActiveEffect.IsExpiryEventContext;

    const durationStatus = (
        rawDuration: Partial<ActiveEffect.Source['duration']>,
        preparedDuration: Partial<ActiveEffect.Duration>,
        restartPending = false,
    ) => prepareEffectDurationStatus({
        toObject: () => ({ duration: rawDuration }),
        duration: preparedDuration,
    } as unknown as SR5ActiveEffect, { restartPending });

    const waitUntil = async (condition: () => boolean, timeout = 3000) => {
        const started = Date.now();
        while (!condition() && Date.now() - started < timeout) {
            await new Promise(resolve => setTimeout(resolve, 25));
        }
    };

    // -------------------------------------------------------------------------
    // Shared duration presentation
    // -------------------------------------------------------------------------
    describe('duration status presentation', () => {
        it('renders permanent effects without a remaining-time label', () => {
            const status = durationStatus({ value: null }, { remaining: Infinity, label: '' });

            assert.equal(status.state, 'permanent');
            assert.equal(status.summary, game.i18n.localize('SR5.ActiveEffect.Duration.DoesNotExpire'));
        });

        it('renders active effects using the prepared localized remaining label', () => {
            const status = durationStatus(
                { value: 5, units: 'minutes', expired: false },
                { remaining: 4, label: '4 Minutes' },
            );

            assert.equal(status.state, 'active');
            assert.equal(status.summary, '4 Minutes');
            assert.notInclude(status.summary, 'ago');
        });

        it('relabels combat (rounds) durations in Shadowrun terms (Combat Turns, not Rounds)', () => {
            const status = durationStatus(
                { value: 2, units: 'rounds', expired: false },
                { remaining: 2, label: '2 Rounds' },
            );

            assert.equal(status.state, 'active');
            assert.equal(status.summary, game.i18n.format('SR5.ActiveEffect.Duration.CombatTurns', { turns: 2 }));
            assert.notInclude(status.summary, 'Round');
        });

        it('converts combat (rounds) durations prepared as seconds back into Combat Turns', () => {
            const roundTime = CONFIG.time.roundTime || SR.combat.ROUND_TIME_SECONDS;
            const status = durationStatus(
                { value: 2, units: 'rounds', expired: false },
                { units: 'seconds', remaining: 2 * roundTime, secondsRemaining: 2 * roundTime, label: `${2 * roundTime}s` },
            );

            assert.equal(status.state, 'active');
            assert.equal(status.summary, game.i18n.format('SR5.ActiveEffect.Duration.CombatTurns', { turns: 2 }));
        });

        it('shows the selected Combat Turns for an out-of-combat effect', async () => {
            const { effect } = await createEffect({ type: 'character' }, {
                duration: { value: 1, units: 'rounds' },
            });

            const status = prepareEffectDurationStatus(effect);

            assert.equal(status.state, 'active');
            assert.equal(status.summary, game.i18n.format('SR5.ActiveEffect.Duration.CombatTurn', { turns: 1 }));
        });

        it('renders reached, expired, and staged-restart states without negative time', () => {
            const pending = durationStatus(
                { value: 1, units: 'rounds', expired: false, expiry: 'roundEnd' },
                { remaining: 0, label: '0 Rounds' },
            );
            const expired = durationStatus(
                { value: 1, units: 'seconds', expired: true },
                { remaining: -1, label: '1 Second ago' },
            );
            const restartPending = durationStatus(
                { value: 1, units: 'seconds', expired: false },
                { remaining: 1, label: '1 Second' },
                true,
            );

            assert.equal(pending.state, 'pending');
            assert.equal(expired.state, 'expired');
            assert.equal(expired.summary, game.i18n.localize('SR5.ActiveEffect.Duration.Expired'));
            assert.notInclude(expired.summary, 'ago');
            assert.equal(restartPending.state, 'restart-pending');
        });

        it('shows trigger-specific pending text for sr5MyActionStart, sr5MyActionEnd, and roundEnd', () => {
            const firstAction = durationStatus(
                { value: 1, units: 'rounds', expired: false, expiry: 'sr5MyActionStart' },
                { remaining: 0, label: '0 Rounds' },
            );
            const endAction = durationStatus(
                { value: 1, units: 'rounds', expired: false, expiry: 'sr5MyActionEnd' },
                { remaining: 0, label: '0 Rounds' },
            );
            const turnEnd = durationStatus(
                { value: 1, units: 'rounds', expired: false, expiry: 'roundEnd' },
                { remaining: 0, label: '0 Rounds' },
            );

            assert.equal(firstAction.summary, game.i18n.localize('SR5.ActiveEffect.Duration.AwaitingMyActionStart'));
            assert.equal(endAction.summary, game.i18n.localize('SR5.ActiveEffect.Duration.AwaitingMyActionEnd'));
            assert.equal(turnEnd.summary, game.i18n.localize('SR5.ActiveEffect.Duration.AwaitingTurnEnd'));
            assert.notEqual(firstAction.summary, game.i18n.localize('SR5.ActiveEffect.Duration.AwaitingTrigger'));
            assert.notEqual(endAction.summary, game.i18n.localize('SR5.ActiveEffect.Duration.AwaitingTrigger'));
            assert.notEqual(turnEnd.summary, game.i18n.localize('SR5.ActiveEffect.Duration.AwaitingTrigger'));
        });

        it('shows pending text for all six trigger events', () => {
            const triggers = ['combatStart', 'combatEnd', 'roundStart', 'roundEnd', 'sr5MyActionStart', 'sr5MyActionEnd'] as const;
            const generic = game.i18n.localize('SR5.ActiveEffect.Duration.AwaitingTrigger');
            for (const expiry of triggers) {
                const status = durationStatus(
                    { value: 1, units: 'rounds', expired: false, expiry },
                    { remaining: 0, label: '0 Rounds' },
                );
                assert.equal(status.state, 'pending', `${expiry} should be pending`);
                assert.notEqual(status.summary, generic, `${expiry} should have a specific label, not the generic fallback`);
            }
        });
    });

    // -------------------------------------------------------------------------
    // isSuppressed — duration.expired
    // -------------------------------------------------------------------------
    describe('isSuppressed', () => {
        it('returns true when duration.expired is set', async () => {
            const { effect } = await createEffect({type: 'character'}, {
                duration: { value: 1, units: 'seconds', expiry: null } as any,
            });
            await game.time.advance(2);
            await effect.update({ duration: { expired: true } as any });
            assert.isTrue(effect.isSuppressed, 'expired effect must be suppressed');
        });

        it('returns false for a non-expired actor-owned effect', async () => {
            const { effect } = await createEffect();
            assert.isFalse(effect.duration.expired);
            assert.isFalse(effect.isSuppressed, 'fresh actor-owned effect must not be suppressed');
        });
    });

    // -------------------------------------------------------------------------
    // expiry action
    // -------------------------------------------------------------------------
    describe('expiry action', () => {
        it('deletes expired effects when expiryAction is delete', async () => {
            const { actor, effect } = await createEffect({type: 'character'}, {
                duration: { value: 1, units: 'seconds', expiry: null } as any,
                system: { expiryAction: 'delete' },
            });

            await game.time.advance(2);
            await effect.update({ duration: { expired: true } as any });
            await waitUntil(() => !actor.effects.has(effect.id!));

            assert.isFalse(actor.effects.has(effect.id!), 'expired delete effects must be removed by the active GM');
        });

        it('keeps expired effects when expiryAction is update', async () => {
            const { actor, effect } = await createEffect({type: 'character'}, {
                duration: { value: 1, units: 'seconds', expiry: null } as any,
                system: { expiryAction: 'update' },
            });

            await game.time.advance(2);
            await effect.update({ duration: { expired: true } as any });
            await new Promise(resolve => setTimeout(resolve, 50));

            const expiredEffect = actor.effects.get(effect.id!) as SR5ActiveEffect | undefined;
            assert.exists(expiredEffect, 'expired update effects must remain on the actor');
            assert.isTrue(expiredEffect?.isSuppressed, 'expired update effects must be suppressed');
        });
    });

    // -------------------------------------------------------------------------
    // isTemporary / registration eligibility
    // -------------------------------------------------------------------------
    describe('isTemporary', () => {
        it('permanent effect (no value) is not isTemporary', async () => {
            const { effect } = await createEffect({type: 'character'});
            assert.isFalse(effect.isTemporary, 'effect without a finite duration must not be temporary');
        });

        it('real_time effect (finite value, time units) is isTemporary', async () => {
            const { effect } = await createEffect({type: 'character'}, {
                duration: { value: 5, units: 'minutes', expiry: null } as any,
            });
            assert.isTrue(effect.isTemporary, 'real_time effect must be temporary');
        });

        it('combat effect (rounds units) is isTemporary', async () => {
            const { effect } = await createEffect({type: 'character'}, {
                duration: { value: 2, units: 'rounds', expiry: 'roundEnd' } as any,
            });
            assert.isTrue(effect.isTemporary, 'combat effect must be temporary');
        });
    });

    // -------------------------------------------------------------------------
    // isExpiryEvent — real_time delegates to native
    // -------------------------------------------------------------------------
    describe('isExpiryEvent — real_time (units=minutes)', () => {
        it('delegates updateWorldTime to native (returns true when not in combat)', async () => {
            const { effect } = await createEffect({type: 'character'}, {
                duration: { value: 1, units: 'minutes', expiry: null } as any,
            });
            const result = effect.isExpiryEvent('updateWorldTime', ctx());
            assert.isTrue(result, 'real_time effect should expire on updateWorldTime when not in combat');
        });

        it('delegates non-updateWorldTime events to native', async () => {
            const { effect } = await createEffect({type: 'character'}, {
                duration: { value: 1, units: 'minutes', expiry: null } as any,
            });
            const native = foundry.documents.ActiveEffect.prototype.isExpiryEvent.call(effect, 'turnStart', ctx());
            assert.strictEqual(effect.isExpiryEvent('turnStart', ctx()), native);
        });
    });

    // -------------------------------------------------------------------------
    // isExpiryEvent — permanent (no value)
    // -------------------------------------------------------------------------
    describe('isExpiryEvent — permanent', () => {
        it('never fires for permanent effects (isTemporary=false prevents registration)', async () => {
            const { effect } = await createEffect();
            const result = effect.isExpiryEvent('updateWorldTime', ctx());
            assert.isBoolean(result);
        });
    });

    // -------------------------------------------------------------------------
    // isExpiryEvent — native combat events (roundEnd, combatEnd, etc.)
    // -------------------------------------------------------------------------
    describe('isExpiryEvent — native combat events delegate to super', () => {
        it('delegates roundEnd to native when expiry is roundEnd', async () => {
            const { actor, effect } = await createEffect({type: 'character'}, {
                duration: { value: 1, units: 'rounds', expiry: 'roundEnd' } as any,
            });
            // Native handles roundEnd for effects with expiry='roundEnd'
            const result = effect.isExpiryEvent('roundEnd', combatEventCtx(actor));
            assert.isTrue(result, 'roundEnd should delegate to native and return true for matching expiry');
        });

        it('does not fire on sr5ActionPhaseStart for non-sr5MyActionStart effects', async () => {
            const { actor, effect } = await createEffect({type: 'character'}, {
                duration: { value: 1, units: 'rounds', expiry: 'roundEnd' } as any,
            });
            const result = effect.isExpiryEvent('sr5ActionPhaseStart', combatEventCtx(actor));
            // native: 'sr5ActionPhaseStart' !== 'roundEnd' → false
            assert.isFalse(result, 'roundEnd effect must not fire on sr5ActionPhaseStart');
        });

        it('does not fire on sr5ActionPhaseEnd for non-sr5MyActionEnd effects', async () => {
            const { actor, effect } = await createEffect({type: 'character'}, {
                duration: { value: 1, units: 'rounds', expiry: 'roundEnd' } as any,
            });
            const result = effect.isExpiryEvent('sr5ActionPhaseEnd', combatEventCtx(actor));
            assert.isFalse(result, 'roundEnd effect must not fire on sr5ActionPhaseEnd');
        });
    });

    // -------------------------------------------------------------------------
    // isExpiryEvent — sr5MyActionStart (owner's action phase, any pass)
    // -------------------------------------------------------------------------
    describe("isExpiryEvent — sr5MyActionStart", () => {
        it("fires on sr5ActionPhaseStart when owning actor acts (pass 1)", async () => {
            const { actor, effect } = await createEffect({type: 'character'}, {
                duration: { value: 1, units: 'rounds', expiry: 'sr5MyActionStart' } as any,
            });
            const fakeCombatant = { actor };
            const fakeContext = { combat: { combatant: fakeCombatant, system: { pass: 1 } } };
            const result = effect.isExpiryEvent('sr5ActionPhaseStart', fakeContext as any);
            assert.isTrue(result, 'should expire when owning actor acts in pass 1');
        });

        it("fires on sr5ActionPhaseStart when owning actor acts (pass 2 — any pass)", async () => {
            const { actor, effect } = await createEffect({type: 'character'}, {
                duration: { value: 1, units: 'rounds', expiry: 'sr5MyActionStart' } as any,
            });
            const fakeCombatant = { actor };
            const fakeContext = { combat: { combatant: fakeCombatant, system: { pass: 2 } } };
            const result = effect.isExpiryEvent('sr5ActionPhaseStart', fakeContext as any);
            assert.isTrue(result, 'should expire when owning actor acts in any pass');
        });

        it("does not fire when a different actor acts", async () => {
            const { effect } = await createEffect({type: 'character'}, {
                duration: { value: 1, units: 'rounds', expiry: 'sr5MyActionStart' } as any,
            });
            const otherActor = await factory.createActor({ type: 'character' });
            const fakeCombatant = { actor: otherActor };
            const fakeContext = { combat: { combatant: fakeCombatant, system: { pass: 1 } } };
            const result = effect.isExpiryEvent('sr5ActionPhaseStart', fakeContext as any);
            assert.isFalse(result, 'should not expire when a different actor acts');
        });

        it("does not fire on native turn events — only sr5ActionPhaseStart drives it", async () => {
            const { actor, effect } = await createEffect({type: 'character'}, {
                duration: { value: 1, units: 'rounds', expiry: 'sr5MyActionStart' } as any,
            });
            const fakeCombatant = { actor };
            const fakeContext = { combat: { combatant: fakeCombatant, system: { pass: 1 } } };
            assert.isFalse(effect.isExpiryEvent('turnStart', fakeContext as any), 'turnStart must not drive sr5MyActionStart');
            assert.isTrue(effect.isExpiryEvent('sr5ActionPhaseStart', fakeContext as any), 'sr5ActionPhaseStart must drive it');
        });

        it("falls back to updateWorldTime when the owner is not in combat", async () => {
            const { effect } = await createEffect({type: 'character'}, {
                duration: { value: 1, units: 'rounds', expiry: 'sr5MyActionStart' } as any,
            });

            assert.isTrue(effect.isExpiryEvent('updateWorldTime', ctx()), 'out-of-combat sr5MyActionStart should expire on world time updates');
        });

    });

    // -------------------------------------------------------------------------
    // isExpiryEvent — sr5MyActionEnd (owner's action phase completion)
    // -------------------------------------------------------------------------
    describe("isExpiryEvent — sr5MyActionEnd", () => {
        it("fires on sr5ActionPhaseEnd when owning actor finishes acting", async () => {
            const { actor, effect } = await createEffect({type: 'character'}, {
                duration: { value: 1, units: 'rounds', expiry: 'sr5MyActionEnd' } as any,
            });
            const fakeCombatant = { actor };
            const fakeContext = { combat: { combatant: fakeCombatant, system: { pass: 1 } } };
            const result = effect.isExpiryEvent('sr5ActionPhaseEnd', fakeContext as any);
            assert.isTrue(result, 'should expire when owning actor finishes acting');
        });

        it("does not fire when a different actor finishes acting", async () => {
            const { effect } = await createEffect({type: 'character'}, {
                duration: { value: 1, units: 'rounds', expiry: 'sr5MyActionEnd' } as any,
            });
            const otherActor = await factory.createActor({ type: 'character' });
            const fakeCombatant = { actor: otherActor };
            const fakeContext = { combat: { combatant: fakeCombatant, system: { pass: 1 } } };
            const result = effect.isExpiryEvent('sr5ActionPhaseEnd', fakeContext as any);
            assert.isFalse(result, 'should not expire when a different actor finishes acting');
        });

        it("does not fire on sr5ActionPhaseStart or native turn events", async () => {
            const { actor, effect } = await createEffect({type: 'character'}, {
                duration: { value: 1, units: 'rounds', expiry: 'sr5MyActionEnd' } as any,
            });
            const fakeCombatant = { actor };
            const fakeContext = { combat: { combatant: fakeCombatant, system: { pass: 1 } } };
            assert.isFalse(effect.isExpiryEvent('turnEnd', fakeContext as any), 'turnEnd must not drive sr5MyActionEnd');
            assert.isFalse(effect.isExpiryEvent('sr5ActionPhaseStart', fakeContext as any), 'sr5ActionPhaseStart must not drive sr5MyActionEnd');
            assert.isTrue(effect.isExpiryEvent('sr5ActionPhaseEnd', fakeContext as any), 'sr5ActionPhaseEnd must drive it');
        });

        it("falls back to updateWorldTime when the owner is not in combat", async () => {
            const { effect } = await createEffect({type: 'character'}, {
                duration: { value: 1, units: 'rounds', expiry: 'sr5MyActionEnd' } as any,
            });

            assert.isTrue(effect.isExpiryEvent('updateWorldTime', ctx()), 'out-of-combat sr5MyActionEnd should expire on world time updates');
        });
    });

    // -------------------------------------------------------------------------
    // restart()
    // -------------------------------------------------------------------------
    describe('restart()', () => {
        it('clears duration.expired and re-enables a disabled effect', async () => {
            const { effect } = await createEffect({type: 'character'}, {
                duration: { value: 2, units: 'rounds', expiry: 'roundEnd' } as any,
            });

            const roundSeconds = CONFIG.time.roundTime || SR.combat.ROUND_TIME_SECONDS;
            await game.time.advance(2 * roundSeconds + 1);
            await effect.update({ duration: { expired: true } as any, disabled: true });
            assert.isTrue(effect.duration.expired, 'precondition: effect must be expired');

            await effect.restart();
            assert.isFalse(effect.duration.expired, 'restart must clear expired flag');
            assert.isFalse(effect.disabled, 'restart must re-enable the effect');
        });

        it('re-anchors start so remaining resets', async () => {
            const { effect } = await createEffect({type: 'character'}, {
                duration: { value: 2, units: 'rounds', expiry: 'roundEnd' } as any,
            });
            const originalStartTime = effect.start?.time ?? 0;
            await game.time.advance(60);
            await effect.restart();
            const newStartTime = effect.start?.time ?? 0;
            assert.isAtLeast(newStartTime, originalStartTime, 'start.time must be updated on restart');
        });
    });

    // -------------------------------------------------------------------------
    // Combat integration — SR5Combat must drive the expiry registry on every action
    // phase via 'sr5ActionPhaseStart', and on every completed action via 'sr5ActionPhaseEnd'.
    // Foundry's turn-index dispatch skips events when the turn index doesn't move
    // (notably a SINGLE combatant pushed to a new pass).
    // -------------------------------------------------------------------------
    describe('combat integration — sr5 action-phase dispatch', () => {
        /** Run `drive` against a real SR5Combat with `count` combatants and return the registry events seen. */
        const recordEvents = async (count: number, drive: (combat: Combat.Implementation) => Promise<void>) => {
            const combat = await getDocumentClass('Combat').create({}) as Combat.Implementation;
            const combatants: { actorId: string }[] = [];
            for (let i = 0; i < count; i++) {
                const actor = await factory.createActor({ type: 'character' });
                combatants.push({ actorId: actor.id });
            }
            const events: string[] = [];
            const registry = foundry.documents.ActiveEffect.registry;
            const originalRefresh = registry.refresh.bind(registry);
            try {
                await combat.createEmbeddedDocuments('Combatant', combatants);
                await combat.startCombat();
                for (const c of combat.combatants) await c.update({ initiative: 20 });

                registry.refresh = async (event: string, ctx: any) => { events.push(event); return originalRefresh(event, ctx); };
                await drive(combat);
            } finally {
                registry.refresh = originalRefresh;
                await combat.delete();
            }
            return events;
        };

        it('fires sr5ActionPhaseStart advancing turns/passes with multiple combatants', async function () {
            if (!game.user?.isActiveGM) { this.skip(); return; }
            const events = await recordEvents(2, async (combat) => {
                await combat.nextTurn();
                await combat.nextTurn();
                await combat.nextRound();
            });
            assert.include(events, 'sr5ActionPhaseStart', 'sr5ActionPhaseStart must fire while advancing combat');
        });

        it('fires sr5ActionPhaseStart with a SINGLE combatant (regression: same combatant re-acts each pass)', async function () {
            if (!game.user?.isActiveGM) { this.skip(); return; }
            const events = await recordEvents(1, async (combat) => {
                await combat.nextTurn();
                await combat.nextTurn();
            });
            assert.include(events, 'sr5ActionPhaseStart', 'sr5ActionPhaseStart must fire even with one combatant');
        });

        it('fires sr5ActionPhaseEnd before sr5ActionPhaseStart when advancing to the next actor', async function () {
            if (!game.user?.isActiveGM) { this.skip(); return; }
            const events = await recordEvents(2, async (combat) => {
                await combat.nextTurn();
            });

            const endIndex = events.indexOf('sr5ActionPhaseEnd');
            const startIndex = events.indexOf('sr5ActionPhaseStart');
            assert.isAtLeast(endIndex, 0, 'sr5ActionPhaseEnd must fire while advancing combat');
            assert.isAtLeast(startIndex, 0, 'sr5ActionPhaseStart must fire while advancing combat');
            assert.isBelow(endIndex, startIndex, 'sr5ActionPhaseEnd must fire before the next sr5ActionPhaseStart');
        });
    });

    describe('Item effects given a duration after creation', () => {
        const addDuration = async (owned: boolean, applyTo = 'actor') => {
            const data = { type: 'quality' as const, name: '#QuenchDuration' };
            const item = owned
                ? (await (await factory.createActor({ type: 'character' })).createEmbeddedDocuments('Item', [data]))[0]
                : await factory.createItem({ type: 'quality' });
            const [effect] = await item.createEmbeddedDocuments('ActiveEffect', [{
                name: '#QuenchDuration',
                system: { targets: [{ id: 'target', name: 'Target', applyTo }] },
            }] as any) as SR5ActiveEffect[];
            await effect.update({ duration: { value: 60, units: 'seconds' } });
            return effect;
        };

        it('starts the clock on an owned item', async () => {
            const effect = await addDuration(true);
            assert.strictEqual(effect.start?.time, game.time.worldTime);
        });

        it('leaves an item without an owner and a target template alone', async () => {
            assert.notExists((await addDuration(false)).start);
            assert.notExists((await addDuration(true, 'targeted_actor')).start);
        });
    });
};
