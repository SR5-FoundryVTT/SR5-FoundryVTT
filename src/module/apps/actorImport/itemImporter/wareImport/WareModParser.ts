import { BlankItem, ExtractItemType, Parser } from "../Parser";
import { Parser as ItemParser } from "@/module/apps/itemImport/parser/Parser";
import { SR } from "@/module/constants";
import { Helpers } from "@/module/helpers";

type WareType = 'bioware' | 'cyberware';

export class WareModParser extends Parser<'modification'> {
    protected readonly parseType = 'modification';
    protected wareType: WareType;

    /** @param grade The grade of the ware the modifications are in */
    constructor(wareType: WareType, private readonly grade: keyof typeof SR.gradeModifiers) {
        super();
        this.wareType = wareType;
    }

    protected parseItem(item: BlankItem<'modification'>, itemData: ExtractItemType<'cyberwares', 'cyberware'>) {
        const system = item.system;

        system.type = 'ware';
        system.technology.equipped = true;
        // Chummer exports Essence with the grade applied, which the ware applies to its modifications itself.
        system.essence = Helpers.roundTo((parseFloat(itemData.ess) || 0) / SR.gradeModifiers[this.grade].essence, 4);
        system.slots = parseInt(itemData.capacity.replace(/[[\]]/g, '')) || 0;

        if (this.wareType === 'bioware') {
            system.technology.wireless = 'none';
        }

        // The ware's exported availability already includes its mods.
        ItemParser.dropChanges(item as unknown as Item.Source, ['parent_item']);
    }
}
