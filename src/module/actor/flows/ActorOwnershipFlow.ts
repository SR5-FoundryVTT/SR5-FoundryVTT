import { SR5Item } from '@/module/item/SR5Item';
import { SR5Actor } from '@/module/actor/SR5Actor';

const { fromUuidSync } = foundry.utils;

/**
 * ActorOwnershipFlow should handle the Ownership of items by actors
 * - This works off of foundry ownership
 */
export const ActorOwnershipFlow = {

    /**
     * Determine if this actor is the owner of the given UUID
     * - this will check for items and for actors in the case of Vehicles/Drones
     * @param actor
     * @param uuid - uuid of the instance to check
     */
    isOwnerOf(actor: SR5Actor, uuid: string): boolean {
        const device = fromUuidSync(uuid);
        if (!device) return false;
        if (device instanceof SR5Item) {
            return this._isOwnerOfItem(actor, device);
        } else if (device instanceof SR5Actor) {
            return this._isOwnerOfActor(actor, device);
        }
        return false;
    },

    _isOwnerOfItem(actor: SR5Actor, device: SR5Item) {
        // check if we are the actorOwner of the item
        return device.actorOwner === actor;
    },

    _isOwnerOfActor(actor: SR5Actor, device: SR5Actor) {
        if (device === actor) return true;
        const vehicle = device.asType('vehicle');
        if (vehicle) {
            if (vehicle.getVehicleDriver() === actor) return true;
            if (vehicle.master && vehicle.master.actorOwner === actor) return true;
            return false;
        }
        const sprite = device.asType('sprite');
        if (sprite) {
            return sprite.getTechnomancer() === actor;
        }
        return false;
    },

    /**
     * Return all world vehicle actors owned by or slaved to the given actor.
     */
    getOwnedVehicles(owner: SR5Actor): SR5Actor<'vehicle'>[] {
        return (game.actors as unknown as SR5Actor[]).filter((actor): actor is SR5Actor<'vehicle'> => {
            if (!actor.isType('vehicle') || actor.compendium) return false;
            return this._isOwnerOfActor(owner, actor)
                || actor.getVehicleDriver()?.uuid === owner.uuid
                || actor.master?.actorOwner?.uuid === owner.uuid;
        });
    }

}
