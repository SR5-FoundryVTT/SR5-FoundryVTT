import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { SR5TestFactory } from './utils';
import { GmOnlyMessageContentFlow } from '@/module/actor/flows/GmOnlyMessageContentFlow';
import { CompendiumBrowser } from '@/module/apps/compendiumBrowser/CompendiumBrowser';
import { TestCreator } from '@/module/tests/TestCreator';

/**
 * How the system fits into the parts of the interface Foundry provides: chat log, sheets, tokens and compendiums.
 */
export const shadowrunFoundryUi = (context: QuenchBatchContext) => {
    const { describe, it, after, afterEach } = context;
    const assert: Chai.AssertStatic = context.assert;
    const factory = new SR5TestFactory();
    const restores: (() => void)[] = [];

    /** Replace a property for the current test only. */
    const patch = (target: object, key: string, descriptor: PropertyDescriptor) => {
        const own = Object.getOwnPropertyDescriptor(target, key);
        Object.defineProperty(target, key, { configurable: true, ...descriptor });
        restores.push(() => {
            if (own) Object.defineProperty(target, key, own);
            else delete target[key];
        });
    };

    const waitUntil = async (condition: () => boolean, timeout = 3000) => {
        const started = Date.now();
        while (!condition() && Date.now() - started < timeout) {
            await new Promise(resolve => setTimeout(resolve, 20));
        }
    };

    afterEach(() => {
        while (restores.length) restores.pop()!();
    });

    after(async () => { await factory.destroy(); });

    describe('chat log', () => {
        const revealTestCard = async (isAtBottom: boolean) => {
            let scrolled = 0;
            patch(ui.chat, 'isAtBottom', { get: () => isAtBottom });
            patch(ui.chat, 'scrollBottom', { value: async () => { scrolled++; } });
            patch(TestCreator, 'getTestDataFromMessage', { value: () => ({ data: { sourceActorUuid: '' } }) });

            const card = document.createElement('div');
            card.innerHTML = '<span class="gm-only-content">secret</span>';
            await GmOnlyMessageContentFlow.showGmOnlyContent({ id: 'message' } as ChatMessage, card);

            assert.isNull(card.querySelector('.gm-only-content'), 'the content is revealed');
            return scrolled;
        };

        it('keeps the reading position when a test card is rendered', async () => {
            assert.equal(await revealTestCard(false), 0);
        });

        it('stays at the bottom when a test card is rendered', async () => {
            assert.equal(await revealTestCard(true), 1);
        });
    });

    describe('sheets that can not be edited', () => {
        it('let items be dragged out but nothing dropped in', async () => {
            const actor = await factory.createActor({ type: 'character' });
            await actor.createEmbeddedDocuments('Item', [{ type: 'equipment', name: 'Rope' }]);
            const sheet = actor.sheet as any;
            patch(sheet, 'isEditable', { get: () => false });

            await sheet.render({ force: true });
            try {
                const rows = [...sheet.element.querySelectorAll('.draggable[data-item-id]')] as HTMLElement[];
                assert.isNotEmpty(rows);
                assert.isTrue(rows.every(row => row.draggable && !!row.ondragstart));
                assert.isFalse(sheet._canDragDrop());
            } finally {
                // The skill filter runs delayed after a render and needs the sheet to be open.
                await new Promise(resolve => setTimeout(resolve, 400));
                await sheet.close();
            }
        });
    });

    describe('effect icons', () => {
        it('covers every status', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const statuses = CONFIG.statusEffects.filter(status => status.id !== 'dead').map(status => status.id);
            const effects = await Promise.all(statuses.map(async id => ActiveEffect.implementation.fromStatusEffect(id)));
            await actor.createEmbeddedDocuments('ActiveEffect', effects.map(effect => effect!.toObject()) as any);

            const shown = new Set(actor.appliedEffects.flatMap(effect => [...effect.statuses]));
            assert.deepEqual(statuses.filter(id => !shown.has(id)), []);
        });

        it('covers effects on tests from items, without disabled ones and those meant for a target', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const effect = (name: string, applyTo: string, disabled = false) => ({
                name, disabled, duration: { value: 1, units: 'rounds' }, system: { targets: [{ id: 'a', applyTo }] },
            });
            await actor.createEmbeddedDocuments('Item', [{
                type: 'equipment',
                name: 'Drug',
                effects: [effect('tests', 'test_all'), effect('off', 'test_all', true), effect('target', 'targeted_actor')],
            }] as any);

            assert.deepEqual(actor.appliedEffects.map(e => e.name), ['tests']);
            assert.deepEqual(actor.temporaryEffects.map(e => e.name), ['tests']);
        });
    });

    describe('compendium browser', () => {
        const entry = (name: string) => ({
            name, uuid: name, type: 'weapon', sourcePack: game.packs.contents[0].collection, score: 0,
        });
        const names = (browser: any) => browser.scrollState.entries.map(e => e.name);
        const text = (browser: any) => browser.element.querySelector('.compendium-list').textContent as string;
        const type = (browser: any, query: string) => browser._onSearch(new Event('input'), { value: query });

        const withBrowser = async (test: (browser: any) => Promise<void>) => {
            const browser = new CompendiumBrowser() as any;
            await browser.render({ force: true });
            try {
                await test(browser);
            } finally {
                await browser.close();
            }
        };

        it('shows the results of a search made while an earlier one is loading', async () => {
            const searches: { query: string; finish: () => void }[] = [];
            patch(CompendiumBrowser, 'search', {
                value: async (_type: string, { queryName }: { queryName: string }) => new Promise(resolve => {
                    searches.push({ query: queryName, finish: () => resolve([entry(queryName || 'everything')]) });
                }),
            });

            await withBrowser(async browser => {
                await waitUntil(() => searches.length === 1);
                type(browser, 'ares');
                await waitUntil(() => searches.length === 2);
                assert.deepEqual(searches.map(s => s.query), ['', 'ares']);

                // The first one answers last.
                searches[1].finish();
                await waitUntil(() => text(browser).includes('ares'));
                searches[0].finish();
                await new Promise(resolve => setTimeout(resolve, 50));

                assert.deepEqual(names(browser), ['ares']);
                assert.include(text(browser), 'ares');
                assert.notInclude(text(browser), 'everything');
            });
        });

        it('searches again after a search that failed', async () => {
            let fail = true;
            patch(CompendiumBrowser, 'search', {
                value: async () => {
                    if (fail) throw new Error('Quench: pack failed');
                    return [entry('ares')];
                },
            });

            await withBrowser(async browser => {
                // The failure itself is reported to the console, here it only has to be harmless.
                fail = false;
                type(browser, 'ares');
                await waitUntil(() => names(browser).length > 0);
                assert.deepEqual(names(browser), ['ares']);
            });
        });

        it('lists the other packs when one fails to load', async () => {
            const [broken, ...others] = game.packs.filter(pack => pack.metadata.type === 'Item' && pack.visible);
            patch(broken, 'getIndex', { value: async () => { throw new Error('Quench: pack failed'); } });

            const packs = [broken, others[0]].map(pack => pack.collection);
            const found = await CompendiumBrowser.search('Item', { packs });
            const other = await others[0].getIndex();

            assert.equal(found.length, other.size);
        });

        it('says so when nothing was found', async () => {
            patch(CompendiumBrowser, 'search', { value: async () => [] });

            await withBrowser(async browser => {
                const message = () => browser.element.querySelector('.compendium-list .no-results') as HTMLElement | null;
                await waitUntil(() => message()?.hidden === false);
                await new Promise(resolve => setTimeout(resolve, 50));
                assert.isFalse(message()?.hidden);
            });
        });
    });
};
