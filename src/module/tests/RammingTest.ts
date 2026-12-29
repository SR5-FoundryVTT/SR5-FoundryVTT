import { ModifiableValue } from '../mods/ModifiableValue';
import { RiggingRules } from '../rules/RiggingRules';
import { PilotVehicleTest } from './PilotVehicleTest';
import { SuccessTestData } from './SuccessTest';

export interface RammingTestData extends SuccessTestData {
    // Does the vehicle have to use its running rate to reach the target?
    running: boolean
    // The slowest speed in the row of the Ramming Damage Table that was picked, in meters per Combat Turn.
    speed: number
    // The movement rate that speed was picked for.
    speedRate: number
}

/**
 * A vehicle rams somebody. See SR5#203 'Ramming'
 *
 * It's a melee attack: the target defends itself and resists damage as usual, which depends on the speed of the vehicle.
 * Its movement rate is the best guess for that speed, but the user can pick another one.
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

    get runningLabel(): string {
        return game.i18n.format('SR5.Vehicle.Ramming.Running', {
            modifier: String(RammingTest.RunningModifier),
            distance: String(this.actor?.asType('vehicle')?.system.movement.run.value ?? 0),
        });
    }

    get speedOptions(): { value: number, damage: number, label: string }[] {
        const body = this.actor?.asType('vehicle')?.system.attributes.body.value ?? 0;
        return RiggingRules.RammingSpeeds.map(({ min, max }) => {
            const damage = RiggingRules.calculateRammingDV(body, min);
            const speed = max === Infinity ? `${min}+` : `${min}–${max}`;
            return { value: min, damage, label: game.i18n.format('SR5.Vehicle.Ramming.SpeedOption', { speed, damage: String(damage) }) };
        });
    }

    override async prepareDocumentData() {
        await super.prepareDocumentData();

        // These effects only change tests, so the actor itself doesn't list their status.
        this.data.running ??= this.actor?.effects.some(effect => effect.active && ['sr5run', 'sr5sprint'].some(status => effect.statuses.has(status))) ?? false;
    }

    override applyPoolModifiers() {
        super.applyPoolModifiers();

        const modifier = this.data.running ? RammingTest.RunningModifier : 0;
        ModifiableValue.setUnique(this.data.pool, 'SR5.RunningSpeed', modifier);
    }

    override prepareBaseValues() {
        super.prepareBaseValues();

        const vehicle = this.actor?.asType('vehicle');
        if (!vehicle) return;

        const { attributes, movement } = vehicle.system;
        const rate = (this.data.running ? movement.run : movement.walk).value;
        if (this.data.speedRate !== rate) {
            this.data.speedRate = rate;
            this.data.speed = RiggingRules.getRammingSpeed(rate).min;
        }

        this.data.damage.base = RiggingRules.calculateRammingDV(attributes.body.value, this.data.speed);
        this.data.damage.type.value = 'physical';
    }

    override calculateBaseValues() {
        super.calculateBaseValues();
        ModifiableValue.calcTotal(this.data.damage, { min: 0 });
    }
}
