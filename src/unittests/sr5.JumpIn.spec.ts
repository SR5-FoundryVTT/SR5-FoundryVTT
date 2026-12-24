import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { RiggerFlow } from '@/module/flows/RiggerFlow';
import { RiggerTestFactory } from './RiggerTestFactory';

export const shadowrunJumpIn = (context: QuenchBatchContext) => {
    const { describe, it, after } = context;
    const assert: Chai.AssertStatic = context.assert;
    const factory = new RiggerTestFactory();

    after(async () => { await factory.destroy(); });

    describe('Jumping in', () => {
        it('tells nobody else about a missing rigger interface', async () => {
            const rigger = await factory.createRigger({ controlRig: 2 });
            const car = await factory.createDrone({ system: { isDrone: false } });
            const messages = game.messages.size;

            await RiggerFlow.jumpIn(rigger, car);

            assert.equal(car.system.controlMode, 'rigger');
            assert.equal(game.messages.size, messages);
        });
    });
};
