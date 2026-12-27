import { SR5TestFactory } from "./utils";
import { SINFlow } from "@/module/item/flows/SINFlow";
import { QuenchBatchContext } from "@ethaks/fvtt-quench";
import type { SR5ItemSheet } from "@/module/item/SR5ItemSheet";

export const shadowrunSR5Item = (context: QuenchBatchContext) => {
    const factory = new SR5TestFactory();
    const { describe, it, after } = context;
    const assert: Chai.AssertStatic = context.assert;
    type ItemSheetFixture = Pick<SR5ItemSheet, 'render' | 'element' | 'submit' | 'close'> & { _mode: 'play' | 'edit' };

    after(async () => { await factory.destroy(); });

    describe('SR5Items', () => {
        it('edits and saves Matrix action marks and owner from Details', async () => {
            const item = await factory.createItem({ type: 'action', system: { action: { categories: ['matrix'] } } });
            const sheet = item.sheet as unknown as ItemSheetFixture;
            sheet._mode = 'edit';
            await sheet.render({ force: true });

            const marks = sheet.element.querySelector('[name="system.action.category.matrix.marks"]') as HTMLInputElement | null;
            const owner = sheet.element.querySelector('[name="system.action.category.matrix.owner"]') as HTMLInputElement | null;
            assert.isNotNull(marks);
            assert.isNotNull(owner);
            marks.value = '2';
            owner.checked = true;
            await sheet.submit();
            await sheet.close();

            await sheet.render({ force: true });
            assert.strictEqual(item.system.action.category.matrix.marks, 2);
            assert.isTrue(item.system.action.category.matrix.owner);
            assert.strictEqual(sheet.element.querySelector<HTMLInputElement>('[name="system.action.category.matrix.marks"]')?.value, '2');
            await sheet.close();

            const ordinary = await factory.createItem({ type: 'action' });
            const ordinarySheet = ordinary.sheet as unknown as ItemSheetFixture;
            ordinarySheet._mode = 'edit';
            await ordinarySheet.render({ force: true });
            assert.isNull(ordinarySheet.element.querySelector('[name="system.action.category.matrix.marks"]'));
            await ordinarySheet.close();
        });

        it('create a naked item of any type', async () => {
            const item = await factory.createItem({type: 'action'});

            // Check basic foundry data integrity
            assert.notStrictEqual(item.id, '');
            assert.notStrictEqual(item.id, undefined);
            assert.notStrictEqual(item.id, null);

            // Check foundry item collection integrity
            const itemFromCollection = game.items.get(item.id);
            assert.notStrictEqual(itemFromCollection, null);
            assert.strictEqual(item.id, itemFromCollection?.id);
        });

        it('embedd a ammo into a weapon and not the global item collection', async () => {
            const weapon = await factory.createItem({type: 'weapon', system: {category: 'range'}});
            const ammo = await factory.createItem({type: 'ammo'});

            await weapon.createNestedItem(ammo.toObject());

            const embeddedItemDatas = weapon.getNestedItems();
            assert.isNotEmpty(embeddedItemDatas);
            assert.lengthOf(embeddedItemDatas, 1);

            const embeddedAmmoData = embeddedItemDatas[0];
            assert.strictEqual(embeddedAmmoData.type, ammo.type);

            // An embedded item should NOT appear in the items collection.
            const embeddedAmmoInCollection = game.items?.get(embeddedAmmoData._id!);
            assert.strictEqual(embeddedAmmoInCollection, undefined);
        });

        describe('Testing related data injection', () => {
            it('Correctly injects tests on creation, not only on update', async () => {
                // Regression guard: the document is built from a clone of the creation data before
                // _preCreate runs, so the injection has to reach the document's own source.
                const item = await factory.createItem({
                    type: 'spell',
                    system: { category: 'combat', combat: { type: 'indirect' } }
                });

                assert.equal(item.system.action.test, 'SpellCastingTest');
                assert.equal(item.system.action.followed.test, 'DrainTest');
                assert.equal(item.system.action.opposed.test, 'PhysicalDefenseTest');
                assert.equal(item.system.action.opposed.resist.test, 'PhysicalResistTest');
            });
            it('Correctly adds defense tests without resist tests to direct combat spells', async () => {
                const item = await factory.createItem({type: 'spell'});

                await item.update({ system: { category: 'combat', combat: { type: 'direct' } } });
                assert.equal(item.system.action.test, 'SpellCastingTest');
                assert.equal(item.system.action.followed.test, 'DrainTest');
                assert.equal(item.system.action.opposed.test, 'CombatSpellDefenseTest');
                assert.equal(item.system.action.opposed.resist.test, '');
            });
            it('Correctly adds default opposed tests to detection spells', async () => {
                const item = await factory.createItem({type: 'spell'});

                await item.update({ system: { category: 'detection' } });
                assert.equal(item.system.action.test, 'SpellCastingTest');
                assert.equal(item.system.action.followed.test, 'DrainTest');
                assert.equal(item.system.action.opposed.test, 'SpellResistTest');
                assert.equal(item.system.action.opposed.resist.test, '');
            });
            it('Correctly keeps resist tests for indirect combat spells', async () => {
                const item = await factory.createItem({type: 'spell'});

                await item.update({ system: { category: 'combat', combat: { type: 'indirect' } } });
                assert.equal(item.system.action.test, 'SpellCastingTest');
                assert.equal(item.system.action.followed.test, 'DrainTest');
                assert.equal(item.system.action.opposed.test, 'PhysicalDefenseTest');
                assert.equal(item.system.action.opposed.resist.test, 'PhysicalResistTest');
            });
            it('Correctly add default tests to melee weapons', async () => {
                const item = await factory.createItem({type: 'weapon'});

                await item.update({ system: { category: 'melee' } });
                assert.equal(item.system.action.test, 'MeleeAttackTest');
                assert.equal(item.system.action.followed.test, '');
                assert.equal(item.system.action.opposed.test, 'PhysicalDefenseTest');
                assert.equal(item.system.action.opposed.resist.test, 'PhysicalResistTest');
            });
            it('Correctly add default tests to range weapons', async () => {
                const item = await factory.createItem({ type: 'weapon' });

                await item.update({ system: { category: 'range' } });
                assert.equal(item.system.action.test, 'RangedAttackTest');
                assert.equal(item.system.action.followed.test, '');
                assert.equal(item.system.action.opposed.test, 'PhysicalDefenseTest');
                assert.equal(item.system.action.opposed.resist.test, 'PhysicalResistTest');
            });
            it('Correctly add defense tests to complex forms', async () => {
                const item = await factory.createItem({ type: 'complex_form' });

                assert.equal(item.system.action.test, 'ComplexFormTest');
                assert.equal(item.system.action.followed.test, 'FadeTest');
                assert.equal(item.system.action.opposed.test, 'OpposedTest');
                assert.equal(item.system.action.opposed.resist.test, '');
            });
            it('Correctly alter default test for weapon category changes', async () => {
                const item = await factory.createItem({  type: 'weapon' });

                await item.update({ system: { category: 'range' } });
                assert.equal(item.system.action.test, 'RangedAttackTest');
                assert.equal(item.system.action.followed.test, '');
                assert.equal(item.system.action.opposed.test, 'PhysicalDefenseTest');
                assert.equal(item.system.action.opposed.resist.test, 'PhysicalResistTest');

                await item.update({ system: { category: '' } });
                assert.equal(item.system.action.test, '');
                assert.equal(item.system.action.followed.test, '');
                assert.equal(item.system.action.opposed.test, 'PhysicalDefenseTest');
                assert.equal(item.system.action.opposed.resist.test, 'PhysicalResistTest');
            });
            it('Correctly stop injection when mergeOptions recursive or diff are set to false', async () => {
                /**
                 * Foundry sometimes updates document data by replacing foundry data segements fully:
                 * recusrive: true and sometimes diff: true
                 * 
                 * In that case, injecting ANYthing into systemdata will replace ALL of system data
                 * with what is meant to be injected.
                 * 
                 * This is testing UpdateActionFlow.injectActionTestsIntoChangeData which is connected to some 
                 * document lifecycle methods.
                 */
                const item = await factory.createItem({ type: 'complex_form'});
                // Should not inject.
                await item.update({'name': 'Test'}, {recursive: false});
                assert.equal(item.system.action.skill, ''); // Check if system data still exists
                await item.update({'name': 'Test2'}, {diff: false});
                assert.equal(item.system.action.skill, ''); // Check if system data still exists
                await item.update({'name': 'Test'}, {recursive: true});
                assert.equal(item.system.action.skill, ''); // Check if system data still exists
            });
        });
    });

    describe('Editing a spell sheet', () => {
        /** The sheet submits every field on each change, not only the edited one. */
        const submit = async (item: any, change: Record<string, unknown>) => {
            const system = foundry.utils.mergeObject(item.toObject().system, change, { inplace: false });
            await item.update({ system });
        };

        it('keeps the chosen skill, attribute and opposed test', async () => {
            const item = await factory.createItem({ type: 'spell', system: { category: 'combat', combat: { type: 'direct' } } });
            // One field per submit, as on the sheet.
            await submit(item, { action: { skill: 'ritual_spellcasting' } });
            await submit(item, { action: { attribute: 'logic' } });
            await submit(item, { action: { attribute2: 'body' } });
            await submit(item, { action: { opposed: { test: 'OpposedTest' } } });
            await submit(item, { drain: 2 });

            assert.strictEqual(item.system.action!.skill, 'ritual_spellcasting');
            assert.strictEqual(item.system.action!.attribute, 'logic');
            assert.strictEqual(item.system.action!.attribute2, 'body');
            assert.strictEqual(item.system.action!.opposed.test, 'OpposedTest');
        });

        it('still reconfigures the tests when the category or alchemical flag changes', async () => {
            const item = await factory.createItem({ type: 'spell', system: { category: 'combat', combat: { type: 'direct' } } });

            await submit(item, { category: 'detection' });
            assert.notStrictEqual(item.system.action!.opposed.test, 'CombatSpellDefenseTest');

            await submit(item, { alchemical: true });
            assert.strictEqual(item.system.action!.skill, 'alchemy');
        });
    });

    describe('SIN with a deleted network', () => {
        it('still opens its sheet', async () => {
            const grid = await factory.createItem({ type: 'grid' });
            const host = await factory.createItem({ type: 'host' });
            const sin = await factory.createItem({ type: 'sin', system: { networks: [host.uuid, grid.uuid] } });
            await host.delete();
            factory.items.splice(factory.items.indexOf(host), 1);

            assert.deepEqual((await SINFlow.getNetworks(sin)).map(network => network.uuid), [grid.uuid]);

            const sheet = sin.sheet as unknown as ItemSheetFixture;
            await sheet.render({ force: true });
            assert.exists(sheet.element);
            await sheet.close();
        });
    });
};
