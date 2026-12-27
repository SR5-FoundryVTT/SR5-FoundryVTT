import {DamageApplicationDialog} from "../../apps/dialogs/DamageApplicationDialog";
import {SR5Actor} from "../SR5Actor";
import { Helpers } from '../../helpers';
import { TestCreator } from '../../tests/TestCreator';
import { BiofeedbackDamageType, DamageType } from 'src/module/types/item/Action';
import { SR5Item } from "@/module/item/SR5Item";
import { OverflowTrackType, TrackType } from "@/module/types/template/ConditionMonitors";
import { ConditionType } from "@/module/types/template/Condition";
import { CombatRules } from "@/module/rules/CombatRules";
import { DataDefaults } from "@/module/data/DataDefaults";
import { ResonsanceRules } from "@/module/rules/ResonanceRules";
import { RiggerFlow } from "@/module/flows/RiggerFlow";
import { MatrixDamageFlow } from "@/module/flows/MatrixDamageFlow";
import { SYSTEM_NAME } from "@/module/constants";

type DamageElement = Item.SystemOfType<'weapon'>['action']['damage']['element']['base'];

export class DamageApplicationFlow {

    /**
     * Runs the flow to apply damage to multiple actors with user interaction
     * This will also take care of changing the damage type if necessary
     * @param targets The actors that are affected
     * @param damage The damage the actors will receive
     */
    async runApplyDamage(targets: (SR5Actor | SR5Item)[], damage: DamageType) {
        // Show user the affected actors and the damage values
        const damageApplicationDialog = new DamageApplicationDialog(targets, damage);
        await damageApplicationDialog.select();

        if (damageApplicationDialog.canceled)
            return;

        for (const target of targets)
            void this.applyDamageToActor(target, damage);
    }

    /** Apply all types of damage to the actor.
     *
     * @param damage The damage to apply. Stun damage will be turned to physical for grunts.
     */
    async applyDamageToActor(target: SR5Actor | SR5Item, damage: DamageType) {
        if (damage.value <= 0) {
            return;
        }

        if (target instanceof SR5Actor) {
            // We change the damage type from stun to physical for grunts (they do not have a stun track)
            // We are not doing this earlier in the soak flow to avoid confusing the user
            damage = this.changeStunToPhysicalForGrunts(target, damage);
        }

        await target.addDamage(damage);
    }

    private changeStunToPhysicalForGrunts(actor: SR5Actor, damage: DamageType): DamageType {
        const updatedDamage = foundry.utils.duplicate(damage) as DamageType;
        if (!actor.isGrunt()) {
            return updatedDamage;
        }

        // Grunts do not have a stun track and will always receive physical damage.
        // Stun only fills the monitor, it never overflows into the lethal boxes (SR5 p. 379).
        if (damage.type.value === 'stun') {
            updatedDamage.type.value = 'physical';

            const track = actor.getPhysicalTrack();
            if (track) updatedDamage.value = Math.min(updatedDamage.value, track.max - track.value);
        }

        return updatedDamage;
    }

    static handleRenderChatMessage(app: ChatMessage, html) {
        $(html).on('click', '.apply-damage', async event => await DamageApplicationFlow.chatMessageActionApplyDamage(html, event));
    }

