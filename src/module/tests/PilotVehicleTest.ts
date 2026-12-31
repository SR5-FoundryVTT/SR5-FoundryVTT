import { DeepPartial } from "fvtt-types/utils";
import { SR5Actor } from "../actor/SR5Actor";
import { RiggerFlow } from "../flows/RiggerFlow";
import { SR5Item } from "../item/SR5Item";
import { MinimalActionType } from "../types/item/Action";
import {SuccessTest, SuccessTestData} from "./SuccessTest";

export class PilotVehicleTest<T extends SuccessTestData = SuccessTestData> extends SuccessTest<T> {
    /**
     * A character rolls for the vehicle they drive.
     */
    static override _getTestingActor(actor: SR5Actor): SR5Actor | undefined {
        if (!actor.isType('character')) return actor;

        const vehicles = RiggerFlow.getVehiclesInPlay(actor);
        const rigged = vehicles.filter(vehicle => RiggerFlow.getJumpedInRigger(vehicle));
        const [vehicle, ...others] = rigged.length > 0 ? rigged : vehicles;
        if (vehicle && others.length === 0) return vehicle;

        const warning = vehicle ? 'SR5.Rigger.DrivesSeveralVehicles' : 'SR5.Rigger.DrivesNoVehicle';
        ui.notifications.warn(game.i18n.format(warning, { actor: actor.name }));
        return undefined;
    }

    /**
     * Piloting a vehicle will alter the kind of test that needs to be made based on a few factors.
     *
     * @param item The testing item to cast
     * @param actor The vehicle actor to be casting with
     */
    static override _getDocumentTestAction(item: SR5Item, actor: SR5Actor): DeepPartial<MinimalActionType> {
        // Both item and actor are needed to determine what to roll.
        if (!item || !actor) return {};

        const rawItemLimit = item.getAction()?.limit?.attribute;
        const itemLimit = rawItemLimit && ['handling', 'speed', 'sensor'].includes(rawItemLimit) ? rawItemLimit : undefined;

        const vehicleData = actor.asType('vehicle');
        if (!vehicleData) {
            ui.notifications?.error(game.i18n.localize('SR5.Errors.TestExpectsVehicleOnly'));
            return {};
        }

        const limitAttribute = itemLimit || vehicleData.system.environment;

        switch (vehicleData.system.controlMode) {
            case "autopilot": {
                const attribute = 'pilot';
                const skill = actor.getVehicleTypeSkillName();
                const limit = { attribute: limitAttribute };

                return { attribute, skill, limit };
            }
            case "rigger": {
                const attribute = 'reaction';
                const skill = actor.getVehicleTypeSkillName();
                const limit = { attribute: limitAttribute };

                return { attribute, skill, limit };
            }

            default: {
                const skillId = actor.getVehicleTypeSkillName()!;
                const skillAction = actor.skillActionData(skillId);
                const limit = { attribute: limitAttribute };
                if (!skillAction) {
                    return { attribute: 'reaction', skill: skillId, limit };
                }
                // Only what is rolled depends on the driver. The rest of their skill roll would replace the action.
                const { attribute, skill } = skillAction;
                return { attribute, skill, limit };
            }
        }
    }

    override get testCategories(): Shadowrun.ActionCategories[] {
        return ['rigging']
    }
}