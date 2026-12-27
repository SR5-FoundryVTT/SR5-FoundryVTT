import { SR5Item } from "../../item/SR5Item";
import { SR5Actor } from "../SR5Actor";
import { FLAGS } from "../../constants";
import { SocketMessage } from "../../sockets";

/**
 * Handle IC actor behavior and data.
 */
export const MatrixICFlow = {
    /**
     * Connect an IC actor to a host and handle attribute transfer. 
     * 
     * The network connection itself is handled by MatrixNetworkFlow.addSlave!
     * 
     * @param host Host to connect to.
     * @param ic IC to connect to host with.
     */
    async connectToHost(host: SR5Item, ic: SR5Actor) {
        // Allow call to drop out gracefully.
        if (!ic.isType('ic')) return;
        const hostData = host.asType('host');
        if (!hostData) return;

        // Allow local value calculation and data preparation to work without the host item prepared.
        const updateData = {
            rating: hostData.system.rating < 0 ? 0 : hostData.system.rating,
            atts: foundry.utils.duplicate(hostData.system.atts)
        }

        await ic.update({ system: { host: updateData } });
    },

    /**
     * A host has been disconnected from the IC actor.
     * 
     * This means we have to cleanup some data on the IC actor.
     * 
     * NOTE: It is assumed that only GMs update IC actors...
     * 
     * @param ic The disconnected IC actor.
     */
    async disconnectFromHost(ic: SR5Actor) {
        // Graceful exit if not an IC actor.
        if (!ic.isType('ic')) return;

        // Fully reset rating and attributes, to allow users to edit the them using the IC actor sheet.
        const updateData = {
            id: null,
            rating: 0,
            atts: null
        }

        await ic.update({ system: { host: updateData } });
    },

    /**
     * Hanle an updateItem hook for host items.
     * 
     * TODO: This can be reworked using SR5Actor.getRollData() to retrieve host attributes.
     * 
     * This is called for all users. Only the user who updated the host updates its IC.
     *
     * @param host The host updated.
     * @param userId The user who updated the host.
     */
    async handleUpdateItemHost(host: SR5Item, userId: string) {
        if (!host.isType('host')) return;

        for (const ic of host.getIC() as SR5Actor[]) {
            if (userId === game.user?.id) await MatrixICFlow.updateFromHost(host, ic);
            // Some host data isn't stored on the IC actor (marks) and won't cause an automatic render.
            await ic.sheet?.render();
        }
    },

    /**
     * An update has been made to the connected host, update all IC data.
     * 
     * @param host Host to retrieve data from.
     * @param ic IC actor to update.
     */
    async updateFromHost(host: SR5Item, ic: SR5Actor) {
        // Allow call to drop out gracefully.
        if (!ic.isType('ic')) return;
        // TODO: foundry-vtt-types v9
        const hostData = host.asType('host');
        if (!hostData) return;

        const updateData = {
            system: {
                host: {
                    rating: hostData.system.rating,
                    atts: foundry.utils.duplicate(hostData.system.atts)
                }
            }
        }

        // Players can own a host without owning its IC.
        if (ic.isOwner) await ic.update(updateData);
        else SocketMessage.emitForGM(FLAGS.UpdateDocumentsAsGM, [{ uuid: ic.uuid, updateData }]);
    },
}
