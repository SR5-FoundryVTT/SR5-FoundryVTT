import { FLAGS } from '../constants';
import { SocketMessage } from '../sockets';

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
