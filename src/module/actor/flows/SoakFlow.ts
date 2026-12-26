import {SR5Actor} from "../SR5Actor";
import {SR5Item} from '../../item/SR5Item';
import { DamageType } from "src/module/types/item/Action";

export class SoakFlow {
    knocksDown(damage: DamageType, actor: SR5Actor) {
        // TODO: SR5 195 Called Shot Knock Down (Melee Only), requires attacker STR and actually announcing that called shot.
        const gelRoundsEffect = this.isDamageFromGelRounds(damage) ? -2 : 0;  // SR5 434
        const impactDispersionEffect = this.isDamageFromImpactDispersion(damage) ? -2 : 0  // FA 52
        const limit = actor.getLimit('physical');

        if (!limit) return false;

        const effectiveLimit = limit.value + gelRoundsEffect + impactDispersionEffect
        // SR5 194
        const knockedDown = damage.value > effectiveLimit || damage.value >= 10;

        console.log(`Shadowrun5e | Determined target ${actor.id} knocked down status as: ${knockedDown}`, damage, actor);

        return knockedDown;
    }

    isDamageFromGelRounds(damage: DamageType) {
        const uuid = damage.source?.ammoUuid;
        const ammo = uuid ? fromUuidSync(uuid) as SR5Item | null : null;

        return !!ammo && this.isGelRounds(ammo);
    }

    /** Imported ammo is known by its Chummer name, hand made ammo by the item name. */
    private isGelRounds(ammo: SR5Item) {
        return !!ammo.system.importFlags?.name?.startsWith('Ammo: Gel Rounds')
            || ammo.name === game.i18n.localize("SR5.AmmoGelRounds");
    }

    isDamageFromImpactDispersion(_damage: DamageType) {
        // TODO: FA 52. Ammo currently cannot have mods, so not sure how to implement Alter Ballistics idiomatically.
        return false;
    }
}
