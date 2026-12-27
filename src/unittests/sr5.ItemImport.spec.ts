import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { DataImporter } from '../module/apps/itemImport/importer/DataImporter';
import { BulkImporter } from '../module/apps/itemImport/apps/BulkImporter';
import { ImporterSourcesConfig } from '../module/apps/itemImport/apps/ImporterSourcesConfig';
import { AdeptPowerImporter } from '../module/apps/itemImport/importer/AdeptPowerImporter';
import { GearImporter } from '../module/apps/itemImport/importer/GearImporter';
import { DeviceParser } from '../module/apps/itemImport/parser/gear/DeviceParser';
import { ProgramParser } from '../module/apps/itemImport/parser/gear/ProgramParser';
import { EquipmentParser } from '../module/apps/itemImport/parser/gear/EquipmentParser';
import { SpiritParser } from '../module/apps/itemImport/parser/metatype/SpiritParser';
import { SkillParser } from '../module/apps/itemImport/parser/misc/SkillParser';
import { WareParser } from '../module/apps/itemImport/parser/ware/WareParser';
import { CritterPowerParser } from '../module/apps/itemImport/parser/powers/CritterPowerParser';
import { ImportHelper } from '../module/apps/itemImport/helper/ImportHelper';
import { BonusConstant } from '../module/apps/itemImport/helper/BonusConstant';
import { SuccessTestEffectsFlow } from '../module/effect/flows/SuccessTestEffectsFlow';
import { UpdateActionFlow } from '../module/item/flows/UpdateActionFlow';
import { SYSTEM_NAME, FLAGS } from '../module/constants';
import { BonusHelper } from '../module/apps/itemImport/helper/BonusHelper';
import { TestCreator } from '../module/tests/TestCreator';
import { PhysicalDefenseTest } from '../module/tests/PhysicalDefenseTest';
import { PhysicalResistTest } from '../module/tests/PhysicalResistTest';
import { SR5Item } from '../module/item/SR5Item';
import { SR5TestFactory } from './utils';

const text = (value: string) => ({ _TEXT: value });

/** Expose the protected parser hooks the specs below call. */
class TestSpiritParser extends SpiritParser {
    public calls: string[] = [];
    public override getMetatypeItems(items: any, itemsData: any, msg: { type: string; critter: string }) {
        this.calls.push(msg.type);
        return super.getMetatypeItems(items, itemsData, msg);
    }
    public override getItems(jsonData: any) {
        return super.getItems(jsonData);
    }
}

class TestSkillParser extends SkillParser {
    public override getSystem(jsonData: any) {
        return super.getSystem(jsonData);
    }
}

class TestWareParser extends WareParser {
    public override getSystem(jsonData: any) {
        return super.getSystem(jsonData);
    }
}

class TestCritterPowerParser extends CritterPowerParser {
    public override getSystem(jsonData: any) {
        return super.getSystem(jsonData);
    }
}

class TestProgramParser extends ProgramParser {
    public override getSystem(jsonData: any) {
        return super.getSystem(jsonData);
    }
}

