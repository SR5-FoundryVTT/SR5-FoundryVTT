import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { SR5Actor } from '@/module/actor/SR5Actor';
import { SR5BaseActorSheet } from '@/module/actor/sheets/SR5BaseActorSheet';
import { SR5MatrixActorSheet } from '@/module/actor/sheets/SR5MatrixActorSheet';
import { AutosoftConfigManager } from '@/module/apps/actor/AutosoftConfigManager';
import { InventoryRenameApp } from '@/module/apps/actor/InventoryRenameApp';
import { KarmaManager } from '@/module/apps/actor/KarmaManager';
import { NuyenManager } from '@/module/apps/actor/NuyenManager';
import { ReputationManager } from '@/module/apps/actor/ReputationManager';
import { TestDialog } from '@/module/apps/dialogs/TestDialog';
import { NetworkManager } from '@/module/apps/NetworkManager';
import { SR5 } from '@/module/config';
import { FLAGS } from '@/module/constants';
import { SR5ActiveEffect } from '@/module/effect/SR5ActiveEffect';
import { SheetFlow } from '@/module/flows/SheetFlow';
import { Helpers } from '@/module/helpers';
import { SR5Item } from '@/module/item/SR5Item';
import { SR5ItemSheet } from '@/module/item/SR5ItemSheet';
import { SuccessTest } from '@/module/tests/SuccessTest';
import { TestCreator } from '@/module/tests/TestCreator';
import { JournalEnrichers } from '@/module/journal/enricher';
import { SR5TestFactory } from './utils';

const { renderTemplate } = foundry.applications.handlebars;

