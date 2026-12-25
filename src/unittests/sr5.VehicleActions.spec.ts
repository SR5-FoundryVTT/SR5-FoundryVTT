import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import type { SR5Actor } from '@/module/actor/SR5Actor';
import { TestCreator } from '@/module/tests/TestCreator';
import { RiggerTestFactory, rollOpposed, setHits, testOptions, vehicleAction } from './RiggerTestFactory';

export const shadowrunVehicleActions = (context: QuenchBatchContext) => {
    const { describe, it, after } = context;
    const assert: Chai.AssertStatic = context.assert;
    const factory = new RiggerTestFactory();

    after(async () => { await factory.destroy(); });

    // Outcomes are applied after a test is over.
    const settle = () => new Promise(resolve => { setTimeout(resolve, 300); });

    const sensorLocks = (actor: SR5Actor) => actor.effects.filter(effect => effect.statuses.has('sr5sensorLock'));

    describe('A stunt', () => {
        const stunts = [
            'Bootlegger Turn', 'Clear the Way', 'Crazy Ivan', 'Drifting', 'Falling Leaf', 'Leaf on the Wind', 'Like a Glove',
            'Pickup', 'Shake Things Up a Bit', 'Strafing Run',
        ];

        for (const stunt of stunts) {
            it(`like ${stunt} is as hard as the terrain`, async () => {
                const drone = await factory.createDrone({ system: { terrain: 'tight' } });

                const test = (await TestCreator.fromItem(await vehicleAction(stunt), drone, testOptions))!;
                await test.execute();

                assert.equal(test.threshold.value, 4);
                assert.equal(test.pool.value, 3);
            });
        }
    });

    describe('Active Sensor Targeting', () => {
        it('locks nobody before the target has rolled its defense', async () => {
            const attacker = await factory.createDrone();
            const target = await factory.createDrone();
            const scene = await factory.createScene({});
            const [token] = await scene.createEmbeddedDocuments('Token', [
                { name: 'Target', actorId: target.id, actorLink: false },
            ]) as TokenDocument[];

            const test = (await TestCreator.fromItem(await vehicleAction('Active Sensor Targeting'), attacker, testOptions))!;
            test.targets = [token];
            setHits(test, 2);
            await test.execute();
            await settle();

            assert.isEmpty(sensorLocks(token.actor as SR5Actor));
        });

        it('locks a target that loses, with the net hits', async () => {
            const attacker = await factory.createDrone();
            const target = await factory.createDrone();

            await rollOpposed(await vehicleAction('Active Sensor Targeting'), attacker, target, { hits: 3, defenseHits: 1 });

            const [lock] = sensorLocks(target);
            assert.equal(lock?.getFlag('shadowrun5e', 'netHits'), 2);
        });

        it('locks nobody when the target wins', async () => {
            const attacker = await factory.createDrone();
            const target = await factory.createDrone();

            await rollOpposed(await vehicleAction('Active Sensor Targeting'), attacker, target, { hits: 1, defenseHits: 3 });
            await settle();

            assert.isEmpty(sensorLocks(target));
        });
    });

    describe('Cut Off', () => {
        it('breaks no sensor lock', async () => {
            const attacker = await factory.createDrone();
            const target = await factory.createDrone();
            await rollOpposed(await vehicleAction('Active Sensor Targeting'), attacker, target, { hits: 3, defenseHits: 1 });

            await rollOpposed(await vehicleAction('Cut Off'), target, attacker, { hits: 3, defenseHits: 1 });
            await settle();

            assert.lengthOf(sensorLocks(target), 1);
        });
    });

    describe('Actions with a similar name', () => {
        const createAction = (owner: Actor.Stored, name: string) => factory.createItem({
            type: 'action',
            name,
            system: { action: { test: 'SuccessTest', type: 'complex', opposed: { test: 'OpposedVehicleTest' } } },
        } as Item.CreateData<'action'> & { type: 'action' }, { parent: owner } as Item.ConstructionContext);

        it('do no ramming damage', async () => {
            const attacker = await factory.createDrone();
            const target = await factory.createDrone();

            await rollOpposed(await createAction(attacker, 'Programming'), attacker, target, { hits: 4, defenseHits: 0 });
            await settle();

            assert.equal(target.system.track.physical.value, 0);
        });

        it('lock no sensors', async () => {
            const attacker = await factory.createDrone();
            const target = await factory.createDrone();

            await rollOpposed(await createAction(attacker, 'Reactive Sensors'), attacker, target, { hits: 4, defenseHits: 0 });
            await settle();

            assert.isEmpty(sensorLocks(target));
        });
    });
};
