import { ActorSchema } from "../ActorSchema";
import { Sanitizer } from "@/module/sanitizer/Sanitizer";
import { IconAssign } from "../../iconAssigner/IconAssign";
import { DataDefaults, SystemEntityType } from "src/module/data/DataDefaults";
import { ImportHelper as IH } from "@/module/apps/itemImport/helper/ImportHelper";
import { ItemAvailabilityFlow } from "@/module/item/flows/ItemAvailabilityFlow";
import { Migrator } from "@/module/migrator/Migrator";

export type ItemSystems = SystemEntityType & Item.ConfiguredSubType;

export type BaseType = {
    suid?: string;
    sourceid?: string | string[];
    name: string | null;
    name_english?: string;
    fullname?: string;
    fullname_english?: string;
    source?: string | null;
    page?: string | null;
    description?: string | null;
    notes?: string | null;
    rating?: string | null;
    maxrating?: string | null;
    avail?: string | null;
    qty?: string | null;
    owncost?: string | null;
    equipped?: "True" | "False" | null;
    conditionmonitor?: string | null;
    conceal?: string | null;
    rawconceal?: string | null;
    category_english?: string | null;
};

export type Unwrap<T> = T extends Array<infer U> ? U : T;
export type ExtractItemType<
    FieldKey extends keyof ActorSchema,
    InnerKey extends keyof NonNullable<ActorSchema[FieldKey]>
> = Unwrap<NonNullable<ActorSchema[FieldKey]>[InnerKey]>;

export type BlankItem<T extends ItemSystems> = ReturnType<Parser<T>["createItem"]>;
type CacheType = Awaited<ReturnType<foundry.documents.collections.CompendiumCollection<'Item'>['getIndex']>>;

export abstract class Parser<T extends ItemSystems> {
    protected abstract readonly parseType: T;
    static readonly DEFAULT_NAME = "Unnamed";
    static compendiumCache = new Map<string, CacheType>();

    protected createItem(itemData: BaseType) {
        type FlagType = NonNullable<NonNullable<Item.CreateData['flags']>['shadowrun5e']>;
        return {
            name: itemData.fullname ?? itemData.name ?? Parser.DEFAULT_NAME,
            type: this.parseType,
            img: null as string | null,
            _id: foundry.utils.randomID(),
            // Foundry doesn't add a version to nested items, as they are stored in a flag.
            _stats: { systemVersion: Migrator.migrationVersion },
            flags: { shadowrun5e: {} as FlagType },
            system: DataDefaults.baseSystemData(this.parseType),
        } satisfies Item.CreateData;
    }

    /**
     * Attempts to retrieve an item from the compendium packs based on the provided item data.
     * Tries to match by suid/sourceid (guid) first, then by name or name_english.
     * Returns a blank item if not found.
     */
    protected async getItemFromCompendium(itemData: BaseType): Promise<BlankItem<T> | null> {
        const guid = itemData.suid ?? IH.getArray(itemData.sourceid)[0] ?? null;
        const itemIdFromGuid = guid ? IH.guidToId(guid) : null;

        for (const [packId, indexes] of Parser.compendiumCache.entries()) {
            const itemIndex =  indexes.find(e => e._id === itemIdFromGuid && e.type === this.parseType)
                            ?? indexes.find(e => e.name === itemData.name && e.type === this.parseType)
                            ?? indexes.find(e => e.name === itemData.name_english && e.type === this.parseType);

            if (itemIndex) {
                const pack = game.packs.get(packId) as foundry.documents.collections.CompendiumCollection<"Item"> | undefined;
                const item = await pack?.getDocument(itemIndex._id);
                if (item)
                    return game.items.fromCompendium(item) as Item.CreateData as BlankItem<T>;
            }
        }

        return null;
    }

    protected parseDescription(item: BlankItem<T>, itemData: BaseType) {
        const description = item.system.description;
        description.value = itemData.notes ?? itemData.description ?? description.value;

        if (itemData.source && itemData.page)
            description.source = `${itemData.source} ${itemData.page}`;
    }