    /**
     * When triggered from a chat message 
     * @param html 
     * @param event 
     * @returns 
     */
    static async chatMessageActionApplyDamage(html, event: JQuery.TriggeredEvent<HTMLElement, undefined, HTMLElement, HTMLElement>) {
        event.stopPropagation();
        event.preventDefault();
        const applyDamage = $(event.currentTarget);

        const value = Number(applyDamage.data('damageValue'));
        const type = String(applyDamage.data('damageType')) as DamageType['type']['value'];
        const apRaw = applyDamage.data('damageAp');
        const ap = apRaw !== undefined && !Number.isNaN(Number(apRaw)) ? Number(apRaw) : 0;
        const elementRaw = applyDamage.data('damageElement');
        const element = (elementRaw && elementRaw !== 'undefined' ? String(elementRaw) : '') as DamageElement;
        const bioRaw = applyDamage.data('damageBiofeedback');
        const biofeedback = (bioRaw && bioRaw !== 'undefined' && bioRaw !== 'false' ? String(bioRaw) : '') as BiofeedbackDamageType;
        const normalWeapon = String(applyDamage.data('damageNormalWeapon')) === 'true';
        const damage = Helpers.createDamageData(value, type, ap, element, biofeedback, normalWeapon);

        const targets: (SR5Item | SR5Actor)[] = [];
        const targetUuid = applyDamage.data('targetUuid');
        if (targetUuid) {
            const targetDoc = fromUuidSync(String(targetUuid));
            if (targetDoc && (targetDoc instanceof SR5Actor || targetDoc instanceof SR5Item)) {
                targets.push(targetDoc);
            }
        }
        if (targets.length === 0) {
            targets.push(...Helpers.getSelectedActorsOrCharacter());
        }

        // Should no selection be available try guessing.
        if (targets.length === 0) {
            const messageId = $(html).data('messageId');

            const test = await TestCreator.fromMessage(messageId);
            if (test) {
                await test.populateDocuments();

                // If targeting is available, use that.
                if (test.hasTargets) {
                    (test.targets as TokenDocument[]).forEach(target => {
                        targets.push(target.actor as SR5Actor)
                    });
                }
                // check if there is an icon, happens with matrix tests
                else if ((test as any).icon) {
                    targets.push((test as any).icon);
                } else {
                    targets.push(test.actor as SR5Actor);
                }
            } else {
                // didn't make a test, lets see if we can pull the document id for failed attack damage and other similar cases
                const documentLink = $(html).find('a.chat-document-link');
                if (documentLink) {
                    const uuid = $(documentLink).data('uuid');
                    if (uuid) {
                        const document = await fromUuid(uuid);
                        if (document && (document instanceof SR5Actor || document instanceof SR5Item)) {
                            targets.push(document);
                        }
                    }
                }
            }
        }

        // Abort if no targets could be collected.
        if (targets.length === 0) {
            ui.notifications?.warn(game.i18n.localize("SR5.Warnings.TokenSelectionNeeded"));
            return;
        }

        await new DamageApplicationFlow().runApplyDamage(targets, damage);
    }

    /**
     * Apply damage of any type to this actor. This should be the main entry method to applying damage.
     * 
     * @param actor The actor to apply the damage to.
     * @param damage Damage to be applied
     */
    static async addDamage(actor: SR5Actor, damage: DamageType) {
        const wasJumpedInVehicle = actor.isType('vehicle') && actor.system.controlMode === 'rigger';

        switch(damage.type.value) {
            case 'matrix':
                await DamageApplicationFlow.addMatrixDamage(actor, damage, { skipEject: true });
                break;
            case 'stun':
                await DamageApplicationFlow.addStunDamage(actor, damage);
                break;
            case 'physical':
                await DamageApplicationFlow.addPhysicalDamage(actor, damage, { skipEject: true });
                break;
        }
        Hooks.call("sr5_afterDamageAppliedToActor", actor, damage);

        if (wasJumpedInVehicle) {
            const physTrack = actor.getPhysicalTrack();
            const matTrack = actor.getMatrixTrack();
            const deviceCond = actor.getMatrixDevice()?.getCondition();
            const physicalMaxed = damage.type.value === 'physical' && Boolean(physTrack && physTrack.max > 0 && physTrack.value >= physTrack.max);
            const matrixMaxed = damage.type.value === 'matrix' && (
                Boolean(matTrack && matTrack.max > 0 && matTrack.value >= matTrack.max) ||
                Boolean(deviceCond && deviceCond.max > 0 && deviceCond.value >= deviceCond.max)
            );
            if (physicalMaxed || matrixMaxed) {
                await RiggerFlow.ejectDriver(actor, true);
            }
        } else if (damage.type.value === 'matrix') {
            const deviceCond = actor.getMatrixDevice()?.getCondition();
            if (deviceCond && deviceCond.max > 0 && deviceCond.value >= deviceCond.max) {
                const jumpedUuid = actor.getFlag(SYSTEM_NAME, 'jumpedInVehicleUuid') as string | undefined;
                if (jumpedUuid) {
                    const vehicle = (await fromUuid(jumpedUuid)) as SR5Actor | null;
                    if (vehicle && vehicle.isType('vehicle')) {
                        await RiggerFlow.ejectDriver(vehicle, true);
                    }
                }
            }
        }
    }

