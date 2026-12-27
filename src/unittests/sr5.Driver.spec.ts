import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { SR5TestFactory } from './utils';
import { TestCreator } from '@/module/tests/TestCreator';
import { SR5 } from '@/module/config';

export const shadowrunDriver = (context: QuenchBatchContext) => {
    const factory = new SR5TestFactory();
    const { describe, it, after } = context;
    const assert: Chai.AssertStatic = context.assert;

    after(async () => { await factory.destroy(); });

    const testOptions = { showDialog: false, showMessage: false };

    const createDriver = async () => {
        const actor = await factory.createActor({ type: 'character',
            system: {
                attributes: {
                    intuition: { base: 5, },
                    reaction: { base: 3, },
                    agility: { base: 3, },
                    logic: { base: 5, }
                }
            }
        });

        const gunnery = actor.items.get(actor.system.skills.active.gunnery?.id);
        await gunnery?.update({ system: { skill: { rating: 5 }}});
        const pilot_ground_craft = actor.items.get(actor.system.skills.active.pilot_ground_craft?.id);
        await pilot_ground_craft?.update({ system: { skill: { rating: 5 }} });

        return actor;
    }

    const createVehicle = async () => {
        return await factory.createActor({ type: 'vehicle', system: {controlMode: 'remote', vehicleType: 'ground'} });
    }

    describe('Driver Stats', () => {
        it('Can join and leave of a Vehicle', async () => {
            const driver = await createDriver();
            const vehicle = await createVehicle();
            await vehicle.addVehicleDriver(driver.uuid);

            assert.isTrue(vehicle.isControlledByDriver());
            assert.isTrue(vehicle.isControlledByDriver('remote'));
            assert.isFalse(vehicle.isControlledByDriver('manual'));
            assert.isFalse(vehicle.isControlledByDriver('rigger'));

            await vehicle.removeVehicleDriver();
            assert.isFalse(vehicle.isControlledByDriver());
            assert.isFalse(vehicle.isControlledByDriver('remote'));
        });

        it('explains that a vehicle cannot drive itself', async () => {
            const vehicle = await createVehicle();
            const notifications = ui.notifications as any;
            const warnings: [string, { localize?: boolean } | undefined][] = [];
            notifications.warn = (message: string, options?: { localize?: boolean }) => { warnings.push([message, options]); };

            try {
                await vehicle.addVehicleDriver(vehicle.uuid);
            } finally {
                delete notifications.warn;
            }

            assert.isFalse(vehicle.hasDriver());
            assert.lengthOf(warnings, 1);
            const [message, options] = warnings[0];
            const text = options?.localize ? game.i18n.localize(message) : message;
            assert.strictEqual(text, game.i18n.localize('SR5.Notifications.VehicleCannotBeOwnDriver'));
            assert.notStrictEqual(text, 'SR5.Notifications.VehicleCannotBeOwnDriver');
        });

        it('Drive a Vehicle Remotely', async () => {
            const driver = await createDriver();
            const vehicle = await createVehicle();
            await vehicle.addVehicleDriver(driver.uuid);

            const test = await TestCreator.fromPackAction(SR5.packNames.GeneralActionsPack, 'drone_pilot_vehicle', vehicle, testOptions);
            assert.notEqual(test, undefined);
            await test!.execute();
            // The driver's Reaction + Pilot Ground Craft.
            assert.equal(test!.pool.value, 8);
        });

        it('Drive a Vehicle Manually', async () => {
            const driver = await createDriver();
            const vehicle = await createVehicle();
            await vehicle.update({system: {controlMode: 'manual'}});
            await vehicle.addVehicleDriver(driver.uuid);

            const test = await TestCreator.fromPackAction(SR5.packNames.GeneralActionsPack, 'drone_pilot_vehicle', vehicle, testOptions);
            assert.notEqual(test, undefined);
            await test!.execute();
            assert.equal(test!.pool.value, 8);
        });
    });
};
