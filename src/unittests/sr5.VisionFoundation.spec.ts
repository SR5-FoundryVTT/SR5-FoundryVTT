import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { PerceptionFlow } from '@/module/vision/PerceptionFlow';
import { ASTRAL_PERCEPTION_POWER_ID, PerceptionResolver } from '@/module/vision/PerceptionResolver';
import { DUAL_NATURED_POWER_ID } from '@/module/vision/PerceptionResolver';
import { AstralPerceptionFlow } from '@/module/vision/astralPerception/AstralPerceptionFlow';
import { Version0_39_0 } from '@/module/migrator/versions/Version0_39_0';
import { SR5TestFactory } from './utils';

const actorData = (overrides: Record<string, unknown> = {}): any => ({
    system: {
        visibilityChecks: {
            targets: {
                physical: { hasBody: true, heatSignature: 'warm' },
                astral: { hasAura: true, astralActive: false, affectedBySpell: false },
                matrix: { hasIcon: true, runningSilent: false },
            },
            capabilities: {
                physical: { lowLight: false, thermographic: false, ultrasound: false },
                astral: { perception: false, projection: false },
            },
        },
        special: 'magic',
        magic: { type: 'mundane', astralPerceptionOverride: 'default', astralProjectionOverride: 'default' },
        ...overrides,
    },
    effects: [],
    items: [],
});

