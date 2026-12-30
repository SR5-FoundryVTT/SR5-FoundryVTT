import { DeepReadonly } from "fvtt-types/utils";
import { SYSTEM_NAME, FLAGS } from "../constants";
import { StorageFlow } from "@/module/flows/StorageFlow";
import { RiggerFlow } from "@/module/flows/RiggerFlow";
import { AstralProjectionFlow } from '@/module/vision/astralProjection/AstralProjectionFlow';
import { getProjectionBody, isAstralForm } from '@/module/vision/astralProjection/AstralProjectionState';
import { AstralRegionFlow } from '@/module/vision/astralRegions/AstralRegionFlow';

/**
 * A completed action phase's endpoint in a token's recorded movement history.
 * The index is guarded by movementId when rendered, so markers naturally become
 * inert if an undo replaces or truncates the history.
 */
export type MovementPhaseMarker = {
    combatId: string;
    round: number;
    pass: number;
    waypointIndex: number;
    movementId: string;
};

/**
 * A custom TokenDocument class for the SR5 system.
 * It extends the base functionality to handle system-specific movement rules and data cleanup.
 */
export class SR5TokenDocument extends TokenDocument {
    /** A projected form uses the body's exact actor, including an unlinked body's synthetic ActorDelta. */
    override get actor() {
        const body = isAstralForm(this) ? getProjectionBody(this) : null;
        if (body && body !== this && body.actor) return body.actor;
        return super.actor;
    }

    /**
     * Tracks if a movement operation is in progress to prevent visual flicker in `measureMovementPath`.
     * @private
     */
    #movementInProgress = false;

    override async _preUpdate(...args: Parameters<TokenDocument['_preUpdate']>) {
        this.#movementInProgress = true;
        let result: Awaited<ReturnType<TokenDocument['_preUpdate']>>;

        try {
            result = await super._preUpdate(...args);
        } finally {
            this.#movementInProgress = false;
        }

        return result;
    }

    protected override async _preUpdateMovement(
        ...args: Parameters<TokenDocument['_preUpdateMovement']>
    ) {
        const allowed = await super._preUpdateMovement(...args);
        if (allowed === false) return false;
        if (AstralProjectionFlow.blocksMovement(this, args[0])) {
            AstralProjectionFlow.notifyBlockedMovement();
            return false;
        }
        if (!AstralRegionFlow.blocksMovement(this, args[0])) return allowed;
        AstralRegionFlow.notifyBlockedMovement();
        return false;
    }

    /**
     * Handles system-specific cleanup before the token document is deleted.
     */
    protected override async _preDelete(...args: Parameters<TokenDocument["_preDelete"]>) {
        // A projected form borrows the body's actor, which outlives the form token. Cleaning up its
        // storage references here would disconnect the still living body from its networks and marks.
        // Disconnect from any networks before a token actor is deleted.
        if (this.actor) {
            if (this.actor.isType('vehicle') && this.actor.system.controlMode === 'rigger') {
                const driver = this.actor.getVehicleDriver();
                if (driver) {
                    await RiggerFlow.jumpOut(driver, this.actor);
                }
            }
            if (this.actor.isToken && !isAstralForm(this)) {
                await StorageFlow.deleteStorageReferences(this.actor);
            }
        }

        return super._preDelete(...args);
    }

