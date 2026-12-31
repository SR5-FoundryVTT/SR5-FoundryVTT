import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import type { SR5Item } from '@/module/item/SR5Item';
import type { AutosoftType } from '@/module/types/item/Program';
import { RiggingRules } from '@/module/rules/RiggingRules';
import { ImportHelper } from '@/module/apps/itemImport/helper/ImportHelper';
import { GearImporter } from '@/module/apps/itemImport/importer/GearImporter';
import { VehicleParser } from '@/module/apps/itemImport/parser/vehicle/VehicleParser';
import { GearsParser } from '@/module/apps/actorImport/itemImporter/importHelper/GearsParser';
import { VehicleParser as ActorVehicleParser } from '@/module/apps/actorImport/itemImporter/vehicleImport/VehicleParser';
import { testActor } from './actorImport/Examples/TestActor';
import { RiggerTestFactory } from './RiggerTestFactory';

/** Values as they are read from Chummer's data files. */
const xml = (data: Record<string, string>) =>
    Object.fromEntries(Object.entries(data).map(([key, value]) => [key, { _TEXT: value }]));

class TestVehicleParser extends VehicleParser {
    public override getSystem(jsonData: any) {
        return super.getSystem(jsonData);
    }

    public override getVehicleItems(vehicleName: string, items: any[], itemsData: any) {
        return super.getVehicleItems(vehicleName, items, itemsData);
    }
}

