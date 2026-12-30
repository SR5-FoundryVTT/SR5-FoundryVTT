import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { CORE_NAME, FLAGS, SYSTEM_NAME } from '@/module/constants';
import { SR5Token } from '@/module/token/SR5Token';
import {
    ASTRAL_FORM_ALPHA,
    ASTRAL_RUN_METERS,
    ASTRAL_WALK_METERS,
    AstralProjectionFlow,
} from '@/module/vision/astralProjection/AstralProjectionFlow';
import { SR5TestFactory } from './utils';
import { getPhysicalPresence, hasPhysicalPresence } from '@/module/vision/physicalVision/physicalDetectionMode';
import { ManifestationFlow } from '@/module/vision/astralProjection/ManifestationFlow';
import { MANIFEST_STATUS, MATERIALIZE_STATUS } from '@/module/vision/astralProjection/ManifestationState';
import { AstralRegionFlow } from '@/module/vision/astralRegions/AstralRegionFlow';
import { getAstralTier } from '@/module/vision/astralPerception/astralSignature';
import ThermographicVisionDetectionMode from '@/module/vision/thermographicVision/thermographicDetectionMode';
import AstralPerceptionDetectionMode from '@/module/vision/astralPerception/astralPerceptionDetectionMode';
import { ActorRollDataFlow } from '@/module/actor/flows/ActorRollDataFlow';
import { SuccessTest } from '@/module/tests/SuccessTest';
import { PhysicalResistTest } from '@/module/tests/PhysicalResistTest';
import { PhysicalDefenseTest } from '@/module/tests/PhysicalDefenseTest';
import { TestCreator } from '@/module/tests/TestCreator';
import { DataDefaults } from '@/module/data/DataDefaults';
import { StorageFlow } from '@/module/flows/StorageFlow';
import {
    ASTRAL_PERCEPTION_VISION_MODE,
    ASTRAL_PROJECTION_VISION_MODE,
} from '@/module/vision/astralPerception/astralVisionModes';

const waitFor = async (predicate: () => boolean, timeout = 1500) => {
    const started = Date.now();
    while (!predicate()) {
        if (Date.now() - started > timeout) throw new Error('Timed out waiting for projection cleanup.');
        await new Promise((resolve) => setTimeout(resolve, 20));
    }
};

