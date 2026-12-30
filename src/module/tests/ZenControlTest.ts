import { RiggerFlow } from '../flows/RiggerFlow';
import { SuccessTest } from './SuccessTest';

/**
 * A jumped-in rigger spends Edge to keep their vehicle under control, without a roll. See R5#177 'Zen Control'
 */
export class ZenControlTest extends SuccessTest {
    override get canBeExtended() {
        return false;
    }

    override get testCategories(): Shadowrun.ActionCategories[] {
        return ['rigging'];
    }

    override async execute(): Promise<this> {
        const { actor } = this;
        const vehicle = actor?.isType('vehicle') ? actor : actor && RiggerFlow.getJumpedInVehicle(actor);
        const rigger = vehicle && RiggerFlow.getJumpedInRigger(vehicle);
        if (!vehicle || !rigger?.isOwner) {
            ui.notifications.warn(game.i18n.localize('SR5.Rigger.ZenControlNeedsRigger'));
            return this;
        }
        if (rigger.getEdge().uses <= 0) {
            ui.notifications.warn(game.i18n.format('SR5.Rigger.ZenControlNeedsEdge', { rigger: rigger.name }));
            return this;
        }

        await rigger.useEdge();
        await ChatMessage.create({
            speaker: ChatMessage.getSpeaker({ actor: rigger as Actor.Stored }),
            content: game.i18n.format('SR5.Rigger.ZenControlUsed', { rigger: rigger.name, vehicle: vehicle.name }),
        });
        return this;
    }
}
