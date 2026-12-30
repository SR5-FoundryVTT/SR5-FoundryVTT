import { MatrixSpottingFlow } from '../vision/augmentedReality/MatrixSpottingFlow';
import { SR5Actor } from "../actor/SR5Actor";
import { Helpers } from "../helpers";
import { MatrixNetworkFlow } from "../item/flows/MatrixNetworkFlow";
import MatrixTargetDocument = Shadowrun.MatrixTargetDocument;
import { SR5Item } from '@/module/item/SR5Item';
import { ActorOwnershipFlow } from '@/module/actor/flows/ActorOwnershipFlow';
import { MatrixRules } from '@/module/rules/MatrixRules';

/**
 * Handles targeting in the matrix.
 */
export const MatrixTargetingFlow = {
    /**
     * The host an actor's icon is connected to.
     *
     * Grids and no network both count as outside any host, as such icons share the open Matrix.
     *
     * @param actor Any actor, also one without a Matrix icon.
     * @returns The uuid of the host, or null when not connected to one.
     */
    getHostUuid(actor: SR5Actor | null | undefined): string | null {
        // Looking up the network of a non-matrix actor logs an error.
        if (!actor?.isMatrixActor) return null;
        const network = actor.network;
        return network?.isType('host') ? network.uuid : null;
    },

    /**
     * How the networks of a viewing actor's icon and a target actor's icon relate.
     *
     * This is the rule used for the icon lists of actor sheets and for augmented reality on the canvas.
     *
     * @param viewer The actor looking at the Matrix. Without one, the viewer is outside any host.
     * @param target The actor whose icon is looked at.
     * @returns visible: the viewer can see the target's icon.
     *          sameHost: both are in the same host (SR5#246). Treating icon distance as zero
     *                    there is a system convention. SR5#235 describes distance to the host itself.
     */
    getIconNetworkRelation(viewer: SR5Actor | null | undefined, target: SR5Actor) {
        const viewerHost = this.getHostUuid(viewer);
        const targetHost = this.getHostUuid(target);
        return {
            visible: MatrixRules.iconIsVisibleOnNetwork(viewerHost, targetHost, target.type === 'ic'),
            sameHost: viewerHost !== null && viewerHost === targetHost,
        };
    },

    /**
     * Whether the icon of a viewing actor can see the icon of a target actor, based on their networks.
     */
    canSeeIcon(viewer: SR5Actor, target: SR5Actor): boolean {
        return this.getIconNetworkRelation(viewer, target).visible;
    },

    /**
     * Whether two actors' icons are connected to the same host.
     */
    sharesHost(viewer: SR5Actor, target: SR5Actor): boolean {
        return this.getIconNetworkRelation(viewer, target).sameHost;
    },

    /**
     * Return a list of matrix targets, of all types, for the given actor.
     * 
     * @param actor A matrix persona actor.
     * @returns Any possible matrix traget visible to the actor.
     */
    getTargets(actor: SR5Actor) {
        if (!actor.hasPersona) {
            return { targets: [] } 
        }

        // Prepare all targets based on network connection.
        const network = actor.network;
        const targets = network?.isType('host') ?
            this.prepareHostTargets(actor) :
            this.prepareGridTargets(actor);

        return { targets };
    },

    /**
     * Prepare a list of possible matrix targets in a host network for the given persona matrix icon.
     * 
     * @param actor The actor to use as matrix icon.
     */
    prepareHostTargets(actor: SR5Actor) {
        const host = actor.network;
        if (!host?.isType('host')) {
            console.error('Shadowrun 5e | Actor is not connected to a host network');
            return [];
        }

        const targets: Shadowrun.MatrixTargetDocument[] = []

        for (const slave of host.slaves) {
            const type = MatrixNetworkFlow.getDocumentType(slave);
            // For persona slaves get their possible token.
            // taM check this
            const token = 'getToken' in slave ? slave.getToken() : null;

            // Remove the actor itself from the list of targets.
            if (slave.uuid === actor.uuid) continue;
            // Validate Foundry VTT visibility.
            if (!game.user?.isGM && slave instanceof SR5Actor && this._isHiddenOnScene(slave)) continue;

            targets.push({
                name: slave.name,
                type,
                document: slave,
                token,
                runningSilent: slave.isRunningSilent(),
                network: host.name || '',
                icons: []
            });
        }

        this._removeInvisibleIcons(targets);

        return targets;
    },

    /**
     * Is the actor only present on the viewed scene through hidden tokens?
     *
     * A connected actor from the sidebar stands for all of its tokens, linked or not.
     */
    _isHiddenOnScene(actor: SR5Actor) {
        const tokens = actor.token ? [actor.token] : canvas.scene?.tokens.filter(token => token.actorId === actor.id) ?? [];
        return tokens.length > 0 && tokens.every(token => token.hidden);
    },

    /**
     * Prepare a list of Matrix Targets that are all Owned Icons
     * This is unrelated to the PAN -- this is based on whether the actor "owns" the item in terms of Shadowrun ownership
     * @param actor
     */
    prepareOwnIcons(actor: SR5Actor): Shadowrun.MarkedDocument[] {
        const targets: Shadowrun.MarkedDocument[] = [];

        if (!actor.uuid) return [];

        const seenActorIds = new Set<string>();

        if (canvas.scene?.tokens) {
            for (const token of canvas.scene.tokens) {
                if (!token.actor?.uuid) continue;
                if (token.actor.uuid === actor.uuid || token.actor.id === actor.id) continue;

                if (token.actor instanceof SR5Actor && ActorOwnershipFlow._isOwnerOfActor(actor, token.actor)) {
                    if (token.actor.id) seenActorIds.add(token.actor.id);
                    if (token.actorId) seenActorIds.add(token.actorId);
                    seenActorIds.add(token.actor.uuid);

                    const type = MatrixNetworkFlow.getDocumentType(token.actor);
                    targets.push({
                        name: token.name,
                        document: token.actor as Actor.Stored,
                        token,
                        runningSilent: token.actor.isRunningSilent(),
                        network: this._getNetworkName(token.actor.network),
                        type,
                        icons: [],
                        marks: 0,
                        markId: null,
                    });
                }
            }
        }

        if (game.actors) {
            const actors = (game.actors.contents ?? game.actors).filter((a) => {
                if (a === actor || a.id === actor.id || a.uuid === actor.uuid) return false;
                if ((a.id && seenActorIds.has(a.id)) || (a.uuid && seenActorIds.has(a.uuid))) return false;
                return a instanceof SR5Actor && ActorOwnershipFlow._isOwnerOfActor(actor, a);
            });

            for (const slave of actors) {
                const type = MatrixNetworkFlow.getDocumentType(slave);
                const name = slave.getToken()?.name ?? slave.name;
                targets.push({
                    name,
                    document: slave,
                    token: null,
                    runningSilent: slave.isRunningSilent(),
                    network: this._getNetworkName(slave.network),
                    type,
                    icons: [],
                    marks: 0,
                    markId: null,
                });
            }
        }
        this._dedupeTargetsByDocumentUuid(targets);

        if (actor.isType('vehicle')) {
            const isControlled = actor.system.controlMode === 'remote' || actor.system.controlMode === 'rigger';
            const driver = actor.getVehicleDriver();
            const masterDevice = actor.master;
            const masterActor = masterDevice?.actorOwner;
            const riggerActor = driver || masterActor;

            const droneTarget: Shadowrun.MarkedDocument = {
                name: actor.getToken()?.name ?? actor.name,
                document: actor as Actor.Stored,
                token: actor.getToken(),
                runningSilent: actor.isRunningSilent(),
                network: this._getNetworkName(actor.network),
                type: MatrixNetworkFlow.getDocumentType(actor),
                icons: [],
                marks: 0,
                markId: null,
            };

            if (isControlled && riggerActor) {
                const riggerTarget: Shadowrun.MarkedDocument = {
                    name: riggerActor.getToken()?.name ?? riggerActor.name,
                    document: riggerActor as Actor.Stored,
                    token: riggerActor.getToken(),
                    runningSilent: riggerActor.isRunningSilent(),
                    network: this._getNetworkName(riggerActor.network),
                    type: MatrixNetworkFlow.getDocumentType(riggerActor),
                    icons: [droneTarget],
                    marks: 0,
                    markId: null,
                };
                return [riggerTarget];
            }

            return [droneTarget];
        }

        // For characters/other actors, separate controlled drones (indented) from autopilot ones (top-level)
        const controlledTargets: Shadowrun.MarkedDocument[] = [];
        const autonomousTargets: Shadowrun.MarkedDocument[] = [];

        for (const target of targets) {
            const doc = target.document;
            if (doc instanceof SR5Actor && doc.type === 'vehicle') {
                const mode = (doc.system as any)?.controlMode;
                if (mode === 'remote' || mode === 'rigger') {
                    controlledTargets.push(target);
                } else {
                    autonomousTargets.push(target);
                }
            } else {
                controlledTargets.push(target);
            }
        }

        const selfTarget: Shadowrun.MarkedDocument = {
            name: actor.getToken()?.name ?? actor.name,
            document: actor as Actor.Stored,
            token: actor.getToken(),
            runningSilent: actor.isRunningSilent(),
            network: this._getNetworkName(actor.network),
            type: MatrixNetworkFlow.getDocumentType(actor),
            icons: controlledTargets,
            marks: 0,
            markId: null,
        };

        return [selfTarget, ...autonomousTargets];
    },

    /**
     * Prepare a list of possible matrix targets in a grid network for the given persona matrix icon.
     * @param actor The actor to use as matrix icon.
     */
    prepareGridTargets(actor: SR5Actor) {
        const targets: Shadowrun.MatrixTargetDocument[] = [];

        // Collect all grid connected documents without scene tokens.
        // Scene Tokens will be collected separately.
        for (const grid of MatrixNetworkFlow.getGrids({ players: true })) {
            for (const slave of grid.slaves) {
                // Filter out the actor itself.
                if (slave.uuid === actor.uuid) continue;

                // Skip actor tokens as they're collected separately.
                if (slave instanceof SR5Actor && slave.getToken()) continue;

                const type = MatrixNetworkFlow.getDocumentType(slave);

                targets.push({
                    name: slave.name,
                    document: slave,
                    token: null,
                    runningSilent: slave.isRunningSilent(),
                    network: grid.name || '',
                    type,
                    icons: []
                });
            }
        }

        // Collect all scene tokens, which might also include personas outside any grid.
        if (canvas.scene?.tokens) {
            // Collect all scene tokens.
            for (const token of canvas.scene.tokens) {
                // Throw away unneeded tokens.
                if (!token.actor?.uuid) continue;
                const target = token.actor;
                /// Remove the actor itself from the list of targets.
                if (target.uuid === actor.uuid) continue;
                // Validate Foundry VTT visibility.
                if (!game.user?.isGM && token.hidden) continue;
                // Filter out IC as they can't be targeted outside their host.
                if (target.isType('ic')) continue;

                // Filter out persona based on matrix rules.
                if (!actor.matrixPersonaIsVisible(target)) continue;

                // filter out targets that don't have a persona or any wireless devices
                if (!target.hasPersona && !target.hasWirelessDevices()) continue;

                const type = MatrixNetworkFlow.getDocumentType(target);
                targets.push({
                    name: token.name,
                    document: token.actor as Actor.Stored,
                    token,
                    runningSilent: token.actor.isRunningSilent(),
                    network: token.actor.network?.name ?? '',
                    type,
                    icons: []
                })
            }
        }

        this._dedupeTargetsByDocumentUuid(targets);
        this._removeInvisibleIcons(targets, actor);

        // Sort all targets by grid name first and target name second.
        targets.sort((a, b) => {
            const gridNameA = a.network.toLowerCase();
            const gridNameB = b.network.toLowerCase();
            const nameA = a.document.name.toLowerCase();
            const nameB = b.document.name.toLowerCase();

            if (gridNameA < gridNameB) return -1;
            if (gridNameA > gridNameB) return 1;
            if (nameA < nameB) return -1;
            if (nameA > nameB) return 1;
            return 0;
        });

        return targets;
    },

    /**
     * Currently we show silent icons, whenever a persona has other online devices visible.
     * @param targets List of any kind of icon targets.
     */
    _removeInvisibleIcons(targets: MatrixTargetDocument[], viewer?: SR5Actor) {
        for (let index = targets.length - 1; index >= 0; index -= 1) {
            const target = targets[index].document;
            if (viewer && target instanceof SR5Actor && MatrixSpottingFlow.isLost(viewer, target)) {
                targets.splice(index, 1);
                continue;
            }
            if (viewer && !target.isOfflineIcon() && (target instanceof SR5Actor
                ? MatrixSpottingFlow.knows(viewer, target)
                : target.uuid && viewer.getMarksPlaced(target.uuid) > 0)) continue;
            if (!MatrixTargetingFlow.isIconVisible(target)) targets.splice(index, 1);
        }
    },

    /**
     * Given any icon, check if this icon is generally visible.
     * @param icon The icon to check the visibility for.
     */
    isIconVisible(icon: SR5Actor|SR5Item) {
        if (icon.isOfflineIcon()) return false;
        if (icon instanceof SR5Actor && icon.isRunningSilent() && !icon.hasNonPersonaWirelessDevices()) return false;
        if (icon instanceof SR5Item && icon.isRunningSilent()) return false;
        return true;
    },

    /**
     * Collect matrix icons connected to the document given by uuid.
     * 
     * @param document Retrieve icons connected to this document.
     * @returns List of matrix icons that can be targeted wirelessly.
     */
    getWirelessMatrixIconTargets(document: SR5Actor) {
        const connectedIcons: Shadowrun.MarkedDocument[] = [];

        // Only persona icons should show connected icons.
        if (!(document instanceof SR5Actor)) return connectedIcons;

        const personaDevice = document.getMatrixDevice();
        for (const device of document.wirelessDevices()) {
            // Persona devices don't have their own device icon.
            if (device.uuid === personaDevice?.uuid) continue;
            if (device.isRunningSilent()) continue;

            connectedIcons.push({
                name: Helpers.getChatSpeakerName(device),
                document: device,
                token: null,
                runningSilent: device.isRunningSilent(),
                network: this._getNetworkName(device.master),
                type: MatrixNetworkFlow.getDocumentType(device),
                icons: [],
                marks: 0,
                markId: null,
            });
        }

        return connectedIcons;
    },

    /**
     * Dedpulicate targets entry as the same document can be added mulitple times by different means.
     * 
     * One case would be a linked actor having three tokens on scene.
     * 
     * @param targets A list of matrix targets to deduplicate. The list is modified in place.
     */
    _dedupeTargetsByDocumentUuid(targets: MatrixTargetDocument[]) {
        const seenDocumentUuids = new Set<string>();

        // Iterate classicly for index.
        for (let index = targets.length - 1; index >= 0; index -= 1) {
            const documentUuid = targets[index].document.uuid;

            if (seenDocumentUuids.has(documentUuid)) {
                targets.splice(index, 1);
                continue;
            }

            seenDocumentUuids.add(documentUuid);
        }
    },

    /**
     * Get the best name for a network for display purposes
     * - if the network is a host or grid, use its name
     * - if the network is a device, use the name of the actor it represents
     * @param master
     */
    _getNetworkName(master: SR5Item | null | undefined) {
        if (master) {
            if (master.isType('host', 'grid')) {
                return master.name;
            }

            if (master.isType('device') && master.persona) {
                const actor = master.persona;
                return actor.getToken()?.name ?? actor.name;
            }
        }
        return '';
    }
}
