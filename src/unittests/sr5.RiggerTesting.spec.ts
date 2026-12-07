import { TestCreator } from "@/module/tests/TestCreator";
import { SR5TestFactory } from "./utils";
import { QuenchBatchContext } from "@ethaks/fvtt-quench";
import { SR5 } from '@/module/config';
import { RiggingRules } from '@/module/rules/RiggingRules';

export const shadowrunRiggerTesting = (context: QuenchBatchContext) => {
    const factory = new SR5TestFactory();
    const { describe, it, after } = context;
    const assert: Chai.AssertStatic = context.assert;

    after(async () => { await factory.destroy(); });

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
                        perception: { base: 4, attribute: 'intuition' }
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

            // Pool should include mental substitution + pilot + hot sim + control rig.
            assert.equal(test!.pool.value, 15);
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
            // dicepool should be Intuition + Pilot + Hot Sim + Control Rig
            assert.equal(test!.pool.value, 15);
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
            // SR5 266 VR and Rigging -- I'm interpreting that to mean Sensor tests are Vehicle Tests
            assert.equal(test!.pool.value, 14);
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
            assert.equal(test!.pool.value, 15);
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

            const [fnHar, aresAlpha] = await drone.createEmbeddedDocuments('Item', [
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
            assert.isUndefined(drone.system.skills.active.gunnery);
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
            assert.isUndefined(manualRollData.skills.active.perception);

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
    });
};
