import { BlankItem, ExtractItemType, Parser } from "../Parser";
import { SR } from "@/module/constants";
import { Helpers } from "@/module/helpers";
import { ImportHelper as IH } from "@/module/apps/itemImport/helper/ImportHelper";
import { WareModParser } from "./WareModParser";

type WareGrade = keyof typeof SR.gradeModifiers;

export class WareParser extends Parser<'bioware' | 'cyberware'> {
    /** Chummer's names of the grades. Any other grade is imported as standard, with the numbers Chummer shows. */
    private static readonly GRADES: Partial<Record<string, WareGrade>> = {
        used: 'used',
        alphaware: 'alpha',
        betaware: 'beta',
        deltaware: 'delta',
        gammaware: 'gamma',
        greyware: 'grey',
    };

    protected readonly parseType: 'bioware' | 'cyberware';

    constructor(parseType: 'bioware' | 'cyberware') {
        super();
        this.parseType = parseType;
    }

    /** The name can have a suffix, like 'Alphaware (Adapsin)'. */
    private static parseGrade(grade: string): WareGrade {
        return WareParser.GRADES[grade.toLowerCase().replace(/\s*\(.*$/, '')] ?? 'standard';
    }

    /** Chummer includes the Essence of the modifications, which the item adds itself. */
    private static ownEssence({ ess, children }: ExtractItemType<'cyberwares', 'cyberware'>): number {
        return IH.getArray(children?.cyberware).reduce((essence, mod) => essence - (Number(mod.ess) || 0), Number(ess) || 0);
    }

    protected parseItem(item: BlankItem<'bioware' | 'cyberware'>, itemData: ExtractItemType<'cyberwares', 'cyberware'>) {
        const system = item.system;
        const technology = system.technology;

        // Cyberware and Bioware have no equipped flag in chummer so it cannot be parsed - we consider it as always equipped
        technology.equipped = true;
        system.capacity.total = Number(itemData.capacity) || 0;

        // Chummer exports its numbers with the grade applied, which the item applies to its base values itself.
        system.grade = WareParser.parseGrade(itemData.grade);
        const modifiers = SR.gradeModifiers[system.grade];
        technology.essence.base = Helpers.roundTo(WareParser.ownEssence(itemData) / modifiers.essence, 4);
        technology.cost.base = Helpers.roundTo(technology.cost.base / modifiers.cost, 4);
        technology.availability.base -= modifiers.avail;

        // Bioware has no wireless feature, so disable it by default
        if (this.parseType === 'bioware') {
            technology.wireless = 'none';
        }
    }

    protected override async getEmbeddedItems(itemData: ExtractItemType<'cyberwares', 'cyberware'>): Promise<Item.Source[]> {
        return [
            ...(await new WareModParser(this.parseType, WareParser.parseGrade(itemData.grade)).parseItems(itemData.children?.cyberware))
        ] as Item.Source[];
    }
}
