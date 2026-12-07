import { BlankItem, ExtractItemType, Parser, Unwrap } from "../Parser";
import { Parser as ItemParser } from "@/module/apps/itemImport/parser/Parser";
import { RiggingRules } from "@/module/rules/RiggingRules";

export default class VehicleModsParser extends Parser<'modification'> {
    protected readonly parseType = 'modification';

    protected parseItem(
        item: BlankItem<'modification'>,
        itemData: Unwrap<NonNullable<ExtractItemType<'vehicles', 'vehicle'>['mods']>['mod']>
    ) {
        const system = item.system;
        system.type = 'vehicle';

        if (RiggingRules.isRiggerInterfaceImport({
            sourceId: itemData.sourceid,
            englishName: itemData.name_english,
            fallbackName: itemData.name,
        }))
            system.mod_vehicle.is_rigger_interface = true;

        // The vehicle's exported stats already include its mods' bonuses.
        if (itemData.included === 'True')
            ItemParser.includeInParent(item as unknown as Item.Source, { parentStats: true });
        else
            ItemParser.dropChanges(item as unknown as Item.Source, ['actor']);
    }
}
