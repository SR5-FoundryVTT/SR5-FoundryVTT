import { SR5TestFactory } from './utils';
import { SR5Actor } from '@/module/actor/SR5Actor';
import { MatrixICFlow } from '@/module/actor/flows/MatrixICFlow';
import { SocketMessage } from '@/module/sockets';
import { FLAGS } from '@/module/constants';
import { QuenchBatchContext } from '@ethaks/fvtt-quench';

export const shadowrunSR5ICDataPrep = (context: QuenchBatchContext) => {
    const factory = new SR5TestFactory();
    const { describe, it, after } = context;
    const assert: Chai.AssertStatic = context.assert;

    after(async () => { await factory.destroy(); });

    describe('ICDataPrep', () => {
        it('Matrix condition monitor track calculation with modifiers', async () => {
            const ic = await factory.createActor({ type: 'ic' });
            assert.equal(ic.system.matrix.condition_monitor.max, 8);

            await ic.update({ system: { modifiers: { matrix_track: 1 } } });
            assert.equal(ic.system.matrix.condition_monitor.max, 9);
        });

        it('visibility checks', async () => {
            const ic = await factory.createActor({ type: 'ic' });
            assert.strictEqual(ic.system.visibilityChecks.targets.astral.hasAura, false);
            assert.strictEqual(ic.system.visibilityChecks.targets.astral.astralActive, false);
            assert.strictEqual(ic.system.visibilityChecks.targets.astral.affectedBySpell, false);
            assert.strictEqual(ic.system.visibilityChecks.targets.physical.hasBody, false);
            assert.strictEqual(ic.system.visibilityChecks.targets.physical.heatSignature, 'none');
            assert.strictEqual(ic.system.visibilityChecks.targets.matrix.hasIcon, true);
            assert.strictEqual(ic.system.visibilityChecks.targets.matrix.runningSilent, false);
        });

        it('has meat attributes based on the host rating', async () => {
            const ic = await factory.createActor({ type: 'ic', system: { host: { rating: 5 } } });

            assert.strictEqual(ic.system.attributes.agility.value, 5);
            assert.strictEqual(ic.system.attributes.reaction.value, 5);
            assert.strictEqual(ic.system.attributes.body.value, 5);
            assert.strictEqual(ic.system.attributes.strength.value, 5);
            assert.strictEqual(ic.system.attributes.logic.value, 5);
            assert.strictEqual(ic.system.attributes.willpower.value, 5);
            assert.strictEqual(ic.system.attributes.charisma.value, 5);
            assert.strictEqual(ic.system.attributes.intuition.value, 5);
        });

        it('has rating attribute based on the host rating', async () => {
            const ic = await factory.createActor({ type: 'ic', system: { host: { rating: 5 } } });
            assert.strictEqual(ic.system.attributes.rating.value, 5);
        });

        it('derives matrix action skills from the host rating', async () => {
            const ic = await factory.createActor({ type: 'ic', system: { host: { rating: 5 } } });

            for (const skillId of ['computer', 'cybercombat', 'electronic_warfare', 'hacking', 'software']) {
                const skill = ic.getSkill(skillId);

                assert.exists(skill, skillId);
                assert.strictEqual(skill?.base, 5, skillId);
                assert.strictEqual(skill?.value, 5, skillId);
            }
        });

        it('custom matrix initiative formula is honored for IC', async () => {
            const ic = await factory.createActor({
                type: 'ic',
                system: {
                    host: { rating: 5 },
                    initiative: {
                        matrix: {
                            attribute_a: 'rating',
                            attribute_b: '',
                            constant: { base: 1 },
                            dice: { base: 2 },
                        },
                    },
                },
            });

            assert.strictEqual(ic.system.initiative.matrix.constant.value, 6);
            assert.strictEqual(ic.system.initiative.matrix.dice.value, 2);
        });
    });

    describe('IC matrix attributes', () => {
        const entered = { attack: { base: 7 }, firewall: { base: 6 } };
        const matrixAttributes = ['attack', 'sleaze', 'data_processing', 'firewall'] as const;

        /** The rating of each matrix attribute of a host. */
        function hostValues(host: Item.Stored<'host'>) {
            return Object.fromEntries(Object.values(host.system.atts).map(({ att, value }) => [att, value]));
        }

        function assertHostValues(ic: SR5Actor<'ic'>, host: Item.Stored<'host'>) {
            const values = hostValues(host);
            for (const name of matrixAttributes) {
                assert.strictEqual(ic.system.matrix[name].value, values[name], `matrix ${name}`);
                assert.strictEqual(ic.system.attributes[name].value, values[name], `attribute ${name}`);
                assert.strictEqual(ic.system.limits[name].value, values[name], `limit ${name}`);
            }
        }

        it('keeps the entered values without a host', async () => {
            const ic = await factory.createActor({ type: 'ic', system: { matrix: entered } });

            assert.strictEqual(ic.system.matrix.attack.value, 7);
            assert.strictEqual(ic.system.matrix.firewall.value, 6);
            assert.strictEqual(ic.system.attributes.firewall.value, 6);
            assert.strictEqual(ic.system.limits.attack.value, 7);
        });

        it('uses the values of its host and the entered ones again after leaving it', async () => {
            const host = await factory.createItem({ type: 'host', system: { rating: 3 } });
            const ic = await factory.createActor({ type: 'ic', system: { matrix: entered } });

            await ic.connectNetwork(host);
            assertHostValues(ic, host);

            await ic.disconnectNetwork();
            assert.strictEqual(ic.system.matrix.attack.value, 7);
            assert.strictEqual(ic.system.matrix.firewall.value, 6);
        });

        it('uses the entered values after the host removed it', async () => {
            const host = await factory.createItem({ type: 'host', system: { rating: 3 } });
            const ic = await factory.createActor({ type: 'ic', system: { matrix: entered } });

            await ic.connectNetwork(host);
            await host.removeIC(ic);

            assert.strictEqual(ic.system.matrix.attack.value, 7);
            assert.strictEqual(ic.system.matrix.firewall.value, 6);
        });

        it('keeps the last host values when nothing was entered', async () => {
            const host = await factory.createItem({ type: 'host', system: { rating: 3 } });
            const ic = await factory.createActor({ type: 'ic' });

            await ic.connectNetwork(host);
            await host.removeIC(ic);

            assertHostValues(ic, host);
        });

        it('uses the values of the host on an unlinked token of connected IC', async () => {
            const host = await factory.createItem({ type: 'host', system: { rating: 3 } });
            const ic = await factory.createActor({ type: 'ic', system: { matrix: entered } });
            await ic.connectNetwork(host);

            const scene = await factory.createScene({});
            const tokenData = (await ic.getTokenDocument({ actorLink: false, x: 0, y: 0 })).toObject();
            const [token] = await scene.createEmbeddedDocuments('Token', [tokenData]);

            assert.isTrue(token.actor?.isToken);
            assertHostValues(token.actor as SR5Actor<'ic'>, host);
        });
    });

    describe('IC when a host changes', () => {
        async function createConnectedIC(rating: number) {
            const host = await factory.createItem({ type: 'host', system: { rating } });
            const ic = await factory.createActor({ type: 'ic' });
            await ic.connectNetwork(host);
            return { host, ic };
        }

        it('updates only the IC of the changed host', async () => {
            const a = await createConnectedIC(2);
            const b = await createConnectedIC(8);

            await a.host.update({ system: { rating: 4 } });
            await MatrixICFlow.handleUpdateItemHost(a.host, game.user!.id);

            assert.strictEqual(a.ic.system.host.rating, 4);
            assert.strictEqual(a.ic.system.matrix.firewall.value, 4);
            assert.strictEqual(b.ic.system.host.rating, 8);
            assert.strictEqual(b.ic.system.matrix.firewall.value, 8);
        });

        it('updates IC on an unlinked token of a scene not in view', async () => {
            const host = await factory.createItem({ type: 'host', system: { rating: 2 } });
            const ic = await factory.createActor({ type: 'ic' });
            const scene = await factory.createScene({});
            const tokenData = (await ic.getTokenDocument({ actorLink: false, x: 0, y: 0 })).toObject();
            const [token] = await scene.createEmbeddedDocuments('Token', [tokenData]);
            const tokenIC = token.actor as SR5Actor<'ic'>;
            await tokenIC.connectNetwork(host);

            await host.update({ system: { rating: 4 } });
            await MatrixICFlow.handleUpdateItemHost(host, game.user!.id);

            assert.strictEqual(tokenIC.system.host.rating, 4);
            assert.strictEqual(ic.system.host.rating, 0);
        });

        it('leaves the update to the user who changed the host', async () => {
            const { host, ic } = await createConnectedIC(4);
            await ic.update({ system: { host: { rating: 1 } } });

            await MatrixICFlow.handleUpdateItemHost(host, foundry.utils.randomID());
            assert.strictEqual(ic.system.host.rating, 1);

            await MatrixICFlow.handleUpdateItemHost(host, game.user!.id);
            assert.strictEqual(ic.system.host.rating, 4);
        });

        it('asks a GM to update IC the user does not own', async () => {
            const { host, ic } = await createConnectedIC(4);
            await ic.update({ system: { host: { rating: 1 } } });

            const requests: { type: string; data: { uuid: string; updateData: any }[] }[] = [];
            const emitForGM = SocketMessage.emitForGM;
            SocketMessage.emitForGM = (type: string, data: any) => { requests.push({ type, data }); };
            Object.defineProperty(ic, 'isOwner', { value: false, configurable: true });
            try {
                await MatrixICFlow.handleUpdateItemHost(host, game.user!.id);
            } finally {
                SocketMessage.emitForGM = emitForGM;
                delete (ic as any).isOwner;
            }

            assert.strictEqual(ic.system.host.rating, 1);
            assert.lengthOf(requests, 1);
            assert.strictEqual(requests[0].type, FLAGS.UpdateDocumentsAsGM);
            assert.strictEqual(requests[0].data[0].uuid, ic.uuid);
            assert.strictEqual(requests[0].data[0].updateData.system.host.rating, 4);
        });
    });
};
