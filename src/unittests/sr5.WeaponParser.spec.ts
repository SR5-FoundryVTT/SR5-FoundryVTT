import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { DataDefaults } from '../module/data/DataDefaults';
import { WeaponParserBase } from '../module/apps/itemImport/parser/weapon/WeaponParserBase';
import { WeaponParser as ActorWeaponParser } from '../module/apps/actorImport/itemImporter/weaponImport/WeaponParser';
import { Constants } from '../module/apps/itemImport/importer/Constants';
import { WeaponHelper } from '../module/apps/itemImport/helper/WeaponHelper';
import { ThrownParser } from '../module/apps/itemImport/parser/weapon/ThrownParser';
import { CritterParser } from '../module/apps/itemImport/parser/metatype/CritterParser';
import { AmmoParser as ItemAmmoParser } from '../module/apps/itemImport/parser/gear/AmmoParser';

function mockXmlData(data: Record<string, unknown>): Record<string, unknown> {
    return Object.fromEntries(Object.entries(data)
        .map(([key, value]) =>
            [key, { '_TEXT': value }]));
}

class TestCritterParser extends CritterParser {
    public override getNaturalWeapons(powers: { _TEXT: string; $?: { select?: string } }[], options: { actorName: string }) {
        return super.getNaturalWeapons(powers, options);
    }
}

class TestWeaponParserBase extends WeaponParserBase {
    public override getSystem(jsonData: any) {
        return super.getSystem(jsonData);
    }
}

class TestItemAmmoParser extends ItemAmmoParser {
    public override getSystem(jsonData: any) {
        return super.getSystem(jsonData);
    }
}

