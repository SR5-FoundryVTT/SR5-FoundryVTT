import { TestCreator } from "@/module/tests/TestCreator";
import { SR5TestFactory } from "./utils";
import { QuenchBatchContext } from "@ethaks/fvtt-quench";
import { SR5 } from '@/module/config';
import { DataDefaults } from '@/module/data/DataDefaults';

export const shadowrunRiggerTesting = (context: QuenchBatchContext) => {
    const factory = new SR5TestFactory();
    const { describe, it, after } = context;
    const assert: Chai.AssertStatic = context.assert;

    after(async function () {
        // Deleting the actors of this batch takes longer than a single test.
        this.timeout(30000);
        await factory.destroy();
    });

    const testOptions = { showDialog: false, showMessage: false };

    const createDriver = async () => {
        const actor = await factory.createActor({ type: 'character',
            system: {
                attributes: {
                    intuition: { base: 5, },
                    reaction: { base: 3, },
                    agility: { base: 3, },
                    logic: { base: 5, }
                },
                skills: {
                    active: {
                        gunnery: { base: 5, attribute: 'agility' },
                        pilot_ground_craft: { base: 5, attribute: 'reaction' },
                        perception: { base: 4, attribute: 'intuition' },
                        sneaking: { base: 4, attribute: 'agility' }
                    }
                },
                matrix: {
                    hot_sim: true,
                    vr: true,
                    running_silent: false,
                },
                values: {
                    control_rig_rating: { base: 3 },
                }
            }
        });

        const gunnery = actor.items.get(actor.system.skills.active.gunnery?.id);
        await gunnery?.update({ system: { skill: { rating: 5 }}});
        const pilot_ground_craft = actor.items.get(actor.system.skills.active.pilot_ground_craft?.id);
        await pilot_ground_craft?.update({ system: { skill: { rating: 5 }} });
        const perception = actor.items.get(actor.system.skills.active.perception?.id);
        await perception?.update({ system: { skill: { rating: 4 }} });
        const sneaking = actor.items.get(actor.system.skills.active.sneaking?.id);
        await sneaking?.update({ system: { skill: { rating: 4 }} });
        
        return actor;
    }

    const createVehicle = async () => {
        return await factory.createActor({ type: 'vehicle',
            system: {
                controlMode: 'rigger',
                vehicleType: 'ground',
                vehicle_stats: {
                    handling: { base: 3 },
                    speed: { base: 3 },
                    sensor: {base: 4}
                }
            }
        });
    }

    describe('Rigger Testing', () => {
        it('Builds handling click-roll action as Reaction + related Pilot with handling limit', async () => {
            const vehicle = await createVehicle();
            const driver = await createDriver();
            await vehicle.addVehicleDriver(driver.uuid);

            const action = vehicle.vehiclePilotActionData('handling');
            assert.notEqual(action, undefined);
            assert.equal(action!.attribute, 'reaction');
            assert.equal(action!.skill, vehicle.getVehicleTypeSkillName());
            assert.equal(action!.limit.attribute, 'handling');

            const test = await TestCreator.fromAction(action!, vehicle, testOptions);
            assert.notEqual(test, undefined);
            await test!.execute();

            // Reaction + pilot + 1 for hot-sim while jumped in (SR5 p. 266) + control rig.
            assert.equal(test!.pool.value, 12);
            // handling limit + control rig
            assert.equal(test!.limit.value, 6);
        });

        it('Builds speed click-roll action as Reaction + related Pilot with speed limit', async () => {
            const vehicle = await createVehicle();
            const driver = await createDriver();
            await vehicle.addVehicleDriver(driver.uuid);

            const action = vehicle.vehiclePilotActionData('speed');
            assert.notEqual(action, undefined);
            assert.equal(action!.attribute, 'reaction');
            assert.equal(action!.skill, vehicle.getVehicleTypeSkillName());
            assert.equal(action!.limit.attribute, 'speed');

            const test = await TestCreator.fromAction(action!, vehicle, testOptions);
            assert.notEqual(test, undefined);
            await test!.execute();

            // speed limit + control rig
            assert.equal(test!.limit.value, 6);
        });

        it('Jump into a Vehicle and Perform Driving Test', async () => {
            const vehicle = await createVehicle();
            const driver = await createDriver();
            await vehicle.addVehicleDriver(driver.uuid);

            const test = await TestCreator.fromPackAction(SR5.packNames.GeneralActionsPack, 'drone_pilot_vehicle', vehicle, testOptions);
            assert.notEqual(test, undefined);
            await test!.execute();
            // dicepool should be Reaction + Pilot + Hot Sim + Control Rig
            assert.equal(test!.pool.value, 12);
            // limit should be Control Rig + Handling/Speed
            assert.equal(test!.limit.value, 6);
        });

        it('Jump into a Vehicle and Perform Drone Perception', async () => {
            const vehicle = await createVehicle();
            const driver = await createDriver();
            await vehicle.addVehicleDriver(driver.uuid);

            const test = await TestCreator.fromPackAction(SR5.packNames.GeneralActionsPack, 'drone_perception', vehicle, testOptions);
            assert.notEqual(test, undefined);
            await test!.execute();
            // dicepool should be Intuition + Pilot + Hot Sim + Control Rig
            // SR5 p. 266: Sensor Tests are Vehicle actions, which get +1 in hot-sim.
            assert.equal(test!.pool.value, 13);
            // limit should be Sensor + Control Rig
            assert.equal(test!.limit.value, 7);
        });

        it('Applies vehicle hurt penalty to handling limits during rolls only', async () => {
            const vehicle = await createVehicle();
            const driver = await createDriver();
            await vehicle.addVehicleDriver(driver.uuid);

            await vehicle.update({
                system: {
                    environment: 'handling',
                    track: { physical: { value: 3 } }
                }
            });

            // Sheet values remain unchanged.
            assert.equal(vehicle.system.vehicle_stats.handling.value, 3);

            const test = await TestCreator.fromPackAction(SR5.packNames.GeneralActionsPack, 'drone_pilot_vehicle', vehicle, testOptions);
            assert.notEqual(test, undefined);
            await test!.execute();

            // pool should not receive vehicle hurt directly
            assert.equal(test!.pool.value, 12);
            // handling limit (3) + control rig (3) + hurt (-1)
            assert.equal(test!.limit.value, 5);
        });

        it('Does not apply vehicle hurt penalty to non-handling limits', async () => {
            const vehicle = await createVehicle();
            const driver = await createDriver();
            await vehicle.addVehicleDriver(driver.uuid);

            await vehicle.update({ system: { track: { physical: { value: 6 } } } });

            const test = await TestCreator.fromPackAction(SR5.packNames.GeneralActionsPack, 'drone_perception', vehicle, testOptions);
            assert.notEqual(test, undefined);
            await test!.execute();

            // sensor limit + control rig, unaffected by hurt
            assert.equal(test!.limit.value, 7);
        });

        it('Does not apply damaged-vehicle penalty to speed-based pilot click rolls', async () => {
            const vehicle = await createVehicle();
            const driver = await createDriver();
            await vehicle.addVehicleDriver(driver.uuid);

            await vehicle.update({ system: { track: { physical: { value: 6 } } } });

            const action = vehicle.vehiclePilotActionData('speed');
            assert.notEqual(action, undefined);

            const test = await TestCreator.fromAction(action!, vehicle, testOptions);
            assert.notEqual(test, undefined);
            await test!.execute();

            // speed limit + control rig, unaffected by vehicle damaged handling penalty
            assert.equal(test!.limit.value, 6);
        });

        /** A vehicle with its driver, in the given control mode. */
        const createDrivenVehicle = async (controlMode: 'manual' | 'remote' | 'rigger', hotSim = true) => {
            const vehicle = await createVehicle();
            const driver = await createDriver();
            await driver.update({ system: { matrix: { hot_sim: hotSim } } });
            await vehicle.addVehicleDriver(driver.uuid);
            await vehicle.update({ system: { controlMode } });
            return vehicle;
        };

        const runAction = async (vehicle: Awaited<ReturnType<typeof createVehicle>>, data: Record<string, unknown>) => {
            const test = await TestCreator.fromAction(DataDefaults.createData('action_roll', data), vehicle, testOptions);
            await test!.execute();
            return test!;
        };

        it('Keeps Reaction for a driver in remote or rigger control', async function () {
            this.timeout(20000);
            // Vehicle Tests use Reaction (SR5 p. 199), as does the driver's defense (SR5 p. 205).
            for (const [controlMode, pilotPool] of [['remote', 8], ['rigger', 12]] as const) {
                const vehicle = await createDrivenVehicle(controlMode);

                const pilot = await runAction(vehicle, vehicle.vehiclePilotActionData('handling')!);
                assert.equal(pilot.data.action.attribute, 'reaction', controlMode);
                assert.equal(pilot.pool.value, pilotPool, controlMode);

                const defense = await runAction(vehicle, { test: 'SuccessTest', attribute: 'reaction', attribute2: 'intuition' });
                assert.equal(defense.data.action.attribute, 'reaction', controlMode);
                assert.equal(defense.pool.value, 8, controlMode);
            }
        });

        it('Uses Logic instead of Agility for a driver in remote control', async () => {
            // Remote operated weapons are fired using Gunnery + Logic (SR5 p. 183).
            const vehicle = await createDrivenVehicle('remote');
            const test = await runAction(vehicle, { test: 'SuccessTest', attribute: 'agility', skill: 'gunnery' });
            assert.equal(test.data.action.attribute, 'logic');
        });

        it('Gives no hot-sim die to a jumped-in rigger in cold-sim', async () => {
            const vehicle = await createDrivenVehicle('rigger', false);
            const test = await runAction(vehicle, vehicle.vehiclePilotActionData('handling')!);
            assert.equal(test.pool.value, 11);
        });

        it('Rolls Stealth for drone infiltration in manual, remote and rigger control', async function () {
            this.timeout(20000);
            for (const controlMode of ['manual', 'remote', 'rigger'] as const) {
                const vehicle = await createDrivenVehicle(controlMode);
                const test = await TestCreator.fromPackAction(SR5.packNames.GeneralActionsPack, 'drone_infiltration', vehicle, testOptions);
                await test!.execute();
                assert.equal(test!.data.action.skill, 'sneaking', controlMode);
            }
        });
    });
};
