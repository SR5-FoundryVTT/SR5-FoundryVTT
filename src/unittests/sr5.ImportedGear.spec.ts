import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { SR5TestFactory } from './utils';
import { SR5Actor } from '../module/actor/SR5Actor';
import { SR5Item } from '../module/item/SR5Item';
import { TestCreator } from '../module/tests/TestCreator';
import { CombatSpellDefenseTest } from '../module/tests/CombatSpellDefenseTest';
import { BonusHelper } from '../module/apps/itemImport/helper/BonusHelper';
import type { DocCreateData } from '../module/apps/itemImport/helper/BonusConstant';
import type { BonusSchema } from '../module/apps/itemImport/schema/BonusSchema';

const text = (value: string) => ({ _TEXT: value });

/** Item data with the effects that a Chummer bonus becomes on import. */
const withBonus = (type: Item.ConfiguredSubType, bonus: object, system: object = {}) => {
    const source = { name: '#QUENCH', type, system, effects: [] };
    BonusHelper.addBonus(source as unknown as DocCreateData, bonus as BonusSchema);
    return source as Item.CreateData;
};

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
};
