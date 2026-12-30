import { SR5TestFactory } from './utils';
import { SuccessTestEffectsFlow } from '@/module/effect/flows/SuccessTestEffectsFlow';
import type { SR5Item } from '@/module/item/SR5Item';
import { ModifiableValue } from '@/module/mods/ModifiableValue';
import { SkillTest } from '../module/tests/SkillTest';
import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { TestCreator } from '../module/tests/TestCreator';
import { OpposedTest } from '../module/tests/OpposedTest';
import { ActionRollType } from 'src/module/types/item/Action';
import { DataDefaults } from '../module/data/DataDefaults';
import { SR5ActiveEffect } from 'src/module/effect/SR5ActiveEffect';
import type { SR5ActiveEffectConfig } from '@/module/effect/SR5ActiveEffectConfig';
import { ModifiableValueType } from '@/module/types/template/Base';
import { ExtendedTestFlow } from '@/module/flows/ExtendedTestFlow';
import { ExtendedTestStorage } from '@/module/storage/ExtendedTestStorage';

export const shadowrunSR5ActiveEffect = (context: QuenchBatchContext) => {
    const factory = new SR5TestFactory();
    const { describe, it, after } = context;
    const assert: Chai.AssertStatic = context.assert;

    after(async function () {
        // Deleting the actors and items of this batch takes longer than a single test.
        this.timeout(30000);
        await factory.destroy();
    });

    /**
     * Helper to create a standardized change object for testing.
     * @param value The value to apply in the change.
     * @param mode The effect mode (default: ADD).
     * @param priority The priority for the change (default: mode * 10).
     * @returns The change object.
     */
    const createTestChange = (
        effect: SR5ActiveEffect, id: number,
        overrides: Partial<ModifiableValueType['changes'][number]> = {},
    ): ModifiableValueType['changes'][number] => {
        const change = effect.system.changes[id];
        return DataDefaults.createData('change_entry', {
            name: effect.name,
            value: parseInt(String(change.value)),
            type: change.type,
            priority: parseInt(String(change.priority)),
            source: effect.uuid,
            ...overrides,
        });
    };

    /**
     * Create a character with deterministic zero-rated, defaultable active skills.
     * These tests must not depend on the world's configured skill compendia.
     */
    const createCharacterWithSkills = async (skills: string[]) => {
        return factory.createActor({
            type: 'character',
            items: skills.map(name => ({
                name,
                type: 'skill',
                system: {
                    type: 'skill',
                    skill: {
                        category: 'active',
                        rating: 0,
                        defaulting: true,
                        attribute: 'agility',
                    },
                },
            })),
        }, { skipDefaultSkills: true });
    };

    describe('SR5ActiveEffect', () => {
        it('resolves the owning actor for nested item effects', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const [weapon] = await actor.createEmbeddedDocuments('Item', [{
                type: 'weapon',
                name: 'Parent Weapon',
                system: { category: 'range' },
            }]);

            await weapon.createNestedItem({
                type: 'modification',
                name: 'Nested Mod',
                effects: [{
                    name: 'Nested Effect',
                    system: {
                        targets: [{ id: 'item', applyTo: 'item' }],
                        changes: [
                            { key: 'system.technology.cost', value: '50', type: 'add', target: 'item' },
                        ],
                    },
                }],
            } as Item.Source);

            const nestedEffect = weapon.items[0]?.effects.contents[0];
            assert.exists(nestedEffect);
            assert.strictEqual(nestedEffect?.actor, actor);
        });

        it('MODIFY mode: apply system custom mode to main and sub value-keys', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const effects = await actor.createEmbeddedDocuments('ActiveEffect', [{
                origin: actor.uuid,
                disabled: false,
                name: 'Test Effect',
                system: {
                    changes: [
                        { key: 'system.attributes.body.changes', value: '2', type: 'add' },
                        { key: 'system.attributes.body', value: '2', type: 'add' }
                    ]
                }
            }]);

            assert.deepEqual(actor.system.attributes.body.changes, [
                createTestChange(effects[0], 0),
                createTestChange(effects[0], 1),
            ]);
            assert.strictEqual(actor.system.attributes.body.value, 4);
        });

        it('OVERRIDE mode: apply the system override mode', async () => {
            const actor = await createCharacterWithSkills(['Automatics']);

            // Assert overridden default values.
            assert.strictEqual(actor.system.skills.active.automatics.canDefault, true);

            const effects = await actor.createEmbeddedDocuments('ActiveEffect', [{
                origin: actor.uuid,
                disabled: false,
                name: 'Test Effect',
                system: {
                    changes: [
                        { key: 'system.attributes.body', value: '3', type: 'override' },
                        { key: 'system.attributes.agility.value', value: '3', type: 'override' },
                        { key: 'system.nuyen', value: '4', type: 'override' },
                        { key: 'system.skills.active.automatics.canDefault', value: 'false', type: 'override' },
                    ]
                }
            }]);

            // ModifiableValue should have a custom override value
            // Case - Direct change key
            assert.deepEqual(actor.system.attributes.body.changes, [createTestChange(effects[0], 0)]);
            assert.strictEqual(actor.system.attributes.body.base, 0);
            assert.strictEqual(actor.system.attributes.body.value, 3);
            // Case - Indirect change key
            assert.deepEqual(actor.system.attributes.agility.changes, [createTestChange(effects[0], 1)]);
            assert.strictEqual(actor.system.attributes.agility.base, 0);
            assert.strictEqual(actor.system.attributes.agility.value, 3);

            // Case - ModifiableValue with a direct key not part of value calculation (see SR5ActiveEffect.modifiableValueProperties)
            // Skill automatics normally can default, which we overwrite here.
            // FVTT types currently do not support the `TypedObjectField` type, so we need to cast it.
            const active = actor.system.skills.active;
            assert.deepEqual(active.automatics.changes, []);
            assert.strictEqual(active.automatics.canDefault, false);

            // Default literal value change
            assert.strictEqual(actor.system.nuyen, 4);
        });

        describe('OVERRIDE mode', () => {
            it('apply the custom override mode', async () => {
                const actor = await factory.createActor({ type: 'character' });
                const effects = await actor.createEmbeddedDocuments('ActiveEffect', [{
                    origin: actor.uuid,
                    disabled: false,
                    name: 'Test Effect',
                    system: {
                        changes: [
                            { key: 'system.attributes.body', value: '5', type: 'add' },
                            { key: 'system.attributes.body', value: '3', type: 'override' },
                        ]
                    }
                }]);

                assert.strictEqual(actor.system.attributes.body.changes.length, 2);
                assert.deepEqual(actor.system.attributes.body.changes, [
                    // The override masks the preceding add, which is marked as invalidated.
                    createTestChange(effects[0], 0, { invalidated: true }),
                    createTestChange(effects[0], 1),
                ]);
                assert.strictEqual(actor.system.attributes.body.value, 3);
            });

            it('apply custom override mode, none ModifiableValue should work without altering anything', async () => {
                const actor = await factory.createActor({ type: 'character' });
                const effect = await actor.createEmbeddedDocuments('ActiveEffect', [
                    {
                        origin: actor.uuid,
                        disabled: false,
                        name: 'Test Effect',
                    },
                ]);
                await effect[0]?.update({
                    system: {
                        changes: [{
                            key: 'system.modifiers.global',
                            value: '3',
                            type: 'override',
                        }]
                    },
                });

                assert.strictEqual(actor.system.modifiers.global, 3);
            });
        });

        it('ADD mode: adding to ModifiableField should cause MODIFY mode to be used', async () => {
            const actor = await createCharacterWithSkills(['Automatics']);

            assert.strictEqual(actor.system.attributes.body.value, 0);
            assert.strictEqual(actor.system.skills.active.automatics.value, 0);

            const effects = await actor.createEmbeddedDocuments('ActiveEffect', [{
                origin: actor.uuid,
                disabled: false,
                name: 'Test Effect',
                system: {
                    changes: [
                        { key: 'system.attributes.body', value: '3', type: 'add' },
                        { key: 'system.skills.active.automatics', value: '3', type: 'add' },
                    ],
                }
            }]);

            assert.strictEqual(actor.system.attributes.body.value, 3);
            assert.deepEqual(actor.system.attributes.body.changes, [createTestChange(effects[0], 0)]);
            assert.strictEqual(actor.system.skills.active.automatics.value, 3);
            assert.deepEqual(actor.system.skills.active.automatics.changes, [createTestChange(effects[0], 1)]);
        });

        it('ADD mode: adding to ModifiableField property should cause MODIFY mode to be used', async () => {
            const actor = await createCharacterWithSkills(['Automatics']);

            assert.strictEqual(actor.system.attributes.body.value, 0);
            assert.strictEqual(actor.system.skills.active.automatics.value, 0);

            const effects = await actor.createEmbeddedDocuments('ActiveEffect', [{
                origin: actor.uuid,
                disabled: false,
                name: 'Test Effect',
                system: {
                    changes: [
                        { key: 'system.attributes.body.value', value: '3', type: 'add' },
                        { key: 'system.skills.active.automatics.value', value: '3', type: 'add' },
                    ]
                }
            }]);

            assert.strictEqual(actor.system.attributes.body.value, 3);
            assert.deepEqual(actor.system.attributes.body.changes, [createTestChange(effects[0], 0)]);
            assert.strictEqual(actor.system.skills.active.automatics.value, 3);
            assert.deepEqual(actor.system.skills.active.automatics.changes, [createTestChange(effects[0], 1)]);
        });

        it('UPGRADE mode: should raise the value to a max', async () => {
            const actor = await factory.createActor({
                type: 'character',
                system: {
                    attributes: { body: { base: 2 } },
                },
            }, { skipDefaultSkills: true });

            await actor.createEmbeddedDocuments('Item', [{
                type: 'skill',
                name: 'Automatics',
                system: {
                    type: 'skill',
                    skill: {
                        attribute: 'agility',
                        rating: 2,
                    }
                }
            }]);

            assert.strictEqual(actor.system.attributes.body.base, 2);
            assert.strictEqual(actor.system.skills.active.automatics.base, 2);

            const effects = await actor.createEmbeddedDocuments('ActiveEffect', [{
                origin: actor.uuid,
                disabled: false,
                name: 'Test Effect',
                system: {
                    changes: [
                        { key: 'system.skills.active.automatics.value', value: '3', type: 'upgrade' },
                        { key: 'system.attributes.body.value', value: '3', type: 'upgrade' },
                    ]
                }
            }]);

            assert.strictEqual(actor.system.attributes.body.value, 3);
            assert.deepEqual(actor.system.attributes.body.changes, [createTestChange(effects[0], 0)]);
            assert.strictEqual(actor.system.skills.active.automatics.value, 3);
            assert.deepEqual(actor.system.skills.active.automatics.changes, [createTestChange(effects[0], 1)]);
        });

        it('UPGRADE mode: uses the highest value for multiple upgrade changes', async () => {
            const actor = await factory.createActor({ type: 'character' }, { skipDefaultSkills: true });

            await actor.createEmbeddedDocuments('Item', [{
                type: 'skill',
                name: 'Automatics',
                system: {
                    type: 'skill',
                    skill: {
                        attribute: 'agility',
                        rating: 2,
                    }
                }
            }]);

            assert.strictEqual(actor.system.skills.active.automatics.base, 2);

            await actor.createEmbeddedDocuments('ActiveEffect', [{
                origin: actor.uuid,
                disabled: false,
                name: 'Test Effect',
                system: {
                    changes: [
                        { key: 'system.skills.active.automatics.value', value: '5', type: 'upgrade' },
                        { key: 'system.skills.active.automatics.value', value: '3', type: 'upgrade' },
                    ]
                }
            }]);

            assert.strictEqual(actor.system.skills.active.automatics.value, 5);
        });

        it('DOWNGRADE mode: should reduce the value to a min', async () => {
            const actor = await factory.createActor({
                type: 'character',
                system: {
                    attributes: { body: { base: 5 } },
                },
            }, { skipDefaultSkills: true });

            await actor.createEmbeddedDocuments('Item', [{
                type: 'skill',
                name: 'Automatics',
                system: {
                    type: 'skill',
                    skill: {
                        attribute: 'agility',
                        rating: 5,
                    }
                }
            }]);

            assert.strictEqual(actor.system.attributes.body.base, 5);
            assert.strictEqual(actor.system.skills.active.automatics.base, 5);

            const effects = await actor.createEmbeddedDocuments('ActiveEffect', [{
                origin: actor.uuid,
                disabled: false,
                name: 'Test Effect',
                system: {
                    changes: [
                        { key: 'system.skills.active.automatics.value', value: '3', type: 'downgrade' },
                        { key: 'system.attributes.body.value', value: '3', type: 'downgrade' },
                    ]
                }
            }]);

            assert.strictEqual(actor.system.attributes.body.value, 3);
            assert.deepEqual(actor.system.attributes.body.changes, [createTestChange(effects[0], 0)]);
            assert.strictEqual(actor.system.skills.active.automatics.value, 3);
            assert.deepEqual(actor.system.skills.active.automatics.changes, [createTestChange(effects[0], 1)]);
        });

        it('DOWNGRADE mode: uses the lowest value for multiple downgrade changes', async () => {
            const actor = await factory.createActor({ type: 'character' }, { skipDefaultSkills: true });

            await actor.createEmbeddedDocuments('Item', [{
                type: 'skill',
                name: 'Automatics',
                system: {
                    type: 'skill',
                    skill: {
                        attribute: 'agility',
                        rating: 6,
                    }
                }
            }]);

            await actor.createEmbeddedDocuments('ActiveEffect', [{
                origin: actor.uuid,
                disabled: false,
                name: 'Test Effect',
                system: {
                    changes: [
                        { key: 'system.skills.active.automatics.value', value: '3', type: 'downgrade' },
                        { key: 'system.skills.active.automatics.value', value: '5', type: 'downgrade' },
                    ]
                }
            }]);

            assert.strictEqual(actor.system.skills.active.automatics.value, 3);
        });

        it('MULTIPLY mode: multiplies base values by the change value', async () => {
            const actor = await factory.createActor({
                type: 'character',
                system: {
                    attributes: { body: { base: 5 } },
                },
            }, { skipDefaultSkills: true });

            await actor.createEmbeddedDocuments('Item', [{
                type: 'skill',
                name: 'Automatics',
                system: {
                    type: 'skill',
                    skill: {
                        attribute: 'agility',
                        rating: 5,
                    }
                }
            }]);

            assert.strictEqual(actor.system.attributes.body.base, 5);
            assert.strictEqual(actor.system.skills.active.automatics.base, 5);

            const effects = await actor.createEmbeddedDocuments('ActiveEffect', [{
                origin: actor.uuid,
                disabled: false,
                name: 'Test Effect',
                system: {
                    changes: [
                        { key: 'system.skills.active.automatics.value', value: '3', type: 'multiply' },
                        { key: 'system.attributes.body.value', value: '3', type: 'multiply' },
                    ]
                }
            }]);

            assert.strictEqual(actor.system.attributes.body.value, 15);
            assert.deepEqual(actor.system.attributes.body.changes, [createTestChange(effects[0], 0)]);
            assert.strictEqual(actor.system.skills.active.automatics.value, 15);
            assert.deepEqual(actor.system.skills.active.automatics.changes, [createTestChange(effects[0], 1)]);
        });

        it('SUBTRACT mode: subtracts the change value from base values', async () => {
            const actor = await factory.createActor({
                type: 'character',
                system: {
                    attributes: { body: { base: 5 } },
                },
            }, { skipDefaultSkills: true });

            await actor.createEmbeddedDocuments('Item', [{
                type: 'skill',
                name: 'Automatics',
                system: {
                    type: 'skill',
                    skill: {
                        attribute: 'agility',
                        rating: 5,
                    }
                }
            }]);

            const effects = await actor.createEmbeddedDocuments('ActiveEffect', [{
                origin: actor.uuid,
                disabled: false,
                name: 'Test Effect',
                system: {
                    changes: [
                        { key: 'system.skills.active.automatics.value', value: '3', type: 'subtract' },
                        { key: 'system.attributes.body.value', value: '3', type: 'subtract' },
                    ]
                }
            }]);

            assert.strictEqual(actor.system.attributes.body.value, 2);
            assert.deepEqual(actor.system.attributes.body.changes, [createTestChange(effects[0], 0)]);
            assert.strictEqual(actor.system.skills.active.automatics.value, 2);
            assert.deepEqual(actor.system.skills.active.automatics.changes, [createTestChange(effects[0], 1)]);
        });
    });
    /**
     * Tests around the systems 'advanced' effects on top of Foundry core active effects.
     */
    describe('SR5AdvancedEffect apply-to modes', () => {
        it('A default active effect should adhere to apply-to actor rules', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const effects = (await actor.createEmbeddedDocuments('ActiveEffect', [{
                system: { changes: [{ key: 'system.attributes.body', value: '3', type: 'add' }] },
                name: 'Test Effect',
            }])) as SR5ActiveEffect[];

            const effect = effects.pop()!;
            assert.strictEqual(effect.system.targets[0].applyTo, 'actor');
        });

        it('_preCreate auto-binding: target-less changes are bound to the seeded actor target and apply', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const effects = (await actor.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Binding Test',
                system: { changes: [{ key: 'system.attributes.body', value: '2', type: 'add' }] },
            }])) as SR5ActiveEffect[];

            const effect = effects[0];
            assert.lengthOf(effect.system.targets, 1, 'one actor target was seeded');
            assert.strictEqual(effect.system.targets[0].applyTo, 'actor');
            assert.strictEqual(effect.system.changes[0].target, effect.system.targets[0].id, 'change was bound to the seeded target');
            assert.strictEqual(actor.system.attributes.body.value, 2, 'change applied to actor data');
        });

        it('target-less changes added after creation still apply to the actor', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const effects = (await actor.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Late Change Test',
            }])) as SR5ActiveEffect[];

            // Changes added by update, macros or imports carry no target and must not be dropped.
            await effects[0].update({
                system: { changes: [{ key: 'system.attributes.body', value: '2', type: 'add' }] },
            });

            assert.strictEqual(effects[0].system.changes[0].target, '', 'change carries no target');
            assert.strictEqual(actor.system.attributes.body.value, 2, 'change applied to actor data');
        });

        it('changes of an effect without any target fall back to actor application', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const effects = (await actor.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Target-less Test',
                system: { changes: [{ key: 'system.attributes.body', value: '2', type: 'add' }] },
            }])) as SR5ActiveEffect[];

            // Effects predating targets, or stripped of them, must keep working as plain actor effects.
            await effects[0].update({ system: { targets: [] } });

            assert.lengthOf(effects[0].system.targets, 0, 'effect has no target');
            assert.strictEqual(actor.system.attributes.body.value, 2, 'change applied to actor data');
        });

        it('the config sheet shows and saves the actor target of an effect without targets', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const effects = (await actor.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Target-less Sheet Test',
                system: { changes: [{ key: 'system.attributes.body', value: '2', type: 'add' }] },
            }])) as SR5ActiveEffect[];
            const effect = effects[0];

            // Effects created with their parent skip _preCreate and are stored like this.
            await effect.update({ system: { targets: [], changes: [{ key: 'system.attributes.body', value: '2', type: 'add', target: '' }] } });
            assert.lengthOf(effect.system.targets, 0, 'effect has no target');

            const sheet = effect.sheet as SR5ActiveEffectConfig;
            try {
                await sheet.render({ force: true });
                assert.deepEqual(sheet.clone.system.targets.map(target => target.applyTo), ['actor'], 'sheet shows the actor target');
                assert.strictEqual(sheet.clone.system.changes[0].target, sheet.clone.system.targets[0].id, 'change shows the actor target');
                assert.lengthOf(effect.system.targets, 0, 'rendering leaves the effect unchanged');

                await sheet.submit();
                assert.deepEqual(effect.system.targets.map(target => target.applyTo), ['actor'], 'submit saved the actor target');
                assert.strictEqual(effect.system.changes[0].target, effect.system.targets[0].id, 'submit saved the change target');
                assert.strictEqual(actor.system.attributes.body.value, 2, 'change still applies to actor data');
            } finally {
                await sheet.close();
            }
        });

        it('Create an item effect and assert its not created on actor as until FoundryVTT v10', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const items = await actor.createEmbeddedDocuments('Item', [{
                name: 'Test Item',
                type: 'weapon',
                system: { category: 'range' }
            }]);
            const weapon = items[0];
            const effects = await weapon.createEmbeddedDocuments('ActiveEffect', [{
                origin: weapon.uuid,
                name: 'Test Effect',
                transfer: true, // Foundry uses transfer to find item effects that should be transferred. This is disabled by the system.
                system: { changes: [{ key: 'system.limit', value: '3', type: 'add' }] },
            }]);

            // Effects with a custom applyTo should not be applied to the actor.
            assert.lengthOf(effects, 1);
            assert.lengthOf(actor.effects.contents, 0);
            assert.lengthOf(weapon.effects.contents, 1);
        });

        it('ACTOR apply-to: Only actor and targeted_actor effects should apply onto an actor', async () => {
            const actor = await factory.createActor({ type: 'character' });
            await actor.createEmbeddedDocuments('ActiveEffect', [
                {
                    name: 'Actor Effect',
                    system: {
                        changes: [{ key: 'system.attributes.body', value: '3', type: 'add', target: 't' }],
                        targets: [{ id: 't', applyTo: 'actor' }],
                    },
                },
                {
                    name: 'Targeted Actor Effect',
                    system: {
                        changes: [{ key: 'system.attributes.body', value: '3', type: 'add', target: 't' }],
                        targets: [{ id: 't', applyTo: 'targeted_actor' }],
                    },
                },
                {
                    name: 'Test_All Effect',
                    system: {
                        changes: [{ key: 'system.attributes.body', value: '3', type: 'add', target: 't' }],
                        targets: [{ id: 't', applyTo: 'test_all' }],
                    },
                },
                {
                    name: 'Test_Item Effect',
                    system: {
                        changes: [{ key: 'system.attributes.body', value: '3', type: 'add', target: 't' }],
                        targets: [{ id: 't', applyTo: 'test_item' }],
                    },
                },
                {
                    name: 'Incoming Test Effect',
                    system: {
                        changes: [{ key: 'system.attributes.body', value: '3', type: 'add', target: 't' }],
                        targets: [{ id: 't', applyTo: 'test_target' }],
                    },
                },
                {
                    name: 'Modifiers Effect',
                    system: {
                        changes: [{ key: 'system.attributes.body', value: '3', type: 'add', target: 't' }],
                        targets: [{ id: 't', applyTo: 'modifier' }],
                    },
                },
            ]);

            assert.lengthOf(actor.effects.contents, 6);
            assert.lengthOf(actor.system.attributes.body.changes, 2);
            assert.equal(actor.system.attributes.body.value, 6);
        });

        it('ACTOR apply-to: mixed-target effects only apply actor-bound changes onto an actor', async () => {
            const actor = await factory.createActor({ type: 'character' });
            await actor.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Mixed Target Effect',
                system: {
                    targets: [
                        { id: 'actor-target', applyTo: 'actor' },
                        { id: 'test-target', applyTo: 'test_all' },
                    ],
                    changes: [
                        { key: 'system.attributes.body', value: '2', type: 'add', target: 'actor-target' },
                        { key: 'system.attributes.body', value: '4', type: 'add', target: 'test-target' },
                    ],
                },
            }]);

            assert.lengthOf(actor.effects.contents, 1);
            assert.lengthOf(actor.system.attributes.body.changes, 1);
            assert.equal(actor.system.attributes.body.value, 2);
        });

        it('TARGETED_ACTOR apply-to: create copied effects with resolved values on the target actor', async () => {
            const attacker = await factory.createActor({
                type: 'character',
                system: {
                    attributes: { body: { base: 2 } },
                    skills: { active: { automatics: { base: 3 } } }
                }
            });
            const target = await factory.createActor({ type: 'character' });

            const items = await attacker.createEmbeddedDocuments('Item', [{ type: 'action', name: 'Test Action' }]);
            const item = items[0];

            await item.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Targeted Effect',
                system: {
                    targets: [{ id: 't', applyTo: 'targeted_actor' }],
                    changes: [{ key: 'system.attributes.body', value: '@data.pool.value', type: 'add', target: 't' }],
                }
            }]);

            const test = (await TestCreator.fromItem(item, attacker, { showDialog: false, showMessage: false }))!;

            await test.evaluate();
            await test.effects.createTargetActorEffects(target);

            const appliedEffect = target.effects.find((effect) => effect.name === 'Targeted Effect') as SR5ActiveEffect | undefined;
            if (!appliedEffect) throw new Error('Expected copied targeted actor effect to exist on target actor.');

            assert.strictEqual(appliedEffect.system.appliedByTest, true);
            assert.strictEqual(appliedEffect.system.changes[0].value, test.pool.value);
            assert.strictEqual(target.system.attributes.body.value, test.pool.value);
        });

        it('TARGETED_ACTOR apply-to: render a baked comparison as the destination field expects', async () => {
            const attacker = await factory.createActor({ type: 'character', system: { attributes: { body: { base: 2 } } } });
            const target = await factory.createActor({ type: 'character' });

            const items = await attacker.createEmbeddedDocuments('Item', [{ type: 'action', name: 'Test Action' }]);
            const item = items[0];

            await item.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Targeted Effect',
                system: {
                    targets: [{ id: 't', applyTo: 'targeted_actor' }],
                    // A comparison baked for the destination number field must render as 1, not 'true'.
                    changes: [{ key: 'system.attributes.body', value: '@data.pool.value >= 0', type: 'add', target: 't' }],
                }
            }]);

            const test = (await TestCreator.fromItem(item, attacker, { showDialog: false, showMessage: false }))!;

            await test.evaluate();
            await test.effects.createTargetActorEffects(target);

            const appliedEffect = target.effects.find((effect) => effect.name === 'Targeted Effect') as SR5ActiveEffect | undefined;
            if (!appliedEffect) throw new Error('Expected copied targeted actor effect to exist on target actor.');

            assert.strictEqual(appliedEffect.system.changes[0].value, 1);
            assert.strictEqual(target.system.attributes.body.value, 1);
        });

        it('TEST_ALL apply-to: Actor effect applies to test', async () => {
            const limitValue = 3;
            const poolValue = 3;
            const hitsValue = 3;

            const actor = await factory.createActor({ type: 'character' });
            const effects = await actor.createEmbeddedDocuments('ActiveEffect', [{
                origin: actor.uuid,
                name: 'Test Effect',
                system: {
                    targets: [{ id: 't', applyTo: 'test_all' }],
                    changes: [
                        // NOTE: test doesn't use system.
                        { key: 'data.limit', value: `${limitValue}`, type: 'add', target: 't' },
                        { key: 'data.pool', value: `${poolValue}`, type: 'add', target: 't' },
                        { key: 'data.values.hits', value: `${poolValue}`, type: 'add', target: 't' },
                    ]
                }
            }]);

            const action = DataDefaults.createData('action_roll', { test: 'SuccessTest' });

            const test = await TestCreator.fromAction(action, actor, { showDialog: false, showMessage: false });
            if (!test) throw new Error('Failed to create test from action.');

            await test.execute();

            assert.deepEqual(test.limit.changes, [createTestChange(effects[0], 0)]);
            assert.equal(test.limit.value, limitValue);
            // SuccessTest will always include global and wounds modifier by default.
            assert.deepEqual(test.pool.changes, [createTestChange(effects[0], 1)]);
            assert.equal(test.pool.value, poolValue);
            assert.deepEqual(test.hits.changes, [createTestChange(effects[0], 2)]);
            assert.isAtLeast(test.hits.value, hitsValue);
        });

        it('TEST_ALL apply-to: Item effect applies to test', async () => {
            const limitValue = 3;
            const poolValue = 3;
            const hitsValue = 3;

            const actor = await factory.createActor({ type: 'character' });
            const items = await actor.createEmbeddedDocuments('Item', [{ type: 'action', name: 'Test Action' }]);

            const item = items.pop()!;

            const effects = await item.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Test Effect',
                system: {
                    targets: [{ id: 't', applyTo: 'test_all' }],
                    changes: [
                        // NOTE: test doesn't use system.
                        { key: 'data.limit', value: `${limitValue}`, type: 'add', target: 't' },
                        { key: 'data.pool', value: `${poolValue}`, type: 'add', target: 't' },
                        { key: 'data.values.hits', value: `${poolValue}`, type: 'add', target: 't' },
                    ],
                }
            }]);

            const test = (await TestCreator.fromItem(item, actor, { showDialog: false, showMessage: false }))!;

            await test.execute();

            assert.deepEqual(test.limit.changes, [createTestChange(effects[0], 0)]);
            assert.equal(test.limit.value, limitValue);
            // SuccessTest will always include global and wounds modifier by default.
            assert.deepEqual(test.pool.changes, [createTestChange(effects[0], 1)]);
            assert.equal(test.pool.value, poolValue);
            assert.deepEqual(test.hits.changes, [createTestChange(effects[0], 2)]);
            assert.isAtLeast(test.hits.value, hitsValue);
        });

        it('INCOMING TEST apply-to: targeted actor effect modifies the incoming test only', async () => {
            const attacker = await factory.createActor({ type: 'character' });
            const target = await factory.createActor({ type: 'character' });
            const other = await factory.createActor({ type: 'character' });

            await target.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Incoming Target Effect',
                system: {
                    targets: [
                        {
                            id: 'incoming',
                            applyTo: 'test_target',
                            conditions: [{ type: 'categories', values: ['social'] }],
                        },
                        { id: 'actor', applyTo: 'actor' },
                    ],
                    changes: [
                        { key: 'data.pool', value: '2', type: 'add', target: 'incoming' },
                        { key: 'system.attributes.body', value: '4', type: 'add', target: 'actor' },
                    ],
                },
            }]);
            await other.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Untargeted Incoming Effect',
                system: {
                    targets: [{ id: 'incoming', applyTo: 'test_target' }],
                    changes: [{ key: 'data.pool', value: '9', type: 'add', target: 'incoming' }],
                },
            }]);

            const action = DataDefaults.createData('action_roll', {
                test: SkillTest.name,
                categories: ['social'],
            });
            const test = (await TestCreator.fromAction(
                action,
                attacker,
                { showDialog: false, showMessage: false },
            ))!;
            test.targets = [target];
            test.prepareTestCategories();
            test.effects.applyAllEffects();
            ModifiableValue.calcTotal(test.pool);

            assert.strictEqual(test.pool.value, 2);
            assert.include(test.pool.changes.map(change => change.name), 'Incoming Target Effect');
            assert.notInclude(test.pool.changes.map(change => change.name), 'Untargeted Incoming Effect');
            assert.strictEqual(target.system.attributes.body.value, 4, 'actor-targeted change still applies only to actor data');
        });

        it('SR5 Running Modifiers: ranged attack vs a running/sprinting target gets -2/-4 (test_target)', async () => {
            const attacker = await factory.createActor({ type: 'character' });
            const target = await factory.createActor({ type: 'character' });
            const ranged = await factory.createItem({
                type: 'weapon',
                system: { category: 'range', action: { test: 'RangedAttackTest' } },
            });

            const rangedPoolVsTarget = async () => {
                const test = (await TestCreator.fromItem(ranged, attacker, { showDialog: false, showMessage: false }))!;
                test.targets = [target];
                test.prepareTestCategories();
                test.effects.applyAllEffects();
                ModifiableValue.calcTotal(test.pool);
                return test.pool.value;
            };

            const baseline = await rangedPoolVsTarget();

            await target.toggleStatusEffect('sr5run', { active: true });
            assert.equal(await rangedPoolVsTarget(), baseline - 2, 'ranged attack vs a running target should be -2');

            await target.toggleStatusEffect('sr5run', { active: false });
            await target.toggleStatusEffect('sr5sprint', { active: true });
            assert.equal(await rangedPoolVsTarget(), baseline - 4, 'ranged attack vs a sprinting target should be -4');
        });

        it('SR5 Running Modifiers: a melee attack vs a running target gets no ranged penalty', async () => {
            const attacker = await factory.createActor({ type: 'character' });
            const target = await factory.createActor({ type: 'character' });
            const melee = await factory.createItem({
                type: 'weapon',
                system: { category: 'melee', action: { test: 'MeleeAttackTest' } },
            });

            const meleePoolVsTarget = async () => {
                const test = (await TestCreator.fromItem(melee, attacker, { showDialog: false, showMessage: false }))!;
                test.targets = [target];
                test.prepareTestCategories();
                test.effects.applyAllEffects();
                ModifiableValue.calcTotal(test.pool);
                return test.pool.value;
            };

            const baseline = await meleePoolVsTarget();
            await target.toggleStatusEffect('sr5run', { active: true });
            assert.equal(await meleePoolVsTarget(), baseline, 'the ranged-only penalty must not apply to melee attacks');
        });

        it('INCOMING TEST apply-to: targeted actor item effects apply and resolve target-side dynamic values', async () => {
            const attacker = await factory.createActor({ type: 'character' });
            const target = await factory.createActor({ type: 'character' });
            const items = await target.createEmbeddedDocuments('Item', [{
                type: 'action',
                name: 'Target-side Source',
                system: { action: { mod: 4 } },
            }]);
            const item = items[0];

            await item.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Target Item Incoming Effect',
                system: {
                    targets: [{ id: 'incoming', applyTo: 'test_target' }],
                    changes: [{ key: 'data.pool', value: '@system.action.mod', type: 'add', target: 'incoming' }],
                },
            }]);

            const action = DataDefaults.createData('action_roll', { test: SkillTest.name });
            const test = (await TestCreator.fromAction(
                action,
                attacker,
                { showDialog: false, showMessage: false },
            ))!;
            test.targets = [target];
            test.effects.applyAllEffects();
            ModifiableValue.calcTotal(test.pool);

            assert.strictEqual(test.pool.value, 4);
            assert.include(test.pool.changes.map(change => change.name), 'Target Item Incoming Effect');
        });

        it('INCOMING TEST apply-to: multiple target effects stack while duplicate actor targets apply once', async () => {
            const attacker = await factory.createActor({ type: 'character' });
            const targetA = await factory.createActor({ type: 'character' });
            const targetB = await factory.createActor({ type: 'character' });

            await targetA.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Incoming A',
                system: {
                    targets: [{ id: 'incoming', applyTo: 'test_target' }],
                    changes: [{ key: 'data.pool', value: '2', type: 'add', target: 'incoming' }],
                },
            }]);
            await targetB.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Incoming B',
                system: {
                    targets: [{ id: 'incoming', applyTo: 'test_target' }],
                    changes: [{ key: 'data.pool', value: '3', type: 'add', target: 'incoming' }],
                },
            }]);

            const action = DataDefaults.createData('action_roll', { test: SkillTest.name });
            const test = (await TestCreator.fromAction(
                action,
                attacker,
                { showDialog: false, showMessage: false },
            ))!;
            test.targets = [targetA, targetA, targetB];
            test.effects.applyAllEffects();
            ModifiableValue.calcTotal(test.pool);

            assert.strictEqual(test.pool.value, 5);
            assert.strictEqual(test.pool.changes.filter(change => change.name === 'Incoming A').length, 1);
            assert.strictEqual(test.pool.changes.filter(change => change.name === 'Incoming B').length, 1);
        });

        it('INCOMING TEST apply-to: targeted items do not contribute effects', async () => {
            const attacker = await factory.createActor({ type: 'character' });
            const target = await factory.createActor({ type: 'character' });
            const items = await target.createEmbeddedDocuments('Item', [{
                type: 'action',
                name: 'Item-only Target',
            }]);
            const item = items[0];

            await item.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Ignored Item Target Effect',
                system: {
                    targets: [{ id: 'incoming', applyTo: 'test_target' }],
                    changes: [{ key: 'data.pool', value: '7', type: 'add', target: 'incoming' }],
                },
            }]);

            const action = DataDefaults.createData('action_roll', { test: SkillTest.name });
            const test = (await TestCreator.fromAction(
                action,
                attacker,
                { showDialog: false, showMessage: false },
            ))!;
            test.targets = [item];
            test.effects.applyAllEffects();
            ModifiableValue.calcTotal(test.pool);

            assert.strictEqual(test.pool.value, 0);
            assert.notInclude(test.pool.changes.map(change => change.name), 'Ignored Item Target Effect');
        });

        it('TEST_ITEM apply-to: Item effect applies only when on test item', async () => {
            const limitValue = 3;
            const poolValue = 3;
            const hitsValue = 3;

            const actor = await factory.createActor({ type: 'character' });

            // Create a effect on actor that should NOT apply.
            await actor.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Test Effect Actor',
                system: {
                    targets: [{ id: 't', applyTo: 'test_item' }],
                    changes: [
                        { key: 'data.limit', value: `${limitValue}`, type: 'add', target: 't' },
                        { key: 'data.pool', value: `${poolValue}`, type: 'add', target: 't' },
                        { key: 'data.values.hits', value: `${poolValue}`, type: 'add', target: 't' },
                    ],
                }
            }]);

            // Create one item that will carry the correct effect and one carries the wrong effect.
            const items = await actor.createEmbeddedDocuments('Item', [
                { type: 'action', name: 'Test Action' },
                { type: 'action', name: 'Test Action 2' },
            ]);

            const item = items.pop()!;

            // Create the correct effect on the correct item.
            const itemEffects = await item.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Test Effect Correct Item',
                system: {
                    targets: [{ id: 't', applyTo: 'test_item' }],
                    changes: [
                        { key: 'data.limit', value: `${limitValue}`, type: 'add', target: 't' },
                        { key: 'data.pool', value: `${poolValue}`, type: 'add', target: 't' },
                        { key: 'data.values.hits', value: `${poolValue}`, type: 'add', target: 't' },
                    ],
                }
            }]);

            const item2 = items.pop()!;

            // Create the wrong effect on the wrong item.
            await item2.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Test Effect Wrong Item',
                system: {
                    targets: [{ id: 't', applyTo: 'test_item' }],
                    changes: [
                        { key: 'data.limit', value: `${limitValue}`, type: 'add', target: 't' },
                        { key: 'data.pool', value: `${poolValue}`, type: 'add', target: 't' },
                        { key: 'data.values.hits', value: `${poolValue}`, type: 'add', target: 't' },
                    ],
                },
            }]);

            // Test is created using the correct item.
            const test = (await TestCreator.fromItem(item, actor, { showDialog: false, showMessage: false }))!;

            await test.execute();

            assert.deepEqual(test.limit.changes, [createTestChange(itemEffects[0], 0)]);
            assert.equal(test.limit.value, limitValue);
            // SuccessTest will always include global and wounds modifier by default.
            assert.deepEqual(test.pool.changes, [createTestChange(itemEffects[0], 1)]);
            assert.equal(test.pool.value, poolValue);
            assert.deepEqual(test.hits.changes, [createTestChange(itemEffects[0], 2)]);
            assert.isAtLeast(test.hits.value, hitsValue);
        });

        it('TEST_ALL apply-to: skip opposed tests without explicit test selection', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const items = await actor.createEmbeddedDocuments('Item', [{
                type: 'action',
                name: 'Opposed Action',
                system: {
                    action: {
                        test: 'SuccessTest',
                        type: 'simple',
                        attribute: 'body',
                        skill: 'automatics',
                        limit: { attribute: 'physical' },
                        opposed: {
                            type: 'custom',
                            test: 'OpposedTest',
                            attribute: 'reaction',
                            attribute2: 'intuition',
                            skill: '',
                            description: '',
                        }
                    }
                }
            }]);

            await actor.createEmbeddedDocuments('ActiveEffect', [
                {
                    name: 'Unrestricted Effect',
                    system: {
                        changes: [{ key: 'data.pool', value: '3', type: 'add', target: 't' }],
                        targets: [{ id: 't', applyTo: 'test_all' }],
                    },
                },
                {
                    name: 'Opposed Effect',
                    system: {
                        changes: [{ key: 'data.pool', value: '2', type: 'add', target: 't' }],
                        targets: [{ id: 't', applyTo: 'test_all', conditions: [{ type: 'tests', values: ['OpposedTest'] }] }],
                    },
                },
            ]);

            const activeTest = (await TestCreator.fromItem(items[0], actor, { showDialog: false, showMessage: false }))!;
            const opposedData = await OpposedTest._getOpposedActionTestData(activeTest.data, actor, '');
            if (!opposedData) throw new Error('Failed to create opposed test data.');

            const opposedTest = new OpposedTest(opposedData, { actor });
            opposedTest.effects.applyAllEffects();

            const opposedEffect = opposedTest.pool.changes.find((effect) => effect.name === 'Opposed Effect') as any;
            assert.isDefined(opposedEffect, 'Expected to find the opposed effect in the opposed test pool changes.');
            assert.equal(opposedEffect.name, 'Opposed Effect');
            assert.equal(opposedEffect.type, 'add');
            assert.equal(opposedEffect.value, 2);
            assert.equal(opposedEffect.priority, 20);
            assert.equal(opposedEffect.enabled, true);
            assert.equal(opposedEffect.invalidated, false);
        });

        it('TEST_ALL apply-to: keep empty filters active', async () => {
            const actor = await factory.createActor({ type: 'character' });
            await actor.createEmbeddedDocuments('ActiveEffect', [
                {
                    name: 'Empty Include Effect',
                    system: {
                        targets: [{
                            id: 'include',
                            applyTo: 'test_all',
                            conditions: [{ type: 'categories', mode: 'include', values: [] }],
                        }],
                        changes: [{ key: 'data.pool', value: '2', type: 'add', target: 'include' }],
                    },
                },
                {
                    name: 'Empty Exclude Effect',
                    system: {
                        targets: [{
                            id: 'exclude',
                            applyTo: 'test_all',
                            conditions: [{ type: 'categories', mode: 'exclude', values: [] }],
                        }],
                        changes: [{ key: 'data.pool', value: '3', type: 'add', target: 'exclude' }],
                    },
                },
            ]);

            const action = DataDefaults.createData('action_roll', {
                test: SkillTest.name,
                categories: ['social'],
            });
            const test = await TestCreator.fromAction(action, actor, { showDialog: false, showMessage: false });
            if (!test) throw new Error('Failed to create test from action.');

            test.prepareTestCategories();
            test.effects.applyAllEffects();

            const effectNames = test.pool.changes.map(change => change.name);
            assert.notInclude(effectNames, 'Empty Include Effect');
            assert.include(effectNames, 'Empty Exclude Effect');
        });

        it('TEST_ALL apply-to: respect skill, attribute and limit selections', async () => {
            const actor = await createCharacterWithSkills(['Automatics', 'Clubs']);
            const skillName = actor.getSkill('automatics')?.name ?? 'automatics';

            await actor.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Selection Effect',
                system: {
                    targets: [{ id: 't', applyTo: 'test_all', conditions: [
                        { type: 'skills', values: [skillName] },
                        { type: 'attributes', values: ['body'] },
                        { type: 'limits', values: ['physical'] },
                    ] }],
                    changes: [{ key: 'data.pool', value: '3', type: 'add', target: 't' }],
                }
            }]);

            const assertPoolValue = async (actionData: ActionRollType, expected: number) => {
                const test = (await TestCreator.fromAction(actionData, actor, { showDialog: false, showMessage: false })) as SkillTest;
                if (!test) throw new Error('Failed to create skill test.');

                test.effects.applyAllEffects();
                ModifiableValue.calcTotal(test.pool, { min: 0 });

                assert.strictEqual(test.pool.value, expected);
            };

            await assertPoolValue(
                DataDefaults.createData('action_roll', {
                    test: SkillTest.name,
                    skill: 'automatics',
                    attribute: 'body',
                    limit: { attribute: 'physical' },
                }),
                2,
            ); // skill defaulting 3 -1 => 2

            await assertPoolValue(
                DataDefaults.createData('action_roll', {
                    test: SkillTest.name,
                    skill: 'clubs',
                    attribute: 'body',
                    limit: { attribute: 'physical' },
                }),
                0,
            );

            await assertPoolValue(
                DataDefaults.createData('action_roll', {
                    test: SkillTest.name,
                    skill: 'automatics',
                    attribute: 'logic',
                    limit: { attribute: 'physical' },
                }),
                0,
            );

            await assertPoolValue(
                DataDefaults.createData('action_roll', {
                    test: SkillTest.name,
                    skill: 'automatics',
                    attribute: 'body',
                    limit: { attribute: 'mental' },
                }),
                0,
            );
        });
    });

    describe('AdvancedEffects suppress application', () => {
        it('A disabled effect should not apply', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const effects = await actor.createEmbeddedDocuments('ActiveEffect', [{
                system: { changes: [{ key: 'system.attributes.body', value: '3', type: 'add' }] },
                name: 'Test Effect',
                disabled: true,
            }]);

            const effect = effects.pop()!;

            assert.isTrue(effect.disabled);
            assert.lengthOf(actor.effects.contents, 1);
            assert.lengthOf(actor.system.attributes.body.changes, 0);
        });

        it('A wireless only effect should not apply for a wireless item', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const items = await actor.createEmbeddedDocuments('Item', [
                { type: 'cyberware', name: 'Wired Item', system: { technology: { wireless: 'none' } } },
                { type: 'cyberware', name: 'Wireless Item', system: { technology: { wireless: 'online' } } },
            ]);

            let item = items.pop()!;
            await item.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Test Effect',
                system: {
                    onlyForWireless: true,
                    changes: [{ key: 'system.attributes.body', value: '3', type: 'add' }],
                }
            }]);

            item = items.pop()!;
            await item.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Test Effect',
                system: {
                    changes: [{ key: 'system.attributes.body', value: '3', type: 'add' }],
                    onlyForWireless: true,
                }
            }]);

            assert.lengthOf(actor.system.attributes.body.changes, 1);
            assert.equal(actor.system.attributes.body.value, 3);
        });

        it('A equipped only effect should not apply for an  unequipped item', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const items = await actor.createEmbeddedDocuments('Item', [
                { type: 'cyberware', name: 'Equipped Item', system: { technology: { equipped: true } } },
                { type: 'cyberware', name: 'Unequipped Item', system: { technology: { equipped: false } } }
            ]);

            let item = items.pop()!;
            await item.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Test Effect',
                system: {
                    onlyForEquipped: true,
                    changes: [{ key: 'system.attributes.body', value: '3', type: 'add' }],
                }
            }]);

            item = items.pop()!;
            await item.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Test Effect',
                system: {
                    changes: [{ key: 'system.attributes.body', value: '3', type: 'add' }],
                    onlyForEquipped: true,
                },
            }]);

            assert.lengthOf(actor.system.attributes.body.changes, 1);
            assert.equal(actor.system.attributes.body.value, 3);
        });

        it('A equipped or wireless only effect should apply for an item without those states', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const items = await actor.createEmbeddedDocuments('Item', [{ type: 'quality', name: 'Test Quality' }]);

            await items[0].createEmbeddedDocuments('ActiveEffect', [{
                name: 'Test Effect',
                system: {
                    onlyForEquipped: true,
                    onlyForWireless: true,
                    changes: [{ key: 'system.attributes.body', value: '3', type: 'add' }],
                }
            }]);

            assert.lengthOf(actor.system.attributes.body.changes, 1);
            assert.equal(actor.system.attributes.body.value, 3);
        });

        it('A wireless and equipped only effect should not apply for a wired and unequipped item', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const items = await actor.createEmbeddedDocuments('Item', [
                {
                    type: 'cyberware',
                    name: 'Wireless Equipped Item',
                    system: { technology: { equipped: true, wireless: 'online' } },
                },
                {
                    type: 'cyberware',
                    name: 'Wired Unequipped Item',
                    system: { technology: { equipped: false, wireless: 'offline' } },
                },
            ]);

            let item = items.pop()!;
            await item.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Test Effect',
                system: {
                    onlyForEquipped: true,
                    onlyForWireless: true,
                    changes: [{ key: 'system.attributes.body', value: '3', type: 'add' }],
                }
            }]);

            item = items.pop()!;
            await item.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Test Effect',
                system: {
                    onlyForEquipped: true,
                    onlyForWireless: false,
                    changes: [{ key: 'system.attributes.body', value: '3', type: 'add' }],
                }
            }]);

            assert.lengthOf(actor.system.attributes.body.changes, 1);
            assert.equal(actor.system.attributes.body.value, 3);
        });

        it('A wireless and equipped only effect should not apply if it the effect itself disabled', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const items = await actor.createEmbeddedDocuments('Item', [{
                type: 'cyberware',
                name: 'Wireless Equipped Item',
                system: { technology: { equipped: true, wireless: 'online' } },
            }]);

            const item = items.pop()!;
            await item.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Test Effect',
                disabled: true,
                system: {
                    onlyForEquipped: true,
                    onlyForWireless: true,
                    changes: [{ key: 'system.attributes.body', value: '3', type: 'add' }],
                }
            }]);

            // The value will match the attribute min value (0) due to ValueField flow.
            assert.lengthOf(actor.system.attributes.body.changes, 0);
            assert.equal(actor.system.attributes.body.value, 0);
        });

        it('A extended test should not apply effects on extended rolls', async () => {
            /**
             * Sum all modifier values for the given name.
             *
             * @param name The modifier name
             * @returns the sum of all modifier values matching the name
             */
            const reduceModifiersByName = (name: string) => (acc: number, modifier: { name: string; value: number }) =>
                modifier.name === name ? acc + modifier.value : acc;

            const actor = await factory.createActor({ type: 'character' });
            // An extended action, so its first roll registers a managed extended test record.
            const actions = await actor.createEmbeddedDocuments('Item', [
                { name: 'Test Action', type: 'action', system: { action: { extended: { value: 1, unit: 'minutes' } } } },
            ]);
            // The pool is large enough that a critical glitch, which would end the record, stays unlikely.
            await actor.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Test Effect',
                system: {
                    targets: [{ id: 't', applyTo: 'test_all', conditions: [{ type: 'tests', values: ['SuccessTest'] }] }],
                    changes: [{ key: 'data.pool', value: '8', type: 'add', target: 't' }],
                }
            }]);

            const knownRecords = new Set(Object.keys(ExtendedTestStorage.getAll()));

            const test = (await TestCreator.fromItem(actions[0], actor, { showDialog: false, showMessage: false }))!;
            await test.execute();

            // The first roll should have the effect applied
            assert.equal(test.pool.changes.reduce(reduceModifiersByName('Test Effect'), 0), 8);

            // The first roll registers its record on the sr5_afterTestComplete hook, which can't be
            // awaited by its caller. Poll for the record to appear.
            let newIds: string[] = [];
            for (let i = 0; i < 20 && !newIds.length; i++) {
                await new Promise(resolve => setTimeout(resolve, 100));
                newIds = Object.keys(ExtendedTestStorage.getAll()).filter(id => !knownRecords.has(id));
            }
            assert.lengthOf(newIds, 1);

            try {
                // Trigger the extended roll. It continues from the first rolls data...
                const extended = (await ExtendedTestFlow.roll(newIds[0], { showDialog: false, showMessage: false }))!;
                assert.isDefined(extended);
                assert.isTrue(extended.extendedRoll);

                // ... assure effects aren't re applied but taken from the first roll.
                assert.equal(extended.pool.changes.reduce(reduceModifiersByName('Test Effect'), 0), 8);
            } finally {
                await ExtendedTestStorage.delete(newIds[0]);
            }
        });
    });

    describe('AdvancedEffects with dynamic values', () => {
        it('ACTOR apply-to: Grab dynamic actor values', async () => {
            const actor = await factory.createActor({ type: 'character', system: { modifiers: { global: 6 } } });
            await actor.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Actor Effect',
                system: {
                    changes: [{ key: 'system.attributes.body', value: '@system.modifiers.global', type: 'add' }],
                },
            }]);

            assert.lengthOf(actor.effects.contents, 1);
            assert.equal(actor.system.attributes.body.value, 6);
        });

        it('ACTOR apply-to: Resolve a rating indexed lookup table', async () => {
            const actor = await factory.createActor({ type: 'character', system: { modifiers: { global: 2 } } });
            await actor.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Actor Effect',
                system: {
                    changes: [{
                        key: 'system.attributes.body',
                        value: '[10, 20, 30][@system.modifiers.global - 1]',
                        type: 'add',
                    }],
                },
            }]);

            assert.equal(actor.system.attributes.body.value, 20);
        });

        it('ACTOR apply-to: A change value is never executed as code', async () => {
            const marker = '__sr5ChangeValueExecutionMarker';
            const actor = await factory.createActor({ type: 'character' });
            await actor.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Actor Effect',
                system: {
                    changes: [{
                        key: 'system.attributes.body',
                        value: `constructor.constructor('globalThis.${marker} = true; return 1')()`,
                        type: 'add',
                    }],
                },
            }]);

            assert.isUndefined(globalThis[marker], 'the change value must not be executed');
            assert.equal(actor.system.attributes.body.value, 0, 'the unresolvable change must be dropped');
        });

        it('ACTOR apply-to: Resolve a comparison to a boolean field', async () => {
            const actor = await createCharacterWithSkills(['Automatics']);
            assert.strictEqual(actor.system.skills.active.automatics.canDefault, true);

            await actor.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Actor Effect',
                system: {
                    changes: [{
                        key: 'system.skills.active.automatics.canDefault',
                        value: '@system.attributes.body.value >= 100',
                        type: 'override',
                    }],
                },
            }]);

            assert.strictEqual(actor.system.skills.active.automatics.canDefault, false);
        });

        it('ACTOR apply-to: Resolve a comparison to a number field as 1/0', async () => {
            const actor = await factory.createActor({ type: 'character', system: { modifiers: { global: 5 } } });
            await actor.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Actor Effect',
                system: {
                    changes: [{
                        key: 'system.attributes.body',
                        value: '@system.modifiers.global >= 3 ? 4 : 0',
                        type: 'add',
                    }, {
                        // A bare comparison on a number field must render as 1, not NaN -> 0.
                        key: 'system.attributes.agility',
                        value: '@system.modifiers.global >= 3',
                        type: 'add',
                    }],
                },
            }]);

            assert.equal(actor.system.attributes.body.value, 4);
            assert.equal(actor.system.attributes.agility.value, 1);
        });

        it('ACTOR apply-to: Resolve a string reference comparison to a string field', async () => {
            const actor = await factory.createActor({ type: 'character' });
            assert.strictEqual(actor.system.metatype, 'human');

            await actor.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Actor Effect',
                system: {
                    changes: [{
                        key: 'system.metatype',
                        value: '@system.metatype == \'human\' ? \'elf\' : \'dwarf\'',
                        type: 'override',
                    }],
                },
            }]);

            assert.strictEqual(actor.system.metatype, 'elf');
        });

        it('ACTOR apply-to: Default a missing reference with ?? instead of dropping the change', async () => {
            const actor = await factory.createActor({ type: 'character' });
            await actor.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Actor Effect',
                system: {
                    changes: [{
                        // A missing reference falls back to the default rather than dropping the change.
                        key: 'system.attributes.agility',
                        value: '@system.nonexistent ?? 1',
                        type: 'add',
                    }],
                },
            }]);

            assert.equal(actor.system.attributes.agility.value, 1);
        });
    });

    /**
     * All these tests check for cases that caused issues in the past, due to specific implementation details
     * of some test implementations.
     */
    describe('Advanced effects modify problematic test implementations', () => {
        it('TEST modify damage on RangedAttackTest', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const weapon = await factory.createItem({ type: 'weapon', system: { category: 'range' } });
            await actor.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Test Effect',
                system: {
                    targets: [{ id: 't', applyTo: 'test_all' }],
                    changes: [{ key: 'data.damage', value: '3', type: 'add', target: 't' }],
                }
            }]);

            const test = (await TestCreator.fromItem(weapon, actor, { showDialog: false, showMessage: false }))!;

            await test.execute();
            ModifiableValue.calcTotal(test.data.damage);

            assert.equal(test.data.damage.value, 3);
        });

        it('TEST modify damage and AP of unarmed MeleeAttackTest only', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const unarmed = await factory.createItem({ type: 'weapon', system: { category: 'melee', action: { skill: 'unarmed_combat' } } });
            const blade = await factory.createItem({ type: 'weapon', system: { category: 'melee', action: { skill: 'blades' } } });
            await actor.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Test Effect',
                system: {
                    targets: [{ id: 't', applyTo: 'test_all', conditions: [
                        { type: 'skills', mode: 'include', values: ['unarmed_combat'] },
                        { type: 'categories', mode: 'include', values: ['attack_melee'] },
                    ] }],
                    changes: [
                        { key: 'data.damage', value: '1', type: 'add', target: 't' },
                        { key: 'data.damage.ap', value: '-2', type: 'add', target: 't' },
                    ],
                }
            }]);

            const unarmedTest = (await TestCreator.fromItem(unarmed, actor, { showDialog: false, showMessage: false }))!;
            await unarmedTest.execute();
            ModifiableValue.calcTotal(unarmedTest.data.damage);
            assert.equal(unarmedTest.data.damage.value, 1);
            assert.equal(unarmedTest.data.damage.ap.value, -2);

            const bladeTest = (await TestCreator.fromItem(blade, actor, { showDialog: false, showMessage: false }))!;
            await bladeTest.execute();
            ModifiableValue.calcTotal(bladeTest.data.damage);
            assert.equal(bladeTest.data.damage.value, 0);
            assert.equal(bladeTest.data.damage.ap.value, 0);
        });

        it('TEST modify attribute and limit on SkillTest', async () => {
            const actor = await factory.createActor({ type: 'character' });
            await actor.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Test Effect',
                system: {
                    targets: [{ id: 't', applyTo: 'test_all' }],
                    changes: [
                        { key: 'data.limit', value: '3', type: 'add', target: 't' },
                        { key: 'data.pool', value: '3', type: 'add', target: 't' },
                    ],
                }
            }]);

            const action = DataDefaults.createData('action_roll', {
                test: SkillTest.name,
                limit: { attribute: 'social' },
            });
            const test = (await TestCreator.fromAction(action, actor, { showDialog: false, showMessage: false })) as SkillTest;
            if (!test) throw new Error('Failed to create test from action.');

            // Simulate relevant part of #execute
            test.effects.applyAllEffects();

            test.prepareAttributeSelection();
            test.prepareLimitSelection();
            test.prepareBaseValues();
            test.calculateBaseValues();

            assert.strictEqual(test.limit.value, actor.getLimit('social')!.value + 3);
            assert.strictEqual(test.pool.value, 3);

            // Simulate change of selection
            test.data.attribute = 'body';
            test.data.limitSelection = 'physical';

            test.prepareAttributeSelection();
            test.prepareLimitSelection();
            test.prepareBaseValues();
            test.calculateBaseValues();

            assert.strictEqual(test.limit.value, actor.getLimit('physical')!.value + 3);
        });
    });

    describe('AdvanceEffects apply modification based on test categories', () => {
        it('Should apply modifier to a single category only', async () => {
            const actor = await factory.createActor({ type: 'character' });
            await actor.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Test Effect',
                system: {
                    targets: [{ id: 't', applyTo: 'test_all', conditions: [{ type: 'categories', values: ['social'] }] }],
                    changes: [{ key: 'data.pool', value: '3', type: 'add', target: 't' }],
                }
            }]);

            // CASE - Test uses the same category
            let action = DataDefaults.createData('action_roll', { test: 'SkillTest', categories: ['social'] });
            let test = await TestCreator.fromAction(action, actor, { showDialog: false, showMessage: false });
            if (!test) throw new Error('Failed to create test from action.');

            // Simulate relevant part of #execute
            test.prepareTestCategories();
            test.effects.applyAllEffects();

            ModifiableValue.calcTotal(test.pool);

            assert.strictEqual(test.pool.value, 3);

            // CASE - Test uses different category
            action = DataDefaults.createData('action_roll', { test: 'SkillTest', categories: ['matrix'] });
            test = await TestCreator.fromAction(action, actor, { showDialog: false, showMessage: false });
            if (!test) throw new Error('Failed to create test from action.');

            // Simulate relevant part of #execute
            test.prepareTestCategories();
            test.effects.applyAllEffects();

            ModifiableValue.calcTotal(test.pool);

            assert.strictEqual(test.pool.value, 0);

            // CASE - Test uses no category
            action = DataDefaults.createData('action_roll', { test: 'SkillTest', categories: [] });
            test = await TestCreator.fromAction(action, actor, { showDialog: false, showMessage: false });
            if (!test) throw new Error('Failed to create test from action.');

            // Simulate relevant part of #execute
            test.prepareTestCategories();
            test.effects.applyAllEffects();

            ModifiableValue.calcTotal(test.pool);

            assert.strictEqual(test.pool.value, 0);
        });

        it('Should apply skill-filtered modifiers for canonical keys and legacy skill names', async () => {
            const actor = await createCharacterWithSkills(['Sneaking']);
            await actor.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Skill Effect',
                system: {
                    targets: [{ id: 't', applyTo: 'test_all', conditions: [{ type: 'skills', values: ['sneaking'] }] }],
                    changes: [{ key: 'data.pool', value: '2', type: 'add', target: 't' }],
                }
            }]);

            const action = DataDefaults.createData('action_roll', {
                test: SkillTest.name,
                skill: 'sneaking',
                attribute: 'agility',
            });
            const test = (await TestCreator.fromAction(action, actor, { showDialog: false, showMessage: false })) as SkillTest;
            if (!test) throw new Error('Failed to create test from action.');

            test.effects.applyAllEffects();
            ModifiableValue.calcTotal(test.pool);

            assert.strictEqual(test.pool.value, 1); // 2 - 1 (defaulted skill)
        });
    });

    /**
     * These tests cover interaction between Effect change application and data preparation code.
     */
    describe('AdvancedEffects should hold true to data preparation expectations', () => {
        it('Should apply armor element modifiers from effect changes and armor items correctly', async () => {
            const actor = await factory.createActor({ type: 'character' });
            await actor.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Test Effect',
                system: {
                    changes: [
                        { key: 'system.armor.elements.fire', value: '3', type: 'add' },
                        { key: 'system.armor.elements.acid', value: '3', type: 'add' },
                        { key: 'system.armor.elements.cold', value: '3', type: 'add' },
                        { key: 'system.armor.elements.electricity', value: '3', type: 'add' },
                        { key: 'system.armor.elements.radiation', value: '3', type: 'add' },
                    ]
                }
            }]);
            await actor.createEmbeddedDocuments('Item', [{
                name: 'Test Armor',
                type: 'armor',
                system: {
                    technology: { equipped: true },
                    armor: {
                        elements: {
                            fire: { base: 1 },
                            acid: { base: 2 },
                            cold: { base: 3 },
                            electricity: { base: 4 },
                            radiation: { base: 5 },
                        },
                    }
                }
            }]);

            assert.strictEqual(actor.system.armor.elements.fire.value, 4);
            assert.strictEqual(actor.system.armor.elements.acid.value, 5);
            assert.strictEqual(actor.system.armor.elements.cold.value, 6);
            assert.strictEqual(actor.system.armor.elements.electricity.value, 7);
            assert.strictEqual(actor.system.armor.elements.radiation.value, 8);
        });
    });

    describe('Target effects of a hit', () => {
        const targetEffect = (name: string, extra: Record<string, unknown> = {}) => ({
            name,
            ...extra,
            system: {
                targets: [{ id: 'target', name: 'Target', applyTo: 'targeted_actor' }],
                changes: [{ key: 'system.modifiers.global', value: '-1', type: 'add', target: 'target' }],
            },
        });

        const collectNames = async (weapon: any, actor: any) => {
            const test = await TestCreator.fromItem(weapon, actor, { showDialog: false, showMessage: false });
            const flow = new SuccessTestEffectsFlow(test!);
            return flow._collectTargetActorEffectsData(actor)!.map(effect => effect.name).sort();
        };

        it('copies only the effects of the loaded ammo and equipped modifications', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const [weapon] = await actor.createEmbeddedDocuments('Item', [{
                type: 'weapon', name: 'Gun', system: { category: 'range' },
            }]) as SR5Item[];
            for (const [type, name, equipped] of [
                ['ammo', 'Loaded', true],
                ['ammo', 'Spare', false],
                ['modification', 'Mounted', true],
                ['modification', 'Unmounted', false],
            ] as const) {
                await weapon.createNestedItem({
                    type, name,
                    system: { technology: { equipped }, ...(type === 'modification' && { type: 'weapon' }) },
                    effects: [targetEffect(name)],
                } as unknown as Item.Source);
            }
            await weapon.createEmbeddedDocuments('ActiveEffect', [
                targetEffect('Weapon'),
                targetEffect('Disabled', { disabled: true }),
            ] as any);

            assert.deepEqual(await collectNames(weapon, actor), ['Loaded', 'Mounted', 'Weapon']);
        });
    });

    describe('Inactive test effects', () => {
        it('change nothing, but stay available to tick in the dialog', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const [weapon] = await actor.createEmbeddedDocuments('Item', [{
                type: 'weapon', name: 'Gun',
                system: { category: 'range', action: { damage: { base: 6, type: { base: 'physical' } } } },
            }]) as SR5Item[];
            await actor.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Disabled', disabled: true,
                system: {
                    targets: [{ id: 'test', name: 'Test', applyTo: 'test_all' }],
                    changes: [
                        { key: 'data.pool', value: '2', type: 'add', target: 'test' },
                        { key: 'data.damage.type.value', value: 'stun', type: 'override', target: 'test' },
                    ],
                },
            }] as any);

            const test = await TestCreator.fromItem(weapon, actor, { showDialog: false, showMessage: false });
            new SuccessTestEffectsFlow(test!).applyAllEffects();

            assert.strictEqual(test!.data.damage.type.value, 'physical');
            const entry = test!.data.pool.changes.find(change => change.name === 'Disabled');
            assert.isDefined(entry);
            assert.isFalse(entry!.enabled);
        });

        it('leaves out the effects of unequipped nested items', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const [weapon] = await actor.createEmbeddedDocuments('Item', [{
                type: 'weapon', name: 'Gun', system: { category: 'range' },
            }]) as SR5Item[];
            await weapon.createNestedItem({
                type: 'ammo', name: 'Spare',
                system: { technology: { equipped: false } },
                effects: [{
                    name: 'Spare',
                    system: {
                        targets: [{ id: 'item', name: 'Item', applyTo: 'test_item' }],
                        changes: [{ key: 'data.pool', value: '2', type: 'add', target: 'item' }],
                    },
                }],
            } as unknown as Item.Source);

            const test = await TestCreator.fromItem(weapon, actor, { showDialog: false, showMessage: false });
            new SuccessTestEffectsFlow(test!).applyAllEffects();

            assert.isUndefined(test!.data.pool.changes.find(change => change.name === 'Spare'));
        });
    });

    describe('Effects copied to a target', () => {
        const templateOnWeapon = async (itemData: Record<string, unknown>) => {
            const actor = await factory.createActor({ type: 'character' });
            const [weapon] = await actor.createEmbeddedDocuments('Item', [{
                type: 'weapon', name: 'Gun', system: { category: 'range' },
            }]) as SR5Item[];
            const [effect] = await weapon.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Lingering',
                ...itemData,
                system: {
                    targets: [{ id: 'target', name: 'Target', applyTo: 'targeted_actor' }],
                    changes: [{ key: 'system.modifiers.global', value: '-1', type: 'add', target: 'target' }],
                },
            }] as any) as SR5ActiveEffect[];
            return { actor, weapon, effect };
        };

        const copyToTarget = async (weapon: SR5Item, actor: any) => {
            const target = await factory.createActor({ type: 'character' });
            const test = await TestCreator.fromItem(weapon, actor, { showDialog: false, showMessage: false });
            const data = new SuccessTestEffectsFlow(test!)._collectTargetActorEffectsData(target)!;
            return await target.createEmbeddedDocuments('ActiveEffect', data as any) as SR5ActiveEffect[];
        };

        it('starts now, even when the original ran out', async () => {
            const { actor, weapon, effect } = await templateOnWeapon({ duration: { value: 60, units: 'seconds' } });
            await effect.update({ start: { time: game.time.worldTime - 3600 }, duration: { expired: true } } as any);

            const [copy] = await copyToTarget(weapon, actor);

            assert.exists(copy);
            assert.isFalse(copy.duration.expired);
            assert.strictEqual(copy.start?.time, game.time.worldTime);
        });

        it('has no running clock on the item it is copied from', async () => {
            const { effect } = await templateOnWeapon({ duration: { value: 60, units: 'seconds' } });

            assert.notExists(effect.start);
        });
    });

    describe('Create targeted effects message', () => {
        it('ignores a message missing any one property', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const send = async (data: object) =>
                SuccessTestEffectsFlow._handleCreateTargetedEffectsSocketMessage({ data } as any);

            await send({ actorUuid: actor.uuid });
            await send({ effectsData: [{ name: 'Nobody to receive it' }] });

            assert.lengthOf(actor.effects.contents, 0);
        });
    });

    describe('Actor effects of nested items', () => {
        it('follow their own equipped restriction, not the nested item state', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const [weapon] = await actor.createEmbeddedDocuments('Item', [{
                type: 'weapon', name: 'Gun', system: { category: 'range' },
            }]) as SR5Item[];
            await weapon.createNestedItem({
                type: 'modification', name: 'Unmounted',
                system: { type: 'weapon', technology: { equipped: false } },
                effects: [{
                    name: 'Always on',
                    system: {
                        targets: [{ id: 'actor', name: 'Actor', applyTo: 'actor' }],
                        changes: [{ key: 'system.attributes.body', value: '3', type: 'add', target: 'actor' }],
                    },
                }],
            } as unknown as Item.Source);
            actor.reset();

            assert.strictEqual(actor.system.attributes.body.value, 3);
        });
    });
};
