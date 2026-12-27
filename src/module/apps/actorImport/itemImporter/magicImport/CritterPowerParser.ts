import { SR5 } from "@/module/config";
import { BlankItem, ExtractItemType, Parser } from "../Parser";

export class CritterPowerParser extends Parser<'critter_power'> {
    protected readonly parseType = 'critter_power';

    protected parseItem(item: BlankItem<'critter_power'>, itemData: ExtractItemType<'critterpowers', 'critterpower'>) {
        const system = item.system;

        // The choice of a power is either its rating or a text, like the element of an Elemental Attack.
        if (/^\d/.test(itemData.extra_english ?? ''))
            system.rating = parseFloat(itemData.extra_english!);

        system.powerType = itemData.type_english === 'P' ? 'physical' : itemData.type_english === 'M' ? 'mana' : '';

        const range = itemData.range_english ?? itemData.range ?? '';
        system.range = range === 'T'
            ? 'touch'
            : range.toLowerCase()
                .replace(/\s+/g, '_')
                .replace(/[()]/g, '') as typeof system.range;

        const duration = (itemData.duration_english ?? itemData.duration ?? '').toLowerCase();
        if (duration === 's')
            system.duration = 'sustained';
        else if (duration === 'i')
            system.duration = 'instant';
        else if (duration === 'p')
            system.duration = 'permanent';
        else if (duration in SR5.critterPower.durations)
            system.duration = duration as typeof system.duration;
    }
}
