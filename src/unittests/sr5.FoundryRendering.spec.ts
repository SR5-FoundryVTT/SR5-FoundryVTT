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

    describe('warnings', () => {
        const messages: string[] = [];
        const capture = () => {
            messages.length = 0;
            const notify = (message: string, options?: { localize?: boolean }) => {
                messages.push(options?.localize ? game.i18n.localize(message) : message);
            };
            patch(ui.notifications!, 'error', notify);
            patch(ui.notifications!, 'warn', notify);
        };

        it('names the reason when a link-locked persona is rebooted', async () => {
            capture();
            await MatrixRebootFlow.rebootPersona({ isLinkLocked: true } as any);
            assert.deepEqual(messages, [game.i18n.localize('SR5.Errors.LinkLockedReboot')]);
            assert.notInclude(messages[0], 'SR5.');
        });

        it('names the reason when a vehicle is to drive itself', async () => {
            const vehicle = await factory.createActor({ type: 'vehicle' });
            capture();
            await vehicle.addVehicleDriver(vehicle.uuid);
            assert.deepEqual(messages, [game.i18n.localize('SR5.Notifications.VehicleCannotBeOwnDriver')]);
            assert.notInclude(messages[0], 'SR5.');
        });
    });

    describe('tours', () => {
        it('finds an element for every step of the Condition Monitor tour', async () => {
            const tour = [...game.tours].find(tour => tour.id === 'ConditionMonitor') as any;
            assert.exists(tour);

            const config = await foundry.utils.fetchJsonWithTimeout('systems/shadowrun5e/dist/tours/ConditionMonitor.json') as any;
            await tour._preStep();
            try {
                const missing = config.steps.map(step => step.selector).filter(selector => !tour._getTargetElement(selector));
                assert.isNotEmpty(config.steps);
                assert.deepEqual(missing, []);
            } finally {
                // The skill filter runs delayed after a render and needs the sheet to be open.
                await new Promise(resolve => setTimeout(resolve, 400));
                await tour.actor?.sheet?.close();
            }
        });
    });

    describe('sidebar', () => {
        it('adds the system links to a popped out settings tab', () => {
            const popout = toElement(`
                <header class="window-header"></header>
                <section class="window-content"><section class="info"><div class="system">Shadowrun</div></section></section>
            `);
            Hooks.call('renderSettings' as any, {}, popout);
            Hooks.call('renderSettings' as any, {}, popout);

            assert.lengthOf(popout.querySelectorAll('.system-links'), 1);
            assert.lengthOf(popout.querySelectorAll('.system-links a'), 3);
        });

        it('leaves a settings tab without system information alone', () => {
            const part = toElement('<section></section>');
            assert.doesNotThrow(() => Hooks.call('renderSettings' as any, {}, part));
            assert.isNull(part.querySelector('.system-links'));
        });

        it('adds its directory buttons once', () => {
            for (const render of ['renderActorDirectory', 'renderCompendiumDirectory'] as const) {
                const directory = toElement('<header><div class="header-actions"></div></header>');
                HooksManager[render]({} as any, directory);
                const added = directory.querySelectorAll('.import-button').length;
                HooksManager[render]({} as any, directory);

                assert.isAbove(added, 0);
                assert.lengthOf(directory.querySelectorAll('.import-button'), added);
            }
        });
    });

    describe('combat tracker', () => {
        const header = async (combat: object, context: object = {}) => toElement(await renderTemplate(
            'systems/shadowrun5e/dist/templates/apps/tabs/combat-tracker/header.hbs',
            { user: { isGM: true }, combat, hasCombat: true, ...context },
        ));

        it('shows the name of an encounter', async () => {
            const combat = { id: 'a', name: 'Ambush', label: '1', turns: [] };
            const html = await header(combat, { combats: [combat] });

            assert.equal(html.querySelector('.encounter-name')?.textContent, 'Ambush');
            assert.equal(html.querySelector('[data-combat-id="a"]')?.getAttribute('aria-label'), 'Ambush');
        });

        it('shows nothing for an encounter without a name', async () => {
            const combat = { id: 'a', name: '', label: '1', turns: [] };
            const html = await header(combat, { combats: [combat] });

            assert.isNull(html.querySelector('.encounter-name'));
            assert.isFalse(html.querySelector('[data-combat-id="a"]')?.hasAttribute('aria-label'));
        });
    });

    describe('token movement', () => {
        const move = async (started: boolean | undefined, cost: number, type = 'character', flags: Record<string, unknown> = {}) => {
            const toggled: Record<string, boolean> = {};
            const token = {
                actor: {
                    isType: (...types: string[]) => types.includes(type),
                    system: { movement: { walk: { value: 10 }, run: { value: 20 } } },
                    toggleStatusEffect: async (id: string, { active }: { active: boolean }) => { toggled[id] = active; },
                },
                combatant: started === undefined ? null : { combat: { started } },
                movementHistory: [],
                getFlag: (_scope: string, key: string) => flags[key],
                measureMovementPath: () => ({ cost }),
            };
            const get = game.settings.get.bind(game.settings);
            patch(game.settings, 'get', (scope: any, key: any) => scope === SYSTEM_NAME && key === FLAGS.TokenAutoRunning ? true : get(scope, key));

            await SR5TokenDocument.moveToken(token as any, {} as any, {}, game.user as any);
            return toggled;
        };

        it('leaves a status set by hand alone outside of a started combat', async () => {
            assert.deepEqual(await move(undefined, 0), {});
            assert.deepEqual(await move(false, 0), {});
        });

        it('sets and clears the status by distance in combat', async () => {
            assert.deepEqual(await move(true, 15), { sr5run: true, sr5sprint: false });
            assert.deepEqual(await move(true, 25), { sr5run: false, sr5sprint: true });
            assert.deepEqual(await move(true, 5), { sr5run: false, sr5sprint: false });
        });

        it('gives vehicles a status of their own, and never lets them sprint', async () => {
            assert.deepEqual(await move(true, 5, 'vehicle'), { sr5vehicleRun: false });
            assert.deepEqual(await move(true, 15, 'vehicle'), { sr5vehicleRun: true });
            assert.deepEqual(await move(true, 25, 'vehicle'), { sr5vehicleRun: true });
        });

        it('offers each status only to the actors it is for', () => {
            const offered = (type: string) => CONFIG.statusEffects
                .filter(({ hud }) => typeof hud !== 'object' || hud.actorTypes?.includes(type as never) !== false)
                .map(({ id }) => id)
                .filter(id => ['sr5run', 'sr5sprint', 'sr5vehicleRun'].includes(id));

            assert.deepEqual(offered('vehicle'), ['sr5vehicleRun']);
            for (const type of ['character', 'ic', 'spirit', 'sprite']) assert.deepEqual(offered(type), ['sr5run', 'sr5sprint'], type);
        });

        it('sets no status for an astral form', async () => {
            const flags = { [FLAGS.AstralProjection]: { role: 'form', bodyTokenId: 'body', previousInitiativeMode: 'meatspace' } };
            assert.deepEqual(await move(true, 25, 'character', flags), {});
        });
    });
};
