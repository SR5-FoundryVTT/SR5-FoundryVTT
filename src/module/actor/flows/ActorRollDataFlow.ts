import { RollDataOptions } from "../../item/Types";
import { SR5Actor } from "../SR5Actor";
import { SR5Item } from "../../item/SR5Item";
import { RiggingRules } from '@/module/rules/RiggingRules';
import type { Translation } from '@/module/utils/strings';

/**
 * Handling around actor roll data resolution.
 * 
 * Functionality here 
 */
export const ActorRollDataFlow = {
    /**
     * Use the given roll data to inject values for a roll of the given actor.
     * 
     * This can result in roll data with mixed values from different actors / items.
     * 
     * @param actor
     * @param rollData
     * @param options
     */
    getRollData: function(actor: SR5Actor, rollData: any, options: RollDataOptions) {
        if (actor.isType('vehicle')) ActorRollDataFlow.injectVehicleDriverRollData(actor, rollData, options);
        if (actor.isType('vehicle')) ActorRollDataFlow.injectAutopilotRollData(actor, rollData, options);
        if (actor.isType('vehicle')) ActorRollDataFlow.injectUntrainedRollData(rollData, options);
        return rollData;
    },

    /**
     * Inject Driver's Attributes into the RollData if the vehicle is controlled by a driver
     */
    injectVehicleDriverRollData: function(actor: SR5Actor, rollData: SR5Actor['system'], _options: RollDataOptions = {}) {
        const driver = actor.getVehicleDriver()
        if (!driver) return;

        // if the driver is in control of the vehicle, inject the driver's attributes and skills
        if (actor.isControlledByDriver()) {
            RiggingRules.modifyRollDataForDriver(driver, rollData);
        }

        if (actor.isType('vehicle') && actor.system.controlMode === 'rigger') {
            RiggingRules.injectDriverInitiative(driver, rollData);
        }
    },

    /**
     * Inject the Pilot rating and the autosofts of a vehicle that nobody controls.
     */
    injectAutopilotRollData: function(actor: SR5Actor<'vehicle'>, rollData: any, options: RollDataOptions) {
        if (actor.system.controlMode !== 'autopilot') return;

        const { action, sourceItemUuid } = options.testData ?? {};
        // Items of an actor within a compendium can't be found this way.
        const item = sourceItemUuid ? foundry.utils.fromUuidSync(sourceItemUuid, { strict: false }) : null;
        const weapon = item instanceof SR5Item ? item.asType('weapon') : undefined;
        RiggingRules.injectAutosoftSkills(actor, rollData, {
            attack: weapon && action ? { weapon, skill: action.skill } : undefined,
            localize: (key: string) => game.i18n.localize(key),
            format: (key, data) => game.i18n.format(key as Translation, data),
        });
        RiggingRules.namePilotInRollData(rollData);
    },

    /**
     * Inject the skill a vehicle rolls without having it, neither from its driver nor from an autosoft.
     */
    injectUntrainedRollData: function(rollData: any, options: RollDataOptions) {
        const skill = (options.action ?? options.testData?.action)?.skill;
        RiggingRules.addUntrainedSkills(rollData, skill, (key: string) => game.i18n.localize(key));
    },

    /**
     * Inject values for an actor on the astral plane.
     * 
     * TODO: Hand over to a MagicRules implementation.
     * 
     * @param actor 
     * @param rollData 
     * @param options 
     */
    injectAstralRollData: function(_actor: SR5Actor, _rollData: unknown, _options: RollDataOptions) {
    },
}