    /**
     * Measure movement path and assign a movement action ('walk' | 'run' | 'sprint') to each provided waypoint.
     *
     * Behavior:
     * - Delegates mathematical measurement to TokenDocument.measureMovementPath and then annotates the original
     *   waypoints with an action based on the actor's movement thresholds.
     * - Only adjusts waypoint.action when:
     *     - The token's actor exposes movement data,
     *     - The current movementAction is 'walk' (the user is measuring a walking move),
     *     - No movement is currently in progress (to avoid flicker while the token is actually moving).
     * - Uses measured waypoint cost from the computed measurement. If a measured cost is unavailable the waypoint
     *   is left unchanged.
     */
    override measureMovementPath(
        waypoints: TokenDocument.MeasuredMovementWaypoint[],
        options?: TokenDocument.MeasureMovementPathOptions,
    ): foundry.grid.BaseGrid.MeasurePathResult {
        const measurement = super.measureMovementPath(waypoints, options);
        const astralMovement = AstralProjectionFlow.getMovementRates(this);
        const movementData = astralMovement
            ? { walk: { value: astralMovement.walk }, run: { value: astralMovement.run } }
            : this.actor?.system.movement;

        // Abort if actor has no movement data, it's not a standard walk, or movement is in progress.
        if (!movementData || this.movementAction !== "walk" || this.#movementInProgress) {
            return measurement;
        }

        const { walk, run } = movementData;

        for (let i = 0; i < waypoints.length; i++) {
            const waypoint = waypoints[i];
            const cost = measurement.waypoints[i].cost;

            if (!Number.isFinite(cost)) continue;

            if (cost > run.value) {
                waypoint.action = "sprint";
            } else if (cost > walk.value) {
                waypoint.action = "run";
            } else {
                waypoint.action = "walk";
            }
        }

        return measurement;
    }

    /**
     * Clears running and sprinting status effects when movement history is reset.
     */
    override async clearMovementHistory() {
        await super.clearMovementHistory();

        // Phase markers are metadata for the recorded history and must never outlive it.
        if (this.getFlag(SYSTEM_NAME, FLAGS.TokenMovementPhaseMarkers)?.length) {
            await this.unsetFlag(SYSTEM_NAME, FLAGS.TokenMovementPhaseMarkers);
        }

        if (this.actor && game.settings.get(SYSTEM_NAME, FLAGS.TokenAutoRunning)) {
            // Concurrently remove running/sprinting status effects.
            await Promise.all([
                this.actor.toggleStatusEffect("sr5run", { active: false }),
                this.actor.toggleStatusEffect("sr5sprint", { active: false }),
            ]);
        }
    }

    /**
     * A hook handler that automatically applies 'running' or 'sprinting' status effects based on movement distance.
     */
    static async moveToken(
        token: TokenDocument.Implementation,
        movement: DeepReadonly<TokenDocument.MovementOperation>,
        operation: Partial<foundry.abstract.DatabaseBackend.UpdateOperation>,
        user: User.Implementation,
    ): Promise<void> {
        // Perform checks to ensure this logic should run.
        if (game.user.id !== user.id) return;
        if (isAstralForm(token)) return;
        if (!token.actor?.system.movement) return;
        if (!game.settings.get(SYSTEM_NAME, FLAGS.TokenAutoRunning)) return;
        // Foundry only records movement during a started combat.
        // Without it no distance is known, and a status set by hand has to stay.
        if (!token.combatant?.combat?.started) return;

        const { walk, run } = token.actor.system.movement;
        const cost = token.measureMovementPath(token.movementHistory).cost;

        // Determine the required movement state.
        const shouldSprint = cost > run.value;
        const shouldRun = !shouldSprint && cost > walk.value;

        // Concurrently apply the correct status effects.
        await Promise.all([
            token.actor.toggleStatusEffect("sr5run", { active: shouldRun }),
            token.actor.toggleStatusEffect("sr5sprint", { active: shouldSprint }),
        ]);
    }

    /**
     * Mark the final recorded waypoint of this token's current action phase.
     * A marker is replaced when the same combat round and initiative pass are replayed.
     */
    async recordMovementPhaseMarker(combatId: string, round: number, pass: number): Promise<void> {
        const history = this.movementHistory;
        const waypointIndex = history.length - 1;
        const waypoint = history.at(-1);
        if (!waypoint?.movementId) return;

        const markers = this.getFlag(SYSTEM_NAME, FLAGS.TokenMovementPhaseMarkers) ?? [];
        const marker = { combatId, round, pass, waypointIndex, movementId: waypoint.movementId };

        // A phase with no new movement has the same endpoint as the last marked phase.
        if (markers.some(existing =>
            existing.combatId === combatId
            && existing.waypointIndex === marker.waypointIndex
            && existing.movementId === marker.movementId
        )) return;

        const remaining = markers.filter(existing => !(
            existing.combatId === combatId && existing.round === round && existing.pass === pass
        ));

        await this.setFlag(SYSTEM_NAME, FLAGS.TokenMovementPhaseMarkers, [...remaining, marker]);
    }
}
