import { SR5Actor } from "../actor/SR5Actor";
import { FLAGS } from "../constants";
import { DataDefaults } from "../data/DataDefaults";
import { MatrixRules } from "../rules/MatrixRules";
import { SocketMessage } from "../sockets";
import { ResistTestData } from "../tests/flows/ResistTestDataFlow";
import { TestCreator } from "../tests/TestCreator";
import { DamageType } from "../types/item/Action";
import type { RiggerTargetMutationData } from "./SocketMessageFlow";

/**
 * Handles damage application and related effects in the matrix.
 */
export const MatrixDamageFlow = {
    /**
     * Determine if the actor should take biofeedback damage from the damage taken
     * - physical damage to a vehicle becomes biofeedback for the rigger who is jumped into it
     * @param actor
     * @param damage
     */
    async determineBiofeedbackDamage(actor: SR5Actor, damage: DamageType) {
        if (actor.isType('vehicle') && actor.system.controlMode === 'rigger') {
            const rigger = actor.getVehicleDriver();
            if (rigger && damage.type.value === 'physical' && damage.value > 0)
                await this.resistBiofeedback(rigger, this.getBiofeedbackResistDamage(rigger, damage));
            return;
        }

        if (actor.takesBiofeedbackDamageFrom(damage))
            await this.resistBiofeedback(actor, this.getBiofeedbackResistDamage(actor, damage));
    },

    /**
     * Let an actor resist biofeedback damage, which includes dumpshock.
     *
     * @param actor The actor taking the damage. A GM rolls for them, if the user can't.
     * @param damage The biofeedback damage to resist.
     * @param deviceDestroyed A destroyed device has no Firewall left to resist with.
     */
    async resistBiofeedback(actor: SR5Actor, damage: DamageType, deviceDestroyed = false) {
        if (!actor.isOwner) {
            const message: RiggerTargetMutationData = { action: 'resistBiofeedback', targetUuid: actor.uuid!, damage, deviceDestroyed };
            return SocketMessage.emitForGM(FLAGS.ExecuteRiggerTargetMutation, message);
        }

        const action = DataDefaults.createData('action_roll', {
            ...MatrixRules.biofeedbackResistAction(deviceDestroyed),
            test: 'BiofeedbackResistTest',
        });
        const data = TestCreator._prepareTestDataWithAction(action, actor, {
            ...TestCreator._minimalTestData(),
            action,
            type: 'BiofeedbackResistTest',
        }) as ResistTestData;
        data.incomingDamage = damage;
        data.modifiedDamage = damage;

        const test = TestCreator.fromTestData(data, { source: actor });
        await test.execute();
    },

    /**
     * Get the amount of damage an actor needs to resist as Biofeedback Damage
     * - biofeedback comes from 2 sources: Matrix Damage and Physical (meatspace) damage
     * - matrix damage becomes biofeedback when someone in VR takes matrix damage laced with Biofeedback
     * - physical damage becomes biofeedback when a Drone takes damage and someone is Jumped Into it
     * @param actor
     * @param damage
     */
    getBiofeedbackResistDamage(actor: SR5Actor, damage: DamageType) {
        const isMatrix = damage.type.value === 'matrix';
        // if the biofeedback isn't matrix damage, halve the damage to as per SR5 266
        const damageValue = isMatrix ? damage.value : Math.ceil(damage.value / 2);
        // if the biofeedback isn't matrix damage, provide an empty string so it is based on the state of hotsim
        const biofeedback = isMatrix ? damage.biofeedback : '';
        return MatrixRules.createBiofeedbackDamage(damageValue, actor.isUsingHotSim, biofeedback);
    },

    /**
     * Apply dumpshock to an actor and their persona (device).
     *
     * Dumpshock can´t be applied to actors not using VR.
     *
     * @param actor The actor that is affected by dumpshock.
     */
    getDumpshockDamage(actor: SR5Actor) {
        if (!actor.isUsingVR) return DataDefaults.createData('damage', { type: { base: 'stun', value: 'stun' } });

        return MatrixRules.dumpshockDamage(actor.isUsingHotSim);
    },
};
