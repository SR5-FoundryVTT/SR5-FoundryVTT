import { MatrixSpottingFlow } from './MatrixSpottingFlow';
import AugmentedRealityFilter from './arFilter';
import { MatrixTraceFlow } from './MatrixTraceFlow';
import { getMatrixIconState, isMatrixOnlyIcon } from './matrixIcon';
import { MatrixTargetingFlow } from '@/module/flows/MatrixTargetingFlow';
import {
    getPhysicalTargetActor,
    hasPhysicalPresence,
    isAstralProjectionSource,
} from '@/module/vision/physicalVision/physicalDetectionMode';

type DetectionArgs = Parameters<foundry.canvas.perception.DetectionMode['_canDetect']>;

/**
 * SR5#235: non-silent icons are automatically spotted within 100 m of the user's physical location.
 * #TODO: Silent icons need a Matrix Perception test to be spotted (SR5#241); that spotting is not implemented.
 */
export const AUGMENTED_REALITY_RANGE_METERS = 100;

/** The actors of a viewer and the target it looks at, unless it is looking at itself. */
const getViewerAndTarget = (visionSource: DetectionArgs[0], target: DetectionArgs[1]) => {
    const viewer = (visionSource?.object as foundry.canvas.placeables.Token | null | undefined)?.actor;
    const actor = getPhysicalTargetActor(target);
    return viewer && actor && viewer !== actor ? { viewer, actor } : null;
};

/**
 * Augmented reality overlays the Matrix on what its user sees (SR5#229).
 *
 * Spotting an icon doesn't tell where its device is; only a successful Trace Icon does (SR5#243). So for anything
 * with a body this mode only detects traced icons, wherever they are and whatever hides their owner from sight.
 * SR5#243: Trace Icon reveals the physical location of a device or persona while at least one mark remains.
 * Icons of tokens the viewer already sees get their brackets from the SenseFilterResolver, within this mode's range.
 *
 * A persona without a body, like a sprite or IC, is nothing but its icon, so no other sense ever shows it. Spotted
 * automatically within range while not running silent (SR5#235), it is detected here as well, as long as the networks
 * of viewer and icon allow it (see MatrixRules.iconIsVisibleOnNetwork). A trace shows it regardless.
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
        const pair = getViewerAndTarget(visionSource, target);
        if (!pair) return false;
        if (MatrixTraceFlow.isTraced(pair.viewer, pair.actor)) return true;
        if (!iconOnly || !MatrixTargetingFlow.canSeeIcon(pair.viewer, pair.actor)) return false;
        const state = getMatrixIconState(pair.actor);
        if (MatrixSpottingFlow.isLost(pair.viewer, pair.actor)) return false;
        return state === 'visible' || (state === 'silent' && MatrixSpottingFlow.knows(pair.viewer, pair.actor));
    }

    /**
     * SR5#235,243: range limits initial automatic spotting, not a retained sighting or trace.
     * For a shared host the system treats icon distance as zero.
     */
    override _testRange(...args: Parameters<foundry.canvas.perception.DetectionMode['_testRange']>) {
        const [visionSource, , target] = args;
        const pair = getViewerAndTarget(visionSource, target);
        if (!pair) return false;
        if (MatrixTraceFlow.isTraced(pair.viewer, pair.actor)) return true;
        if (MatrixSpottingFlow.knows(pair.viewer, pair.actor)) return true;
        if (MatrixSpottingFlow.isLost(pair.viewer, pair.actor)) return false;
        if (!MatrixTargetingFlow.sharesHost(pair.viewer, pair.actor) && !super._testRange(...args)) return false;
        // Record only after the automatic spotting range check has passed.
        if (isMatrixOnlyIcon(target) && getMatrixIconState(pair.actor) === 'visible') {
            MatrixSpottingFlow.spot(pair.viewer, pair.actor);
        }
        return true;
    }
}
