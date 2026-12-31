import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import type { SR5Actor } from '@/module/actor/SR5Actor';
import type { DefenseTestData } from '@/module/tests/DefenseTest';
import { FLAGS, SYSTEM_NAME } from '@/module/constants';
import { PackItemFlow } from '@/module/item/flows/PackItemFlow';
import type { RammingTest } from '@/module/tests/RammingTest';
import type { SuccessTest } from '@/module/tests/SuccessTest';
import { TestCreator } from '@/module/tests/TestCreator';
import {
    asPlayer, cardOf, collectTests, collectWarnings, opposingTest, RiggerTestFactory, rollFaces, rollOpposed, setHits, testOptions,
    vehicleAction
} from './RiggerTestFactory';

export const shadowrunVehicleActions = (context: QuenchBatchContext) => {
    const { describe, it, afterEach } = context;
    const assert: Chai.AssertStatic = context.assert;
    const factory = new RiggerTestFactory();

    afterEach(async () => { await factory.destroy(); });

    // Outcomes are applied after a test is over.
    const settle = () => new Promise(resolve => { setTimeout(resolve, 300); });

    const sensorLocks = (actor: SR5Actor) => actor.effects.filter(effect => effect.statuses.has('sr5sensorLock'));

    const withCard = { ...testOptions, showMessage: true };
    const damageOf = (test: SuccessTest) => (test.data as unknown as DefenseTestData).incomingDamage;

    /** Who has to roll, and against which threshold. */
    const thresholds = (tests: SuccessTest[]) => tests.map(test => [test.actor?.id, test.threshold.value]);

    describe('A stunt', () => {
        const stunts = [
            'Bootleg Turn', 'Catch Up or Break Away', 'Clear Exit', 'Crazy Ivan', 'Discreet Pursuit', 'Drift',
            'Drive-By Shooting', 'Falling Leaf', 'Leaf on the Wind', 'Like a Glove', 'Make a Hole', 'Make Vehicle Test',
            'Pickup', 'Shake Things Up a Bit', 'Strafe', 'Stunt',
        ];

        for (const stunt of stunts) {
            it(`like ${stunt} leaves its threshold to the GM`, async () => {
                const drone = await factory.createDrone();

                const test = (await TestCreator.fromItem(await vehicleAction(stunt), drone, testOptions))!;
                await test.execute();

                assert.equal(test.threshold.value, 0);
                assert.equal(test.pool.value, 2);
                assert.isFalse(test.opposed);
            });
        }

        for (const stunt of ['Catch Up or Break Away', 'Make Vehicle Test', 'Stunt']) {
            it(`like ${stunt} is limited by what the environment asks for`, async () => {
                const drone = await factory.createDrone({
                    system: { environment: 'speed', vehicle_stats: { speed: { base: 5 } } },
                });

                const test = (await TestCreator.fromItem(await vehicleAction(stunt), drone, testOptions))!;
                await test.execute();

                assert.equal(test.limit.value, 5);
            });
        }
    });

    describe('Switch the Six', () => {
        it('is opposed by the vehicle of the target', async () => {
            const drone = await factory.createDrone();

            const { test, defense } = await rollOpposed(
                await vehicleAction('Switch the Six'), drone, await factory.createDrone(), { hits: 3, defenseHits: 1 }
            );

            assert.equal(test.threshold.value, 0);
            assert.equal(defense.type, 'OpposedVehicleTest');
            assert.isTrue(defense.failure);
        });
    });

    describe('Grapple or Board', () => {
        it('is Gymnastics and Strength of the character, without a defense', async () => {
            const character = await factory.createRigger({
                skills: { gymnastics: 2 }, system: { attributes: { strength: { base: 4 } } },
            });

            const test = (await TestCreator.fromItem(await vehicleAction('Grapple or Board'), character, testOptions))!;
            await test.execute();

            assert.equal(test.pool.value, 6);
            assert.equal(test.limit.value, character.system.limits.physical.value);
            assert.isFalse(test.opposed);
        });
    });

    describe('Bailout', () => {
        const bailOut = async (character: SR5Actor) => {
            const test = (await TestCreator.fromItem(await vehicleAction('Bailout'), character, testOptions))!;
            return test.execute();
        };

        it('makes a driver resist three times the Speed of the vehicle as Stun damage', async () => {
            const driver = await factory.createRigger({ system: { attributes: { body: { base: 4 } } } });
            await factory.createDrone({
                system: { controlMode: 'manual', driver: driver.uuid, vehicle_stats: { speed: { base: 5 } } },
            });

            const test = await bailOut(driver);

            assert.equal(damageOf(test).value, 15);
            assert.equal(damageOf(test).type.value, 'stun');
            assert.equal(test.pool.value, 4);
        });

        it('leaves the damage of a passenger to the user', async () => {
            const test = await bailOut(await factory.createRigger());

            assert.equal(damageOf(test).value, 0);
            assert.equal(damageOf(test).type.value, 'stun');
        });
    });

    describe('Control Vehicle', () => {
        it('is an action without a roll', async () => {
            assert.isFalse((await vehicleAction('Control Vehicle')).hasRoll);
        });
    });

    describe('Zen Control', () => {
        const createJumpedIn = async (edge: number) => {
            const rigger = await factory.createRigger({ system: { attributes: { edge: { base: 4, uses: edge } } } });
            const drone = await factory.createDrone({ system: { controlMode: 'rigger', driver: rigger.uuid } });
            await rigger.setFlag(SYSTEM_NAME, 'jumpedInVehicleUuid', drone.uuid);
            return { rigger, drone };
        };

        const useZenControl = async (actor: SR5Actor) => {
            const action = await vehicleAction('Zen Control');
            const tests: (SuccessTest | undefined)[] = [];
            const warnings = await collectWarnings(async () => {
                tests.push(await (await TestCreator.fromItem(action, actor, testOptions))?.execute());
            });
            return { test: tests[0], warnings };
        };

        for (const from of ['rigger', 'drone'] as const) {
            it(`costs a jumped-in rigger one Edge instead of a roll, used from the ${from}`, async () => {
                const actors = await createJumpedIn(3);

                const { test, warnings } = await useZenControl(actors[from]);

                assert.isEmpty(warnings);
                assert.equal(actors.rigger.system.attributes.edge.uses, 2);
                assert.isEmpty(test?.rolls ?? []);
            });
        }

        it('needs Edge', async () => {
            const { rigger } = await createJumpedIn(0);

            const { warnings } = await useZenControl(rigger);

            assert.lengthOf(warnings, 1);
            assert.equal(rigger.system.attributes.edge.uses, 0);
        });

        it('needs somebody who is jumped in', async () => {
            const rigger = await factory.createRigger({ system: { attributes: { edge: { base: 4, uses: 4 } } } });
            const drone = await factory.createDrone({ system: { controlMode: 'manual', driver: rigger.uuid } });

            for (const actor of [rigger, drone]) assert.lengthOf((await useZenControl(actor)).warnings, 1);
            assert.equal(rigger.system.attributes.edge.uses, 4);
        });
    });

    describe('A character who rolls a vehicle action', () => {
        const rollStunt = async (character: SR5Actor) => {
            const action = await vehicleAction('Stunt');
            const tests: (SuccessTest | undefined)[] = [];
            const warnings = await collectWarnings(async () => {
                tests.push(await TestCreator.fromItem(action, character, testOptions));
            });
            return { test: tests[0], warnings };
        };

        it('uses the vehicle they drive', async () => {
            const driver = await factory.createRigger({ skills: { pilot_ground_craft: 4 } });
            const vehicle = await factory.createDrone({ system: { controlMode: 'manual', driver: driver.uuid } });

            const { test } = await rollStunt(driver);
            await test?.execute();

            assert.equal(test?.actor?.id, vehicle.id);
            assert.equal(test?.pool.value, 7);
            assert.equal(test?.limit.value, 3);
        });

        it('uses the vehicle they are jumped into before any other', async () => {
            const driver = await factory.createRigger();
            await factory.createDrone({ system: { controlMode: 'manual', driver: driver.uuid } });
            const rigged = await factory.createDrone({ system: { controlMode: 'rigger', driver: driver.uuid } });

            assert.equal((await rollStunt(driver)).test?.actor?.id, rigged.id);
        });

        it('is warned when they drive nothing, and a drone on autopilot does not count', async () => {
            const driver = await factory.createRigger();
            await factory.createDrone({ system: { controlMode: 'autopilot', driver: driver.uuid } });

            const { test, warnings } = await rollStunt(driver);

            assert.isUndefined(test);
            assert.lengthOf(warnings, 1);
        });

        describe('with a vehicle that has its own token on the scene', () => {
            /** A van with a Speed of 3 in the sidebar, and tokens of it with a Speed of 5. */
            const withTokens = async (count: number, check: (driver: SR5Actor, tokens: TokenDocument.Stored[]) => Promise<void>) => {
                const driver = await factory.createRigger();
                const vehicle = await factory.createDrone({ system: { controlMode: 'manual', driver: driver.uuid } });
                const scene = await factory.createScene({});
                const tokens = await scene.createEmbeddedDocuments('Token', Array.from({ length: count }, () => (
                    { name: 'Van', actorId: vehicle.id, actorLink: false }
                ))) as TokenDocument.Stored[];
                for (const token of tokens) {
                    await token.actor!.update({ system: { vehicle_stats: { speed: { base: 5 } } } } as Actor.UpdateData);
                }

                Object.defineProperty(canvas, 'scene', { value: scene, configurable: true });
                try {
                    await check(driver, tokens);
                } finally {
                    delete (canvas as { scene?: unknown }).scene;
                }
            };

            it('uses the token, not the actor it comes from', async () => {
                await withTokens(1, async (driver, [token]) => {
                    const { test, warnings } = await rollStunt(driver);

                    assert.isEmpty(warnings);
                    assert.equal(test?.actor?.uuid, token.actor!.uuid);

                    const bailout = (await TestCreator.fromItem(await vehicleAction('Bailout'), driver, testOptions))!;
                    assert.equal(damageOf(bailout).value, 15);
                });
            });

            it('is warned when there are two of them', async () => {
                await withTokens(2, async driver => {
                    const { test, warnings } = await rollStunt(driver);

                    assert.isUndefined(test);
                    assert.lengthOf(warnings, 1);
                });
            });
        });

        it('is warned when it could be more than one vehicle', async () => {
            const driver = await factory.createRigger();
            for (let i = 0; i < 2; i++) {
                await factory.createDrone({ system: { controlMode: 'remote', driver: driver.uuid } });
            }

            const { test, warnings } = await rollStunt(driver);

            assert.isUndefined(test);
            assert.lengthOf(warnings, 1);
        });
    });

    describe('The actions on a sheet', () => {
        const namesFor = async (actor: SR5Actor) => (await PackItemFlow.getActorSheetActions(actor)).map(action => action.name);

        it('of a vehicle include what the vehicle can do', async () => {
            const names = await namesFor(await factory.createDrone());

            assert.includeMembers(names, ['Stunt', 'Ramming', 'Control Vehicle', 'Zen Control', 'Evade Detection']);
            for (const name of ['Bailout', 'Grapple or Board', 'E-War Noise Reduction']) assert.notInclude(names, name);
        });

        it('of a character include what people do in and around vehicles', async () => {
            const names = await namesFor(await factory.createRigger());

            assert.includeMembers(names, ['Bailout', 'Grapple or Board', 'E-War Noise Reduction']);
            assert.notInclude(names, 'Stunt');
        });

        it('come from the pack in the settings', async () => {
            const drone = await factory.createDrone();
            const before = game.settings.get(SYSTEM_NAME, FLAGS.VehicleActionsPack);
            await game.settings.set(SYSTEM_NAME, FLAGS.VehicleActionsPack, 'sr5e-ic-actions');
            try {
                assert.notInclude(await namesFor(drone), 'Stunt');
                assert.isUndefined(await drone.vehicleActionTest('Stunt' as Shadowrun.PackActionName, testOptions as never));
            } finally {
                await game.settings.set(SYSTEM_NAME, FLAGS.VehicleActionsPack, before);
            }
        });
    });

    describe('A vehicle with a driver at the wheel', () => {
        const generalAction = async (name: string) =>
            (await PackItemFlow.getPackAction(PackItemFlow.getGeneralActionsPackName(), name))!;

        const roll = async (name: string) => {
            const driver = await factory.createRigger({ skills: { sneaking: 4, perception: 2 } });
            const drone = await factory.createDrone({
                system: { controlMode: 'manual', driver: driver.uuid, vehicle_stats: { handling: { base: 4 }, sensor: { base: 6 } } },
            });
            return (await TestCreator.fromItem(await generalAction(name), drone, testOptions))!.execute();
        };

        it('sneaks with Reaction and Sneaking, limited by Handling', async () => {
            const test = await roll('Drone Infiltration');

            assert.equal(test.pool.value, 7);
            assert.equal(test.limit.value, 4);
        });

        it('perceives with Intuition and Perception, limited by its Sensor', async () => {
            const test = await roll('Drone Perception');

            assert.equal(test.pool.value, 7);
            assert.equal(test.limit.value, 6);
        });
    });

    describe('A driver in control of their vehicle', () => {
        const opposedActions = ['Ramming', 'Cut Off', 'PIT Maneuver', 'Capsize', 'Switch the Six'];

        for (const controlMode of ['manual', 'remote'] as const) {
            for (const name of opposedActions) {
                it(`is defended against with ${name} under ${controlMode} control`, async () => {
                    const driver = await factory.createRigger({ skills: { pilot_ground_craft: 4 } });
                    const drone = await factory.createDrone({
                        system: { controlMode, driver: driver.uuid },
                    });
                    const action = await vehicleAction(name);

                    const test = (await TestCreator.fromItem(action, drone, testOptions))!;
                    await test.execute();

                    assert.equal(test.data.opposed.test, action.getAction()!.opposed.test);
                    assert.equal(test.threshold.value, 0);
                });
            }
        }
    });

    describe('Ramming', () => {
        /** With Speed 4, a vehicle walks 40 and runs 80 meters per Combat Turn. */
        const createRammer = () => factory.createDrone({
            system: { attributes: { body: { base: 7 } }, vehicle_stats: { pilot: { base: 5 }, speed: { base: 4 } } },
        });

        const createRamming = async (rammer: SR5Actor) =>
            (await TestCreator.fromItem(await vehicleAction('Ramming'), rammer, testOptions)) as RammingTest;

        const ram = async (rammer: SR5Actor) => {
            const test = await createRamming(rammer);
            setHits(test, 3);
            return test.execute();
        };

        const evade = async (test: SuccessTest, target: SR5Actor, hits: number) => {
            const defense = await opposingTest(test, target, withCard);
            setHits(defense, hits);
            return defense.execute();
        };

        const createDriven = async () => {
            const driver = await factory.createRigger();
            return factory.createDrone({ system: { controlMode: 'manual', driver: driver.uuid } });
        };

        it('does the Body of the vehicle as Physical damage at its walking rate', async () => {
            const { damage } = (await ram(await createRammer())).data;

            assert.equal(damage.value, 7);
            assert.equal(damage.type.value, 'physical');
        });

        it('does twice its Body at its running rate, but with 3 dice less', async () => {
            const test = await createRamming(await createRammer());
            test.data.running = true;
            await test.execute();

            assert.equal(test.data.damage.value, 14);
            assert.equal(test.pool.value, 1);
        });

        it('starts out running for a vehicle with that status', async () => {
            const rammer = await createRammer();
            const isRunning = async () => {
                const test = await createRamming(rammer);
                await test.execute();
                return test.data.running;
            };
            assert.isFalse(await isRunning());

            await rammer.toggleStatusEffect('sr5vehicleRun', { active: true });

            assert.isTrue(await isRunning());
        });

        it('changes no other test of a vehicle at its running rate', async () => {
            const drone = await factory.createDrone();
            const attacker = await factory.createRigger({ skills: { automatics: 4 } });
            const weapon = await factory.createWeapon(attacker);

            const pools = async () => {
                const drive = (await TestCreator.fromItem(await vehicleAction('make_vehicle_test'), drone, testOptions))!;
                await drive.execute();
                const attack = (await TestCreator.fromItem(weapon, attacker, testOptions))!;
                attack.data.targetUuids = [drone.uuid];
                await attack.execute();
                const defense = await opposingTest(attack, drone);
                await defense.execute();
                return [drive, attack, defense].map(test => test.pool.value);
            };
            const before = await pools();

            await drone.toggleStatusEffect('sr5vehicleRun', { active: true });

            assert.deepEqual(await pools(), before);
        });

        it('does the damage of the speed that was picked, until the vehicle starts running', async () => {
            const test = await createRamming(await createRammer());
            await test.execute();
            assert.equal(test.data.speed, 11);

            test.data.speed = 301;
            test.prepareBaseValues();
            test.calculateBaseValues();
            assert.equal(test.data.damage.value, 35);

            test.data.running = true;
            test.prepareBaseValues();
            test.calculateBaseValues();
            assert.equal(test.data.speed, 51);
            assert.equal(test.data.damage.value, 14);
        });

        it('offers every speed of the table with its damage', async () => {
            const test = await createRamming(await createRammer());

            assert.deepEqual(test.speedOptions.map(({ value }) => value), [1, 11, 51, 201, 301, 501]);
            assert.deepEqual(test.speedOptions.map(({ damage }) => damage), [4, 7, 14, 21, 35, 70]);
        });

        it('lets a pedestrian evade with Reaction and Intuition, or dodge, but not block or parry', async () => {
            const defense = await opposingTest(await ram(await createRammer()), await factory.createRigger());
            await defense.execute();

            assert.equal(defense.pool.value, 8);
            assert.equal(defense.limit.value, 0);
            assert.sameMembers(Object.keys((defense.data as unknown as DefenseTestData).activeDefenses), ['full_defense', 'dodge']);
        });

        it('lets a driver evade with Reaction and Intuition, limited by Handling, but without evasive driving', async () => {
            const defense = await opposingTest(await ram(await createRammer()), await createDriven());
            await defense.execute();

            assert.equal(defense.pool.value, 8);
            assert.equal(defense.limit.value, 3);
            assert.isEmpty((defense.data as unknown as DefenseTestData).activeDefenses);
        });

        it('lets a drone evade with Pilot and Evasion, limited by Handling', async () => {
            const target = await factory.createDrone();
            await factory.createAutosoft(target, 'evasion', { rating: 2 });

            const defense = await opposingTest(await ram(await createRammer()), target);
            await defense.execute();

            assert.equal(defense.pool.value, 5);
            assert.equal(defense.limit.value, 3);
        });

        it('lets the target resist its damage and the net hits', async () => {
            const test = await ram(await createRammer());
            const target = await factory.createDrone();

            // The defense itself is only over after the target has resisted.
            const [resist] = await collectTests(async () => evade(test, target, 1));

            assert.equal(resist.actor?.id, target.id);
            assert.equal(damageOf(resist).value, 9);
        });

        it('has -6 AP against characters, but none against vehicles', async () => {
            const test = await ram(await createRammer());

            const [character] = await collectTests(async () => evade(test, await factory.createRigger(), 1));
            const [vehicle] = await collectTests(async () => evade(test, await factory.createDrone(), 1));

            assert.equal(damageOf(character).ap.value, -6);
            assert.equal(damageOf(vehicle).ap.value, 0);
        });

        it('lets the vehicle that rams resist half of the damage, without the net hits', async () => {
            const rammer = await createRammer();
            const defense = await evade(await ram(rammer), await factory.createDrone(), 1);

            const [resist] = await cardOf(defense).click('RammerResistTest');

            assert.equal(resist.actor?.id, rammer.id);
            assert.equal(damageOf(resist).value, 4);
        });

        it('damages nobody on its own', async () => {
            const rammer = await createRammer();
            const target = await factory.createDrone();

            const defense = await evade(await ram(rammer), target, 0);
            await cardOf(defense).click('RammerResistTest');
            await settle();

            assert.equal(rammer.system.track.physical.value, 0);
            assert.equal(target.system.track.physical.value, 0);
        });

        it('makes both drivers roll to keep control', async () => {
            const rammer = await createRammer();
            const target = await factory.createDrone();

            const defense = await evade(await ram(rammer), target, 1);
            const tests = await cardOf(defense).click('VehicleControlTest');

            assert.deepEqual(thresholds(tests), [[rammer.id, 2], [target.id, 3]]);
            // Pilot and untrained, limited by Handling.
            assert.deepEqual(tests.map(test => test.pool.value), [4, 2]);
            assert.deepEqual(tests.map(test => test.limit.value), [3, 3]);
        });

        it('makes only the driver roll after hitting a pedestrian', async () => {
            const rammer = await createRammer();

            const defense = await evade(await ram(rammer), await factory.createRigger(), 1);
            const tests = await cardOf(defense).click('VehicleControlTest');

            assert.deepEqual(thresholds(tests), [[rammer.id, 2]]);
        });

        it('lets players roll for their own vehicles only', async () => {
            const rammer = await createRammer();
            const target = await factory.createDrone();
            const defense = await evade(await ram(rammer), target, 1);
            await factory.createPlayer({ owned: [target], others: [rammer] });

            let tests: SuccessTest[] = [];
            await asPlayer(async () => { tests = await cardOf(defense).click('VehicleControlTest'); });

            assert.deepEqual(thresholds(tests), [[target.id, 3]]);
        });

        it('has no consequences for a target that evades', async () => {
            const defense = await evade(await ram(await createRammer()), await factory.createDrone(), 3);

            assert.isEmpty(cardOf(defense).buttons);
        });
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

    describe('A sensor lock', () => {
        const lock = async () => {
            const attacker = await factory.createDrone();
            const target = await factory.createDrone();
            await rollOpposed(await vehicleAction('Active Sensor Targeting'), attacker, target, { hits: 3, defenseHits: 1 });
            return { attacker, target };
        };

        it('lasts until the target breaks it', async () => {
            const { target } = await lock();

            const [effect] = sensorLocks(target);
            assert.equal(effect.duration.value, Infinity);
            assert.isNull(effect.duration.expiry);
        });

        describe('and Edge', () => {
            const edge = { attributes: { edge: { base: 3, uses: 3 } } };
            const lockHits = (actor: SR5Actor) => sensorLocks(actor).map(effect => effect.getFlag('shadowrun5e', 'netHits'));

            /** Roll an action and its defense with this many hits, both on a chat card. */
            const roll = async (name: string, attacker: SR5Actor, defender: SR5Actor, hits: number, defenseHits: number) => {
                const test = (await TestCreator.fromItem(await vehicleAction(name), attacker, withCard))!;
                await rollFaces(test, Array<number>(hits).fill(5));
                const defense = await opposingTest(test, defender, withCard);
                return rollFaces(defense, Array<number>(defenseHits).fill(5));
            };

            it('is gone when the target wins after all', async () => {
                const target = await factory.createRigger({ system: edge });
                const defense = await roll('Active Sensor Targeting', await factory.createDrone(), target, 2, 1);
                assert.deepEqual(lockHits(target), [1]);

                await rollFaces(defense, [5, 5, 5], 'executeWithSecondChance');

                assert.isEmpty(lockHits(target));
            });

            it('is as it was before when the target wins after all', async () => {
                const attacker = await factory.createDrone();
                const target = await factory.createRigger({ system: edge });
                await roll('Active Sensor Targeting', attacker, target, 4, 1);
                const defense = await roll('Active Sensor Targeting', attacker, target, 2, 1);
                assert.deepEqual(lockHits(target), [1]);

                await rollFaces(defense, [5, 5, 5], 'executeWithSecondChance');

                assert.deepEqual(lockHits(target), [3]);
            });

            it('gets weaker when the target only comes closer', async () => {
                const target = await factory.createRigger({ system: edge });
                const defense = await roll('Active Sensor Targeting', await factory.createDrone(), target, 4, 1);

                await rollFaces(defense, [5], 'executeWithSecondChance');

                assert.deepEqual(lockHits(target), [2]);
            });

            it('is back when the attacker finds the target after all', async () => {
                const attacker = await factory.createRigger({ system: edge });
                const target = await factory.createDrone();
                await roll('Active Sensor Targeting', attacker, target, 3, 1);
                const defense = await roll('Evade Detection', target, attacker, 2, 1);
                assert.isEmpty(lockHits(target));

                await rollFaces(defense, [5, 5, 5], 'executeWithSecondChance');

                assert.deepEqual(lockHits(target), [2]);
            });
        });

        it('is broken by a target that evades detection', async () => {
            const { attacker, target } = await lock();

            await rollOpposed(await vehicleAction('Evade Detection'), target, attacker, { hits: 3, defenseHits: 1 });

            assert.isEmpty(sensorLocks(target));
        });

        it('holds against a target that fails to evade detection', async () => {
            const { attacker, target } = await lock();

            await rollOpposed(await vehicleAction('Evade Detection'), target, attacker, { hits: 1, defenseHits: 3 });

            assert.lengthOf(sensorLocks(target), 1);
        });

        it('of somebody else is left alone', async () => {
            const { target } = await lock();

            await rollOpposed(await vehicleAction('Evade Detection'), target, await factory.createDrone(), { hits: 3, defenseHits: 1 });

            assert.lengthOf(sensorLocks(target), 1);
        });

        it('is evaded by a drone with Pilot and Evasion, limited by Handling', async () => {
            const drone = await factory.createDrone();
            await factory.createAutosoft(drone, 'evasion', { rating: 2 });

            const test = (await TestCreator.fromItem(await vehicleAction('Evade Detection'), drone, testOptions))!;
            await test.execute();

            assert.equal(test.pool.value, 5);
            assert.equal(test.limit.value, 3);
        });
    });

    describe('The signature of a target', () => {
        const createToken = async (actor: Actor.Stored) => {
            const scene = await factory.createScene({});
            const [token] = await scene.createEmbeddedDocuments('Token', [
                { name: 'Target', actorId: actor.id, actorLink: true },
            ]) as TokenDocument[];
            return token;
        };
        const poolAgainst = async (target?: Actor.Stored) => {
            const drone = await factory.createDrone({ system: { vehicle_stats: { pilot: { base: 8 } } } });
            const test = (await TestCreator.fromItem(await vehicleAction('Active Sensor Targeting'), drone, testOptions))!;
            test.targets = target ? [await createToken(target)] : [];
            await test.execute();
            return test.pool.value;
        };

        it('makes drones and people harder to detect', async () => {
            const pool = await poolAgainst();

            assert.equal(await poolAgainst(await factory.createDrone()), pool - 3);
            assert.equal(await poolAgainst(await factory.createDrone({ system: { category: 'micro' } })), pool - 6);
            assert.equal(await poolAgainst(await factory.createRigger()), pool - 3);
            assert.equal(await poolAgainst(await factory.createDrone({ system: { isDrone: false } })), pool);
        });

        it('counts for the sensors that a target evades', async () => {
            const [locker, vehicle, drone] = [
                await factory.createDrone({ system: { vehicle_stats: { pilot: { base: 8 } } } }),
                await factory.createDrone({ system: { isDrone: false } }), await factory.createDrone(),
            ];
            const pools: number[] = [];
            for (const evader of [vehicle, drone]) {
                const test = (await TestCreator.fromItem(await vehicleAction('Evade Detection'), evader, testOptions))!;
                await test.execute();
                const defense = await opposingTest(test, locker);
                await defense.execute();
                pools.push(defense.pool.value);
            }

            assert.equal(pools[1], pools[0] - 3);
        });

        it('only counts for an attack with passive targeting, which replaces the Accuracy with the Sensor', async () => {
            const drone = await factory.createDrone({ system: { vehicle_stats: { pilot: { base: 8 }, sensor: { base: 4 } } } });
            const weapon = await factory.createWeapon(drone);
            const token = await createToken(await factory.createDrone());
            const attack = async (passiveTargeting: boolean) => {
                const test = (await TestCreator.fromItem(weapon, drone, testOptions))!;
                test.targets = [token];
                const targetRanges = [{ tokenUuid: token.uuid, name: '', unit: 'm', range: { modifier: 0 }, distance: 5 }];
                Object.assign(test.data, { passiveTargeting, targetRanges });
                await test.execute();
                return test;
            };

            const normal = await attack(false);
            const passive = await attack(true);

            assert.notEqual(normal.limit.value, 4);
            assert.equal(passive.limit.value, 4);
            assert.equal(passive.pool.value, normal.pool.value - 3);
        });
    });

    describe('E-War Noise Reduction', () => {
        it('reduces the noise by every hit', async () => {
            const rigger = await factory.createRigger({ skills: { electronic_warfare: 4 } });

            const test = (await TestCreator.fromItem(await vehicleAction('E-War Noise Reduction'), rigger, testOptions))!;
            setHits(test, 2);
            await test.execute();

            const changes = rigger.effects.contents.flatMap(effect => effect.system.changes as unknown as { key: string, value: string }[]);
            assert.deepEqual(changes.map(({ key, value }) => [key, Number(value)]), [['noise.noise_reduction', 2]]);
        });

        for (const edge of ['executeWithSecondChance', 'executeWithPushTheLimit'] as const) {
            it(`counts every hit only once after ${edge}`, async () => {
                const rigger = await factory.createRigger({ system: { attributes: { edge: { base: 3, uses: 3 } } } });
                const test = (await TestCreator.fromItem(await vehicleAction('E-War Noise Reduction'), rigger, withCard))!;
                await rollFaces(test, [5, 5]);

                const again = await rollFaces(test, [5], edge);

                assert.equal(again.hits.value, 3);
                const changes = rigger.effects.contents.flatMap(effect => effect.system.changes as unknown as { value: string }[]);
                assert.equal(changes.reduce((total, { value }) => total + Number(value), 0), 3);
            });
        }
    });

    describe('Cut Off', () => {
        it('makes a target that loses roll against the net hits to keep control', async () => {
            const target = await factory.createDrone();

            const { defense } = await rollOpposed(
                await vehicleAction('Cut Off'), await factory.createDrone(), target, { hits: 5, defenseHits: 1 }, withCard
            );
            const tests = await cardOf(defense).click('VehicleControlTest');

            assert.deepEqual(thresholds(tests), [[target.id, 4]]);
        });

        it('has no consequences for a target that wins', async () => {
            const { defense } = await rollOpposed(
                await vehicleAction('Cut Off'), await factory.createDrone(), await factory.createDrone(),
                { hits: 1, defenseHits: 3 }, withCard
            );

            assert.isEmpty(cardOf(defense).buttons);
        });

        it('breaks no sensor lock', async () => {
            const attacker = await factory.createDrone();
            const target = await factory.createDrone();
            await rollOpposed(await vehicleAction('Active Sensor Targeting'), attacker, target, { hits: 3, defenseHits: 1 });

            await rollOpposed(await vehicleAction('Cut Off'), target, attacker, { hits: 3, defenseHits: 1 });
            await settle();

            assert.lengthOf(sensorLocks(target), 1);
        });
    });

    describe('PIT Maneuver', () => {
        it('lowers the Handling of a target that loses by the net hits', async () => {
            const target = await factory.createDrone({ system: { vehicle_stats: { handling: { base: 5 } } } });

            await rollOpposed(await vehicleAction('PIT Maneuver'), await factory.createDrone(), target, { hits: 3, defenseHits: 1 });

            assert.equal(target.system.vehicle_stats.handling.value, 3);
        });
    });

    describe('Capsize', () => {
        it('lowers the Speed and Acceleration of a target that loses by the net hits', async () => {
            const target = await factory.createDrone({
                system: { vehicle_stats: { speed: { base: 5 }, acceleration: { base: 4 } } },
            });

            await rollOpposed(await vehicleAction('Capsize'), await factory.createDrone(), target, { hits: 3, defenseHits: 1 });

            assert.equal(target.system.vehicle_stats.speed.value, 3);
            assert.equal(target.system.vehicle_stats.acceleration.value, 2);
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
