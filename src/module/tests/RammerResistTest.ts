import { SR5Actor } from '../actor/SR5Actor';
import { DataDefaults } from '../data/DataDefaults';
import { ModifiableValue } from '../mods/ModifiableValue';
import { CombatRules } from '../rules/CombatRules';
import { DamageType } from '../types/item/Action';
import { PhysicalDefenseTestData } from './PhysicalDefenseTest';
import { PhysicalResistTest, PhysicalResistTestData } from './PhysicalResistTest';
import { TestOptions } from './SuccessTest';
import { TestCreator } from './TestCreator';

/**
 * A vehicle that rams somebody is damaged as well. See SR5#203 'Ramming'
 *
 * This only starts a normal physical resist test, with the damage of the ramming vehicle instead of its target.
 */
export class RammerResistTest extends PhysicalResistTest {
    static override async executeMessageAction(defenseData: PhysicalDefenseTestData, messageId: string, options: Partial<TestOptions>) {
        const { damage, sourceUuid } = defenseData.against;
        const rammer = sourceUuid ? await fromUuid(sourceUuid) : undefined;
        if (!(rammer instanceof SR5Actor)) return;
        if (!rammer.isOwner) {
            ui.notifications?.error('SR5.Errors.CantExecuteTest', { localize: true });
            return;
        }

        const action = DataDefaults.createData('action_roll', {
            ...PhysicalResistTest._getDefaultTestAction(),
            test: PhysicalResistTest.name,
        });
        const data = TestCreator._prepareTestDataWithAction(action, rammer, {
            ...TestCreator._minimalTestData(),
            title: this.label,
        }) as PhysicalResistTestData;
        data.incomingDamage = this._getRammerDamage(damage, rammer);

        await new PhysicalResistTest(data, { source: rammer }, options).execute();
    }

    /**
     * Only half of the damage before net hits is done to the ramming vehicle.
     */
    static _getRammerDamage(damage: DamageType, rammer: SR5Actor): DamageType {
        const half = foundry.utils.duplicate(damage) as DamageType;
        half.base = Math.ceil(damage.value / 2);
        half.changes = [];
        ModifiableValue.calcTotal(half);

        return CombatRules.modifyDamageTypeAfterHit(half, rammer);
    }
}
