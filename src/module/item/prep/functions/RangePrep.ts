import { RangeWeaponType } from "src/module/types/item/Weapon";
import { ModifiableValue } from "../../../mods/ModifiableValue";
import { FLAGS, SYSTEM_NAME } from "@/module/constants";
import { SR5Item } from "../../SR5Item";
/**
 * Weapon item data preparation
 */
export const RangePrep = {
    prepareData(range: RangeWeaponType, equippedMods: SR5Item<'modification'>[]) {
        RangePrep.clearMods(range);
        RangePrep.prepareRecoilCompensation(range, equippedMods);
    },

    clearMods(range: RangeWeaponType) {
        range.rc.changes = [];
    },
    /**
     * Prepare a ranged weapons recoil compensation.
     * 
     * @param range The system range data for weapons to be altered.
     * @param equippedMods Those item mods that are equipped.
     */
    prepareRecoilCompensation(range: RangeWeaponType, equippedMods: SR5Item<'modification'>[]) {
        const rangeParts = new ModifiableValue(range.rc);

        const counted = game.settings.get(SYSTEM_NAME, FLAGS.RestrictRecoilAccessories)
            ? RangePrep.bestOfRecoilGroups(equippedMods)
            : equippedMods;
        for (const mod of counted)
            if (mod.system.mod_weapon.rc)
                rangeParts.add(mod.name, mod.system.mod_weapon.rc);

        ModifiableValue.calcTotal(range.rc);
    },

    /**
     * Leave out accessories whose recoil compensation doesn't stack with a better one. See RG#53.
     */
    bestOfRecoilGroups(mods: SR5Item<'modification'>[]) {
        const best = new Map<number, SR5Item<'modification'>>();
        for (const mod of mods) {
            const { rc, rc_group } = mod.system.mod_weapon;
            if (rc_group && rc > (best.get(rc_group)?.system.mod_weapon.rc ?? 0)) best.set(rc_group, mod);
        }

        return mods.filter(mod => !mod.system.mod_weapon.rc_group || best.get(mod.system.mod_weapon.rc_group) === mod);
    }
}
