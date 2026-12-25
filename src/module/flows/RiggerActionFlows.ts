import { SR5Item } from '@/module/item/SR5Item';
import { SuccessTest } from '@/module/tests/SuccessTest';

export const RIGGER_ACTION_IDS = {
    EWAR_NOISE_REDUCTION: 'FR0zv1LJ3LajQr4V',
} as const;

function matchesActionId(item: SR5Item | undefined, sourceItemUuid: string | undefined, actionId: string): boolean {
    if (item?.id === actionId) return true;
    if (item?._stats.compendiumSource?.endsWith(actionId)) return true;
    return sourceItemUuid?.endsWith(actionId) ?? false;
}

/**
 * Handles Rigger & Vehicle Action outcome flows and state/status/active effect applications.
 */
export const RiggerActionFlows = {
    /**
     * Process test completion and dispatch to specific rigger action handlers.
     */
    async processTestOutcome(test: SuccessTest) {
        if (!test) return;

        // Process E-War Noise Reduction
        await RiggerActionFlows.handleEWarNoiseReduction(test);
    },

    /**
     * Electronic Warfare: Noise Reduction outcome.
     * When successful, applies temporary ActiveEffect providing noise reduction equal to net hits.
     */
    async handleEWarNoiseReduction(test: SuccessTest) {
        if (test.opposing) return;

        const isNoiseReduction = matchesActionId(test.item, test.data?.sourceItemUuid, RIGGER_ACTION_IDS.EWAR_NOISE_REDUCTION);

        if (isNoiseReduction && test.success && test.actor) {
            const netHits = test.netHits?.value ?? test.hits.value;
            if (netHits <= 0) return;

            // Apply active effect with 1 combat round duration
            await test.actor.createEmbeddedDocuments('ActiveEffect', [{
                name: game.i18n.localize('SR5.Rigger.EWarNoiseReductionEffect'),
                img: 'systems/shadowrun5e/dist/icons/redist/waveform.svg',
                origin: test.actor.uuid,
                duration: { value: 1, units: 'rounds', expiry: 'roundStart' },
                system: {
                    targets: [{ id: 'noise', applyTo: 'modifier' }],
                    changes: [
                        { key: 'noise.noise_reduction', type: 'add', value: String(netHits), target: 'noise' }
                    ]
                }
            }]);

            ui.notifications?.info(game.i18n.format('SR5.Rigger.EWarNoiseReductionSuccess', {
                actor: test.actor.name,
                hits: String(netHits)
            }));
        }
    },
};
