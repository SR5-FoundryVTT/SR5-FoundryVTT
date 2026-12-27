import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { Helpers } from '@/module/helpers';
import { TestCreator } from '@/module/tests/TestCreator';
import { SR5Actor } from '@/module/actor/SR5Actor';
import { SR5TestFactory } from './utils';
import { OpposedSummonSpiritTest } from '@/module/tests/OpposedSummonSpiritTest';
import { OpposedCompileSpriteTest } from '@/module/tests/OpposedCompileSpriteTest';
import { OpposedTestData } from '@/module/tests/OpposedTest';
import { OpposedTest } from '@/module/tests/OpposedTest';
import { ResistTestDataFlow } from '@/module/tests/flows/ResistTestDataFlow';
import { SuccessTest } from '@/module/tests/SuccessTest';

type OpposedCallInClass = typeof OpposedSummonSpiritTest | typeof OpposedCompileSpriteTest;

function createOpposedTestData(opposedType: string, againstType: string) {
    const data = TestCreator._minimalTestData() as OpposedTestData;
    data.type = opposedType;
    data.previousMessageId = 'test-message-id';
    data.against = TestCreator._minimalTestData();
    data.against.type = againstType;
    return data;
}

function createAgainstData(sourceActorUuid = '', sourceUuid = '') {
    const data = TestCreator._minimalTestData();
    data.sourceActorUuid = sourceActorUuid;
    data.sourceUuid = sourceUuid;
    return data;
}

async function runWithPatches(
    cls: OpposedCallInClass,
    againstType: string,
    selectedActors: SR5Actor[],
    againstData: any,
): Promise<{ capturedDocument: any; executeCount: number; getOpposedCount: number }> {
    const clsAny = cls as any;
    const originalGetOpposed = clsAny._getOpposedActionTestData;
    const originalExecute = Reflect.get(cls.prototype, 'execute');
    const originalSelectedActors = Helpers.getSelectedActorsOrCharacter.bind(Helpers);

    let capturedDocument: any = null;
    let executeCount = 0;
    let getOpposedCount = 0;

    clsAny._getOpposedActionTestData = (_againstData, document) => {
        capturedDocument = document;
        getOpposedCount += 1;
        return Promise.resolve(createOpposedTestData(cls.name, againstType));
    };

    cls.prototype.execute = function () {
        executeCount += 1;
        return Promise.resolve(this as never);
    };

    Helpers.getSelectedActorsOrCharacter = () => selectedActors;

    try {
        await cls.executeMessageAction(againstData, 'test-message-id', { showDialog: false, showMessage: false, rollMode: 'public' });
    } finally {
        clsAny._getOpposedActionTestData = originalGetOpposed;
        cls.prototype.execute = originalExecute;
        Helpers.getSelectedActorsOrCharacter = originalSelectedActors;
    }

    return { capturedDocument, executeCount, getOpposedCount };
}

export const shadowrunOpposedCallInMessageActionTesting = (context: QuenchBatchContext) => {
    const factory = new SR5TestFactory();
    const { describe, it, after } = context;
    const assert: Chai.AssertStatic = context.assert;

    after(async () => {
        await factory.destroy();
    });

    const scenarios: { label: string; cls: OpposedCallInClass; againstType: string }[] = [
        { label: 'summoning', cls: OpposedSummonSpiritTest, againstType: 'SummonSpiritTest' },
        { label: 'compilation', cls: OpposedCompileSpriteTest, againstType: 'CompileSpriteTest' },
    ];

    for (const { label, cls, againstType } of scenarios) {
        describe(`Opposed ${label} message action`, () => {
            it('executes once using sourceActorUuid without selected actors', async () => {
                const sourceActor = await factory.createActor({ type: 'character' });
                const againstData = createAgainstData(sourceActor.uuid || '', '');

                const result = await runWithPatches(cls, againstType, [], againstData);

                assert.strictEqual(result.executeCount, 1);
                assert.strictEqual(result.getOpposedCount, 1);
                assert.strictEqual(result.capturedDocument?.uuid, sourceActor.uuid);
            });

            it('shows error and does not execute when all resolution paths are empty', async () => {
                const originalCharacterId = game.user?.character?.id ?? null;
                await game.user?.update({ character: null });

                const notifications = ui.notifications as any;
                const originalError = notifications?.error;
                let errors = 0;
                notifications.error = () => {
                    errors += 1;
                };

                try {
                    const againstData = createAgainstData('', '');
                    const result = await runWithPatches(cls, againstType, [], againstData);

                    assert.strictEqual(result.executeCount, 0);
                    assert.strictEqual(result.getOpposedCount, 0);
                    assert.strictEqual(errors, 1);
                } finally {
                    notifications.error = originalError;
                    await game.user?.update({ character: originalCharacterId });
                }
            });
        });
    }

    describe('Several targets', () => {
        /** Run a message action for two actors, of which the first gives no test data. */
        const rolledBy = async (run: (testClass: typeof SuccessTest, actors: SR5Actor[]) => Promise<void>) => {
            const actors = [await factory.createActor({ type: 'character' }), await factory.createActor({ type: 'character' })];
            const rolled: (string | null | undefined)[] = [];
            const prepare = (_againstData: unknown, document: SR5Actor) =>
                Promise.resolve(document.id === actors[0].id ? undefined : createOpposedTestData('OpposedTest', 'SuccessTest'));

            class RecordingTest extends OpposedTest {
                static override _getOpposedActionTestData = prepare as any;
                static override _getResistActionTestData = prepare as any;
                override execute() {
                    rolled.push(this.source?.id);
                    return Promise.resolve(this);
                }
            }

            await run(RecordingTest as unknown as typeof SuccessTest, actors);
            return { rolled, actors };
        };
        const options = { showDialog: false, showMessage: false };

        it('get their opposed test after one without data', async () => {
            const getTargets = Helpers.getOpposedTestTargets;
            try {
                const { rolled, actors } = await rolledBy(async (testClass, targets) => {
                    Helpers.getOpposedTestTargets = () => Promise.resolve(targets);
                    await testClass.executeMessageAction(createAgainstData(), 'test-message-id', options);
                });
                assert.deepEqual(rolled, [actors[1].id]);
            } finally {
                Helpers.getOpposedTestTargets = getTargets;
            }
        });

        it('get their resist test after one without data', async () => {
            const { rolled, actors } = await rolledBy(async (testClass, targets) => {
                await ResistTestDataFlow.executeMessageAction(testClass, createAgainstData() as any, 'test-message-id', targets, options);
            });
            assert.deepEqual(rolled, [actors[1].id]);
        });

        it('are found through their tokens without an error in the log', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const scene = await factory.createScene({ tokens: [{ name: '#QUENCH', actorId: actor.id, x: 0, y: 0 }] } as any);
            const token = scene.tokens.contents[0];
            const againstData = createAgainstData();
            againstData.targetUuids = [token.uuid];
            const errors: unknown[] = [];
            const logError = console.error;
            console.error = (...args: unknown[]) => { errors.push(args[0]); };

            try {
                const documents = await Helpers.getTestTargetDocuments(againstData);
                assert.deepEqual(documents.map(({ uuid }) => uuid), [token.actor!.uuid]);
            } finally {
                console.error = logError;
            }
            assert.deepEqual(errors, []);
        });
    });
};
