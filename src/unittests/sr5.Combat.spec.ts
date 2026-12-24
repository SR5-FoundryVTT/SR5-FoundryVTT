import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { SR5Combat } from '@/module/combat/SR5Combat';
import { SR5Combatant } from '@/module/combat/SR5Combatant';
import { SocketMessage } from '@/module/sockets';
import { SR5TestFactory } from './utils';

/**
 * Tests for the turn order of a combat: Seize the Initiative, going back to earlier turns and the
 * events that end effects.
 */
export const shadowrunCombat = (context: QuenchBatchContext) => {
    const factory = new SR5TestFactory({ skipDefaultSkills: true });
    const { describe, it, after, afterEach } = context;
    const assert: Chai.AssertStatic = context.assert;

    let combat: SR5Combat | undefined;

    afterEach(async () => {
        await combat?.delete();
        combat = undefined;
    });
    after(async () => { await factory.destroy(); });

    /** Start a combat on the turn of the first combatant. Scores are given in turn order; everyone has 3 Edge. */
    const startCombat = async (...scores: number[]) => {
        const actorIds: string[] = [];
        for (const [index] of scores.entries()) {
            const actor = await factory.createActor({
                name: `#QUENCH ${index}`,
                type: 'character',
                system: { attributes: { edge: { base: 3, uses: 3 } } },
            });
            actorIds.push(actor.id);
        }

        const created = await getDocumentClass('Combat').create({}) as SR5Combat;
        combat = created;
        // A new Combat Turn doesn't need new scores here, and no chat messages about them.
        Object.assign(created, { rollForActors: () => Promise.resolve(created) });
        await created.createEmbeddedDocuments('Combatant', actorIds.map((actorId, index) => ({ actorId, initiative: scores[index] })));
        await created.update({ round: 1, turn: 0 });

        const combatants = actorIds.map(actorId => created.combatants.find(({ actor }) => actor?.id === actorId)!);
        return { combat: created, combatants };
    };

    const edgeUses = (combatant: SR5Combatant) => combatant.actor!.getEdge().uses;

    const collectWarnings = async (callback: () => Promise<unknown>) => {
        const notifications = ui.notifications as any;
        const warnings: string[] = [];
        notifications.warn = (message: string) => { warnings.push(message); };
        try {
            await callback();
        } finally {
            delete notifications.warn;
        }
        return warnings;
    };

    describe('Seize the Initiative', () => {
        it('costs one Edge, which comes back when the GM undoes it', async () => {
            const { combatants: [combatant] } = await startCombat(10);

            await combatant.toggleSeizeInitiative();
            assert.isTrue(combatant.system.seize);
            assert.strictEqual(edgeUses(combatant), 2);

            await combatant.toggleSeizeInitiative();
            assert.isFalse(combatant.system.seize);
            assert.strictEqual(edgeUses(combatant), 3);
        });

        it('is refused without Edge', async () => {
            const { combat, combatants: [combatant] } = await startCombat(10);
            await combatant.actor!.update({ system: { attributes: { edge: { uses: 0 } } } });

            const warnings = await collectWarnings(() => combatant.toggleSeizeInitiative());

            assert.deepEqual(warnings, ['SR5.MissingRessource.Edge']);
            assert.isFalse(combatant.system.seize);
            assert.lengthOf(combat.system.history, 0);
        });

        it('warns a player without Edge, and asks the GM only when there is some', async () => {
            const { combatants: [combatant] } = await startCombat(10);
            const requests: string[] = [];
            const emitForGM = SocketMessage.emitForGM;
            SocketMessage.emitForGM = (type: string) => { requests.push(type); };

            try {
                Object.defineProperty(game.user, 'isGM', { value: false, configurable: true });
                await combatant.toggleSeizeInitiative();
                assert.lengthOf(requests, 1);
                delete (game.user as any).isGM;

                await combatant.actor!.update({ system: { attributes: { edge: { uses: 0 } } } });
                Object.defineProperty(game.user, 'isGM', { value: false, configurable: true });
                const warnings = await collectWarnings(() => combatant.toggleSeizeInitiative());
                assert.deepEqual(warnings, ['SR5.MissingRessource.Edge']);
                assert.lengthOf(requests, 1);
            } finally {
                delete (game.user as any).isGM;
                SocketMessage.emitForGM = emitForGM;
            }
        });

        it('can still be undone after spending the last Edge on it', async () => {
            const { combatants: [combatant] } = await startCombat(10);
            await combatant.actor!.update({ system: { attributes: { edge: { uses: 1 } } } });

            await combatant.toggleSeizeInitiative();
            assert.strictEqual(edgeUses(combatant), 0);

            await combatant.toggleSeizeInitiative();
            assert.isFalse(combatant.system.seize);
            assert.strictEqual(edgeUses(combatant), 1);
        });

        it('gives the Edge back when the GM goes back past it', async () => {
            const { combat, combatants: [combatant] } = await startCombat(10);
            await combatant.toggleSeizeInitiative();

            await combat.previousTurn();

            assert.isFalse(combatant.system.seize);
            assert.strictEqual(edgeUses(combatant), 3);
        });

        it('keeps the Edge spent when the GM goes back to a moment after it', async () => {
            const { combat, combatants: [combatant] } = await startCombat(20, 10);
            await combatant.toggleSeizeInitiative();
            await combat.nextTurn();

            await combat.previousTurn();

            assert.isTrue(combatant.system.seize);
            assert.strictEqual(edgeUses(combatant), 2);
        });

        it('gives back only the Edge spent since the moment the GM goes back to', async () => {
            const { combat, combatants: [combatant] } = await startCombat(10);
            await combatant.toggleSeizeInitiative();
            await combat.nextRound();
            assert.isFalse(combatant.system.seize);
            await combatant.toggleSeizeInitiative();
            assert.strictEqual(edgeUses(combatant), 1);

            await combat.previousRound();

            assert.isTrue(combatant.system.seize);
            assert.strictEqual(edgeUses(combatant), 2);
        });

        it('takes the Edge again when the GM goes back past undoing it', async () => {
            const { combat, combatants: [combatant] } = await startCombat(10);
            await combatant.toggleSeizeInitiative();
            await combatant.toggleSeizeInitiative();
            assert.strictEqual(edgeUses(combatant), 3);

            await combat.previousTurn();

            assert.isTrue(combatant.system.seize);
            assert.strictEqual(edgeUses(combatant), 2);
        });
    });

    describe('Going back to an earlier turn', () => {
        it("doesn't bring back a removed combatant", async () => {
            const { combat, combatants: [first, second, third, fourth] } = await startCombat(20, 15, 10, 5);
            await combat.nextTurn();
            await combat.nextTurn();
            await combat.nextTurn();
            assert.strictEqual(combat.combatant?.id, fourth.id);

            await first.delete();
            await combat.previousTurn();

            assert.sameMembers(combat.combatants.map(({ id }) => id), [second.id, third.id, fourth.id]);
            assert.strictEqual(combat.combatant?.id, third.id);
        });

        it('stays in the same Combat Turn when the last combatant was removed on their turn', async () => {
            const { combat, combatants: [first, second] } = await startCombat(20, 15);
            await combat.nextTurn();
            await combat.nextTurn();
            assert.strictEqual(combat.pass, 2);

            await second.delete();
            await combat.previousTurn();

            assert.strictEqual(combat.round, 1);
            assert.strictEqual(combat.pass, 1);
            assert.strictEqual(combat.combatant?.id, first.id);
        });

        it('brings back the entries that mark a pass', async () => {
            const { combat } = await startCombat(20, 15);
            await combat.nextPass();
            const pads = () => combat.combatants.filter(({ system }) => system.pad).length;
            assert.strictEqual(pads(), 2);

            await combat.nextRound();
            assert.strictEqual(pads(), 0);

            await combat.previousTurn();
            assert.strictEqual(combat.pass, 2);
            assert.strictEqual(pads(), 2);
        });
    });

    describe('Events that end effects', () => {
        /** The events sent to the effect registry while a callback runs. */
        const recordEvents = async (callback: () => Promise<unknown>) => {
            const { registry } = foundry.documents.ActiveEffect;
            const refresh = registry.refresh.bind(registry);
            const events: string[] = [];
            registry.refresh = async (event: string, eventContext: any) => { events.push(event); return refresh(event, eventContext); };
            try {
                await callback();
            } finally {
                registry.refresh = refresh;
            }
            return events;
        };

        it('starts an action phase when moving forward, not when going back', async function () {
            if (!game.user?.isActiveGM) { this.skip(); return; }
            const { combat } = await startCombat(20, 15);

            assert.include(await recordEvents(() => combat.nextTurn()), 'sr5ActionPhaseStart');
            assert.notInclude(await recordEvents(() => combat.previousTurn()), 'sr5ActionPhaseStart');
        });

        it('ends the action phase when the GM skips to the next pass or Combat Turn', async () => {
            const { combat } = await startCombat(20, 15);

            assert.include(await recordEvents(() => combat.nextPass()), 'sr5ActionPhaseEnd');
            assert.include(await recordEvents(() => combat.nextRound()), 'sr5ActionPhaseEnd');
        });
    });

    it("doesn't change an initiative score without a combat", async () => {
        const actor = await factory.createActor({ type: 'character' });
        Object.defineProperty(game, 'combat', { value: null, configurable: true });

        try {
            await actor.changeCombatInitiative(-5);
        } finally {
            delete (game as any).combat;
        }
    });
};
