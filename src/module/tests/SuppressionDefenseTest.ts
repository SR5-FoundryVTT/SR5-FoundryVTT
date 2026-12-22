import { CombatRules } from "../rules/CombatRules";
import { PhysicalDefenseTest, PhysicalDefenseTestData } from "./PhysicalDefenseTest";
import { MinimalActionType } from "../types/item/Action";
import { DeepPartial } from "fvtt-types/utils";


export class SuppressionDefenseTest extends PhysicalDefenseTest<PhysicalDefenseTestData> {

    static override _getDefaultTestAction(): DeepPartial<MinimalActionType> {
        return { attribute: 'reaction', attribute2: 'edge' };
    }

    /**
     * The weapon configures how to defend against its attacks, not against its suppressive fire.
     */
    static override _usesConfiguredDefense(): boolean {
        return false;
    }

    override get testCategories(): Shadowrun.ActionCategories[] {
        return ['defense_suppression'];
    }

    // oxlint-disable-next-line typescript/require-await -- Overrides the async SuccessTest hook, which must keep returning a Promise.
    override async processFailure() {
        this.data.modifiedDamage = CombatRules.modifyDamageAfterSuppressionHit(this.data.incomingDamage);
    }
}