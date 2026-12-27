import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { DataDefaults } from '@/module/data/DataDefaults';
import { DynamicValueEvaluator } from '@/module/effect/DynamicValueEvaluator';
import { WeaponParser as ActorWeaponParser } from '@/module/apps/actorImport/itemImporter/weaponImport/WeaponParser';
import { ActionParser } from '@/module/apps/itemImport/parser/misc/ActionParser';
import { DeviceParser } from '@/module/apps/itemImport/parser/gear/DeviceParser';
import { EquipmentParser } from '@/module/apps/itemImport/parser/gear/EquipmentParser';
import { SpellParserBase } from '@/module/apps/itemImport/parser/spell/SpellParserBase';
import { VehicleParser } from '@/module/apps/itemImport/parser/vehicle/VehicleParser';
import { RangedParser } from '@/module/apps/itemImport/parser/weapon/RangedParser';

/** Values as Chummer's data files write them. */
export const itemImportValuesTesting = (context: QuenchBatchContext) => {
    const { describe, it } = context;
    const assert: Chai.AssertStatic = context.assert;
    const xml = (data: Record<string, unknown>) => Object.fromEntries(Object.entries(data).map(([key, value]) =>
        [key, typeof value === 'string' ? { _TEXT: value } : value])) as any;

    describe('Actions', () => {
        const typeOf = (type: string, dice?: string) => (new ActionParser([]) as any)
            .getSystem(xml({ name: 'Test of an action', type, ...(dice ? { test: xml({ dice }) } : {}) })).action.type;

        it('can roll defenses and resistances', () => {
            assert.equal(typeOf('No', '{REA} + {INT}'), 'none');
            assert.equal(typeOf('Extended', '{INT} + {Computer}'), 'complex');
            assert.equal(typeOf('Simple', '{INT}'), 'simple');
        });

        it('has nothing to roll for Edge effects', () => {
            assert.equal(typeOf('No', 'None'), '');
            assert.equal(typeOf('No'), '');
        });
    });

    describe('Weapons', () => {
        const parser = new RangedParser();

        it('takes the first of two AP values', () => {
            assert.equal(parser.parseDamageData('24P (-4/m)', '-4//-10').ap.base, -4);
            assert.equal(parser.parseDamageData('({STR}+3)S', '+4//-8').ap.base, 4);
            assert.equal(new ActorWeaponParser().parseChummerAP('-4//-10')?.base, -4);
        });

        it('takes the first of several damage values', () => {
            const bola = parser.parseDamageData('({STR}+3)S/12P', '-');
            assert.deepInclude(bola, { base: 3, attribute: 'strength' });
            assert.equal(bola.type.base, 'stun');

            assert.equal(parser.parseDamageData('10Px2', '-').base, 10);
            assert.equal(new ActorWeaponParser().parseChummerDamage('10Px2')?.damage, 10);
        });

        it('still reads damage with a blast or element', () => {
            assert.equal(parser.parseDamageData('24P (-4/m)', '-4').base, 24);
            assert.equal(parser.parseDamageData('8S(e)', '-5').element.base, 'electricity');
        });

        it('reads what a magazine holds', () => {
            const ammoOf = (ammo: string) => (parser as any).GetAmmo(xml({ ammo }));
            assert.equal(ammoOf('2x10(c) or External Source'), 10);
            assert.equal(ammoOf('4x2(m)'), 2);
            assert.equal(ammoOf('8(ML)x4'), 8);
            assert.equal(ammoOf('30(c)'), 30);
        });
    });

    describe('Gear', () => {
        it('turns the price of a pack into the price of one', () => {
            const parser = new EquipmentParser([]) as any;
            const json = xml({ name: 'Crayon', cost: '1', costfor: '20' });
            const technology = DataDefaults.createData('technology') as any;
            parser.setTechnology(technology, json, {});
            assert.equal(technology.quantity, 20);
            assert.equal(technology.cost.base, 0.05);

            const [change] = parser.technologyFormulas({ technology }, xml({ cost: 'FixedValues(30,50)', costfor: '10' }), {});
            const priceAt = (rating: number) => DynamicValueEvaluator.evaluate(change.value, () => rating);
            assert.equal(priceAt(1), 3);
            assert.equal(priceAt(2), 5);
        });

        it('keeps the Sleaze of a commlink', () => {
            const { atts } = (new DeviceParser([]) as any).getSystem(xml({ category: 'Commlinks', sleaze: '5', dataprocessing: '1', firewall: '2' }));
            assert.deepEqual([atts.att1.value, atts.att2.value, atts.att3.value, atts.att4.value], [0, 5, 1, 2]);
        });
    });

    it('reads the range of a spell that touches an area', () => {
        const spell = (range: string) => (new SpellParserBase() as any).getSystem(xml({ category: 'Health', damage: '0', duration: 'S', dv: 'F-2', range, type: 'M' }));
        assert.equal(spell('T (A)').range, 'touch');
        assert.equal(spell('LOS (A)').range, 'los_a');
    });

    it('reads the rating and amount of gear in a vehicle', () => {
        const gear = (name: string) => ({ name, name_english: name, type: 'equipment', effects: [], system: DataDefaults.baseSystemData('equipment', { technology: { rating: 1, quantity: 10 } } as any) });
        const items = (new VehicleParser() as any).getVehicleItems('Test', [gear('Sensor Array'), gear('Clearsight Autosoft')], [
            xml({ name: 'Sensor Array', rating: '3', maxrating: '6', qty: '2' }),
            { $: { rating: '4' }, _TEXT: 'Clearsight Autosoft' },
            xml({ name: 'Sensor Array' }),
        ]);
        assert.deepEqual(items.map(({ system }: any) => [system.technology.rating, system.technology.quantity]), [[3, 2], [4, 1], [1, 1]]);
    });
};
