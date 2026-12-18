import { isAstralProjectionSource, isOpticallyPresent } from '../physicalVision/physicalDetectionMode';

/**
 * Whether lights that grant vision must not reveal the target: it isn't there to physical eyes, or every viewer is
 * a projected form without physical senses. A perceiving body still sees by light.
 */
export const shouldSuppressPhysicalLightVision = (
    target: object | null | undefined,
    visionSources: Iterable<foundry.canvas.sources.PointVisionSource>,
) => {
    if (target instanceof foundry.canvas.placeables.Token && !isOpticallyPresent(target)) return true;
    const activeSources = Array.from(visionSources).filter(source => source.active);
    return activeSources.length > 0 && activeSources.every(source => isAstralProjectionSource(source));
};

export class AstralAwareLightSource extends foundry.canvas.sources.PointLightSource {
    override testVisibility(...args: Parameters<foundry.canvas.sources.PointLightSource['testVisibility']>) {
        if (shouldSuppressPhysicalLightVision(args[0].object, canvas.effects.visionSources)) return false;
        return super.testVisibility(...args);
    }
}
