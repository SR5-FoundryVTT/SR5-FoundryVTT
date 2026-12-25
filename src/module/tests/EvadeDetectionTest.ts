import { DeepPartial } from 'fvtt-types/utils';
import { SR5Actor } from '../actor/SR5Actor';
import { SR5Item } from '../item/SR5Item';
import { RiggingRules } from '../rules/RiggingRules';
import { MinimalActionType } from '../types/item/Action';
import { SuccessTest } from './SuccessTest';

/**
 * Break the sensor lock of a vehicle with a sensor defense test. See SR5#184 'Active Targeting'
 */
export class EvadeDetectionTest extends SuccessTest {
    static override _getDocumentTestAction(item: SR5Item, actor: SR5Actor): DeepPartial<MinimalActionType> {
        if (!actor) return {};
        return RiggingRules.resolveOpposedActorAction(actor, 'sensorLock');
    }

    override get canBeExtended() {
        return false;
    }

    override get testCategories(): Shadowrun.ActionCategories[] {
        return ['rigging'];
    }
}
