/** Detection modes the system manages from the senses of an actor. */
const MANAGED_SENSES = ['lowlight', 'thermographic', 'ultrasound', 'augmentedReality'] as const;

/**
 * The managed senses enabled in a token's stored detection modes.
 *
 * Detection modes are stored by id, but data from before Foundry v14 still has them as a list.
 */
export const getManualSenses = (detectionModes: unknown) => {
    if (!detectionModes || typeof detectionModes !== 'object') return [];
    const enabled = new Set(Object.entries(detectionModes as Record<string, { id?: string; enabled?: boolean } | null>)
        .filter(([, mode]) => mode?.enabled)
        .map(([key, mode]) => Array.isArray(detectionModes) ? mode?.id : key));
    return MANAGED_SENSES.filter(id => enabled.has(id));
};
