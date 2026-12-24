import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { SR5 } from '@/module/config';
import type { SR5Actor } from '@/module/actor/SR5Actor';
import { TestCreator } from '@/module/tests/TestCreator';
import { opposingTest, RiggerTestFactory, setHits, testOptions, vehicleAction } from './RiggerTestFactory';

export const shadowrunVehicleTests = (context: QuenchBatchContext) => {
    const { describe, it, afterEach } = context;
    const assert: Chai.AssertStatic = context.assert;
    const factory = new RiggerTestFactory();

    afterEach(async () => { await factory.destroy(); });

    type VehicleSystem = NonNullable<Parameters<typeof factory.createDrone>[0]>['system'];

    const createDriver = (vr: boolean) => factory.createRigger({
        controlRig: 2,
        skills: { gunnery: 4, perception: 4, pilot_ground_craft: 4, sneaking: 4 },
        system: { matrix: { vr, hot_sim: false } },
    });

    const createDriven = async (controlMode: 'manual' | 'remote' | 'rigger', { vr = true, ...system }: { vr?: boolean } & VehicleSystem = {}) => {
        const driver = await createDriver(vr);
        return factory.createDrone({ system: { ...system, controlMode, driver: driver.uuid } });
    };

    /** Roll one of the vehicle actions of the general action pack. */
    const roll = async (vehicle: SR5Actor, name: string, { threshold = 0 } = {}) => {
        const test = (await TestCreator.fromPackAction(SR5.packNames.GeneralActionsPack, name, vehicle, testOptions))!;
        test.data.threshold.base = threshold;
        return test.execute();
    };

    /** Let a vehicle roll against an action that scored some hits. */
    const rollAgainst = async (action: Item.Implementation, attacker: SR5Actor, defender: SR5Actor, hits = 3) => {
        const test = (await TestCreator.fromItem(action, attacker, testOptions))!;
        setHits(test, hits);
        await test.execute();
        return (await opposingTest(test, defender)).execute();
    };

    const createAttack = (owner: Actor.Stored) => factory.createItem({
        type: 'action',
        name: 'Attack',
        system: {
            action: {
                test: 'SuccessTest',
                type: 'complex',
                damage: { base: 20, type: { base: 'physical' } },
                opposed: { test: 'PhysicalDefenseTest', resist: { test: 'PhysicalResistTest' } },
            },
        },
    } as Item.CreateData<'action'> & { type: 'action' }, { parent: owner } as Item.ConstructionContext);

    describe('The Handling limit', () => {
        it('is lowered by the damage of the vehicle, however often the test is recalculated', async () => {
            const drone = await factory.createDrone({ system: { track: { physical: { value: 6 } } } });
            const test = await roll(drone, 'drone_pilot_vehicle');

            const limits = [1, 2, 3].map(() => {
                test.prepareBaseValues();
                test.calculateBaseValues();
                return test.limit.value;
            });

            // Handling 3 and two wounds.
            assert.deepEqual(limits, [1, 1, 1]);
        });
    });

    describe('Defending', () => {
        for (const controlMode of ['remote', 'rigger'] as const) {
            it(`resists damage with Body under ${controlMode} control`, async () => {
                const attacker = await factory.createDrone();
                const vehicle = await createDriven(controlMode, {
                    attributes: { body: { base: 8 } }, vehicle_stats: { pilot: { base: 1 } },
                });

                const defense = await rollAgainst(await createAttack(attacker), attacker, vehicle, 20);
                const resist = (await TestCreator.fromOpposedTestResistTest(defense as Parameters<typeof TestCreator.fromOpposedTestResistTest>[0], testOptions))!;

                assert.equal(resist.pool.value, 8);
            });
        }
    });
};