    /**
     * Trigger biofeedback and forced ejection when a jumped-in vehicle's condition monitor is manually edited.
     */
    static async handleManualConditionMonitorChange(
        actor: SR5Actor,
        track: string | undefined,
        prevPhysical: number,
        newValue: number
    ) {
        if (!(actor.isType('vehicle') && actor.system.controlMode === 'rigger')) return;

        if (track === 'physical' && newValue > prevPhysical) {
            const delta = newValue - prevPhysical;
            await MatrixDamageFlow.determineBiofeedbackDamage(
                actor,
                DataDefaults.createData('damage', {
                    type: { base: 'physical', value: 'physical' },
                    base: delta,
                    value: delta
                })
            );
        }

        const physTrack = actor.getPhysicalTrack();
        const matTrack = actor.getMatrixTrack();
        const physicalMaxed = track === 'physical' && Boolean(physTrack && physTrack.max > 0 && physTrack.value >= physTrack.max);
        const matrixMaxed = track === 'matrix' && Boolean(matTrack && matTrack.max > 0 && matTrack.value >= matTrack.max);
        if ((physicalMaxed || matrixMaxed) && actor.system.controlMode === 'rigger') {
            await RiggerFlow.ejectDriver(actor, true);
        }
    }

    /**
     * Add stun damage to an actor.
     * @param actor The actor to add the damage to.
     * @param damage The damage to add.
     * @returns The remaining damage that could not be applied fully and should overflow.
    */
    static async addStunDamage(actor: SR5Actor, damage: DamageType) {
        if (damage.type.value !== 'stun') return damage;

        const track = actor.getStunTrack();
        if (!track)
            return damage;

        const { overflow, rest } = DamageApplicationFlow._calcDamageOverflow(damage, track);

        // Only change damage type when needed, in order to avoid confusion of callers.
        if (overflow.value > 0) {
            // Apply Stun overflow damage to physical track according to: SR5E#170
            overflow.value = Math.floor(overflow.value / 2);
            overflow.type.value = 'physical';
        }

        await DamageApplicationFlow._addDamageToTrack(actor, rest, track);
        await DamageApplicationFlow.addPhysicalDamage(actor, overflow);
        return undefined;
    }

    /**
     * Add physical damage to an actor.
     * @param actor The actor to add the damage to.
     * @param damage The damage to add.
     */
    static async addPhysicalDamage(actor: SR5Actor, damage: DamageType, options: { skipEject?: boolean } = {}) {
        const { skipEject = false } = options;
        if (damage.type.value !== 'physical') {
            return damage;
        }


        const track = actor.getPhysicalTrack();
        if (!track) {
            return damage;
        }

        const { overflow, rest } = DamageApplicationFlow._calcDamageOverflow(damage, track);

        await DamageApplicationFlow._addDamageToTrack(actor, rest, track);
        await DamageApplicationFlow._addDamageToOverflow(actor, overflow, track);

        if (!skipEject && actor.isType('vehicle') && actor.system.controlMode === 'rigger') {
            const updatedTrack = actor.getPhysicalTrack();
            if (updatedTrack && updatedTrack.value >= updatedTrack.max) {
                await RiggerFlow.ejectDriver(actor, true);
            }
        }

        return undefined;
    }

