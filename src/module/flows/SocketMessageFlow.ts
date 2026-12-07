import { SR5Actor } from '@/module/actor/SR5Actor';
import { DamageApplicationFlow } from '@/module/actor/flows/DamageApplicationFlow';
import { DataDefaults } from '@/module/data/DataDefaults';
import { ActiveSensorLockFlow } from '@/module/flows/ActiveSensorLockFlow';

const ALLOWED_RIGGER_STATUS_IDS = new Set(['sr5spunOut']);

export type RiggerTargetMutationData =
    | { action: 'applySensorLock'; targetUuid: string; attackerUuid: string; netHits: number }
    | { action: 'removeSensorLock'; targetUuid: string; attackerUuid?: string | null }
    | { action: 'toggleStatusEffect'; targetUuid: string; statusId: string; active: boolean }
    | { action: 'applyPhysicalDamage'; targetUuid: string; amount: number };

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

        const target = await fromUuid(data.targetUuid);
        if (!(target instanceof SR5Actor)) return;

        switch (data.action) {
            case 'applySensorLock': {
                const attacker = await fromUuid(data.attackerUuid);
                if (attacker instanceof SR5Actor) {
                    await ActiveSensorLockFlow.applySensorLock(attacker, target, Number(data.netHits) || 0);
                }
                break;
            }
            case 'removeSensorLock': {
                await ActiveSensorLockFlow.removeSensorLock(target, data.attackerUuid);
                break;
            }
            case 'toggleStatusEffect': {
                if (ALLOWED_RIGGER_STATUS_IDS.has(data.statusId)) {
                    await target.toggleStatusEffect(data.statusId, { active: Boolean(data.active) });
                }
                break;
            }
            case 'applyPhysicalDamage': {
                const amount = Number(data.amount) || 0;
                if (amount > 0) {
                    await DamageApplicationFlow.addPhysicalDamage(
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
