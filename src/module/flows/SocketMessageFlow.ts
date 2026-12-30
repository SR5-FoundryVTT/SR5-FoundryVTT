import { SR5Actor } from '@/module/actor/SR5Actor';
import { DamageApplicationFlow } from '@/module/actor/flows/DamageApplicationFlow';
import { DataDefaults } from '@/module/data/DataDefaults';
import { ActiveSensorLockFlow } from '@/module/flows/ActiveSensorLockFlow';
import { FLAGS } from '../constants';
import { SocketMessage } from '../sockets';

const ALLOWED_RIGGER_STATUS_IDS = new Set(['sr5spunOut']);

export type RiggerTargetMutationData =
    | { action: 'applySensorLock'; targetUuid: string; attackerUuid: string; netHits: number; requestingUserId?: string }
    | { action: 'removeSensorLock'; targetUuid: string; attackerUuid?: string | null; requestingUserId?: string }
    | { action: 'toggleStatusEffect'; targetUuid: string; statusId: string; active: boolean; sourceActorUuid?: string; requestingUserId?: string }
    | { action: 'applyPhysicalDamage'; targetUuid: string; amount: number; sourceActorUuid?: string; requestingUserId?: string };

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
     * Execute rigger target mutations (sensor locks, allowlisted status effects, physical damage) on GM client.
     */
    async handleRiggerTargetMutationAsGM(message: Shadowrun.SocketMessageData) {
        if (!game.user?.isGM) return;

        const data = message.data as RiggerTargetMutationData | undefined;
        if (!data?.targetUuid) return;

        const sender = data.requestingUserId ? game.users?.get(data.requestingUserId) : undefined;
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
            case 'toggleStatusEffect': {
                const sourceActor = await authorizeSourceActor(sender, data.sourceActorUuid);
                if (sourceActor && ALLOWED_RIGGER_STATUS_IDS.has(data.statusId)) {
                    await target.toggleStatusEffect(data.statusId, { active: Boolean(data.active) });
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
    },

    /**
     * Update an actor, using a GM user when the current user isn't allowed to.
     *
     * Without an active GM the user is notified and the update is dropped, so the test causing it can finish.
     */
    async updateActor(actor: Pick<Actor.Implementation, 'uuid' | 'isOwner' | 'update'>, updateData: Record<string, unknown>) {
        if (actor.isOwner) {
            await actor.update(updateData as Actor.UpdateData);
            return;
        }
        try {
            SocketMessage.emitForGM(FLAGS.UpdateDocumentsAsGM, [{ uuid: actor.uuid, updateData }]);
        } catch (error) {
            console.error(`Shadowrun 5e | Could not update ${actor.uuid} as GM.`, error);
        }
    },
    
}