    /**
     * Add Matrix damage to an actor.
     * @param actor The actor to add the damage to.
     * @param damage The damage to add.
     */
    static async addMatrixDamage(actor: SR5Actor, damage: DamageType, options: { skipEject?: boolean } = {}) {
        const { skipEject = false } = options;
        if (damage.type.value !== 'matrix') return;

        // CASE - Technomancer with Living Persona.
        if (actor.hasLivingPersona()) {
            damage = ResonsanceRules.convertMatrixDamage(damage);
            await DamageApplicationFlow.addStunDamage(actor, damage);
            return;
        }

        // CASE - Any other Persona, including Matrix actors.
        const device = actor.getMatrixDevice();
        const track = actor.getMatrixTrack();
        if (!track) return damage;

        const { rest } = DamageApplicationFlow._calcDamageOverflow(damage, track);

        if (device) {
            await DamageApplicationFlow._addDamageToDeviceTrack(rest, device);
            if (!skipEject) {
                const condition = device.getCondition();
                if (condition && condition.value >= condition.max) {
                    const jumpedUuid = actor.getFlag(SYSTEM_NAME, 'jumpedInVehicleUuid') as string | undefined;
                    if (jumpedUuid) {
                        const vehicle = (await fromUuid(jumpedUuid)) as SR5Actor | null;
                        if (vehicle && vehicle.isType('vehicle')) {
                            await RiggerFlow.ejectDriver(vehicle, true);
                        }
                    }
                }
            }
        }

        if (actor.isType('ic', 'sprite', 'vehicle')) {
            await DamageApplicationFlow._addDamageToTrack(actor, rest, track);
            if (!skipEject && actor.isType('vehicle') && actor.system.controlMode === 'rigger') {
                const updatedTrack = actor.getMatrixTrack();
                if (updatedTrack && updatedTrack.value >= updatedTrack.max) {
                    await RiggerFlow.ejectDriver(actor, true);
                }
            }
        }
        return undefined;
    }

    /**
     * Directly set the matrix damage track of this actor to a set amount.
     *
     * This is mainly used for manual user input on an actor sheet.
     *
     * This is done by resetting all tracked damage and applying one manual damage set.
     *
     * @param actor The actor to set damage on.
     * @param value The matrix damage to be applied.
     */
    static async setMatrixDamage(actor: SR5Actor, value: number) {
        // Disallow negative values.
        value = Math.max(value, 0);

        // Use artificial damage to be consistent across other damage application Actor methods.
        const damage = DataDefaults.createData('damage', {
            type: { base: 'matrix', value: 'matrix' },
            base: value,
            value
        });

        let track = actor.getMatrixTrack();
        if (!track) return;

        // Reduce track to minimal value and simply add new damage.
        track.value = 0;
        // As track has been reduced to zero already, setting it to zero is already done.
        if (value > 0)
            track = DamageApplicationFlow._addDamageToTrackValue(damage, track);

        // If a matrix device is used, damage that instead of the actor.
        const device = actor.getMatrixDevice();
        if (device)
            return device.update({ system: { technology: { condition_monitor: track } } });

        // IC actors use a matrix track.
        if (actor.isType('ic', 'sprite'))
            return actor.update({ system: { track: { matrix: track } } });

        // Emerged actors use a personal device like condition monitor.
        if (actor.isMatrixActor)
            return (actor as SR5Actor).update({ system: { matrix: { condition_monitor: track } } });

        return undefined;
    }

    /**
     * Apply damage to an actors physical overflow damage monitor / track.
     * 
     * @param actor The actor to apply the damage to.
     * @param damage The damage to overflow.
     * @param track The track to overflow the damage into.
     * @returns 
     */
    static async _addDamageToOverflow(actor: SR5Actor, damage: DamageType, track: OverflowTrackType) {
        if (damage.value === 0) return;
        if (track.overflow.value === track.overflow.max) return;

        //  Avoid cross referencing.
        const overflow = foundry.utils.duplicate(track.overflow);

        // Don't over apply damage to the track overflow.
        overflow.value += damage.value;
        overflow.value = Math.min(overflow.value, overflow.max);

        const updateData = { [`system.track.${damage.type.value}.overflow`]: overflow };
        await actor.update(updateData);
    }

