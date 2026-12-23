import { OpposedTest, OpposedTestData } from './OpposedTest';

/**
 * The resistance against a detection, health, illusion or manipulation spell. SR5#281.
 * Direct combat spells are resisted with CombatSpellDefenseTest.
 */
export class SpellResistTest<T extends OpposedTestData = OpposedTestData> extends OpposedTest<T> {}
