import type { SR5Actor } from '@/module/actor/SR5Actor';
import { SYSTEM_NAME } from '@/module/constants';
import { SocketMessageFlow } from '@/module/flows/SocketMessageFlow';
import { MatrixTraceFlow } from './MatrixTraceFlow';

/**
 * SR5#235 Spotting Duration. Keep automatic sightings local to the observing client.
 * A sighting grants icon visibility only. Never use it as a physical position.
 *
 * Icons that hid from a viewer are stored on the viewer. They stay lost, also to automatic spotting, until the
 * viewer finds them with Matrix Perception (SR5#240) or either side starts a new Matrix session.
 */
export class MatrixSpottingFlow {
    private static readonly sightings = new WeakMap<SR5Actor, Map<string, string>>();

    private static session(actor: SR5Actor) {
        return actor.getFlag?.(SYSTEM_NAME, 'matrixSession') ?? '';
    }

    /** The Matrix sessions a sighting, or the loss of an icon, lasts for. */
    private static sessions(viewer: SR5Actor, target: SR5Actor) {
        return `${this.session(viewer)}:${this.session(target)}`;
    }

    /** Unlinked tokens share the id of their base actor, so icons are told apart by uuid. Flag keys can't contain dots. */
    private static lostKey(iconUuid: string) {
        return iconUuid.replaceAll('.', '-');
    }

    static knows(viewer: SR5Actor, target: SR5Actor) {
        const id = MatrixTraceFlow.iconUuid(target);
        if (!id) return false;
        if (viewer.getMarksPlaced(id) > 0) return true;
        if (this.isLost(viewer, target)) return false;
        return this.sightings.get(viewer)?.get(id) === this.sessions(viewer, target);
    }

    /** Whether the target hid from the viewer. An icon the viewer has a mark on can't hide (SR5#240). */
    static isLost(viewer: SR5Actor, target: SR5Actor) {
        const id = MatrixTraceFlow.iconUuid(target);
        if (!id || viewer.getMarksPlaced(id) > 0) return false;
        const lost = viewer.getFlag?.(SYSTEM_NAME, 'lostIcons') as Record<string, string> | undefined;
        return lost?.[this.lostKey(id)] === this.sessions(viewer, target);
    }

    static spot(viewer: SR5Actor, target: SR5Actor) {
        const id = MatrixTraceFlow.iconUuid(target);
        if (!id || this.isLost(viewer, target)) return;
        let seen = this.sightings.get(viewer);
        if (!seen) this.sightings.set(viewer, seen = new Map());
        seen.set(id, this.sessions(viewer, target));
    }

    static async endSession(actor: SR5Actor) {
        await SocketMessageFlow.updateActor(actor, { [`flags.${SYSTEM_NAME}.matrixSession`]: foundry.utils.randomID() });
    }

    static async lose(viewer: SR5Actor, target: SR5Actor) {
        const id = MatrixTraceFlow.iconUuid(target);
        if (!id || viewer.getMarksPlaced(id) > 0) return;
        await SocketMessageFlow.updateActor(viewer, {
            [`flags.${SYSTEM_NAME}.lostIcons.${this.lostKey(id)}`]: this.sessions(viewer, target),
        });
    }

    /** Let the viewer spot an icon again that hid from it. */
    static async find(viewer: SR5Actor, target: SR5Actor) {
        const id = MatrixTraceFlow.iconUuid(target);
        if (!id || !this.isLost(viewer, target)) return;
        await SocketMessageFlow.updateActor(viewer, { [`flags.${SYSTEM_NAME}.lostIcons.-=${this.lostKey(id)}`]: null });
    }
}
