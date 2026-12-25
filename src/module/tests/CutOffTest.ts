import { PilotVehicleTest } from './PilotVehicleTest';

/**
 * A driver forces another vehicle to evade. See SR5#204 'Cut-Off'
 */
export class CutOffTest extends PilotVehicleTest {
    override get canBeExtended() {
        return false;
    }

    override get defeatTests(): string[] {
        return ['VehicleControlTest'];
    }
}