export const weaponParserBaseTesting = (context: QuenchBatchContext) => {
    const { describe, it, assert } = context;

    const mut = new WeaponParserBase();

    describe("Weapon Damage Values", () => {
        it("Parses simple damage", () => {
            const output = mut.parseDamageData("12P", 0);
            assert.deepEqual(output, DataDefaults.createData('damage', {
                base: 12,
                value: 12,
                type: {
                    base: 'physical',
                    value: 'physical',
                },
            }));
        });

        it("Parses elemental damage", () => {
            const output = mut.parseDamageData("8S(e)", 0);
            assert.deepEqual(output, DataDefaults.createData('damage', {
                base: 8,
                value: 8,
                type: {
                    base: 'stun',
                    value: 'stun',
                },
                element: {
                    base: 'electricity',
                    value: 'electricity',
                },
            }));
        });

        it("Parses strength-based damage", () => {
            const output = mut.parseDamageData("({STR}+3)P", 0);
            assert.deepEqual(output, DataDefaults.createData('damage', {
                base: 3,
                value: 3,
                type: {
                    base: 'physical',
                    value: 'physical',
                },
                attribute: 'strength',
            }));
        });

        it("Parses damage without type as physical", () => {
            const output = mut.parseDamageData("11", 0);
            assert.deepEqual(output, DataDefaults.createData('damage', {
                base: 11,
                value: 11,
                type: {
                    base: 'physical',
                    value: 'physical',
                },
            }));
        });

        it("Parses 0 damage", () => {
            const output = mut.parseDamageData("0", 0);
            assert.deepEqual(output, DataDefaults.createData('damage', {
                base: 0,
                value: 0,
                type: {
                    base: 'physical',
                    value: 'physical',
                },
            }));
        });

        it("Parses basic matrix damage", () => {
            const output = mut.parseDamageData("7M", 0);
            assert.deepEqual(output, DataDefaults.createData('damage', {
                base: 7,
                value: 7,
                type: {
                    base: 'matrix',
                    value: 'matrix',
                },
            }));
        });

        it("Parses strength-based damage without modifier", () => {
            const output = mut.parseDamageData("({STR})P", 0);
            assert.deepEqual(output, DataDefaults.createData('damage', {
                base: 0,
                value: 0,
                type: {
                    base: 'physical',
                    value: 'physical',
                },
                attribute: 'strength',
            }));
        });

        it("Parses multiplied attribute damage", () => {
            const output = mut.parseDamageData("({MAG}*2)P", 0);
            assert.deepEqual(output, DataDefaults.createData('damage', {
                base: 2,
                value: 2,
                base_formula_operator: 'multiply',
                type: {
                    base: 'physical',
                    value: 'physical',
                },
                attribute: 'magic',
            }));
        });

        it("Parses attribute AP formulas", () => {
            const output = mut.parseDamageData("9P", "-{MAG}*0.5");
            assert.deepEqual(output, DataDefaults.createData('damage', {
                base: 9,
                value: 9,
                type: {
                    base: 'physical',
                    value: 'physical',
                },
                ap: {
                    base: -0.5,
                    value: -0.5,
                    attribute: 'magic',
                    base_formula_operator: 'multiply',
                },
            }));
        });

        it("Parses flechette damage without an element", () => {
            const output = mut.parseDamageData("8P(f)", 0);
            assert.deepEqual(output, DataDefaults.createData('damage', {
                base: 8,
                value: 8,
                type: {
                    base: 'physical',
                    value: 'physical',
                },
            }));
        });

        it("Parses damage followed by blast dropoff or radius", () => {
            const fragmentation = mut.parseDamageData("18P(f) (-1/m)", 0);
            assert.strictEqual(fragmentation.base, 18);
            assert.strictEqual(fragmentation.element.base, '');

            const flashBang = mut.parseDamageData("10S (10m Radius)", 0);
            assert.strictEqual(flashBang.base, 10);
            assert.strictEqual(flashBang.type.base, 'stun');

            const cocktail = mut.parseDamageData("9P (Fire) (10m Radius)", 0);
            assert.strictEqual(cocktail.base, 9);
            assert.strictEqual(cocktail.element.base, 'fire');
        });

        it("Leaves unsupported complex damage at defaults", () => {
            const output = mut.parseDamageData("({STR}+2)P + 12(e)", "-");
            assert.deepEqual(output, DataDefaults.createData('damage'));
        });

        it("Parses signed elemental damage modifiers", () => {
            const output = mut.parseDamageData("-2S(e)", 0);
            assert.deepEqual(output, DataDefaults.createData('damage', {
                base: -2,
                value: -2,
                type: {
                    base: 'stun',
                    value: 'stun',
                },
                element: {
                    base: 'electricity',
                    value: 'electricity',
                },
            }));
        });
    })

    describe("Weapon Helper", () => {
        it("Parses attribute formulas using the Chummer attribute table", () => {
            for (const [chummerAttribute, systemAttribute] of Object.entries(Constants.attributeTable)) {
                const output = WeaponHelper.parseAttributeFormula(`{${chummerAttribute}}+2`);
                if (!output) throw new Error(`Could not parse ${chummerAttribute} formula`);

                assert.strictEqual(output.base, 2, chummerAttribute);
                assert.strictEqual(output.attribute, systemAttribute, chummerAttribute);
                assert.strictEqual(output.base_formula_operator, 'add', chummerAttribute);
            }
        });

        it("Reads the elements of damage texts", () => {
            assert.strictEqual(WeaponHelper.parseDamageElement('e'), 'electricity');
            assert.strictEqual(WeaponHelper.parseDamageElement('Fire'), 'fire');
            assert.strictEqual(WeaponHelper.parseDamageElement('Cold'), 'cold');
            assert.strictEqual(WeaponHelper.parseDamageElement('f'), '');
        });

        it("Gives a blast with only a dropoff the radius its damage lasts", () => {
            const fragmentation = WeaponHelper.parseBlast('18P(f) (-1/m)');
            assert.strictEqual(fragmentation.damageCode, '18P(f)');
            assert.strictEqual(WeaponHelper.blastRadius(fragmentation, 18), 18);

            const flashBang = WeaponHelper.parseBlast('10S (10m Radius)');
            assert.strictEqual(flashBang.damageCode, '10S');
            assert.strictEqual(WeaponHelper.blastRadius(flashBang, 10), 10);
        });
    });

    describe("Item Import Weapon Values", () => {
        const weaponParser = new TestWeaponParserBase();

        it("Keeps imported weapons flagged as normal weapons", () => {
            const system = weaponParser.getSystem(mockXmlData({
                name: 'AK-98',
                category: 'Assault Rifles',
                type: 'Ranged',
                damage: '10P',
                ap: '-2',
                accuracy: '5',
                conceal: '6',
            }));

            assert.strictEqual(system.action.damage.base, 10);
            assert.strictEqual(system.action.damage.ap.base, -2);
            assert.strictEqual(system.action.damage.normal_weapon, true);
        });

        it("Reads the blast of thrown weapons", () => {
            const parser = new ThrownParser();
            const system = { action: { damage: { base: 18 } } } as Parameters<ThrownParser['GetBlast']>[0];
            const blast = (damage: string) => parser.GetBlast(system, mockXmlData({ damage }) as unknown as Parameters<ThrownParser['GetBlast']>[1]);

            assert.deepEqual(blast('18P(f) (-1/m)'), { radius: 18, dropoff: -1 });
            assert.deepEqual(blast('10S (10m Radius)'), { radius: 10, dropoff: 0 });
        });
    });

    describe("Actor Import Weapon Damage Values", () => {
        const actorWeaponParser = new ActorWeaponParser();

        it("Parses actor imported strength-based damage from rawdamage", () => {
            const output = actorWeaponParser.parseChummerDamage("({STR}+2)P", "7P")!;

            assert.strictEqual(output.damage, 2);
            assert.strictEqual(output.attribute, 'strength');
            assert.strictEqual(output.base_formula_operator, 'add');
            assert.strictEqual(output.type, 'physical');
        });

        it("Parses actor imported ranged damage from rawdamage", () => {
            const output = actorWeaponParser.parseChummerDamage("9P", "9P")!;

            assert.strictEqual(output.damage, 9);
            assert.strictEqual(output.attribute, '');
            assert.strictEqual(output.type, 'physical');
        });

        it("Parses actor imported strength-based stun damage without modifier", () => {
            const output = actorWeaponParser.parseChummerDamage("({STR})S", "5S")!;

            assert.strictEqual(output.damage, 0);
            assert.strictEqual(output.attribute, 'strength');
            assert.strictEqual(output.base_formula_operator, 'add');
            assert.strictEqual(output.type, 'stun');
        });

        it("Parses actor imported strength-based damage with negative modifier", () => {
            const output = actorWeaponParser.parseChummerDamage("({STR}-1)P", "4P")!;

            assert.strictEqual(output.damage, -1);
            assert.strictEqual(output.attribute, 'strength');
            assert.strictEqual(output.base_formula_operator, 'add');
            assert.strictEqual(output.type, 'physical');
        });

        it("Parses actor imported multiplied attribute damage", () => {
            const output = actorWeaponParser.parseChummerDamage("({MAG}*2)P", "12P")!;

            assert.strictEqual(output.damage, 2);
            assert.strictEqual(output.attribute, 'magic');
            assert.strictEqual(output.base_formula_operator, 'multiply');
            assert.strictEqual(output.type, 'physical');
        });

        it("Parses actor imported elemental flat damage", () => {
            const output = actorWeaponParser.parseChummerDamage("8S(e)", "8S(e)")!;

            assert.strictEqual(output.damage, 8);
            assert.strictEqual(output.type, 'stun');
            assert.strictEqual(output.element, 'electricity');
        });

        it("Parses actor imported blast damage", () => {
            const output = actorWeaponParser.parseChummerDamage("16P (-2/m)", "16P (-2/m)")!;

            assert.strictEqual(output.damage, 16);
            assert.strictEqual(output.type, 'physical');
            assert.strictEqual(output.dropoff, -2);
            assert.strictEqual(output.radius, 8);
        });

        it("Parses actor imported flechette and spaced elemental blast damage", () => {
            const flechette = actorWeaponParser.parseChummerDamage("18P(f) (-1/m)", "18P(f) (-1/m)")!;
            assert.strictEqual(flechette.damage, 18);
            assert.strictEqual(flechette.element, '');

            const cocktail = actorWeaponParser.parseChummerDamage("9P (Fire) (10m Radius)", "9P (Fire) (10m Radius)")!;
            assert.strictEqual(cocktail.damage, 9);
            assert.strictEqual(cocktail.element, 'fire');
            assert.strictEqual(cocktail.radius, 10);
        });

        it("Falls back to damage_english when rawdamage cannot be translated", () => {
            const output = actorWeaponParser.parseChummerDamage("Special", "5P")!;

            assert.strictEqual(output.damage, 5);
            assert.strictEqual(output.attribute, '');
            assert.strictEqual(output.type, 'physical');
        });

        it("Returns null when rawdamage and damage_english cannot be translated", () => {
            const output = actorWeaponParser.parseChummerDamage("Special", "Missile");

            assert.strictEqual(output, null);
        });

        it("Parses actor imported attribute AP formula", () => {
            const output = actorWeaponParser.parseChummerAP("-{MAG}*0.5", "-3")!;

            assert.strictEqual(output.base, -0.5);
            assert.strictEqual(output.attribute, 'magic');
            assert.strictEqual(output.base_formula_operator, 'multiply');
        });

        it("Falls back to ap_english when rawap cannot be translated", () => {
            const output = actorWeaponParser.parseChummerAP("Special", "-2")!;

            assert.strictEqual(output.base, -2);
            assert.strictEqual(output.attribute, '');
            assert.strictEqual(output.base_formula_operator, 'add');
        });

        it("Returns null when rawap and ap_english cannot be translated", () => {
            const output = actorWeaponParser.parseChummerAP("Special", "-");

            assert.strictEqual(output, null);
        });
    });

    describe("Item Import Weapon Skills", () => {
        const skillOf = (data: Record<string, unknown>) => new TestWeaponParserBase()
            .getSystem(mockXmlData({ damage: '10P', ap: '-', accuracy: '0', conceal: '0', ...data })).action.skill;

        it("Fires rockets and missiles with Heavy Weapons", () => {
            for (const name of ['Rocket: Incendiary', 'Missile: Anti-Vehicle', 'Micro-Torpedo: Explosive'])
                assert.strictEqual(skillOf({ name, category: 'Gear', type: 'Ranged' }), 'heavy_weapons', name);
        });

        it("Falls back to the exotic skill of the weapon type", () => {
            assert.strictEqual(skillOf({ name: 'Ink Pouch', category: 'Gear', type: 'Ranged' }), 'exotic_ranged_weapon');
            assert.strictEqual(skillOf({ name: 'Monowhip', category: 'Whips', type: 'Melee' }), 'exotic_melee_weapon');
        });
    });

    describe("Item Import Natural Weapon Values", () => {
        const critterParser = new TestCritterParser();

        it("Parses metatype natural weapon formulas from power select text", () => {
            const [item] = critterParser.getNaturalWeapons([{
                _TEXT: 'Natural Weapon',
                $: { select: 'Kick: DV ({STR} + 2)P, AP +1, +1 Reach' },
            }], { actorName: 'Centaur' });

            const system = (item as unknown as { system: Item.SystemOfType<'weapon'> }).system;
            assert.strictEqual(system.action.damage.base, 2);
            assert.strictEqual(system.action.damage.attribute, 'strength');
            assert.strictEqual(system.action.damage.ap.base, 1);
            assert.strictEqual(system.action.damage.normal_weapon, true);
            assert.strictEqual(system.melee.reach, 1);
        });
    });

    describe("Item Import Ammo Bonus Values", () => {
        const ammoParser = new TestItemAmmoParser([]);

        it("Parses signed elemental ammo damage bonuses", () => {
            const output = ammoParser.getSystem({
                weaponbonus: {
                    damage: { _TEXT: '-2S(e)' },
                    ap: { _TEXT: '-5' },
                },
            });

            assert.strictEqual(output.damage, -2);
            assert.strictEqual(output.damageType, 'stun');
            assert.strictEqual(output.element, 'electricity');
            assert.strictEqual(output.ap, -5);
        });

        it("Parses ammo damage replacements with acid damage types", () => {
            const output = ammoParser.getSystem({
                weaponbonus: {
                    damagereplace: { _TEXT: '6P' },
                    damagetype: { _TEXT: 'Acid' },
                    apreplace: { _TEXT: '-5' },
                },
            });

            assert.strictEqual(output.damage, 6);
            assert.strictEqual(output.damageType, 'physical');
            assert.strictEqual(output.element, 'acid');
            assert.strictEqual(output.ap, -5);
        });
    });
}
