import { SR5 } from '@/module/config';
import { SkillNamingFlow } from '@/module/flows/SkillNamingFlow';
import type { AutosoftType, ProgramSkill } from '@/module/types/item/Program';
import { Constants } from '../importer/Constants';

type VehicleType = keyof typeof SR5.vehicle.types;
type AutosoftData = Pick<Item.SystemOfType<'program'>, 'type' | 'autosoftType' | 'skill' | 'targetModel' | 'targetWeapon'>;

/**
 * Reads the parts of vehicles and autosofts that Chummer only has in their names.
 * All names are the English ones of Chummer's data files.
 */
export const RiggerImportHelper = {
    /**
     * Get the kind of a vehicle, which picks the Pilot skill it is driven with.
     */
    getVehicleType(name: string, category: string): VehicleType {
        const categoryTypes: Record<string, VehicleType | undefined> = Constants.MAP_CATEGORY_TO_VEHICLE_TYPE;
        const droneTypes = Object.entries(Constants.DRONES_BY_VEHICLE_TYPE) as [VehicleType, readonly string[]][];

        return categoryTypes[category] ?? droneTypes.find(([, names]) => names.includes(name))?.[0] ?? 'ground';
    },

    /**
     * Make a program the autosoft with this name.
     * @param selection The weapon, vehicle model or skill the autosoft was written for.
     */
    setAutosoft(system: AutosoftData, name: string, selection = '') {
        const autosoftTypes: Record<string, AutosoftType | undefined> = Constants.MAP_AUTOSOFT_TO_TYPE;

        system.type = 'autosoft';
        system.autosoftType = autosoftTypes[name] ?? '';
        system.targetWeapon = name.startsWith('[Weapon]') ? selection : '';
        system.targetModel = name.startsWith('[Model]') ? selection : '';
        system.skill = name.startsWith('Skill Autosoft') ? this.getActiveSkill(selection) : '';
    },

    /**
     * Find an active skill by its English name, or by its name in the current language.
     */
    getActiveSkill(name: string): ProgramSkill {
        const key = SkillNamingFlow.nameToKey(name);
        const skills = Object.keys(SR5.activeSkills) as (keyof typeof SR5.activeSkills)[];

        return skills.find(skill => skill === key)
            ?? skills.find(skill => SkillNamingFlow.nameToKey(SkillNamingFlow.localizeSkillName(skill)) === key)
            ?? '';
    },
};