export const shadowrunVisionProjection = (context: QuenchBatchContext) => {
    const { describe, it, after } = context;
    const assert: Chai.AssertStatic = context.assert;
    const factory = new SR5TestFactory({ skipDefaultSkills: true });

    after(async () => {
        await factory.destroy();
    });

    const createMagician = (system: Record<string, unknown> = {}) =>
        factory.createActor({
            type: 'character',
            system: {
                special: 'magic', magic: { type: 'magician' },
                initiative: { perception: 'meatspace' },
                ...system,
            },
        });

    const createBody = async (actor: Actor.Stored<'character'>, actorLink = true) => {
        const scene = await factory.createScene({
            grid: { type: CONST.GRID_TYPES.SQUARE, size: 100, distance: 5, units: 'm' },
        });
        const [body] = await scene.createEmbeddedDocuments('Token', [
            {
                actorId: actor.id,
                actorLink,
                x: 200,
                y: 300,
                elevation: 10,
                sight: { enabled: true, range: 23, visionMode: 'basic', color: '#334455' },
                detectionModes: {
                    basicSight: { enabled: true, range: 23 },
                    customSense: { enabled: true, range: 9 },
                },
            },
        ]);
        return { scene, body };
    };

    describe('Manifestation', () => {
        const createSpirit = async () => {
            const spirit = await factory.createActor({ type: 'spirit' });
            const scene = await factory.createScene({});
            const [token] = await scene.createEmbeddedDocuments('Token', [{ actorId: spirit.id, actorLink: true }]);
            return { spirit, token };
        };

        it('manifests an astral form while its body stays solid, until it returns', async () => {
            const actor = await createMagician();
            const { body } = await createBody(actor);
            const form = await AstralProjectionFlow.project(body);
            assert.exists(form);
            if (!form) return;

            assert.isTrue(ManifestationFlow.canManifest(form));
            assert.isFalse(ManifestationFlow.canManifest(body), 'a physical body has nothing to manifest');
            assert.isFalse(ManifestationFlow.canMaterialize(form), 'only spirits materialize');

            assert.isTrue(await ManifestationFlow.toggleManifest(form));
            assert.strictEqual(getPhysicalPresence({ document: form } as any), 'manifest');
            assert.strictEqual(getPhysicalPresence({ document: body } as any), 'solid');

            await AstralProjectionFlow.returnToBody(form);
            assert.isFalse(actor.statuses.has(MANIFEST_STATUS), 'manifesting ends with the projection');
        });

        it('materializes a spirit into a solid, warm and still astral being', async () => {
            const { spirit, token } = await createSpirit();
            const thermographic = new ThermographicVisionDetectionMode({
                id: 'thermographic',
                label: 'Thermographic',
                type: foundry.canvas.perception.DetectionMode.DETECTION_TYPES.SIGHT,
            });
            const viewer = { visionMode: { id: 'basic' } } as any;

            assert.strictEqual(getPhysicalPresence({ document: token } as any), 'none');
            assert.isTrue(AstralRegionFlow.isAstralOnly(token));

            assert.isTrue(await ManifestationFlow.toggleMaterialize(token));
            assert.isTrue(spirit.statuses.has(MATERIALIZE_STATUS));
            assert.strictEqual(getPhysicalPresence({ document: token } as any), 'solid');
            assert.isTrue((thermographic as any)._canDetect(viewer, { document: token }));
            assert.isFalse(AstralRegionFlow.isAstralOnly(token));
            assert.strictEqual(getAstralTier({ document: token } as any), 'form', 'it stays astrally real');

            assert.isTrue(await ManifestationFlow.toggleManifest(token));
            assert.isFalse(spirit.statuses.has(MATERIALIZE_STATUS), 'manifesting replaces materializing');
            assert.strictEqual(getPhysicalPresence({ document: token } as any), 'manifest');
            assert.isFalse((thermographic as any)._canDetect(viewer, { document: token }));

            assert.isFalse(await ManifestationFlow.toggleManifest(token));
            assert.strictEqual(getPhysicalPresence({ document: token } as any), 'none');
        });

        it('refuses manifestation to other kinds of actors', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const scene = await factory.createScene({});
            const [token] = await scene.createEmbeddedDocuments('Token', [{ actorId: actor.id, actorLink: true }]);

            assert.isFalse(await ManifestationFlow.toggleManifest(token));
            assert.isFalse(await ManifestationFlow.toggleMaterialize(token));
            assert.isFalse(actor.statuses.has(MANIFEST_STATUS));
            assert.isFalse(actor.statuses.has(MATERIALIZE_STATUS));
        });
    });

    describe('Body of a projecting magician', () => {
        const asPlayer = async (run: () => Promise<void>) => {
            Object.defineProperty(game.user, 'isGM', { value: false, configurable: true });
            try {
                await run();
            } finally {
                delete (game.user as { isGM?: unknown }).isGM;
            }
        };

        const withUnconstrainedMovement = async (active: boolean, run: () => Promise<void>) => {
            const before = game.settings.get(CORE_NAME, 'unconstrainedMovement');
            await game.settings.set(CORE_NAME, 'unconstrainedMovement', active);
            try {
                await run();
            } finally {
                await game.settings.set(CORE_NAME, 'unconstrainedMovement', before);
            }
        };

        /** Run something and get the warnings it shows. */
        const collectWarnings = async (run: () => unknown) => {
            const warnings: unknown[] = [];
            Object.defineProperty(ui.notifications, 'warn', { value: (message: unknown) => warnings.push(message), configurable: true });
            try {
                await run();
            } finally {
                delete (ui.notifications as { warn?: unknown }).warn;
            }
            return warnings;
        };

        const project = async () => {
            const { body } = await createBody(await createMagician());
            const form = await AstralProjectionFlow.project(body);
            if (!form) throw new Error('The magician did not project.');
            return { body, form };
        };

        /** Move a token by one square, and tell if it got there. */
        const move = async (token: TokenDocument, method: 'dragging' | 'keyboard' | 'api' = 'dragging') => {
            const x = token._source.x + 100;
            await token.move({ x, y: token._source.y }, { method } as never);
            return token._source.x === x;
        };

        const startDrag = (token: TokenDocument, options?: { notify: boolean }) =>
            new SR5Token(token as never)._canDragLeftStart(game.user, { interactionData: {} } as never, options);

        it('stays put for a player, while the astral form moves', async () => {
            const { body, form } = await project();

            await withUnconstrainedMovement(true, async () => asPlayer(async () => {
                assert.lengthOf(await collectWarnings(async () => { assert.isFalse(await move(body)); }), 1);
                assert.isTrue(await move(form));
            }));
        });

        it('only moves for a GM with unconstrained movement', async () => {
            const { body } = await project();

            await withUnconstrainedMovement(false, async () => {
                assert.isFalse(await move(body, 'dragging'));
                assert.isFalse(await move(body, 'keyboard'));
            });
            await withUnconstrainedMovement(true, async () => { assert.isTrue(await move(body)); });
        });

        it('follows regions and macros of the GM', async () => {
            const { body } = await project();

            await withUnconstrainedMovement(false, async () => { assert.isTrue(await move(body, 'api')); });
        });

        it('warns as soon as somebody starts to drag it', async () => {
            const { body, form } = await project();

            await withUnconstrainedMovement(false, async () => {
                assert.lengthOf(await collectWarnings(() => { assert.isFalse(startDrag(body)); }), 1);
                assert.isEmpty(await collectWarnings(() => { assert.isFalse(startDrag(body, { notify: false })); }));
                assert.isTrue(startDrag(form));
            });
            await withUnconstrainedMovement(true, async () => { assert.isTrue(startDrag(body)); });
        });

        it('can be moved again after the magician returned or lost their astral form', async () => {
            const { body, form } = await project();
            await AstralProjectionFlow.returnToBody(form);

            const lost = await project();
            await lost.form.delete();

            await withUnconstrainedMovement(false, async () => {
                assert.isTrue(startDrag(body));
                assert.isTrue(await move(body));
                assert.isTrue(await move(lost.body));
            });
        });
    });

    describe('Astral projection', () => {
        it('allows full magicians and explicit overrides only', async () => {
            const magician = await createMagician();
            const aspected = await factory.createActor({
                type: 'character',
                system: { special: 'magic', magic: { type: 'aspected_magician' } },
            });
            const overridden = await factory.createActor({
                type: 'character',
                system: { magic: { type: 'mundane', astralProjectionOverride: 'allow' } },
            });

            assert.isTrue(AstralProjectionFlow.canProject(magician));
            assert.isFalse(AstralProjectionFlow.canProject(aspected));
            assert.isTrue(AstralProjectionFlow.canProject(overridden));
        });

        it('creates a linked translucent form and gives it astral context', async () => {
            const actor = await createMagician({
                attributes: {
                    agility: { base: 1 },
                    reaction: { base: 2 },
                    strength: { base: 3 },
                    body: { base: 4 },
                    logic: { base: 6 },
                    intuition: { base: 5 },
                    charisma: { base: 7 },
                    willpower: { base: 8 },
                },
            });
            const { scene, body } = await createBody(actor);
            assert.strictEqual(actor.system.attributes.agility.value, 1);

            const form = await AstralProjectionFlow.project(body);
            assert.exists(form);
            if (!form) return;

            assert.strictEqual(scene.tokens.size, 2, 'the body remains in the scene');
            assert.strictEqual(form.actor, actor, 'the linked form uses the authoritative actor');
            assert.strictEqual(form.actorId, body.actorId);
            assert.isTrue(form.actorLink);
            assert.strictEqual(form.alpha, ASTRAL_FORM_ALPHA);
            assert.strictEqual(form.x, body.x);
            assert.strictEqual(form.y, body.y);
            assert.strictEqual(form.elevation, body.elevation, 'the form starts at the body elevation');
            assert.isFalse(body.sight.enabled, 'the body stops contributing vision');
            assert.isTrue(form.sight.enabled);
            assert.strictEqual(form.sight.visionMode, ASTRAL_PROJECTION_VISION_MODE, 'the form sees only the astral plane');
            assert.isTrue(form.detectionModes.astralPerception.enabled);
            assert.isFalse(form.detectionModes.basicSight.enabled, 'without physical sight');

            assert.isFalse(hasPhysicalPresence({ document: form } as any));
            const astralDetection = new AstralPerceptionDetectionMode({
                id: 'astralPerception',
                label: 'Astral Perception',
                type: foundry.canvas.perception.DetectionMode.DETECTION_TYPES.SIGHT,
            });
            assert.isTrue(
                (astralDetection as any)._canDetect({ visionMode: { id: ASTRAL_PERCEPTION_VISION_MODE } }, { document: form }),
            );
            assert.deepEqual(AstralProjectionFlow.getMovementRates(form), {
                walk: ASTRAL_WALK_METERS,
                run: ASTRAL_RUN_METERS,
            });
            assert.strictEqual(actor.system.initiative.perception, 'astral');
            const rollData = actor.getRollData({ copySystem: true });
            assert.strictEqual(rollData.attributes.agility.value, actor.system.attributes.logic.value);
            assert.strictEqual(rollData.attributes.reaction.value, actor.system.attributes.intuition.value);
            assert.strictEqual(rollData.attributes.strength.value, actor.system.attributes.charisma.value);
            assert.strictEqual(rollData.attributes.body.value, actor.system.attributes.willpower.value);
            assert.strictEqual(actor.system.attributes.agility.value, 1, 'the stored physical attribute is unchanged');

            await AstralProjectionFlow.returnToBody(form);
        });

        it('returns to the body and restores its prior vision and initiative', async () => {
            const actor = await createMagician({ visibilityChecks: { capabilities: { physical: { lowLight: true } } } });
            const { scene, body } = await createBody(actor);
            const form = await AstralProjectionFlow.project(body);
            assert.exists(form);

            assert.isTrue(await AstralProjectionFlow.returnToBody(body));
            assert.strictEqual(scene.tokens.size, 1);
            assert.isUndefined(AstralProjectionFlow.getState(body));
            assert.isTrue(body.sight.enabled);
            assert.strictEqual(body.sight.range, 23);
            assert.strictEqual(body.sight.visionMode, 'basic');
            assert.strictEqual(body.sight.color?.css, '#334455');
            assert.isTrue(body.detectionModes.customSense.enabled);
            assert.isTrue(body.detectionModes.lowlight.enabled, 'current automatic senses are reconciled');
            assert.strictEqual(actor.system.initiative.perception, 'meatspace');
        });

        it('shares the body synthetic actor when projecting from an unlinked token', async () => {
            const actor = await createMagician();
            const { body } = await createBody(actor, false);
            const bodyActor = body.actor;

            const form = await AstralProjectionFlow.project(body);
            assert.exists(form);
            if (!form) return;

            assert.isFalse(form.actorLink);
            assert.strictEqual(form.actor, bodyActor);
            assert.strictEqual(form.actor, body.actor);
            assert.isTrue(ActorRollDataFlow.isAstrallyProjecting(bodyActor as any));

            // Synthetic actor preparation must not read either token's actor getter. Doing so while
            // Foundry lazily constructs an ActorDelta causes an infinite body/form recursion.
            const originalFormActor = Object.getOwnPropertyDescriptor(form, 'actor');
            Object.defineProperty(form, 'actor', {
                configurable: true,
                get: () => { throw new Error('projection lookup read form.actor'); },
            });
            try {
                assert.isTrue(ActorRollDataFlow.isAstrallyProjecting(bodyActor as any));
            } finally {
                if (originalFormActor) Object.defineProperty(form, 'actor', originalFormActor);
                else delete (form as any).actor;
            }
            await AstralProjectionFlow.returnToBody(body);
        });

        it('swaps in mental attributes while projecting, but not for the body soaking damage', async () => {
            const actor = await createMagician({
                attributes: {
                    body: { base: 3 },
                    strength: { base: 2 },
                    willpower: { base: 6 },
                    charisma: { base: 5 },
                },
            });
            const { body } = await createBody(actor);

            const form = await AstralProjectionFlow.project(body);
            assert.exists(form);
            if (!form) return;

            // SR5#315 astral attributes table: Body becomes Willpower, Strength becomes Charisma.
            const astral = actor.getRollData({ copySystem: true });
            assert.strictEqual(astral.attributes.body.value, astral.attributes.willpower.value);
            assert.strictEqual(astral.attributes.strength.value, astral.attributes.charisma.value);

            // SR5#313 the body is left behind in a coma-like state, but it is still a physical body
            // and physical damage can only ever reach it. It soaks with its own Body.
            const soak = actor.getRollData({ copySystem: true, action: { test: 'PhysicalResistTest' } as any });
            assert.strictEqual(soak.attributes.body.value, actor.system.attributes.body.value);
            assert.notStrictEqual(soak.attributes.body.value, soak.attributes.willpower.value);

            for (const test of ['NaturalRecoveryPhysicalTest', 'NaturalRecoveryStunTest', 'CombatSpellDefenseTest', 'SpellResistTest']) {
                const recovery = actor.getRollData({ copySystem: true, action: { test } as any });
                assert.strictEqual(recovery.attributes.body.value, actor.system.attributes.body.value);
            }

            // A registered subclass inherits body behavior without extending a central name list.
            class CustomBodyTest extends PhysicalResistTest {}
            class CustomAstralTest extends SuccessTest {}
            const registry = game.shadowrun5e.tests;
            registry.CustomBodyTest = CustomBodyTest;
            registry.CustomAstralTest = CustomAstralTest;
            try {
                const custom = actor.getRollData({ copySystem: true, action: { test: 'CustomBodyTest' } as any });
                assert.strictEqual(custom.attributes.body.value, actor.system.attributes.body.value);
                const defaultTest = actor.getRollData({
                    copySystem: true, testData: { action: { test: 'CustomAstralTest' } as any },
                });
                assert.strictEqual(defaultTest.attributes.body.value, actor.system.attributes.willpower.value);
            } finally {
                delete registry.CustomBodyTest;
                delete registry.CustomAstralTest;
                await AstralProjectionFlow.returnToBody(body);
            }
        });

        it('leaves only cover to defend the body, while the astral form defends itself', async () => {
            const actor = await createMagician({
                attributes: { reaction: { base: 2 }, intuition: { base: 6 }, logic: { base: 5 } },
            });
            const attacker = await factory.createActor({ type: 'character', system: { attributes: { body: { base: 5 } } } });
            const { body } = await createBody(actor);
            const form = await AstralProjectionFlow.project(body);
            if (!form) throw new Error('Failed to project.');

            const defend = async (target: TokenDocument) => {
                const action = DataDefaults.createData('action_roll', {
                    test: 'SuccessTest', attribute: 'body', opposed: { test: 'PhysicalDefenseTest' } as any,
                });
                const attack = await TestCreator.fromAction(action, attacker, { showDialog: false, showMessage: false });
                if (!attack) throw new Error('Failed to create the attack.');
                attack.data.targetUuids = [target.uuid!];
                const data = await PhysicalDefenseTest._getOpposedActionTestData(attack.data, actor, '');
                const test = new PhysicalDefenseTest(data as any, { actor }, { showDialog: false, showMessage: false });
                await test.prepareDocumentData();
                test.prepareBaseValues();
                test.calculateBaseValues();
                return test;
            };

            const abandoned = await defend(body);
            assert.isTrue(abandoned.isAbandonedBody);
            assert.strictEqual(abandoned.pool.value, 0);
            assert.isEmpty(abandoned.data.activeDefenses);

            abandoned.data.cover = 4;
            abandoned.prepareBaseValues();
            abandoned.calculateBaseValues();
            assert.strictEqual(abandoned.pool.value, 4);

            abandoned.data.cover = 0;
            abandoned.pool.changes.find(change => change.name === 'SR5.AbandonedBody')!.enabled = false;
            abandoned.prepareBaseValues();
            abandoned.calculateBaseValues();
            assert.strictEqual(abandoned.pool.value, 8, 'disabled by the GM, the body uses its own Reaction');

            const astral = await defend(form);
            assert.isFalse(astral.isAbandonedBody);
            assert.strictEqual(astral.pool.value, 11, 'Intuition + Logic');

            await AstralProjectionFlow.returnToBody(body);
            assert.isFalse((await defend(body)).isAbandonedBody);
        });

        it('does not keep projecting on a copy or without a body', async () => {
            const actor = await createMagician();
            const { body } = await createBody(actor);
            await AstralProjectionFlow.project(body);

            const copy = await factory.createActor({ ...actor.toObject(), _id: undefined } as any);
            assert.isFalse(ActorRollDataFlow.isAstrallyProjecting(copy));
            assert.strictEqual(copy.system.initiative.perception, 'meatspace');

            await AstralProjectionFlow.reconcileWorld(true);
            assert.isTrue(ActorRollDataFlow.isAstrallyProjecting(actor), 'a valid projection stays');
            await AstralProjectionFlow.returnToBody(body);

            await actor.setFlag(SYSTEM_NAME, FLAGS.AstralProjecting, true);
            await AstralProjectionFlow.reconcileWorld(true);
            assert.isFalse(ActorRollDataFlow.isAstrallyProjecting(actor));
        });

        it('cleans up the body when the form is manually deleted', async () => {
            const actor = await createMagician();
            const { body } = await createBody(actor);
            const form = await AstralProjectionFlow.project(body);
            assert.exists(form);
            if (!form) return;

            await form.delete();
            // The body's flag clears before its actor's initiative is restored.
            await waitFor(() => !AstralProjectionFlow.getState(body) && actor.system.initiative.perception === 'meatspace');

            assert.isTrue(body.sight.enabled);
            assert.strictEqual(actor.system.initiative.perception, 'meatspace');
        });

        it('removes the form and restores initiative when the body is deleted', async () => {
            const actor = await createMagician();
            const { scene, body } = await createBody(actor);
            const form = await AstralProjectionFlow.project(body);
            assert.exists(form);

            await body.delete();
            await waitFor(() => scene.tokens.size === 0 && actor.system.initiative.perception === 'meatspace');

            assert.strictEqual(actor.system.initiative.perception, 'meatspace');
        });

        it('does not clean storage references when deleting an unlinked projected form', async () => {
            const actor = await createMagician();
            const { scene, body } = await createBody(actor, false);
            const form = await AstralProjectionFlow.project(body);
            assert.exists(form);
            if (!form) return;

            const originalCleanup = StorageFlow.deleteStorageReferences;
            let cleanupCalls = 0;
            StorageFlow.deleteStorageReferences = async () => { cleanupCalls += 1; };
            try {
                await body.delete();
                await waitFor(() => scene.tokens.size === 0);
            } finally {
                StorageFlow.deleteStorageReferences = originalCleanup;
            }

            assert.strictEqual(cleanupCalls, 1, 'only the deleted body cleans its actor storage');
        });

        it('does not update the deleted synthetic actor when an unlinked body is deleted', async () => {
            const actor = await createMagician();
            const { scene, body } = await createBody(actor, false);
            const bodyActor = body.actor;
            const form = await AstralProjectionFlow.project(body);
            assert.exists(form);

            // The deleteToken hook runs the cleanup without awaiting it, so a failure surfaces as an
            // unhandled rejection.
            const rejections: unknown[] = [];
            const onRejection = (event: PromiseRejectionEvent) => { rejections.push(event.reason); };
            window.addEventListener('unhandledrejection', onRejection);
            try {
                await body.delete();
                await waitFor(() => scene.tokens.size === 0);
                await new Promise((resolve) => setTimeout(resolve, 200));
            } finally {
                window.removeEventListener('unhandledrejection', onRejection);
            }

            assert.isEmpty(rejections.map(String));
            await (AstralProjectionFlow as any).restoreActor(bodyActor, 'meatspace');
        });

        it('marks only the projecting actor, until it returns to its body', async () => {
            const projecting = await createMagician();
            const other = await createMagician();
            const { body } = await createBody(projecting);

            await AstralProjectionFlow.project(body);
            assert.isTrue(ActorRollDataFlow.isAstrallyProjecting(projecting as any));
            assert.isFalse(ActorRollDataFlow.isAstrallyProjecting(other as any));

            await AstralProjectionFlow.returnToBody(body);
            assert.isFalse(ActorRollDataFlow.isAstrallyProjecting(projecting as any));
        });

        it('does not project unlinked tokens of a projecting linked actor', async () => {
            const actor = await createMagician({
                attributes: { body: { base: 3 }, willpower: { base: 6 } },
            });
            const { scene, body } = await createBody(actor);
            const [unlinked] = await scene.createEmbeddedDocuments('Token', [{ actorId: actor.id, actorLink: false }]);

            await AstralProjectionFlow.project(body);
            assert.isTrue(ActorRollDataFlow.isAstrallyProjecting(actor as any));
            // Synthetic actors are built from their base actor's data, including its flags.
            assert.isFalse(ActorRollDataFlow.isAstrallyProjecting(unlinked.actor as any));
            const rollData = unlinked.actor!.getRollData({ copySystem: true });
            assert.strictEqual(rollData.attributes.body.value, unlinked.actor!.system.attributes.body.value);

            await AstralProjectionFlow.returnToBody(body);
        });

        it('ends the projection on the original actor after the body is given another actor', async () => {
            const original = await createMagician();
            const replacement = await createMagician();
            const { body } = await createBody(original);

            await AstralProjectionFlow.project(body);
            await body.update({ actorId: replacement.id });
            await AstralProjectionFlow.returnToBody(body);

            assert.isFalse(ActorRollDataFlow.isAstrallyProjecting(original as any));
            assert.strictEqual(original.system.initiative.perception, 'meatspace');
            assert.isFalse(ActorRollDataFlow.isAstrallyProjecting(replacement as any));
        });

        it('restores body sight if the actor update rejects before form creation', async () => {
            const actor = await createMagician();
            const { body, scene } = await createBody(actor);
            const original = actor.update;
            const failure = new Error('Simulated actor update rejection');
            actor.update = async () => { throw failure; };
            try {
                const result = await AstralProjectionFlow.project(body).catch(error => error);
                assert.strictEqual(result, failure);
            } finally {
                actor.update = original;
            }
            assert.isFalse(AstralProjectionFlow.isProjected(body));
            assert.isTrue(body.sight.enabled);
            assert.strictEqual(scene.tokens.size, 1);
        });

        it('does not let a copied body delete the original form', async () => {
            const actor = await createMagician();
            const { scene, body } = await createBody(actor);
            const form = await AstralProjectionFlow.project(body);
            if (!form) throw new Error('Projection failed');
            const [copy] = await scene.createEmbeddedDocuments('Token', [{ ...body.toObject(), _id: undefined }]);
            assert.isFalse(AstralProjectionFlow.isProjected(copy));
            assert.isTrue(copy.sight.enabled);
            await copy.delete();
            assert.isTrue(scene.tokens.has(form.id!));
            assert.isTrue(ActorRollDataFlow.isAstrallyProjecting(actor));
            await AstralProjectionFlow.returnToBody(body);
        });

        it('keeps duplicate projection requests idempotent', async () => {
            const actor = await createMagician();
            const { scene, body } = await createBody(actor);

            const first = await AstralProjectionFlow.project(body);
            const second = await AstralProjectionFlow.project(body);

            assert.strictEqual(second, first);
            assert.strictEqual(scene.tokens.size, 2);
            await AstralProjectionFlow.returnToBody(body);
        });

        it('handles projection operations through the GM socket entry point', async () => {
            const actor = await createMagician();
            const { body } = await createBody(actor);

            await AstralProjectionFlow.handleSocketMessage(
                {
                    type: FLAGS.AstralProjectionOperation,
                    data: { action: 'project', tokenUuid: body.uuid },
                },
                game.user.id,
            );

            assert.strictEqual(AstralProjectionFlow.getState(body)?.role, 'body');
            await AstralProjectionFlow.returnToBody(body);
        });

        it('repairs an orphaned body during reload reconciliation', async () => {
            const actor = await createMagician();
            const { body } = await createBody(actor);
            const form = await AstralProjectionFlow.project(body);
            assert.exists(form);
            if (!form) return;

            await form.unsetFlag(SYSTEM_NAME, FLAGS.AstralProjection);
            await form.delete();
            await AstralProjectionFlow.reconcileWorld(true);

            assert.isUndefined(AstralProjectionFlow.getState(body));
            assert.isTrue(body.sight.enabled);
            assert.strictEqual(actor.system.initiative.perception, 'meatspace');
        });

        it('removes an orphaned form during reload reconciliation', async () => {
            const actor = await createMagician();
            const { scene, body } = await createBody(actor);
            const form = await AstralProjectionFlow.project(body);
            assert.exists(form);

            await body.unsetFlag(SYSTEM_NAME, FLAGS.AstralProjection);
            await body.delete();
            await AstralProjectionFlow.reconcileWorld(true);

            assert.strictEqual(scene.tokens.size, 0);
            assert.strictEqual(actor.system.initiative.perception, 'meatspace');
        });

        it('restores initiative when a projected scene is deleted', async () => {
            const actor = await createMagician();
            const { scene, body } = await createBody(actor);
            const form = await AstralProjectionFlow.project(body);
            assert.exists(form);

            await scene.delete();
            factory.scenes.splice(factory.scenes.indexOf(scene), 1);
            await waitFor(() => actor.system.initiative.perception === 'meatspace');

            assert.strictEqual(actor.system.initiative.perception, 'meatspace');
        });

        it('rolls back body state if form creation fails', async () => {
            const actor = await createMagician();
            const { scene, body } = await createBody(actor);
            const originalCreate = scene.createEmbeddedDocuments;
            (scene as any).createEmbeddedDocuments = async () => {
                throw new Error('Expected projection creation failure');
            };

            let rejected = false;
            try {
                await AstralProjectionFlow.project(body);
            } catch {
                rejected = true;
            } finally {
                (scene as any).createEmbeddedDocuments = originalCreate;
            }

            assert.isTrue(rejected);
            assert.isUndefined(body.getFlag(SYSTEM_NAME, FLAGS.AstralProjection));
            assert.isTrue(body.sight.enabled);
            assert.strictEqual(actor.system.initiative.perception, 'meatspace');
        });
    });
};
