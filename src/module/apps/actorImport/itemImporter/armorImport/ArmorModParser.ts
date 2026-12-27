import { BlankItem, ExtractItemType, Parser, Unwrap } from "../Parser";
import { Parser as ItemParser } from "@/module/apps/itemImport/parser/Parser";

type ArmorModType = Unwrap<NonNullable<ExtractItemType<'armors', 'armor'>['armormods']>['armormod']>;

/**
 * Parses armor modifications and gear stored in armor.
 */
export class ArmorModParser extends Parser<'modification'> {
    protected readonly parseType = 'modification';

    protected parseItem(item: BlankItem<'modification'>, itemData: ArmorModType | ExtractItemType<'gears', 'gear'>) {
        const system = item.system;
        system.type = 'armor';

        if ('armor' in itemData)
            system.mod_armor.value = Number(itemData.armor) || 0;

        // The armor's exported availability already includes its modifications.
        if ('included' in itemData && itemData.included === 'True')
            ItemParser.includeInParent(item as unknown as Item.Source);
        else
            ItemParser.dropChanges(item as unknown as Item.Source, ['parent_item']);
    }
}
