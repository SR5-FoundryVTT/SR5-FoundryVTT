import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { SR5Actor } from '@/module/actor/SR5Actor';
import type { SR5Combat } from '@/module/combat/SR5Combat';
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

    const combats: Combat.Stored[] = [];

    afterEach(async () => {
        for (const combat of combats.splice(0)) await combat.delete();
        await factory.destroy();
    });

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

        for (const [description, actorLink] of [['the token', true], ['the unlinked token', false]] as const) {
            it(`selects ${description} of the vehicle and moves the view there`, async function () {
                const scene = canvas.scene;
                if (!canvas.ready || !scene) return this.skip();

                const rigger = await factory.createRigger({ controlRig: 2 });
                const drone = await factory.createDrone();
                const { sceneX, sceneY, sceneWidth, sceneHeight, size } = canvas.dimensions!;
                const x = sceneX + Math.floor(sceneWidth / size / 2) * size;
                const y = sceneY + Math.floor(sceneHeight / size / 2) * size;
                const tokens = await scene.createEmbeddedDocuments('Token', [
                    { name: '#QUENCH Rigger', actorId: rigger.id, actorLink: true, x: sceneX, y: sceneY },
                    { name: '#QUENCH Drone', actorId: drone.id, actorLink, x, y },
                ]);
                const placeable = (actor: SR5Actor) => tokens.find(token => token.actorId === actor.id)!.object!;
                const vehicle = placeable(drone).actor!;
                try {
                    canvas.tokens!.activate();
                    placeable(rigger).control();
                    await canvas.animatePan({ x: sceneX, y: sceneY, duration: 0 });

                    await RiggerFlow.jumpIn(rigger, vehicle, { simMode: 'hot_sim' });

                    assert.deepEqual(canvas.tokens!.controlled.map(token => token.id), [placeable(drone).id]);
                    const { center } = placeable(drone);
                    const distance = () => Math.hypot(canvas.stage!.pivot.x - center.x, canvas.stage!.pivot.y - center.y);
                    for (let tries = 0; tries < 100 && distance() > 1; tries++) await new Promise(resolve => { setTimeout(resolve, 20); });
                    assert.isAtMost(distance(), 1);
                } finally {
                    await scene.deleteEmbeddedDocuments('Token', tokens.map(token => token.id!));
                }
            });
        }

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

    describe('In a combat', () => {
        /** Start a combat in which everybody has the initiative score given for them. */
        const startCombat = async (...entries: [actor: Actor.Stored, initiative: number | null][]) => {
            const combat = await Combat.create({}) as Combat.Stored;
            combats.push(combat);
            await combat.activate();
            await combat.createEmbeddedDocuments('Combatant', entries.map(([actor, initiative]) => ({ actorId: actor.id, initiative })));
            await combat.update({ round: 1, turn: 0 });
            const combatantOf = (actor: SR5Actor) => (combat as unknown as SR5Combat).getCombatantsByActor(actor as Actor.Stored)[0];
            return { combat: combat as unknown as SR5Combat, combatantOf };
        };

        const createParty = async () => {
            const rigger = await factory.createRigger({ controlRig: 2 });
            const drone = await factory.createDrone();
            const ganger = await factory.createRigger();
            return { rigger, drone, ganger };
        };

        /** What the combat tracker lists, from top to bottom. */
        const trackerRows = async () => {
            await ui.combat!.render({ force: true });
            return [...ui.combat!.element.querySelectorAll<HTMLElement>('li.combatant')].map(row => ({
                id: row.dataset.combatantId,
                initiative: row.querySelector<HTMLInputElement>('.initiative-input')?.value,
                isActive: row.classList.contains('active'),
                vehicles: [...row.querySelectorAll<HTMLElement>('.combatant-vehicle-badge')].map(badge => badge.dataset.combatantId),
                text: row.querySelector('.combatant-vehicle-name')?.textContent.trim(),
            }));
        };

        it('the rigger and the vehicle share one entry and one turn', async () => {
            const { rigger, drone, ganger } = await createParty();
            const { combat, combatantOf } = await startCombat([rigger, 25], [ganger, 20], [drone, 15]);
            assert.lengthOf(await trackerRows(), 3);

            await RiggerFlow.jumpIn(rigger, drone, { simMode: 'hot_sim' });

            assert.isNull(combatantOf(drone).initiative);
            const rows = await trackerRows();
            assert.deepEqual(rows.map(({ id, vehicles }) => [id, vehicles]), [
                [combatantOf(rigger).id, [combatantOf(drone).id]],
                [combatantOf(ganger).id, []],
            ]);
            assert.include(rows[0].text, drone.name);

            const turns: (string | null | undefined)[] = [];
            for (let count = 0; count < 4; count++) {
                turns.push(combat.combatant?.id);
                await combat.nextTurn();
            }
            const pass = [combatantOf(rigger).id, combatantOf(ganger).id];
            assert.deepEqual(turns, [...pass, ...pass]);
        });

        it('the vehicle never rolls or acts, also when the rigger joins later', async () => {
            const { rigger, drone, ganger } = await createParty();
            await RiggerFlow.jumpIn(rigger, drone, { simMode: 'hot_sim' });
            const { combat, combatantOf } = await startCombat([ganger, 20], [drone, 30]);
            assert.lengthOf(await trackerRows(), 2);
            assert.isTrue(combatantOf(drone).canAct());

            await combat.createEmbeddedDocuments('Combatant', [{ actorId: rigger.id, initiative: 10 }]);
            assert.lengthOf(await trackerRows(), 2);
            assert.isFalse(combatantOf(drone).canAct());

            await combat.resetAll();
            await combat.rollAll();
            assert.isNull(combatantOf(drone).initiative);
            assert.isNotNull(combatantOf(rigger).initiative);
        });

        it('a vehicle has its own entry while the rigger is not part of the combat', async () => {
            const { rigger, drone, ganger } = await createParty();
            const { combatantOf } = await startCombat([ganger, 20], [drone, 15]);

            await RiggerFlow.jumpIn(rigger, drone, { simMode: 'hot_sim' });

            assert.equal(combatantOf(drone).initiative, 15);
            assert.deepEqual((await trackerRows()).map(({ id }) => id), [combatantOf(ganger).id, combatantOf(drone).id]);
        });

        it('jumping out lets the vehicle roll, and act unless the rigger did in this pass', async () => {
            for (const hasActed of [false, true]) {
                const { rigger, drone, ganger } = await createParty();
                const { combat, combatantOf } = await startCombat([ganger, 30], [rigger, 20], [drone, 10]);
                await RiggerFlow.jumpIn(rigger, drone, { simMode: 'hot_sim' });
                await combat.update({ system: { pass: 2 } });
                if (hasActed) await combat.nextTurn();

                await RiggerFlow.jumpOut(drone);

                // Pilot 3 x 2 and 4D6, less 10 for the first pass.
                assert.isAtLeast(combatantOf(drone).initiative!, 0);
                assert.isAtMost(combatantOf(drone).initiative!, 20);
                assert.equal(combatantOf(drone).acted(), hasActed);
                assert.lengthOf(await trackerRows(), 3);
                await combat.delete();
                combats.length = 0;
            }
        });

        it('a vehicle whose rigger was thrown out waits for the next combat turn', async () => {
            const { rigger, drone, ganger } = await createParty();
            const { combat, combatantOf } = await startCombat([rigger, 25], [ganger, 20], [drone, 15]);
            await RiggerFlow.jumpIn(rigger, drone, { simMode: 'hot_sim' });

            await rollDialogs(() => RiggerFlow.ejectDriver(drone));
            assert.isNull(combatantOf(drone).initiative);
            assert.isFalse(combatantOf(drone).canAct());

            await combat.nextRound();
            assert.isNotNull(combatantOf(drone).initiative);
        });

        it('a deleted vehicle does not roll any more', async () => {
            const { rigger, drone, ganger } = await createParty();
            const { combat } = await startCombat([rigger, 25], [ganger, 20], [drone, 15]);
            await RiggerFlow.jumpIn(rigger, drone, { simMode: 'hot_sim' });

            const rolled: string[] = [];
            const { rollInitiative } = combat;
            combat.rollInitiative = async function (this: SR5Combat, ids, options) {
                rolled.push(...[ids].flat());
                return rollInitiative.call(this, ids, options);
            };
            await drone.delete();

            assert.isEmpty(rolled);
            assertInBody(rigger);
        });

        it('effects on the vehicle end with the turn of the rigger', async () => {
            const { rigger, drone, ganger } = await createParty();
            const { combat } = await startCombat([rigger, 60], [ganger, 20], [drone, 15]);
            const effect = new ActiveEffect.implementation(
                { name: 'Test', duration: { expiry: 'sr5MyActionEnd' } } as ActiveEffect.CreateData, { parent: drone }
            );
            assert.isFalse(effect.isExpiryEvent('sr5ActionPhaseEnd', { combat } as never));

            await RiggerFlow.jumpIn(rigger, drone, { simMode: 'hot_sim' });
            assert.isTrue(effect.isExpiryEvent('sr5ActionPhaseEnd', { combat } as never));

            await combat.nextTurn();
            assert.isFalse(effect.isExpiryEvent('sr5ActionPhaseEnd', { combat } as never));
        });

        it('what the vehicle does costs initiative of the rigger', async () => {
            const { rigger, drone } = await createParty();
            const { combatantOf } = await startCombat([rigger, 25], [drone, 15]);
            await RiggerFlow.jumpIn(rigger, drone, { simMode: 'hot_sim' });
            const before = combatantOf(rigger).initiative!;

            assert.isTrue(drone.combatActive);
            assert.equal(drone.combatInitiativeScore, before);
            await drone.changeCombatInitiative(-10);

            assert.equal(combatantOf(rigger).initiative, before - 10);
            assert.isNull(combatantOf(drone).initiative);
        });

        it('the turn of the rigger is also a new one for the vehicle', async () => {
            const { rigger, drone, ganger } = await createParty();
            const { combat, combatantOf } = await startCombat([ganger, 30], [rigger, 25], [drone, 15]);
            await RiggerFlow.jumpIn(rigger, drone, { simMode: 'hot_sim' });
            await drone.addRecoil(3);
            await combatantOf(drone).update({ system: { attackedLastTurn: true } });

            await combat.nextTurn();
            assert.equal(combat.combatant?.id, combatantOf(rigger).id);
            assert.equal(drone.system.values.recoil.base, 3);
            assert.isFalse(combatantOf(drone).system.attackedLastTurn);

            await combatantOf(rigger).turnUpdate(1);
            assert.equal(drone.system.values.recoil.base, 0);
        });

        it('players see the vehicle of a hidden rigger as an entry of its own', async () => {
            const { rigger, drone, ganger } = await createParty();
            const { combatantOf } = await startCombat([rigger, 25], [ganger, 20], [drone, 15]);
            await RiggerFlow.jumpIn(rigger, drone, { simMode: 'hot_sim' });
            await combatantOf(rigger).update({ hidden: true });
            await factory.createPlayer({ owned: [ganger], others: [rigger, drone] });

            await asPlayer(async () => {
                const rows = await trackerRows();
                assert.deepEqual(rows.map(({ id, vehicles }) => [id, vehicles]), [
                    [combatantOf(drone).id, []],
                    [combatantOf(ganger).id, []],
                ]);
                assert.isTrue(rows[0].isActive);
                assert.equal(rows[0].initiative, String(combatantOf(rigger).initiative));
            });
            assert.lengthOf(await trackerRows(), 2);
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
