import { TestCreator } from "@/module/tests/TestCreator";
import { SR5TestFactory } from "./utils";
import { setHits } from "./RiggerTestFactory";
import { QuenchBatchContext } from "@ethaks/fvtt-quench";
import { BruteForceTest } from "@/module/tests/BruteForceTest";
import { OpposedBruteForceTest } from "@/module/tests/OpposedBruteForceTest";
import { SR5 } from '@/module/config';
import { SR5Actor } from "@/module/actor/SR5Actor";
import type { SR5MatrixActorSheet } from "@/module/actor/sheets/SR5MatrixActorSheet";
import { SR5Item } from "@/module/item/SR5Item";
import { MatrixAttackFlow } from "@/module/flows/MatrixAttackFlow";
import { MatrixTargetingFlow } from "@/module/flows/MatrixTargetingFlow";
import { OverwatchFlow } from "@/module/flows/OverwatchFlow";
import { ActionResultFlow } from "@/module/item/flows/ActionResultFlow";
import { MatrixNetworkFlow } from "@/module/item/flows/MatrixNetworkFlow";
import { SocketMessage } from "@/module/sockets";
import { ModifiableValue } from "@/module/mods/ModifiableValue";
import { HackOnTheFlyTest } from "@/module/tests/HackOnTheFlyTest";
import { MatrixDefenseTest } from "@/module/tests/MatrixDefenseTest";
import { MatrixResistTest } from "@/module/tests/MatrixResistTest";
import { MatrixTest } from "@/module/tests/MatrixTest";
import { OpposedHackOnTheFlyTest } from "@/module/tests/OpposedHackOnTheFlyTest";

