import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { SR5TestFactory } from './utils';
import { SR5Actor } from '@/module/actor/SR5Actor';
import { SR5Item } from '@/module/item/SR5Item';
import { TestCreator } from '@/module/tests/TestCreator';
import { OpposedTest } from '@/module/tests/OpposedTest';
import { PhysicalDefenseTest } from '@/module/tests/PhysicalDefenseTest';
import { CombatSpellDefenseTest } from '@/module/tests/CombatSpellDefenseTest';

type OpposedTestClass = typeof PhysicalDefenseTest | typeof CombatSpellDefenseTest;

export const shadowrunAoeFlow = (context: QuenchBatchContext) => {
    const factory = new SR5TestFactory();
    const { describe, it, after } = context;
    const assert: Chai.AssertStatic = context.assert;

    after(async () => { await factory.destroy(); });

    const createOpposedTest = (
        testClass: OpposedTestClass,
        item: SR5Item,
        defender: SR5Actor,
        targetUuids: string[],
    ): OpposedTest => {
        const againstData: any = TestCreator._minimalTestData();
        againstData.type = 'SpellCastingTest';
        againstData.targetUuids = targetUuids;
        againstData.targetActorsUuid = targetUuids;

        const data: any = TestCreator._minimalTestData();
        data.type = testClass.name;
        data.previousMessageId = 'test-message-id';
        data.against = againstData;

        const test = new testClass(data, { actor: defender, item }, { showDialog: false, showMessage: false });
        test.prepareTestCategories();
        return test;
    };

    const aoeModifiers = (item: SR5Item, test: OpposedTest) =>
        item.getOpposedTestMod(test.data.pool, test).changes.filter(change => change.name === 'SR5.Aoe');

    describe('AoE defense modifier', () => {
        const createGrenade = () => factory.createItem({
            type: 'weapon',
            system: {
                category: 'thrown',
                thrown: { blast: { radius: 10, dropoff: -2 } },
                action: { opposed: { test: 'PhysicalDefenseTest' } },
            },
        });

        it('applies the modifier once for a targeted actor', async () => {
            const grenade = await createGrenade();
            const defender = await factory.createActor({ type: 'character' });
            const test = createOpposedTest(PhysicalDefenseTest, grenade, defender, [defender.uuid]);

            const modifiers = aoeModifiers(grenade, test);
            assert.lengthOf(modifiers, 1);
            assert.strictEqual(modifiers[0].value, -2);
        });

        it('does not apply the modifier for an actor that is not targeted', async () => {
            const grenade = await createGrenade();
            const defender = await factory.createActor({ type: 'character' });
            const target = await factory.createActor({ type: 'character' });
            const test = createOpposedTest(PhysicalDefenseTest, grenade, defender, [target.uuid]);

            assert.lengthOf(aoeModifiers(grenade, test), 0);
        });

        it('does not apply the modifier for a targeted actor resisting a direct combat spell', async () => {
            const spell = await factory.createItem({
                type: 'spell',
                system: { category: 'combat', range: 'los_a', combat: { type: 'direct' } },
            });
            const defender = await factory.createActor({ type: 'character' });
            const test = createOpposedTest(CombatSpellDefenseTest, spell, defender, [defender.uuid]);

            assert.isTrue(spell.isAreaOfEffect());
            assert.isTrue(spell.hasOpposedTest());
            assert.lengthOf(aoeModifiers(spell, test), 0);
        });
    });
};
