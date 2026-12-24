import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { SR5BaseActorSheet } from '@/module/actor/sheets/SR5BaseActorSheet';
import { KarmaManager } from '@/module/apps/actor/KarmaManager';
import { SR5TestFactory } from './utils';

export const shadowrunSheets = (context: QuenchBatchContext) => {
    const { describe, it, after, afterEach } = context;
    const assert: Chai.AssertStatic = context.assert;
    const factory = new SR5TestFactory({ skipDefaultSkills: true });
    const rendered: { close: (options: { animate: boolean }) => Promise<unknown> }[] = [];

    const wait = async (ms: number) => new Promise(resolve => { setTimeout(resolve, ms); });

    /** Sheet actions save without anyone waiting for them. */
    const until = async (isDone: () => boolean) => {
        for (let tries = 0; tries < 40 && !isDone(); tries++) await wait(50);
    };

    const renderApp = async <T extends foundry.applications.api.ApplicationV2.Any>(app: T) => {
        await app.render({ force: true });
        rendered.push(app);
        return app;
    };

    const parse = (html: string) => {
        const element = document.createElement('div');
        element.innerHTML = html;
        return element;
    };

    const click = (app: foundry.applications.api.ApplicationV2.Any, selector: string) => {
        const element = app.element.querySelector<HTMLElement>(selector);
        assert.exists(element, selector);
        element!.click();
    };

    afterEach(async () => {
        if (!rendered.length) return;
        // The skill search of an actor sheet runs once more, 200 ms after the sheet was rendered.
        await wait(250);
        for (const app of rendered.splice(0)) await app.close({ animate: false });
    });

    after(async () => { await factory.destroy(); });

    describe('Karma manager', () => {
        const createManager = async () => {
            const actor = await factory.createActor({ type: 'character', system: { karma: { value: 3, max: 10 } } });
            return { actor, app: await renderApp(new KarmaManager(actor)) };
        };

        it('spends no more Karma than the character has', async () => {
            const { actor, app } = await createManager();

            click(app, '[data-action="reduceKarma"][data-amount="5"]');
            assert.strictEqual(app.karmaModifier, -3);
            click(app, '[data-action="submitChanges"]');
            await until(() => actor.system.karma.value !== 3);

            assert.strictEqual(actor.system.karma.value, 0);
            assert.strictEqual(actor.system.karma.max, 10, 'spending gives no career Karma');
        });

        it('limits a typed amount too', async () => {
            const { app } = await createManager();

            const input = app.element.querySelector<HTMLInputElement>('[name="incoming-karma"]')!;
            input.value = '-5';
            input.dispatchEvent(new Event('change'));

            assert.strictEqual(app.karmaModifier, -3);
        });

        it('adds gained Karma to the career total', async () => {
            const { actor, app } = await createManager();

            click(app, '[data-action="increaseKarma"][data-amount="5"]');
            click(app, '[data-action="submitChanges"]');
            await until(() => actor.system.karma.value !== 3);

            assert.strictEqual(actor.system.karma.value, 8);
            assert.strictEqual(actor.system.karma.max, 15);
        });
    });

    describe('Roll requests in texts', () => {
        it('link skills with more than one word', async () => {
            const html = parse(await foundry.applications.ux.TextEditor.implementation.enrichHTML(
                '@RollSkill[unarmed_combat 2] @Teamwork[first_aid] @RollSkill[perception 3] @RollAttribute[body]',
            ));
            const links = Array.from(html.querySelectorAll<HTMLElement>('.sr5-roll-request'));

            assert.deepEqual(links.map(({ dataset }) => [dataset.request, dataset.skill, dataset.threshold]), [
                ['RollSkill', 'unarmed_combat', '2'],
                ['Teamwork', 'first_aid', ''],
                ['RollSkill', 'perception', '3'],
                ['RollAttribute', 'body', ''],
            ]);
            assert.deepEqual(links.map(link => link.textContent!.trim()), [
                `${game.i18n.localize('SR5.Skill.UnarmedCombat')} 2`,
                game.i18n.localize('SR5.Skill.FirstAid'),
                `${game.i18n.localize('SR5.Skill.Perception')} 3`,
                game.i18n.localize('SR5.AttrBody'),
            ]);
        });
    });

    describe('Actor sheets', () => {
        it('reorder favorites the actor owns', async () => {
            const actor = await factory.createActor({ type: 'character' });
            await actor.createEmbeddedDocuments('Item', ['A', 'B', 'C'].map(name => ({ type: 'action', name })));
            const ids = ['A', 'B', 'C'].map(name => actor.items.getName(name)!.id!);
            await actor.update({ system: { favorites: ids } });
            const sheet = await renderApp(actor.sheet as SR5BaseActorSheet);

            const favorites = sheet.element.querySelectorAll<HTMLElement>('.favorite');
            const dataTransfer = new DataTransfer();
            favorites[0].dispatchEvent(new DragEvent('dragstart', { dataTransfer, bubbles: true }));
            favorites[2].dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true }));
            await until(() => actor.system.favorites[0] !== ids[0]);

            assert.deepEqual(actor.system.favorites, [ids[2], ids[1], ids[0]]);
        });

    });

};