export const shadowrunRiggerImport = (context: QuenchBatchContext) => {
    const factory = new RiggerTestFactory();
    const { describe, it, before, after } = context;
    const assert: Chai.AssertStatic = context.assert;

    after(async () => { await factory.destroy(); });

    describe('Autosofts in the compendium', () => {
        // An import sorts its items into folders of the compendium. These tests don't need them.
        const getFolder = ImportHelper.getFolder;
        before(() => { ImportHelper.getFolder = async () => ({ id: null }) as unknown as Folder; });
        after(() => { ImportHelper.getFolder = getFolder; });

        const parse = async (name: string) => {
            const gear = xml({ id: foundry.utils.randomID(), name, category: 'Autosofts', rating: '6', avail: 'Rating * 2', cost: 'Rating * 500' });
            const item = await new GearImporter.parserWrap([]).Parse(gear as any, 'Gear');
            return item as unknown as SR5Item<'program'>;
        };

        it('are programs that know what they do', async () => {
            const types: Record<string, AutosoftType> = {
                'Clearsight Autosoft': 'clearsight',
                'Electronic Warfare Autosoft': 'electronic_warfare',
                '[Model] Evasion Autosoft': 'evasion',
                '[Model] Maneuvering Autosoft': 'maneuvering',
                '[Model] Stealth Autosoft': 'stealth',
                '[Weapon] Targeting Autosoft': 'targeting',
                '[Weapon] Melee Autosoft': 'targeting',
                'Smartsoft': '',
            };

            for (const [name, autosoftType] of Object.entries(types)) {
                const item = await parse(name);
                assert.equal(item.type, 'program', name);
                assert.include(item.system, { type: 'autosoft', autosoftType }, name);
            }
        });

        it('are made for the weapon, model or skill a drone comes with', async () => {
            const installed = async (name: string, select: string) => {
                const item = { ...await parse(name), name_english: name };
                const [program] = new TestVehicleParser().getVehicleItems('Drone', [item], { _TEXT: name, $: { rating: '3', select } });
                return program.system as SR5Item<'program'>['system'];
            };

            const targeting = await installed('[Weapon] Targeting Autosoft', 'Stoner-Ares M202');
            assert.equal(targeting.targetWeapon, 'Stoner-Ares M202');
            assert.equal(targeting.technology.rating, 3);
            assert.isTrue(targeting.technology.equipped);

            assert.equal((await installed('[Weapon] Melee Autosoft', 'Sword')).targetWeapon, 'Sword');
            assert.equal((await installed('[Model] Evasion Autosoft', 'Avibras-Nissan AN 822')).targetModel, 'Avibras-Nissan AN 822');
            assert.equal((await installed('Skill Autosoft', 'Automotive Mechanic')).skill, 'automotive_mechanic');
            assert.equal((await installed('Skill Autosoft', 'Legal Codes')).skill, '');
        });
    });

    describe('Autosofts of a character', () => {
        type Gear = NonNullable<Parameters<GearsParser['parseItems']>[0]>;
        const sensorArray = testActor.characters.character.vehicles.vehicle.gears.gear;
        const gear = (data: Record<string, unknown>) => ({ ...sensorArray, ...data }) as unknown as Extract<Gear, unknown[]>[number];
        const autosoft = (name_english: string, data: Record<string, unknown> = {}) => gear({
            name_english, name: name_english, fullname: name_english, category_english: 'Autosofts', rating: '4', ...data,
        });

        it('are programs, made for what was picked in Chummer', async () => {
            const [targeting, stealth, skill] = await new GearsParser().parseItems([
                autosoft('[Weapon] Targeting Autosoft', { extra: 'Ares Alpha' }),
                autosoft('[Model] Stealth Autosoft', { extra: 'MCT Fly-Spy (Minidrone)' }),
                autosoft('Skill Autosoft', { extra: 'First Aid' }),
            ]) as unknown as SR5Item<'program'>[];

            assert.equal(targeting.type, 'program');
            assert.include(targeting.system, { type: 'autosoft', autosoftType: 'targeting', targetWeapon: 'Ares Alpha' });
            assert.equal(targeting.system.technology.rating, 4);
            assert.include(stealth.system, { autosoftType: 'stealth', targetModel: 'MCT Fly-Spy (Minidrone)' });
            assert.include(skill.system, { autosoftType: '', skill: 'first_aid' });
        });

        it('know a skill by its translated name', async () => {
            const translations = foundry.utils.getProperty(game.i18n.translations, 'SR5.Skill') as Record<string, string>;
            const original = translations.FirstAid;

            try {
                translations.FirstAid = 'Erste Hilfe';
                const [skill] = await new GearsParser().parseItems(autosoft('Skill Autosoft', { extra: 'Erste Hilfe' })) as unknown as SR5Item<'program'>[];
                assert.equal(skill.system.skill, 'first_aid');
            } finally {
                translations.FirstAid = original;
            }
        });

        it('run on the RCC they are in', async () => {
            const items = await new GearsParser().parseItems([
                gear({
                    name_english: 'Scratch-Built Junk', name: 'RCC', fullname: 'RCC', iscommlink: 'True',
                    category_english: 'Rigger Command Consoles', devicerating: '3',
                    children: { gear: [autosoft('Clearsight Autosoft'), gear({ name_english: 'Encryption', category_english: 'Common Programs' })] },
                }),
                autosoft('Electronic Warfare Autosoft'),
            ]);
            const rigger = await factory.createActor({ type: 'character', items: items as Item.CreateData[] }, { skipDefaultSkills: true });

            const loaded = RiggingRules.getAllMatchingRCCAutosofts(rigger.items.getName('RCC')!);
            assert.deepEqual(loaded.map(item => item.name), ['Clearsight Autosoft']);
        });
    });

    describe('Imported vehicles', () => {
        const falcon = testActor.characters.character.vehicles.vehicle;
        type ChummerVehicle = Parameters<ActorVehicleParser['parseVehicles']>[1][number];

        const kinds = [
            ['Bikes', 'Evo Falcon-EX', 'ground'],
            ['Hovercraft', 'Nordseewerke Thetis', 'ground'],
            ['Boats', 'Samuvani Criscraft Otter (Sport Cruiser)', 'water'],
            ['Submarines', 'Proteus Lamprey (Sea Sled)', 'water'],
            ['Fixed-Wing Aircraft', 'Artemis Industries Nightwing (Glider)', 'air'],
            ['Rotorcraft', 'Ares Dragon (Cargo Helicopter)', 'air'],
            ['VTOL/VSTOL', 'GMC Banshee (Thunderbird)', 'air'],
            ['LTAV', 'Renegade Works Mothership LAVH', 'air'],
            ['Drones: Medium', 'GM-Nissan Doberman (Medium)', 'ground'],
            ['Drones: Mini', 'MCT Fly-Spy (Minidrone)', 'air'],
            ['Drones: Missile', 'Ares Garuda', 'air'],
            ['Drones: Small', 'Proteus Krake (Small)', 'water'],
            ['Drones: Small', 'MCT Seven (Quad) (Small)', 'walker'],
            ['Drones: Anthro', 'Criado Juan', 'walker'],
            ['Drones: Mini', 'Festo Pigeon 2.0 (Minidrone)', 'exotic'],
        ] as const;

        it('of the compendium use the right Pilot skill', () => {
            for (const [category, name, vehicleType] of kinds) {
                const system = new TestVehicleParser().getSystem(xml({
                    name, category, handling: '3', speed: '3', accel: '1', pilot: '1', sensor: '1', body: '1', armor: '0',
                }));
                assert.equal(system.vehicleType, vehicleType, name);
            }
        });

        it('of a character use the right Pilot skill', async () => {
            const rigger = await factory.createRigger();
            const vehicles = await new ActorVehicleParser().parseVehicles(rigger, kinds.map(([category_english, name_english]) => ({
                ...falcon, name_english, name: 'Übersetzt', category_english, category: 'Übersetzt', gears: null, mods: null,
            }) as unknown as ChummerVehicle));

            for (const [index, [, name, vehicleType]] of kinds.entries())
                assert.equal(vehicles[index].system.vehicleType, vehicleType, name);
        });

        it('know their rigger', async () => {
            const rigger = await factory.createRigger();
            const [data] = await new ActorVehicleParser().parseVehicles(rigger, [falcon as unknown as ChummerVehicle]);
            const vehicle = await factory.createActor(data);

            assert.equal(vehicle.getVehicleDriver()?.id, rigger.id);
        });
    });
};
