import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { SR5TestFactory } from './utils';
import { SR5Actor } from '../module/actor/SR5Actor';
import { SR5Item } from '../module/item/SR5Item';
import { TestCreator } from '../module/tests/TestCreator';
import { CombatSpellDefenseTest } from '../module/tests/CombatSpellDefenseTest';
import { BonusHelper } from '../module/apps/itemImport/helper/BonusHelper';
import type { DocCreateData } from '../module/apps/itemImport/helper/BonusConstant';
import type { BonusSchema } from '../module/apps/itemImport/schema/BonusSchema';
import { QualityParser } from '../module/apps/itemImport/parser/quality/QualityParser';
import { QualityParser as ActorQualityParser } from '../module/apps/actorImport/itemImporter/bioImport/QualityParser';
import { WareParser } from '../module/apps/itemImport/parser/ware/WareParser';
import { WareParser as ActorWareParser } from '../module/apps/actorImport/itemImporter/wareImport/WareParser';

const text = (value: string) => ({ _TEXT: value });

/** Item data with the effects that a Chummer bonus becomes on import. */
const withBonus = (type: Item.ConfiguredSubType, bonus: object, system: object = {}) => {
    const source = { name: '#QUENCH', type, system, effects: [] };
    BonusHelper.addBonus(source as unknown as DocCreateData, bonus as BonusSchema);
    return source as Item.CreateData;
};

class TestQualityParser extends QualityParser {
    protected override async getFolder() { return { id: null } as unknown as Folder; }
}

/** Import a quality of a Chummer character that a compendium already has. */
class TestActorQualityParser extends ActorQualityParser {
    constructor(private readonly entry: Item.CreateData) { super(); }
    protected override async getItemFromCompendium() { return foundry.utils.deepClone(this.entry) as any; }
}

class TestWareParser extends WareParser {
    protected override async getFolder() { return { id: null } as unknown as Folder; }
}

/** Import an implant of a Chummer character, with its compendium entry if there is one. */
class TestActorWareParser extends ActorWareParser {
    constructor(private readonly entry?: Item.CreateData) { super('cyberware'); }
    protected override async getItemFromCompendium() { return this.entry ? foundry.utils.deepClone(this.entry) as any : null; }
}

/**
 * Tests involving what imported gear, qualities, powers and implants do for a character.
 */