export const shadowrunMatrixTesting = (context: QuenchBatchContext) => {
    const factory = new SR5TestFactory();
    const { describe, it, after } = context;
    const assert: Chai.AssertStatic = context.assert;

    after(async function () {
        // Deleting the scenes, actors and items of this batch takes longer than a single test.
        this.timeout(30000);
        await factory.destroy();
    });

    const testOptions = { showDialog: false, showMessage: false };

    const cyberdeck = ({ silent = false } = {}) => ({
        name: '#QUENCH Deck',
        type: 'device' as const,
        system: {
            category: 'cyberdeck' as const,
            atts: { att1: { value: 5 }, att2: { value: 4 } },
            technology: { rating: 4, equipped: true, wireless: silent ? 'silent' as const : 'online' as const },
        },
    });

    describe('Networks of a character', () => {
        it('list a network once and name every SIN that gives access', async () => {
            const grid = await factory.createItem({ type: 'grid', system: { category: 'local' } });
            const actor = await factory.createActor({ type: 'character' });
            await actor.createEmbeddedDocuments('Item', ['Alice', 'Bob'].map(name => (
                { type: 'sin' as const, name, system: { networks: [grid.uuid] } }
            )));

            const networks = MatrixNetworkFlow.getNetworksForCharacter(actor).filter(network => network.uuid === grid.uuid);
            assert.lengthOf(networks, 1);
            assert.sameMembers(MatrixNetworkFlow.getSinNamesByNetwork(actor)[grid.uuid], ['Alice', 'Bob']);
        });
    });

    describe('Matrix Testing around placing Marks', () => {
        it('Target a host icon and place a mark on it', async () => {
            const host = await factory.createItem({ type: 'host', system: { rating: 1 } });
            const decker = await factory.createActor({
                type: 'character',
                system: {
                    attributes: { logic: { base: 10 } },
                    skills: { active: { cybercombat: { base: 10 } } }
                },
                items: [cyberdeck()],
            });

            const test = await TestCreator.fromPackAction(SR5.packNames.MatrixActionsPack, 'brute_force', decker, testOptions) as BruteForceTest;
            test.data.iconUuid = host.uuid;
            setHits(test, 1);
            await test.execute();

            const data = await OpposedBruteForceTest._getOpposedActionTestData(test.data, host, 'testMessageId');
            const documents = { item: host };
            const opposedTest = new OpposedBruteForceTest(data!, documents, testOptions);
            setHits(opposedTest, 0);
            await opposedTest.execute();

            // TODO: In this case, does placing a mark on the host place marks on all it's devices?! or all icons?! What about personas?

            const marksData = decker.marksData ?? [];

            assert.lengthOf(marksData, 1);
        });

        it('Target a host IC and place a mark on it and the host', async () => {
            const host = await factory.createItem({ type: 'host', system: { rating: 1 } });
            const ic = await factory.createActor({ type: 'ic' });
            await ic.connectNetwork(host);
            const decker = await factory.createActor({
                type: 'character',
                system: {
                    attributes: { logic: { base: 10 } },
                    skills: { active: { cybercombat: { base: 10 } } }
                },
                items: [cyberdeck()],
            });

            const test = await TestCreator.fromPackAction(SR5.packNames.MatrixActionsPack, 'brute_force', decker, testOptions) as BruteForceTest;
            test.data.iconUuid = ic.uuid;
            setHits(test, 1);
            await test.execute();

            const data = await OpposedBruteForceTest._getOpposedActionTestData(test.data, ic, 'testMessageId');
            const documents = { actor: ic };
            const opposedTest = new OpposedBruteForceTest(data!, documents, testOptions);
            setHits(opposedTest, 0);
            await opposedTest.execute();

            const marksData = decker.marksData ?? [];

            assert.lengthOf(marksData, 2);
        });

        it('Target a host device and place a mark on it and the host', async () => {
            const host = await factory.createItem({ type: 'host', system: { rating: 1 } });
            const device = await factory.createItem({ type: 'device' });
            await host.addSlave(device);

            const decker = await factory.createActor({ type: 'character' });

            await decker.setMarks(device, 1);

            const marksData = decker.marksData ?? []; 

            assert.lengthOf(marksData, 2);

            const markUuids = [host.uuid, device.uuid];
            for (const {marks, uuid} of marksData){
                assert.equal(marks, 1);
                assert.include(markUuids, uuid);
            }
        });

        it('Target a (gitter) device and place a mark on it', async () => {
            const device = await factory.createItem({ type: 'device' });
            const decker = await factory.createActor({ type: 'character' });
            await decker.setMarks(device, 1);

            const marks = decker.marksData; 
            assert.lengthOf(Object.keys(marks ?? {}), 1);
        });

        it('Target a pan device and place a mark on it and the master/controller', async () => {
            const device = await factory.createItem({ type: 'device' });
            const controller = await factory.createItem({ type: 'device', system: { category: 'commlink' } });
            const decker = await factory.createActor({ type: 'character' });

            await controller.addSlave(device);
            await decker.setMarks(device, 1);

            const marksData = decker.marksData ?? []; 
            assert.lengthOf(marksData, 2);

            const markUuids = [device.uuid, controller.uuid];
            for (const {marks, uuid} of marksData) {
                assert.equal(marks, 1);
                assert.include(markUuids, uuid);
            }
        });
    });

    /** A character with a persona device. */
    const createDecker = async ({ hotSim = false, silent = false } = {}) => factory.createActor({
        type: 'character',
        system: { matrix: { hot_sim: hotSim } },
        items: [cyberdeck({ silent })],
    });

    /** A character whose persona runs on a device without Attack and Sleaze. */
    const createRccUser = async () => factory.createActor({
        type: 'character',
        items: [{
            name: '#QUENCH RCC',
            type: 'device',
            system: { category: 'rcc', technology: { rating: 4, equipped: true } },
        }],
    });

    const createToken = async (actor: SR5Actor, data: Record<string, unknown> = {}) => {
        const scene = await factory.createScene({});
        const [token] = await scene.createEmbeddedDocuments('Token', [
            { name: '#QUENCH', actorId: actor.id, actorLink: false, ...data }
        ]) as TokenDocument[];
        return token;
    };

    /** Run an action of the source against the target icon. */
    const runAction = async (action: string, source: SR5Actor, target: SR5Actor | SR5Item, pack: string = SR5.packNames.MatrixActionsPack) => {
        const test = await TestCreator.fromPackAction(pack, action, source, testOptions) as MatrixTest;
        test.data.iconUuid = target.uuid!;
        await test.execute();
        return test;
    };

    /** Oppose an action with fixed hits on both sides, without processing the opposed result. */
    const opposeWithHits = async <T extends typeof OpposedBruteForceTest | typeof OpposedHackOnTheFlyTest | typeof MatrixDefenseTest>(
        testCls: T, attack: MatrixTest, target: SR5Actor | SR5Item, attackerHits: number, defenderHits: number
    ) => {
        attack.data.values.hits.value = attackerHits;
        attack.data.values.netHits.value = attackerHits;

        const data = await testCls._getOpposedActionTestData(attack.data, target as SR5Actor, 'testMessageId');
        const opposed = new testCls(data as never, { source: target }, testOptions) as InstanceType<T>;
        await opposed.populateTests();
        await opposed.populateDocuments();

        opposed.data.values.hits.value = defenderHits;
        opposed.data.values.netHits = opposed.calculateNetHits();
        opposed.data.values.againstNetHits = opposed.calculateAgainstNetHits();
        return opposed;
    };

    /** Run an action as a player, who owns nothing and isn't a GM. */
    const asPlayer = async <T>(action: () => T | Promise<T>): Promise<T> => {
        const user = game.user!;
        // Shadows the prototype method that isGM goes through.
        user.hasRole = (role: keyof typeof CONST.USER_ROLES | CONST.USER_ROLES) =>
            (typeof role === 'string' ? CONST.USER_ROLES[role] : role) <= CONST.USER_ROLES.PLAYER;
        try {
            return await action();
        } finally {
            delete (user as any).hasRole;
        }
    };

    /** Run an action and delete the chat messages it created. */
    const withoutNewMessages = async (action: () => Promise<void>) => {
        const before = new Set(game.messages!.map(message => message.id));
        try {
            await action();
        } finally {
            const created = game.messages!.map(message => message.id!).filter(id => !before.has(id));
            await ChatMessage.deleteDocuments(created);
        }
    };

    describe('Devices without Attack or Sleaze', () => {
        /** Roll an action, and tell if it was rolled and which errors the user got. */
        const attempt = async (action: string, actor: SR5Actor) => {
            const notifications = ui.notifications as { error: (message: string) => unknown };
            const errors: string[] = [];
            Object.defineProperty(notifications, 'error', { value: (message: string) => errors.push(message), configurable: true });
            try {
                const test = await TestCreator.fromPackAction(SR5.packNames.MatrixActionsPack, action, actor, testOptions) as MatrixTest;
                await test.execute();
                return { test, errors, rolled: test.rolls.length > 0 };
            } finally {
                delete (notifications as { error?: unknown }).error;
            }
        };

        const sheetActions = async (actor: SR5Actor) => {
            const actions = await (actor.sheet as unknown as SR5MatrixActorSheet)._prepareMatrixActions();
            return actions.map(({ action }) => action.name);
        };

        it("can't do what is limited by these ratings", async () => {
            const actor = await createRccUser();

            for (const action of ['brute_force', 'hack_on_the_fly', 'set_data_bomb']) {
                const { rolled, errors } = await attempt(action, actor);
                assert.isFalse(rolled, action);
                assert.lengthOf(errors, 1, action);
            }
        });

        it('can do everything else', async () => {
            const { rolled, errors } = await attempt('matrix_perception', await createRccUser());

            assert.isTrue(rolled);
            assert.isEmpty(errors);
        });

        it('still defend against actions that ask for them', async () => {
            const actor = await createRccUser();
            const attack = await runAction('data_spike', await createDecker(), actor);
            const defense = await opposeWithHits(MatrixDefenseTest, attack, actor, 2, 0);
            defense.data.action.limit.attribute = 'sleaze';
            await withoutNewMessages(async () => { await defense.execute(); });

            assert.isNotEmpty(defense.rolls);
        });

        it('control other devices with their Data Processing, and a deck with its Sleaze', async () => {
            const withRcc = await attempt('control_device', await createRccUser());
            assert.isTrue(withRcc.rolled);
            assert.equal(withRcc.test.data.action.limit.attribute, 'data_processing');
            assert.equal(withRcc.test.limit.value, 4);

            const withDeck = await attempt('control_device', await createDecker());
            assert.isTrue(withDeck.rolled);
            assert.equal(withDeck.test.data.action.limit.attribute, 'sleaze');
            assert.equal(withDeck.test.limit.value, 4);
        });

        it('control no other devices without any device', async () => {
            const actor = await factory.createActor({ type: 'character' });

            const { rolled, errors } = await attempt('control_device', actor);
            assert.isFalse(rolled);
            assert.lengthOf(errors, 1);
            assert.notInclude(await sheetActions(actor), 'Control Device');
        });

        it('do not stop technomancers, who have these ratings themselves', async () => {
            const actor = await factory.createActor({
                type: 'character',
                system: { special: 'resonance', attributes: { charisma: { base: 3 }, intuition: { base: 3 }, resonance: { base: 3 } } },
            });

            for (const action of ['brute_force', 'hack_on_the_fly', 'control_device']) {
                const { test, rolled, errors } = await attempt(action, actor);
                assert.isTrue(rolled, action);
                assert.isEmpty(errors, action);
                assert.equal(test.limit.value, 3, action);
            }
        });

        it('are only offered the actions they can do', async () => {
            const withRcc = await sheetActions(await createRccUser());
            assert.include(withRcc, 'Control Device');
            assert.notInclude(withRcc, 'Brute Force');
            assert.notInclude(withRcc, 'Hack on the Fly');

            assert.includeMembers(await sheetActions(await createDecker()), ['Control Device', 'Brute Force', 'Hack on the Fly']);
        });
    });

    describe('Matrix icon targeting', () => {
        it('keeps a picked host when a token is targeted', async () => {
            const host = await factory.createItem({ type: 'host', system: { rating: 1 } });
            const decker = await createDecker();
            const token = await createToken(await createDecker());

            const test = await TestCreator.fromPackAction(SR5.packNames.MatrixActionsPack, 'brute_force', decker, testOptions) as BruteForceTest;
            test.data.targetUuids = [token.actor!.uuid!];
            // The same order as picking an icon in the sheet list and then rolling.
            await test.addTarget(host);
            await test.execute();

            assert.strictEqual(test.data.iconUuid, host.uuid);
            assert.strictEqual(test.icon?.uuid, host.uuid);
            assert.isUndefined(test.persona);
        });

        it('targets the token when no icon was picked', async () => {
            const decker = await createDecker();
            const token = await createToken(await createDecker());

            const test = await TestCreator.fromPackAction(SR5.packNames.MatrixActionsPack, 'brute_force', decker, testOptions) as BruteForceTest;
            test.data.targetUuids = [token.actor!.uuid!];
            test.data.iconUuid = undefined;
            await test.populateDocuments();
            await test.populateDocuments();

            assert.strictEqual(test.persona?.uuid, token.actor!.uuid);
            assert.strictEqual(test.data.iconUuid, test.icon?.uuid);
        });

        it('leaves hidden tokens and icons running silent out of the host list', async () => {
            const host = await factory.createItem({ type: 'host', system: { rating: 1 } });
            const decker = await createDecker();
            const visible = await createDecker();
            const silent = await createDecker({ silent: true });
            const hiddenIC = (await createToken(await factory.createActor({ type: 'ic' }), { hidden: true })).actor!;
            const shownIC = (await createToken(await factory.createActor({ type: 'ic' }))).actor!;
            for (const actor of [decker, visible, silent, hiddenIC, shownIC]) await actor.connectNetwork(host);

            const listed = () => MatrixTargetingFlow.prepareHostTargets(decker).map(target => target.document.uuid);

            assert.sameMembers(await asPlayer(listed), [visible.uuid, shownIC.uuid]);
            // The GM sees hidden tokens, but no more icons running silent than a player.
            assert.sameMembers(listed(), [visible.uuid, shownIC.uuid, hiddenIC.uuid]);
        });

        it('leaves out connected IC whose tokens on the scene are all hidden', async function () {
            if (!canvas.scene) return this.skip();

            const host = await factory.createItem({ type: 'host', system: { rating: 1 } });
            const decker = await createDecker();
            const ic = await factory.createActor({ type: 'ic' });
            await decker.connectNetwork(host);
            await ic.connectNetwork(host);

            const tokens = await canvas.scene.createEmbeddedDocuments('Token', [
                { name: '#QUENCH', actorId: ic.id, actorLink: false, hidden: true }
            ]);
            try {
                const listed = await asPlayer(() => MatrixTargetingFlow.prepareHostTargets(decker));
                assert.isEmpty(listed);
            } finally {
                await canvas.scene.deleteEmbeddedDocuments('Token', tokens.map(token => token.id!));
            }
        });
    });

    describe('Matrix opposed tests', () => {
        it('prompts the target of Brute Force to resist damage for two net hits', async () => {
            const decker = await createDecker();
            const target = await createDecker();
            const host = await factory.createItem({ type: 'host', system: { rating: 1 } });

            const original = TestCreator.fromOpposedTestResistTest;
            const prompted: [string, number][] = [];
            TestCreator.fromOpposedTestResistTest = async (opposed, options) => {
                const resist = await original.call(TestCreator, opposed, options) as MatrixResistTest;
                prompted.push([(opposed as OpposedBruteForceTest).icon.uuid!, resist.data.incomingDamage.value]);
                return resist;
            };

            try {
                await withoutNewMessages(async () => {
                    for (const [icon, netHits] of [[target, 1], [host, 4], [target, 2]] as const) {
                        const attack = await runAction('brute_force', decker, icon);
                        const opposed = await opposeWithHits(OpposedBruteForceTest, attack, icon, netHits, 0);
                        await opposed.processFailure();
                        await opposed.afterFailure();
                    }
                });
            } finally {
                TestCreator.fromOpposedTestResistTest = original;
            }

            // Not for 1 net hit (0 DV), and not for a host, which takes no Matrix damage (SR5 p. 229).
            assert.deepEqual(prompted, [[target.uuid!, 1]]);
        });

        it('gives the hacker one mark after a failed Hack on the Fly for three marks', async () => {
            const decker = await createDecker();
            const host = await factory.createItem({ type: 'host', system: { rating: 1 } });

            const attack = await runAction('hack_on_the_fly', decker, host);
            (attack as HackOnTheFlyTest).data.marks = 3;
            const opposed = await opposeWithHits(OpposedHackOnTheFlyTest, attack, host, 0, 2);
            await opposed.processSuccess();

            assert.strictEqual(host.getMarksPlaced(decker.uuid!), 1);
        });

        it('posts no damage card for a tied Matrix attack', async () => {
            const decker = await createDecker();
            const target = await createDecker();
            const attack = await runAction('data_spike', decker, target);

            const original = MatrixAttackFlow.sendFailedAttackActionMessage;
            const damage: number[] = [];
            MatrixAttackFlow.sendFailedAttackActionMessage = async (templateData) => { damage.push(templateData.damage.value); };
            try {
                const tied = await opposeWithHits(MatrixDefenseTest, attack, target, 2, 2);
                await MatrixAttackFlow.determineMatrixFailedAttack(tied);
                assert.isEmpty(damage);

                const won = await opposeWithHits(MatrixDefenseTest, attack, target, 2, 3);
                await MatrixAttackFlow.determineMatrixFailedAttack(won);
                assert.deepEqual(damage, [1]);
            } finally {
                MatrixAttackFlow.sendFailedAttackActionMessage = original;
            }
        });

        it('leaves hot-sim, running silent and the public grid out of defense tests', async () => {
            const grid = await factory.createItem({ type: 'grid', system: { category: 'public' } });
            const decker = await createDecker({ hotSim: true, silent: true });
            const target = await createDecker({ hotSim: true, silent: true });
            await decker.connectNetwork(grid);
            await target.connectNetwork(grid);
            const parts = ['SR5.HotSim', 'SR5.RunningSilent', 'SR5.PublicGrid'];
            const applied = (test: MatrixTest | MatrixDefenseTest) =>
                test.data.pool.changes.map(change => change.name).filter(name => parts.includes(name));

            const attack = await runAction('data_spike', decker, target);
            assert.sameMembers(applied(attack), parts);

            const defense = await opposeWithHits(MatrixDefenseTest, attack, target, 2, 0);
            // A defense saved in a chat message before this may still carry one.
            ModifiableValue.addUnique(defense.data.pool, 'SR5.HotSim', 2);
            await defense._prepareExecution();

            assert.isEmpty(applied(defense));
        });

        it('offers no Intervene defense, and still rolls a defense saved with it', async () => {
            const decker = await createDecker();
            const target = await createDecker();
            const master = await factory.createItem({ type: 'device', system: { category: 'commlink' } });
            const slave = await factory.createItem({ type: 'device' });
            await master.addSlave(slave);

            const attack = await runAction('data_spike', decker, target);
            const defense = await opposeWithHits(MatrixDefenseTest, attack, target, 2, 0);
            defense.against.item = slave;
            defense.prepareActiveDefense();
            assert.deepEqual(Object.keys(defense.data.activeDefenses), ['full_defense']);

            const saved = new MatrixDefenseTest({ ...defense.data, activeDefense: 'intervene' }, { source: target }, testOptions);
            await withoutNewMessages(async () => { await saved.execute(); });
            assert.isUndefined(saved.data.iniMod);
        });
    });

    describe('Overwatch', () => {
        it('gives IC no Overwatch Score', async () => {
            const host = await factory.createItem({ type: 'host', system: { rating: 1 } });
            const ic = await factory.createActor({ type: 'ic' });
            await ic.connectNetwork(host);
            const target = await createDecker();
            const attack = await runAction('killer', ic, target, SR5.packNames.ICActionsPack);

            const defense = await opposeWithHits(MatrixDefenseTest, attack, target, 2, 3);
            await OverwatchFlow.addOverwatchScoreFromIllegalMatrixAction(defense);

            assert.strictEqual(ic.getOverwatchScore(), 0);
        });

        it('still gives a decker Overwatch Score for an illegal action', async () => {
            const decker = await createDecker();
            const target = await createDecker();
            const attack = await runAction('data_spike', decker, target);

            const defense = await opposeWithHits(MatrixDefenseTest, attack, target, 2, 3);
            await OverwatchFlow.addOverwatchScoreFromIllegalMatrixAction(defense);

            assert.strictEqual(decker.getOverwatchScore(), 3);
            await decker.setOverwatchScore(0);
        });

        /** Converge on an actor and use the button on its message with no token selected. */
        const forceReboot = async (actor: SR5Actor) => {
            await OverwatchFlow.executeOverwatchConvergence(actor);
            const message = game.messages!.contents.at(-1)!;
            await ActionResultFlow.executeResult('forceReboot', { messageId: message.id!, event: new Event('click'), element: $('<span>') });
        };

        it('reboots the actor named in the convergence message when no token is selected', async () => {
            const decker = await createDecker();
            await decker.setOverwatchScore(40);

            await withoutNewMessages(async () => forceReboot(decker));

            assert.strictEqual(decker.getOverwatchScore(), 0);
        });

        it('reboots an unlinked token actor, not the actor it was made from', async () => {
            const decker = await createDecker();
            const token = await createToken(decker);
            await decker.setOverwatchScore(10);
            await token.actor!.setOverwatchScore(40);

            await withoutNewMessages(async () => forceReboot(token.actor!));

            assert.strictEqual(token.actor!.getOverwatchScore(), 0);
            assert.strictEqual(decker.getOverwatchScore(), 10);
            await decker.setOverwatchScore(0);
        });

        it('lets no player reboot an actor they do not own', async () => {
            const decker = await createDecker();
            await decker.setOverwatchScore(40);
            // Creating the actor made this user its owner.
            await decker.update({ ownership: { [game.user!.id!]: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE } });

            // A player's storage writes are forwarded to the GM.
            const emit = SocketMessage.emitForGM;
            const forwarded: string[] = [];
            SocketMessage.emitForGM = (type) => { forwarded.push(type); };
            try {
                await withoutNewMessages(async () => asPlayer(async () => forceReboot(decker)));
            } finally {
                SocketMessage.emitForGM = emit;
            }

            assert.isEmpty(forwarded);
            assert.strictEqual(decker.getOverwatchScore(), 40);
            await decker.setOverwatchScore(0);
        });

        it('warns when the actor to reboot is gone', async () => {
            const original = ui.notifications!.warn;
            const warnings: string[] = [];
            ui.notifications!.warn = (message: string) => { warnings.push(message); return 0 as never; };
            try {
                await withoutNewMessages(async () => {
                    const message = await ChatMessage.create({ content: '#QUENCH', speaker: { alias: '#QUENCH' } });
                    await ActionResultFlow.executeResult('forceReboot', { messageId: message!.id!, event: new Event('click'), element: $('<span>') });
                });
            } finally {
                ui.notifications!.warn = original;
            }

            assert.deepEqual(warnings, ['SR5.Errors.NoAvailableActorFound']);
        });
    });

    describe('IC damage for marks', () => {
        /** The damage Killer IC adds for marks on a decker, after its host marked the given icon twice. */
        const markDamage = async (ic: SR5Actor, markOn: 'persona' | 'device') => {
            const host = await factory.createItem({ type: 'host', system: { rating: 3 } });
            await ic.connectNetwork(host);
            const decker = await createDecker();
            await ic.setMarks(markOn === 'persona' ? decker : decker.getMatrixDevice(), 2);

            const attack = await runAction('killer', ic, decker, SR5.packNames.ICActionsPack);
            return attack.data.damage.changes.find(change => change.name === 'SR5.Marks')?.value;
        };

        it('adds 2 DV per mark its host has on the persona or its device', async () => {
            assert.strictEqual(await markDamage(await factory.createActor({ type: 'ic' }), 'persona'), 4);
            assert.strictEqual(await markDamage(await factory.createActor({ type: 'ic' }), 'device'), 4);
        });

        it('adds it for IC on an unlinked token', async () => {
            const token = await createToken(await factory.createActor({ type: 'ic' }));
            assert.strictEqual(await markDamage(token.actor!, 'persona'), 4);
        });

        /** A host, a decker it marked twice and an unlinked token of IC connected to it from the sidebar. */
        const createMarkedHost = async () => {
            const host = await factory.createItem({ type: 'host', system: { rating: 3 } });
            const ic = await factory.createActor({ type: 'ic' });
            await ic.connectNetwork(host);
            const decker = await createDecker();
            await host.setMarks(decker, 2);
            return { decker, ic: (await createToken(ic)).actor! };
        };

        const damageForMarks = async (ic: SR5Actor, target: SR5Actor | SR5Item) => {
            const attack = await runAction('killer', ic, target, SR5.packNames.ICActionsPack);
            return attack.data.damage.changes.find(change => change.name === 'SR5.Marks')?.value;
        };

        it('adds it for an unlinked token of IC connected from the sidebar', async () => {
            const { decker, ic } = await createMarkedHost();
            assert.strictEqual(await damageForMarks(ic, decker), 4);
        });

        it('counts the marks on a persona for its device, but no other device', async () => {
            const { decker, ic } = await createMarkedHost();
            const [other] = await decker.createEmbeddedDocuments('Item', [{ name: '#QUENCH Other', type: 'device' }]) as SR5Item[];

            assert.strictEqual(await damageForMarks(ic, decker.getMatrixDevice()!), 4);
            assert.isUndefined(await damageForMarks(ic, other));
        });
    });
};
