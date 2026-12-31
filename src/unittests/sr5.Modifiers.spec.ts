import { SR5TestFactory } from './utils';
import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { SituationModifier } from "../module/rules/modifiers/SituationModifier";
import { DocumentSituationModifiers } from "../module/rules/DocumentSituationModifiers";
import { EnvironmentalModifier } from './../module/rules/modifiers/EnvironmentalModifier';
import {
    applyBestVisionCompensation,
    flareCompensation,
    lowLightVision,
    sunglasses,
    thermographicVision,
} from '../module/effect/flows/EnvironmentalChangeFlow';
import { TestCreator } from '../module/tests/TestCreator';
import { SR5Item } from '../module/item/SR5Item';

export const shadowrunRulesModifiers = (context: QuenchBatchContext) => {
    const factory = new SR5TestFactory();
    const { describe, it, after } = context;
    const assert: Chai.AssertStatic = context.assert;

    after(async () => { await factory.destroy(); });

    const defaultSourceModifiers = {
        environmental: {
            active: {}
        },
        noise: {
            active: {}
        },
        background_count: {
            active: {}
        }
    };

    describe('SR5 Modifiers', () => {
        
        describe('class SituationalModifiers', () => {
            it('create valid applied modifiers without any input', () => {
                const sitMod = new SituationModifier();

                assert.deepEqual(sitMod.source, {active: {}});
                assert.equal(sitMod.hasActive, false);
                assert.equal(sitMod.total, 0);
            });

            it('determine if documents have been added to it', () => {
                assert.equal(new SituationModifier().hasDocuments, false);
                assert.equal(new SituationModifier(undefined, new DocumentSituationModifiers()).hasDocuments, true);
            });

            it('determine it has active modifiers', () => {
                assert.equal(new SituationModifier({active: {a: 0}}).hasActive, true);
            })

            it('apply source active values to a sum of all active modifiers', () => {
                const sitMod = new SituationModifier({
                    active: {
                        a: -1,
                        b: -3
                    }
                });

                // Result of -1 + -3
                assert.equal(sitMod.total, -4);
            });

            it('apply source fixed value instead of the sum of all active modifiers', () => {
                const sitMod = new SituationModifier({
                    active: {
                        a: -1,
                        b: -3
                    },
                    fixed: 0
                });

                // Result of -1 + -3
                assert.equal(sitMod.total, 0);
                assert.equal(sitMod._calcActiveTotal(), -4);
            });

            it('correctly report the state of active modifier selections', () => {
                const sitMod = new SituationModifier({
                    active: {
                        a: -1
                    }
                });

                assert.equal(sitMod.isActive('a'), true);
                assert.equal(sitMod.isActive('b'), false);
                assert.equal(sitMod.isActive(''), false);
            })

            it('correctly active a modifier selection', () => {
                const sitMod = new SituationModifier();
                assert.equal(sitMod.source.active['a'], undefined);
                
                sitMod.setActive('a', 1);
                assert.equal(sitMod.source.active['a'], 1);
            })

            it('correctly deactivate a modifier selection', () => {
                const sitMod = new SituationModifier({active: {a: 1, b: 2}});
                assert.equal(sitMod.isActive('a'), true)

                sitMod.setInactive('a');
                assert.equal(sitMod.isActive('a'), false); // Make sure it's not active anymore.
                assert.equal(sitMod.isActive('b'), true); // Make sure only a is touched.
            });

            it('correctly determine if a fixed modifier is set', () => {
                const sitMod = new SituationModifier();
                sitMod.apply({source: {fixed: 0, active: {}}});
                assert.isTrue(sitMod.hasFixed);

                sitMod.apply({source: {active: {}}});
                assert.isFalse(sitMod.hasFixed);
            });

            it('correctly determine if an active modifier selection matches', () => {
                const sitMod = new SituationModifier({active: {a: 1, b: 2}});
                
                sitMod.apply();

                assert.equal(sitMod.isMatching('a', 1), true); // matching
                assert.equal(sitMod.isMatching('b', 1), false); // matching wrong value
                assert.equal(sitMod.isMatching('c', 0), false); // matching wrong active
            });

            it('correctly clear an active set of selections', () => {
                const sitMod = new SituationModifier({active: {a: 1, b: 2}, fixed: 0});
                assert.equal(sitMod.hasActive, true);

                sitMod.clear();
                assert.equal(sitMod.hasActive, false);
            });

            it('use a fixed user selection instead of summing up', () => {
                const sitMod = new SituationModifier({active: {value: 3, a: 1, b: 3}});
                sitMod.apply();

                assert.equal(sitMod.total, 3);
            });

            it('use a fixed value before a fixed user selection', () => {
                const sitMod = new SituationModifier({active: {value: 3, a: 1, b: 3}, fixed: -3});
                assert.equal(sitMod.total, -3);
            });

            it('should only apply applicable selections', () => {
                const sitMod = new SituationModifier({active: {a: 1, b: 3, c: 4}});
                sitMod.apply({applicable: ['a', 'c']});

                assert.equal(sitMod.total, 5);
            });
        });

        describe('class EnvironmentalModifier', () => {
            it('apply higher level modifier for two same level selections', () => {
                const envMod = new EnvironmentalModifier();
                envMod.apply({source: {active: {light: 0, wind: 0}}});
                assert.equal(envMod.total, 0);

                envMod.apply({source: {active: {light: -1, wind: -1}}});
                assert.equal(envMod.total, -3);

                envMod.apply({source: {active: {light: -3, wind: -3}}});
                assert.equal(envMod.total, -6);

                envMod.apply({source: {active: {light: -6, wind: -6}}});
                assert.equal(envMod.total, -10);
            });

            it('apply fixed modifier values instead of level selections', () => {
                const envMod = new EnvironmentalModifier();
                envMod.apply({source: {active: {light: 0, wind: 0, value: -3}}});
                assert.equal(envMod.total, -3);

                envMod.apply({source: {active: {light: -1, wind: -1, value: -1}}});
                assert.equal(envMod.total, -1);
            });

            it('keep a single selection in the light/glare column', () => {
                const envMod = new EnvironmentalModifier();
                envMod.apply();

                envMod.setActive('glare', -3);
                assert.deepInclude(envMod.source.active, {light: 0, glare: -3});
                envMod.setActive('light', -1);
                assert.deepInclude(envMod.source.active, {light: -1, glare: 0});
                envMod.apply({reapply: true});
                assert.equal(envMod.total, -1);

                envMod.setInactive('light');
                assert.notProperty(envMod.source.active, 'light');
                assert.notProperty(envMod.source.active, 'glare');

                envMod.apply({source: {active: {glare: -3, wind: -3}}});
                assert.equal(envMod.total, -6, 'glare counts toward the table like light');
            });

            it('compensate light and glare by vision system', () => {
                const compensate = (active: Record<string, number>, ...changes: ((modifier: EnvironmentalModifier) => void)[]) => {
                    const envMod = new EnvironmentalModifier();
                    envMod.apply({source: {active}});
                    applyBestVisionCompensation(envMod, changes);
                    return envMod.applied.active;
                };

                assert.deepInclude(compensate({light: -3}, lowLightVision), {light: 0});
                assert.deepInclude(compensate({glare: -3}, lowLightVision), {glare: -3}, 'low-light does not help against glare');
                assert.deepInclude(compensate({glare: -6}, flareCompensation), {glare: -1});
                assert.deepInclude(compensate({light: -6}, flareCompensation), {light: -6}, 'flare compensation does not help in darkness');
                assert.deepInclude(compensate({glare: -3}, sunglasses), {glare: -1});
                assert.deepInclude(compensate({light: -1}, sunglasses), {light: -3}, 'sunglasses make darkness worse');
                assert.deepInclude(compensate({glare: -6}, thermographicVision), {glare: -6}, 'thermographic does not help against glare');
                assert.deepInclude(compensate({light: -6}, thermographicVision, lowLightVision), {light: -3},
                    'vision systems do not stack');
                assert.deepInclude(compensate({light: -1}, sunglasses, lowLightVision), {light: 0},
                    'the best system counts');
            });
        });
        
        describe('class DocumentSituationModifiers', () => {
            it('excludes range from the conditions display while preserving saved selections', () => {
                const modifiers = new DocumentSituationModifiers({
                    environmental: { active: { light: -1, range: -6 } },
                    noise: { active: { value: -3 } },
                    background_count: { active: {} },
                });
                modifiers.applyAll({}, {
                    environmental: { applicable: ['visibility', 'light', 'glare', 'wind', 'value'] },
                });
                assert.strictEqual(modifiers.environmental.total, -1);
                assert.strictEqual(modifiers.source.environmental.active.range, -6);
                assert.strictEqual(modifiers.noise.total, -3);
                modifiers.applyAll();
                assert.strictEqual(modifiers.environmental.total, -6);
            });

            it('retains an explicit source token when constructing a scene modifier context', async () => {
                const actor = await factory.createActor({ type: 'character' });
                const scene = await factory.createScene({});
                const [token] = await scene.createEmbeddedDocuments('Token', [{ actorId: actor.id, actorLink: true }]);
                const modifiers = DocumentSituationModifiers.fromDocument(scene, token);
                assert.strictEqual(modifiers.sourceToken, token);
                assert.strictEqual(modifiers.regionalToken, token);
                assert.isNull(DocumentSituationModifiers.fromDocument(scene).regionalToken);
            });

            it('create default modifier values', () => {
                const modifiers = DocumentSituationModifiers._defaultModifiers;
    
                assert.deepEqual(modifiers, defaultSourceModifiers)
            })

            it('use default modifiers for faulty constructor params', () => {
                //@ts-expect-error TODO: fvtt-types v14 - Intentionally pass an incomplete source data object.
                assert.deepEqual(new DocumentSituationModifiers({}).source, defaultSourceModifiers);
                assert.deepEqual(new DocumentSituationModifiers(undefined).source, defaultSourceModifiers);
                //@ts-expect-error TODO: fvtt-types v14 - Intentionally pass null.
                assert.deepEqual(new DocumentSituationModifiers(null).source, defaultSourceModifiers);
                //@ts-expect-error TODO: fvtt-types v14 - Intentionally pass a number.
                assert.deepEqual(new DocumentSituationModifiers(0).source, defaultSourceModifiers);
                //@ts-expect-error TODO: fvtt-types v14 - Intentionally pass a number.
                assert.deepEqual(new DocumentSituationModifiers(1).source, defaultSourceModifiers);
                assert.deepEqual(new DocumentSituationModifiers().source, defaultSourceModifiers);
            })

            it('Store data depending on document type', async () => {
                const actor = await factory.createActor({type: 'character'});
                let modifiers = actor.getSituationModifiers();

                assert.deepEqual(modifiers.source, DocumentSituationModifiers._defaultModifiers);

                modifiers.source.noise.fixed = 1;
                await modifiers.updateDocument();

                assert.equal(modifiers.source.noise.fixed, 1);

                const scene = await factory.createScene({});
                modifiers = DocumentSituationModifiers.fromDocument(scene);

                assert.deepEqual(modifiers.source, DocumentSituationModifiers._defaultModifiers);

                modifiers.source.noise.fixed = 1;
                await modifiers.updateDocument();

                assert.equal(modifiers.source.noise.fixed, 1);
            })

            it('clear documents data to defaults', async () => {
                const actor = await factory.createActor({type: 'character'});

                const modifiers = actor.getSituationModifiers();
                
                modifiers.source.noise.fixed = 1;
                await modifiers.updateDocument();
                assert.notDeepEqual(modifiers.source, DocumentSituationModifiers._defaultModifiers);

                await modifiers.clearAll();
                assert.deepEqual(modifiers.source, DocumentSituationModifiers._defaultModifiers);
            });

            it('apply actor modifier effects during total calculation', async () => {
                const actor = await factory.createActor({
                    type: 'character',
                    system: {
                        situation_modifiers: {
                            environmental: {
                                active: { light: -1 }
                            }
                        }
                    }
                });

                await actor.createEmbeddedDocuments('ActiveEffect', [{
                    name: 'Low Light Vision',
                    system: {
                        targets: [{ id: 'm', applyTo: 'modifier' }],
                        changes: [{ key: 'environmental.low_light_vision', value: '1', type: 'custom', target: 'm' }]
                    },
                }]);

                const modifiers = actor.getSituationModifiers();
                const total = modifiers.getTotalFor('environmental', { reapply: true });

                assert.strictEqual(modifiers.environmental.applied.active.light, 0);
                assert.strictEqual(total, modifiers.environmental.levels.good);
            });

            it('let an actor light/glare selection replace the scene one', async () => {
                const scene = await factory.createScene({});
                const sceneModifiers = DocumentSituationModifiers.fromDocument(scene);
                sceneModifiers.environmental.setActive('light', -3);
                await sceneModifiers.updateDocument();

                const actor = await factory.createActor({type: 'character'});
                const [token] = await scene.createEmbeddedDocuments('Token', [{actorId: actor.id, actorLink: false, x: 0, y: 0}]);
                const modifiers = token.actor!.getSituationModifiers();
                modifiers.environmental.apply({reapply: true});
                assert.deepInclude(modifiers.environmental.applied.active, {light: -3}, 'scene light is inherited');

                modifiers.environmental.setActive('glare', -1);
                modifiers.environmental.apply({reapply: true});
                assert.deepInclude(modifiers.environmental.applied.active, {light: 0, glare: -1});
                assert.strictEqual(modifiers.environmental.total, -1);

                modifiers.environmental.toggleSelection('light', 0);
                modifiers.environmental.apply({reapply: true});
                assert.deepInclude(modifiers.environmental.applied.active, {light: 0, glare: 0}, 'neutral replaces glare');
                assert.strictEqual(modifiers.environmental.total, 0);

                modifiers.environmental.toggleSelection('light', 0);
                modifiers.environmental.apply({reapply: true});
                assert.deepInclude(modifiers.environmental.applied.active, {light: 0, glare: 0}, 'neutral stays selected');

                modifiers.environmental.setInactive('light');
                modifiers.environmental.apply({reapply: true});
                assert.deepInclude(modifiers.environmental.applied.active, {light: -3}, 'scene light is back');
                assert.strictEqual(modifiers.environmental.total, -3);
            });

            it('apply actor senses once, with or without a matching effect', async () => {
                const actor = await factory.createActor({
                    type: 'character',
                    system: {
                        visibilityChecks: { capabilities: { physical: { thermographic: true } } },
                        situation_modifiers: { environmental: { active: { light: -6 } } },
                    }
                });

                const modifiers = actor.getSituationModifiers();
                assert.strictEqual(modifiers.getTotalFor('environmental', { reapply: true }), -3, 'thermographic vision');

                await actor.createEmbeddedDocuments('ActiveEffect', [{
                    name: 'Thermographic Vision',
                    system: {
                        targets: [{ id: 'm', applyTo: 'modifier' }],
                        changes: [{ key: 'environmental.thermographic_vision', value: '1', type: 'custom', target: 'm' }]
                    },
                }]);
                assert.strictEqual(modifiers.getTotalFor('environmental', { reapply: true }), -3, 'not shifted twice');
            });

            it('apply onlyForItemTest modifier effects only for the matching test item', async () => {
                const actor = await factory.createActor({
                    type: 'character',
                    system: {
                        situation_modifiers: {
                            environmental: {
                                active: { light: -1 }
                            }
                        }
                    }
                });

                const items = await actor.createEmbeddedDocuments('Item', [
                    { type: 'action', name: 'Matching Action' },
                    { type: 'action', name: 'Other Action' }
                ]);
                const matchingItem = items[0] as SR5Item;
                const otherItem = items[1] as SR5Item;

                await matchingItem.createEmbeddedDocuments('ActiveEffect', [{
                    name: 'Scoped Low Light Vision',
                    system: {
                        targets: [{ id: 'm', applyTo: 'modifier', onlyForItemTest: true }],
                        changes: [{ key: 'environmental.low_light_vision', value: '1', type: 'custom', target: 'm' }]
                    },
                }]);

                const matchingTest = (await TestCreator.fromItem(matchingItem, actor, { showDialog: false, showMessage: false }))!;
                const otherTest = (await TestCreator.fromItem(otherItem, actor, { showDialog: false, showMessage: false }))!;

                const modifiers = actor.getSituationModifiers();
                const unmatchedTotal = modifiers.getTotalFor('environmental', { reapply: true, test: otherTest });
                const matchedTotal = modifiers.getTotalFor('environmental', { reapply: true, test: matchingTest });

                assert.strictEqual(unmatchedTotal, modifiers.environmental.levels.light);
                assert.strictEqual(matchedTotal, modifiers.environmental.levels.good);
            });

            it('applies noise.noise_reduction modifier effects to reduce negative noise penalties without exceeding zero', async () => {
                const actor = await factory.createActor({ type: 'character' });
                const modifiers = actor.getSituationModifiers();
                modifiers.source.noise.active.value = -5;
                await modifiers.updateDocument();

                await actor.createEmbeddedDocuments('ActiveEffect', [{
                    name: 'E-War Noise Reduction',
                    system: {
                        targets: [{ id: 'm', applyTo: 'modifier' }],
                        changes: [{ key: 'noise.noise_reduction', value: '3', type: 'custom', target: 'm' }]
                    },
                }]);

                assert.strictEqual(actor.getSituationModifiers().getTotalFor('noise', { reapply: true }), -2);

                modifiers.source.noise.active.value = -2;
                await modifiers.updateDocument();
                assert.strictEqual(actor.getSituationModifiers().getTotalFor('noise', { reapply: true }), 0);

                modifiers.source.noise.active.value = 0;
                await modifiers.updateDocument();
                assert.strictEqual(actor.getSituationModifiers().getTotalFor('noise', { reapply: true }), 0);
            });

            it('adds up the noise reduction of several modifier effects', async () => {
                const actor = await factory.createActor({ type: 'character' });
                const modifiers = actor.getSituationModifiers();
                modifiers.source.noise.active.value = -5;
                await modifiers.updateDocument();

                await actor.createEmbeddedDocuments('ActiveEffect', ['1', '3'].map(value => ({
                    name: `Noise Reduction ${value}`,
                    system: {
                        targets: [{ id: 'm', applyTo: 'modifier' }],
                        changes: [{ key: 'noise.noise_reduction', value, type: 'custom', target: 'm' }]
                    },
                })));

                assert.strictEqual(actor.getSituationModifiers().getTotalFor('noise', { reapply: true }), -1);
            });
        })
    })
}
