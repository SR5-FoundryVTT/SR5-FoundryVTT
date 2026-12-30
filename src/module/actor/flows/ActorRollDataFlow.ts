import { TestCreator } from '@/module/tests/TestCreator';
import { RollDataOptions } from "../../item/Types";
import { SR5Actor } from "../SR5Actor";
import { SR5Item } from "../../item/SR5Item";
import { RiggingRules } from '@/module/rules/RiggingRules';
import type { Translation } from '@/module/utils/strings';
import { FLAGS, SYSTEM_NAME } from '@/module/constants';
import { getProjectionState } from '@/module/vision/astralProjection/AstralProjectionState';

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
        if (actor.isType('character')
            && ActorRollDataFlow.isAstrallyProjecting(actor)
            && !ActorRollDataFlow.isPhysicalBodyTest(options)) {
            // injectAstralRollData replaces attribute entries, so copy the container it writes to.
            rollData = { ...rollData, attributes: { ...rollData.attributes } };
            ActorRollDataFlow.injectAstralRollData(actor, rollData, options);
        }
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
     * Determine if a test resolves for the physical body of a projecting character.
     *
     * Body and astral form share a single actor, so the test being rolled is the only signal for
     * which of the two is acting. SR5#315 limits the mental for physical attribute swap to what the
     * astral form does. Test classes declare when they act on the physical body, including before
     * TestCreator has constructed an instance.
     *
     * @param options Roll context identifying the registered test implementation.
     */
    isPhysicalBodyTest: function(options: RollDataOptions) {
        const test = options.testData?.action?.test ?? options.action?.test;
        return TestCreator._getTestClass(test)?.usesPhysicalBody() ?? false;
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
    injectAstralRollData: function(_actor: SR5Actor, rollData: any, _options: RollDataOptions) {
        const attributes = rollData.attributes;
        if (!attributes) return;
        const astralAttributes = {
            agility: attributes.logic,
            reaction: attributes.intuition,
            strength: attributes.charisma,
            body: attributes.willpower,
        };
        for (const [physical, mental] of Object.entries(astralAttributes)) {
            if (mental) attributes[physical] = foundry.utils.deepClone(mental);
        }
    },

    /**
     * Determine if an actor is astrally projecting.
     *
     * A linked actor is flagged by AstralProjectionFlow for as long as it projects. A synthetic actor
     * inherits its base actor's flags, so an unlinked token only projects when its own token is part of
     * a projection. A projected form shares its body's synthetic actor, whose token is the body.
     *
     * token.actor is never read here. ActorDelta construction calls getRollData while an unlinked
     * token's synthetic actor is still being materialized, and reading token.actor would recursively
     * materialize that same delta, or its projected form's delta.
     */
    isAstrallyProjecting(actor: SR5Actor) {
        if (actor.isToken) return !!getProjectionState(actor.token);
        return !!actor.getFlag(SYSTEM_NAME, FLAGS.AstralProjecting);
    },
}
