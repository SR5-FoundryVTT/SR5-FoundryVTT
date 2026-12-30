import {SuccessTest} from "./SuccessTest";
import {ModifiableValue} from "../mods/ModifiableValue";

export class NaturalRecoveryPhysicalTest extends SuccessTest {
    /**
     * The physical body retains its own attributes during projection. See SR5#313,315.
     */
    static override usesPhysicalBody(): boolean {
        return true;
    }

    override async execute(): Promise<this> {
        if (!this.actor) return this;
        if (!this.actor.canRecoverPhysicalDamage) {
            ui.notifications?.warn(game.i18n.localize('SR5.Warnings.CantRecoverPhysicalWithStunDamage'));
            return this;
        }

        return super.execute();
    }

    override prepareBaseValues() {
        super.prepareBaseValues();
        this.prepareThreshold();
    }

    override get testCategories(): Shadowrun.ActionCategories[] {
        return ['recovery', 'recovery_physical']
    }

    /**
     * A recovery test has its damage track as a threshold.
     */
    prepareThreshold() {
        if (!this.actor) return;

        const threshold = new ModifiableValue(this.threshold);
        if (this.extendedRoll && threshold.get('SR5.PhysicalTrack') !== undefined) return;

        const track = this.actor.getPhysicalTrack();
        const boxes = (track?.value || 0) + (track?.overflow.value || 0);

        threshold.addUniqueBase('SR5.PhysicalTrack', boxes)
    }

    /**
     * A recovery test will heal on each test iteration
     */
    override async processResults() {
        await super.processResults();

        // Don't bother healing if the actor can't.
        if (!this.actor) return;
        if (!this.actor.hasNaturalRecovery) return;

        // Don't bother healing without hits.
        if (this.unappliedHits === 0) return;

        await this.actor.healPhysicalDamage(this.unappliedHits);
    }
}