type AppClass = { DEFAULT_OPTIONS?: { actions?: object } };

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

    describe('Roll requests in journals', () => {
        it('post one request per click, also after rendering the page again', async () => {
            const journal = await JournalEntry.implementation.create({
                name: '#QUENCH', pages: [{ name: 'Page', type: 'text', text: { content: '<p>@RollSkill[perception 3]</p>' } }],
            });
            const requests: string[] = [];
            const createChatMessage = JournalEnrichers.createChatMessage.bind(JournalEnrichers);
            JournalEnrichers.createChatMessage = (data: { rollEntity: string }) => {
                requests.push(data.rollEntity);
                return Promise.resolve();
            };
            try {
                const sheet = await renderApp(journal!.sheet as foundry.applications.api.ApplicationV2.Any);
                await until(() => !!sheet.element.querySelector('.sr5-roll-request'));
                await sheet.render({ force: true });
                await until(() => !!sheet.element.querySelector('.sr5-roll-request'));
                click(sheet, '.sr5-roll-request');
                assert.deepEqual(requests, ['perception']);
            } finally {
                JournalEnrichers.createChatMessage = createChatMessage;
                await journal!.delete();
            }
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

        it('add and remove services of a spirit', async () => {
            const actor = await factory.createActor({ type: 'spirit', system: { services: 1 } });
            const sheet = await renderApp(actor.sheet as SR5BaseActorSheet);

            click(sheet, '[data-action="addOneService"]');
            await until(() => actor.system.services === 2);
            assert.strictEqual(actor.system.services, 2);

            await actor.update({ system: { services: 0 } });
            click(sheet, '[data-action="removeOneService"]');
            await wait(200);
            assert.strictEqual(actor.system.services, 0, 'a spirit owes no negative number of services');
        });

        it('collapse and expand all inventory sections', async () => {
            const actor = await factory.createActor({ type: 'character' });
            await actor.createEmbeddedDocuments('Item', [{ type: 'equipment', name: 'Rope' }]);
            const itemId = actor.items.getName('Rope')!.id;
            const sheet = await renderApp(actor.sheet as SR5BaseActorSheet);
            const isListed = () => !!sheet.element.querySelector(`[data-tab="inventory"] [data-item-id="${itemId}"]`);
            assert.isTrue(isListed());

            click(sheet, '[data-action="collapseAllInventories"]');
            await until(() => !isListed());
            assert.isFalse(isListed());

            click(sheet, '[data-action="expandAllInventories"]');
            await until(isListed);
            assert.isTrue(isListed());
        });

        it('stop listening for combatants once closed', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const count = () => (Hooks.events.createCombatant?.length ?? 0) + (Hooks.events.deleteCombatant?.length ?? 0);
            const before = count();

            const sheet = await renderApp(actor.sheet as SR5BaseActorSheet);
            assert.strictEqual(count(), before + 2);
            await sheet.render();
            assert.strictEqual(count(), before + 2, 'rendering again adds none');

            await wait(250);
            await sheet.close({ animate: false });
            assert.strictEqual(count(), before);

            await sheet.render({ force: true });
            assert.strictEqual(count(), before + 2, 'a sheet opened again listens again');
        });

        it('explain the Karma of a character', async () => {
            const actor = await factory.createActor({ type: 'character', system: { karma: { value: 3, max: 10 } } });
            const sheet = await renderApp(actor.sheet as SR5BaseActorSheet);

            const karma = sheet.element.querySelector('[data-action="openKarmaManager"]')!.parentElement!;
            assert.deepEqual(Array.from(karma.querySelectorAll('span'), span => span.dataset.tooltip), [
                game.i18n.localize('SR5.Character.FIELDS.karma.value.hint'),
                game.i18n.localize('SR5.Character.FIELDS.karma.max.hint'),
            ]);
        });
    });

    describe('Matrix sheet parts', () => {
        it('name the persona or say that no device is active', async () => {
            const mundane = await factory.createActor({ type: 'character' });
            const technomancer = await factory.createActor({
                type: 'character', system: { special: 'resonance', attributes: { resonance: { base: 4 } } },
            });

            const header = async (actor: SR5Actor) => {
                const sheet = await renderApp(actor.sheet as SR5BaseActorSheet);
                return sheet.element.querySelector('[data-tab="matrix"] .list-item-header')!.textContent;
            };
            assert.include(await header(mundane), game.i18n.localize('SR5.Labels.ActorSheet.NoActiveDevice'));
            assert.include(await header(technomancer), game.i18n.localize('SR5.LivingPersona'));
        });
    });

    describe('Item sheets', () => {
        it('hide the details of a host from limited viewers', async () => {
            const host = new SR5Item<'host'>({ type: 'host', name: '#QUENCH Host', system: { rating: 7 } });
            const footer = async (isLimited: boolean) => parse(await renderTemplate(
                SheetFlow.templateBase('item/footer'),
                { item: host, system: host.system, systemFields: host.system.schema.fields, config: SR5, isLimited },
            )).textContent;

            assert.include(await footer(false), game.i18n.localize('SR5.Rating'));
            assert.strictEqual((await footer(true)).trim(), '');
        });

        it('count the devices of a network without a limit', async () => {
            const grid = await factory.createItem({ type: 'grid' });
            const commlink = await factory.createItem({ type: 'device', system: { technology: { rating: 2 } } });
            const counter = async (item: SR5Item) =>
                ((await (item.sheet as SR5ItemSheet)._prepareContext({ isFirstRender: true } as never)) as unknown as { pan_counter: string }).pan_counter;

            assert.strictEqual(await counter(grid), '(0)');
            assert.strictEqual(await counter(commlink), '(0/6)');
        });

        it('remove all networks of a SIN', async () => {
            const grid = await factory.createItem({ type: 'grid', name: '#QUENCH Grid' });
            const sin = await factory.createItem({ type: 'sin', system: { networks: [grid.uuid] } });
            const sheet = await renderApp(sin.sheet as SR5ItemSheet);
            await sheet.render({ mode: 'edit' } as never);

            const confirmDeletion = Helpers.confirmDeletion.bind(Helpers);
            Helpers.confirmDeletion = () => Promise.resolve(true);
            try {
                click(sheet, '[data-action="removeAllNetworks"]');
                await until(() => sin.system.networks.length === 0);
            } finally {
                Helpers.confirmDeletion = confirmDeletion;
            }

            assert.deepEqual(sin.system.networks, []);
        });

        it('name the ranges of a thrown weapon', async () => {
            const weapon = await factory.createItem({ type: 'weapon', system: { category: 'thrown' } });
            const sheet = await renderApp(weapon.sheet as SR5ItemSheet);

            const row = sheet.element.querySelector('[name="system.thrown.ranges.short"]')!.closest('.list-item')!;
            assert.strictEqual(row.querySelector('label')!.textContent, game.i18n.localize('SR5.Weapon.Range.Ranges'));
        });

        it('explain the cost of an item', async () => {
            const gear = await factory.createItem({ type: 'equipment' });
            const sheet = await renderApp(gear.sheet as SR5ItemSheet);

            const hint = game.i18n.localize('SR5.Item.FIELDS.technology.cost.hint');
            assert.exists(sheet.element.querySelector(`.sheet-header-resource-label label[data-tooltip="${hint}"]`));
        });

        it('translate the element of ammunition', async () => {
            const item = new SR5Item<'ammo'>({ type: 'ammo', name: 'Flechette', system: { element: 'fire' } });
            const html = parse(await renderTemplate(SheetFlow.templateBase('item-properties/ammo'), { item, config: SR5 }));

            assert.include(html.textContent, game.i18n.localize(SR5.elementTypes.fire));
            assert.notInclude(html.textContent, 'fire');
        });

        it('show the picture of the actor in the devices of a network', async () => {
            const scene = new CONFIG.Scene.documentClass({ name: '#QUENCH', tokens: [{
                name: 'Camera', actorLink: false, texture: { src: 'icons/svg/mystery-man.svg' },
            }] });
            const actor = new SR5Actor<'vehicle'>(
                { type: 'vehicle', name: 'Camera', img: 'icons/svg/eye.svg' },
                { parent: scene.tokens.contents[0] },
            );
            const getSetting = game.settings.get.bind(game.settings);
            Object.defineProperty(game.settings, 'get', {
                value: (namespace: 'core', key: 'uiConfig') =>
                    (key as string) === FLAGS.ShowTokenNameForChatOutput || getSetting(namespace, key),
                configurable: true,
            });
            try {
                assert.strictEqual(Helpers.getChatSpeakerImg(actor), 'icons/svg/mystery-man.svg');
                const html = parse(await renderTemplate(
                    SheetFlow.templateBase('list-items/slaved_icon/item'), { item: actor },
                ));
                assert.strictEqual(html.querySelector('img')!.getAttribute('src'), 'icons/svg/eye.svg');
            } finally {
                delete (game.settings as { get?: unknown }).get;
            }
        });
    });

    describe('Effect sheets', () => {
        const createEffect = async (multiplyPriority: number | null) => {
            const actor = await factory.createActor({ type: 'character', system: { attributes: { body: { base: 3 } } } });
            const target = foundry.utils.randomID();
            await actor.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Priority',
                system: {
                    targets: [{ id: target, applyTo: 'actor', name: '' }],
                    changes: [
                        { target, key: 'system.attributes.body', type: 'add', value: '1' },
                        { target, key: 'system.attributes.body', type: 'multiply', value: '2', priority: multiplyPriority },
                    ],
                },
            }] as ActiveEffect.CreateData[]);
            return { actor, effect: actor.effects.contents[0] as SR5ActiveEffect };
        };

        it('apply changes in the order of their priority', async () => {
            const { actor: standard } = await createEffect(null);
            assert.strictEqual(standard.system.attributes.body.value, 7, 'multiplied first');

            const { actor: custom } = await createEffect(30);
            assert.strictEqual(custom.system.attributes.body.value, 8, 'multiplied last');
        });

        it('offer the priority without calling it unsupported', async () => {
            const { effect } = await createEffect(30);
            const sheet = await renderApp(effect.sheet as foundry.applications.sheets.ActiveEffectConfig);

            const input = sheet.element.querySelector<HTMLInputElement>('[name="system.changes.1.priority"]')!;
            assert.strictEqual(input.value, '30');
            assert.isFalse(input.disabled);
            assert.isUndefined(input.dataset.tooltip);
        });
    });

    describe('Templates', () => {
        it('only offer actions that a sheet or app handles', async function () {
            this.timeout(20000);

            const classes = [
                ...[CONFIG.Actor, CONFIG.Item].flatMap(({ sheetClasses }) =>
                    Object.values(sheetClasses as unknown as Record<string, Record<string, { cls: AppClass }>>)
                        .flatMap(sheets => Object.values(sheets).map(({ cls }) => cls))),
                KarmaManager, NuyenManager, ReputationManager, InventoryRenameApp, NetworkManager, TestDialog,
                AutosoftConfigManager,
            ];
            const handled = new Set<string>();
            for (let cls of classes as (AppClass | null)[]) {
                for (; cls?.DEFAULT_OPTIONS; cls = Object.getPrototypeOf(cls) as AppClass | null)
                    for (const action of Object.keys(cls.DEFAULT_OPTIONS.actions ?? {})) handled.add(action);
            }

            const listFiles = async (path: string): Promise<string[]> => {
                const { dirs, files } = await foundry.applications.apps.FilePicker.implementation.browse('data', path);
                return [...files, ...(await Promise.all(dirs.map(listFiles))).flat()];
            };
            const files = await listFiles('systems/shadowrun5e/dist/templates/v2');
            assert.isNotEmpty(files);

            const unhandled = await Promise.all(files.map(async file => {
                const template = await (await fetch(file)).text();
                return Array.from(template.matchAll(/data-action="([^"{]+)"/g), ([, action]) => action)
                    .filter(action => !handled.has(action))
                    .map(action => `${file.split('/v2/')[1]}: ${action}`);
            }));
            assert.deepEqual(unhandled.flat(), []);
        });
    });

    describe('Key bindings', () => {
        const withBinding = async (key: string, heldKeys: string[], run: () => Promise<void> | void) => {
            const getBindings = game.keybindings.get.bind(game.keybindings);
            const { downKeys } = game.keyboard!;
            game.keybindings.get = () => [{ key, modifiers: [] }];
            game.keyboard!.downKeys = new Set(heldKeys);
            try {
                await run();
            } finally {
                game.keybindings.get = getBindings;
                game.keyboard!.downKeys = downKeys;
            }
        };

        it('change a quantity by more with a rebound key', async () => {
            const item = await factory.createItem({ type: 'equipment', system: { technology: { quantity: 30 } } });

            await withBinding('KeyQ', ['KeyQ'], async () => SheetFlow.addToQuantity(item, new PointerEvent('click')));
            assert.strictEqual(item.system.technology.quantity, 50);
            await withBinding('KeyQ', ['KeyQ'], async () => SheetFlow.removeFromQuantity(item, new PointerEvent('click')));
            assert.strictEqual(item.system.technology.quantity, 30);
            await withBinding('KeyQ', [], async () => SheetFlow.addToQuantity(item, new PointerEvent('click')));
            assert.strictEqual(item.system.technology.quantity, 31, 'the key is not held');
        });

        it('change a quantity by more with the default keys', async () => {
            const item = await factory.createItem({ type: 'equipment', system: { technology: { quantity: 30 } } });

            await withBinding('shiftKey', [], async () => SheetFlow.addToQuantity(item, new PointerEvent('click', { shiftKey: true })));
            assert.strictEqual(item.system.technology.quantity, 50);
        });

        it('hide the test dialog and post an item card with a rebound key', async () => {
            const event = new PointerEvent('click');

            await withBinding('KeyQ', ['KeyQ'], () => {
                assert.isTrue(TestCreator.shouldHideDialog(event));
                assert.isTrue(TestCreator.shouldPostItemDescription(event));
            });
            await withBinding('KeyQ', [], () => {
                assert.isFalse(TestCreator.shouldHideDialog(event));
                assert.isFalse(TestCreator.shouldPostItemDescription(event));
            });
        });
    });

    describe('Context menus', () => {
        const assertSupported = (menu: string, entries: object[]) => {
            assert.isNotEmpty(entries, menu);
            for (const entry of entries) {
                assert.containsAllKeys(entry, ['label', 'onClick'], menu);
                assert.doesNotHaveAnyKeys(entry, ['name', 'condition', 'callback'], menu);
            }
        };

        it('of chat messages use the fields Foundry keeps', () => {
            const remove = { label: 'SIDEBAR.Delete', icon: '', onClick: () => undefined };
            const entries = SuccessTest.chatMessageContextOptions(ui.chat, [remove] as never) as object[];

            assertSupported('chat', entries);
            assert.lengthOf(entries, 4);
            assert.strictEqual(entries.at(-1), remove, 'deleting stays last');
        });

        it('of sheets use the fields Foundry keeps', () => {
            const actorSheet = new SR5Actor<'character'>({ type: 'character', name: '#QUENCH' }).sheet as SR5BaseActorSheet;
            assertSupported('items', actorSheet._getItemListContextOptions());
            assertSupported('effects', actorSheet._getEffectListContextOptions());
            assertSupported('skills', actorSheet._getSkillListContextOptions());
            assertSupported('attributes', actorSheet._getAttributeContextOptions());
            assertSupported('owned icons', (actorSheet as unknown as SR5MatrixActorSheet)._getOwnedIconContextOptions());

            const itemSheet = new SR5Item<'weapon'>({ type: 'weapon', name: '#QUENCH' }).sheet as SR5ItemSheet;
            assertSupported('nested items', itemSheet._getNestedItemContextOptions());
            assertSupported('item effects', itemSheet._getEffectContextOptions());
        });
    });
};
