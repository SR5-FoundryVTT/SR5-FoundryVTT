import { Parser } from '../Parser';
import { CompendiumKey } from '../../importer/Constants';
import { Power } from '../../schema/CritterpowersSchema';
import { ImportHelper as IH } from '../../helper/ImportHelper';
import { CritterPowerCategories } from 'src/module/types/item/CritterPower';
import { WeaponParserBase } from '../weapon/WeaponParserBase';
import { SR5 } from '@/module/config';

const weaponParser = new WeaponParserBase();

export class CritterPowerParser extends Parser<'critter_power'> {
    protected readonly parseType = 'critter_power';

    protected override getSystem(jsonData: Power) {
        const system = this.getBaseSystem();

        let category = jsonData.category._TEXT.toLowerCase();
        category = (category.includes("infected") ? "infected" : category);
        system.category = CritterPowerCategories.includes(category as (typeof CritterPowerCategories)[number])
            ? (category as typeof system.category)
            : "";

        const duration = jsonData.duration ? jsonData.duration._TEXT.toLowerCase() : "";
        if (duration && !(duration in SR5.critterPower.durations))
            console.warn(`Critter power "${jsonData.name?._TEXT}" has the duration "${jsonData.duration?._TEXT}", imported as Special.`);
        system.duration = (!duration || duration in SR5.critterPower.durations ? duration : 'special') as typeof system.duration;

        const range = jsonData.range ? jsonData.range._TEXT : "";
        if (range && !(range in CritterPowerParser.rangeMap))
            console.warn(`Critter power "${jsonData.name?._TEXT}" has the range "${range}", imported as Special.`);
        system.range = CritterPowerParser.rangeMap[range] as typeof system.range ?? 'special';

        const type = jsonData.type ? jsonData.type._TEXT : "";
        system.powerType = CritterPowerParser.typeMap[type] as typeof system.powerType ?? "";

        system.rating = 1;

        const naturalWeapon = jsonData.bonus?.naturalweapon;
        if (naturalWeapon) {
            system.action.type = 'varies';
            system.action.attribute = 'agility';
            system.action.skill = naturalWeapon.useskill._TEXT.replace(/[\s-]/g, '_').toLowerCase();
            system.action.damage = weaponParser.parseDamageData(naturalWeapon.damage._TEXT, naturalWeapon.ap._TEXT, system.action.damage.normal_weapon);

            if (naturalWeapon.accuracy._TEXT.includes('Physical'))
                system.action.limit.attribute = 'physical';
        }

        return system;
    }

    protected override async getFolder(jsonData: Power, compendiumKey: CompendiumKey): Promise<Folder> {
        const rootFolder = "Critter Powers";
        const category = IH.getTranslatedCategory('critterpowers', jsonData.category._TEXT);

        return IH.getFolder(compendiumKey, rootFolder, category);
    }

    protected static readonly rangeMap = {
        'T': 'touch',
        'Touch': 'touch',
        'LOS': 'los',
        'LOS (A)': 'los_a',
        'Self': 'self',
    } as const;

    protected static readonly typeMap = {
        'P': 'physical',
        'M': 'mana',
    } as const;
}
