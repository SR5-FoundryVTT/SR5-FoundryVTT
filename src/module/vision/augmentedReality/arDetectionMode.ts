import AugmentedRealityFilter from './arFilter';
import { MatrixTraceFlow } from './MatrixTraceFlow';
import { getMatrixIconState, isMatrixOnlyIcon } from './matrixIcon';
import {
    getPhysicalTargetActor,
    hasPhysicalPresence,
    isAstralProjectionSource,
} from '@/module/vision/physicalVision/physicalDetectionMode';

type DetectionArgs = Parameters<foundry.canvas.perception.DetectionMode['_canDetect']>;

/** SR5#235 icons within 100 m of a user are spotted automatically. */
export const AUGMENTED_REALITY_RANGE_METERS = 100;

const isTracedBy = (
    visionSource: DetectionArgs[0],
    target: DetectionArgs[1],
) => {
    const viewer = (visionSource?.object as foundry.canvas.placeables.Token | null | undefined)?.actor;
    const actor = getPhysicalTargetActor(target);
    return !!viewer && !!actor && viewer !== actor && MatrixTraceFlow.isTraced(viewer, actor);
};

/**
 * Augmented reality overlays the Matrix on what its user sees (SR5#229).
 *
 * Spotting an icon doesn't tell where its device is; only a successful Trace Icon does (SR5#243). So for anything
 * with a body this mode only detects traced icons, wherever they are and whatever hides their owner from sight.
 * Icons of tokens the viewer already sees get their brackets from the SenseFilterResolver, within this mode's range.
 *
 * A persona without a body, like a sprite or IC, is nothing but its icon, so no other sense ever shows it. Spotted
 * automatically within range while not running silent (SR5#235), it is detected here as well.
 *
 * Astral forms share their body's icon and a manifesting being can't be recorded by technology (SR5#314), so
 * neither shows up.
 */
export default class AugmentedRealityVisionDetectionMode extends foundry.canvas.perception.DetectionMode {

    static override getDetectionFilter() {
        return AugmentedRealityFilter.located();
    }

    override _canDetect(...args: DetectionArgs) {
        const [visionSource, target] = args;
        if (isAstralProjectionSource(visionSource)) return false;
        const iconOnly = isMatrixOnlyIcon(target);
        if (!iconOnly && !hasPhysicalPresence(target)) return false;
        const viewer = (visionSource?.object as foundry.canvas.placeables.Token | null | undefined)?.actor;
        const actor = getPhysicalTargetActor(target);
        if (!viewer || !actor || viewer === actor) return false;
        if (MatrixTraceFlow.isTraced(viewer, actor)) return true;
        return iconOnly && getMatrixIconState(actor) === 'visible';
    }

    /** A trace lasts as long as a mark does, at any distance; an icon merely spotted needs to be in range. */
    override _testRange(...args: Parameters<foundry.canvas.perception.DetectionMode['_testRange']>) {
        const [visionSource, , target] = args;
        return isTracedBy(visionSource, target) || super._testRange(...args);
    }
}
