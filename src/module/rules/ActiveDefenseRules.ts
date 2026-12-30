import { SR5Actor } from "../actor/SR5Actor";
import { SR5Item } from "../item/SR5Item";
import { Translation } from "../utils/strings";

/**
 * Everything around SR5#190 'Active Defenses'
 */
export type ActiveDefenseData = Record<string, { label: Translation, value: number | undefined, initMod: number, weapon?: string, limit?: 'physical', disabled?: boolean }>

export const ActiveDefenseRules = {
    /**
     * What active defenses are available for the given item? Based on SR5#190 'Active Defenses'
     * @param item The item used for the attack.
     * @param actor The actor defending against the attack.
     */
    availableActiveDefenses: (item: SR5Item, actor: SR5Actor): ActiveDefenseData => {
        const isRamming = item.getAction()?.test === 'RammingTest';
        // Drivers can't use evasive driving against a ramming vehicle. SR5#205 'Evasive Driving'
        if (isRamming && actor.isType('vehicle')) return {};

        // General purpose active defenses. ()
        const activeDefenses: ActiveDefenseData = {
            full_defense: {
                label: 'SR5.FullDefense',
                value: actor.getFullDefenseAttribute()?.value,
                initMod: -10,
            },
        };

        const dodge: ActiveDefenseData[string] = {
            label: 'SR5.Dodge',
            value: actor.findActiveSkill('gymnastics')?.value,
            initMod: -5,
            limit: 'physical',
        };

        // Nobody can block or parry a vehicle. SR5#203 'Ramming'
        if (isRamming) return { ...activeDefenses, dodge };

        if (!item.isMeleeWeapon()) return activeDefenses;

        // Melee weapon specific active defenses. These add a skill and with it a limit, see SR5#188.
        activeDefenses['dodge'] = dodge;
        activeDefenses['block'] = {
            label: 'SR5.Block',
            value: actor.findActiveSkill('unarmed_combat')?.value,
            initMod: -5,
            limit: 'physical',
        };
        const parry = ActiveDefenseRules.parryWeapon(actor);
        if (parry) {
            activeDefenses['parry'] = {
                label: 'SR5.Parry',
                weapon: parry.weapon.name || '',
                value: parry.skill,
                initMod: -5,
                limit: 'physical',
            };
        }

        return activeDefenses;
    },

    /**
     * The equipped melee weapon an actor is most skilled with. Without skill there is no parry, see SR5#191.
     *
     * Weapons using Unarmed Combat are left out, as defending with that skill is a block.
     */
    parryWeapon: (actor: SR5Actor): { weapon: SR5Item, skill: number } | undefined => {
        return actor.getEquippedWeapons()
            .filter(weapon => weapon.isMeleeWeapon() && weapon.getAction()?.skill !== 'unarmed_combat')
            .map(weapon => ({ weapon, skill: actor.getSkill(weapon.getAction()?.skill ?? '')?.value ?? 0 }))
            .filter(({ skill }) => skill > 0)
            .sort((a, b) => b.skill - a.skill)[0];
    }
};
