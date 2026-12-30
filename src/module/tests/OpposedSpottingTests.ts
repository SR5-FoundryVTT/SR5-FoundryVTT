import { OpposedMatrixTest } from './OpposedMatrixTest';
import { MatrixSpottingFlow } from '../vision/augmentedReality/MatrixSpottingFlow';

/** SR5#235: a successful Hide loses the icon for this observer only. */
export class OpposedHideTest extends OpposedMatrixTest {
    override async processFailure() {
        const viewer = this.persona ?? this.actor;
        if (viewer && this.against.actor) await MatrixSpottingFlow.lose(viewer, this.against.actor);
    }
}

/** SR5#235,240: a successful Matrix Perception finds an icon again that hid from the observer. */
export class OpposedMatrixPerceptionTest extends OpposedMatrixTest {
    override async processFailure() {
        const target = this.persona ?? this.actor;
        if (target && this.against.actor) await MatrixSpottingFlow.find(this.against.actor, target);
    }
}

/** SR5#235,240: a successful Jack Out ends the persona's spotting session. */
export class OpposedJackOutTest extends OpposedMatrixTest {
    override async processFailure() {
        if (this.against.actor) await MatrixSpottingFlow.endSession(this.against.actor);
    }
}
