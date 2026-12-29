import { SR5Actor } from "../../actor/SR5Actor";
import { SR5ActiveEffect } from "../SR5ActiveEffect";
import { SituationModifier } from "../../rules/modifiers/SituationModifier";
import type { NoiseModifier } from "../../rules/modifiers/NoiseModifier";
import { imageMagnification, lowLightVision, smartlink, thermographicVision, tracerRounds, ultrasound } from "./EnvironmentalChangeFlow";
import { SuccessTest } from "../../tests/SuccessTest";
import { allApplicableDocumentEffects, allApplicableItemsEffects } from "../../effects";

/** Unlike the other handlers, every change counts and brings its own value. */
const noiseReduction = (modifier: SituationModifier | NoiseModifier, _test?: SuccessTest, change?: ActiveEffect.ChangeData) => {
    if ('addNoiseReduction' in modifier) modifier.addNoiseReduction(Number(change?.value) || 0);
};

/**
 * TODO: Documentation.
 * 
 */
export class SituationModifierEffectsFlow<T extends SituationModifier> {
    modifier: T;
    applyHandlers: Record<string, (modifier: any, test?: SuccessTest, change?: ActiveEffect.ChangeData) => void> = {};

    constructor(modifier: T) {
        this.modifier = modifier;

        // Configure handlers for effect change values.
        this.applyHandlers = {
            'low_light_vision': lowLightVision,
            'image_magnification': imageMagnification,
            'tracer_rounds': tracerRounds,
            'smartlink': smartlink,
            'ultrasound': ultrasound,
            'thermographic_vision': thermographicVision,
            'noise_reduction': noiseReduction,
        }
    }

    /**
     * Copied version of SR5Actor.applyActiveEffects to apply effects to situation modifiers.
     * 
     * @param test The test to use during application for context.
     * @returns 
     */
    applyAllEffects(test?: SuccessTest) {
        console.debug('Shadowrun 5e | Applying Situation Modifier Effects', this);
        // const changes: ActiveEffect.ChangeData[] = [];
        const changes: (ActiveEffect.ChangeData & { effect: SR5ActiveEffect; priority: number })[] = [];
        for (const effect of this.allApplicableEffects()) {
            if (!effect.active) continue;

            // Only apply changes assigned to a 'modifier' target. A target may opt to only apply
            // to tests of its parent item via its onlyForItemTest flag.
            const effectChanges = effect.changesForApplyTo('modifier').filter(change => {
                const target = effect.targetForChange(change);
                return !(target?.onlyForItemTest && (test === undefined || effect.parent !== test?.item));
            });
            changes.push(...effectChanges.map(change => {
                const c = foundry.utils.deepClone<typeof changes[number]>(change as unknown as typeof changes[number]);
                c.effect = effect;
                return c;
            }));
        }

        changes.sort((a, b) => a.priority - b.priority);

        console.debug('Shadowrun 5e | Applying Situation Modifier Effect changes', changes);
        for (const change of changes) {
            if (!change.key) continue;
            
            // expect keys in format of <modifierType>.<modifierHandler>
            const changeKeySplit = change.key.split('.') as [string, string];
            if (changeKeySplit.length !== 2) return false;
            const [modifierType, modifierHandler] = changeKeySplit;

            if (modifierType !== this.modifier.type) continue;

            const handler = this.applyHandlers[modifierHandler];
            if (!handler) continue;

            console.debug('Shadowrun 5e | ... applying modifier handler', this.modifier, handler, test);
            handler(this.modifier, test, change);
        }
        return false;
    }

    /**
     * Reduce all actor effects to those applicable to Situational Modifiers.
     * 
     * Since Foundry Core uses a generator, keep this pattern for consistency.
     * @param test An optional SuccessTest implementation to use for context.
     */
    *allApplicableEffects(): Generator<SR5ActiveEffect> {
        if (this.modifier.sourceDocumentIsActor && this.modifier.modifiers?.document) {
            const actor = this.modifier.modifiers.document as SR5Actor;

            for (const effect of allApplicableDocumentEffects(actor, {applyTo: ['modifier']})) {
                yield effect;
            }
            
            for (const effect of allApplicableItemsEffects(actor, {applyTo: ['modifier']})) {
                yield effect;
            }
        }
    }
}