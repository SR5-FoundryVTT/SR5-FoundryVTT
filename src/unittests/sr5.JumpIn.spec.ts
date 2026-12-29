import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { SR5Actor } from '@/module/actor/SR5Actor';
import type { SR5MatrixActorSheet } from '@/module/actor/sheets/SR5MatrixActorSheet';
import { CORE_NAME, FLAGS, SYSTEM_NAME } from '@/module/constants';
import { DataDefaults } from '@/module/data/DataDefaults';
import { MatrixTargetingFlow } from '@/module/flows/MatrixTargetingFlow';
import { RiggerFlow } from '@/module/flows/RiggerFlow';
import { SR5Token } from '@/module/token/SR5Token';
import { MatrixNetworkFlow } from '@/module/item/flows/MatrixNetworkFlow';
import type { DamageTypeType } from '@/module/types/item/Action';
import { asPlayer, asPlayerWithGM, clickInDialog, collectWarnings, RiggerTestFactory, rollDialogs } from './RiggerTestFactory';

export const shadowrunJumpIn = (context: QuenchBatchContext) => {
    const { describe, it, afterEach } = context;
    const assert: Chai.AssertStatic = context.assert;
    const factory = new RiggerTestFactory();

    afterEach(async () => { await factory.destroy(); });

    const hotSim = { matrix: { vr: true, hot_sim: true }, initiative: { perception: 'matrix' } } as const;
    const coldSim = { matrix: { vr: true, hot_sim: false }, initiative: { perception: 'matrix' } } as const;

    const createDamage = (type: DamageTypeType, value: number) =>
        DataDefaults.createData('damage', { type: { base: type, value: type }, base: value, value });

    const isJumpedIn = (rigger: SR5Actor) =>
        rigger.statuses.has('sr5jumpedIn') || rigger.getFlag(SYSTEM_NAME, 'jumpedInVehicleUuid') !== undefined;

    const assertInBody = (rigger: SR5Actor) => {
        assert.isFalse(isJumpedIn(rigger));
        assert.isFalse(rigger.isUsingVR);
        assert.equal(rigger.system.initiative.perception, 'meatspace');
    };

    /** A rigger jumped into a drone, whose body was in meatspace before. */
    const createJumpedInRigger = async () => {
        const rigger = await factory.createRigger({ controlRig: 2 });
        const drone = await factory.createDrone();
        await RiggerFlow.jumpIn(rigger, drone, { simMode: 'hot_sim' });
        return { rigger, drone };
    };

    const withRequiredInterface = async (run: () => Promise<void>) => {
        const before = game.settings.get(SYSTEM_NAME, FLAGS.RequireRiggerInterface);
        await game.settings.set(SYSTEM_NAME, FLAGS.RequireRiggerInterface, true);
        try {
            await run();
        } finally {
            await game.settings.set(SYSTEM_NAME, FLAGS.RequireRiggerInterface, before);
        }
    };

    describe('Jumping in', () => {
        it('lets only one of two riggers into a vehicle who choose their sim mode at the same time', async () => {
            const riggers = [await factory.createRigger({ controlRig: 2 }), await factory.createRigger({ controlRig: 2 })];
            const drone = await factory.createDrone();

            const jumps = riggers.map(async rigger => RiggerFlow.jumpIn(rigger, drone));
            const buttons = () => [...document.querySelectorAll<HTMLElement>('dialog button[data-action="hot_sim"]')];
            for (let tries = 0; tries < 100 && buttons().length < 2; tries++) await new Promise(resolve => { setTimeout(resolve, 20); });
            const [first, second] = buttons();
            first.click();
            await Promise.race(jumps);
            const winner = RiggerFlow.getJumpedInRigger(drone);
            second.click();
            await Promise.all(jumps);

            assert.exists(winner);
            assert.equal(RiggerFlow.getJumpedInRigger(drone)?.uuid, winner?.uuid);
            assert.lengthOf(riggers.filter(isJumpedIn), 1);
            assertInBody(riggers.find(rigger => rigger.uuid !== winner?.uuid)!);
        });

        it('tells nobody else about a missing rigger interface', async () => {
            const rigger = await factory.createRigger({ controlRig: 2 });
            const car = await factory.createDrone({ system: { isDrone: false } });
            const messages = game.messages.size;

            await RiggerFlow.jumpIn(rigger, car, { simMode: 'hot_sim' });

            assert.equal(car.system.controlMode, 'rigger');
            assert.equal(game.messages.size, messages);
        });

        it('needs a control rig when the setting asks for the gear', async () => {
            const driver = await factory.createRigger({ controlRig: 0 });
            const drone = await factory.createDrone();

            await withRequiredInterface(async () => {
                await RiggerFlow.jumpIn(driver, drone, { simMode: 'hot_sim' });
            });

            assert.equal(drone.system.controlMode, 'autopilot');
            assertInBody(driver);
        });

        it('leaves the rigger where they are when it is refused', async () => {
            const { rigger, drone } = await createJumpedInRigger();
            const car = await factory.createDrone({ system: { isDrone: false } });

            await withRequiredInterface(async () => {
                await RiggerFlow.jumpIn(rigger, car, { simMode: 'hot_sim' });
            });

            assert.equal(car.system.controlMode, 'autopilot');
            assert.equal(drone.system.controlMode, 'rigger');
            assert.isTrue(isJumpedIn(rigger));
        });

        it('does not push out another rigger', async () => {
            const { rigger, drone } = await createJumpedInRigger();
            const other = await factory.createRigger({ controlRig: 2 });

            await RiggerFlow.jumpIn(other, drone, { simMode: 'hot_sim' });

            assert.equal(drone.system.driver, rigger.uuid);
            assertInBody(other);
        });

        it('lets a rigger choose cold sim', async () => {
            const rigger = await factory.createRigger({ controlRig: 2 });
            const drone = await factory.createDrone();

            await Promise.all([RiggerFlow.jumpIn(rigger, drone), clickInDialog('[data-action="cold_sim"]')]);

            assert.isTrue(rigger.isUsingVR);
            assert.isFalse(rigger.isUsingHotSim);
        });

        it('keeps the sim mode of a rigger who is in VR already', async () => {
            const rigger = await factory.createRigger({ controlRig: 2, system: coldSim });
            const drone = await factory.createDrone();

            await RiggerFlow.jumpIn(rigger, drone);

            assert.isTrue(rigger.isUsingVR);
            assert.isFalse(rigger.isUsingHotSim);
        });

        it('goes from drone to drone without leaving VR', async () => {
            const { rigger, drone } = await createJumpedInRigger();
            const nextDrone = await factory.createDrone();
            const vrChanges: boolean[] = [];
            const hook = Hooks.on('updateActor', (actor: Actor.Implementation, changes: Actor.UpdateData) => {
                const vr = foundry.utils.getProperty(changes, 'system.matrix.vr');
                if (actor.id === rigger.id && vr !== undefined) vrChanges.push(vr as boolean);
            });

            await RiggerFlow.jumpIn(rigger, nextDrone);
            Hooks.off('updateActor', hook);

            assert.equal(drone.system.controlMode, 'autopilot');
            assert.equal(nextDrone.system.controlMode, 'rigger');
            assert.isEmpty(vrChanges);

            await RiggerFlow.jumpOut(nextDrone);
            assertInBody(rigger);
        });

        it('leaves a drone alone that someone else is jumped into', async () => {
            const { rigger, drone } = await createJumpedInRigger();
            const rccOwner = await factory.createRigger({ controlRig: 2 });
            await MatrixNetworkFlow.addSlave(await factory.createRcc(rccOwner), drone);
            const ownDrone = await factory.createDrone();

            await RiggerFlow.jumpIn(rccOwner, ownDrone, { simMode: 'hot_sim' });

            assert.equal(drone.system.controlMode, 'rigger');
            assert.isTrue(isJumpedIn(rigger));
        });
    });

    describe('Jumping out', () => {
        const ownedIconEntry = async (owner: SR5Actor, label: string) => {
            const entries = (owner.sheet as unknown as SR5MatrixActorSheet)._getOwnedIconContextOptions();
            return entries.find(entry => entry.label === label)!;
        };

        const iconOf = (document: SR5Actor) => {
            const icon = globalThis.document.createElement('div');
            icon.dataset.uuid = document.uuid!;
            return icon;
        };

        it('frees the rigger who is jumped in when the RCC owner picks Jump Out', async () => {
            const { rigger, drone } = await createJumpedInRigger();
            const rccOwner = await factory.createRigger({ controlRig: 2, system: hotSim });
            await MatrixNetworkFlow.addSlave(await factory.createRcc(rccOwner), drone);

            const entry = await ownedIconEntry(rccOwner, 'SR5.Rigger.JumpOut');
            await entry.onClick(new PointerEvent('click'), iconOf(drone));

            assert.equal(drone.system.controlMode, 'autopilot');
            assertInBody(rigger);
            assert.isTrue(rccOwner.isUsingHotSim);
        });

        it('offers remote control of a rigged drone to nobody but its rigger', async () => {
            const { rigger, drone } = await createJumpedInRigger();
            const rccOwner = await factory.createRigger({ controlRig: 2 });

            await asPlayer(async () => {
                for (const label of ['SR5.Rigger.JumpOut', 'SR5.ControlModes.Remote', 'SR5.ControlModes.Autopilot']) {
                    assert.isFalse((await ownedIconEntry(rccOwner, label)).visible(iconOf(drone)), label);
                    assert.isTrue((await ownedIconEntry(rigger, label)).visible(iconOf(drone)), label);
                }
            });
        });

        it('frees the rigger when the vehicle is deleted', async () => {
            const { rigger, drone } = await createJumpedInRigger();

            await drone.delete();

            assertInBody(rigger);
        });

        it('sets the vehicle to autopilot when the rigger is deleted', async () => {
            const { rigger, drone } = await createJumpedInRigger();

            await rigger.delete();

            assert.equal(drone.system.controlMode, 'autopilot');
        });

        it('frees the rigger when the vehicle gets another driver', async () => {
            const { rigger, drone } = await createJumpedInRigger();
            const other = await factory.createRigger();

            await drone.addVehicleDriver(other.uuid);

            assertInBody(rigger);
            assert.equal(drone.system.driver, other.uuid);
            assert.equal(drone.system.controlMode, 'autopilot');
        });

        it('frees the rigger when the vehicle loses its driver', async () => {
            const { rigger, drone } = await createJumpedInRigger();

            await drone.removeVehicleDriver();

            assertInBody(rigger);
        });

        it('waits for the last token of a vehicle to be deleted', async () => {
            const { rigger, drone } = await createJumpedInRigger();
            const scene = await factory.createScene({});
            const [first, second] = await scene.createEmbeddedDocuments('Token', [
                { name: 'First', actorId: drone.id, actorLink: true },
                { name: 'Second', actorId: drone.id, actorLink: true },
            ]) as TokenDocument.Stored[];

            await first.delete();
            assert.isTrue(isJumpedIn(rigger));

            await second.delete();
            assertInBody(rigger);
        });
    });

    describe('Being thrown out', () => {
        it('leaves the Firewall alone when only the drone is destroyed', async () => {
            const { rigger, drone } = await createJumpedInRigger();
            await factory.createRcc(rigger, { rating: 5 });

            const { tests } = await rollDialogs(async () => drone.addDamage(createDamage('physical', 20)));

            // Willpower 3 + Firewall 5, both for the biofeedback and for the dumpshock.
            assert.deepEqual(tests.map(test => test.pool.value), [8, 8]);
            assertInBody(rigger);
        });

        it('takes the Firewall away when the own device is destroyed', async () => {
            const { rigger, drone } = await createJumpedInRigger();
            await factory.createRcc(rigger, { rating: 5 });

            const { tests } = await rollDialogs(async () => rigger.addDamage(createDamage('matrix', 20)));

            assert.deepEqual(tests.map(test => test.pool.value), [3]);
            assert.equal(drone.system.controlMode, 'autopilot');
        });

        it('shows one dialog at a time', async () => {
            const { drone } = await createJumpedInRigger();

            const { tests, open } = await rollDialogs(async () => drone.addDamage(createDamage('physical', 20)));

            assert.lengthOf(tests, 2);
            assert.equal(open, 1);
        });

        it('ends in the body of a rigger who was in VR before', async () => {
            const rigger = await factory.createRigger({ controlRig: 2, system: hotSim });
            const drone = await factory.createDrone();
            await RiggerFlow.jumpIn(rigger, drone);

            await rollDialogs(async () => RiggerFlow.ejectDriver(drone, 'vehicle'));

            assertInBody(rigger);
        });

        it('restarts the disorientation', async () => {
            const { rigger, drone } = await createJumpedInRigger();
            await rollDialogs(async () => RiggerFlow.ejectDriver(drone, 'vehicle'));
            const disorientation = () => rigger.effects.find(effect => effect.statuses.has('sr5disoriented'))!;
            await disorientation().update({ start: { time: -300 } });

            await RiggerFlow.jumpIn(rigger, drone, { simMode: 'hot_sim' });
            await rollDialogs(async () => RiggerFlow.ejectDriver(drone, 'vehicle'));

            assert.equal(disorientation().start?.time, game.time.worldTime);
            // Ten minutes minus one for each point of Willpower.
            assert.equal(disorientation().duration.value, 420);
        });
    });

    describe('Tokens that are gone', () => {
        const createUnlinked = async (actor: Actor.Stored) => {
            const scene = await factory.createScene({ tokens: [{ actorId: actor.id, actorLink: false }] } as never);
            const token = scene.tokens.contents[0];
            return { token, actor: token.actor as SR5Actor };
        };
        /** Delete the scene of a token. The factory only knows scenes that still exist. */
        const deleteScene = async (token: TokenDocument) => {
            const scene = token.parent!;
            factory.scenes.splice(factory.scenes.findIndex(({ id }) => id === scene.id), 1);
            await scene.delete();
        };
        const until = async (condition: () => boolean) => {
            for (let tries = 0; tries < 40 && !condition(); tries++) await new Promise(resolve => { setTimeout(resolve, 25); });
        };
        const assertFree = (vehicle: SR5Actor) => {
            assert.equal(vehicle.asType('vehicle')?.system.controlMode, 'autopilot');
            assert.isFalse(vehicle.statuses.has('sr5riggedVehicle'));
        };

        it('free the vehicle of a rigger without an actor of their own', async () => {
            const drone = await factory.createDrone();
            const { token, actor } = await createUnlinked(await factory.createRigger({ controlRig: 2 }));
            await RiggerFlow.jumpIn(actor, drone, { simMode: 'hot_sim' });

            await token.delete();

            assertFree(drone);
        });

        it('leave a rigger jumped in who has an actor of their own', async () => {
            const { rigger, drone } = await createJumpedInRigger();
            const scene = await factory.createScene({ tokens: [{ actorId: rigger.id, actorLink: true }] } as never);

            await scene.tokens.contents[0].delete();

            assert.equal(RiggerFlow.getJumpedInRigger(drone)?.uuid, rigger.uuid);
        });

        it('free the vehicle of a rigger whose scene is deleted', async () => {
            const drone = await factory.createDrone();
            const { token, actor } = await createUnlinked(await factory.createRigger({ controlRig: 2 }));
            await RiggerFlow.jumpIn(actor, drone, { simMode: 'hot_sim' });

            await deleteScene(token);
            await until(() => !drone.statuses.has('sr5riggedVehicle'));

            assertFree(drone);
        });

        for (const actorLink of [false, true]) {
            it(`free the rigger of a vehicle whose scene is deleted, ${actorLink ? 'linked' : 'unlinked'}`, async () => {
                const rigger = await factory.createRigger({ controlRig: 2 });
                const drone = await factory.createDrone();
                const scene = await factory.createScene({ tokens: [{ actorId: drone.id, actorLink }] } as never);
                const token = scene.tokens.contents[0];
                await RiggerFlow.jumpIn(rigger, token.actor as SR5Actor, { simMode: 'hot_sim' });

                await deleteScene(token);
                await until(() => !isJumpedIn(rigger) && !rigger.isUsingVR && !drone.statuses.has('sr5riggedVehicle'));

                assertInBody(rigger);
                assertFree(drone);
            });
        }

        it('are freed only once when the scene is deleted along with both actors', async () => {
            const { rigger, drone } = await createJumpedInRigger();
            const scene = await factory.createScene({ tokens: [{ actorId: drone.id, actorLink: true }] } as never);

            await deleteScene(scene.tokens.contents[0]);
            await SR5Actor.deleteDocuments([rigger.id!, drone.id!]);

            assert.notExists(game.actors.get(rigger.id!));
            assert.notExists(game.actors.get(drone.id!));
        });

        it('leave a vehicle rigged that still has a token elsewhere', async () => {
            const { rigger, drone } = await createJumpedInRigger();
            const tokens = [{ actorId: drone.id, actorLink: true }];
            const scene = await factory.createScene({ tokens } as never);
            await factory.createScene({ tokens } as never);

            await deleteScene(scene.tokens.contents[0]);
            await new Promise(resolve => { setTimeout(resolve, 300); });

            assert.equal(RiggerFlow.getJumpedInRigger(drone)?.uuid, rigger.uuid);
        });
    });

    describe('Players and what they own', () => {
        it('leaves jumping out to the rigger, whoever owns the vehicle', async () => {
            const { rigger, drone } = await createJumpedInRigger();
            const other = await factory.createRigger();
            const player = await factory.createPlayer({ owned: [drone, other], others: [rigger] });

            await asPlayerWithGM(player, async () => {
                assert.isFalse(await RiggerFlow.jumpOut(drone));
                await drone.addVehicleDriver(other.uuid);
                await drone.removeVehicleDriver();
            });

            assert.isTrue(isJumpedIn(rigger));
            assert.equal(RiggerFlow.getJumpedInRigger(drone)?.uuid, rigger.uuid);
        });

        it('frees the rigger of another player when a vehicle is deleted', async () => {
            const { rigger, drone } = await createJumpedInRigger();
            const player = await factory.createPlayer({ owned: [drone], others: [rigger] });

            await asPlayerWithGM(player, async () => drone.delete());

            assertInBody(rigger);
        });

        it('lets a rigger leave a vehicle of somebody else', async () => {
            const { rigger, drone } = await createJumpedInRigger();
            const player = await factory.createPlayer({ owned: [rigger], others: [drone] });

            await asPlayerWithGM(player, async () => RiggerFlow.jumpOut(drone));

            assertInBody(rigger);
            assert.equal(drone.system.controlMode, 'autopilot');
        });

        it('lets a rigger go from a vehicle of somebody else to their own', async () => {
            const { rigger, drone } = await createJumpedInRigger();
            const ownDrone = await factory.createDrone();
            const player = await factory.createPlayer({ owned: [rigger, ownDrone], others: [drone] });

            await asPlayerWithGM(player, async () => RiggerFlow.jumpIn(rigger, ownDrone));

            assert.equal(RiggerFlow.getJumpedInVehicle(rigger)?.uuid, ownDrone.uuid);
            assert.equal(drone.system.controlMode, 'autopilot');
            assert.isTrue(rigger.isUsingHotSim);
        });

        it('hurts and throws out the rigger of another player', async () => {
            const { rigger, drone } = await createJumpedInRigger();
            const player = await factory.createPlayer({ owned: [drone], others: [rigger] });

            const { tests } = await rollDialogs(async () => asPlayerWithGM(player,
                async () => drone.addDamage(createDamage('physical', 20))));

            assert.deepEqual(tests.map(test => [test.type, test.actor?.uuid]), [
                ['BiofeedbackResistTest', rigger.uuid],
                ['BiofeedbackResistTest', rigger.uuid],
            ]);
            assertInBody(rigger);
        });
    });

    describe('Token of a jumped-in rigger', () => {
        /** Move a token of this actor, and tell if it got there. */
        const move = async (rigger: SR5Actor, method: 'dragging' | 'keyboard' | 'api' = 'dragging') => {
            const scene = await factory.createScene({
                tokens: [{ actorId: rigger.id, actorLink: true, x: 100, y: 100 }]
            } as never);
            const token = scene.tokens.contents[0];
            await token.move({ x: 200, y: 100 }, { method } as never);
            return token._source.x === 200;
        };

        const withUnconstrainedMovement = async (active: boolean, run: () => unknown) => {
            const before = game.settings.get(CORE_NAME, 'unconstrainedMovement');
            await game.settings.set(CORE_NAME, 'unconstrainedMovement', active);
            try {
                await run();
            } finally {
                await game.settings.set(CORE_NAME, 'unconstrainedMovement', before);
            }
        };

        /** Start to drag a token of this actor, and tell if that is possible. */
        const startDrag = async (rigger: SR5Actor, options?: { notify: boolean }) => {
            const scene = await factory.createScene({ tokens: [{ actorId: rigger.id, actorLink: true }] } as never);
            const token = new SR5Token(scene.tokens.contents[0] as never);
            return token._canDragLeftStart(game.user, { interactionData: {} } as never, options);
        };

        it('warns as soon as somebody starts to drag it', async () => {
            const { rigger, drone } = await createJumpedInRigger();

            await withUnconstrainedMovement(false, async () => {
                const warnings = await collectWarnings(async () => {
                    assert.isFalse(await startDrag(rigger));
                    await asPlayer(async () => { assert.isFalse(await startDrag(rigger)); });
                });
                assert.lengthOf(warnings, 2);

                // Foundry asks again without a warning for every token that is dragged along.
                assert.isEmpty(await collectWarnings(async () => { assert.isFalse(await startDrag(rigger, { notify: false })); }));
            });
            await withUnconstrainedMovement(true, async () => { assert.isTrue(await startDrag(rigger)); });

            await RiggerFlow.jumpOut(drone);
            await withUnconstrainedMovement(false, async () => { assert.isTrue(await startDrag(rigger)); });
        });

        it('stays put for a player', async () => {
            const { rigger, drone } = await createJumpedInRigger();

            await asPlayer(async () => { assert.isFalse(await move(rigger)); });

            await RiggerFlow.jumpOut(drone);
            await asPlayer(async () => { assert.isTrue(await move(rigger)); });
        });

        it('stays put for a GM who only drags or nudges it', async () => {
            const { rigger } = await createJumpedInRigger();

            await withUnconstrainedMovement(false, async () => {
                const warnings = await collectWarnings(async () => {
                    assert.isFalse(await move(rigger, 'dragging'));
                    assert.isFalse(await move(rigger, 'keyboard'));
                });
                assert.lengthOf(warnings, 2);
            });
        });

        it('can be moved by a GM with unconstrained movement', async () => {
            const { rigger } = await createJumpedInRigger();

            await withUnconstrainedMovement(true, async () => { assert.isTrue(await move(rigger)); });
        });

        it('follows regions and macros of the GM', async () => {
            const { rigger } = await createJumpedInRigger();

            await withUnconstrainedMovement(false, async () => { assert.isTrue(await move(rigger, 'api')); });
        });

        it('stays put for a player with unconstrained movement', async () => {
            const { rigger } = await createJumpedInRigger();

            await withUnconstrainedMovement(true, async () => asPlayer(async () => { assert.isFalse(await move(rigger)); }));
        });

        it('can be moved again when the vehicle is gone without a trace', async () => {
            const { rigger, drone } = await createJumpedInRigger();
            await drone.update({ system: { controlMode: 'autopilot' } });

            await asPlayer(async () => { assert.isTrue(await move(rigger)); });
        });
    });

    describe('The owned icons of a rigger', () => {
        for (const controlMode of ['autopilot', 'manual', 'remote', 'rigger'] as const) {
            it(`list a drone in ${controlMode} mode next to them`, async () => {
                const rigger = await factory.createRigger();
                const drone = await factory.createDrone({ system: { controlMode, driver: rigger.uuid } });

                const icons = MatrixTargetingFlow.prepareOwnIcons(rigger);

                assert.deepEqual(icons.map(({ document }) => document.uuid), [rigger.uuid, drone.uuid]);
                assert.isTrue(icons.every(target => target.icons.length === 0));
            });
        }

        it('show how a drone is controlled', async () => {
            const rigger = await factory.createRigger();
            const drone = await factory.createDrone({ system: { controlMode: 'remote', driver: rigger.uuid } });
            const sheet = rigger.sheet as SR5MatrixActorSheet;

            await sheet.render({ force: true });
            try {
                const row = sheet.element.querySelector(`[data-context-menu="owned-icon"][data-uuid="${drone.uuid}"]`);
                assert.exists(row?.querySelector('.control-mode[data-tooltip="SR5.ControlModes.Remote"]'));
            } finally {
                await sheet.close();
            }
        });
    });

    describe('Remote control', () => {
        it('makes whoever takes control the driver', async () => {
            const earlierDriver = await factory.createRigger();
            const rigger = await factory.createRigger();
            const drone = await factory.createDrone({ system: { driver: earlierDriver.uuid } });

            await RiggerFlow.setDroneControlMode(rigger, drone, 'remote');

            assert.equal(drone.system.driver, rigger.uuid);
        });

        it('adds no more drones to an RCC than it can handle', async () => {
            const rigger = await factory.createRigger();
            const rcc = await factory.createRcc(rigger, { rating: 1 });

            for (let count = 0; count < 4; count++) {
                await RiggerFlow.setDroneControlMode(rigger, await factory.createDrone(), 'remote');
            }

            assert.lengthOf(rcc.slaves, 3);
        });
    });
};
