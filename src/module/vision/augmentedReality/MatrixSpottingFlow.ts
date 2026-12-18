import type { SR5Actor } from '@/module/actor/SR5Actor';
import { SYSTEM_NAME } from '@/module/constants';
import { MatrixTraceFlow } from './MatrixTraceFlow';

/**
 * SR5#235 Spotting Duration. Keep automatic sightings local to the observing client.
 * A sighting grants icon visibility only. Never use it as a physical position.
 */
export class MatrixSpottingFlow {
    private static readonly sightings = new WeakMap<SR5Actor, Map<string, string>>();

    private static session(actor: SR5Actor) {
        return actor.getFlag?.(SYSTEM_NAME, 'matrixSession') ?? '';
    }

    static knows(viewer: SR5Actor, target: SR5Actor) {
        const id = MatrixTraceFlow.iconUuid(target);
        if (!id) return false;
        if (viewer.getMarksPlaced(id) > 0) return true;
        const seen = this.sightings.get(viewer)?.get(id);
        return seen !== undefined && seen === this.key(viewer, target);
    }

    static spot(viewer: SR5Actor, target: SR5Actor) {
        const id = MatrixTraceFlow.iconUuid(target);
        if (!id) return;
        let seen = this.sightings.get(viewer);
        if (!seen) this.sightings.set(viewer, seen = new Map());
        seen.set(id, this.key(viewer, target));
    }

    private static key(viewer: SR5Actor, target: SR5Actor) {
        const hidden = viewer.getFlag?.(SYSTEM_NAME, 'lostIcons') as Record<string, string> | undefined;
        return [this.session(viewer), this.session(target), hidden?.[target.id!]].join(':');
    }

    static async endSession(actor: SR5Actor) {
        await actor.setFlag(SYSTEM_NAME, 'matrixSession', foundry.utils.randomID());
    }

    static async lose(viewer: SR5Actor, target: SR5Actor) {
        if (target.id) await viewer.setFlag(SYSTEM_NAME, 'lostIcons', { [target.id]: foundry.utils.randomID() });
    }
}
