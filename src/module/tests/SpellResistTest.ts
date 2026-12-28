import { OpposedTest, OpposedTestData } from './OpposedTest';

/**
 * The resistance against a detection, health, illusion or manipulation spell. SR5#281.
 * Direct combat spells are resisted with CombatSpellDefenseTest.
 */
export class SpellResistTest<T extends OpposedTestData = OpposedTestData> extends OpposedTest<T> {
    /** Only mana spells affect an astral form (SR5#314), and those aren't resisted with physical attributes. */
    static override usesPhysicalBody(): boolean {
        return true;
    }
}
