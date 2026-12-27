import type { SR5Actor } from '@/module/actor/SR5Actor';
import { RiggingRules } from '@/module/rules/RiggingRules';
import { SituationModifier, SituationalModifierApplyOptions } from './SituationModifier';
import NoiseModifiersSourceData = Shadowrun.NoiseModifiersSourceData;
import NoiseModifiersData = Shadowrun.NoiseModifiersData;

/**
 * Rules application of situation modifiers for matrix.
 */
export class NoiseModifier extends SituationModifier {
    declare source: NoiseModifiersSourceData
    declare applied: NoiseModifiersData
    override type: Shadowrun.SituationModifierType = 'noise'
    reduction = 0;

    addNoiseReduction(amount: number) {
        if (amount > 0) this.reduction += amount;
    }

    override apply(options: SituationalModifierApplyOptions = {}) {
        this.reduction = 0;
        super.apply(options);
        let rccReduction = 0;
        if (this.sourceDocumentIsActor && this.modifiers?.document) {
            const actor = this.modifiers.document as SR5Actor;
            const rcc = RiggingRules.getActiveRCC(actor);
            rccReduction = rcc ? Math.max(0, Number(rcc.system.noise_reduction) || 0) : 0;
        }

        const totalReduction = this.reduction + rccReduction;
        if (this.applied && this.applied.total < 0 && totalReduction > 0) {
            this.applied.total = Math.min(0, this.applied.total + totalReduction);
        }
    }
}
