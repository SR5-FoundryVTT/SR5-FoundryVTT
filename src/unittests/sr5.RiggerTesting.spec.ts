import { TestCreator } from "@/module/tests/TestCreator";
import { SR5TestFactory } from "./utils";
import { QuenchBatchContext } from "@ethaks/fvtt-quench";
import { SR5 } from '@/module/config';
import { RiggerFlow } from '@/module/flows/RiggerFlow';
import { RiggingRules } from '@/module/rules/RiggingRules';
import { VehiclePrep } from '@/module/actor/prep/VehiclePrep';
import { TokenLockHooks } from '@/module/token/TokenLockHooks';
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

        it('Resets previously jumped-in rigger vehicle to autopilot on jump-in while preserving remote and manual modes', async () => {
            const driver = await createDriver();
            const droneA = await factory.createActor({
                type: 'vehicle',
                system: {
                    isDrone: true,
                    controlMode: 'autopilot',
                    vehicleType: 'ground'
                }
            });
            const droneB = await factory.createActor({
                type: 'vehicle',
                system: {
                    isDrone: true,
                    controlMode: 'autopilot',
                    vehicleType: 'air'
                }
            });
            const carManual = await factory.createActor({
                type: 'vehicle',
                system: {
                    isDrone: false,
                    controlMode: 'manual',
                    vehicleType: 'ground'
                }
            });

            await droneA.addVehicleDriver(driver.uuid);
            await droneB.addVehicleDriver(driver.uuid);
            await carManual.addVehicleDriver(driver.uuid);

            // Toggle Drone B to remote (RCC mode)
            await droneB.update({ system: { controlMode: 'remote' } });
            assert.equal(droneB.system.controlMode, 'remote');
            assert.equal(carManual.system.controlMode, 'manual');

            // Jump driver into Drone A
            await RiggerFlow.jumpIn(driver, droneA);
            assert.equal(droneA.system.controlMode, 'rigger');
            // Remote and manual vehicles remain untouched
            assert.equal(droneB.system.controlMode, 'remote');
            assert.equal(carManual.system.controlMode, 'manual');

            // Jump driver into Drone B — Drone A (which was in rigger mode) resets to autopilot
            await RiggerFlow.jumpIn(driver, droneB);
            assert.equal(droneB.system.controlMode, 'rigger');
            assert.equal(droneA.system.controlMode, 'autopilot');
            assert.equal(carManual.system.controlMode, 'manual');

            // Jump out of Drone B
            await RiggerFlow.jumpOut(driver, droneB);
            assert.equal(droneB.system.controlMode, 'autopilot');
        });

        it('Renders character sheet and vehicle sheet inventory tabs without template missing errors', async () => {
            const character = await createDriver();
            const vehicle = await createVehicle();

            const charSheet = character.sheet;
            assert.ok(charSheet);
            await charSheet!.render(true);
            await new Promise(resolve => setTimeout(resolve, 100));
            await charSheet!.close();

            const vehicleSheet = vehicle.sheet;
            assert.ok(vehicleSheet);
            await vehicleSheet!.render(true);
            await new Promise(resolve => setTimeout(resolve, 100));
            await vehicleSheet!.close();
        });

        it('Injects driver rigging attributes and skills via getRollData/getSkill/getAttribute on jumpIn without mutating non-rigging skills', async () => {
            const driver = await createDriver();
            const spellcasting = driver.items.get(driver.system.skills.active.spellcasting?.id);
            await spellcasting?.update({ system: { skill: { rating: 6 } } });
            const sneaking = driver.items.get(driver.system.skills.active.sneaking?.id);
            await sneaking?.update({ system: { skill: { rating: 3 } } });
            const ewar = driver.items.get(driver.system.skills.active.electronic_warfare?.id);
            await ewar?.update({ system: { skill: { rating: 4 } } });

            const vehicle = await factory.createActor({
                type: 'vehicle',
                system: {
                    controlMode: 'autopilot',
                    vehicleType: 'ground',
                    isDrone: true,
                    vehicle_stats: {
                        pilot: { base: 2 },
                        handling: { base: 3 },
                        speed: { base: 3 },
                        sensor: { base: 4 }
                    }
                }
            });

            assert.isUndefined((VehiclePrep as unknown as Record<string, unknown>).prepareJumpedInDriverData);

            // Before jump in
            assert.equal(vehicle.system.controlMode, 'autopilot');
            assert.equal(vehicle.system.vehicle_stats.handling.value, 3);
            assert.equal(vehicle.system.vehicle_stats.speed.value, 3);

            // Jump in
            await RiggerFlow.jumpIn(driver, vehicle);

            assert.equal(vehicle.system.controlMode, 'rigger');
            // No ActiveEffects created on vehicle
            assert.isFalse(vehicle.effects.some(e => e.getFlag('shadowrun5e', 'isJumpedInEffect') === true));
            // Sheet stats remain base, roll limits get control rig bonus
            assert.equal(vehicle.system.vehicle_stats.handling.value, 3);
            assert.equal(vehicle.system.vehicle_stats.speed.value, 3);
            const rollTest = await TestCreator.fromPackAction(SR5.packNames.GeneralActionsPack, 'drone_pilot_vehicle', vehicle, testOptions);
            assert.notEqual(rollTest, undefined);
            await rollTest!.execute();
            assert.equal(rollTest!.limit.value, 6);

            // Driver rigging attributes and skills injected via getRollData / getAttribute / getSkill
            const rollData = vehicle.getRollData();
            assert.equal(rollData.attributes.logic.value, 5);
            assert.equal(rollData.attributes.intuition.value, 5);
            assert.equal(rollData.attributes.reaction.value, 3);
            assert.equal(rollData.attributes.agility.value, 3);
            assert.equal(vehicle.getAttribute('intuition')?.value, 5);
            assert.equal(vehicle.getAttribute('logic')?.value, 5);
            assert.equal(vehicle.getAttribute('reaction')?.value, 3);
            assert.equal(vehicle.getAttribute('agility')?.value, 3);

            assert.equal(vehicle.getSkill('pilot_ground_craft')?.value, 5);
            assert.equal(vehicle.getSkill('gunnery')?.value, 5);
            assert.equal(vehicle.getSkill('perception')?.value, 4);
            assert.equal(vehicle.getSkill('sneaking')?.value, 3);
            assert.equal(vehicle.getSkill('electronic_warfare')?.value, 4);

            // Non-rigging skills (e.g. spellcasting) are NOT copied onto the vehicle
            assert.equal(vehicle.system.skills.active.spellcasting?.value ?? 0, 0);
            assert.isTrue(!vehicle.getSkill('spellcasting') || vehicle.getSkill('spellcasting')?.value === 0);

            // Jump out
            await RiggerFlow.jumpOut(driver, vehicle);

            assert.equal(vehicle.system.controlMode, 'autopilot');
            assert.equal(vehicle.system.vehicle_stats.handling.value, 3);
            assert.equal(vehicle.system.vehicle_stats.speed.value, 3);
            assert.isTrue(!vehicle.getSkill('pilot_ground_craft') || vehicle.getSkill('pilot_ground_craft')?.value === 0);
        });

        it('Copies driver VR initiative only in rigger controlMode and preserves vehicle initiative in remote and manual modes', async () => {
            const driver = await createDriver();
            const vehicle = await factory.createActor({
                type: 'vehicle',
                system: {
                    controlMode: 'autopilot',
                    vehicleType: 'ground',
                    isDrone: true,
                    driver: driver.uuid,
                    vehicle_stats: {
                        pilot: { base: 3 },
                        handling: { base: 3 },
                        speed: { base: 3 },
                        sensor: { base: 4 }
                    }
                }
            });

            const autopilotConstant = vehicle.system.initiative.current.constant.value;
            const autopilotDice = vehicle.system.initiative.current.dice.value;
            assert.equal(autopilotConstant, 6); // Pilot 3 * 2
            assert.equal(autopilotDice, 4);

            // Remote mode keeps vehicle's own initiative
            await vehicle.update({ system: { controlMode: 'remote' } });
            assert.equal(vehicle.system.initiative.current.constant.value, autopilotConstant);
            assert.equal(vehicle.system.initiative.current.dice.value, autopilotDice);
            assert.equal(vehicle.getRollData({ copySystem: true }).initiative.current.constant.value, autopilotConstant);
            assert.equal(vehicle.getRollData({ copySystem: true }).initiative.current.dice.value, autopilotDice);

            // Manual mode keeps vehicle's own initiative
            await vehicle.update({ system: { controlMode: 'manual' } });
            assert.equal(vehicle.system.initiative.current.constant.value, autopilotConstant);
            assert.equal(vehicle.system.initiative.current.dice.value, autopilotDice);
            assert.equal(vehicle.getRollData({ copySystem: true }).initiative.current.constant.value, autopilotConstant);
            assert.equal(vehicle.getRollData({ copySystem: true }).initiative.current.dice.value, autopilotDice);

            // Rigger mode injects driver's Matrix VR initiative into rollData while vehicle.system keeps its Pilot initiative
            await vehicle.update({ system: { controlMode: 'rigger' } });
            const driverMatrixInit = driver.system.initiative.matrix;
            assert.equal(vehicle.system.initiative.current.constant.value, autopilotConstant);
            assert.equal(vehicle.system.initiative.current.dice.value, autopilotDice);
            const riggerRollInit = vehicle.getRollData({ copySystem: true }).initiative.current;
            assert.equal(riggerRollInit.constant.value, driverMatrixInit.constant.value);
            assert.equal(riggerRollInit.dice.value, driverMatrixInit.dice.value);
        });

        it('Calculates ramming damage multiplier and DV according to SR5 CRB p. 203 speed brackets', () => {
            assert.equal(RiggingRules.calculateRammingMultiplier(10), 0.5);
            assert.equal(RiggingRules.calculateRammingMultiplier(50), 1);
            assert.equal(RiggingRules.calculateRammingMultiplier(200), 2);
            assert.equal(RiggingRules.calculateRammingMultiplier(250), 3);
            assert.equal(RiggingRules.calculateRammingMultiplier(400), 5);
            assert.equal(RiggingRules.calculateRammingMultiplier(600), 10);

            assert.equal(RiggingRules.calculateRammingDV(10, 50, 2), 12);
            assert.equal(RiggingRules.calculateRammingDV(10, 200, 0), 20);
        });

        it('Detects rigger interface modification items via system.mod_vehicle.is_rigger_interface', async () => {
            const vehicle = await createVehicle();
            await vehicle.createEmbeddedDocuments('Item', [
                {
                    name: 'Rigger Interface',
                    type: 'modification',
                    system: {
                        type: 'vehicle',
                        mod_vehicle: { is_rigger_interface: true }
                    }
                },
                {
                    name: 'Armor Plating',
                    type: 'modification',
                    system: {
                        type: 'vehicle',
                        mod_vehicle: { is_rigger_interface: false }
                    }
                }
            ]);
            const riggerMod = vehicle.items.getName('Rigger Interface')!;
            const normalMod = vehicle.items.getName('Armor Plating')!;

            assert.isTrue(RiggerFlow.isRiggerInterfaceItem(riggerMod));
            assert.isFalse(RiggerFlow.isRiggerInterfaceItem(normalMod));
            assert.isTrue(RiggerFlow.hasRiggerInterface(vehicle));
        });

        it('Supports jumping out directly into a specified targetMode such as remote', async () => {
            const driver = await createDriver();
            const vehicle = await factory.createActor({
                type: 'vehicle',
                system: {
                    isDrone: true,
                    controlMode: 'autopilot',
                    vehicleType: 'ground'
                }
            });

            await RiggerFlow.jumpIn(driver, vehicle);
            assert.equal(vehicle.system.controlMode, 'rigger');

            await RiggerFlow.jumpOut(driver, vehicle, { targetMode: 'remote' });
            assert.equal(vehicle.system.controlMode, 'remote');
        });

        it('Blocks jumped-in rigger token movement via onPreMoveToken_LockJumpedInRigger without setting tokenDoc.locked', async () => {
            const driver = await createDriver();
            const vehicle = await createVehicle();

            await RiggerFlow.jumpIn(driver, vehicle);

            const mockTokenDoc = {
                actor: driver,
                locked: false
            } as unknown as TokenDocument;

            assert.isFalse(mockTokenDoc.locked);
            const moveAllowed = TokenLockHooks.onPreMoveToken_LockJumpedInRigger(
                mockTokenDoc,
                { constrainOptions: { ignoreWalls: false, ignoreCost: false } } as unknown as TokenDocument.MovementOperation
            );
            assert.strictEqual(moveAllowed, false);
            assert.isFalse(mockTokenDoc.locked);

            await RiggerFlow.jumpOut(driver, vehicle);
            const moveAfterJumpOut = TokenLockHooks.onPreMoveToken_LockJumpedInRigger(
                mockTokenDoc,
                { constrainOptions: { ignoreWalls: false, ignoreCost: false } } as unknown as TokenDocument.MovementOperation
            );
            assert.isUndefined(moveAfterJumpOut);
        });

        it('Identifies rigger interface modifications via source ID and canonical English names', () => {
            assert.isTrue(RiggingRules.isRiggerInterfaceSourceId('354bd92f-dafc-42a4-979c-e3631be6cf45'));
            assert.isTrue(RiggingRules.isRiggerInterfaceSourceId('F62C6AC8-66CF-4606-893C-76386AFD0F9B'));
            assert.isFalse(RiggingRules.isRiggerInterfaceSourceId('00000000-0000-0000-0000-000000000000'));

            assert.isTrue(RiggingRules.isRiggerInterfaceModName('Rigger Interface'));
            assert.isTrue(RiggingRules.isRiggerInterfaceModName('  rigger adaptation  '));
            assert.isTrue(RiggingRules.isRiggerInterfaceModName('Rigger Adaptation (2050)'));
            assert.isFalse(RiggingRules.isRiggerInterfaceModName('Armor Plating'));
            assert.isFalse(RiggingRules.isRiggerInterfaceModName(''));
            assert.isFalse(RiggingRules.isRiggerInterfaceModName(null));
            assert.isFalse(RiggingRules.isRiggerInterfaceModName(undefined));

            assert.isTrue(RiggingRules.isRiggerInterfaceImport({
                sourceId: '354bd92f-dafc-42a4-979c-e3631be6cf45',
                englishName: 'Different Language Name',
                fallbackName: 'リガーインターフェース',
            }));
            assert.isTrue(RiggingRules.isRiggerInterfaceImport({
                englishName: 'Rigger Interface',
                fallbackName: 'Rigger-Interface',
            }));
            assert.isFalse(RiggingRules.isRiggerInterfaceImport({
                englishName: 'Armor Plating',
                fallbackName: 'Rigger Interface',
            }));
        });

        it('Resolves opposed actor actions for vehicles and characters in rigging and sensorLock variants', async () => {
            const character = await createDriver();
            const autopilotVehicle = await factory.createActor({
                type: 'vehicle',
                system: { controlMode: 'autopilot', vehicleType: 'ground', environment: 'handling' }
            });
            const riggerVehicle = await factory.createActor({
                type: 'vehicle',
                system: { controlMode: 'rigger', vehicleType: 'air', environment: 'handling' }
            });

            // Vehicle in autopilot vs rigger for vehicle variant
            assert.deepEqual(RiggingRules.resolveOpposedActorAction(autopilotVehicle, 'vehicle'), {
                attribute: 'pilot',
                attribute2: '',
                skill: 'pilot_ground_craft',
                limit: { attribute: 'handling' }
            });
            assert.deepEqual(RiggingRules.resolveOpposedActorAction(riggerVehicle, 'vehicle', { limitAttribute: 'speed' }), {
                attribute: 'reaction',
                attribute2: '',
                skill: 'pilot_aircraft',
                limit: { attribute: 'speed' }
            });

            // Vehicle sensorLock variant
            assert.deepEqual(RiggingRules.resolveOpposedActorAction(autopilotVehicle, 'sensorLock'), {
                attribute: 'pilot',
                attribute2: '',
                skill: 'sneaking',
                limit: { attribute: 'handling' }
            });

            // Character sensorLock, explicit opposedSkill/opposedAttribute, and default defense
            assert.deepEqual(RiggingRules.resolveOpposedActorAction(character, 'sensorLock'), {
                attribute: 'agility',
                attribute2: '',
                skill: 'sneaking',
                limit: { attribute: 'physical' }
            });
            assert.deepEqual(RiggingRules.resolveOpposedActorAction(character, 'vehicle', {
                opposedAttribute: 'intuition',
                opposedSkill: 'gymnastics'
            }), {
                attribute: 'intuition',
                attribute2: '',
                skill: 'gymnastics'
            });
            assert.deepEqual(RiggingRules.resolveOpposedActorAction(character, 'vehicle'), {
                attribute: 'reaction',
                attribute2: 'intuition',
                skill: ''
            });
        });

        it('Applies resolved action fields onto ActionRollType without overwriting omitted fields', () => {
            const action = DataDefaults.createData('action_roll', {
                attribute: 'agility',
                attribute2: 'logic',
                skill: 'automatics',
                limit: { attribute: 'physical' }
            });

            RiggingRules.applyResolvedAction(action, {
                attribute: 'reaction',
                skill: 'pilot_ground_craft'
            });

            assert.equal(action.attribute, 'reaction');
            assert.equal(action.attribute2, 'logic');
            assert.equal(action.skill, 'pilot_ground_craft');
            assert.equal(action.limit.attribute, 'physical');

            RiggingRules.applyResolvedAction(action, {
                attribute2: '',
                limit: { attribute: 'handling' }
            });

            assert.equal(action.attribute2, '');
            assert.equal(action.limit.attribute, 'handling');
        });

        it('Calculates max autosoft slots and resolves local autosoft rating for autonomous drones', async () => {
            const drone = await factory.createActor({
                type: 'vehicle',
                system: {
                    isDrone: true,
                    controlMode: 'autopilot',
                    vehicle_stats: {
                        pilot: { base: 4 },
                        sensor: { base: 3 }
                    }
                }
            });

            assert.equal(RiggingRules.getMaxAutosoftSlots(drone), 2);

            // Add local Clearsight autosoft
            await factory.createItem({
                type: 'program',
                system: {
                    type: 'autosoft',
                    autosoftType: 'clearsight',
                    technology: { rating: 3, equipped: true }
                }
            }, { parent: drone } as unknown as Parameters<typeof factory.createItem>[1]);

            const effective = RiggingRules.getEffectiveAutosoft(drone, 'clearsight');
            assert.equal(effective.rating, 3);
            assert.equal(effective.source, 'local');

            const test = await TestCreator.fromPackAction(SR5.packNames.GeneralActionsPack, 'drone_perception', drone, testOptions);
            assert.notEqual(test, undefined);
            await test!.execute();

            // Dice pool should be Pilot (4) + Clearsight Autosoft (3) = 7
            assert.equal(test!.pool.value, 7);
        });

        it('Inherits RCC loaded autosofts for slaved drones when no local autosofts are active', async () => {
            const driver = await createDriver();

            // Create RCC device item on driver
            const rcc = await factory.createItem({
                type: 'device',
                system: {
                    category: 'rcc',
                    sharing: 2,
                    noise_reduction: 3,
                    technology: { rating: 5, equipped: true }
                }
            }, { parent: driver } as any);

            // Add explicitly linked shared autosofts to RCC owner
            await factory.createItem({
                type: 'program',
                system: {
                    type: 'autosoft',
                    autosoftType: 'maneuvering',
                    technology: { rating: 4, equipped: true, master: rcc.uuid }
                }
            }, { parent: driver } as any);

            await factory.createItem({
                type: 'program',
                system: {
                    type: 'autosoft',
                    autosoftType: 'clearsight',
                    technology: { rating: 3, equipped: true, master: rcc.uuid }
                }
            }, { parent: driver } as any);

            // Add unlinked autosoft - should NOT be shared by the RCC
            await factory.createItem({
                type: 'program',
                system: {
                    type: 'autosoft',
                    autosoftType: 'stealth',
                    technology: { rating: 5, equipped: true, master: '' }
                }
            }, { parent: driver } as any);

            const rccInfo = RiggingRules.getRCCSharingInfo(rcc);
            assert.equal(rccInfo.sharing, 2);
            assert.equal(rccInfo.isOverAllocated, false);
            assert.equal(rccInfo.loadedAutosoftsCount, 2);
            assert.equal(rccInfo.isOverSharingLimit, false);

            // Equip a 3rd explicitly linked autosoft exceeding sharing (2)
            await factory.createItem({
                type: 'program',
                system: {
                    type: 'autosoft',
                    autosoftType: 'evasion',
                    technology: { rating: 2, equipped: true, master: rcc.uuid }
                }
            }, { parent: driver } as any);

            const overLimitInfo = RiggingRules.getRCCSharingInfo(rcc);
            assert.equal(overLimitInfo.loadedAutosoftsCount, 3);
            assert.equal(overLimitInfo.isOverSharingLimit, true);

            // Create drone slaved to RCC
            const drone = await factory.createActor({
                type: 'vehicle',
                system: {
                    isDrone: true,
                    controlMode: 'autopilot',
                    master: rcc.uuid,
                    vehicle_stats: {
                        pilot: { base: 3 },
                        handling: { base: 4 },
                        speed: { base: 4 }
                    }
                }
            });

            const effectiveManeuvering = RiggingRules.getEffectiveAutosoft(drone, 'maneuvering');
            assert.equal(effectiveManeuvering.rating, 4);
            assert.equal(effectiveManeuvering.source, 'rcc');

            const effectiveClearsight = RiggingRules.getEffectiveAutosoft(drone, 'clearsight');
            assert.equal(effectiveClearsight.rating, 3);
            assert.equal(effectiveClearsight.source, 'rcc');

            const effectiveStealth = RiggingRules.getEffectiveAutosoft(drone, 'stealth');
            assert.equal(effectiveStealth.rating, 0);

            const effectiveEvasion = RiggingRules.getEffectiveAutosoft(drone, 'evasion');
            assert.equal(effectiveEvasion.rating, 0);

            // Unequipped RCC must NOT share autosofts to slaved drones
            await rcc.update({ system: { technology: { equipped: false } } });
            assert.equal(RiggingRules.getEffectiveAutosoft(drone, 'maneuvering').rating, 0);
            assert.equal(RiggingRules.getAllEffectiveAutosofts(drone).length, 0);
        });

        it('Isolates weapon-specific Targeting autosoft to the matching weapon without mutating drone system skills', async () => {
            const drone = await factory.createActor({
                type: 'vehicle',
                system: {
                    isDrone: true,
                    controlMode: 'autopilot',
                    vehicle_stats: {
                        pilot: { base: 3 },
                        sensor: { base: 3 }
                    }
                }
            });

            await drone.createEmbeddedDocuments('Item', [
                {
                    type: 'weapon',
                    name: 'FN HAR',
                    system: {
                        category: 'range',
                        action: { skill: 'gunnery', attribute: 'agility' },
                        ammo: { current: { value: 30, max: 30 } },
                        range: { modes: { single_shot: true } },
                        technology: { equipped: true }
                    }
                },
                {
                    type: 'weapon',
                    name: 'Ares Alpha',
                    system: {
                        category: 'range',
                        action: { skill: 'gunnery', attribute: 'agility' },
                        ammo: { current: { value: 30, max: 30 } },
                        range: { modes: { single_shot: true } },
                        technology: { equipped: true }
                    }
                }
            ]);
            const fnHar = drone.items.getName('FN HAR')!;
            const aresAlpha = drone.items.getName('Ares Alpha')!;

            await factory.createItem({
                type: 'program',
                name: '[FN HAR] Targeting',
                system: {
                    type: 'autosoft',
                    autosoftType: 'targeting',
                    targetWeapon: fnHar.uuid,
                    technology: { rating: 4, equipped: true }
                }
            }, { parent: drone } as any);

            const fnHarTest = await TestCreator.fromItem(fnHar, drone, testOptions);
            assert.notEqual(fnHarTest, undefined);
            // Pilot/Agility (3) + Targeting Autosoft (4) = 7
            assert.equal(fnHarTest!.pool.value, 7);

            const aresAlphaTest = await TestCreator.fromItem(aresAlpha, drone, testOptions);
            assert.notEqual(aresAlphaTest, undefined);
            // Pilot/Agility (3) + Defaulting (-1) = 2 (Targeting autosoft for FN HAR must NOT apply)
            assert.equal(aresAlphaTest!.pool.value, 2);

            // Stored drone.system.skills.active must remain un-mutated
            assert.equal(drone.system.skills.active.gunnery?.value ?? 0, 0);
        });

        it('Applies equipped RCC noise_reduction to NoiseModifier penalties without exceeding 0', async () => {
            const driver = await factory.createActor({
                type: 'character',
                system: {
                    situation_modifiers: {
                        noise: {
                            active: { spam: -5 }
                        }
                    }
                }
            });

            const rcc = await factory.createItem({
                type: 'device',
                system: {
                    category: 'rcc',
                    sharing: 2,
                    noise_reduction: 3,
                    technology: { rating: 5, equipped: true }
                }
            }, { parent: driver } as any);

            await driver.update({ system: { matrix: { device: rcc.id } } });

            const modifiers = driver.getSituationModifiers();
            assert.equal(modifiers.getTotalFor('noise', { reapply: true }), -2);

            // Noise penalty smaller than noise_reduction clamps at 0, never positive
            await driver.update({
                system: {
                    situation_modifiers: {
                        noise: {
                            active: { spam: -2 }
                        }
                    }
                }
            });
            const clampedModifiers = driver.getSituationModifiers();
            assert.equal(clampedModifiers.getTotalFor('noise', { reapply: true }), 0);

            // Slaved drone also benefits from its equipped RCC master's noise_reduction
            const drone = await factory.createActor({
                type: 'vehicle',
                system: {
                    isDrone: true,
                    controlMode: 'autopilot',
                    master: rcc.uuid,
                    situation_modifiers: {
                        noise: {
                            active: { spam: -4 }
                        }
                    }
                }
            });
            const droneModifiers = drone.getSituationModifiers();
            assert.equal(droneModifiers.getTotalFor('noise', { reapply: true }), -1);
        });

        it('Clamps noise reduction in _preUpdate when sharing + noise reduction exceeds device rating', async () => {
            const driver = await createDriver();

            const rcc = await factory.createItem({
                type: 'device',
                system: {
                    category: 'rcc',
                    sharing: 3,
                    noise_reduction: 2,
                    technology: { rating: 5, equipped: true }
                }
            }, { parent: driver } as any);

            assert.equal(rcc.getRating(), 5);

            // Update sharing so total sharing (5) + noise_reduction (2) would be 7 > 5
            await rcc.update({ system: { sharing: 5 } });

            // Hardware device rating stays 5, noise_reduction clamped to 0
            assert.equal(rcc.getRating(), 5);
            assert.equal(rcc.system.sharing, 5);
            assert.equal(rcc.system.noise_reduction, 0);
        });

        it('Does not inject autonomous autosofts in getRollData when drone is in manual mode', async () => {
            const drone = await factory.createActor({
                type: 'vehicle',
                system: {
                    isDrone: true,
                    controlMode: 'manual',
                    vehicle_stats: {
                        pilot: { base: 4 },
                        sensor: { base: 3 }
                    }
                }
            });

            await factory.createItem({
                type: 'program',
                system: {
                    type: 'autosoft',
                    autosoftType: 'clearsight',
                    technology: { rating: 3, equipped: true }
                }
            }, { parent: drone } as any);

            const manualRollData = drone.getRollData({ copySystem: true });
            assert.equal(manualRollData.skills.active.perception?.value ?? 0, 0);

            await drone.update({ system: { controlMode: 'autopilot' } });
            const autopilotRollData = drone.getRollData({ copySystem: true });
            assert.equal(autopilotRollData.skills.active.perception?.value, 3);
        });

        it('Does not match custom skill targeting autosoft to gunnery', async () => {
            const drone = await factory.createActor({
                type: 'vehicle',
                system: {
                    isDrone: true,
                    controlMode: 'autopilot',
                    vehicle_stats: {
                        pilot: { base: 3 }
                    }
                }
            });

            await factory.createItem({
                type: 'program',
                system: {
                    type: 'autosoft',
                    autosoftType: 'targeting',
                    skill: 'automatics',
                    technology: { rating: 4, equipped: true }
                }
            }, { parent: drone } as any);

            assert.equal(RiggingRules.getEffectiveAutosoft(drone, 'targeting', { skill: 'gunnery' }).rating, 0);
            assert.equal(RiggingRules.getEffectiveAutosoft(drone, 'targeting', { skill: 'automatics' }).rating, 4);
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
