import { SR5TestFactory } from './utils';
import { SR5 } from '@/module/config';
import { SR5Actor } from '@/module/actor/SR5Actor';
import { TestCreator } from '@/module/tests/TestCreator';
import { QuenchBatchContext } from '@ethaks/fvtt-quench';

export const shadowrunSR5VehicleDataPrep = (context: QuenchBatchContext) => {
    const factory = new SR5TestFactory();
    const { describe, it, after } = context;
    const assert: Chai.AssertStatic = context.assert;

    after(async () => { await factory.destroy(); });

    
    describe('VehicleDataPrep', () => {
        it('armor rating calculation with modifiers', async () => {
            const vehicle = await factory.createActor({
                type: 'vehicle',
                system: {
                    armor: {
                        rating: { base: 9 },
                    },
                    modifiers: {
                        armor: 2,
                    }
                }
            });

            assert.strictEqual(vehicle.system.armor.rating.base, 9);
            assert.strictEqual(vehicle.system.armor.rating.value, 11);
        });

        it('applies equipped armor item values to vehicle armor rating', async () => {
            const vehicle = await factory.createActor({
                type: 'vehicle',
                system: {
                    armor: {
                        rating: { base: 9 },
                    },
                }
            });

            await vehicle.createEmbeddedDocuments('Item', [{
                type: 'armor',
                name: 'Vehicle Armor Accessory',
                system: {
                    armor: {
                        base: 2,
                        accessory: true,
                    },
                    technology: {
                        equipped: true,
                    },
                },
            }]);

            assert.strictEqual(vehicle.system.armor.rating.base, 9);
            assert.strictEqual(vehicle.system.armor.rating.value, 11);
        });

        it('Matrix condition monitor track calculation with modifiers', async () => {
            const vehicle = await factory.createActor({ type: 'vehicle' });
            assert.equal(vehicle.system.matrix.condition_monitor.max, 8);

            await vehicle.update({ system: { modifiers: { matrix_track: 1 } } });
            assert.equal(vehicle.system.matrix.condition_monitor.max, 9);

            console.log('visibility checks');
        });

        it('visibility checks', async () => {
            const vehicle = await factory.createActor({ type: 'vehicle', system: { attributes: { body: { base : 5 } } } });
            assert.strictEqual(vehicle.system.visibilityChecks.targets.astral.hasAura, false);
            assert.strictEqual(vehicle.system.visibilityChecks.targets.astral.astralActive, false);
            assert.strictEqual(vehicle.system.visibilityChecks.targets.astral.affectedBySpell, false);
            assert.strictEqual(vehicle.system.visibilityChecks.targets.physical.hasBody, true);
            assert.strictEqual(vehicle.system.visibilityChecks.targets.physical.heatSignature, 'warm');
            assert.strictEqual(vehicle.system.visibilityChecks.targets.matrix.hasIcon, true);
            assert.strictEqual(vehicle.system.visibilityChecks.targets.matrix.runningSilent, false);
        });

        it('Recoil compensation', async () => {
            const vehicle = await factory.createActor({ type: 'vehicle', system: { attributes: { body: { base: 5 } } } });
            if (!vehicle) return assert.fail();

            assert.strictEqual(vehicle.system.values.recoil_compensation.value, 5); // SR5#175: 5
        });

        it('Attributes based on pilot', async () => {
            // Create temporary actor
            const vehicle = await factory.createActor({
                type: 'vehicle',
                system: {
                    vehicle_stats: { pilot: { base: 3 } },
                    attributes: { body: { base: 5 } }
                }
            });

            // Mental Attributes should be pilot. SR5#199
            assert.strictEqual(vehicle.system.attributes.willpower.value, 3);
            assert.strictEqual(vehicle.system.attributes.logic.value, 3);
            assert.strictEqual(vehicle.system.attributes.intuition.value, 3);
            assert.strictEqual(vehicle.system.attributes.charisma.value, 3);

            // Agility SHOULD NOT be pilot, but we default to it for ease of use in some skill cases...
            assert.strictEqual(vehicle.system.attributes.agility.value, 3);

            // Reaction should be pilot. SR5#199
            assert.strictEqual(vehicle.system.attributes.charisma.value, 3);

            // Strength should be body (when using a drone arm, Rigger50#125), we default to that...
            assert.strictEqual(vehicle.system.attributes.strength.value, 5);
        });

        it('custom initiative formulae apply for vehicle meatspace/matrix', async () => {
            const vehicle = await factory.createActor({
                type: 'vehicle',
                system: {
                    vehicle_stats: { pilot: { base: 3 } },
                    initiative: {
                        meatspace: { attribute_a: 'pilot', attribute_b: 'pilot', constant: { base: 1 }, dice: { base: 2 } },
                        matrix: { attribute_a: 'reaction', attribute_b: 'intuition', constant: { base: 1 }, dice: { base: 2 } },
                    },
                },
            });

            assert.strictEqual(vehicle.system.initiative.meatspace.constant.value, 7);
            assert.strictEqual(vehicle.system.initiative.meatspace.dice.value, 2);
            assert.strictEqual(vehicle.system.initiative.matrix.constant.value, 7);
            assert.strictEqual(vehicle.system.initiative.matrix.dice.value, 2);
        });

        it('labels the vehicle Body apart from the character Body', async () => {
            const vehicle = await factory.createActor({ type: 'vehicle' });
            const character = await factory.createActor({ type: 'character' });
            const original = game.i18n.localize('SR5.AttrBody');
            const bodyLabel = async (actor: Actor.Stored) => {
                await actor.sheet!.render(true);
                const label = (actor.sheet!.element as HTMLElement).querySelector('[data-attribute-id="body"] label');
                const text = label?.textContent?.trim();
                // The skill search filter runs shortly after a render and needs the sheet still open.
                await new Promise(resolve => setTimeout(resolve, 300));
                await actor.sheet!.close();
                return text;
            };

            // Both read "Body" in English, so give the character's a text of its own.
            foundry.utils.setProperty(game.i18n.translations, 'SR5.AttrBody', '#QUENCH Constitution');
            try {
                assert.strictEqual(await bodyLabel(character), '#QUENCH Constitution');
                assert.strictEqual(await bodyLabel(vehicle), game.i18n.localize('SR5.Vehicle.Stats.Body'));
            } finally {
                foundry.utils.setProperty(game.i18n.translations, 'SR5.AttrBody', original);
            }
        });
    });

    describe('Vehicle matrix attributes', () => {
        async function createDrone(pilot: number, changes: { key: string; value: string }[] = []) {
            const drone = await factory.createActor({
                type: 'vehicle',
                system: { isDrone: true, vehicle_stats: { pilot: { base: pilot }, handling: { base: 4 } } },
            });
            if (changes.length) await addEffect(drone, changes);
            return drone;
        }

        async function addEffect(actor: Actor.Stored, changes: { key: string; value: string }[]) {
            await actor.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Test Effect',
                system: { changes: changes.map(change => ({ ...change, type: 'add' })) },
            }]);
        }

        async function resistPool(drone: SR5Actor) {
            const test = await TestCreator.fromPackAction(
                SR5.packNames.MatrixActionsPack, 'matrix_damage_resist', drone, { showDialog: false, showMessage: false }
            );
            test!.prepareBaseValues();
            test!.calculateBaseValues();
            return test!.pool.value;
        }

        it('uses Pilot for Firewall and Data Processing as attribute and limit', async () => {
            const drone = await createDrone(4);

            for (const name of ['firewall', 'data_processing'] as const) {
                assert.strictEqual(drone.system.matrix[name].value, 4, `matrix ${name}`);
                assert.strictEqual(drone.getAttribute(name).value, 4, `attribute ${name}`);
                assert.strictEqual(drone.getLimit(name)?.value, 4, `limit ${name}`);
            }

            await drone.update({ system: { vehicle_stats: { pilot: { base: 2 } } } });
            assert.strictEqual(drone.getAttribute('firewall').value, 2);
            assert.strictEqual(drone.getLimit('firewall')?.value, 2);
        });

        it('adds Data Processing to the matrix initiative', async () => {
            const drone = await createDrone(4);
            // Intuition (Pilot) + Data Processing (Pilot)
            assert.strictEqual(drone.system.initiative.matrix.constant.value, 8);
        });

        it('has a Rating attribute equal to its device rating', async () => {
            const drone = await createDrone(4);
            assert.strictEqual(drone.getAttribute('rating')?.value, 4);
        });

        it('resists matrix damage with Device Rating + Firewall', async () => {
            // SR5 p. 228 and 269
            assert.strictEqual(await resistPool(await createDrone(4)), 8);
            assert.strictEqual(await resistPool(await createDrone(1)), 2);
            assert.strictEqual(await resistPool(await createDrone(4, [{ key: 'system.matrix.firewall', value: '2' }])), 10);
        });

        it('resists matrix damage the same way on an unlinked token', async () => {
            const drone = await createDrone(4);
            const scene = await factory.createScene({});
            const tokenData = (await drone.getTokenDocument({ actorLink: false, x: 0, y: 0 })).toObject();
            const [token] = await scene.createEmbeddedDocuments('Token', [tokenData]);

            assert.strictEqual(await resistPool(token.actor as SR5Actor), 8);
        });

        it('applies effects on the Firewall attribute or limit', async () => {
            const drone = await createDrone(4, [
                { key: 'system.attributes.firewall', value: '2' },
                { key: 'system.limits.firewall', value: '1' },
            ]);

            assert.strictEqual(drone.system.matrix.firewall.value, 4);
            assert.strictEqual(drone.system.attributes.firewall.value, 6);
            assert.strictEqual(drone.system.limits.firewall.value, 5);
        });

        it('applies effects on the Handling limit', async () => {
            const drone = await createDrone(4, [
                { key: 'system.vehicle_stats.handling', value: '1' },
                { key: 'system.limits.handling', value: '2' },
            ]);

            assert.strictEqual(drone.system.vehicle_stats.handling.value, 5);
            assert.strictEqual(drone.system.limits.handling.value, 7);
        });
    });
};
