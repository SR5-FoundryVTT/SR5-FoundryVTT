import { isAstralForm } from '@/module/vision/astralProjection/AstralProjectionState';
import { PerceptionResolver } from '@/module/vision/PerceptionResolver';
import { getPhysicalTargetActor, hasPhysicalPresence, isAstralSightSource } from '@/module/vision/physicalVision/physicalDetectionMode';

type DetectionTarget = Parameters<typeof getPhysicalTargetActor>[0];
type AstralViewer = { visionMode?: { id?: string | null } | null; object?: unknown };

/**
 * Whether a vision source senses the astral plane: by perceiving or projecting, or because its actor always does,
 * like spirits and dual-natured critters. Those keep their physical vision mode (SR5#301,395).
 */
export const sensesAstralPlane = (visionSource: AstralViewer | null | undefined) => {
    if (isAstralSightSource(visionSource)) return true;
    const actor = getPhysicalTargetActor(visionSource?.object as DetectionTarget);
    return !!actor && PerceptionResolver.alwaysPerceivesAstrally(actor);
};

/**
 * How a target appears to astral perception (SR5#312).
 *
 * - form: an astral form, like a spirit or a projecting magician, "more colorful and brighter than auras".
 * - awakened: a visibly astrally active being (not a passive Awakened aura).
 * - aura: a living being, "a shining, vibrant, colorful luminescence".
 * - shadow: a non-living thing, "grey, lifeless, and intangible".
 */
export type AstralTier = 'shadow' | 'aura' | 'awakened' | 'form';

export const ASTRAL_TIERS: readonly AstralTier[] = ['shadow', 'aura', 'awakened', 'form'];

/** Essence buckets auras are drawn at, from the dimmest to a full, unaugmented aura. */
export const MAX_ESSENCE_BUCKET = 6;

export interface AstralSignature {
    tier: AstralTier;
    /** Rounded Essence, 1 to 6. Cyberware thins an aura, so lower buckets glow weaker. */
    bucket: number;
}

/** The astral tier of a target, or null for one that doesn't exist on the astral plane, like a sprite. */
export const getAstralTier = (target: DetectionTarget): AstralTier | null => {
    const token = (target as { document?: TokenDocument } | null)?.document;
    const actor = getPhysicalTargetActor(target);
    if ((token instanceof TokenDocument && isAstralForm(token)) || actor?.type === 'spirit') return 'form';

    const astral = actor?.system.visibilityChecks.targets.astral;
    if (astral?.astralActive || (actor && PerceptionResolver.isDualNatured(actor))) return 'awakened';
    if (astral?.hasAura) return 'aura';
    if (astral?.affectedBySpell) return 'aura';
    return hasPhysicalPresence(target) ? 'shadow' : null;
};

export const getAstralSignature = (target: DetectionTarget, fallback: AstralTier | null = null): AstralSignature | null => {
    const tier = getAstralTier(target) ?? fallback;
    if (!tier) return null;
    // SR5#313 Assensing Table: passive viewing reveals neither magical aptitude nor Essence.
    return { tier, bucket: MAX_ESSENCE_BUCKET };
};
