import { SR5Actor } from '../actor/SR5Actor';
import { ActiveSensorLockFlow } from '../flows/ActiveSensorLockFlow';
import { SR5Item } from '../item/SR5Item';
import { RiggingRules } from '../rules/RiggingRules';
import { ActionRollType } from '../types/item/Action';
import { Translation } from '../utils/strings';
import { OpposedTest } from './OpposedTest';
import { SuccessTestData } from './SuccessTest';

/**
 * A vehicle tries to keep its sensor lock on a target that evades detection. See SR5#184 'Active Targeting'
 */
export class OpposedEvadeDetectionTest extends OpposedTest {
    override get successLabel(): Translation {
        return 'SR5.TestResults.EvadeDetectionFailure';
    }

    override get failureLabel(): Translation {
        return 'SR5.TestResults.EvadeDetectionSuccess';
    }

    override get testCategories(): Shadowrun.ActionCategories[] {
        return ['rigging'];
    }

    static override _prepareActionTestData(
        action: ActionRollType,
        document: SR5Actor | SR5Item,
        data: SuccessTestData,
        againstData?: SuccessTestData
    ) {
        const vehicle = document instanceof SR5Actor ? document.asType('vehicle') : undefined;
        if (vehicle) {
            const isAutopilot = vehicle.system.controlMode === 'autopilot';
            RiggingRules.applyResolvedAction(action, {
                attribute: isAutopilot ? 'pilot' : 'intuition', attribute2: '', skill: 'perception', limit: { attribute: 'sensor' },
            });
        }

        return super._prepareActionTestData(action, document, data, againstData);
    }

    override async processFailure() {
        await super.processFailure();

        const target = this.against.actor;
        if (!target || !this.actor) return;

        if (!this.beforeEdge) this.data.previousSensorLock = ActiveSensorLockFlow.getNetHits(this.actor, target);
        await ActiveSensorLockFlow.removeSensorLock(target, this.actor.uuid);
    }

    override async processSuccess() {
        await super.processSuccess();
        if (!this.beforeEdge || this.repeatsOutcome) return;

        const target = this.against.actor;
        const { previousSensorLock } = this.data;
        if (target && this.actor && previousSensorLock) {
            await ActiveSensorLockFlow.restoreSensorLock(this.actor, target, previousSensorLock);
        }
    }
}
