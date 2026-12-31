import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import type { SR5Combat } from '@/module/combat/SR5Combat';
import type { SR5Combatant } from '@/module/combat/SR5Combatant';
import { FLAGS, SYSTEM_NAME } from '@/module/constants';
import { SR5TestFactory } from './utils';

export const shadowrunInitiative = (context: QuenchBatchContext) => {
    const { describe, it, before, after, afterEach } = context;
    const assert: Chai.AssertStatic = context.assert;
    const factory = new SR5TestFactory({ skipDefaultSkills: true });
    const combats: Combat.Stored[] = [];
    let strategy: unknown;
    let randomUniform: typeof CONFIG.Dice.randomUniform;

    before(() => {
        strategy = game.settings.get(SYSTEM_NAME, FLAGS.InitiativeModeUpdateStrategy);
        // Every die shows a 4.
        randomUniform = CONFIG.Dice.randomUniform;
        CONFIG.Dice.randomUniform = () => 0.4;
    });
    afterEach(async () => {
        for (const combat of combats.splice(0)) await combat.delete();
        await factory.destroy();
    });
    after(async () => {
        CONFIG.Dice.randomUniform = randomUniform;
        await game.settings.set(SYSTEM_NAME, FLAGS.InitiativeModeUpdateStrategy, strategy as never);
    });

    const setStrategy = async (value: 'delta_dice' | 'reroll') =>
        game.settings.set(SYSTEM_NAME, FLAGS.InitiativeModeUpdateStrategy, value as never);

    /** Somebody in a combat, with Reaction 4, Intuition 6 and a commlink. */
    const createCombatant = async (edgeLeft = 4) => {
        const actor = await factory.createActor({
            type: 'character',
            system: {
                attributes: { reaction: { base: 4 }, intuition: { base: 6 }, edge: { base: 4, uses: edgeLeft } },
            },
        });
        const combat = await Combat.create({}) as Combat.Stored;
        combats.push(combat);
        const [created] = await combat.createEmbeddedDocuments('Combatant', [{ actorId: actor.id }]);
        const combatant = combat.combatants.get(created.id!) as unknown as SR5Combatant;
        return { actor, combat: combat as unknown as SR5Combat, combatant };
    };

    const rollWithBlitz = async (edgeLeft: number) => {
        const { actor, combat, combatant } = await createCombatant(edgeLeft);
        await actor.update({ system: { initiative: { blitz: true } } });
        await combat.rollInitiative(combatant.id!);
        return { actor, combat, combatant };
    };

    describe('Blitz', () => {
        it('rolls five dice for one Edge, also with all of the Edge left', async () => {
            const { actor, combatant } = await rollWithBlitz(4);

            assert.equal(combatant.initiative, 10 + 5 * 4);
            assert.equal(actor.system.attributes.edge.uses, 3);
            assert.isFalse(actor.system.initiative.blitz);
        });

        it('can use the last point of Edge', async () => {
            const { actor, combatant } = await rollWithBlitz(1);

            assert.equal(combatant.initiative, 30);
            assert.equal(actor.system.attributes.edge.uses, 0);
        });

        it('needs Edge', async () => {
            const { actor, combatant } = await rollWithBlitz(0);

            assert.equal(combatant.initiative, 14);
            assert.equal(actor.system.attributes.edge.uses, 0);
        });

        it('keeps its dice through every change of the initiative mode', async () => {
            await setStrategy('delta_dice');
            const { actor, combatant } = await rollWithBlitz(4);
            const base = () => actor.system.initiative.current.constant.value;

            for (const mode of ['hot_sim', 'meatspace', 'hot_sim', 'meatspace'] as const) {
                await actor.setInitiativeMode(mode);
                assert.equal(combatant.initiative, base() + 20, mode);
            }
        });

        it('keeps its dice when a new mode rolls the initiative again', async () => {
            await setStrategy('reroll');
            const { actor, combatant } = await rollWithBlitz(4);

            await actor.setInitiativeMode('hot_sim');

            assert.equal(combatant.initiative, actor.system.initiative.current.constant.value + 20);
            assert.equal(actor.system.attributes.edge.uses, 3);
        });
    });

    describe('A score typed into the tracker', () => {
        it('only changes by the difference between two modes', async () => {
            await setStrategy('delta_dice');
            const { actor, combatant } = await createCombatant();
            const before = foundry.utils.deepClone(actor.system.initiative.current);
            await combatant.update({ initiative: 14 });

            await actor.setInitiativeMode('hot_sim');

            const after = actor.system.initiative.current;
            const difference = after.constant.value - before.constant.value + (after.dice.value - before.dice.value) * 4;
            assert.equal(combatant.initiative, 14 + difference);
        });
    });
};
