import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { SR5TestFactory } from 'src/unittests/utils';
import { testActor } from './Examples/TestActor';
import { SR5Actor } from '@/module/actor/SR5Actor';
import { DataDefaults } from '@/module/data/DataDefaults';
import { ActorSkillImport } from '@/module/apps/actorImport/ActorSkillImport';
import { CharacterImporter } from '@/module/apps/actorImport/characterImporter/CharacterImporter';
import { Parser } from '@/module/apps/actorImport/itemImporter/Parser';
import { ArmorParser } from '@/module/apps/actorImport/itemImporter/armorImport/ArmorParser';
import { GearsParser } from '@/module/apps/actorImport/itemImporter/importHelper/GearsParser';
import { SimpleParser } from '@/module/apps/actorImport/itemImporter/importHelper/SimpleParser';
import { CritterPowerParser } from '@/module/apps/actorImport/itemImporter/magicImport/CritterPowerParser';
import { SpellParser } from '@/module/apps/actorImport/itemImporter/magicImport/SpellParser';
import { DeviceParser } from '@/module/apps/actorImport/itemImporter/matrixImport/DeviceParser';
import { WeaponParser } from '@/module/apps/actorImport/itemImporter/weaponImport/WeaponParser';

/** Items as Chummer exports them, without a compendium to look them up in. */
export const actorItemParsersTesting = (context: QuenchBatchContext) => {
    const { describe, it, before, after } = context;
    const assert: Chai.AssertStatic = context.assert;
    const factory = new SR5TestFactory();
    let compendiumCache: typeof Parser.compendiumCache;

    before(() => {
        compendiumCache = Parser.compendiumCache;
        Parser.compendiumCache = new Map();
    });

    after(async () => {
        Parser.compendiumCache = compendiumCache;
        await factory.destroy();
    });

    const gear = (name: string, category: string, data: object = {}) => ({
        name, name_english: name, fullname: name, category_english: category, isammo: 'False', issin: 'False', iscommlink: 'False',
        rating: '0', qty: '1', avail: '0', cost: '0', owncost: '1', equipped: 'True', wirelesson: 'False', children: null, ...data,
    });
    const parseGears = async (...gears: object[]) => await new GearsParser().parseItems(gears as any) as any[];
    const parseGear = async (data: object) => (await parseGears(data))[0];

    describe('Price, quantity and name of gear', () => {
        it('takes the price from the total, as the own cost of loose gear is always 1', async () => {
            const focus = await parseGear(gear('Weapon Focus', 'Foci', { cost: '14,000' }));
            assert.equal(focus.system.technology.cost.base, 14000);

            const ammo = await parseGear(gear('Ammo: Regular Ammo', 'Ammunition', { isammo: 'True', qty: '200', cost: '400', owncost: '0.1' }));
            assert.equal(ammo.system.technology.cost.base, 2);
        });

        it('leaves the contents out of the price', async () => {
            const license = { ...gear('Fake License', 'ID/Credsticks'), cost: '200', owncost: '200' };
            const sin = await parseGear(gear('Fake SIN', 'ID/Credsticks', { issin: 'True', cost: '10,600', children: { gear: [license, license, license] } }));
            assert.equal(sin.system.technology.cost.base, 10000);
        });

        it('reads quantities of a thousand and more', async () => {
            for (const qty of ['1,000', '1.000', '1\u00a0000']) {
                const ammo = await parseGear(gear('Ammo: Regular Ammo', 'Ammunition', { isammo: 'True', qty, cost: '2,000' }));
                assert.equal(ammo.system.technology.quantity, 1000, qty);
                assert.equal(ammo.system.technology.cost.base, 2, qty);
            }
        });

        it('keeps the quantity out of the name', async () => {
            const patch = await parseGear(gear('Slap Patch', 'Biotech', { qty: '5', fullname: '5 Slap Patch (Rating: 4)' }));
            assert.equal(patch.name, 'Slap Patch (Rating: 4)');

            const newer = await parseGear(gear('Slap Patch', 'Biotech', {
                qty: '5', fullname: '5× Slap Patch (Rating: 4)', fullname_noqty: 'Slap Patch (Rating: 4)'
            }));
            assert.equal(newer.name, 'Slap Patch (Rating: 4)');

            const rounds = await parseGear(gear('1 Year Subscription', 'Contracts/Upkeep'));
            assert.equal(rounds.name, '1 Year Subscription');
        });
    });

    describe('Wireless', () => {
        it('follows Chummer where an item can be wireless', async () => {
            const parse = async (wirelesson: string) =>
                (await new DeviceParser().parseItems(gear('Meta Link', 'Commlinks', { wirelesson }) as any))[0].system.technology.wireless;

            assert.equal(await parse('True'), 'online');
            assert.equal(await parse('False'), 'offline');
            assert.equal((await parseGear(gear('Crayon', 'Miscellany', { wirelesson: 'True' }))).system.technology.wireless, 'none');
        });

        it('knows an item can be wireless by its wireless bonus', async () => {
            class WirelessParser extends SimpleParser<'equipment'> {
                // oxlint-disable-next-line typescript/require-await
                protected override async getItemFromCompendium() {
                    return { name: 'Goggles', type: 'equipment', flags: {}, system: DataDefaults.baseSystemData('equipment'), effects: [{ system: { onlyForWireless: true } }] } as any;
                }
            }
            const [item] = await new WirelessParser('equipment').parseItems(gear('Goggles', 'Vision Devices', { wirelesson: 'True' }) as any);
            assert.equal(item.system.technology.wireless, 'online');
        });
    });

    describe('Items of a compendium', () => {
        class HandmadeParser extends SimpleParser<'equipment'> {
            // oxlint-disable-next-line typescript/require-await
            protected override async getItemFromCompendium({ name }: { name: string | null }) {
                if (name === 'Broken') throw new Error('Test of an item that cannot be read');
                return { name: 'Handmade', type: 'equipment', flags: {}, system: DataDefaults.baseSystemData('equipment') } as any;
            }
        }

        it('imports an item without flags of this system', async () => {
            const items = await new HandmadeParser('equipment').parseItems(gear('Handmade', 'Miscellany') as any);
            assert.lengthOf(items, 1);
            assert.deepEqual(items[0].flags.shadowrun5e.embeddedItems, []);
        });

        it('names the items it had to skip', async () => {
            const notifications = ui.notifications!;
            const original = notifications.error;
            const messages: any[] = [];
            notifications.error = ((message: string, options: any) => { messages.push([message, options]); }) as any;
            try {
                await new HandmadeParser('equipment').parseItems([gear('Broken', 'Miscellany'), gear('Handmade', 'Miscellany')] as any);
            } finally {
                notifications.error = original;
            }
            assert.deepEqual(messages, [['SR5.ImportItemsSkipped', { format: { items: 'Broken' } }]]);
            assert.include(game.i18n.format('SR5.ImportItemsSkipped', { items: 'Broken' }), ': Broken');
        });
    });

    describe('Armor', () => {
        it('imports modifications and gear in armor without counting their armor twice', async () => {
            const mod = (name: string, data: object) => ({ name, name_english: name, fullname: name, armor: '0', rating: '0', avail: '0', cost: '0', owncost: '0', included: 'False', equipped: 'True', wirelesson: 'True', gears: null, ...data });
            const [armor] = await new ArmorParser().parseItems({
                name: 'Armor Jacket', name_english: 'Armor Jacket', fullname: 'Armor Jacket', armor: '14', avail: '6', cost: '4,000', owncost: '1,000', equipped: 'True',
                armormods: { armormod: [mod('Fire Resistance', { rating: '3', avail: '6', cost: '750', owncost: '750' }), mod('Plates', { armor: '2' })] },
                gears: { gear: gear('Biomonitor', 'Biotech', { cost: '300' }) },
            } as any);

            assert.equal(armor.system.armor.base, 12);
            assert.equal(armor.system.technology.cost.base, 1000);

            const nested = (armor.flags.shadowrun5e as any).embeddedItems as any[];
            assert.deepEqual(nested.map(({ name }) => name), ['Fire Resistance', 'Plates', 'Biomonitor']);
            assert.isTrue(nested.every(({ type, system }) => type === 'modification' && system.type === 'armor' && system.technology.equipped));
            assert.deepEqual(nested.map(({ system }) => system.technology.cost.base), [750, 0, 300]);
            assert.equal(nested[0].system.technology.rating, 3);

            const actor = await factory.createActor({ type: 'character' });
            const [item] = await actor.createEmbeddedDocuments('Item', [armor] as any);
            assert.equal((item as any).system.armor.value, 14);
        });
    });

    describe('Weapons', () => {
        const weapon = (data: object) => ({
            name: 'Test', name_english: 'Test', fullname: 'Test', type: 'Melee', category_english: 'Blades', skill: null,
            rawdamage: '4P', rawap: '-', rawaccuracy: '5', rawreach: '0', avail: '0', owncost: '0', ...data,
        });
        const parse = async (data: object) => await new WeaponParser().parseWeapons({ weapons: { weapon: weapon(data) } } as any);

        it('uses the exotic skills by their names', async () => {
            const skillOf = async (data: object) => (await parse(data))[0].system.action.skill;
            assert.equal(await skillOf({ category_english: 'Exotic Melee Weapons' }), 'exotic_melee_weapon');
            assert.equal(await skillOf({ category_english: 'Exotic Ranged Weapons' }), 'exotic_ranged_weapon');
            assert.equal(await skillOf({ skill: 'Exotic Melee Weapon (Electro-Net)' }), 'exotic_melee_weapon_(electro_net)');
            assert.equal(await skillOf({ skill: 'Unarmed Combat' }), 'unarmed_combat');
        });

        it('imports a weapon mounted under the barrel', async () => {
            const items = await parse({ underbarrel: { weapon: weapon({ name: 'Bayonet', fullname: 'Bayonet' }) } });
            assert.deepEqual(items.map(({ name }) => name), ['Test', 'Bayonet']);
        });

        it('rolls an exotic weapon with the skill for that weapon', async () => {
            const skill = (specific: string, rating: string) => ({
                name: `Exotic Melee Weapon (${specific})`, name_english: 'Exotic Melee Weapon', exotic: 'True', rating, attribute: 'AGI',
                islanguage: 'False', knowledge: 'False', default: 'False', grouped: 'False', skillgroup_english: 'None', skillspecializations: null,
            });
            const data = { type: 'character', name: 'Exotic', items: [] as any[], system: {} };
            await ActorSkillImport.importSkills(data as any, { skills: { skill: [skill('Monofilament Whip', '4'), skill('Chain Whip', '1')], skillgroup: [] } } as any);
            data.items.push(...await parse({ category_english: 'Exotic Melee Weapons', skill: 'Exotic Melee Weapon (Monofilament Whip)' }));

            const actor = await factory.createActor(data as any) as SR5Actor<'character'>;
            const ratingOf = (key: string) => actor.getSkill(key)?.value;
            assert.equal(ratingOf(actor.items.find(item => item.isType('weapon'))!.system.action!.skill), 4);
            assert.equal(ratingOf('exotic_melee_weapon_(chain_whip)'), 1);
        });
    });

    describe('Magic', () => {
        const parseSpell = async (category: string, descriptors: string, damage = '') => (await new SpellParser().parseItems({
            name: 'Test', name_english: 'Test', fullname: 'Test', category_english: category, descriptors_english: descriptors,
            type_english: 'P', range_english: 'LOS', duration_english: 'S', dv_english: 'F-1', damage_english: damage,
        } as any))[0].system as any;

        it('does not take an environmental spell for a mental one', async () => {
            const light = await parseSpell('Manipulation', 'Environmental, Area');
            assert.isTrue(light.manipulation.environmental);
            assert.isFalse(light.manipulation.mental);
            assert.notEqual(light.action.opposed.attribute, 'willpower');

            assert.isTrue((await parseSpell('Manipulation', 'Mental, Area')).manipulation.mental);
            assert.isTrue((await parseSpell('Manipulation', 'Physical, Damaging')).manipulation.damaging);
            assert.isTrue((await parseSpell('Detection', 'Active, Extended Area')).detection.extended);
        });

        it('reads the damage type next to a damage bonus', async () => {
            assert.equal((await parseSpell('Combat', 'Direct', '1S')).action.damage.type.base, 'stun');
        });

        it('reads powers whose choice is a text', async () => {
            const parse = async (data: object) => (await new CritterPowerParser().parseItems({
                name: 'Test', name_english: 'Test', fullname: 'Test', extra_english: null, type_english: 'P', range_english: 'Self', duration_english: 'Always', ...data,
            } as any))[0].system as any;
            const initial = (DataDefaults.baseSystemData('critter_power') as any).rating;

            const elemental = await parse({ extra_english: 'Fire', duration_english: 'Instant', type_english: '' });
            assert.equal(elemental.rating, initial);
            assert.equal(elemental.duration, 'instant');
            assert.equal(elemental.powerType, '');
            assert.equal((await parse({ extra_english: '6' })).rating, 6);
            assert.equal((await parse({ duration_english: 'Special' })).duration, 'special');
        });
    });

    describe('Reputation', () => {
        it("ends up with Chummer's totals, whatever the qualities add", async function () {
            this.timeout(20000);
            const chummer = { ...testActor.characters.character, totalstreetcred: '3', totalnotoriety: '4', totalpublicawareness: '2' } as any;
            const [plain] = await CharacterImporter.import(chummer, { folderId: await factory.getOrCreateFolderId('Actor') });
            factory.actors.push(plain as any);
            assert.deepInclude(plain.system, { street_cred: 3, notoriety: 4, public_awareness: 2 });

            const actor = await factory.createActor({ type: 'character', system: { notoriety: 4 } }) as SR5Actor<'character'>;
            await actor.createEmbeddedDocuments('Item', [{
                name: 'Bad Rep', type: 'quality',
                effects: [{ name: 'Bad Rep', system: { targets: [{ id: 'a', applyTo: 'actor' }], changes: [{ key: 'system.notoriety', value: '3', type: 'add', target: 'a' }] } }],
            }] as any);
            assert.equal(actor.system.notoriety, 7);

            await (CharacterImporter as any).fixReputation(actor, { totalstreetcred: '0', totalnotoriety: '4', totalpublicawareness: '0' });
            assert.equal(actor.system.notoriety, 4);
            assert.equal(actor.system._source.notoriety, 1);
        });
    });
};