export const itemImportTesting = (context: QuenchBatchContext) => {
    const { describe, it, before, after } = context;
    const assert: Chai.AssertStatic = context.assert;

    describe('Writing parsed documents to a compendium', () => {
        const packName = 'sr5-item-import-test';
        let pack: CompendiumCollection<'Item'>;

        before(async () => {
            pack = await foundry.documents.collections.CompendiumCollection.createCompendium({
                type: 'Item', name: packName, label: 'Item import test',
            }) as CompendiumCollection<'Item'>;
        });

        after(async () => {
            await game.packs.get(`world.${packName}`)?.deleteCompendium();
        });

        const item = (id: string, name: string) => ({ _id: id, name, type: 'equipment' }) as Item.CreateData;

        it('writes items into a pack that already holds them', async () => {
            await DataImporter.writeToPack(pack, [item('importTestId0001', 'First'), item('importTestId0002', 'Second')]);
            await DataImporter.writeToPack(pack, [item('importTestId0001', 'First, renamed'), item('importTestId0003', 'Third')]);

            const names = (await pack.getDocuments()).map(doc => doc.name).sort();
            assert.deepEqual(names, ['First, renamed', 'Second', 'Third']);
        });
    });

    describe('Device Rating of bulk imported devices', () => {
        const parser = new DeviceParser([]) as any;
        const technologyFor = (json: Record<string, unknown>) => {
            const system = parser.getBaseSystem();
            parser.setTechnology(system.technology, { avail: text('8'), cost: text('1000'), ...json }, {});
            return system.technology;
        };

        it('reads the Device Rating from Chummer instead of the 0 in <rating>', () => {
            const technology = technologyFor({ rating: text('0'), devicerating: text('4') });
            assert.strictEqual(technology.rating, 4);
        });

        it('keeps the rating of a device Chummer lists without a Device Rating', () => {
            const technology = technologyFor({ rating: text('0') });
            assert.strictEqual(technology.rating, 0);
        });
    });

    describe('Spirits import every listed item once', () => {
        const findItems = ImportHelper.findItems;
        before(() => { ImportHelper.findItems = async () => []; });
        after(() => { ImportHelper.findItems = findItems; });

        it('resolves qualities, skill groups and optional powers once each', async () => {
            const parser = new TestSpiritParser();
            await parser.getItems({
                name: text('Spirit of Air'),
                powers: { power: [text('Engulf')] },
                skills: { skill: [text('Assensing')], group: [text('Athletics')] },
                qualities: { positive: { quality: [text('Toughness')] } },
                optionalpowers: { optionalpower: [text('Fear')] },
            });

            const counts = new Map<string, number>();
            for (const type of parser.calls) counts.set(type, (counts.get(type) ?? 0) + 1);
            for (const [type, count] of counts) assert.strictEqual(count, 1, `${type} resolved ${count} times`);
        });
    });

    describe('Critters that list an entry more than once', () => {
        it('imports each entry as its own item', () => {
            const parser = new TestSpiritParser();
            const items = [{ name: 'Enhanced Senses', name_english: 'Enhanced Senses', type: 'critter_power', system: {} }];
            const result = parser.getMetatypeItems(items, [
                { _TEXT: 'Enhanced Senses', $: { select: 'Smell' } },
                { _TEXT: 'Enhanced Senses', $: { select: 'Hearing' } },
            ], { type: 'Power', critter: 'Dog' });

            assert.deepEqual(result.map(i => i.name), ['Enhanced Senses (Smell)', 'Enhanced Senses (Hearing)']);
            assert.notEqual(result[0]._id, result[1]._id);
        });
    });

    describe('Knowledge skill categories', () => {
        const parser = new TestSkillParser([]);
        const skill = (category: string) => ({
            name: text('Gaming'), category: text(category), attribute: text('LOG'), default: text('False'),
        });

        it('imports Interest knowledge skills as Interests', () => {
            assert.strictEqual(parser.getSystem(skill('Interest')).skill.knowledgeType, 'interests');
        });

        it('imports the other knowledge categories under their own name', () => {
            assert.strictEqual(parser.getSystem(skill('Street')).skill.knowledgeType, 'street');
        });
    });

    describe('Capacity of imported ware', () => {
        const parser = new TestWareParser('cyberware', []);
        const ware = (capacity: string) => ({ ess: text('0.1'), capacity: text(capacity) });

        it('does not take the capacity a piece of ware uses in its parent as its own', () => {
            assert.strictEqual(parser.getSystem(ware('[2]')).capacity.total, 0);
        });

        it('keeps the capacity a piece of ware provides', () => {
            assert.strictEqual(parser.getSystem(ware('10')).capacity.total, 10);
            assert.strictEqual(parser.getSystem(ware('10/[2]')).capacity.total, 10);
        });
    });

    describe('Critter power fields', () => {
        const parser = new TestCritterPowerParser();
        const power = (fields: Record<string, string>) => ({
            category: text('Paranormal'), type: text('P'), range: text('LOS'), duration: text('Always'),
            ...Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, text(value)])),
        });

        it('imports a range written as Touch', () => {
            assert.strictEqual(parser.getSystem(power({ range: 'Touch' })).range, 'touch');
        });

        it('imports a duration written as text as Special', () => {
            assert.strictEqual(parser.getSystem(power({ duration: 'Per Spell' })).duration, 'special');
            assert.strictEqual(parser.getSystem(power({ duration: 'As ritual' })).duration, 'special');
        });

        it('keeps a duration the system knows', () => {
            assert.strictEqual(parser.getSystem(power({ duration: 'Sustained' })).duration, 'sustained');
        });
    });

    describe('Import windows', () => {
        it('counts the files of every importer in the progress total', () => {
            const files = BulkImporter.Importers.reduce((sum, importer) => sum + importer.files.length, 0);
            assert.strictEqual(BulkImporter.totalFiles, files);
        });

        it('reports adept powers as adept powers', async () => {
            const parseItems = (AdeptPowerImporter as any).ParseItems;
            let documentType = '';
            (AdeptPowerImporter as any).ParseItems = async (_inputs: unknown, options: { documentType: string }) => {
                documentType = options.documentType;
            };
            try {
                await new AdeptPowerImporter()._parse({ powers: { power: [] } } as any);
            } finally {
                (AdeptPowerImporter as any).ParseItems = parseItems;
            }
            assert.strictEqual(documentType, 'Adept Power');
        });

        it('keeps the importer sources window from editing the saved order before Save', () => {
            const saved = [...game.settings.get(SYSTEM_NAME, FLAGS.ImporterCompendiumOrder)];
            const app = new ImporterSourcesConfig() as any;
            app.selectedIds.push('world.not-a-real-pack');

            assert.deepEqual(game.settings.get(SYSTEM_NAME, FLAGS.ImporterCompendiumOrder), saved);
        });
    });

    describe('Agent import', () => {
        const categories: any = [];
        const wrap = new GearImporter.parserWrap(categories);
        const agent = { id: text('2d8396ff-a4a9-4382-ab69-70d198856e7f'), name: text('Agent'), category: text('Software') };
        const otherSoftware = { id: text('c4da5448-0069-447c-b3e4-4147e6bf4ca7'), name: text('Activesoft'), category: text('Skillsofts') };

        it('imports Agent as a program', () => {
            assert.instanceOf(wrap.parserFor(agent as any), ProgramParser);
            assert.strictEqual(new TestProgramParser(categories).getSystem(agent).type, 'agent');
        });

        it('keeps other software as equipment', () => {
            assert.instanceOf(wrap.parserFor(otherSoftware as any), EquipmentParser);
        });
    });

    describe('Spell resistance bonuses', () => {
        const targets = () => BonusConstant.simpleEffects.spellresistance.system.targets as any[];
        const evaluate = (test: object) => {
            const flow = new SuccessTestEffectsFlow(test as any);
            return targets().some(target => flow._evaluateTarget(target));
        };
        const opposing = (type: string) => ({ type, opposing: true, data: { categories: [] } });
        const resisted = ['manipulation', 'illusion', 'detection', 'health'];

        it('applies when resisting a manipulation, illusion, detection or health spell', () => {
            assert.isTrue(evaluate(opposing('SpellResistTest')));
        });

        it('still applies against a direct combat spell', () => {
            assert.isTrue(evaluate(opposing('CombatSpellDefenseTest')));
        });

        it('adds nothing to the dodge roll against an indirect combat spell, or to another opposed test', () => {
            assert.isFalse(evaluate(opposing('PhysicalDefenseTest')));
            assert.isFalse(evaluate(opposing('OpposedTest')));
        });

        it('resists those spells with a spell resistance test', () => {
            for (const category of resisted)
                assert.strictEqual(UpdateActionFlow.spellOpposedTests(category).opposed, 'SpellResistTest', category);
            assert.property(game.shadowrun5e.opposedTests, 'SpellResistTest');
        });
    });

    describe('Spell resistance bonuses against indirect combat spells', () => {
        const factory = new SR5TestFactory();
        const options = { showDialog: false, showMessage: false };
        after(async () => { await factory.destroy(); });

        const spell = {
            name: 'Fireball', type: 'spell',
            system: { category: 'combat', type: 'physical', combat: { type: 'indirect' } },
        };
        const preparation = {
            name: 'Prepared Fireball', type: 'preparation',
            system: {
                category: 'combat', type: 'physical', combat: { type: 'indirect' },
                force: 4, trigger: 'command', potency: { base: 3 },
            },
        };
        const weapon = { name: 'Club', type: 'weapon', system: { category: 'melee' } };

        /** Attack a defender holding that many dice of imported spell resistance. */
        const attack = async (itemData: object, dice: number) => {
            const attacker = await factory.createActor({ type: 'character' });
            const [item] = await attacker.createEmbeddedDocuments('Item', [itemData as any]) as SR5Item[];

            const defender = await factory.createActor({ type: 'character' });
            if (dice) {
                const quality = { name: 'Magic Resistance', type: 'quality' } as any;
                BonusHelper.addBonus(quality, { spellresistance: text(String(dice)) } as any);
                await defender.createEmbeddedDocuments('Item', [quality]);
            }

            const attackTest = await TestCreator.fromItem(item, attacker, options);
            await attackTest!._prepareExecution();

            const defenseData = await PhysicalDefenseTest._getOpposedActionTestData(attackTest!.data, defender, '');
            const dodge = new PhysicalDefenseTest(defenseData!, { source: defender }, options);
            await dodge._prepareExecution();

            const resistData = await PhysicalResistTest._getResistActionTestData(dodge.data, defender, '');
            const damage = new PhysicalResistTest(resistData! as any, { source: defender }, options);
            await damage._prepareExecution();

            return { dodge: dodge.pool.value, damage: damage.pool.value };
        };

        /** The dice that 2 dice of spell resistance add to each roll. */
        const added = async (itemData: object) => {
            const without = await attack(itemData, 0);
            const resisting = await attack(itemData, 2);
            return { dodge: resisting.dodge - without.dodge, damage: resisting.damage - without.damage };
        };

        it('adds the dice to the damage roll against an indirect combat spell', async () => {
            assert.strictEqual((await added(spell)).damage, 2);
        });

        it('adds the dice to the damage roll against an indirect combat preparation', async () => {
            assert.strictEqual((await added(preparation)).damage, 2);
        });

        it('adds nothing to the dodge roll against that spell', async () => {
            assert.strictEqual((await added(spell)).dodge, 0);
        });

        it('adds nothing to the damage roll against a weapon', async () => {
            assert.strictEqual((await added(weapon)).damage, 0);
        });
    });
};