export const importedGearTesting = (context: QuenchBatchContext) => {
    const factory = new SR5TestFactory({ skipDefaultSkills: true });
    const { describe, it, after } = context;
    const assert: Chai.AssertStatic = context.assert;

    after(async () => { await factory.destroy(); });

    const createCharacter = async (items: Item.CreateData[], system: object = {}) => {
        const actor = await factory.createActor({ type: 'character', system });
        await actor.createEmbeddedDocuments('Item', items);
        return actor;
    };

    describe('Condition monitor bonuses', () => {
        const attributes = { body: { base: 4 }, willpower: { base: 4 } };
        const equipped = { technology: { equipped: true } };

        it('adds a Physical box for each full cyberlimb', async () => {
            const limb = () => withBonus('cyberware', { conditionmonitor: { physical: text('1') } }, equipped);
            const actor = await createCharacter([limb(), limb()], { attributes });

            assert.strictEqual(actor.system.track.physical.max, 12);
        });

        it('adds up the boxes gained and lost on each monitor', async () => {
            const actor = await createCharacter([
                withBonus('quality', { conditionmonitor: { stun: text('1'), overflow: text('1') } }),
                withBonus('quality', { conditionmonitor: { stun: text('1'), overflow: text('1') } }),
                withBonus('quality', { conditionmonitor: { stun: text('-1'), physical: text('-1') } }),
            ], { attributes });

            assert.strictEqual(actor.system.track.stun.max, 11);
            assert.strictEqual(actor.system.track.physical.max, 9);
            assert.strictEqual(actor.system.track.physical.overflow.max, 6);
        });
    });

    describe('Qualities with levels', () => {
        /** A quality as the compendium import creates it. */
        const compendiumEntry = async (data: object) => {
            const { folder: _folder, ...source } = await new TestQualityParser().Parse({
                id: text('7f2ddbd1-4b4c-4e1b-9a3f-5a5a4d4c3b2a'),
                name: text('#QUENCH'),
                category: text('Positive'),
                karma: text('6'),
                ...data,
            } as never, 'Quality') as Item.CreateData;
            return source as Item.CreateData;
        };

        /** The same quality on a Chummer character. Chummer only writes levels above 1. */
        const characterQuality = async (entry: Item.CreateData, extra: string | null) => {
            const [quality] = await new TestActorQualityParser(entry).parseItems({
                name: '#QUENCH', extra, bp: '6', qualitytype_english: 'Positive',
            } as never);
            return quality as Item.CreateData;
        };

        /** The dice a character with these items adds to resisting a combat spell. */
        const spellResistance = async (item: Item.CreateData) => {
            const actor = await createCharacter([item]);
            const spell = await factory.createItem({
                type: 'spell',
                system: { category: 'combat', type: 'mana', action: { test: 'SpellCastingTest', opposed: { test: 'CombatSpellDefenseTest' } } },
            });
            const cast = (await TestCreator.fromItem(spell, actor, { showDialog: false, showMessage: false }))!;
            const data = await CombatSpellDefenseTest._getOpposedActionTestData(cast.data, actor, '');
            const defense = new CombatSpellDefenseTest(data as any, { actor }, { showDialog: false, showMessage: false });
            defense.effects.applyAllEffects();
            // Only changes made by effects have a source.
            return defense.pool.changes.filter(change => change.source).reduce((dice, { value }) => dice + value, 0);
        };

        it('adds one die for each level of Magic Resistance', async function () {
            this.timeout(20000);
            const entry = await compendiumEntry({ limit: text('4'), bonus: { spellresistance: text('1') } });

            assert.strictEqual(await spellResistance(entry), 1, 'dragged from the compendium');
            assert.strictEqual(await spellResistance(await characterQuality(entry, null)), 1, 'level 1');
            assert.strictEqual(await spellResistance(await characterQuality(entry, ' 3')), 3, 'level 3');
        });

        it('multiplies each bonus of a quality with levels', async () => {
            const entry = await compendiumEntry({ limit: text('2'), bonus: {
                specificskill: [
                    { name: text('Perception'), bonus: text('1') },
                    { name: text('Assensing'), bonus: text('1') },
                ],
                conditionmonitor: { physical: text('1') },
            } });
            const quality = await characterQuality(entry, ' 2');
            const actor = await createCharacter([quality], { attributes: { body: { base: 4 } } });

            assert.strictEqual(actor.system.track.physical.max, 12);
            assert.lengthOf(quality.effects as unknown[], 3);
        });

        it('counts a penalty that already names the level once', async () => {
            const entry = await compendiumEntry({ limit: text('3'), bonus: { mentallimit: text('-Rating') } });
            const base = (await createCharacter([])).system.limits.mental.value;

            for (const [extra, level] of [[null, 1], [' 3', 3]] as const) {
                const actor = await createCharacter([await characterQuality(entry, extra)]);
                assert.strictEqual(actor.system.limits.mental.value, base - level, `level ${level}`);
            }
        });

        it('keeps the bonus of a quality without levels', async () => {
            const base = (await createCharacter([])).system.limits.mental.value;
            for (const limit of [{}, { limit: text('False') }]) {
                const entry = await compendiumEntry({ ...limit, bonus: { mentallimit: text('1') } });
                const quality = await characterQuality(entry, null);
                assert.strictEqual((quality.system as Item.SystemOfType<'quality'>).rating, 0);
                assert.strictEqual((await createCharacter([quality])).system.limits.mental.value, base + 1);
            }
        });
    });

    describe('Grades of implants', () => {
        it('applies the grade of an implant to its modifications', async () => {
            const ware = await factory.createItem({
                type: 'cyberware',
                system: { grade: 'alpha', technology: { essence: { base: 0.1 } } },
            });
            await ware.createNestedItem({
                name: '#QUENCH', type: 'modification', effects: [],
                system: { type: 'ware', essence: 0.1, technology: { equipped: true } },
            } as unknown as Item.Source);
            ware.prepareData();

            assert.closeTo(ware.system.technology.essence.value, 0.16, 0.00001);
        });
    });

    describe('Implants of a Chummer character', () => {
        /** The totals of an implant. Chummer exports its numbers with the grade applied. */
        const importWare = async (data: object, entry?: Item.CreateData) => {
            const [source] = await new TestActorWareParser(entry).parseItems({
                name: '#QUENCH', rating: '1', capacity: '0', equipped: null, children: null, ...data,
            } as never);
            const { system } = new SR5Item(source as never) as SR5Item<'cyberware'>;
            const { essence, cost, availability } = system.technology;
            return { grade: system.grade, essence: essence.value, cost: cost.value, availability: availability.label };
        };
        const used = { grade: 'Used', ess: '2.50', owncost: '29,250', avail: '4R' };

        it('applies the grade of used Wired Reflexes once', async () => {
            assert.deepEqual(await importWare(used), { grade: 'used', essence: 2.5, cost: 29250, availability: '4R' });
        });

        it('applies the grade once to an implant with rating formulas from the compendium', async () => {
            const { folder: _folder, ...entry } = await new TestWareParser('cyberware', []).Parse({
                id: text('0b8b0b0e-5b0f-4c5c-8f57-5a0b3a0c2f11'),
                name: text('#QUENCH'),
                category: text('Bodyware'),
                capacity: text('0'),
                rating: text('3'),
                ess: text('FixedValues(2,3,5)'),
                cost: text('FixedValues(39000,149000,217000)'),
                avail: text('FixedValues(8R,12R,20R)'),
            } as never, 'Ware') as Item.CreateData;

            assert.deepEqual(await importWare(used, entry as Item.CreateData), { grade: 'used', essence: 2.5, cost: 29250, availability: '4R' });
        });

        it('knows the grades by the names of Chummer and keeps its totals', async () => {
            const grades = [
                [{ grade: 'Standard', ess: '2.00', owncost: '39,000', avail: '8R' }, { grade: 'standard', essence: 2, cost: 39000, availability: '8R' }],
                [{ grade: 'Alphaware', ess: '1.60', owncost: '46,800', avail: '10R' }, { grade: 'alpha', essence: 1.6, cost: 46800, availability: '10R' }],
                [{ grade: 'Betaware', ess: '1.40', owncost: '58,500', avail: '12R' }, { grade: 'beta', essence: 1.4, cost: 58500, availability: '12R' }],
                [{ grade: 'Deltaware', ess: '1.00', owncost: '97,500', avail: '16R' }, { grade: 'delta', essence: 1, cost: 97500, availability: '16R' }],
                [{ grade: 'Gammaware', ess: '0.80', owncost: '195,000', avail: '20R' }, { grade: 'gamma', essence: 0.8, cost: 195000, availability: '20R' }],
                [{ grade: 'Greyware', ess: '1.50', owncost: '50,700', avail: '8R' }, { grade: 'grey', essence: 1.5, cost: 50700, availability: '8R' }],
                // Chummer has grades and variants of grades that this system doesn't.
                [{ grade: 'Alphaware (Adapsin)', ess: '1.40', owncost: '46,800', avail: '10R' }, { grade: 'alpha', essence: 1.4, cost: 46800, availability: '10R' }],
                [{ grade: 'Omegaware', ess: '2.00', owncost: '29,250', avail: '4R' }, { grade: 'standard', essence: 2, cost: 29250, availability: '4R' }],
            ] as const;
            for (const [exported, expected] of grades)
                assert.deepEqual(await importWare(exported), expected, exported.grade);
        });

        it('counts the Essence of modifications once', async () => {
            // Chummer adds the Essence of the modifications to the implant they sit in.
            const modification = { name: '#QUENCH mod', capacity: '[1]', owncost: '1,200', avail: '4', children: null };
            const standard = await importWare({
                grade: 'Standard', ess: '0.20', owncost: '1,000', avail: '2',
                children: { cyberware: { ...modification, grade: 'Standard', ess: '0.10' } },
            });
            assert.strictEqual(standard.essence, 0.2);

            const alpha = await importWare({
                grade: 'Alphaware', ess: '0.24', owncost: '1,200', avail: '4',
                children: { cyberware: [
                    { ...modification, grade: 'Alphaware', ess: '0.08' },
                    { ...modification, grade: 'Alphaware', ess: '0.08' },
                ] },
            });
            assert.strictEqual(alpha.essence, 0.24);
        });
    });

    describe('Unarmed bonuses', () => {
        const strike = { base: 0, attribute: 'strength', type: { base: 'stun', value: 'stun' } };
        const shock = { base: 8, type: { base: 'stun', value: 'stun' }, element: { base: 'electricity', value: 'electricity' } };

        /** The damage of an unarmed attack by a character with this item. */
        const attack = async (item: Item.CreateData, damage: object) => {
            const actor = await createCharacter([item], { attributes: { strength: { base: 3 } } }) as SR5Actor;
            const [weapon] = await actor.createEmbeddedDocuments('Item', [{
                name: '#QUENCH', type: 'weapon',
                system: { category: 'melee', action: { test: 'MeleeAttackTest', skill: 'unarmed_combat', attribute: 'agility', damage } },
            } as Item.CreateData]) as SR5Item[];
            const test = (await TestCreator.fromItem(weapon, actor, { showDialog: false, showMessage: false }))!;
            await test._prepareExecution();
            return { type: test.data.damage.type.value, value: test.data.damage.value };
        };
        const boneLacing = () => withBonus('cyberware', { unarmeddv: text('1'), unarmeddvphysical: null }, { technology: { equipped: true } });

        it('deals Physical damage with bone lacing', async () => {
            assert.deepEqual(await attack(boneLacing(), strike), { type: 'physical', value: 4 });
        });

        it('leaves the Stun damage of shock gloves alone', async () => {
            assert.strictEqual((await attack(boneLacing(), shock)).type, 'stun');
        });

        it('changes nothing for Killing Hands, which lets the adept choose', async () => {
            const killingHands = withBonus('adept_power', { unarmeddvphysical: null }, { level: 1 });
            assert.isEmpty(killingHands.effects as unknown[]);
            assert.deepEqual(await attack(killingHands, strike), { type: 'stun', value: 3 });
        });
    });

    describe('Pain Resistance', () => {
        it('moves the wound modifiers of both condition monitors', async () => {
            const painResistance = (level: number) =>
                withBonus('adept_power', { conditionmonitor: { thresholdoffset: text('Rating') } }, { level });
            const wounds = async (items: Item.CreateData[]) => {
                const actor = await createCharacter(items, {
                    attributes: { body: { base: 4 }, willpower: { base: 4 } },
                    track: { stun: { value: 4 }, physical: { value: 4 } },
                });
                return [actor.system.track.physical.wounds, actor.system.track.stun.wounds];
            };

            assert.deepEqual(await wounds([]), [1, 1]);
            assert.deepEqual(await wounds([painResistance(1)]), [1, 1], 'level 1 takes effect after 4 boxes');
            assert.deepEqual(await wounds([painResistance(2)]), [0, 0], 'level 2 takes effect after 5 boxes');
        });
    });
};
