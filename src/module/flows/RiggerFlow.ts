import { SR5Actor } from '@/module/actor/SR5Actor';
import { SR5Item } from '@/module/item/SR5Item';
import { Helpers } from '@/module/helpers';
import { CORE_NAME, FLAGS, SYSTEM_NAME } from '@/module/constants';
import type { InitiativeModeOptions } from '@/module/combat/SR5Combatant';
import { MatrixRules } from '@/module/rules/MatrixRules';
import { MatrixDamageFlow } from '@/module/flows/MatrixDamageFlow';
import type { RiggerTargetMutationData } from '@/module/flows/RiggerSocketFlow';
import { MatrixNetworkFlow } from '@/module/item/flows/MatrixNetworkFlow';
import { SocketMessage } from '@/module/sockets';
import type { TrackType } from '@/module/types/template/ConditionMonitors';
import type { ConditionType } from '@/module/types/template/Condition';

const { fromUuidSync } = foundry.utils;

type FreeControlMode = Exclude<Actor.SystemOfType<'vehicle'>['controlMode'], 'rigger'>;
export type SimMode = Extract<InitiativeModeOptions, 'cold_sim' | 'hot_sim'>;

/**
 * What throws a rigger out of their vehicle, see SR5#269.
 * - vehicle: the vehicle has been destroyed or bricked
 * - device: the commlink or RCC of the rigger has been destroyed or bricked
 * - connection: somebody pulled the cable
 */
export type EjectReason = 'vehicle' | 'device' | 'connection';

const ejectReasonLabels = {
    vehicle: 'SR5.Rigger.DumpShockVehicleDestroyed',
    device: 'SR5.Rigger.DumpShockDeviceDestroyed',
    connection: 'SR5.Rigger.DumpShockConnectionSevered',
} as const;

const isFull = (track?: TrackType | ConditionType) => !!track && track.max > 0 && track.value >= track.max;

/** The vehicles that are being vacated right now, by their uuid. */
const vacating = new Map<string, Promise<void>>();

/** Let a GM do what the user has no permission for. */
const askGM = (data: RiggerTargetMutationData) => { SocketMessage.emitForGM(FLAGS.ExecuteRiggerTargetMutation, data); };

export function isRiggerInterfaceItem(item: SR5Item): boolean {
    if (!item || !item.isType('modification')) return false;
    const isVehicleOrDrone = item.system.type === 'vehicle' || item.system.type === 'drone';
    return isVehicleOrDrone && item.system.mod_vehicle?.is_rigger_interface === true;
}

export function hasRiggerInterface(vehicle: SR5Actor): boolean {
    if (!vehicle || !vehicle.isType('vehicle')) return false;
    if (vehicle.system.isDrone) return true;
    return vehicle.items.some(isRiggerInterfaceItem);
}

/**
 * Riggers who jump into vehicles, jump out of them or are thrown out, see SR5#265 to SR5#269.
 */