    /**
     * Apply damage to an actors main damage monitor / track.
     * 
     * This includes physical and stun for meaty actors and matrix for matrix actors.
     * 
     * Applying damage will also reduce the initiative score of an active combatant.
     * 
     * Handles rule 'Changing Initiative' on SR5#160.
     * 
     * @param actor The actor to apply the damage to.
     * @param damage The damage to be taken.
     * @param track The track to apply that damage to.
     */
    static async _addDamageToTrack(actor: SR5Actor, damage: DamageType, track: TrackType | OverflowTrackType | ConditionType) {
        if (damage.value === 0) return;
        if (track.value === track.max) return;

        // Allow a wound modifier difference to be calculated after damage has been dealt.
        const woundsBefore = actor.getWoundModifier();

        // Apply damage to track and trigger derived value calculation.
        track = DamageApplicationFlow._addDamageToTrackValue(damage, track);
        const updateData = { [`system.track.${damage.type.value}`]: track };
        await actor.update(updateData);

        // Apply any wounds modifier delta to an active combatant.
        const woundsAfter = actor.getWoundModifier();
        const iniAdjustment = CombatRules.initiativeScoreWoundAdjustment(woundsBefore, woundsAfter);

        // Only actors that can have a wound modifier, will have a delta.
        if (iniAdjustment < 0 && game.combat)
            await game.combat.adjustActorInitiative(actor, iniAdjustment);
    }

    /**
     * Adds the specified damage to the given track of the actor.
     * This method ensures that the damage does not exceed the track's maximum value.
     * This method is intended as a helper and doesn´t update any data itself.
     * 
     * @param damage The damage to be added.
     * @param track The track to which the damage will be applied.
     * @returns The updated track with the applied damage.
     */
    static _addDamageToTrackValue(damage: DamageType, track: TrackType | OverflowTrackType | ConditionType): TrackType | OverflowTrackType | ConditionType {
        if (damage.value === 0) return track;
        if (track.value === track.max) return track;

        //  Avoid cross referencing.
        track = foundry.utils.duplicate(track) as TrackType | OverflowTrackType | ConditionType;

        track.value += damage.value;
        if (track.value > track.max) {
            console.error("Damage did overflow the track, which shouldn't happen at this stage. Damage has been set to max. Please use applyDamage.");
            track.value = track.max;
        }

        return track;
    }

    /**
     * Add damage to a device's condition monitor. Support negative damage for matrix repair/healing.
     * 
     * @param damage 
     * @param device 
     * @returns 
     */
    static async _addDamageToDeviceTrack(damage: DamageType, device: SR5Item) {
        if (!device) return;

        let condition = device.getCondition();
        if (!condition) return damage;

        if (damage.value === 0) return;
        if (damage.value > 0 && condition.value === condition.max) return;
        if (damage.value < 0 && condition.value === 0) return;

        condition = foundry.utils.duplicate(condition) as ConditionType;
        condition.value = Math.max(0, Math.min(condition.max, condition.value + damage.value));

        await device.update({ system: { technology: { condition_monitor: condition } } });
        return undefined;
    }

    /** 
     * Calculate damage overflow only based on max and current track values.
     * 
     * This is a helper method that doesn´t update any data itself.
     * 
     * @param damage The damage applied that might overflow.
     * @param track The track to apply the damage to.
     * @returns Any overflowing damage and the rest that can be applied.
     */
    static _calcDamageOverflow(damage: DamageType, track: TrackType | ConditionType): { overflow: DamageType, rest: DamageType } {
        const freeTrackDamage = track.max - track.value;
        const overflowDamage = damage.value > freeTrackDamage ?
            damage.value - freeTrackDamage :
            0;
        const restDamage = damage.value - overflowDamage;

        //  Avoid cross referencing.
        const overflow = foundry.utils.duplicate(damage) as DamageType;
        const rest = foundry.utils.duplicate(damage) as DamageType;

        overflow.value = overflowDamage;
        rest.value = restDamage;

        return {overflow, rest};
    }
}
