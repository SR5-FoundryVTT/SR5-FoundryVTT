import {SuccessTest} from "./SuccessTest";
import {ModifiableValue} from "../mods/ModifiableValue";

export class NaturalRecoveryStunTest extends SuccessTest {
    /**
     * The physical body retains its own attributes during projection. See SR5#313,315.
     */
    static override usesPhysicalBody(): boolean {
        return true;
    }

    override prepareBaseValues() {
        super.prepareBaseValues();
        this.prepareThreshold();
    }

    override get testCategories(): Shadowrun.ActionCategories[] {
        return ['recovery', 'recovery_stun']
    }

    /**
     * A recovery test has its damage track as a threshold.
     */
    prepareThreshold() {
        if (!this.actor) return;

        const threshold = new ModifiableValue(this.threshold);
        if (this.extendedRoll && threshold.get('SR5.StunTrack') !== undefined) return;

        const track = this.actor.getStunTrack();
        const boxes = track?.value || 0;

        threshold.addUniqueBase('SR5.StunTrack', boxes)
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

        await this.actor.healStunDamage(this.unappliedHits);
    }
}