    protected parseTechnology(item: BlankItem<T>, itemData: BaseType) {
        if (!('technology' in item.system)) return;
        const technology = item.system.technology;

        if (itemData.rating != null)
            technology.rating = Number(itemData.rating) || 0;

        if (itemData.maxrating != null)
            technology.max_rating = Number(itemData.maxrating) || 0;

        if (itemData.avail != null)
            Object.assign(technology.availability, ItemAvailabilityFlow.parseAvailabilityString(itemData.avail));

        if (itemData.qty != null)
            technology.quantity = Number(itemData.qty) || 0;

        if (itemData.owncost != null)
            technology.cost.base = Number(itemData.owncost.replace(/[^\d.-]/g, "")) || 0;

        if (itemData.equipped != null)
            technology.equipped = itemData.equipped === "True";

        if (itemData.conditionmonitor != null)
            technology.condition_monitor.max = Number(itemData.conditionmonitor) || 0;

        if (itemData.rawconceal != null || itemData.conceal != null)
            technology.conceal.base = Number(itemData.rawconceal ?? itemData.conceal) || 0;
    }

    protected parseCategoryFlags(item: BlankItem<T>, itemData: BaseType) {
        return itemData.category_english ?? '';
    }

    /**
     * Read an amount of nuyen as Chummer exports it, for example '5,000', '5.000' or '1 234,5'.
     *
     * The separators depend on the language of the export. Amounts have two decimals at most, so a
     * separator before three digits separates thousands.
     */
    static parseNuyen(text: string | null | undefined): number {
        const [, sign, whole, decimals] = /^(-?)([\d.,]*?)(?:[.,](\d{1,2}))?$/.exec((text ?? '').replace(/[^\d.,-]/g, '')) ?? [];
        return Number(`${sign ?? ''}${whole?.replace(/\D/g, '') || 0}.${decimals ?? 0}`);
    }

    protected parseImportFlags(item: BlankItem<T>, itemData: BaseType) {
        item.system.importFlags = {
            isFreshImport: true,
            sourceid: itemData.suid ?? IH.getArray(itemData.sourceid)[0] ?? '',
            category: this.parseCategoryFlags(item, itemData),
            name: itemData.name_english ?? itemData.name ?? '',
        };
    }

    public async parseItems(itemsData: BaseType[] | BaseType | undefined) {
        if (!itemsData) return [];

        const parsedItems: BlankItem<T>[] = [];

        for (const itemData of IH.getArray(itemsData)) {
            try {
                const fetchedItem = await this.getItemFromCompendium(itemData);
                const item = fetchedItem ?? this.createItem(itemData);
                item._id = foundry.utils.randomID();

                item.name = itemData.fullname ?? itemData.name ?? Parser.DEFAULT_NAME;
                this.parseDescription(item, itemData);
                this.parseTechnology(item, itemData);
                this.parseItem(item, itemData);
                this.parseImportFlags(item, itemData);

                item.flags.shadowrun5e.embeddedItems = await this.getEmbeddedItems(itemData);

                if (!item.img)
                    item.img = IconAssign.iconAssign(item);

                const schema = CONFIG["Item"].dataModels[item.type].schema;
                const correctionLogs = Sanitizer.sanitize(schema, item.system);
        
                if (correctionLogs) {
                    console.warn(
                        `Document Sanitized on Actor Importer:\n` +
                        `Name: ${item.name}; Type: ${item.type};\n`
                    );
                    console.table(correctionLogs);
                }

                parsedItems.push(item);
            } catch (error) {
                console.error(`Error parsing item ${itemData.name}:`, error);
            }
        }

        return parsedItems;
    }

    protected abstract parseItem(item: BlankItem<T>, itemData: BaseType): void;
    // oxlint-disable-next-line typescript/require-await -- Default for an async hook that subclasses override with awaiting implementations.
    protected async getEmbeddedItems(_itemData: BaseType): Promise<Item.Source[]> {
        return [] as Item.Source[];
    }
}
