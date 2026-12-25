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

    describe('A control rig while jumped in', () => {
        it('adds its rating to the dice of piloting and gunnery', async () => {
            const vehicle = await createDriven('rigger');
            const weapon = await factory.createItem({
                type: 'weapon',
                name: 'Machine Gun',
                system: { category: 'range', action: { skill: 'gunnery', attribute: 'agility' } },
            } as Item.CreateData<'weapon'> & { type: 'weapon' }, { parent: vehicle } as Item.ConstructionContext);

            const piloting = await roll(vehicle, 'drone_pilot_vehicle');
            const gunnery = (await TestCreator.fromItem(weapon, vehicle, testOptions))!;
            await gunnery._prepareExecution();

            assert.include(piloting.pool.changes.map(change => change.value), 2);
            // Gunnery 4, Logic 5 and the rating.
            assert.equal(gunnery.pool.value, 11);
        });

        it('adds no dice to perception and sneaking', async () => {
            const vehicle = await createDriven('rigger');

            const perception = await roll(vehicle, 'drone_perception');
            const infiltration = await roll(vehicle, 'drone_infiltration');

            // Both roll the skill of 4 and Intuition 5.
            assert.equal(perception.pool.value, 9);
            assert.equal(infiltration.pool.value, 9);
        });

        it('adds its rating to the Sensor limit', async () => {
            const test = await roll(await createDriven('rigger'), 'drone_perception');

            assert.equal(test.limit.value, 5);
        });

        it('lowers the threshold of a vehicle test by its rating', async () => {
            const test = await roll(await createDriven('rigger'), 'drone_pilot_vehicle', { threshold: 4 });

            assert.equal(test.threshold.value, 2);
        });

        it('leaves at least a threshold of 1', async () => {
            const test = await roll(await createDriven('rigger'), 'drone_pilot_vehicle', { threshold: 2 });

            assert.equal(test.threshold.value, 1);
        });

        it('gives no threshold to a vehicle test without one', async () => {
            const test = await roll(await createDriven('rigger'), 'drone_pilot_vehicle');

            assert.equal(test.threshold.value, 0);
        });

        it('leaves the threshold of a perception test alone', async () => {
            const test = await roll(await createDriven('rigger'), 'drone_perception', { threshold: 4 });

            assert.equal(test.threshold.value, 4);
        });

        it('leaves the hits of an opponent alone', async () => {
            const attacker = await factory.createDrone();
            const defense = await rollAgainst(await vehicleAction('Cut Off'), attacker, await createDriven('rigger'));

            assert.equal(defense.threshold.value, 3);
        });

        it('does nothing for a vehicle under remote control', async () => {
            const test = await roll(await createDriven('remote'), 'drone_pilot_vehicle', { threshold: 4 });

            assert.equal(test.threshold.value, 4);
        });
    });

    describe('The Handling limit', () => {
        it('is 2 higher in virtual reality, on top of the control rig', async () => {
            const test = await roll(await createDriven('rigger'), 'drone_pilot_vehicle');

            assert.equal(test.limit.value, 7);
        });

        it('is 2 higher for remote control in virtual reality', async () => {
            const test = await roll(await createDriven('remote', { vr: true }), 'drone_pilot_vehicle');

            assert.equal(test.limit.value, 5);
        });

        it('is 1 higher for remote control in augmented reality', async () => {
            const test = await roll(await createDriven('remote', { vr: false }), 'drone_pilot_vehicle');

            assert.equal(test.limit.value, 4);
        });

        it('stays the same at the wheel and on autopilot', async () => {
            const manual = await roll(await createDriven('manual'), 'drone_pilot_vehicle');
            const autopilot = await roll(await factory.createDrone(), 'drone_pilot_vehicle');

            assert.equal(manual.limit.value, 3);
            assert.equal(autopilot.limit.value, 3);
        });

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

    describe('Difficult terrain', () => {
        it('raises the threshold of a vehicle test', async () => {
            const vehicle = await factory.createDrone({ system: { terrain: 'restricted' } });

            const test = await roll(vehicle, 'drone_pilot_vehicle', { threshold: 1 });

            assert.equal(test.threshold.value, 3);
        });

        it('is easier with a control rig', async () => {
            const test = await roll(await createDriven('rigger', { terrain: 'tight' }), 'drone_pilot_vehicle');

            // Tight terrain is 4, the control rig has a rating of 2.
            assert.equal(test.threshold.value, 2);
        });

        it('leaves the threshold of a perception test alone', async () => {
            const vehicle = await factory.createDrone({ system: { terrain: 'tight' } });

            const test = await roll(vehicle, 'drone_perception', { threshold: 1 });

            assert.equal(test.threshold.value, 1);
        });

        it('changes nothing between two vehicles', async () => {
            const attacker = await factory.createDrone({ system: { terrain: 'tight' } });
            const defender = await factory.createDrone({ system: { terrain: 'tight' } });
            const test = (await TestCreator.fromItem(await vehicleAction('Cut Off'), attacker, testOptions))!;
            setHits(test, 3);
            await test.execute();

            const defense = await (await opposingTest(test, defender)).execute();

            assert.equal(test.threshold.value, 0);
            assert.equal(defense.threshold.value, 3);
        });
    });

    describe('Defending', () => {
        it('uses the limit of the action for both sides', async () => {
            const attacker = await factory.createDrone();
            const defender = await factory.createDrone({
                system: { environment: 'speed', vehicle_stats: { handling: { base: 2 }, speed: { base: 5 } } },
            });

            const defense = await rollAgainst(await vehicleAction('Cut Off'), attacker, defender);

            assert.equal(defense.limit.value, 2);
        });

        it('lets a drone roll Pilot and Evasion against a sensor lock, but not Stealth', async () => {
            const drone = await factory.createDrone();
            await factory.createAutosoft(drone, 'evasion', { rating: 3 });
            await factory.createAutosoft(drone, 'stealth', { rating: 2 });

            const defense = await rollAgainst(await vehicleAction('Active Sensor Targeting'), await factory.createDrone(), drone);

            assert.equal(defense.pool.value, 6);
            assert.equal(defense.limit.value, 3);
        });

        it('lets a drone roll Pilot and Maneuvering against another vehicle, but not Evasion', async () => {
            const drone = await factory.createDrone();
            await factory.createAutosoft(drone, 'evasion', { rating: 3 });
            await factory.createAutosoft(drone, 'maneuvering', { rating: 2 });

            const defense = await rollAgainst(await vehicleAction('Cut Off'), await factory.createDrone(), drone);

            assert.equal(defense.pool.value, 5);
        });

        it('lets a drone roll Pilot and Evasion against an attack, limited by Handling', async () => {
            const attacker = await factory.createDrone();
            const drone = await factory.createDrone();
            await factory.createAutosoft(drone, 'evasion', { rating: 2 });

            const defense = await rollAgainst(await createAttack(attacker), attacker, drone);

            assert.equal(defense.pool.value, 5);
            assert.equal(defense.limit.value, 3);
        });

        it('lets a drone without an autosoft roll only Pilot against an attack', async () => {
            const attacker = await factory.createDrone();

            const defense = await rollAgainst(await createAttack(attacker), attacker, await factory.createDrone());

            assert.equal(defense.pool.value, 3);
        });

        it('lets a driver roll their own attributes against an attack', async () => {
            const attacker = await factory.createDrone();
            const driver = await factory.createRigger({ system: { attributes: { reaction: { base: 5 } } } });
            const vehicle = await factory.createDrone({ system: { controlMode: 'manual', driver: driver.uuid } });

            const defense = await rollAgainst(await createAttack(attacker), attacker, vehicle);

            assert.equal(defense.pool.value, 10);
            assert.equal(defense.limit.value, 0);
        });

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
