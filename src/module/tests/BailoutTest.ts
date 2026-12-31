import { RiggerFlow } from '../flows/RiggerFlow';
import { Helpers } from '../helpers';
import { PhysicalResistTest, PhysicalResistTestData } from './PhysicalResistTest';
import { TestOptions } from './SuccessTest';

/**
 * Jump out of a moving vehicle and resist three times its Speed as Stun damage. See R5#179 'Bailout'
 */
export class BailoutTest extends PhysicalResistTest {
    /**
     * Start with the Speed attribute of the vehicle, as its current speed isn't known. The user can change the damage.
     */
    override _prepareData(data: PhysicalResistTestData, options: Partial<TestOptions>): PhysicalResistTestData {
        if (!data.incomingDamage) {
            const vehicle = this.actor ? RiggerFlow.getVehiclesInPlay(this.actor)[0]?.asType('vehicle') : undefined;
            data.incomingDamage = Helpers.createDamageData((vehicle?.system.vehicle_stats.speed.value ?? 0) * 3, 'stun');
        }
        return super._prepareData(data, options);
    }
}
