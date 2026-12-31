import { SR5Actor } from '../actor/SR5Actor';
import { DataDefaults } from '../data/DataDefaults';
import { Helpers } from '../helpers';
import { RiggingRules } from '../rules/RiggingRules';
import { Translation } from '../utils/strings';
import { OpposedTestData } from './OpposedTest';
import { PilotVehicleTest } from './PilotVehicleTest';
import { SuccessTestData, TestOptions } from './SuccessTest';
import { TestCreator } from './TestCreator';

/**
 * A driver tries to keep control of their vehicle, after ramming, being rammed or being cut off.
 * See SR5#203 'Ramming' and SR5#204 'Cut-Off'
 */
export class VehicleControlTest extends PilotVehicleTest {
    override get successLabel(): Translation {
        return 'SR5.TestResults.VehicleControlSuccess';
    }

    override get failureLabel(): Translation {
        return 'SR5.TestResults.VehicleControlFailure';
    }

    /**
     * Which vehicles can get out of control after a failed defense, and the thresholds to prevent that.
     */
    static _getThresholds({ against, sourceUuid, values }: OpposedTestData): { uuid?: string, threshold: number }[] {
        switch (against.type) {
            case 'RammingTest':
                return [{ uuid: against.sourceUuid, threshold: 2 }, { uuid: sourceUuid, threshold: 3 }];
            case 'CutOffTest':
                return [{ uuid: sourceUuid, threshold: values.againstNetHits.value }];
            default:
                return [];
        }
    }

    /**
     * Roll for all of these vehicles the user owns, or only for those with a selected token.
     */
    static override async executeMessageAction(testData: SuccessTestData, messageId: string, options: Partial<TestOptions>) {
        const vehicles: { vehicle: SR5Actor, threshold: number }[] = [];
        for (const { uuid, threshold } of this._getThresholds(testData as unknown as OpposedTestData)) {
            const vehicle = uuid ? await fromUuid(uuid) : undefined;
            if (vehicle instanceof SR5Actor && vehicle.isType('vehicle') && vehicle.isOwner) vehicles.push({ vehicle, threshold });
        }
        if (vehicles.length === 0) {
            ui.notifications?.error('SR5.Errors.CantExecuteTest', { localize: true });
            return;
        }

        const selected = new Set(Helpers.getControlledTokenActors().map(actor => actor?.uuid));
        const selectedVehicles = vehicles.filter(({ vehicle }) => selected.has(vehicle.uuid));

        for (const { vehicle, threshold } of selectedVehicles.length > 0 ? selectedVehicles : vehicles) {
            const action = DataDefaults.createData('action_roll', {
                test: this.name, threshold: { base: threshold }, modifiers: ['global'],
            });
            RiggingRules.applyResolvedAction(
                action, RiggingRules.resolveOpposedActorAction(vehicle, 'vehicle', { limitAttribute: 'handling' })
            );

            const test = await TestCreator.fromAction(action, vehicle, options);
            await test?.execute();
        }
    }
}
