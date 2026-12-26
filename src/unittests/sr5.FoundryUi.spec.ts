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
};
