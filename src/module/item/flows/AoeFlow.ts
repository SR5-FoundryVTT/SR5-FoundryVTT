import { ModifiableValue } from "src/module/mods/ModifiableValue";
import { OpposedTest } from "src/module/tests/OpposedTest";
import { SR5Item } from "../SR5Item";

/**
 * Handlee Area of Effect related functionality for SR5Items
 */
export const AoeFlow = {

    /**
     * Determine if the actor of an opposed test is a target of the original / active test.
     */
    isActorTargetedByTest(opposedTest: OpposedTest): boolean {
        const actor = opposedTest.actor;
        if (!actor) return false;

        const { targetUuids = [], targetActorsUuid = [] } = opposedTest.against.data;
        const targeted = [...targetUuids, ...targetActorsUuid];

        return [actor.uuid, actor.token?.uuid].some(uuid => !!uuid && targeted.includes(uuid));
    },

    /**
     * SR5#190 Only actors directly targeted by an area of effect attack get the modifier. 
     * Actors caught in the blast don't defend against it.
     * Only defense tests are affected, resistance tests (i.e. against direct combat spells) are not.
     * @param value The modifiable value array to apply the modifier to.
     * @param item The SR5Item that is causing the area of effect.
     * @param opposedTest The opposed test to check against for targeting.
     */
    applyModifier(value: ModifiableValue, item: SR5Item, opposedTest: OpposedTest) {
        if (!item.hasOpposedTest() || !item.isAreaOfEffect()) return;
        if (!opposedTest.hasTestCategory('defense')) return;

        if (AoeFlow.isActorTargetedByTest(opposedTest)) {
            value.addUnique('SR5.Aoe', -2);
        }
    }
}