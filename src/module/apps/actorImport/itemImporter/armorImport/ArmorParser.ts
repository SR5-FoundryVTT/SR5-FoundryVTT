import { BlankItem, ExtractItemType, Parser } from "../Parser";
import { ArmorModParser } from "./ArmorModParser";
import { ImportHelper as IH } from "@/module/apps/itemImport/helper/ImportHelper";

export class ArmorParser extends Parser<'armor'> {
    protected readonly parseType = 'armor';

    protected parseItem(item: BlankItem<'armor'>, itemData: ExtractItemType<'armors', 'armor'>) {
        const system = item.system;
        const armor = system.armor;

        // Chummer includes the armor of equipped modifications, which the item adds itself.
        const modArmor = IH.getArray(itemData.armormods?.armormod)
            .reduce((sum, mod) => sum + (mod.equipped === 'True' ? Number(mod.armor) || 0 : 0), 0);
        armor.base = (parseInt(itemData.armor) || 0) - modArmor;
        armor.accessory = itemData.armor.includes('+');
    }

    protected override async getEmbeddedItems(itemData: ExtractItemType<'armors', 'armor'>): Promise<Item.Source[]> {
        const mods = IH.getArray(itemData.armormods?.armormod);
        const gears = [...mods.flatMap(mod => IH.getArray(mod.gears?.gear)), ...IH.getArray(itemData.gears?.gear)];
        return [
            ...(await new ArmorModParser().parseItems(mods)),
            // Gear that fits into armor is an armor modification in the compendium.
            ...(await new ArmorModParser().parseItems(gears)),
        ] as Item.Source[];
    }
}
