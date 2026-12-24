import { BlankItem, ExtractItemType, Parser } from "../Parser";

export class QualityParser extends Parser<'quality'> {
    protected readonly parseType = 'quality';

    protected parseItem(item: BlankItem<'quality'>, itemData: ExtractItemType<'qualities', 'quality'>) {
        const system = item.system;

        system.type = itemData.qualitytype_english.toLowerCase() as typeof system.type;
        // Chummer only writes levels above 1, so keep the rating of the compendium item otherwise.
        system.rating = Number(itemData.extra) || system.rating;
        system.karma = (Number(itemData.bp) || 0) * Math.max(system.rating, 1);
    }

    protected override parseCategoryFlags(item: BlankItem<'quality'>, itemData: ExtractItemType<'qualities', 'quality'>) {
        return item.system.type;
    }
}
