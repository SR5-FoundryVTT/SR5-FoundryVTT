import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { SR5TestFactory } from './utils';
import { HooksManager } from '@/module/hooks';
import { DataDefaults } from '@/module/data/DataDefaults';
import { FLAGS, SYSTEM_NAME } from '@/module/constants';
import { MatrixRebootFlow } from '@/module/flows/MatrixRebootFlow';
import { SR5TokenDocument } from '@/module/token/SR5TokenDocument';

/**
 * Chat cards, sidebar tabs, tours and token movement, as Foundry renders and calls them.
 */
export const shadowrunFoundryRendering = (context: QuenchBatchContext) => {
    const { describe, it, after, afterEach } = context;
    const assert: Chai.AssertStatic = context.assert;
    const factory = new SR5TestFactory();
    const restores: (() => void)[] = [];
    const renderTemplate = foundry.applications.handlebars.renderTemplate;

    /** Replace a property for the current test only. */
    const patch = (target: object, key: string, value: unknown) => {
        const own = Object.getOwnPropertyDescriptor(target, key);
        Object.defineProperty(target, key, { configurable: true, writable: true, value });
        restores.push(() => {
            if (own) Object.defineProperty(target, key, own);
            else delete target[key];
        });
    };

    const toElement = (html: string) => {
        const element = document.createElement('div');
        element.innerHTML = html;
        return element;
    };

    afterEach(() => {
        while (restores.length) restores.pop()!();
    });

    after(async () => { await factory.destroy(); });

    describe('chat cards', () => {
        for (const card of ['matrix-failed-attack-action', 'overwatch-convergence-message', 'reboot-device-message', 'test-effects-message']) {
            it(`links the portrait of ${card} to its token`, async () => {
                const html = await renderTemplate(`systems/shadowrun5e/dist/templates/chat/${card}.hbs`, {
                    speaker: { token: 'token-id' }, damage: DataDefaults.createData('damage'),
                });
                assert.equal(toElement(html).querySelector<HTMLElement>('.chat-select-link')?.dataset.tokenId, 'token-id');
            });
        }
    });
};
