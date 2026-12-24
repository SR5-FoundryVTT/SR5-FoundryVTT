import { SR5Actor } from '@/module/actor/SR5Actor';
import { DamageApplicationFlow } from '@/module/actor/flows/DamageApplicationFlow';
import { DataDefaults } from '@/module/data/DataDefaults';
import { ActiveSensorLockFlow } from '@/module/flows/ActiveSensorLockFlow';

export type RiggerTargetMutationData =
    | { action: 'applySensorLock'; targetUuid: string; attackerUuid: string; netHits: number }
    | { action: 'removeSensorLock'; targetUuid: string; attackerUuid?: string | null }
    | { action: 'applyPhysicalDamage'; targetUuid: string; amount: number; sourceActorUuid?: string };

async function authorizeSourceActor(sender: User, actorUuid?: string): Promise<SR5Actor | null> {
    if (!actorUuid) return null;
    const sourceActor = await fromUuid(actorUuid);
    if (!(sourceActor instanceof SR5Actor)) return null;
    if (!sender.isGM && !sourceActor.testUserPermission(sender, 'OWNER')) return null;
    return sourceActor;
}

/**
 * Handle different socket related flows that are not specifically connected to single functions but overall socket behavior or helpers.
 */
export const SocketMessageFlow = {
    /**
     * Provide a general helper to update any set of documents as a GM user.
     * 
     * @param message.data [Array] of {uuid: string, updateData: any}
     */
    async handleUpdateDocumentsAsGMMessage(message: Shadowrun.SocketMessageData) {
        if (!game.user?.isGM) return;

        console.debug('Shadowrun 5e | Handling update documents as GM message', message);

        for (const documentData of message.data as {uuid: string, updateData: any}[]) {
            const document = await fromUuid(documentData.uuid) as Actor.Implementation | Item.Implementation;
            if (!document) continue;
            if (!documentData.updateData) return;
            await document.update(documentData.updateData);
        }
    },

    /**
     * Execute rigger target mutations (sensor locks, physical damage) on GM client.
     *
     * @param senderId The user who sent the message. Foundry adds it, so it can't be forged like the message itself.
     */
    async handleRiggerTargetMutationAsGM(message: Shadowrun.SocketMessageData, senderId?: string) {
        if (!game.user?.isGM) return;

        const data = message.data as RiggerTargetMutationData | undefined;
        if (!data?.targetUuid) return;

        const sender = senderId ? game.users.get(senderId) : undefined;
        if (!sender) return;

        const target = await fromUuid(data.targetUuid);
        if (!(target instanceof SR5Actor)) return;

        switch (data.action) {
            case 'applySensorLock': {
                const attacker = await authorizeSourceActor(sender, data.attackerUuid);
                if (attacker) {
                    await ActiveSensorLockFlow.applySensorLock(attacker, target, Number(data.netHits) || 0);
                }
                break;
            }
            case 'removeSensorLock': {
                let authorized = sender.isGM || target.testUserPermission(sender, 'OWNER');
                if (!authorized && data.attackerUuid) {
                    const attacker = await fromUuid(data.attackerUuid);
                    authorized = attacker instanceof SR5Actor && attacker.testUserPermission(sender, 'OWNER');
                }
                if (authorized) {
                    await ActiveSensorLockFlow.removeSensorLock(target, data.attackerUuid);
                }
                break;
            }
            case 'applyPhysicalDamage': {
                const sourceActor = await authorizeSourceActor(sender, data.sourceActorUuid);
                if (!sourceActor) break;
                const amount = Number(data.amount) || 0;
                if (amount > 0) {
                    await DamageApplicationFlow.addDamage(
                        target,
                        DataDefaults.createData('damage', {
                            type: { base: 'physical', value: 'physical' },
                            base: amount,
                            value: amount
                        })
                    );
                }
                break;
            }
        }
    }
}
