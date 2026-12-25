import { ModifiableValue } from '../mods/ModifiableValue';
import { RiggingRules } from '../rules/RiggingRules';
import { PilotVehicleTest } from './PilotVehicleTest';
import { SuccessTestData } from './SuccessTest';

export interface RammingTestData extends SuccessTestData {
    // How fast the vehicle has to be to reach its target.
    movement: 'walk' | 'run'
}

/**
 * A vehicle rams somebody. See SR5#203 'Ramming'
 *
 * It's a melee attack: the target defends itself and resists damage as usual, which depends on the speed of the vehicle.
 */
export class RammingTest extends PilotVehicleTest<RammingTestData> {
    static readonly RunningModifier = -3;

    override get canBeExtended() {
        return false;
    }

    override get testCategories(): Shadowrun.ActionCategories[] {
        return ['rigging', 'attack', 'attack_melee'];
    }

    override get _dialogTemplate(): string {
        return 'systems/shadowrun5e/dist/templates/apps/dialogs/ramming-test-dialog.hbs';
    }

    override get defeatTests(): string[] {
        return ['RammerResistTest', 'VehicleControlTest'];
    }

    override get hasDamage(): boolean {
        return this.data.damage.value > 0;
    }

    get movementOptions(): { value: RammingTestData['movement'], label: string }[] {
        const movement = this.actor?.asType('vehicle')?.system.movement;
        const walk = movement?.walk.value ?? 0;
        const run = movement?.run.value ?? 0;
        return [
            { value: 'walk', label: `${game.i18n.localize('SR5.WalkingSpeed')} (${walk}m)` },
            { value: 'run', label: `(${RammingTest.RunningModifier}) ${game.i18n.localize('SR5.RunningSpeed')} (${run}m)` },
        ];
    }

    override async prepareDocumentData() {
        await super.prepareDocumentData();

        const isRunning = ['sr5run', 'sr5sprint'].some(status => this.actor?.statuses.has(status));
        this.data.movement ??= isRunning ? 'run' : 'walk';
    }

    override applyPoolModifiers() {
        super.applyPoolModifiers();

        const modifier = this.data.movement === 'run' ? RammingTest.RunningModifier : 0;
        ModifiableValue.setUnique(this.data.pool, 'SR5.RunningSpeed', modifier);
    }

    override prepareBaseValues() {
        super.prepareBaseValues();

        const vehicle = this.actor?.asType('vehicle');
        if (!vehicle) return;

        const { attributes, movement } = vehicle.system;
        this.data.damage.base = RiggingRules.calculateRammingDV(attributes.body.value, movement[this.data.movement].value);
        this.data.damage.type.value = 'physical';
    }

    override calculateBaseValues() {
        super.calculateBaseValues();
        ModifiableValue.calcTotal(this.data.damage, { min: 0 });
    }
}
