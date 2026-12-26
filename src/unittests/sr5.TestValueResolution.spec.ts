import { DataDefaults } from "@/module/data/DataDefaults";
import { SR5Item } from "@/module/item/SR5Item";
import { BruteForceTest } from "@/module/tests/BruteForceTest";
import { TestCreator } from "@/module/tests/TestCreator";
import { SR5TestFactory } from "./utils";
import { QuenchBatchContext } from "@ethaks/fvtt-quench";

export const shadowrunTestValueResolution = (context: QuenchBatchContext) => {
    const factory = new SR5TestFactory();
    const { describe, it, after } = context;
    const assert: Chai.AssertStatic = context.assert;

    after(async () => { await factory.destroy(); });

    /**
     * Helper method to setup a decker actor with a cyberdeck.
     */
    async function createDecker(deckerSystem: Actor.CreateData['system'] = {}, deckSystem: Item.CreateData['system'] = {}) {
        const actorSystem = {
            attributes: {
                willpower: { base: 5 },
                logic: { base: 5 },
            },
            ...deckerSystem
        };

        const itemSystem = {
            technology: { rating: 3 },
            category: 'cyberdeck',
            ...deckSystem
        };

        const decker = await factory.createActor({ type: 'character', system: actorSystem });
        await decker.createEmbeddedDocuments('Item', [{ type: 'device', name: 'test', system: itemSystem }]);

        return decker;
    }

    /**
     * Matrix related value resolutions based on owner, PAN, WAN, and direct connections.
     */
    describe('Matrix Tests', () => {
        it('Device without owner using its own attributes', async () => {
            const device = await factory.createItem({ type: 'device', system: { technology: { rating: 3 } } });

            assert.equal(device.system.technology.rating, 3);
            assert.equal(device.system.attributes.willpower.value, 3);
            assert.equal(device.system.attributes.firewall.value, 3);

            const action = DataDefaults.createData('action_roll', { categories: ['matrix'] });
            const rollData = device.getRollData({ action, copySystem: true });

            assert.equal(rollData.technology.rating, 3);
            assert.equal(rollData.attributes.willpower.value, 3);
            assert.equal(rollData.attributes.firewall.value, 3);
        });

        it('Device using owner attributes', async () => {
            const owner = await factory.createActor({ type: 'character', system: { attributes: { willpower: { base: 5 } } } });
            const devices = await owner.createEmbeddedDocuments('Item', [{ type: 'device', name: 'test', system: { technology: { rating: 3 } } }]);
            const device = devices[0] as SR5Item<'device'>;

            assert.equal(owner.system.attributes.willpower.value, 5);

            assert.equal(device.system.technology.rating, 3);
            assert.equal(device.system.attributes.willpower.value, 3);

            const action = DataDefaults.createData('action_roll', { categories: ['matrix'] });
            const rollData = device.getRollData({ action, copySystem: true });

            assert.equal(rollData.technology.rating, 3);
            assert.equal(rollData.attributes.willpower.value, 5);
        });
        it('Slaved Device in PAN using master attributes', async () => {
            const master = await factory.createItem({ type: 'device', system: { technology: { rating: 5 }, category: 'commlink' } });
            const slave = await factory.createItem({ type: 'equipment', system: { technology: { rating: 3 } } });

            assert.equal(master.system.technology.rating, 5);
            assert.equal(slave.system.technology.rating, 3);

            await master.addSlave(slave);

            const action = DataDefaults.createData('action_roll', { categories: ['matrix'] });
            const rollData = slave.getRollData({ action, copySystem: true });

            assert.equal(rollData.attributes.rating.value, 5);
            assert.equal(rollData.attributes.firewall.value, 5);
        });

        it('Slaved Device in PAN using own attributes due to direct connection' , async () => {
            // TODO: Remake with only test mockup data.
            const decker = await createDecker({ skills: { active: { hacking: { base: 5 } } } });

            const action = DataDefaults.createData('action_roll', { attribute: 'logic', skill: 'hacking', test: 'BruteForceTest', categories: ['matrix'] });
            const test = await TestCreator.fromAction(action, decker) as BruteForceTest;

            const master = await factory.createItem({ type: 'device', system: { technology: { rating: 5 }, category: 'commlink' } });
            const slave = await factory.createItem({ type: 'equipment', system: { technology: { rating: 3 } } });
            await master.addSlave(slave);

            // Assert initial wireless connection.
            test.data.directConnection = false;

            let rollData = slave.getRollData({ testData: test.data, copySystem: true });

            // Master rating is used for firewall.
            assert.equal(rollData.attributes.firewall.value, 5);

            // Assert direct connection.
            test.data.directConnection = true;

            rollData = slave.getRollData({ testData: test.data, copySystem: true });

            // Slave rating is used for firewall.
            assert.equal(rollData.attributes.firewall.value, 3);
        });

        it('Device in WAN using own attributes due to direct connection', async () => {
            const host = await factory.createItem({ type: 'host', system: { technology: { rating: 5 } } });
            const device = await factory.createItem({ type: 'equipment', system: { technology: { rating: 3, master: host.uuid } } });

            const action = DataDefaults.createData('action_roll', { categories: ['matrix'] });
            const testData = { directConnection: true, action };
            
            const rollData = device.getRollData({ testData, copySystem: true });

            assert.equal(rollData.attributes.firewall.value, 3);
        });

        /** Matrix defense of a device with Willpower + Firewall. */
        function defenseRollData(device: SR5Item, directConnection = false) {
            const action = DataDefaults.createData('action_roll', { categories: ['matrix'] });
            return device.getRollData({ testData: { directConnection, action }, copySystem: true });
        }

        async function createOwnedGun(willpower: number, rating: number) {
            const owner = await factory.createActor({ type: 'character', system: { attributes: { willpower: { base: willpower } } } });
            const [gun] = await owner.createEmbeddedDocuments('Item', [{ type: 'weapon', name: 'Smartgun', system: { technology: { rating } } }]);
            return gun as SR5Item<'weapon'>;
        }

        async function createOwnedDevice(willpower: number, system: Item.CreateData['system']) {
            const owner = await factory.createActor({ type: 'character', system: { attributes: { willpower: { base: willpower } } } });
            const [device] = await owner.createEmbeddedDocuments('Item', [{ type: 'device', name: 'Master', system }]);
            return device as SR5Item<'device'>;
        }

        it('Slaved device of one character using the persona of its master', async () => {
            // The example of SR5 p. 233: 5 + 4 = 9 dice
            const gun = await createOwnedGun(2, 2);
            const deck = await createOwnedDevice(5, {
                category: 'cyberdeck',
                technology: { rating: 3, equipped: true },
                atts: { att4: { att: 'firewall', value: 4 } },
            });
            await deck.addSlave(gun);

            const action = DataDefaults.createData('action_roll', { attribute: 'willpower', attribute2: 'firewall', categories: ['matrix'] });
            const test = await TestCreator.fromAction(action, gun, { showDialog: false, showMessage: false });
            test!.prepareBaseValues();
            test!.calculateBaseValues();
            assert.equal(test!.data.pool.value, 9);
        });

        it('Slaved device using a master that is not a persona device', async () => {
            const gun = await createOwnedGun(2, 2);
            const commlink = await createOwnedDevice(5, { category: 'commlink', technology: { rating: 4 } });
            await commlink.addSlave(gun);

            const rollData = defenseRollData(gun);
            assert.equal(rollData.attributes.willpower.value, 5);
            assert.equal(rollData.attributes.firewall.value, 4);
        });

        it('Slaved device of a character using the ratings of a host', async () => {
            const host = await factory.createItem({ type: 'host', system: { rating: 6 } });
            const gun = await createOwnedGun(3, 2);
            await host.addSlave(gun);

            const rollData = defenseRollData(gun);
            assert.equal(rollData.attributes.firewall.value, 6);
            assert.equal(rollData.attributes.willpower.value, 6);
        });

        it('Slaved device keeping its own ratings when they are higher', async () => {
            const gun = await createOwnedGun(3, 6);
            const commlink = await createOwnedDevice(2, { category: 'commlink', technology: { rating: 1 } });
            await commlink.addSlave(gun);

            const rollData = defenseRollData(gun);
            assert.equal(rollData.attributes.willpower.value, 6);
            assert.equal(rollData.attributes.firewall.value, 6);
        });

        it('Slaved device using its owner but not its master due to direct connection', async () => {
            const gun = await createOwnedGun(3, 2);
            const commlink = await createOwnedDevice(5, { category: 'commlink', technology: { rating: 4 } });
            await commlink.addSlave(gun);

            const rollData = defenseRollData(gun, true);
            assert.equal(rollData.attributes.willpower.value, 3);
            assert.equal(rollData.attributes.firewall.value, 2);
        });

        it('Slaved device keeping its own ratings after defending with those of its master', async () => {
            const gun = await createOwnedGun(2, 2);
            const commlink = await createOwnedDevice(5, { category: 'commlink', technology: { rating: 4 } });
            await commlink.addSlave(gun);

            const pool = async (test: Awaited<ReturnType<typeof TestCreator.fromAction>>) => {
                test!.prepareBaseValues();
                test!.calculateBaseValues();
                return test!.data.pool.value;
            };
            const options = { showDialog: false, showMessage: false };
            const action = DataDefaults.createData('action_roll', { attribute: 'willpower', attribute2: 'firewall', categories: ['matrix'] });
            assert.equal(await pool(await TestCreator.fromAction(action, gun, options)), 9);

            assert.equal(gun.system.attributes.willpower.value, 2);
            assert.equal(gun.system.attributes.firewall.value, 2);
            assert.equal(gun.system.attributes.rating.value, 2);

            // Matrix damage is resisted with Device Rating + Firewall of the device itself.
            const resistAction = DataDefaults.createData('action_roll', {
                test: 'MatrixResistTest', attribute: 'rating', attribute2: 'firewall', categories: ['resist_matrix'],
            });
            assert.equal(await pool(await TestCreator.fromAction(resistAction, gun, options)), 4);

            const direct = defenseRollData(gun, true);
            assert.equal(direct.attributes.firewall.value, 2);
        });

        it('Device on a grid using owner attributes', async () => {
            const grid = await factory.createItem({ type: 'grid' });
            const gun = await createOwnedGun(3, 5);
            await grid.addSlave(gun);

            const rollData = defenseRollData(gun);
            assert.equal(rollData.attributes.willpower.value, 3);
            assert.equal(rollData.attributes.firewall.value, 5);
        });

        it('Calculate Decker in foundation');
    });

    /**
     * Rigging related value resolutions based on vehicle mode.
     */
    describe('Rigging Tests', () => {
        it('Calculate vehicle values for autopilot');
        it('Calculate vehicle values for rigged in');
        it('Calculate vehicle values for remote controlled');
    });


    /**
     * Magic related value resolution based on astral / physical.
     */
    describe('Astral Tests', () => {
        it('Calculate Magician in physical world');
        it('Calculate Magician in astral world');
    });
};
