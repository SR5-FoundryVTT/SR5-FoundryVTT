import { TestCreator } from "@/module/tests/TestCreator";
import { SR5TestFactory } from "./utils";
import { QuenchBatchContext } from "@ethaks/fvtt-quench";
import { BruteForceTest } from "@/module/tests/BruteForceTest";
import { OpposedBruteForceTest } from "@/module/tests/OpposedBruteForceTest";
import { SR5 } from '@/module/config';
import { SR5Actor } from "@/module/actor/SR5Actor";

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

    describe('Matrix Testing around placing Marks', () => {
        it('Target a host icon and place a mark on it', async () => {
            const host = await factory.createItem({ type: 'host', system: { rating: 1 } });
            const decker = await factory.createActor({
                type: 'character',
                system: {
                    attributes: { logic: { base: 10 } },
                    skills: { active: { cybercombat: { base: 10 } } }
                }
            });

            const test = await TestCreator.fromPackAction(SR5.packNames.MatrixActionsPack, 'brute_force', decker, testOptions) as BruteForceTest;
            test.data.iconUuid = host.uuid;
            await test.execute();

            const data = await OpposedBruteForceTest._getOpposedActionTestData(test.data, host, 'testMessageId');
            const documents = { item: host };
            const opposedTest = new OpposedBruteForceTest(data!, documents, testOptions);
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
                }
            });

            const test = await TestCreator.fromPackAction(SR5.packNames.MatrixActionsPack, 'brute_force', decker, testOptions) as BruteForceTest;
            test.data.iconUuid = ic.uuid;
            await test.execute();

            const data = await OpposedBruteForceTest._getOpposedActionTestData(test.data, ic, 'testMessageId');
            const documents = { actor: ic };
            const opposedTest = new OpposedBruteForceTest(data!, documents, testOptions);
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
        items: [{
            name: '#QUENCH Deck',
            type: 'device',
            system: { category: 'cyberdeck', technology: { rating: 4, equipped: true, wireless: silent ? 'silent' : 'online' } }
        }]
    });

    const createToken = async (actor: SR5Actor, data: Record<string, unknown> = {}) => {
        const scene = await factory.createScene({});
        const [token] = await scene.createEmbeddedDocuments('Token', [
            { name: '#QUENCH', actorId: actor.id, actorLink: false, ...data }
        ]) as TokenDocument[];
        return token;
    };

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
    });
};
