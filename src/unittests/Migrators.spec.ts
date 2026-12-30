import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { SR5TestFactory } from './utils';
import { MigrationStepFixtures } from './migratorFixtures';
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
import { SR5Actor } from '@/module/actor/SR5Actor';
import { SR5Item } from '@/module/item/SR5Item';
import { AccessoryParser } from '@/module/apps/actorImport/itemImporter/weaponImport/AccessoryParser';

export const Migrators = (context: QuenchBatchContext) => {
    const factory = new SR5TestFactory();
    const { describe, it, after, beforeEach, afterEach } = context;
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

    describe('Migration steps', () => {
        const DocumentNames = ['Actor', 'Item', 'ActiveEffect', 'Combat', 'Combatant'] as const;

        it('lists the steps in ascending version order, without duplicates', () => {
            const versions = (Migrator['s_Versions'] as readonly VersionMigration[]).map(step => step.TargetVersion);

            for (let i = 1; i < versions.length; i++)
                assert.equal(Migrator.compareVersion(versions[i], versions[i - 1]), 1, `${versions[i]} after ${versions[i - 1]}`);
        });

        for (const migrator of Migrator['s_Versions'] as readonly VersionMigration[]) {
            for (const type of DocumentNames.filter(type => migrator['migrates'][type])) {
                it(`gives the same ${type} when ${migrator.TargetVersion} runs twice`, () => {
                    const sources = MigrationStepFixtures[migrator.TargetVersion]?.[type]?.() ?? [];
                    assert.isNotEmpty(sources, 'the step needs a fixture');

                    for (const source of sources) {
                        const run = () => {
                            if (migrator[`handles${type}`](source)) migrator[`migrate${type}`](source);
                            return foundry.utils.deepClone(source);
                        };

                        const original = foundry.utils.deepClone(source);
                        const once = run();
                        assert.notDeepEqual(once, original, 'the step converts the fixture');
                        assert.deepEqual(run(), once);
                    }
                });
            }
        }

        it('leaves items and effects in the current format unchanged', () => {
            const technology = { wireless: 'offline', cost: { base: 250 }, availability: { base: 4, restriction: 'restricted' } };
            const target = { id: 'target', applyTo: 'parent_item', conditions: [{ type: 'skills', mode: 'include', values: ['pistols'] }] };
            const current = {
                Item: [
                    { type: 'modification', system: { mod_weapon: { mount_point: 'barrel' }, technology } },
                    { type: 'cyberware', system: { capacity: { total: 4 }, technology } },
                ],
                ActiveEffect: [{ name: 'Effect', system: { targets: [target], changes: [{ key: 'system.range.accuracy', target: 'target' }] } }],
            };

            for (const migrator of Migrator['s_Versions'] as readonly VersionMigration[]) {
                for (const type of ['Item', 'ActiveEffect'] as const) {
                    for (const original of current[type]) {
                        const source = foundry.utils.deepClone(original);
                        if (migrator[`handles${type}`](source)) migrator[`migrate${type}`](source);
                        assert.deepEqual(source, original, `${migrator.TargetVersion} ${type}`);
                    }
                }
            }
        });
    });

    describe('Nested items without a version', () => {
        const effect = () => ({
            _id: foundry.utils.randomID(),
            name: 'Accuracy',
            type: 'base',
            system: {
                targets: [{ id: 'target', applyTo: 'parent_item', conditions: [] }],
                changes: [{ key: 'system.action.limit', type: 'add', value: '1', target: 'target' }],
            },
        });
        const nestedItem = (type: 'modification' | 'ammo', wireless: string) => {
            const system = DataDefaults.baseSystemData(type) as any;
            system.technology.cost.base = 250;
            Object.assign(system.technology.availability, { base: 4, value: 4, restriction: 'restricted', label: '4R' });
            system.technology.wireless = wireless;
            return { _id: foundry.utils.randomID(), name: `Imported ${type}`, type, effects: [effect()], flags: { shadowrun5e: {} }, system } as any;
        };
        const container = (type: 'weapon' | 'bioware', embeddedItems: any[], systemVersion = '0.38.0') => ({
            _id: foundry.utils.randomID(),
            _stats: { systemVersion },
            name: `Imported ${type}`,
            type,
            effects: [],
            flags: { shadowrun5e: { embeddedItems } },
            system: DataDefaults.baseSystemData(type),
        });
        const pick = (nested: any) => ({
            cost: nested.system.technology.cost.base,
            availability: nested.system.technology.availability,
            wireless: nested.system.technology.wireless,
            targets: nested.effects[0].system.targets.map((target: any) => target.applyTo),
            changes: nested.effects[0].system.changes.map((change: any) => [change.key, change.target]),
        });

        it('keeps an imported accessory, clip and ware mod of an older actor unchanged', () => {
            const nested = [nestedItem('modification', 'offline'), nestedItem('ammo', 'offline'), nestedItem('modification', 'none')];
            const expected = foundry.utils.deepClone(nested.map(pick));

            const actor = SR5Actor.fromSource({
                _id: foundry.utils.randomID(),
                _stats: { systemVersion: '0.38.0' },
                name: 'Imported Character',
                type: 'character',
                items: [container('weapon', nested.slice(0, 2)), container('bioware', nested.slice(2))],
                effects: [],
                system: DataDefaults.baseSystemData('character'),
            } as any) as SR5Actor;

            const migrated = [...actor.items].flatMap(item => item.getNestedItems());
            assert.deepEqual(migrated.map(pick) as any, expected);
        });

        it('keeps an effect without a version unchanged in a nested item with one', () => {
            const nested = { ...nestedItem('modification', 'offline'), _stats: { systemVersion: '0.38.0' } };
            const expected = foundry.utils.deepClone(pick(nested));
            const weapon = container('weapon', [nested]);

            Migrator.migrate('Item', weapon);

            assert.deepEqual(pick(weapon.flags.shadowrun5e.embeddedItems[0]), expected);
        });

        it('still converts nested data as old as its parent', () => {
            const nested = {
                _id: foundry.utils.randomID(),
                name: 'Old mod',
                type: 'modification',
                effects: [{ _id: foundry.utils.randomID(), name: 'Old effect', system: { applyTo: 'test_all', selection_skills: ['pistols'], changes: [] } }],
                system: { type: 'weapon', technology: { cost: 250, availability: '4R', wireless: 'offline' } },
            };
            const weapon = container('weapon', [nested], '0.36.3');

            assert.isTrue(Migrator.migrate('Item', weapon));

            const migrated = weapon.flags.shadowrun5e.embeddedItems[0];
            assert.strictEqual(migrated.system.technology.cost.base, 250);
            assert.strictEqual(migrated.system.technology.availability.base, 4);
            assert.strictEqual(migrated.system.technology.wireless, 'offline');
            assert.strictEqual(migrated.effects[0].system.targets[0].applyTo, 'test_all');
            assert.strictEqual(migrated._stats.systemVersion, Migrator.migrationVersion);
        });

        it('gives imported nested items the current version', async () => {
            const [accessory] = await new AccessoryParser().parseItems({
                name: `Unknown accessory ${foundry.utils.randomID()}`,
                mount: 'Barrel',
                included: 'False',
            } as any);

            assert.strictEqual(foundry.utils.getProperty(accessory, '_stats.systemVersion'), Migrator.migrationVersion);
        });
    });

    describe('Failed migrations', () => {
        const ids = new Set<string>();
        let broken = true;

        /** Fails for the documents of these tests only, as other documents may load meanwhile. */
        class FailingMigration extends VersionMigration {
            readonly TargetVersion = '0.38.1' as const;

            private migrate(data: any) {
                if (broken) throw new Error('Quench migration failure');
                data.system.description.value = 'retried';
            }

            override handlesActor(data: any) { return ids.has(data._id); }
            override migrateActor(data: any) { this.migrate(data); }
            override handlesItem(data: any) { return ids.has(data._id); }
            override migrateItem(data: any) { this.migrate(data); }
        }

        const steps = Migrator['s_Versions'] as unknown as VersionMigration[];
        const step = new FailingMigration();
        const errors: unknown[][] = [];
        const { error: consoleError } = console;

        beforeEach(() => {
            broken = true;
            steps.splice(-1, 0, step);
            errors.length = 0;
            console.error = (...args: unknown[]) => { errors.push(args); };
        });

        afterEach(() => {
            console.error = consoleError;
            steps.splice(steps.indexOf(step), 1);
            ids.clear();
        });

        const failingId = () => {
            const id = foundry.utils.randomID();
            ids.add(id);
            return id;
        };
        const itemSource = (_id = foundry.utils.randomID(), embeddedItems: any[] = []) => ({
            _id,
            _stats: { systemVersion: '0.38.0' },
            name: `Item ${_id}`,
            type: 'weapon',
            effects: [],
            flags: { shadowrun5e: { embeddedItems } },
            system: DataDefaults.baseSystemData('weapon'),
        }) as any;
        const actorSource = (items: any[] = [], _id = foundry.utils.randomID()) => ({
            _id,
            _stats: { systemVersion: '0.38.0' },
            name: `Actor ${_id}`,
            type: 'character',
            items,
            effects: [],
            system: DataDefaults.baseSystemData('character'),
        }) as any;

        /** Old documents that any step converts are marked to be saved. */
        const pendingItem = () => {
            const source = itemSource();
            source._stats.systemVersion = '0.37.0';
            return source;
        };
        const collection = (documents: any[] = []) => Object.assign(
            new foundry.utils.Collection(documents.map(document => [document.id, document])),
            { _source: documents.map(document => document._source) },
        );
        const world = ({ items = [], actors = [], scenes = [] }: { items?: any[], actors?: any[], scenes?: any[] }) =>
            ({ items: collection(items), actors: collection(actors), combats: collection(), scenes: collection(scenes) }) as any;

        /** Run the world migration for some documents only, without writing them. */
        const saveWorld = async (collections: any, write: (data: any[]) => void = () => {}) => {
            const classes = [SR5Item, SR5Actor, CONFIG.Token.documentClass] as any[];
            const saved: string[] = [];
            for (const cls of classes) {
                Object.defineProperty(cls, 'updateDocuments', {
                    configurable: true,
                    writable: true,
                    // oxlint-disable-next-line typescript/require-await -- Stands in for a Promise based API.
                    value: async (data: any[]) => {
                        write(data);
                        saved.push(...data.map(document => document._id as string));
                        return [];
                    },
                });
            }
            try {
                return { ...await Migrator['updateWorldDocuments'](collections), ids: saved };
            } finally {
                for (const cls of classes) delete cls.updateDocuments;
                Migrator['progressbar']?.remove();
                Migrator['progressbar'] = null;
            }
        };

        const finish = async (result: { failed: string[]; saved: boolean }) => {
            const written: unknown[] = [];
            const pending = Migrator['pendingMigrationCount'];
            Object.defineProperty(game.settings, 'set', {
                configurable: true,
                writable: true,
                // oxlint-disable-next-line typescript/require-await -- Stands in for a Promise based API.
                value: async (...args: unknown[]) => { written.push(args); },
            });
            try {
                return { finished: await Migrator['finishMigration'](result), written };
            } finally {
                delete (game.settings as any).set;
                Migrator['pendingMigrationCount'] = pending;
            }
        };

        it('reports a failed step and does not mark the document to be saved', () => {
            const source = itemSource(failingId());

            Migrator.migrate('Item', source);

            assert.lengthOf(errors, 1);
            assert.include(String(errors[0][0]), '0.38.1');
            assert.notStrictEqual(source._stats.systemVersion, Migrator['_migrationMark']);
        });

        it('treats a failing check for a step like a failing step', () => {
            const source = itemSource(failingId());
            step.handlesItem = () => { throw new Error('Quench check failure'); };

            try {
                Migrator.migrate('Item', source);
            } finally {
                delete (step as any).handlesItem;
            }

            assert.lengthOf(errors, 1);
            assert.notStrictEqual(source._stats.systemVersion, Migrator['_migrationMark']);
            assert.isTrue(Migrator['hasFailedMigration'](source));
        });

        it('does not convert a failed document again in the same session', () => {
            const source = itemSource(failingId());
            Migrator.migrate('Item', source);
            const converted = foundry.utils.deepClone(source);

            assert.isFalse(Migrator.migrate('Item', source));
            assert.deepEqual(source, converted);
        });

        it('retries the step the next time the saved data is loaded', () => {
            const saved = itemSource(failingId());
            Migrator.migrate('Item', foundry.utils.deepClone(saved));

            broken = false;
            assert.isTrue(Migrator.migrate('Item', saved));

            assert.strictEqual(saved.system.description.value, 'retried');
            assert.strictEqual(saved._stats.systemVersion, Migrator['_migrationMark']);
        });

        it('leaves failed documents unsaved and names them', async () => {
            const converted = SR5Item.fromSource(pendingItem()) as SR5Item;
            const failed = SR5Item.fromSource(itemSource(failingId())) as SR5Item;
            const nested = SR5Item.fromSource(itemSource(undefined, [itemSource(failingId())])) as SR5Item;

            const result = await saveWorld(world({ items: [converted, failed, nested] }));

            assert.deepEqual(result.ids, [converted.id]);
            assert.lengthOf(result.failed, 2);
            assert.include(result.failed[0], failed.name);
            assert.include(result.failed[1], nested.name);
        });

        it('leaves an actor with a failed item unsaved', async () => {
            const sibling = pendingItem();
            const actor = SR5Actor.fromSource(actorSource([sibling, itemSource(failingId())])) as SR5Actor;

            const result = await saveWorld(world({ actors: [actor] }));

            assert.isEmpty(result.ids);
            assert.lengthOf(result.failed, 1);
            assert.include(result.failed[0], actor.name);
        });

        it('leaves a token with a failed item in its actor changes unsaved', async () => {
            const token = (delta: any) => ({ _id: foundry.utils.randomID(), name: 'Token', actorLink: false, actorId: foundry.utils.randomID(), delta });
            const failed = token({ items: [itemSource(failingId())] });
            const other = token({ items: [] });
            const scene = new Scene({ _id: foundry.utils.randomID(), name: 'Scene', tokens: [failed, other] } as any);
            assert.isNotEmpty(errors, 'the failure is known before the token actor is created');

            const result = await saveWorld(world({ scenes: [scene] }));

            assert.deepEqual(result.ids, [other._id]);
            assert.lengthOf(result.failed, 1);
        });

        it('reports documents that could not be saved', async () => {
            const item = SR5Item.fromSource(pendingItem()) as SR5Item;

            const result = await saveWorld(world({ items: [item] }), () => { throw new Error('Quench save failure'); });

            assert.isFalse(result.saved);
            assert.isEmpty(result.failed);
        });

        it('keeps the old world version until everything is migrated and saved', async () => {
            const failed = await finish({ failed: ['Item'], saved: true });
            assert.isFalse(failed.finished);
            assert.isEmpty(failed.written);

            const unsaved = await finish({ failed: [], saved: false });
            assert.isFalse(unsaved.finished);
            assert.isEmpty(unsaved.written);

            const done = await finish({ failed: [], saved: true });
            assert.isTrue(done.finished);
            assert.deepEqual(done.written, [[game.system.id, 'systemMigrationVersion', Migrator.migrationVersion]]);
        });

        it('shows the failed documents to the GM', async () => {
            const { DialogV2 } = foundry.applications.api;
            const find = () => [...foundry.applications.instances.values()]
                .find(app => app instanceof DialogV2 && app.title === game.i18n.localize('SR5.MIGRATION.IncompleteTitle'));

            const closed = Migrator['showIncompleteMigration']({ failed: ['Item: <b>Knife</b>'], saved: false });
            for (let tries = 0; !find()?.rendered && tries < 50; tries++) await new Promise(resolve => { setTimeout(resolve, 20); });

            const dialog = find()!;
            const text = dialog.element.textContent;
            await dialog.close();
            await closed;

            assert.include(text, 'Item: <b>Knife</b>');
            assert.include(text, game.i18n.localize('SR5.MIGRATION.IncompleteDocuments'));
            assert.include(text, game.i18n.format('SR5.MIGRATION.IncompleteCount', { count: 1 }));
            assert.include(text, game.i18n.localize('SR5.MIGRATION.IncompleteSave'));
            assert.notInclude(text, 'SR5.MIGRATION');
        });

        it('shows the progress and the completion in the chosen language', async () => {
            const migrator = Migrator as any;
            const messages: string[] = [];
            const sleep = async () => new Promise(resolve => { setTimeout(resolve, 20); });
            const stubs = [
                [migrator, 'updateWorldDocuments', async () => ({ failed: [], saved: true })],
                [migrator, 'finishMigration', async () => true],
                [migrator, 'progressbar', null],
                [migrator, 'completedMigrations', 0],
                [migrator, 'totalMigrations', 2],
                [ui.notifications, 'info', (message: string) => {
                    messages.push(message);
                    return { update: (data: { message: string }) => messages.push(data.message), remove: () => {} };
                }],
            ] as const;
            const originals = stubs.map(([object, key]) => Object.getOwnPropertyDescriptor(object, key));
            const title = game.i18n.localize('SR5.MIGRATION.SuccessHeader');
            const find = () => [...foundry.applications.instances.values()]
                .find(app => app instanceof foundry.applications.api.DialogV2 && app.title === title) as any;

            let text = '';
            try {
                for (const [object, key, value] of stubs)
                    Object.defineProperty(object, key, { value, configurable: true, writable: true });

                migrator.updateProgressbar();
                const closed = migrator.updateAllMigratableDocuments();
                for (let tries = 0; !find()?.rendered && tries < 50; tries++) await sleep();

                text = find().element.textContent;
                find().element.querySelector('button[data-action="ok"]').click();
                await closed;
            } finally {
                stubs.forEach(([object, key], index) => {
                    const original = originals[index];
                    if (original) Object.defineProperty(object, key, original);
                    else delete (object as any)[key];
                });
            }

            assert.include(messages, game.i18n.format('SR5.MIGRATION.Progress', { done: 1, total: 2 }));
            assert.include(messages, game.i18n.localize('SR5.MIGRATION.Migrated'));
            const duration = new Intl.NumberFormat(game.i18n.lang, { style: 'unit', unit: 'second', unitDisplay: 'long' }).format(0);
            assert.include(text, game.i18n.format('SR5.MIGRATION.Duration', { duration }));
            assert.notInclude(text + messages.join(), 'SR5.MIGRATION');
        });

        it('reports documents that fail again on the next start', () => {
            const migrator = Migrator as any;
            const { pendingMigrationCount } = migrator;
            const reports: unknown[] = [];
            const world = [
                [migrator, 'getFailedDocuments', () => ['Item: Knife']],
                [migrator, 'showIncompleteMigration', (result: unknown) => { reports.push(result); }],
                [game.settings, 'get', () => '0.38.0'],
            ] as const;
            const originals = world.map(([target, key]) => Object.getOwnPropertyDescriptor(target, key));

            for (const [target, key, value] of world) Object.defineProperty(target, key, { value, configurable: true, writable: true });
            migrator.pendingMigrationCount = 0;
            try {
                Migrator.BeginMigration();
            } finally {
                migrator.pendingMigrationCount = pendingMigrationCount;
                world.forEach(([target, key], index) => {
                    delete (target as any)[key];
                    if (originals[index]) Object.defineProperty(target, key, originals[index]);
                });
            }

            assert.deepEqual(reports, [{ failed: ['Item: Knife'], saved: true }]);
        });

        it('keeps the mark of a failed document out of its nested items', () => {
            const effect = { _id: foundry.utils.randomID(), name: 'Effect', type: 'base', system: { changes: [] } };
            const nested = { ...itemSource(failingId()), effects: [effect] };
            const source = itemSource(undefined, [nested]);

            Migrator.migrate('Item', source);

            assert.isTrue(Migrator['hasFailedMigration'](source));
            assert.strictEqual(nested._stats.systemVersion, Migrator.migrationVersion);
        });

        it('saves converted documents before updating several at once', async () => {
            const actor = await factory.createActor({
                type: 'character',
                items: [{ name: 'Failed', type: 'weapon' }, { name: 'Converted', type: 'weapon' }] as any,
            }, { skipDefaultSkills: true });
            const mark = Migrator['_migrationMark'];
            for (const item of actor.items) {
                const version = item.name === 'Failed' ? `${mark}.0` : mark;
                foundry.utils.setProperty(item, '_stats.systemVersion', version);
                foundry.utils.setProperty(item, '_source._stats.systemVersion', version);
                foundry.utils.setProperty(item, '_source.system.description.source', 'converted');
            }

            await actor.updateEmbeddedDocuments('Item', actor.items.map(item => ({
                _id: item.id!,
                system: { technology: { equipped: true } },
            })));

            const [saved] = await (SR5Actor as any).database.get(SR5Actor, { query: { _id: actor.id } });
            for (const name of ['Failed', 'Converted']) {
                const item = saved.items.getName(name);
                assert.strictEqual(item.system.description.source, 'converted', name);
                assert.isTrue(item.system.technology.equipped, name);
            }
        });

        it('saves converted effects before updating several on an item', async () => {
            const item = await factory.createItem({ type: 'weapon' });
            const [effect] = await item.createEmbeddedDocuments('ActiveEffect', [{ name: 'Effect' }]) as any[];
            foundry.utils.setProperty(effect, '_stats.systemVersion', Migrator['_migrationMark']);
            foundry.utils.setProperty(effect, '_source._stats.systemVersion', Migrator['_migrationMark']);
            foundry.utils.setProperty(effect, '_source.system.changes', [{ key: 'converted', value: '1', type: 'add' }]);

            await item.updateEmbeddedDocuments('ActiveEffect', [{ _id: effect.id, disabled: true }]);

            const [saved] = await (SR5Item as any).database.get(SR5Item, { query: { _id: item.id } });
            const savedEffect = saved.effects.get(effect.id);
            assert.strictEqual(savedEffect.system.changes[0]?.key, 'converted');
            assert.isTrue(savedEffect.disabled);
        });

        it('saves an edited document as it was converted', async () => {
            const item = await factory.createItem({ type: 'weapon' });
            const actor = await factory.createActor({ type: 'character', items: [{ name: 'Knife', type: 'weapon' }] as any });
            const mark = Migrator['_migrationMark'];
            const failure = `${mark}.0`;
            for (const [document, version] of [[item, failure], [actor, mark], [actor.items.contents[0], failure]] as const) {
                foundry.utils.setProperty(document, '_stats.systemVersion', version);
                foundry.utils.setProperty(document, '_source._stats.systemVersion', version);
                foundry.utils.setProperty(document, '_source.system.description.source', 'converted');
            }

            await item.update({ name: 'Edited' });
            await actor.update({ name: 'Edited' });

            const load = async (cls: any, _id: string) => (await cls.database.get(cls, { query: { _id } }))[0];
            const savedItem = await load(SR5Item, item.id);
            const savedActor = await load(SR5Actor, actor.id);
            const savedKnife = savedActor.items.contents[0];
            assert.strictEqual(savedItem.name, 'Edited');
            assert.strictEqual(savedItem.system.description.source, 'converted');
            assert.strictEqual(savedKnife.system.description.source, 'converted');
            for (const document of [savedItem, savedActor, savedKnife])
                assert.strictEqual(document._source._stats.systemVersion, game.system.version);
        });

        describe('on unlinked tokens', () => {
            /** An unlinked token whose base actor and items are converted but not saved yet. */
            const createToken = async () => {
                const base = await factory.createActor({
                    type: 'character',
                    items: [{ name: 'Knife', type: 'weapon' }, { name: 'Sword', type: 'weapon' }] as any,
                }, { skipDefaultSkills: true });
                const mark = Migrator['_migrationMark'];
                for (const document of [base, ...base.items]) {
                    foundry.utils.setProperty(document, '_stats.systemVersion', mark);
                    foundry.utils.setProperty(document, '_source._stats.systemVersion', mark);
                    foundry.utils.setProperty(document, '_source.system.description.source', 'converted');
                }
                const scene = await factory.createScene({});
                const [token] = await scene.createEmbeddedDocuments('Token', [{ actorId: base.id, actorLink: false }]);
                assert.strictEqual(token.actor!._stats.systemVersion, mark, 'the token actor inherits the mark');
                const loadDelta = async () => {
                    const [saved] = await (Scene.implementation as any).database.get(Scene.implementation, { query: { _id: scene.id } });
                    return saved._source.tokens[0].delta;
                };
                return { base, token, actor: token.actor as SR5Actor, loadDelta };
            };

            it('saves only the edit of the actor, which keeps inheriting from its base', async () => {
                const { base, actor, loadDelta } = await createToken();

                await actor.update({ system: { attributes: { body: { base: 4 } } } } as any);

                assert.strictEqual(actor.system.attributes.body.base, 4);
                const delta = await loadDelta();
                assert.deepEqual(delta.system, { attributes: { body: { base: 4 } } });
                assert.lengthOf(delta.items, 0);
                await base.update({ system: { attributes: { agility: { base: 5 } } } } as any);
                assert.strictEqual(actor.system.attributes.agility.base, 5);
            });

            it('saves an edited item as it was converted', async () => {
                const { actor, loadDelta } = await createToken();

                await actor.items.getName('Knife')!.update({ system: { technology: { equipped: true } } } as any);

                assert.isTrue(actor.items.getName('Knife')!.system.technology!.equipped);
                const delta = await loadDelta();
                assert.lengthOf(delta.items, 1, 'other items stay inherited');
                assert.strictEqual(delta.items[0].system.description.source, 'converted');
                assert.isTrue(delta.items[0].system.technology.equipped);
                assert.isEmpty(delta.system);
            });
        });

        it('keeps a document marked when saving its converted data fails', async () => {
            const item = await factory.createItem({ type: 'weapon' });
            const mark = Migrator['_migrationMark'];
            foundry.utils.setProperty(item, '_stats.systemVersion', mark);
            foundry.utils.setProperty(item, '_source._stats.systemVersion', mark);
            item.update = async () => { throw new Error('Not saved'); };

            let failed = false;
            try {
                await Migrator.updateMigratedDocument(item);
            } catch {
                failed = true;
            } finally {
                delete (item as any).update;
            }

            assert.isTrue(failed);
            assert.strictEqual(item._stats.systemVersion, mark);
            assert.strictEqual(item._source._stats.systemVersion, mark);
        });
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

    describe('Version0_39_0 sense migration', () => {
        const goggles = 'f7f74a85-bd3b-4a46-9c3b-80688c72ef51';

        it('gives known sense items their effect once', () => {
            const migrator = new Version0_39_0();
            const item: any = { type: 'equipment', name: 'Thermo', system: { technology: {}, importFlags: { sourceid: goggles } } };
            migrator.migrateItem(item);
            migrator.migrateItem(item);

            assert.lengthOf(item.effects, 1);
            assert.isTrue(item.effects[0].system.onlyForEquipped);
            assert.strictEqual(item.effects[0].system.changes[0].key, 'system.visibilityChecks.capabilities.physical.thermographic');
        });

        it('keeps prototype senses no item grants, from both storage shapes', () => {
            const migrator = new Version0_39_0();
            const listed: any = {
                type: 'character', system: {},
                items: [{ type: 'equipment', system: { importFlags: { sourceid: goggles } } }],
                prototypeToken: { detectionModes: [{ id: 'thermographic', enabled: true }, { id: 'lowlight', enabled: true }] },
            };
            const keyed: any = { type: 'character', system: {}, prototypeToken: { detectionModes: { thermographic: { enabled: true }, lowlight: { enabled: false } } } };
            migrator.migrateActor(listed);
            migrator.migrateActor(keyed);

            assert.deepEqual(listed.prototypeToken.flags.shadowrun5e.manualSenses, ['lowlight']);
            assert.deepEqual(keyed.prototypeToken.flags.shadowrun5e.manualSenses, ['thermographic']);
        });

        it('does not turn critters into magicians', () => {
            const critter: any = { type: 'character', system: { is_critter: true, special: 'magic', magic: {} }, items: [] };
            new Version0_39_0().migrateActor(critter);
            assert.notProperty(critter.system.magic, 'type');
        });
    });

    describe('Version0_39_0 perception target migration', () => {
        it('runs for actors last migrated to 0.38.2, but not for up-to-date ones', () => {
            const createSource = (systemVersion: string): any => ({
                name: 'Vision Migration',
                type: 'character',
                system: { visibilityChecks: { meat: { hasHeat: true } } },
                _stats: { systemVersion },
            });
            const outdated = createSource('0.38.2');
            const current = createSource(Migrator.migrationVersion);

            assert.isTrue(Migrator.migrate('Actor', outdated));
            assert.strictEqual(outdated.system.visibilityChecks.targets.physical.heatSignature, 'warm');
            assert.notProperty(outdated.system.visibilityChecks, 'meat');

            assert.isFalse(Migrator.migrate('Actor', current));
            assert.deepEqual(current.system.visibilityChecks, { meat: { hasHeat: true } });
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

    describe('Version0_38_2 IC defense migration', () => {
        const createIC = (name: string, opposed: object, data: object = {}): any => ({
            type: 'action', name, ...data,
            system: { action: { attribute: 'rating', attribute2: 'rating', opposed: { test: 'MatrixDefenseTest', attribute: '', attribute2: '', ...opposed } } },
        });
        const migrate = (item: any) => {
            const migrator = new Version0_38_2();
            if (migrator.handlesItem(item)) migrator.migrateItem(item);
            const { test, attribute, attribute2 } = item.system.action.opposed;
            return [test, attribute, attribute2];
        };
        const outdated = () => [
            [createIC('Acid', { test: '' }), 'willpower'],
            [createIC('Blaster', { attribute: 'intuition', attribute2: 'firewall' }), 'logic'],
            [createIC('Blue Goo', {}), 'logic'],
            [createIC('Crash', { attribute: 'logic', attribute2: 'firewall' }), 'intuition'],
            [createIC('Shocker', { attribute: 'initiation', attribute2: 'firewall' }), 'intuition'],
            // Imported with the name Chummer uses, or renamed after it was taken from the compendium.
            [createIC('Crash IC', { attribute: 'logic', attribute2: 'firewall' }), 'intuition'],
            [createIC('Absturz', { attribute: 'logic', attribute2: 'firewall' }, {
                _stats: { compendiumSource: 'Compendium.shadowrun5e.sr5e-ic-actions.Item.4mbZk7QT5X9irZK9' },
            }), 'intuition'],
        ] as const;

        it('corrects the defense of IC attacks taken from the compendium', () => {
            for (const [item, attribute] of outdated())
                assert.deepEqual(migrate(item), ['MatrixDefenseTest', attribute, 'firewall'], item.name);
        });

        it('gives the same IC attack when it runs twice', () => {
            for (const [item] of outdated()) {
                migrate(item);
                const once = foundry.utils.deepClone(item);
                migrate(item);
                assert.deepEqual(item, once, item.name);
            }
        });

        it('leaves other actions and changed defenses alone', () => {
            const changed = createIC('Crash', { attribute: 'willpower', attribute2: 'firewall' });
            assert.deepEqual(migrate(changed), ['MatrixDefenseTest', 'willpower', 'firewall']);

            const flicker = createIC('Flicker', { attribute: 'logic', attribute2: 'firewall' });
            assert.deepEqual(migrate(flicker), ['MatrixDefenseTest', 'logic', 'firewall']);

            const crash = createIC('Crash', { attribute: 'logic', attribute2: 'firewall' });
            crash.system.action.attribute = 'reaction';
            assert.deepEqual(migrate(crash), ['MatrixDefenseTest', 'logic', 'firewall']);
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

    describe('Version0_38_2 complex form skill migration', () => {
        it('threads complex forms imported with Compiling using Software', () => {
            const migrator = new Version0_38_2();
            const form = (skill: string): any => ({ type: 'complex_form', system: { action: { skill, attribute: 'resonance' } } });

            const imported = form('compiling');
            assert.isTrue(migrator.handlesItem(imported));
            migrator.migrateItem(imported);

            assert.strictEqual(imported.system.action.skill, 'software');
            assert.isFalse(migrator.handlesItem(imported));
            assert.isFalse(migrator.handlesItem(form('')));
            assert.isFalse(migrator.handlesItem({ type: 'action', system: { action: { skill: 'compiling' } } }));
        });
    });

    describe('Version0_38_2 spell resistance test migration', () => {
        const migrate = (type: string, category: string, test: string) => {
            const item: any = { type, system: { category, action: { opposed: { test } } } };
            const migrator = new Version0_38_2();
            if (migrator.handlesItem(item)) migrator.migrateItem(item);
            return item.system.action.opposed.test;
        };

        it('moves resisted spells and preparations to the spell resistance test', () => {
            for (const type of ['spell', 'preparation'])
                for (const category of ['manipulation', 'illusion', 'detection', 'health'])
                    assert.strictEqual(migrate(type, category, 'OpposedTest'), 'SpellResistTest', `${type} ${category}`);
        });

        it('leaves combat spells, chosen tests and other items alone', () => {
            assert.strictEqual(migrate('spell', 'combat', 'OpposedTest'), 'OpposedTest');
            assert.strictEqual(migrate('spell', 'illusion', 'PhysicalDefenseTest'), 'PhysicalDefenseTest');
            assert.strictEqual(migrate('complex_form', 'illusion', 'OpposedTest'), 'OpposedTest');
        });
    });

    describe('Version0_39_0 rigger interface modification migration', () => {
        const createModItem = (overrides: {
            name: string;
            modType?: string;
            sourceId?: string;
            importName?: string;
            flagRiggerInterface?: boolean;
        }) => ({
            _id: foundry.utils.randomID(16),
            _stats: { systemVersion: '0.38.0' },
            name: overrides.name,
            type: 'modification',
            effects: [],
            flags: overrides.flagRiggerInterface
                ? { shadowrun5e: { isRiggerInterface: true } }
                : {},
            system: {
                ...DataDefaults.baseSystemData('modification', {
                    type: (overrides.modType ?? 'vehicle') as any,
                    mod_vehicle: { is_rigger_interface: false },
                }),
                ...(overrides.sourceId || overrides.importName
                    ? {
                        importFlags: {
                            isFreshImport: false,
                            sourceid: overrides.sourceId ?? '',
                            category: '',
                            name: overrides.importName ?? '',
                        },
                    }
                    : {}),
            },
        });

        it('sets is_rigger_interface on 0.38.0 rigger interface modification items by sourceid, importFlags.name, English name, and flag', () => {
            const items = [
                createModItem({
                    name: 'Rigger-Interface',
                    modType: 'drone',
                    sourceId: '354bd92f-dafc-42a4-979c-e3631be6cf45',
                }),
                createModItem({
                    name: 'Interface de rigger',
                    importName: 'Rigger Adaptation (2050)',
                }),
                createModItem({ name: 'Rigger Interface' }),
                createModItem({ name: 'Flagged Mod', flagRiggerInterface: true }),
            ];

            for (const item of items) {
                assert.isTrue(new Version0_39_0().handlesItem(item));
                assert.isTrue(Migrator.migrate('Item', item));
                assert.isTrue(item.system.mod_vehicle.is_rigger_interface);
            }
        });

        it('links a vehicle to the driver it only has the bare id of', () => {
            const createVehicle = (driver: string): any => ({
                _id: foundry.utils.randomID(16),
                _stats: { systemVersion: '0.38.0' },
                name: 'Evo Falcon-EX',
                type: 'vehicle',
                items: [],
                effects: [],
                system: DataDefaults.baseSystemData('vehicle', { driver }),
            });

            const vehicle = createVehicle('IdOfTheRigger123');
            assert.isTrue(Migrator.migrate('Actor', vehicle));
            assert.equal(vehicle.system.driver, 'Actor.IdOfTheRigger123');

            for (const driver of ['Actor.IdOfTheRigger123', '']) {
                const unchanged = createVehicle(driver);
                Migrator.migrate('Actor', unchanged);
                assert.equal(unchanged.system.driver, driver);
            }
        });

        it('leaves non-rigger vehicle modification items untouched', () => {
            const armorMod = createModItem({
                name: 'Armor',
                modType: 'vehicle',
                sourceId: '00000000-0000-0000-0000-000000000000',
            });

            assert.isFalse(new Version0_39_0().handlesItem(armorMod));
            assert.isFalse(Migrator.migrate('Item', armorMod));
            assert.isFalse(armorMod.system.mod_vehicle.is_rigger_interface);
        });

        it('migrates embedded rigger interface modifications on 0.38.0 vehicle/drone actors without affecting other mods', () => {
            const riggerMod = createModItem({
                name: 'Rigger-Interface',
                modType: 'drone',
                sourceId: '354bd92f-dafc-42a4-979c-e3631be6cf45',
            });
            const armorMod = createModItem({ name: 'Armor', modType: 'vehicle' });
            const actor: any = {
                _id: foundry.utils.randomID(16),
                _stats: { systemVersion: '0.38.0' },
                name: 'MCT Fly-Spy',
                type: 'vehicle',
                items: [riggerMod, armorMod],
                effects: [],
                system: DataDefaults.baseSystemData('vehicle', { isDrone: true }),
            };

            assert.isTrue(Migrator.migrate('Actor', actor));
            assert.isTrue(riggerMod.system.mod_vehicle.is_rigger_interface);
            assert.isFalse(armorMod.system.mod_vehicle.is_rigger_interface);
        });
    });
};
