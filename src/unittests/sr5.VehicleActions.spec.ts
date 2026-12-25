import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import type { SR5Actor } from '@/module/actor/SR5Actor';
import type { DefenseTestData } from '@/module/tests/DefenseTest';
import type { SuccessTest } from '@/module/tests/SuccessTest';
import { TestCreator } from '@/module/tests/TestCreator';
import {
    asPlayer, cardOf, collectTests, opposingTest, RiggerTestFactory, rollOpposed, setHits, testOptions, vehicleAction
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

    describe('Ramming', () => {
        /** With Speed 4, a vehicle walks 40 and runs 80 meters per Combat Turn. */
        const createRammer = () => factory.createDrone({
            system: { attributes: { body: { base: 7 } }, vehicle_stats: { pilot: { base: 5 }, speed: { base: 4 } } },
        });

        const ram = async (rammer: SR5Actor, movement: 'walk' | 'run' = 'walk') => {
            const test = (await TestCreator.fromItem(await vehicleAction('Ramming'), rammer, testOptions))!;
            Object.assign(test.data, { movement });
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
            const test = (await TestCreator.fromItem(await vehicleAction('Ramming'), await createRammer(), testOptions))!;
            Object.assign(test.data, { movement: 'run' });
            await test.execute();

            assert.equal(test.data.damage.value, 14);
            assert.equal(test.pool.value, 2);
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
            // Pilot, limited by Handling.
            assert.deepEqual(tests.map(test => test.pool.value), [5, 3]);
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
