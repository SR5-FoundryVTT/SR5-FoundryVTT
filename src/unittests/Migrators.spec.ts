import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { SR5TestFactory } from './utils';
import { DataDefaults } from '@/module/data/DataDefaults';
import { Migrator } from '@/module/migrator/Migrator';
import { VersionMigration } from '@/module/migrator/VersionMigration';
import { Version0_33_1 } from '@/module/migrator/versions/Version0_33_1';
import { Version0_36_0 } from 'src/module/migrator/versions/Version0_36_0';
import { Version0_37_0 } from 'src/module/migrator/versions/Version0_37_0';
import { Version0_37_9 } from 'src/module/migrator/versions/Version0_37_9';
import { Version0_38_0 } from 'src/module/migrator/versions/Version0_38_0';
import { Version0_38_2 } from 'src/module/migrator/versions/Version0_38_2';
import { Version0_39_0 } from 'src/module/migrator/versions/Version0_39_0';
import { ModifiableValue } from '@/module/mods/ModifiableValue';

export const Migrators = (context: QuenchBatchContext) => {
    const factory = new SR5TestFactory();
    const { describe, it, after } = context;
    const assert: Chai.AssertStatic = context.assert;

    type LegacySkillTestData = Record<string, unknown>;
    type LegacySkillContainerTestData = LegacySkillTestData | { attribute?: string; value?: Record<string, LegacySkillTestData> };
    type LegacyActorSkillsTestData = {
        active: Record<string, LegacySkillTestData>;
        language: LegacySkillContainerTestData;
        knowledge: Record<string, LegacySkillContainerTestData>;
    };
    type LegacyItemFixture = {
        _id: string;
        name: string;
        type: string;
        system?: object;
        effects?: unknown[];
        flags?: object;
    };
    type LegacySpriteSystem = ReturnType<typeof DataDefaults.baseSystemData<'sprite'>> & {
        level?: number;
        modifiers: { matrix_initiative?: number };
    };

    class TestMigration extends VersionMigration {
        readonly TargetVersion = '0.0.0' as const;

        remap(
            effect: unknown,
            keyMap: Readonly<Record<string, string>>,
        ) {
            this.migrateEffectChanges(effect, keyMap);
        }
    }

    after(async () => {
        await factory.destroy();
    });

    describe('Version0_37_9 skill group cleanup', () => {
        const createSource = (items: Item.CreateData[]) => ({
            _id: foundry.utils.randomID(16),
            _stats: { systemVersion: '0.37.8' },
            name: 'Imported Character',
            type: 'character',
            items,
            effects: [],
            system: DataDefaults.baseSystemData('character'),
        });
        const createSkill = (name: string, group: string): Item.CreateData => ({
            name,
            type: 'skill',
            system: DataDefaults.baseSystemData('skill', { type: 'skill', skill: { category: 'active', group } }),
        });
        const createGroup = (name: string, skills: string[]): Item.CreateData => ({
            name,
            type: 'skill',
            system: DataDefaults.baseSystemData('skill', { type: 'group', group: { skills, rating: 2 } }),
        });

        it('clears groups the actor does not own and keeps owned groups', () => {
            const source = createSource([
                createGroup('Firearms', ['Pistols']),
                createSkill('Pistols', 'Firearms'),
                createSkill('Blades', 'Close Combat'),
                createSkill('Archery', 'None'),
            ]);

            const migrator = new Version0_37_9();
            assert.isTrue(migrator.handlesActor(source));
            migrator.migrateActor(source);

            const groupOf = (name: string) => foundry.utils.getProperty(source.items.find(item => item.name === name)!, 'system.skill.group');
            assert.strictEqual(groupOf('Pistols'), 'Firearms');
            assert.strictEqual(groupOf('Blades'), '');
            assert.strictEqual(groupOf('Archery'), '');
        });

        it('does not migrate actors without stale groups', () => {
            const source = createSource([
                createGroup('Firearms', ['Pistols']),
                createSkill('Pistols', 'Firearms'),
                createSkill('Blades', ''),
            ]);

            assert.isFalse(new Version0_37_9().handlesActor(source));
        });
    });

    describe('Version0_32_0 legacy skill migration', () => {
        it('migrates legacy actor skill fields into owned skill items without pack data', () => {
            const source = {
                _id: foundry.utils.randomID(16),
                _stats: { systemVersion: '0.31.5' },
                name: 'Legacy Character',
                type: 'character',
                items: [],
                effects: [],
                system: DataDefaults.baseSystemData('character'),
            } as Actor.CreateData & {
                _id: string;
                _stats: { systemVersion: string };
                items: Item.CreateData[];
                system: ReturnType<typeof DataDefaults.baseSystemData<'character'>>;
            };

            const legacySkills: LegacyActorSkillsTestData = {
                active: {
                    pistols: DataDefaults.createData('skill_field', {
                        base: 4,
                        value: 4,
                        attribute: 'agility',
                        canDefault: true,
                        group: 'Firearms',
                        specs: ['Revolvers'],
                        description: 'Legacy pistols description',
                        img: 'systems/shadowrun5e/dist/icons/skills/combat-pistols.svg',
                        link: 'SR5 Core 130',
                    }),
                    jd93k2_custom_skill: DataDefaults.createData('skill_field', {
                        name: 'Freestyle Gunnery',
                        base: 3,
                        value: 3,
                        attribute: 'agility',
                        canDefault: false,
                        specs: ['Trick Shots'],
                        img: 'icons/svg/target.svg',
                    }),
                },
                language: {
                    attribute: 'intuition',
                    value: {
                        a1b2c3d4: DataDefaults.createData('skill_field', {
                            name: 'Spanish',
                            base: 0,
                            value: 12,
                            canDefault: true,
                            isNative: true,
                            img: 'icons/svg/book.svg',
                        }),
                    },
                },
                knowledge: {
                    street: {
                        attribute: 'intuition',
                        value: {
                            f6g7h8i9: DataDefaults.createData('skill_field', {
                                name: 'Gang Politics',
                                base: 2,
                                value: 2,
                                canDefault: true,
                                specs: ['Redmond'],
                                description: 'Street knowledge',
                                img: 'icons/svg/eye.svg',
                            }),
                        },
                    },
                    academic: { attribute: 'logic', value: {} },
                    professional: { attribute: 'logic', value: {} },
                    interests: { attribute: 'intuition', value: {} },
                },
            };

            foundry.utils.setProperty(source, 'system.skills', legacySkills);

            const migrated = Migrator.migrate('Actor', source);

            assert.isTrue(migrated);
            assert.lengthOf(source.items, 4);

            const pistols = source.items.find(item => item.type === 'skill' && item.name === 'Pistols');
            assert.exists(pistols);
            assert.strictEqual(foundry.utils.getProperty(pistols, 'system.skill.category'), 'active');
            assert.strictEqual(foundry.utils.getProperty(pistols, 'system.skill.rating'), 4);
            assert.strictEqual(foundry.utils.getProperty(pistols, 'system.skill.defaulting'), true);
            assert.strictEqual(foundry.utils.getProperty(pistols, 'system.skill.group'), '');
            assert.deepEqual(foundry.utils.getProperty(pistols, 'system.skill.specializations'), [{ name: 'Revolvers' }]);
            assert.strictEqual(foundry.utils.getProperty(pistols, 'system.description.source'), 'SR5 Core 130');
            assert.strictEqual(pistols?.name, 'Pistols');

            const customSkill = source.items.find(item => item.type === 'skill' && item.name === 'Freestyle Gunnery');
            assert.exists(customSkill);
            assert.deepEqual(foundry.utils.getProperty(customSkill, 'system.skill.specializations'), [{ name: 'Trick Shots' }]);
            assert.strictEqual(customSkill?.img, 'icons/svg/target.svg');

            const languageSkill = source.items.find(item => item.type === 'skill' && item.name === 'Spanish');
            assert.exists(languageSkill);
            assert.strictEqual(foundry.utils.getProperty(languageSkill, 'system.skill.category'), 'language');
            assert.strictEqual(foundry.utils.getProperty(languageSkill, 'system.skill.rating'), 12);
            assert.strictEqual(foundry.utils.getProperty(languageSkill, 'system.skill.attribute'), 'intuition');
            assert.strictEqual(foundry.utils.getProperty(languageSkill, 'system.skill.defaulting'), false);
            assert.strictEqual(foundry.utils.getProperty(languageSkill, 'system.skill.language.isNative'), true);

            const knowledgeSkill = source.items.find(item => item.type === 'skill' && item.name === 'Gang Politics');
            assert.exists(knowledgeSkill);
            assert.strictEqual(foundry.utils.getProperty(knowledgeSkill, 'system.skill.category'), 'knowledge');
            assert.strictEqual(foundry.utils.getProperty(knowledgeSkill, 'system.skill.knowledgeType'), 'street');
            assert.strictEqual(foundry.utils.getProperty(knowledgeSkill, 'system.skill.attribute'), 'intuition');
            assert.strictEqual(foundry.utils.getProperty(knowledgeSkill, 'system.skill.defaulting'), false);
            assert.strictEqual(knowledgeSkill?.img, 'icons/svg/eye.svg');
            assert.deepEqual(foundry.utils.getProperty(source, 'system.skills'), {});
        });

        it('migrates missing language and knowledge skills without duplicating existing skill items', () => {
            const source = {
                _id: foundry.utils.randomID(16),
                _stats: { systemVersion: '0.31.5' },
                name: 'Migrated Character',
                type: 'character',
                items: [{
                    _id: foundry.utils.randomID(16),
                    name: 'Pistols',
                    type: 'skill',
                    system: DataDefaults.baseSystemData('skill', {
                        type: 'skill',
                        skill: {
                            category: 'active',
                            attribute: 'agility',
                            rating: 4,
                        },
                    }),
                }],
                effects: [],
                system: DataDefaults.baseSystemData('character'),
            } as Actor.CreateData & {
                _id: string;
                _stats: { systemVersion: string };
                items: Item.CreateData[];
                system: ReturnType<typeof DataDefaults.baseSystemData<'character'>>;
            };

            const legacySkills: LegacyActorSkillsTestData = {
                active: {
                    pistols: DataDefaults.createData('skill_field', { base: 4, attribute: 'agility' }),
                },
                language: {
                    p4q5r6s7: DataDefaults.createData('skill_field', {
                        name: 'Spanish',
                        value: 3,
                        isNative: false,
                    }),
                },
                knowledge: {
                    street: {
                        t8u9v0w1: DataDefaults.createData('skill_field', {
                            name: 'Ork Underground',
                            base: 2,
                        }),
                    },
                    academic: {},
                    professional: {},
                    interests: {},
                },
            };

            foundry.utils.setProperty(source, 'system.skills', legacySkills);

            const migrated = Migrator.migrate('Actor', source);

            assert.isTrue(migrated);
            assert.lengthOf(source.items, 3);
            assert.lengthOf(source.items.filter(item => item.type === 'skill' && item.name === 'Pistols'), 1);

            const spanish = source.items.find(item => item.type === 'skill' && item.name === 'Spanish');
            assert.exists(spanish);
            assert.strictEqual(foundry.utils.getProperty(spanish, 'system.skill.category'), 'language');

            const knowledge = source.items.find(item => item.type === 'skill' && item.name === 'Ork Underground');
            assert.exists(knowledge);
            assert.strictEqual(foundry.utils.getProperty(knowledge, 'system.skill.category'), 'knowledge');
            assert.strictEqual(foundry.utils.getProperty(knowledge, 'system.skill.knowledgeType'), 'street');
            assert.deepEqual(foundry.utils.getProperty(source, 'system.skills'), {});
        });
    });

    describe('Version0_33_1 active effect key migration', () => {
        it('migrates terminal legacy .mod keys to .changes only', () => {
            const migrator = new Version0_33_1();
            const effect = {
                system: {
                    changes: [
                        { key: 'system.attributes.body.mod' },
                        { key: 'system.attributes.body.mods' },
                        { key: 'system.skills.active.pistols.mods' },
                        { key: 'system.modifiers.global' },
                        { key: 'system.foo.mod.bar' },
                        { key: 'system.foo.mods.bar' },
                    ],
                }
            };

            assert.isTrue(migrator.handlesActiveEffect(effect));

            migrator.migrateActiveEffect(effect);

            assert.deepEqual(effect.system.changes.map(change => change.key), [
                'system.attributes.body.changes',
                'system.attributes.body.mods',
                'system.skills.active.pistols.mods',
                'system.modifiers.global',
                'system.foo.mod.bar',
                'system.foo.mods.bar',
            ]);
        });

        it('ignores keys where .mod is not the terminal segment', () => {
            const migrator = new Version0_33_1();
            const effect = {
                system: {
                    changes: [
                        { key: 'system.modifiers.value' },
                        { key: 'system.foo.mod.bar' },
                    ],
                }
            };

            assert.isFalse(migrator.handlesActiveEffect(effect));
        });

        it('does not migrate non-ModifiableValue terminal .mod keys', () => {
            const migrator = new Version0_33_1();
            const effect = {
                system: {
                    changes: [
                        { key: 'data.action.mod' },
                        { key: 'data.action.opposed.mod' },
                        { key: 'data.action.opposed.resist.mod' },
                        { key: 'data.action.followed.mod' },
                        { key: 'system.action.mod' },
                        { key: 'system.action.opposed.mod' },
                        { key: 'system.action.opposed.resist.mod' },
                        { key: 'system.action.followed.mod' },
                        { key: 'system.armor.mod' },
                    ],
                },
            };

            assert.isFalse(migrator.handlesActiveEffect(effect));

            migrator.migrateActiveEffect(effect);

            assert.deepEqual(effect.system.changes.map(change => change.key), [
                'data.action.mod',
                'data.action.opposed.mod',
                'data.action.opposed.resist.mod',
                'data.action.followed.mod',
                'system.action.mod',
                'system.action.opposed.mod',
                'system.action.opposed.resist.mod',
                'system.action.followed.mod',
                'system.armor.mod',
            ]);
        });

        it('migrates legacy test data.modifiers keys to data.pool', () => {
            const migrator = new Version0_33_1();
            const effect = {
                system: {
                    applyTo: 'test_all',
                    changes: [
                        { key: 'data.modifiers' },
                        { key: 'data.modifiers.mod' },
                        { key: 'data.threshold' },
                    ],
                },
            };

            assert.isTrue(migrator.handlesActiveEffect(effect));

            migrator.migrateActiveEffect(effect);

            assert.deepEqual(effect.system.changes.map(change => change.key), [
                'data.pool',
                'data.pool',
                'data.threshold',
            ]);
        });

        it('does not migrate data.modifiers for non-test effects', () => {
            const migrator = new Version0_33_1();
            const effect = {
                system: {
                    applyTo: 'actor',
                    changes: [
                        { key: 'data.modifiers' },
                        { key: 'data.modifiers.mod' },
                    ],
                },
            };

            assert.isFalse(migrator.handlesActiveEffect(effect));

            migrator.migrateActiveEffect(effect);

            assert.deepEqual(effect.system.changes.map(change => change.key), [
                'data.modifiers',
                'data.modifiers.mod',
            ]);
        });
    });

    describe('VersionMigration active effect remap helper', () => {
        it('rewrites mapped keys and formula string value paths without evaluating math', () => {
            const migrator = new TestMigration();
            const keyMap = {
                'system.level': 'system.attributes.level',
                'system.modifiers.matrix_initiative': 'system.initiative.matrix.constant.base',
                'system.modifiers.matrix_initiative_dice': 'system.initiative.matrix.dice.base',
            };

            const effect = {
                system: {
                    changes: [
                        {
                            key: 'system.modifiers.matrix_initiative',
                            value: '(@system.modifiers.matrix_initiative + @system.level + @system.modifiers.matrix_initiative_dice)',
                            mode: CONST.ACTIVE_EFFECT_MODES.ADD
                        },
                        {
                            key: 'system.attributes.reaction',
                            value: '@system.attributes.reaction + @system.unknown.path',
                            mode: CONST.ACTIVE_EFFECT_MODES.ADD
                        },
                        {
                            key: 'system.modifiers.matrix_initiative_dice',
                            value: 2,
                            mode: CONST.ACTIVE_EFFECT_MODES.ADD
                        },
                        {
                            key: 'system.attributes.body',
                            value: 5,
                            mode: CONST.ACTIVE_EFFECT_MODES.ADD
                        },
                    ],
                },
            };

            migrator.remap(effect, keyMap);

            assert.strictEqual(effect.system.changes[0].key, 'system.initiative.matrix.constant.base');
            assert.strictEqual(
                effect.system.changes[0].value,
                '(@system.initiative.matrix.constant.base + @system.attributes.level + @system.initiative.matrix.dice.base)'
            );
            assert.strictEqual(typeof effect.system.changes[0].value, 'string');

            assert.strictEqual(effect.system.changes[1].key, 'system.attributes.reaction');
            assert.strictEqual(effect.system.changes[1].value, '@system.attributes.reaction + @system.unknown.path');

            assert.strictEqual(effect.system.changes[2].key, 'system.initiative.matrix.dice.base');
            assert.strictEqual(effect.system.changes[2].value, 2);

            assert.strictEqual(effect.system.changes[3].key, 'system.attributes.body');
            assert.strictEqual(effect.system.changes[3].value, 5);
        });
    });

    describe('Version0_35_0 spirit legacy migration', () => {
        const createSkillItem = (name: string, rating = 0) => ({
            _id: foundry.utils.randomID(16),
            name,
            type: 'skill',
            system: DataDefaults.baseSystemData('skill', {
                type: 'skill',
                skill: {
                    category: 'active',
                    attribute: 'intuition',
                    rating,
                },
            }),
        });

        const createSpirit = (spiritType: string, force = 6) => ({
            _id: foundry.utils.randomID(16),
            _stats: { systemVersion: '0.33.9' },
            name: 'Legacy Spirit',
            type: 'spirit',
            items: [] as LegacyItemFixture[],
            effects: [],
            system: DataDefaults.baseSystemData('spirit', {
                spiritType,
                attributes: { force: { base: force } },
            }),
        });

        it('migrates known spirit profiles to offsets, force applicability, formulae, and skill toggles', () => {
            const migrator = new Version0_36_0();
            const actor = createSpirit('air', 6);
            actor.items.push(createSkillItem('Assensing', 0), createSkillItem('Arcana', 4));

            migrator.migrateActor(actor);

            assert.strictEqual(actor.system.attributes.body.base, -2);
            assert.strictEqual(actor.system.attributes.agility.base, 3);
            assert.strictEqual(actor.system.attributes.reaction.base, 4);
            assert.strictEqual(actor.system.attributes.strength.base, -3);

            assert.strictEqual(actor.system.attributes.body.applies_special, true);
            assert.strictEqual(actor.system.attributes.intuition.applies_special, true);

            assert.strictEqual(actor.system.half_value_skill, false);
            assert.strictEqual(actor.system.initiative.meatspace.attribute_a, 'force');
            assert.strictEqual(actor.system.initiative.meatspace.attribute_b, 'force');
            assert.strictEqual(actor.system.initiative.meatspace.constant.base, 4);
            assert.strictEqual(actor.system.initiative.meatspace.dice.base, 2);
            assert.strictEqual(actor.system.initiative.astral.attribute_a, 'force');
            assert.strictEqual(actor.system.initiative.astral.attribute_b, 'force');
            assert.strictEqual(actor.system.initiative.astral.constant.base, 0);
            assert.strictEqual(actor.system.initiative.astral.dice.base, 3);

            const assensing = actor.items.find(item => item.name === 'Assensing') as LegacyItemFixture;
            const arcana = actor.items.find(item => item.name === 'Arcana') as LegacyItemFixture;
            assert.strictEqual(foundry.utils.getProperty(assensing, 'system.skill.rating'), 1);
            assert.strictEqual(foundry.utils.getProperty(arcana, 'system.skill.rating'), 0);
        });

        it('migrates watcher half-value profile, force off attributes, and initiative dice variations', () => {
            const migrator = new Version0_36_0();
            const actor = createSpirit('watcher', 6);
            actor.items.push(createSkillItem('Assensing', 0), createSkillItem('Unarmed Combat', 2));

            migrator.migrateActor(actor);

            assert.strictEqual(actor.system.half_value_skill, true);
            assert.strictEqual(actor.system.attributes.body.applies_special, false);
            assert.strictEqual(actor.system.attributes.agility.applies_special, false);
            assert.strictEqual(actor.system.attributes.reaction.applies_special, false);
            assert.strictEqual(actor.system.attributes.strength.applies_special, false);
            assert.strictEqual(actor.system.attributes.logic.applies_special, true);

            assert.strictEqual(actor.system.attributes.willpower.base, -2);
            assert.strictEqual(actor.system.attributes.logic.base, -2);
            assert.strictEqual(actor.system.attributes.intuition.base, -2);
            assert.strictEqual(actor.system.attributes.charisma.base, -2);

            assert.strictEqual(actor.system.initiative.meatspace.attribute_a, '');
            assert.strictEqual(actor.system.initiative.meatspace.attribute_b, '');
            assert.strictEqual(actor.system.initiative.meatspace.constant.base, 0);
            assert.strictEqual(actor.system.initiative.meatspace.dice.base, 0);
            assert.strictEqual(actor.system.initiative.astral.attribute_a, 'force');
            assert.strictEqual(actor.system.initiative.astral.attribute_b, 'force');
            assert.strictEqual(actor.system.initiative.astral.constant.base, 0);
            assert.strictEqual(actor.system.initiative.astral.dice.base, 1);

            const assensing = actor.items.find(item => item.name === 'Assensing') as LegacyItemFixture;
            const unarmedCombat = actor.items.find(item => item.name === 'Unarmed Combat') as LegacyItemFixture;
            assert.strictEqual(foundry.utils.getProperty(assensing, 'system.skill.rating'), 1);
            assert.strictEqual(foundry.utils.getProperty(unarmedCombat, 'system.skill.rating'), 0);
        });

        it('skips unknown spirit types', () => {
            const migrator = new Version0_36_0();
            const actor = createSpirit('custom_unknown_type', 4);
            actor.system.half_value_skill = true;
            actor.system.attributes.body.applies_special = false;
            actor.system.attributes.body.base = 7;
            actor.items.push(createSkillItem('Assensing', 3));

            migrator.migrateActor(actor);

            assert.strictEqual(actor.system.half_value_skill, true);
            assert.strictEqual(actor.system.attributes.body.applies_special, false);
            assert.strictEqual(actor.system.attributes.body.base, 7);
            assert.strictEqual(actor.system.initiative.meatspace.attribute_a, 'reaction');
            assert.strictEqual(actor.system.initiative.meatspace.attribute_b, 'intuition');
            assert.strictEqual(actor.system.initiative.meatspace.dice.base, 2);
            assert.strictEqual(actor.system.initiative.astral.attribute_a, 'force');
            assert.strictEqual(actor.system.initiative.astral.attribute_b, 'force');
            assert.strictEqual(actor.system.initiative.astral.dice.base, 3);

            const assensing = actor.items.find(item => item.name === 'Assensing') as LegacyItemFixture;
            assert.strictEqual(foundry.utils.getProperty(assensing, 'system.skill.rating'), 3);
        });

    });

    describe('Version0_35_0 initiative modifier migration', () => {
        it('moves legacy initiative modifiers into initiative formula and removes modifier fields', () => {
            const migrator = new Version0_36_0();
            const actor = {
                _id: foundry.utils.randomID(16),
                _stats: { systemVersion: '0.33.9' },
                name: 'Legacy Character',
                type: 'character',
                items: [],
                effects: [],
                system: DataDefaults.baseSystemData('character'),
            } as any;

            actor.system.modifiers.meat_initiative = 2;
            actor.system.modifiers.meat_initiative_dice = 1;
            actor.system.modifiers.astral_initiative = -1;
            actor.system.modifiers.astral_initiative_dice = 2;
            actor.system.modifiers.matrix_initiative = 3;
            actor.system.modifiers.matrix_initiative_dice = 1;

            migrator.migrateActor(actor);

            assert.strictEqual(actor.system.initiative.meatspace.constant.base, 2);
            assert.strictEqual(actor.system.initiative.meatspace.dice.base, 2);
            assert.strictEqual(actor.system.initiative.astral.constant.base, -1);
            assert.strictEqual(actor.system.initiative.astral.dice.base, 4);
            assert.strictEqual(actor.system.initiative.matrix.constant.base, 3);
            assert.strictEqual(actor.system.initiative.matrix.dice.base, 4);

            assert.isUndefined(actor.system.modifiers.meat_initiative);
            assert.isUndefined(actor.system.modifiers.meat_initiative_dice);
            assert.isUndefined(actor.system.modifiers.astral_initiative);
            assert.isUndefined(actor.system.modifiers.astral_initiative_dice);
            assert.isUndefined(actor.system.modifiers.matrix_initiative);
            assert.isUndefined(actor.system.modifiers.matrix_initiative_dice);
        });
    });

    describe('Version0_35_0 sprite legacy migration', () => {
        const createSkillItem = (name: string, rating = 0, category: 'active' | 'knowledge' | 'language' = 'active') => ({
            _id: foundry.utils.randomID(16),
            name,
            type: 'skill',
            system: DataDefaults.baseSystemData('skill', {
                type: 'skill',
                skill: {
                    category,
                    attribute: 'logic',
                    rating,
                },
            }),
        });

        const createSprite = (spriteType: string, level = 6) => ({
            _id: foundry.utils.randomID(16),
            _stats: { systemVersion: '0.34.0' },
            name: 'Legacy Sprite',
            type: 'sprite',
            items: [] as LegacyItemFixture[],
            effects: [],
            system: DataDefaults.baseSystemData('sprite', {
                spriteType,
                attributes: {
                    level: { base: level },
                    resonance: { base: 0 },
                },
                matrix: {
                    attack: { base: 0 },
                    sleaze: { base: 0 },
                    data_processing: { base: 0 },
                    firewall: { base: 0 },
                },
            }) as LegacySpriteSystem,
        });

        it('migrates known legacy sprite type into offsets, level toggles, initiative formula constant, and skill toggles', () => {
            const migrator = new Version0_36_0();
            const actor = createSprite('courier', 6);
            actor.system.level = 6;
            actor.items.push(
                createSkillItem('Computer', 0),
                createSkillItem('Hacking', 3),
                createSkillItem('Hardware', 2),
                createSkillItem('Hacking', 4),
            );

            migrator.migrateActor(actor);

            assert.strictEqual(actor.system.attributes.resonance.applies_special, true);
            assert.strictEqual(actor.system.matrix.attack.applies_special, true);
            assert.strictEqual(actor.system.matrix.sleaze.applies_special, true);
            assert.strictEqual(actor.system.matrix.data_processing.applies_special, true);
            assert.strictEqual(actor.system.matrix.firewall.applies_special, true);

            assert.strictEqual(actor.system.attributes.resonance.base, 0);
            assert.strictEqual(actor.system.matrix.attack.base, 0);
            assert.strictEqual(actor.system.matrix.sleaze.base, 3);
            assert.strictEqual(actor.system.matrix.data_processing.base, 1);
            assert.strictEqual(actor.system.matrix.firewall.base, 2);

            assert.strictEqual(actor.system.initiative.matrix.constant.base, 1);
            assert.strictEqual(actor.system.attributes.level.base, 6);
            assert.isUndefined(actor.system.level);

            const computer = actor.items.find(item => item.name === 'Computer') as LegacyItemFixture;
            const hacking = actor.items.find(item => item.name === 'Hacking') as LegacyItemFixture;
            const hardware = actor.items.find(item => item.name === 'Hardware') as LegacyItemFixture;
            assert.strictEqual(foundry.utils.getProperty(computer, 'system.skill.rating'), 1);
            assert.strictEqual(foundry.utils.getProperty(hacking, 'system.skill.rating'), 1);
            assert.strictEqual(foundry.utils.getProperty(hardware, 'system.skill.rating'), 0);

            const oldSleazeTotal = 6 + 3;
            const newSleazeTotal = actor.system.attributes.level.base + actor.system.matrix.sleaze.base;
            assert.strictEqual(newSleazeTotal, oldSleazeTotal);

            const oldInitBase = 6 * 2 + 1;
            const newInitBase = actor.system.attributes.level.base * 2 + actor.system.initiative.matrix.constant.base;
            assert.strictEqual(newInitBase, oldInitBase);
        });

        it('migrates another known profile with negative offsets and multiple enabled skills', () => {
            const migrator = new Version0_36_0();
            const actor = createSprite('data', 5);
            actor.system.level = 5;
            actor.items.push(
                createSkillItem('Computer', 0),
                createSkillItem('Electronic Warfare', 0),
                createSkillItem('Cybercombat', 4),
            );

            migrator.migrateActor(actor);

            assert.strictEqual(actor.system.matrix.attack.base, -1);
            assert.strictEqual(actor.system.matrix.data_processing.base, 4);
            assert.strictEqual(actor.system.matrix.firewall.base, 1);
            assert.strictEqual(actor.system.initiative.matrix.constant.base, 4);

            const computer = actor.items.find(item => item.name === 'Computer') as LegacyItemFixture;
            const electronicWarfare = actor.items.find(item => item.name === 'Electronic Warfare') as LegacyItemFixture;
            const cybercombat = actor.items.find(item => item.name === 'Cybercombat') as LegacyItemFixture;
            assert.strictEqual(foundry.utils.getProperty(computer, 'system.skill.rating'), 1);
            assert.strictEqual(foundry.utils.getProperty(electronicWarfare, 'system.skill.rating'), 1);
            assert.strictEqual(foundry.utils.getProperty(cybercombat, 'system.skill.rating'), 0);
        });

        it('skips unknown sprite types', () => {
            const migrator = new Version0_36_0();
            const actor = createSprite('custom_unknown_type', 4);
            actor.system.level = 4;
            actor.system.matrix.attack.applies_special = false;
            actor.system.matrix.attack.base = 7;
            actor.system.modifiers.matrix_initiative = 2;
            actor.items.push(createSkillItem('Computer', 3));

            migrator.migrateActor(actor);

            assert.strictEqual(actor.system.matrix.attack.applies_special, false);
            assert.strictEqual(actor.system.matrix.attack.base, 7);
            assert.strictEqual(actor.system.initiative.matrix.constant.base, 2);

            const computer = actor.items.find(item => item.name === 'Computer') as LegacyItemFixture;
            assert.strictEqual(foundry.utils.getProperty(computer, 'system.skill.rating'), 3);
        });

        it('migrates legacy sprite level field and active effect change keys', () => {
            const migrator = new Version0_36_0();
            const actor = createSprite('unknown', 7);
            actor.system.level = 7;

            migrator.migrateActor(actor);
            assert.strictEqual(actor.system.attributes.level.base, 7);
            assert.isUndefined(actor.system.level);

            const effect = {
                system: {
                    changes: [
                        { key: 'system.modifiers.matrix_initiative', value: 1, mode: CONST.ACTIVE_EFFECT_MODES.ADD },
                        { key: 'system.modifiers.matrix_initiative_dice', value: 1, mode: CONST.ACTIVE_EFFECT_MODES.ADD },
                        { key: 'system.attributes.reaction', value: 1, mode: CONST.ACTIVE_EFFECT_MODES.ADD },
                    ],
                },
            };
            migrator.migrateActiveEffect(effect);

            assert.strictEqual(effect.system.changes[0].key, 'system.initiative.matrix.constant.base');
            assert.strictEqual(effect.system.changes[1].key, 'system.initiative.matrix.dice.base');
            assert.strictEqual(effect.system.changes[2].key, 'system.attributes.reaction');
        });

        it('migrates nested item active effect keys without changing item-scoped level formulas', () => {
            const migrator = new Version0_36_0();
            const actor = createSprite('unknown', 6);
            actor.system.level = 6;

            actor.items.push({
                _id: foundry.utils.randomID(16),
                name: 'Parent Weapon',
                type: 'weapon',
                effects: [],
                flags: {
                    shadowrun5e: {
                        embeddedItems: [{
                            _id: foundry.utils.randomID(16),
                            name: 'Nested Mod',
                            type: 'modification',
                            effects: [],
                            flags: {
                                shadowrun5e: {
                                    embeddedItems: [{
                                        _id: foundry.utils.randomID(16),
                                        name: 'Deep Nested Mod',
                                        type: 'modification',
                                        effects: [{
                                            system: {
                                                changes: [
                                                    { key: 'system.level', value: '@system.level + 1', mode: CONST.ACTIVE_EFFECT_MODES.ADD },
                                                ],
                                            },
                                        }],
                                        system: DataDefaults.baseSystemData('modification'),
                                    }],
                                },
                            },
                            system: DataDefaults.baseSystemData('modification'),
                        }],
                    },
                },
                system: DataDefaults.baseSystemData('weapon'),
            });

            migrator.migrateActor(actor);

            const nestedItems = foundry.utils.getProperty(actor.items[0], 'flags.shadowrun5e.embeddedItems') as any[];
            const deepNestedItems = foundry.utils.getProperty(nestedItems[0], 'flags.shadowrun5e.embeddedItems') as any[];
            const deepEffect = deepNestedItems[0].effects[0];

            assert.strictEqual(deepEffect.system.changes[0].key, 'system.attributes.level');
            assert.strictEqual(deepEffect.system.changes[0].value, '@system.level + 1');
        });

    });

    describe('Version0_36_0 active effect selection migration', () => {
        it('migrates legacy object selections to string id arrays', () => {
            const migrator = new Version0_36_0();
            const effect: any = {
                system: {
                    selection_attributes: [{ id: 'body', value: 'Body' }],
                    selection_categories: [{ id: 'social', value: 'Social' }],
                    selection_limits: [{ id: 'physical', value: 'Physical' }],
                    selection_skills: [{ id: 'automatics', value: 'Automatics' }],
                    selection_tests: [{ id: 'SuccessTest', value: 'Success Test' }],
                },
            };

            assert.isTrue(migrator.handlesActiveEffect(effect));

            migrator.migrateActiveEffect(effect);

            assert.deepEqual(effect.system.selection_attributes, ['body']);
            assert.deepEqual(effect.system.selection_categories, ['social']);
            assert.deepEqual(effect.system.selection_limits, ['physical']);
            assert.deepEqual(effect.system.selection_skills, ['automatics']);
            assert.deepEqual(effect.system.selection_tests, ['SuccessTest']);
        });

        it('keeps string selections unchanged and drops invalid entries', () => {
            const migrator = new Version0_36_0();
            const effect: any = {
                system: {
                    selection_attributes: ['body', null, { nope: true }],
                    selection_skills: ['automatics'],
                },
            };

            assert.isTrue(migrator.handlesActiveEffect(effect));

            migrator.migrateActiveEffect(effect);

            assert.deepEqual(effect.system.selection_attributes, ['body']);
            assert.deepEqual(effect.system.selection_skills, ['automatics']);
        });
    });

    describe('Version0_37_0 active effect targets migration', () => {
        it('migrates flat selection fields into a single target of conditions', () => {
            const migrator = new Version0_37_0();
            const effect: any = {
                system: {
                    applyTo: 'test_all',
                    selection_skills: ['automatics'],
                    selection_attributes: ['body'],
                    changes: [{ key: 'data.pool', value: '2', type: 'add' }],
                },
            };

            assert.isTrue(migrator.handlesActiveEffect(effect));
            migrator.migrateActiveEffect(effect);

            assert.lengthOf(effect.system.targets, 1);
            assert.strictEqual(effect.system.targets[0].applyTo, 'test_all');
            assert.sameDeepMembers(effect.system.targets[0].conditions, [
                { type: 'skills', mode: 'include', values: ['automatics'] },
                { type: 'attributes', mode: 'include', values: ['body'] },
            ]);
            assert.strictEqual(effect.system.changes[0].target, effect.system.targets[0].id);
        });

        it('folds the effect-level onlyForItemTest onto a modifier target', () => {
            const migrator = new Version0_37_0();
            const effect: any = {
                system: {
                    applyTo: 'modifier',
                    onlyForItemTest: true,
                    changes: [{ key: 'environmental.low_light_vision', value: '1', type: 'custom' }],
                },
            };
            migrator.migrateActiveEffect(effect);

            assert.lengthOf(effect.system.targets, 1);
            assert.strictEqual(effect.system.targets[0].applyTo, 'modifier');
            assert.isTrue(effect.system.targets[0].onlyForItemTest);
            assert.notProperty(effect.system, 'onlyForItemTest');
        });

        it('creates a default actor target for a plain effect', () => {
            const migrator = new Version0_37_0();
            const effect: any = {
                system: {
                    applyTo: 'actor',
                    changes: [{ key: 'system.attributes.body', value: '3', type: 'add' }],
                },
            };
            migrator.migrateActiveEffect(effect);

            assert.lengthOf(effect.system.targets, 1);
            assert.strictEqual(effect.system.targets[0].applyTo, 'actor');
            assert.strictEqual(effect.system.changes[0].target, effect.system.targets[0].id);
        });
    });

    describe('Version0_38_0 item-sheet migration', () => {
        it('adds missing ids to nested item effects stored in flags', () => {
            const migrator = new Version0_38_0();
            const item: any = {
                flags: {
                    shadowrun5e: {
                        embeddedItems: [{
                            name: 'Nested Mod',
                            type: 'modification',
                            effects: [{ name: 'Nested Effect' }],
                            flags: {
                                shadowrun5e: {
                                    embeddedItems: [{
                                        name: 'Deep Nested Mod',
                                        type: 'modification',
                                        effects: [{ name: 'Deep Nested Effect' }],
                                    }],
                                },
                            },
                        }],
                    },
                },
                system: {},
            };

            migrator.migrateItem(item);

            const nested = item.flags.shadowrun5e.embeddedItems[0];
            const deepNested = nested.flags.shadowrun5e.embeddedItems[0];
            assert.isString(nested._id);
            assert.isString(nested.effects[0]._id);
            assert.isString(deepNested._id);
            assert.isString(deepNested.effects[0]._id);
        });

        it('migrates technology cost and availability into base/value fields', () => {
            const migrator = new Version0_38_0();
            const item: any = {
                system: {
                    technology: {
                        cost: 500,
                        availability: '6R',
                        calculated: {
                            essence: { value: 0, adjusted: false },
                            cost: { value: 500, adjusted: false },
                            availability: { value: '6R', adjusted: false },
                        },
                    },
                },
            };

            assert.isTrue(migrator.handlesItem(item));
            migrator.migrateItem(item);

            assert.deepEqual(item.system.technology.cost, { base: 500, value: 500, changes: [] });
            assert.deepEqual(item.system.technology.availability, {
                base: 6,
                value: 6,
                changes: [],
                restriction: 'restricted',
                label: '6R',
            });
            assert.deepEqual(item.system.technology.essence, { base: 0, value: 0, changes: [] });
            assert.notProperty(item.system.technology, 'calculated');
        });

        it('moves ware essence into technology essence base', () => {
            const migrator = new Version0_38_0();
            const item: any = {
                type: 'cyberware',
                system: {
                    essence: 0.5,
                    grade: 'alpha',
                    technology: {
                        cost: 500,
                        availability: '6R',
                        calculated: {
                            essence: { value: 0.4, adjusted: false },
                            cost: { value: 500, adjusted: false },
                            availability: { value: '6R', adjusted: false },
                        },
                    },
                },
            };

            migrator.migrateItem(item);

            assert.deepEqual(item.system.technology.essence, { base: 0.5, value: 0.5, changes: [] });
        });

        it('turns an adjusted cost into a rating multiplier effect and keeps existing effects', () => {
            const migrator = new Version0_38_0();
            const existingEffect = { _id: 'existing', name: 'Existing effect' };
            const item: any = {
                effects: [existingEffect],
                system: {
                    technology: {
                        rating: 4,
                        cost: 100,
                        availability: '3R',
                        calculated: {
                            cost: { value: 400, adjusted: true },
                            availability: { value: '3R', adjusted: false },
                        },
                    },
                },
            };

            migrator.migrateItem(item);

            assert.deepEqual(item.system.technology.cost, { base: 100, value: 100, changes: [] });
            assert.strictEqual(item.system.technology.availability.restriction, 'restricted');
            assert.strictEqual(item.effects.length, 2);
            assert.strictEqual(item.effects[0], existingEffect);
            const effect = item.effects[1];
            assert.isString(effect._id);
            assert.strictEqual(effect.flags.shadowrun5e.ratingMultiplier, 'cost');
            assert.strictEqual(effect.system.targets[0].applyTo, 'item');
            assert.strictEqual(effect.system.changes[0].value, '@system.technology.rating');
            assert.strictEqual(effect.system.changes[0].priority, 1);
            assert.isNotTrue(effect.system.onlyForEquipped);
            assert.isNotTrue(effect.system.onlyForWireless);
        });

        it('migrates an availability-only rating multiplier', () => {
            const migrator = new Version0_38_0();
            const item: any = {
                system: {
                    technology: {
                        rating: 0,
                        cost: 100,
                        availability: '3F',
                        calculated: {
                            cost: { adjusted: false },
                            availability: { adjusted: true },
                        },
                    },
                },
            };

            migrator.migrateItem(item);

            assert.strictEqual(item.system.technology.availability.base, 3);
            assert.strictEqual(item.system.technology.availability.restriction, 'forbidden');
            assert.deepEqual(item.system.technology.availability.changes, []);
            assert.strictEqual(item.effects.length, 1);
            assert.strictEqual(item.effects[0].flags.shadowrun5e.ratingMultiplier, 'availability');
            assert.strictEqual(item.effects[0].name, `${game.i18n.localize('SR5.Rating')} ${game.i18n.localize('SR5.Availability')}`);
            assert.strictEqual(item.effects[0].system.changes[0].priority, ModifiableValue.Priority.RATING);
        });

        it('skips the availability rating multiplier when the legacy availability could not be parsed', () => {
            const migrator = new Version0_38_0();
            const item: any = {
                system: {
                    technology: {
                        rating: 4,
                        cost: 100,
                        availability: '(Rating * 3)R',
                        calculated: {
                            cost: { adjusted: true },
                            availability: { adjusted: true },
                        },
                    },
                },
            };

            migrator.migrateItem(item);

            assert.strictEqual(item.effects.length, 1);
            assert.strictEqual(item.effects[0].flags.shadowrun5e.ratingMultiplier, 'cost');
        });
    });

    describe('Version0_39_0 magical type migration', () => {
        const awakened = (items: { type: string; name: string }[] = [], magic: Record<string, unknown> = {}) => ({
            type: 'character',
            system: { special: 'magic', magic: { ...magic } },
            items,
        }) as any;

        it('uses a magic type quality, preferring the more specific one', () => {
            const migrator = new Version0_39_0();
            const mystic = awakened([{ type: 'quality', name: 'Adept' }, { type: 'quality', name: 'Mystic Adept' }]);
            const aspected = awakened([{ type: 'quality', name: 'Aspected Magician' }]);

            migrator.migrateActor(mystic);
            migrator.migrateActor(aspected);

            assert.strictEqual(mystic.system.magic.type, 'mystic_adept');
            assert.strictEqual(aspected.system.magic.type, 'aspected_magician');
        });

        it('tells adepts, mystic adepts and magicians apart by powers and spells', () => {
            const migrator = new Version0_39_0();
            const adept = awakened([{ type: 'adept_power', name: 'Killing Hands' }]);
            const mystic = awakened([{ type: 'adept_power', name: 'Killing Hands' }, { type: 'spell', name: 'Stunbolt' }]);
            const magician = awakened([{ type: 'spell', name: 'Stunbolt' }]);

            for (const actor of [adept, mystic, magician]) migrator.migrateActor(actor);

            assert.strictEqual(adept.system.magic.type, 'adept');
            assert.strictEqual(mystic.system.magic.type, 'mystic_adept');
            assert.strictEqual(magician.system.magic.type, 'magician');
        });

        it('leaves mundane characters and chosen types alone', () => {
            const migrator = new Version0_39_0();
            const mundane: any = { type: 'character', system: { special: 'mundane', magic: {} }, items: [] };
            const chosen = awakened([{ type: 'spell', name: 'Stunbolt' }], { type: 'adept' });

            migrator.migrateActor(mundane);
            migrator.migrateActor(chosen);

            assert.notProperty(mundane.system.magic, 'type');
            assert.strictEqual(chosen.system.magic.type, 'adept');
        });
    });

    describe('Version0_39_0 perception target migration', () => {
        it('selects vision migration after the 0.38.2 watermark', () => {
            const migrations = Migrator['getMigrators']('0.38.2', 'Actor', { type: 'character' });
            assert.isTrue(migrations.some(step => step instanceof Version0_39_0));
        });

        it('moves legacy actor targets and preserves their values', () => {
            const migrator = new Version0_39_0();
            const actor: any = {
                type: 'character',
                system: {
                    visibilityChecks: {
                        meat: { hasHeat: true },
                        astral: { hasAura: true, astralActive: false, affectedBySpell: true },
                        matrix: { hasIcon: true, runningSilent: true },
                    },
                },
            };

            migrator.migrateActor(actor);

            assert.deepEqual(actor.system.visibilityChecks.targets, {
                physical: { hasBody: true, heatSignature: 'warm' },
                astral: { hasAura: true, astralActive: false, affectedBySpell: true },
                matrix: { hasIcon: true, runningSilent: true },
            });
            assert.notProperty(actor.system.visibilityChecks, 'meat');
            assert.notProperty(actor.system.visibilityChecks, 'astral');
            assert.notProperty(actor.system.visibilityChecks, 'matrix');
        });

        it('rewrites legacy Active Effect paths and heat values', () => {
            const migrator = new Version0_39_0();
            const effect: any = {
                system: {
                    changes: [
                        { key: 'system.visibilityChecks.meat.hasHeat', value: true },
                        { key: 'system.visibilityChecks.matrix.runningSilent', value: false },
                    ],
                },
            };

            migrator.migrateActiveEffect(effect);

            assert.deepEqual(effect.system.changes, [
                { key: 'system.visibilityChecks.targets.physical.heatSignature', value: 'warm' },
                { key: 'system.visibilityChecks.targets.matrix.runningSilent', value: false },
            ]);
        });
    });

    describe('Version0_38_0 vehicle availability migration', () => {
        it('migrates vehicle availability into base/value fields', () => {
            const migrator = new Version0_38_0();
            const actor: any = { type: 'vehicle', system: { availability: '12R' } };

            assert.isTrue(migrator.handlesActor(actor));
            migrator.migrateActor(actor);

            assert.deepEqual(actor.system.availability, {
                base: 12,
                value: 12,
                changes: [],
                restriction: 'restricted',
                label: '12R',
            });
        });

        it('migrates an empty vehicle availability to zero', () => {
            const migrator = new Version0_38_0();
            const actor: any = { type: 'vehicle', system: { availability: '' } };

            migrator.migrateActor(actor);

            assert.strictEqual(actor.system.availability.base, 0);
            assert.strictEqual(actor.system.availability.restriction, 'none');
        });

        it('leaves non-vehicle actors untouched', () => {
            const migrator = new Version0_38_0();
            const actor: any = { type: 'character', system: { availability: '12R' } };

            migrator.migrateActor(actor);

            assert.strictEqual(actor.system.availability, '12R');
        });
    });

    describe('Version0_38_2 spirit essence migration', () => {
        it('lets an imported Essence of 0 follow Force', () => {
            const migrator = new Version0_38_2();
            const actor: any = { type: 'spirit', system: { attributes: { essence: { base: 0, applies_special: false } } } };

            assert.isTrue(migrator.handlesActor(actor));
            migrator.migrateActor(actor);

            assert.isTrue(actor.system.attributes.essence.applies_special);
            assert.strictEqual(actor.system.attributes.essence.base, 0);
        });

        it('gives a migrated spirit its Immunity to Normal Weapons', async () => {
            const migrator = new Version0_38_2();
            const source: any = { type: 'spirit', system: { attributes: { force: { base: 4 }, essence: { base: 0, applies_special: false } } } };
            migrator.migrateActor(source);

            const spirit = await factory.createActor(source);

            assert.strictEqual(spirit.system.attributes.essence.value, 4);
            assert.strictEqual(spirit.system.armor?.immunities.normal_weapons.value, 8);

            await spirit.update({ system: { attributes: { force: { base: 6 } } } });

            assert.strictEqual(spirit.system.attributes.essence.value, 6);
            assert.strictEqual(spirit.system.armor?.immunities.normal_weapons.value, 12);
        });

        it('leaves a fixed Essence, Essence following Force and other actors alone', () => {
            const migrator = new Version0_38_2();

            assert.isFalse(migrator.handlesActor({ type: 'spirit', system: { attributes: { essence: { base: 6, applies_special: false } } } }));
            assert.isFalse(migrator.handlesActor({ type: 'spirit', system: { attributes: { essence: { base: 0, applies_special: true } } } }));
            assert.isFalse(migrator.handlesActor({ type: 'spirit', system: { attributes: { essence: { base: 0 } } } }));
            assert.isFalse(migrator.handlesActor({ type: 'character', system: { attributes: { essence: { base: 0, applies_special: false } } } }));
        });
    });
};
