import { Parser } from '../Parser';
import { Mod } from '../../schema/VehiclesSchema';
import { CompendiumKey } from '../../importer/Constants';
import { ImportHelper as IH } from '../../helper/ImportHelper';
import { ChummerFormulaParser } from '../../helper/ChummerFormula';
import { RiggingRules } from '@/module/rules/RiggingRules';

export class VehicleModParser extends Parser<'modification'> {
    protected readonly parseType = 'modification';

    protected override formulaIdentifiers(system: object) {
        return { ...super.formulaIdentifiers(system), ...ChummerFormulaParser.VEHICLE };
    }

    protected override getSystem(jsonData: Mod) {
        const system = this.getBaseSystem();
        system.type = 'vehicle';

        system.modification_category = jsonData.category._TEXT?.toLowerCase() as typeof system.modification_category;

        const slots = Number(jsonData.slots._TEXT);
        if (Number.isFinite(slots))
            system.slots = slots;

        if (RiggingRules.isRiggerInterfaceImport({
            sourceId: jsonData.id?._TEXT,
            englishName: jsonData.name?._TEXT,
        }))
            system.mod_vehicle.is_rigger_interface = true;

        return system;
    }

    protected override async getFolder(jsonData: Mod, compendiumKey: CompendiumKey): Promise<Folder> {
        const category = jsonData.category._TEXT;
        const rootFolder = "Vehicle-Mods";
        const folderName = IH.getTranslatedCategory('vehicles', category);

        return IH.getFolder(compendiumKey, rootFolder, folderName);
    }
}