export const RiggerFlow = {
    isRiggerInterfaceItem,
    hasRiggerInterface,

    registerHooks() {
        Hooks.on('deleteScene', (scene, _options, userId) => {
            if (userId === game.user.id) void this.releaseDeletedScene(scene);
        });
        // The combat tracker shows a rigger and their vehicle as one entry.
        Hooks.on('updateActor', (actor, { system }) => {
            if (!actor.isType('vehicle') || !system || !('controlMode' in system || 'driver' in system)) return;
            if (!game.combats.some(combat => combat.getCombatantsByActor(actor as Actor.Stored).length > 0)) return;
            for (const app of game.combats.apps) void app.render();
        });
    },

    /**
     * Get the rigger who is jumped into a vehicle.
     */
    getJumpedInRigger(vehicle: SR5Actor): SR5Actor | undefined {
        if (!vehicle.isType('vehicle') || vehicle.system.controlMode !== 'rigger') return undefined;
        return vehicle.getVehicleDriver();
    },

    /**
     * Get the vehicle a rigger is jumped into.
     *
     * The vehicle decides. It can be gone or controlled by someone else, while the rigger still points to it.
     */
    getJumpedInVehicle(rigger: SR5Actor): SR5Actor | undefined {
        const uuid = rigger.getFlag(SYSTEM_NAME, 'jumpedInVehicleUuid');
        const vehicle = uuid ? fromUuidSync(uuid) : undefined;
        if (!(vehicle instanceof SR5Actor)) return undefined;
        return this.getJumpedInRigger(vehicle)?.uuid === rigger.uuid ? vehicle : undefined;
    },

    /**
     * Does the token of a character have to stay where it is, as they are jumped into a vehicle?
     *
     * The body of a rigger often rides along in another vehicle, so GMs can still move it with unconstrained movement.
     * Nothing stops the regions and macros of a GM, only a token that is dragged or moved with the keyboard.
     */
    blocksMovement(token: TokenDocument, movement: { method: string }): boolean {
        if (game.user.isGM) {
            if (!['dragging', 'keyboard'].includes(movement.method)) return false;
            if (game.settings.get(CORE_NAME, 'unconstrainedMovement')) return false;
        }
        return !!token.actor && !!this.getJumpedInVehicle(token.actor);
    },

    /**
     * Tell the user why the token of a jumped-in rigger doesn't move.
     */
    notifyBlockedMovement(token: TokenDocument) {
        const vehicle = token.actor && this.getJumpedInVehicle(token.actor);
        const warning = game.user.isGM ? 'SR5.Warnings.TokenMovementLockedJumpedInGM' : 'SR5.Warnings.TokenMovementLockedJumpedIn';
        ui.notifications.warn(game.i18n.format(warning, { vehicle: vehicle?.name ?? '' }));
    },

    /**
     * Find the character the current user would jump into a vehicle with.
     */
    findRigger(vehicle: SR5Actor): SR5Actor | undefined {
        const candidates = [vehicle.getVehicleDriver(), game.user.character, ...Helpers.getControlledTokenActors()];
        return candidates.find((actor): actor is SR5Actor => !!actor?.isType('character') && actor.isOwner);
    },

    /**
     * Let a rigger jump into a vehicle, straight from another one if they are jumped in already.
     *
     * @param options.simMode Overrules the sim mode the rigger uses or would be asked for.
     */
    async jumpIn(rigger: SR5Actor, vehicle: SR5Actor, options: { simMode?: SimMode } = {}) {
        if (!this._canJumpIn(rigger, vehicle)) return;

        const simMode = options.simMode ?? await this._chooseSimMode(rigger, vehicle);
        if (!simMode) return;
        // Somebody else can have jumped in while the user made their choice.
        if (this._isOccupied(rigger, vehicle)) return;

        // Jumping out leads back to this mode, also after going from vehicle to vehicle.
        if (!rigger.getFlag(SYSTEM_NAME, 'previousInitiativeMode')) {
            await rigger.setFlag(SYSTEM_NAME, 'previousInitiativeMode', rigger.initiativeMode);
        }
        for (const other of this._getVehiclesRiggedBy(rigger)) {
            if (other.uuid !== vehicle.uuid) await this.releaseVehicle(other, 'autopilot', { rollInitiative: true });
        }

        await vehicle.update({ system: { driver: rigger.uuid, controlMode: 'rigger' } });
        await vehicle.toggleStatusEffect('sr5riggedVehicle', { active: true });
        for (const combat of game.combats) await combat.clearRiggedInitiative();

        await rigger.setFlag(SYSTEM_NAME, 'jumpedInVehicleUuid', vehicle.uuid!);
        await rigger.toggleStatusEffect('sr5jumpedIn', { active: true });
        await rigger.setInitiativeMode(simMode);

        ui.notifications.info(game.i18n.format('SR5.Rigger.JumpedInSuccess', { rigger: rigger.name, vehicle: vehicle.name }));
        this._showVehicle(vehicle);
    },

    /**
     * Select the token of a vehicle on the current scene and move the view there.
     */
    _showVehicle(vehicle: SR5Actor) {
        const tokens = vehicle.getActiveTokens(true);
        const token = tokens.find(token => token.controlled) ?? tokens[0];
        if (!token) return;

        token.control();
        void canvas.animatePan(token.center);
    },

    /**
     * Let the rigger of a vehicle return to where they jumped in from.
     *
     * Nobody can take a vehicle from a rigger who is jumped into it (SR5#265 'Control Override').
     *
     * @returns Is nobody jumped into the vehicle any more?
     */
    async jumpOut(vehicle: SR5Actor, options: { targetMode?: FreeControlMode } = {}): Promise<boolean> {
        if (!vehicle.isType('vehicle') || vehicle.system.controlMode !== 'rigger') return true;

        const rigger = this.getJumpedInRigger(vehicle);
        if (rigger && !rigger.isOwner) {
            ui.notifications.error(game.i18n.format('SR5.Rigger.AlreadyRigged', { rigger: rigger.name, vehicle: vehicle.name }));
            return false;
        }

        await this.vacate(vehicle, options.targetMode, { rollInitiative: true });
        ui.notifications.info(game.i18n.format('SR5.Rigger.JumpedOutSuccess', { vehicle: vehicle.name }));
        return true;
    },

    /**
     * Free a vehicle and the rigger who is jumped into it, whoever that is.
     *
     * @param options See releaseVehicle.
     */
    async vacate(vehicle: SR5Actor, controlMode?: FreeControlMode, options: { rollInitiative?: boolean } = {}) {
        if (!vehicle.isType('vehicle')) return;

        // Deleting a scene and its actors gets here for each of them, and freeing somebody twice at once fails.
        const uuid = vehicle.uuid!;
        const running = vacating.get(uuid);
        if (running) return running;
        if (vehicle.system.controlMode !== 'rigger') return;

        const vacated = this._vacate(vehicle, controlMode, options).finally(() => { vacating.delete(uuid); });
        vacating.set(uuid, vacated);
        return vacated;
    },

    async _vacate(vehicle: SR5Actor, controlMode?: FreeControlMode, options?: { rollInitiative?: boolean }) {
        const rigger = this.getJumpedInRigger(vehicle);
        if (rigger) await this.releaseRigger(rigger, vehicle.uuid!);
        await this.releaseVehicle(vehicle, controlMode, options);
    },

    /**
     * Throw the rigger out of a vehicle, with everything dumpshock does to them (SR5#229 'Dumpshock & Link-Locking').
     */
    async ejectDriver(vehicle: SR5Actor, reason: EjectReason = 'connection') {
        const rigger = this.getJumpedInRigger(vehicle);
        if (!rigger) return;
        if (!rigger.isOwner || !vehicle.isOwner) {
            return askGM({ action: 'ejectDriver', targetUuid: vehicle.uuid!, reason });
        }

        // The damage depends on the sim mode, which is gone after leaving VR.
        const damage = MatrixRules.dumpshockDamage(rigger.isUsingHotSim);
        await this.releaseRigger(rigger, vehicle.uuid!, 'meatspace');
        await this.releaseVehicle(vehicle);

        await this._createEjectMessage(rigger, vehicle, reason);
        await this._disorient(rigger);
        await MatrixDamageFlow.resistBiofeedback(rigger, damage, reason === 'device');
    },

    /**
     * Throw out a rigger whose vehicle or own device stopped working.
     *
     * @param actor The vehicle or the rigger, whoever took the damage.
     */
    async ejectWhenDestroyed(actor: SR5Actor) {
        if (this.getJumpedInRigger(actor)) {
            const destroyed = isFull(actor.getPhysicalTrack()) || isFull(actor.getMatrixTrack());
            if (destroyed) await this.ejectDriver(actor, 'vehicle');
            return;
        }

        const vehicle = this.getJumpedInVehicle(actor);
        if (vehicle && isFull(actor.getMatrixDevice()?.getCondition())) await this.ejectDriver(vehicle, 'device');
    },

    /**
     * Let a character control a vehicle remotely or leave it to its autopilot.
     *
     * A drone someone starts to control is connected to their RCC, as long as that has room for it (SR5#267).
     */
    async setDroneControlMode(actor: SR5Actor, vehicle: SR5Actor, controlMode: 'autopilot' | 'remote') {
        if (!vehicle.isType('vehicle')) return;
        if (!vehicle.isOwner) {
            ui.notifications.error('SR5.Errors.NoVehicleOwnership', { localize: true });
            return;
        }
        if (!await this.jumpOut(vehicle, { targetMode: controlMode })) return;

        if (controlMode === 'autopilot') {
            await vehicle.update({ system: { controlMode } });
            return;
        }
        await vehicle.update({ system: { controlMode, driver: actor.uuid } });

        const rcc = actor.items.find(item => item.isType('device') && item.system.category === 'rcc' && item.isEquipped());
        if (!rcc || vehicle.hasMaster) return;

        const maxDevices = rcc.getRating() * 3;
        if (rcc.slaves.length >= maxDevices) {
            ui.notifications.warn(game.i18n.format('SR5.Warnings.RCCHasNoRoom', {
                rcc: rcc.name, vehicle: vehicle.name, max: String(maxDevices)
            }));
            return;
        }
        await MatrixNetworkFlow.addSlave(rcc, vehicle);
    },

    /**
     * Check everything a jump needs, so that nothing changes when it isn't possible.
     */
    _canJumpIn(rigger: SR5Actor, vehicle: SR5Actor): boolean {
        if (!vehicle.isType('vehicle') || this.getJumpedInVehicle(rigger)?.uuid === vehicle.uuid) return false;

        if (!vehicle.isOwner) {
            ui.notifications.error('SR5.Errors.NoVehicleOwnership', { localize: true });
            return false;
        }
        if (!rigger.isOwner) {
            ui.notifications.error(game.i18n.format('SR5.Errors.NoRiggerOwnership', { rigger: rigger.name }));
            return false;
        }

        if (this._isOccupied(rigger, vehicle)) return false;

        const missing: string[] = [];
        if (rigger.getControlRigRating() < 1) {
            missing.push(game.i18n.format('SR5.Rigger.MissingControlRig', { rigger: rigger.name }));
        }
        if (!hasRiggerInterface(vehicle)) {
            missing.push(game.i18n.format('SR5.Rigger.MissingRiggerInterface', { vehicle: vehicle.name }));
        }

        // Other actors than characters can't have an implant at all.
        const isRequired = !rigger.isType('character') || game.settings.get(SYSTEM_NAME, FLAGS.RequireRiggerInterface);
        for (const message of missing) {
            if (isRequired) ui.notifications.error(message);
            else ui.notifications.warn(message);
        }
        return !isRequired || missing.length === 0;
    },

    /**
     * Tell the user when somebody else is jumped into a vehicle.
     */
    _isOccupied(rigger: SR5Actor, vehicle: SR5Actor): boolean {
        const occupant = this.getJumpedInRigger(vehicle);
        if (!occupant || occupant.uuid === rigger.uuid) return false;

        ui.notifications.error(game.i18n.format('SR5.Rigger.AlreadyRigged', { rigger: occupant.name, vehicle: vehicle.name }));
        return true;
    },

    /**
     * Riggers in VR keep their sim mode, everyone else has the choice (SR5#266 'VR and Rigging').
     *
     * @returns null when the user closes the dialog.
     */
    async _chooseSimMode(rigger: SR5Actor, vehicle: SR5Actor): Promise<SimMode | null> {
        if (rigger.isUsingVR) return rigger.isUsingHotSim ? 'hot_sim' : 'cold_sim';
        if (rigger.matrixData()?.hot_sim) return 'hot_sim';

        const question = game.i18n.format('SR5.Rigger.ChooseSimMode', {
            rigger: Handlebars.escapeExpression(rigger.name),
            vehicle: Handlebars.escapeExpression(vehicle.name),
        });
        return foundry.applications.api.DialogV2.wait({
            window: { title: 'SR5.Rigger.JumpIn' },
            content: `<p>${question}</p>`,
            buttons: [
                { action: 'cold_sim', label: 'SR5.Labels.ActorSheet.ColdSim', tooltip: 'SR5.Rigger.ColdSimHint', default: true },
                { action: 'hot_sim', label: 'SR5.HotSim', tooltip: 'SR5.Rigger.HotSimHint' },
            ],
            rejectClose: false,
        }) as Promise<SimMode | null>;
    },

    /**
     * Get all vehicles a rigger is jumped into. This should be one at most, but control modes can also be set by hand.
     */
    _getVehiclesRiggedBy(rigger: SR5Actor): SR5Actor[] {
        return this.getDrivenVehicles(rigger).filter(vehicle => this.getJumpedInRigger(vehicle));
    },

    /**
     * Get the vehicles somebody controls in any way. Those on autopilot only belong to them.
     *
     * The vehicle they are jumped into comes first.
     */
    getDrivenVehicles(driver: SR5Actor): SR5Actor[] {
        const actors = [
            this.getJumpedInVehicle(driver),
            ...game.actors,
            ...(canvas.scene?.tokens.map(token => token.actor) ?? []),
        ];
        const vehicles = actors.filter((actor): actor is SR5Actor =>
            !!actor?.isType('vehicle') && actor.system.controlMode !== 'autopilot' && actor.getVehicleDriver()?.uuid === driver.uuid
        );
        return [...new Map(vehicles.map(vehicle => [vehicle.uuid, vehicle])).values()];
    },

    /**
     * Get the vehicles somebody could mean when they do something with theirs.
     *
     * A vehicle in the sidebar that has a token of its own on the scene is only the template for that token.
     */
    getVehiclesInPlay(driver: SR5Actor): SR5Actor[] {
        const vehicles = this.getDrivenVehicles(driver);
        const templates = new Set<string | null | undefined>(vehicles.filter(vehicle => vehicle.isToken).map(vehicle => vehicle.token?.baseActor?.uuid));
        return vehicles.filter(vehicle => !templates.has(vehicle.uuid));
    },

    /**
     * Take a vehicle from its rigger, but leave the rigger as they are.
     *
     * @param options.rollInitiative Let the vehicle act on its own right away, as its rigger left on purpose.
     *                               Otherwise the autopilot takes over in the next Combat Turn, see SR5#269.
     */
    async releaseVehicle(vehicle: SR5Actor, controlMode: FreeControlMode = 'autopilot', { rollInitiative = false } = {}) {
        if (!vehicle.isOwner) return askGM({ action: 'releaseVehicle', targetUuid: vehicle.uuid!, controlMode, rollInitiative });

        const shared = game.combats.map(combat => ({
            combat,
            vehicles: combat.getCombatantsByActor(vehicle as Actor.Stored).flatMap(combatant => {
                const rigger = combatant.riggerCombatant;
                return rigger ? [{ vehicle: combatant, rigger }] : [];
            }),
        }));

        await vehicle.update({ system: { controlMode } });
        await vehicle.toggleStatusEffect('sr5riggedVehicle', { active: false });

        if (!rollInitiative || isFull(vehicle.getPhysicalTrack()) || isFull(vehicle.getMatrixTrack())) return;
        for (const { combat, vehicles } of shared) await combat.rollAfterJumpOut(vehicles);
    },

    /**
     * Free a rigger from a vehicle, unless they are jumped into another one by now. The vehicle can be gone already.
     */
    async releaseRigger(rigger: SR5Actor, vehicleUuid: string, initiativeMode?: InitiativeModeOptions) {
        if (rigger.getFlag(SYSTEM_NAME, 'jumpedInVehicleUuid') !== vehicleUuid) return;
        if (!rigger.isOwner) return askGM({ action: 'releaseRigger', targetUuid: rigger.uuid!, vehicleUuid });

        const mode = initiativeMode ?? rigger.getFlag(SYSTEM_NAME, 'previousInitiativeMode') ?? 'meatspace';
        await rigger.unsetFlag(SYSTEM_NAME, 'jumpedInVehicleUuid');
        await rigger.unsetFlag(SYSTEM_NAME, 'previousInitiativeMode');
        await rigger.toggleStatusEffect('sr5jumpedIn', { active: false });
        await rigger.setInitiativeMode(mode);
    },

    /**
     * Free everybody who was jumped in with a token of a deleted scene. Foundry doesn't delete these tokens one by one.
     */
    async releaseDeletedScene(scene: Scene) {
        for (const actor of new Set(scene.tokens.map(token => token.actor))) {
            if (!actor) continue;

            if (actor.isType('vehicle')) {
                if (actor.system.controlMode !== 'rigger') continue;
                if (!actor.isToken) {
                    const tokens = actor.getDependentTokens({ linked: true, concreteOnly: true });
                    if (tokens.every(token => token.parent?.id === scene.id)) await this.vacate(actor);
                    continue;
                }
                // The vehicle is gone, so only its rigger is left to be freed.
                const rigger = actor.getVehicleDriver();
                if (rigger) await this.releaseRigger(rigger, actor.uuid!);
            } else if (actor.isToken) {
                const uuid = actor.getFlag(SYSTEM_NAME, 'jumpedInVehicleUuid');
                const vehicle = uuid ? fromUuidSync(uuid) : undefined;
                if (!(vehicle instanceof SR5Actor) || !vehicle.isType('vehicle')) continue;
                if (vehicle.system.controlMode === 'rigger' && vehicle.system.driver === actor.uuid) await this.releaseVehicle(vehicle);
            }
        }
    },

    async _createEjectMessage(rigger: SR5Actor, vehicle: SR5Actor, reason: EjectReason) {
        const content = await foundry.applications.handlebars.renderTemplate(
            'systems/shadowrun5e/dist/templates/chat/rigger-alert-card.hbs',
            {
                title: 'SR5.Rigger.ResistDumpShock',
                rigger,
                vehicle,
                message: game.i18n.format('SR5.Rigger.DumpShockSuffered', {
                    driver: rigger.name,
                    vehicle: vehicle.name,
                    reason: game.i18n.localize(ejectReasonLabels[reason]),
                }),
                // The autopilot needs until the next Combat Turn to take over, see SR5#269.
                note: reason === 'vehicle' ? '' : game.i18n.format('SR5.Rigger.VehicleUncontrolled', { vehicle: vehicle.name }),
            }
        );

        await ChatMessage.create({
            speaker: ChatMessage.getSpeaker({ actor: rigger as Actor.Stored }),
            content,
            style: CONST.CHAT_MESSAGE_STYLES.OTHER,
        });
    },

    /**
     * Disorient a rigger for (10 - Willpower) minutes. Another dumpshock starts that time over.
     */
    async _disorient(rigger: SR5Actor) {
        const minutes = 10 - (rigger.findAttribute('willpower')?.value ?? 0);

        await rigger.toggleStatusEffect('sr5disoriented', { active: false });
        if (minutes <= 0) return;

        const effect = await rigger.toggleStatusEffect('sr5disoriented', { active: true });
        if (effect instanceof ActiveEffect) {
            await effect.update({ duration: { value: minutes * 60, units: 'seconds' } });
        }
    },
};
