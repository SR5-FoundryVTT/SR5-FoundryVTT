import { MatrixTest } from './MatrixTest';

/**
 * Compensate noise with electronic warfare. See SR5#268 'Compensate for Noise'
 */
export class NoiseReductionTest extends MatrixTest {
    override get canBeExtended() {
        return false;
    }

    /**
     * Every hit reduces the noise until the end of the combat turn.
     */
    override async afterSuccess() {
        await super.afterSuccess();

        // Edge only adds the hits that haven't reduced the noise already.
        const hits = this.repeatsOutcome ? this.unappliedHits : this.hits.value;
        if (hits === 0) return;

        await this.actor.createEmbeddedDocuments('ActiveEffect', [{
            name: game.i18n.localize('SR5.Rigger.EWarNoiseReductionEffect'),
            img: 'systems/shadowrun5e/dist/icons/redist/waveform.svg',
            origin: this.actor.uuid,
            duration: { value: 1, units: 'rounds', expiry: 'roundStart' },
            system: {
                targets: [{ id: 'noise', applyTo: 'modifier' }],
                changes: [{ key: 'noise.noise_reduction', type: 'add', value: String(hits), target: 'noise' }],
            },
        }]);

        ui.notifications?.info(game.i18n.format('SR5.Rigger.EWarNoiseReductionSuccess', {
            actor: this.actor.name, hits: String(hits),
        }));
    }
}