export const shadowrunVisionFoundation = (context: QuenchBatchContext) => {
    const { describe, it, after } = context;
    const assert: Chai.AssertStatic = context.assert;
    const factory = new SR5TestFactory({ skipDefaultSkills: true });

    after(async () => { await factory.destroy(); });

    describe('Vision foundation', () => {
        it('keeps the actor thermographic signature level', async () => {
            const actor = await factory.createActor({
                type: 'character',
                system: { visibilityChecks: { targets: { physical: { heatSignature: 'cold' } } } },
            });
            assert.strictEqual(actor.system.visibilityChecks.targets.physical.heatSignature, 'cold');

            await actor.update({
                system: { visibilityChecks: { targets: { physical: { heatSignature: 'hot' } } } },
            });
            assert.strictEqual(actor.system.visibilityChecks.targets.physical.heatSignature, 'hot');
        });

        it('resolves magical subtype eligibility and applies explicit overrides last', () => {
            const magician = actorData({
                magic: { type: 'magician', astralPerceptionOverride: 'default', astralProjectionOverride: 'default' },
            });
            assert.isTrue(PerceptionResolver.resolve(magician).astral.perception);
            assert.isTrue(PerceptionResolver.resolve(magician).astral.projection);

            const overridden = actorData({
                magic: { type: 'magician', astralPerceptionOverride: 'deny', astralProjectionOverride: 'deny' },
            });
            assert.isFalse(PerceptionResolver.resolve(overridden).astral.perception);
            assert.isFalse(PerceptionResolver.resolve(overridden).astral.projection);

            const mundaneOverride = actorData({
                magic: { type: 'mundane', astralPerceptionOverride: 'allow', astralProjectionOverride: 'allow' },
            });
            assert.isTrue(PerceptionResolver.resolve(mundaneOverride).astral.perception);
            assert.isTrue(PerceptionResolver.resolve(mundaneOverride).astral.projection);

            const unawakened = actorData({
                special: 'mundane',
                magic: { type: 'magician', astralPerceptionOverride: 'default', astralProjectionOverride: 'default' },
            });
            assert.isFalse(PerceptionResolver.resolve(unawakened).astral.perception, 'a kept type needs the actor awakened');
            assert.isFalse(PerceptionResolver.resolve(unawakened).astral.projection);
        });

        it('grants adepts astral perception through the Astral Perception power', () => {
            const power = (name: string, importFlags: Record<string, string> | null = null) =>
                ({ type: 'adept_power', name, system: { importFlags } });
            const adept = (type: string, items: unknown[], override = 'default') => ({
                ...actorData({ magic: { type, astralPerceptionOverride: override, astralProjectionOverride: 'default' } }),
                items,
            });

            const byId = adept('adept', [power('Astralwahrnehmung', { sourceid: ASTRAL_PERCEPTION_POWER_ID, name: '' })]);
            const byImportName = adept('mystic_adept', [power('Renamed', { sourceid: '', name: 'Astral Perception' })]);
            const byName = adept('adept', [power(' astral perception ')]);
            assert.isTrue(PerceptionResolver.resolve(byId).astral.perception, 'by Chummer id');
            assert.isTrue(PerceptionResolver.resolve(byImportName).astral.perception, 'by imported name');
            assert.isTrue(PerceptionResolver.resolve(byName).astral.perception, 'by name');
            assert.isFalse(PerceptionResolver.resolve(byName).astral.projection, 'adepts never project');

            assert.isFalse(PerceptionResolver.resolve(adept('adept', [power('Killing Hands')])).astral.perception);
            assert.isFalse(PerceptionResolver.resolve(adept('mundane', [power('Astral Perception')])).astral.perception);
            assert.isFalse(
                PerceptionResolver.resolve(adept('adept', [power('Astral Perception')], 'deny')).astral.perception,
                'a GM override still wins',
            );
        });

        it('gives new spirits a warm heat signature for when they materialize', async () => {
            const spirit = await factory.createActor({ type: 'spirit' });
            assert.strictEqual(spirit.system.visibilityChecks.targets.physical.heatSignature, 'warm');
            assert.isFalse(spirit.system.visibilityChecks.targets.physical.hasBody);
        });

        it('uses active grants and removes them when the effect is disabled', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const [effect] = await actor.createEmbeddedDocuments('ActiveEffect', [{
                name: '#QUENCH Vision Grant',
                system: {
                    targets: [{ id: 'actor', name: 'Actor', applyTo: 'actor' }],
                    changes: [{
                        key: 'system.visibilityChecks.capabilities.physical.lowLight',
                        type: 'override',
                        value: true,
                        target: 'actor',
                    }],
                },
            }]);
            assert.isTrue(PerceptionResolver.resolve(actor).physical.lowLight);

            await effect.update({ disabled: true });
            assert.isFalse(PerceptionResolver.resolve(actor).physical.lowLight);
        });

        it('updates equipment grants when the item is equipped or unequipped', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const [item] = await actor.createEmbeddedDocuments('Item', [{
                name: '#QUENCH Ultrasound Equipment',
                type: 'equipment',
                system: { technology: { equipped: true } },
                effects: [{
                    name: '#QUENCH Ultrasound Grant',
                    system: {
                        onlyForEquipped: true,
                        targets: [{ id: 'actor', name: 'Actor', applyTo: 'actor' }],
                        changes: [{
                            key: 'system.visibilityChecks.capabilities.physical.ultrasound',
                            type: 'override',
                            value: true,
                            target: 'actor',
                        }],
                    },
                }],
            }]);
            assert.isTrue(PerceptionResolver.resolve(actor).physical.ultrasound);

            await item.update({ system: { technology: { equipped: false } } });
            assert.isFalse(PerceptionResolver.resolve(actor).physical.ultrasound);
        });

        it('preserves unrelated detection modes while reconciling managed senses', () => {
            const existing = {
                basicSight: { enabled: true, range: 30 },
                tremor: { enabled: true, range: 12 },
                lowlight: { enabled: true, range: 5 },
            };
            const capabilities = PerceptionResolver.resolve(actorData());
            capabilities.physical.thermographic = true;

            const reconciled = PerceptionFlow.reconcileDetectionModes(existing, capabilities, 10000);
            assert.deepEqual(reconciled.basicSight, existing.basicSight);
            assert.deepEqual(reconciled.tremor, existing.tremor);
            assert.notProperty(reconciled, 'lowlight');
            assert.deepEqual(reconciled.thermographic, { enabled: true, range: 10000 });
        });

        it('keeps senses set by hand before senses were managed', async () => {
            const actor = await factory.createActor({ type: 'character', system: { metatype: 'human' } });
            const scene = await factory.createScene({});
            const [token] = await scene.createEmbeddedDocuments('Token', [{ actorId: actor.id, actorLink: true }]);
            token.updateSource({ detectionModes: { thermographic: { enabled: true, range: 40 } } });

            Version0_39_0.migratedActorIds.add(actor.id);
            try {
                PerceptionFlow.keepManualSenses([scene]);
            } finally {
                Version0_39_0.migratedActorIds.delete(actor.id);
            }
            PerceptionFlow.refreshScene(scene);

            assert.strictEqual(token.detectionModes.thermographic.range, 40);
            assert.notProperty(token.detectionModes, 'lowlight');
        });

        it('gives dual-natured critters permanent astral perception, but not other magical ones', async () => {
            const critter = await factory.createActor({
                type: 'character', system: { is_critter: true, special: 'magic', attributes: { magic: { base: 4 } } },
            });
            assert.isFalse(PerceptionResolver.resolve(critter).astral.perception);

            await critter.createEmbeddedDocuments('Item', [{
                type: 'critter_power', name: 'Natureza Dupla', system: { importFlags: { sourceid: DUAL_NATURED_POWER_ID } },
            }] as any);
            assert.isTrue(PerceptionResolver.resolve(critter).astral.perception);
            assert.isFalse(PerceptionResolver.resolve(critter).astral.projection);
            assert.isFalse(AstralPerceptionFlow.canPerceive(critter), 'it can not switch to it');

            const scene = await factory.createScene({});
            const [token] = await scene.createEmbeddedDocuments('Token', [{ actorId: critter.id, actorLink: true }]);
            PerceptionFlow.refreshScene(scene);
            assert.isTrue(token.detectionModes.astralPerception.enabled);

            await critter.update({ system: { magic: { astralPerceptionOverride: 'deny' } } });
            assert.isFalse(PerceptionResolver.alwaysPerceivesAstrally(critter));
            assert.isFalse(PerceptionResolver.resolve(critter).astral.perception);
        });

        it('honors the world setting and per-token automatic-sense opt-out', () => {
            const automatic = { flags: { shadowrun5e: {} } } as unknown as TokenDocument;
            const optedOut = {
                flags: { shadowrun5e: { AutomaticTokenSenses: false } },
            } as unknown as TokenDocument;

            assert.isTrue(PerceptionFlow.isRefreshEnabled(automatic, true));
            assert.isFalse(PerceptionFlow.isRefreshEnabled(optedOut, true));
            assert.isFalse(PerceptionFlow.isRefreshEnabled(automatic, false));
        });

        it('reconciles effect-granted senses when a scene is loaded', async () => {
            const actor = await factory.createActor({
                type: 'character',
                system: { metatype: 'elf' },
            });
            const scene = await factory.createScene({});
            const [token] = await scene.createEmbeddedDocuments('Token', [
                {
                    actorId: actor.id,
                    actorLink: true,
                    sight: { enabled: true, range: 30 },
                },
            ]);

            token.updateSource({ detectionModes: {} });
            PerceptionFlow.refreshScene(scene);
            assert.notProperty(token.detectionModes, 'lowlight');

            await actor.createEmbeddedDocuments('ActiveEffect', [{
                name: '#QUENCH Scene Vision Grant',
                system: {
                    targets: [{ id: 'actor', name: 'Actor', applyTo: 'actor' }],
                    changes: [{
                        key: 'system.visibilityChecks.capabilities.physical.lowLight',
                        type: 'override',
                        value: true,
                        target: 'actor',
                    }],
                },
            }]);
            PerceptionFlow.refreshScene(scene);

            assert.isTrue(token.detectionModes.lowlight.enabled);
            assert.strictEqual(token.detectionModes.lowlight.range, 10000);
        });

        it('uses an Active Effect to set token vision and detection modes', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const scene = await factory.createScene({});
            const [token] = await scene.createEmbeddedDocuments('Token', [{
                actorId: actor.id,
                actorLink: true,
                sight: { enabled: true, range: 30 },
            }]);
            const [effect] = await actor.createEmbeddedDocuments('ActiveEffect', [{
                name: '#QUENCH Ultrasound Vision',
                system: {
                    targets: [{ id: 'actor', name: 'Actor', applyTo: 'actor' }],
                    changes: [{
                        key: 'system.visibilityChecks.capabilities.physical.ultrasound',
                        type: 'override',
                        value: true,
                        target: 'actor',
                    }, {
                        key: 'token.sight.visionMode',
                        type: 'override',
                        value: 'ultrasound',
                        target: 'actor',
                    }],
                },
            }]);
            PerceptionFlow.refreshScene(scene);
            assert.strictEqual(token.sight.visionMode, 'ultrasound');
            assert.isTrue(token.detectionModes.ultrasound.enabled);

            await effect.update({ disabled: true });
            PerceptionFlow.refreshScene(scene);
            assert.strictEqual(token.sight.visionMode, 'basic');
            assert.notProperty(token.detectionModes, 'ultrasound');
        });
    });
};
