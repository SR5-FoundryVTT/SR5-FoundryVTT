import { QuenchBatchContext } from '@ethaks/fvtt-quench';

import { createItemMacro } from '@/module/macros';
import { SR5TestFactory } from './utils';

export const shadowrunMacros = (context: QuenchBatchContext) => {
    const factory = new SR5TestFactory({ skipDefaultSkills: true });
    const { describe, it, before, after, afterEach } = context;
    const assert: Chai.AssertStatic = context.assert;

    const SLOT = 50;
    let previousSlotMacro: string | undefined;
    let existingMacros = new Set<string>();

    before(() => {
        previousSlotMacro = game.user.hotbar[SLOT];
    });

    afterEach(async () => {
        const created = game.macros.contents.filter(macro => !existingMacros.has(macro.id)).map(macro => macro.id);
        await Macro.deleteDocuments(created);
    });

    after(async () => {
        const previous = previousSlotMacro ? game.macros.get(previousSlotMacro) : null;
        await assignSlot(previous ?? null);
        await factory.destroy();
    });

    // Foundry clears the slot for null, which the types leave out.
    const assignSlot = (macro: Macro | null) => game.user.assignHotbarMacro(macro as Parameters<typeof game.user.assignHotbarMacro>[0], SLOT);

    /** Remember the world's macros, so only those made by a test are removed again. */
    const startTest = async () => {
        existingMacros = new Set(game.macros.contents.map(macro => macro.id));
        await assignSlot(null);
    };

    const dropItem = async (item: Item.Stored) => {
        await createItemMacro({ type: 'Item', uuid: item.uuid }, SLOT);
        return game.macros.get(game.user.hotbar[SLOT] ?? '');
    };

    const createOwnedItem = async (name: string, type: 'skill' | 'equipment') => {
        const actor = await factory.createActor({ type: 'character' });
        const system = type === 'skill' ? { type: 'skill', skill: { category: 'active' } } : {};
        const [item] = await actor.createEmbeddedDocuments('Item', [{ type, name, system }]) as Item.Stored[];
        return item;
    };

    for (const type of ['equipment', 'skill'] as const) {
        describe(`Hotbar macro for a ${type} item`, () => {
            it('assigns an existing macro of the user again', async () => {
                await startTest();
                const item = await createOwnedItem(`#QUENCH ${type} again`, type);

                const first = await dropItem(item);
                await assignSlot(null);
                const second = await dropItem(item);

                assert.exists(first);
                assert.strictEqual(second?.id, first?.id);
            });

            it("creates a new macro instead of reusing another player's", async () => {
                await startTest();
                const item = await createOwnedItem(`#QUENCH ${type} foreign`, type);

                const foreign = await dropItem(item);
                assert.exists(foreign);
                // A GM can run every macro, so stand in for a player who can't run this one.
                Object.defineProperty(foreign, 'canExecute', { get: () => false, configurable: true });
                await assignSlot(null);
                const own = await dropItem(item);

                assert.exists(own);
                assert.notStrictEqual(own?.id, foreign?.id);
            });
        });

        describe(`Hotbar macro for a ${type} item with a quote in its name`, () => {
            it('runs with the exact name', async () => {
                await startTest();
                const name = `#QUENCH "${type}" \\ quoted`;
                const item = await createOwnedItem(name, type);
                const macro = await dropItem(item);
                assert.exists(macro);

                const system = game.shadowrun5e as unknown as Record<string, unknown>;
                const method = type === 'skill' ? 'rollSkillMacro' : 'rollItemMacro';
                const original = system[method];
                let received: string | undefined;
                system[method] = (value: string) => { received = value; };
                try {
                    await macro?.execute();
                } finally {
                    system[method] = original;
                }

                assert.strictEqual(received, name);
            });
        });
    }
};
