import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { SR5Actor } from '@/module/actor/SR5Actor';
import { TeamworkMessageData, TeamworkTest } from '@/module/actor/flows/TeamworkFlow';
import { FLAGS, SYSTEM_NAME } from '@/module/constants';
import { Helpers } from '@/module/helpers';
import { SocketMessage } from '@/module/sockets';
import { SuccessTest } from '@/module/tests/SuccessTest';
import { ActionRollType } from '@/module/types/item/Action';
import { SR5TestFactory } from './utils';

/** Tests for teamwork tests, started from a chat message that collects the results of the assistants. */
export const shadowrunTeamwork = (context: QuenchBatchContext) => {
    const factory = new SR5TestFactory({ skipDefaultSkills: true });
    const { describe, it, after, afterEach } = context;
    const assert: Chai.AssertStatic = context.assert;

    const messages: ChatMessage[] = [];

    afterEach(async () => {
        await ChatMessage.deleteDocuments(messages.splice(0).map(({ id }) => id!));
    });
    after(async () => { await factory.destroy(); });

    /** A character with Tracking 3 and Intuition 4. */
    const createTracker = async (name = '#QUENCH') => {
        const actor = await factory.createActor({ name, type: 'character', system: { attributes: { intuition: { base: 4 } } } });
        await actor.createEmbeddedDocuments('Item', [{
            type: 'skill',
            name: 'Tracking',
            system: { type: 'skill', skill: { category: 'active', attribute: 'intuition', rating: 3 } },
        }]);
        return actor;
    };

    describe('Dice for the leader', () => {
        const leaderAction = async (leader: SR5Actor, teamwork: Partial<TeamworkMessageData>) => {
            let action: ActionRollType | undefined;
            leader.tests = {
                shouldShowDialog: () => false,
                fromAction: (data: ActionRollType) => { action = data; return Promise.resolve(undefined); },
            } as unknown as typeof leader.tests;
            await leader.rollTeamworkTest('tracking', { skill: 'tracking', ...teamwork } as TeamworkMessageData);
            return action!;
        };

        it('are at most the rating of the leader in the skill', async () => {
            const leader = await createTracker();

            const capped = await leaderAction(leader, { additionalDice: 8, additionalLimit: 2 });
            assert.strictEqual(capped.dice_pool_mod[0].value, 3);

            const below = await leaderAction(leader, { additionalDice: 2, additionalLimit: 2 });
            assert.strictEqual(below.dice_pool_mod[0].value, 2);
        });

        it('are none when nobody assists', async () => {
            const action = await leaderAction(await createTracker(), {});
            assert.strictEqual(action.dice_pool_mod[0].value, 0);
        });
    });

    describe('Results of the assistants', () => {
        const createMessage = async () => {
            const message = (await ChatMessage.create({
                content: '<div class="sr5 chat-card teamworktest-card"><div class="sr5-teamwork-participants"></div></div>',
                flags: { [SYSTEM_NAME]: { [FLAGS.Test]: { skill: 'tracking' } } },
            }))!;
            messages.push(message);
            return message;
        };

        const teamworkOf = (message: ChatMessage) => message.getFlag(SYSTEM_NAME, FLAGS.Test) as TeamworkMessageData;

        /** Let an actor assist with a given result. */
        const assist = async (message: ChatMessage, actor: SR5Actor, hits: number, glitched = false) => {
            const chooseActor = Helpers.chooseFromAvailableActors;
            Helpers.chooseFromAvailableActors = () => Promise.resolve(actor as Actor.Stored);
            actor.rollSkill = () => Promise.resolve({
                rolls: [{ total: hits, glitched }],
                data: { values: { netHits: { value: hits } } },
            } as unknown as SuccessTest);
            try {
                await TeamworkTest.addParticipant(message);
            } finally {
                Helpers.chooseFromAvailableActors = chooseActor;
            }
        };

        const waitUntil = async (condition: () => boolean, timeout = 2000) => {
            const started = Date.now();
            while (!condition() && Date.now() - started < timeout) {
                await new Promise(resolve => setTimeout(resolve, 25));
            }
        };

        it('add up on the message', async () => {
            const message = await createMessage();
            const [first, second] = [await createTracker('#QUENCH Lliane'), await createTracker('#QUENCH Sorsha')];

            await assist(message, first, 2);
            await waitUntil(() => message.content.includes('Lliane'));
            await assist(message, second, 1, true);
            await waitUntil(() => message.content.includes('Sorsha'));

            assert.strictEqual(teamworkOf(message).additionalDice, 3);
            assert.strictEqual(teamworkOf(message).additionalLimit, 1);
        });
    });
};
