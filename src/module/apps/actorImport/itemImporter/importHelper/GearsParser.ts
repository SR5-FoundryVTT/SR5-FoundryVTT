import { ExtractItemType } from '../Parser';
import { SimpleParser } from './SimpleParser';
import { SinParser } from '../bioImport/SinParser';
import { AmmoParser } from '../weaponImport/AmmoParser';
import { DeviceParser } from '../matrixImport/DeviceParser';
import { ProgramParser } from '../matrixImport/ProgramParser';
import { ImportHelper as IH } from '@/module/apps/itemImport/helper/ImportHelper';

type GearType = ExtractItemType<'gears', 'gear'>;
type ItemType = GearType[] | GearType | undefined;

export class GearsParser {
    async parseItems(itemsData: ItemType) {
        const allGears = IH.getArray(itemsData);
        const devices: typeof allGears = [];
        const sins: typeof allGears = [];
        const ammos: typeof allGears = [];
        const programs: typeof allGears = [];
        const gears: typeof allGears = [];

        const programCategories = ['Common Programs', 'Hacking Programs', 'Software', 'Autosofts'] as const;
        const excludedNames = ['grenade', 'minigrenade', 'rocket'] as const;

        for (const g of allGears) {
            if (excludedNames.some(prefix => (g.name_english || '').toLowerCase().startsWith(prefix))) continue;

            if (g.iscommlink === "True")
                devices.push(g);
            else if (g.issin === "True")
                sins.push(g);
            else if (g.isammo === "True")
                ammos.push(g);
            else if (programCategories.includes(g.category_english as (typeof programCategories)[number]))
                programs.push(g);
            else
                gears.push(g);
        }

        return [
            ...(await new AmmoParser().parseItems(ammos)),
            ...(await this.parseDevices(devices)),
            ...(await new SinParser().parseItems(sins)),
            ...(await new ProgramParser().parseItems(programs)),
            ...(await new SimpleParser('equipment').parseItems(gears)),
        ];
    }

    /**
     * Parse devices, together with the autosofts that run on a Rigger Command Console.
     */
    private async parseDevices(devices: GearType[]) {
        const items: Item.CreateData[] = [];

        for (const device of devices) {
            const [item] = await new DeviceParser().parseItems(device);
            if (!item) continue;
            items.push(item);
            if (item.system.category !== 'rcc') continue;

            const children = IH.getArray(device.children?.gear) as GearType[];
            const autosofts = await new ProgramParser().parseItems(children.filter(child => child.category_english === 'Autosofts'));
            for (const autosoft of autosofts)
                autosoft.system.technology.master = `Item.${item._id}`;
            items.push(...autosofts);
        }

        return items;
    }
}
