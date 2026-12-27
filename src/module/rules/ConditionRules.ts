import { SR5Actor } from "../actor/SR5Actor";

export interface DefeatedStatus {
    unconscious: boolean,
    dying: boolean,
    dead: boolean,
}

export const ConditionRules = {
    /**
     * Determine the current defeated status of an actor
     * 
     * @param actor The actor to check out
     */
    determineDefeatedStatus: (actor: SR5Actor): DefeatedStatus => {
        const stun = actor.getStunTrack();
        const physical = actor.getPhysicalTrack();
        const matrix = actor.getMatrixTrack();

        let unconscious = false;
        let dying = false;
        let dead: boolean;

        // Some actor types die differently.
        if (actor.isType('ic', 'sprite')) {
            dead = matrix?.value === matrix?.max;
        } else if (actor.isType('vehicle')) {
            dead = physical?.value === physical?.max;
        } else if (actor.isGrunt()) {
            // A grunt's single monitor takes it out when full, the overflow decides if it dies.
            unconscious = dying = physical?.value === physical?.max;
            dead = dying && physical?.overflow.value === physical?.overflow.max;
        } else {
            unconscious = stun?.value === stun?.max;
            dying = physical?.value === physical?.max;
            dead = dying && physical?.overflow.value === physical?.overflow.max;
        }

        return {
            unconscious, dying, dead
        }
    }
}
