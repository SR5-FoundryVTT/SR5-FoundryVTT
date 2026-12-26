
import { SR5TestFactory } from './utils';
import { SR5Item } from '../module/item/SR5Item';
import { InventoryRenameApp } from '@/module/apps/actor/InventoryRenameApp';
import { QuenchBatchContext } from '@ethaks/fvtt-quench';

export const shadowrunInventoryFlow = (context: QuenchBatchContext) => {
    const factory = new SR5TestFactory();
    const { describe, it, after } = context;
    const assert: Chai.AssertStatic = context.assert;

    after(async () => { await factory.destroy(); });


    describe('InventoryFlow testing', () => {
        it('create a new inventory and know of its existance', async () => {
            const actor = await factory.createActor({ type: 'character' });

            await actor.inventory.create('test');

            assert.exists(actor.system.inventories['test']);
            assert.deepEqual(actor.system.inventories['test'], {
                name: 'test',
                type: '',
                label: 'test',
                itemIds: [],
                showAll: false,
            });

            assert.strictEqual(actor.inventory.exists('test'), true);
        });

        it('remove an inventory', async () => {
            const inventoriesData = { test: { name: 'test', label: 'test', itemIds: [] } };
            const actor = await factory.createActor({ type: 'character', system: { inventories: inventoriesData } });

            await actor.inventory.remove('test');

            assert.notExists(actor.system.inventories['test']);
        });

        it('add and remove an item to and from an inventory', async () => {
            const inventoriesData = { test: { name: 'test', label: 'test', itemIds: [] } };
            const actor = await factory.createActor({ type: 'character', system: { inventories: inventoriesData } });
            const item = await actor.createEmbeddedDocuments('Item', [{ type: 'weapon', name: 'Test Weapon' }]) as SR5Item<'weapon'>[];

            await actor.inventory.addItems('test', item);
            const itemIds = item.map((item) => item.id);

            // FVTT types currently do not support the `TypedObjectField` type, so we need to cast it.
            assert.deepEqual(actor.system.inventories.test.itemIds, itemIds);

            await actor.inventory.removeItem(item[0]);
            assert.deepEqual(actor.system.inventories.test.itemIds, []);
        });

        it('rename an existing inventory', async () => {
            const inventoriesData = { test: { name: 'test', label: 'test', itemIds: ['notAnItemId'] } };
            const actor = await factory.createActor({ type: 'character', system: { inventories: inventoriesData } });

            const before = 'test';
            const after = 'betterTest';
            await actor.inventory.rename(before, after);

            assert.notExists(actor.system.inventories[before]);
            assert.exists(actor.system.inventories[after]);
            assert.deepEqual(actor.system.inventories[after], {
                name: after,
                label: after,
                type: '',
                itemIds: ['notAnItemId'],
                showAll: false,
            });
        });

        it('create and rename an inventory including prohibited foundry chars', async () => {
            const actor = await factory.createActor({ type: 'character' });

            await actor.inventory.create('Test.');

            assert.exists(actor.system.inventories['Test']);
            assert.notExists(actor.system.inventories['Test']['']);
            assert.deepEqual(actor.system.inventories['Test'], {
                name: 'Test',
                type: '',
                label: 'Test',
                itemIds: [],
                showAll: false,
            });

            await actor.inventory.rename('Test', 'Test.');
            assert.exists(actor.system.inventories['Test']);
            assert.notExists(actor.system.inventories['Test']['']);
            assert.deepEqual(actor.system.inventories['Test'], {
                name: 'Test',
                type: '',
                label: 'Test',
                itemIds: [],
                showAll: false,
            });

            await actor.inventory.remove('Test');
            assert.notExists(actor.system.inventories['Test']);
            await actor.inventory.create('-=Fisch.');
            assert.exists(actor.system.inventories['Fisch']);
            assert.deepEqual(actor.system.inventories['Fisch'], {
                name: 'Fisch',
                type: '',
                label: 'Fisch',
                itemIds: [],
                showAll: false,
            });
        });
    });

    describe('Inventory names', () => {
        it('lose every dot, not only the first', async () => {
            const actor = await factory.createActor({ type: 'character' });

            const name = await actor.inventory.create('St. John Jr.');

            assert.strictEqual(name, 'St John Jr');
            assert.exists(actor.system.inventories['St John Jr']);
        });

        it('are not replaced by renaming another inventory to the same name with a dot', async () => {
            const actor = await factory.createActor({ type: 'character' });
            await actor.inventory.create('Van');
            await actor.inventory.create('Car');

            assert.isUndefined(await actor.inventory.rename('Car', 'V.an'));
            assert.exists(actor.system.inventories['Car']);
            assert.exists(actor.system.inventories['Van']);

            assert.strictEqual(await actor.inventory.rename('Car', 'CAR'), 'CAR');
        });
    });

    describe('Inventory rename dialog', () => {
        const submit = async (actor: any, inventory: string, mode: 'edit' | 'create', name: string) => {
            const app = new InventoryRenameApp(actor, inventory, mode);
            await app.render({ force: true });
            const input = app.element.querySelector<HTMLInputElement>('[name="inventory-name"]')!;
            input.value = name;
            input.dispatchEvent(new Event('change'));
            await (app.options.actions.submitChanges as (this: InventoryRenameApp) => Promise<void>).call(app);
            return app;
        };
        const selected = (actor: any) => (actor.sheet as { selectedInventory?: string }).selectedInventory;

        it('selects the inventory under its saved name', async () => {
            const actor = await factory.createActor({ type: 'character' });

            await submit(actor, '', 'create', 'St. John Jr.');

            assert.strictEqual(selected(actor), 'St John Jr');
        });

        it('stays open when the saved name is taken', async () => {
            const actor = await factory.createActor({ type: 'character' });
            await actor.inventory.create('Van');
            await actor.inventory.create('Car');
            const before = selected(actor);

            const app = await submit(actor, 'Car', 'edit', 'V.an');

            assert.isTrue(app.rendered);
            assert.strictEqual(selected(actor), before);
            await app.close();
        });
    });
};
