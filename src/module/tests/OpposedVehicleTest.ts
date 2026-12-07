import { DeepPartial } from "fvtt-types/utils";
import { SR5Actor } from "../actor/SR5Actor";
import { SR5Item } from "../item/SR5Item";
import { RiggingRules } from "../rules/RiggingRules";
import { ActionRollType, MinimalActionType } from "../types/item/Action";
import { OpposedTest } from "./OpposedTest";
import { SuccessTestData } from "./SuccessTest";

/**
 * Opposed test for vehicle stunts, chase actions, and ramming defenses.
 * - When a vehicle opposes, it rolls its vehicle pilot skill + Pilot (autopilot) or Reaction (driver) with Handling/Speed limit.
 * - When a character (e.g. pedestrian opposing Ramming) opposes, it rolls Reaction + Intuition (SR5 Core p. 203).
 */
export class OpposedVehicleTest extends OpposedTest {
    static override _getDefaultTestAction(): DeepPartial<MinimalActionType> {
        return {
            attribute: 'reaction',
            attribute2: 'intuition'
        };
    }

    static override _getDocumentTestAction(item: SR5Item, actor: SR5Actor): DeepPartial<MinimalActionType> {
        if (!actor) return {};

        const itemAction = item?.getAction();
        return RiggingRules.resolveOpposedActorAction(actor, 'vehicle', {
            limitAttribute: itemAction?.limit?.attribute,
            opposedSkill: itemAction?.opposed?.skill,
            opposedAttribute: itemAction?.opposed?.attribute,
        });
    }

    static override _prepareActionTestData(
        action: ActionRollType,
        document: SR5Actor | SR5Item,
        data: SuccessTestData,
        againstData?: SuccessTestData
    ) {
        if (document instanceof SR5Actor) {
            const resolved = RiggingRules.resolveOpposedActorAction(document, 'vehicle', {
                limitAttribute: againstData?.action?.limit?.attribute || action.limit?.attribute,
                opposedSkill: againstData?.opposed?.skill,
                opposedAttribute: againstData?.opposed?.attribute,
            });
            RiggingRules.applyResolvedAction(action, resolved);
        }

        return super._prepareActionTestData(action, document, data, againstData);
    }

    override get testCategories(): Shadowrun.ActionCategories[] {
        return ['rigging'];
    }
}
