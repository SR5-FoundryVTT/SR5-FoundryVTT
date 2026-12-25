import { Parser } from "../Parser";
import { CompendiumKey } from "../../importer/Constants";
import { Gear, GearSchema } from "../../schema/GearSchema";
import { ImportHelper as IH } from "../../helper/ImportHelper";
import { RiggerImportHelper } from "../../helper/RiggerImportHelper";

export class ProgramParser extends Parser<'program'> {
    protected readonly parseType = 'program';
    protected readonly categories: GearSchema['categories']['category'];

    constructor(categories: GearSchema['categories']['category']) {
        super(); this.categories = categories;
    }

    private static readonly agentId = '2d8396ff-a4a9-4382-ab69-70d198856e7f';

    /** Chummer's Agent is software, but a program of the agent type. */
    static isAgent(jsonData: Gear): boolean {
        return jsonData.id?._TEXT === ProgramParser.agentId;
    }

    protected override getSystem(jsonData: Gear) {
        const programCategories = {
            'Hacking Programs': 'hacking_program',
            'Common Programs': 'common_program'
        } as const;

        const system = this.getBaseSystem();

        if (jsonData.category._TEXT === 'Autosofts')
            RiggerImportHelper.setAutosoft(system, jsonData.name._TEXT);
        else
            system.type = ProgramParser.isAgent(jsonData) ? 'agent' : programCategories[jsonData.category._TEXT];

        return system;
    }

    protected override async getFolder(jsonData: Gear, compendiumKey: CompendiumKey): Promise<Folder> {
        const categoryData = jsonData.category._TEXT;
        const rootFolder = IH.getTranslatedCategory('gear', 'Software');
        const folderName = IH.getTranslatedCategory("gear", categoryData);

        return IH.getFolder(compendiumKey, rootFolder, folderName);
    }
}
