import { SR5Actor } from "../actor/SR5Actor";
import { SR5 } from "../config";
import { SR } from "../constants";
import { DataDefaults } from "../data/DataDefaults";
import { SR5Item } from "../item/SR5Item";
import { ModifiableValue } from "../mods/ModifiableValue";
import { BiofeedbackDamageType, DamageType, MinimalActionType } from '../types/item/Action';

export class MatrixRules {
    /**
     * Calculate the matrix condition monitor based on SR5#228 'Matrix Damage'
     *
     * The result is round up as for physical and stun monitor (SR5#101), even though it's not specified for
     * matrix monitors specifically.
     *
     * @param deviceRating The device rating of the matrix device for the condition monitor.
     * @return The condition max condition monitor value
     */
    static getConditionMonitor(deviceRating: number): number {
        deviceRating = Math.max(deviceRating, SR.attributes.ranges.host_rating.min);
        return Math.ceil(8 + (deviceRating / 2));
    }

    /**
     * Calculate the matrix condition monitor for vehicles and drones.
     * 
     * The result is round up as for physical and stun monitor (SR5#101), even though it's not specified for
     * matrix monitors specifically.
     *
     * @param deviceRating The device rating of the vehicle or drone.
     * @returns The condition max monitor value.
     */
    static getVehicleMonitor(deviceRating: number): number {
        return Math.ceil(8 + (deviceRating / 2));
    }

    /**
     * Derive the IC device rating based of it's hosts rating based on SR5#247 'Intrusion Countermeasures'
     *
     */
    static getICDeviceRating(hostRating: number): number {
        return Math.max(hostRating, SR.attributes.ranges.host_rating.min);
    }

    /**
     * Derive the IC initiative base value of it's host based on SR5#230 'Hot-SIM VR' and SR5#247 'Intrusion Countermeasures'
     *
     * @param hostRating A positive host rating.
     */
    static getICInitiativeBase(hostRating: number): number {
        return Math.max(hostRating * 2, SR.attributes.ranges.host_rating.min);
    }

    /**
     * Get the amount of initiative dice IC has based on SR5#247 'Intrusion Countermeasures'
     *
     */
    static getICInitiativeDice(): number {
        return Math.max(SR.initiatives.ic.dice, SR.initiatives.ranges.dice.min);
    }

    /**
     * Derive the base value of any meat attribute an IC uses based on SR5#237 'Matrix actions', SR5#256 'Agents'
     * and SR5#247 'Intrusion Countermeasures'
     *
     */
    static getICMeatAttributeBase(hostRating: number): number {
        return Math.max(hostRating, SR.attributes.ranges.host_rating.min);
    }

    /**
     * Derive the base value of any skill an IC uses from its host rating.
     *
     * SR5#247 'Intrusion Countermeasures'     
     */
    static getICSkillBase(hostRating: number): number {
        return hostRating;
    }

    /**
     * Determine if the count of marks (to be placed) is allowed within the rules. SR5#240 'Hack on the Fly'
     * @param marks
     */
    static isValidMarksCount(marks: number): boolean {
        return marks >= MatrixRules.minMarksCount() && marks <= MatrixRules.maxMarksCount() && marks % 1 === 0;
    }

    static maxMarksCount(): number {
        return 3;
    }

    static minMarksCount(): number {
        return 0;
    }

    /**
     * Public Grid Modifier applies a -2 dice pool penalty to all matrix actions
     * SR5 pg 233 - 234
     */
    static publicGridModifier(): number {
        return -2;
    }

    /**
     * Amount of marks that is valid in general for a target (includes zero marks)
     * @param marks The possibly faulty amount of marks
     * @returns A valid amount of marks
     */
    static getValidMarksCount(marks: number): number {
        marks = Math.min(marks, MatrixRules.maxMarksCount());
        return Math.max(marks, MatrixRules.minMarksCount());
    }

    /**
     * Amount of marks that can be placed. SR5#240 'Hack on the Fly'
     * @param marks The possibly faulty amount of marks
     * @returns A valid amount of marks
     */
    static getValidMarksPlacementCount(marks: number): number {
        // As we handle mark placement, we must assure at least one mark is placed.
        marks = Math.min(marks, MatrixRules.maxMarksCount());
        return Math.max(marks, 1);
    }


    /**
     * Return modifier for marks placed. See SR5#240 'Hack on the Fly' or SR5#238 'Brute Force'
     * @param marks Amount of marks to be placed
     */
    static getMarkPlacementModifier(marks: number): number {
        marks = MatrixRules.getValidMarksPlacementCount(marks);

        // Only handle cases with actual modifiers and otherwise return zero for a secure fallback.
        switch (marks) {
            case 2: return -4;
            case 3: return -10;
        }
        return 0;
    }

    /**
     * Derive a hosts attributes ratings based on it's host rating. SR5#247 'Host Attributes'
     * @param hostRating
     */
    static hostMatrixAttributeRatings(hostRating: number): number[] {
        return [0, 1, 2, 3].map(rating => rating + hostRating);
    }

    /**
     * Determine the modifier when decking a target on a different Grid. See SR5#233 'Grids on a run'
     */
    static differentGridModifier(): number {
        return -2;
    }

    /**
     * Determine if a Matrix icon is visible to a viewer, based on the networks both are connected to.
     *
     * A host is a virtual place of its own, without a physical location (SR5#219 'Hosts', SR5#235 'Matrix Perception'),
     * so an icon in a host is only seen by icons in that same host. Icons on a grid or without any network
     * share the open Matrix and see each other. IC lives in its host and can't be seen outside of it.
     *
     * SR5#246 Hosts: viewers inside cannot see outside icons either. Calls and messages are exceptions.
     *
     * @param viewerHostUuid The host the viewing icon is connected to, or null when on a grid or without a network.
     * @param targetHostUuid The host the viewed icon is connected to, or null when on a grid or without a network.
     * @param targetIsIC The viewed icon is IC.
     * @returns true, when the viewer can see the target icon.
     */
    static iconIsVisibleOnNetwork(
        viewerHostUuid: string | null,
        targetHostUuid: string | null,
        targetIsIC = false,
    ): boolean {
        if (targetIsIC && targetHostUuid === null) return false;
        return viewerHostUuid === targetHostUuid;
    }

    /**
     * Determine the maximum count of PAN slaves for a master device.
     * 
     * See SR5#233 'PANS and WANS'
     * @param rating The device rating of the master device
     * @returns The max amount of slaves
     */
    static maxPANSlaves(rating: number): number {
        return rating * 3;
    }

    /**
     * Determine if the current number of slaves in a PAN is valid.
     * 
     * See SR5#233 'PANS and WANS'
     * @param rating The device rating of the master device
     * @param slaves Amount of slaves in the PAN
     * 
     * @returns true, amount of slaves is valid.
     */
    static validPANSlaveCount(rating: number, slaves: number): boolean {
        return this.maxPANSlaves(rating) >= slaves;
    }

    /**
     * Determine if the given attributes result in an illegal matrix action rolled.
     * 
     * See SR5#231-232 'Overwatch Score and Convergence'
     * 
     * @param attribute 
     * @param attribute2 
     * @param limit 
     */
    static isIllegalAction(attribute: Shadowrun.ActorAttribute, attribute2: Shadowrun.ActorAttribute, limit: Shadowrun.ActorAttribute): boolean {
        for (const illegal of ['attack', 'sleaze']) {
            if (attribute === illegal || attribute2 === illegal || limit === illegal) return true;
        }

        return false;
    }

    /**
     * Sleaze Actions are defined as a test using the Sleaze attribute, generally as a Limit
     * see Sleaze Actions on pg 231
     * @param attribute
     * @param attribute2
     * @param limit
     */
    static isSleazeAction(attribute: Shadowrun.ActorAttribute, attribute2: Shadowrun.ActorAttribute, limit: Shadowrun.ActorAttribute): boolean {
        const illegal = 'sleaze';
        return attribute === illegal || attribute2 === illegal || limit === illegal;

    }

    /**
     * Attack Actions are defined as a test using the Attack attribute, generally as a Limit
     * see Attack Actions on pg 231
     * @param attribute
     * @param attribute2
     * @param limit
     */
    static isAttackAction(attribute: Shadowrun.ActorAttribute, attribute2: Shadowrun.ActorAttribute, limit: Shadowrun.ActorAttribute): boolean {
        const illegal = 'attack';
        return attribute === illegal || attribute2 === illegal || limit === illegal;

    }

    /**
     * At which score should Overwatch converge?
     * 
     * See SR5#231-232 'Overwatch Score and Convergence'
     * 
     */
    static overwatchConvergenceScore() {
        return 40;
    }

    /**
     * Determine if the given overwatch score should cause a Convergence by GOD.
     * 
     * See SR5#231-232 'Overwatch Score and Convergence'
     * 
     * @param score The overwatch score to check.
     */
    static isOverwatchScoreConvergence(score: number) {
        return score >= MatrixRules.overwatchConvergenceScore();
    }

    /**
     * Determine the damage value to convergence with.
     * 
    * See SR5#231-232 'Overwatch Score and Convergence'.
     */
    static convergenceDamage(): DamageType {
        return DataDefaults.createData('damage', { base: 12, value: 12, type: { base: 'matrix', value: 'matrix' } });
    }

    /**
     * Determine the damage value dealt for failed Attack Actions
     * 
     * See SR5#231 'Illegal Actions'
     * 
     * @param netHits The net hits of the defending test. These should always be positive.
     * @param biofeedback Biofeedback type of damage.
     */
    static failedAttackDamage(netHits: number, biofeedback: BiofeedbackDamageType = ''): DamageType {
        if (netHits <= 0) {
            console.error(`Shadowrun 5e | MatrixRules.failedAttackDamage called with non-positive netHits. Defaulting to 0. Illegal Action rules expect postive net hits.`);
            netHits = 0;
        }
        const damage = DataDefaults.createData('damage', { base: netHits, type: { base: 'matrix', value: 'matrix' }, biofeedback });
        ModifiableValue.calcTotal(damage, { min: 0 });
        return damage;
    }

    /**
     * Biofeedback damage is dealt as Physical or Stun SR5 229
     * - biofeedback is based on the incoming type of incoming biofeedback damage and if the target is in hotsim
     * - for instance, physical biofeedback damage becomes stun if the target isn't in hotsim
     */
    static createBiofeedbackDamage(value: number, hotSim: boolean, biofeedback: BiofeedbackDamageType = ''): DamageType {
        // if the biofeedback passed in isn't set, set it via the state of hotsim
        if (!biofeedback) {
            biofeedback = hotSim ? 'physical' : 'stun';
        }
        // if we aren't in hotsim, we will only ever take stun damage
        // some attacks will specifically do stun damage, even when in hotsim
        const actualBiofeedback = hotSim ? biofeedback : 'stun';
        return DataDefaults.createData('damage', {
            base: value,
            value,
            type: {
                base: actualBiofeedback,
                value: actualBiofeedback,
            }
        });
    }

    /**
     * Damage for Matrix dumpshock.
     * 
     * See SR5#229 'Dumpshock & Link-Locking'
     * @param hotSim Is the persona using a hot sim?
     */
    static dumpshockDamage(hotSim: boolean): DamageType {
        const damage = 6;

        return this.createBiofeedbackDamage(damage, hotSim);
    }

    /**
     * Attributes used to resist biofeedback damage, including dumpshock.
     *
     * See SR5#229 'Biofeedback Damage' and 'Dumpshock & Link-Locking'.
     * A bricked device has no functional Firewall, so only Willpower is used.
     *
     * @param deviceDestroyed Is the device used to connect to the Matrix destroyed?
     */
    static biofeedbackResistAction(deviceDestroyed = false): Partial<MinimalActionType> {
        return {
            attribute: 'willpower',
            attribute2: deviceDestroyed ? '' : 'firewall',
        };
    }

    /**
     * The Opposing Dice Pool used when checking overwatch score
     * See SR5#238 "Check Overwatch Score"
     */
    static checkOverwatchScoreOpposingDicePool() {
        return DataDefaults.createData('value_field', { base: 6 });
    }

    static modifyDamageAfterHit(attackerHits: number, defenderHits: number, damage: DamageType): DamageType {
        const modified = foundry.utils.duplicate(damage) as DamageType;

        /**
         * Copied the following lines from CombatRules
         */
        // netHits should never be below zero...
        if (attackerHits < 0) attackerHits = 0;
        if (defenderHits < 0) defenderHits = 0;

        // add net hits as separate parts
        const mod = new ModifiableValue(modified);
        mod.addUnique('SR5.Attacker',  attackerHits);
        mod.addUnique('SR5.Defender', -defenderHits);
        mod.calcTotal({ min: 0 });

        return modified;
    }

    /**
     * What active defenses are available for a Matrix defense? Based on SR5#190 'Active Defenses'
     * @param actor The defending actor.
     */
    static availableActiveDefenses(actor: SR5Actor): Shadowrun.ActiveDefenseData {
        // General purpose active defenses. ()
        const activeDefenses: Shadowrun.ActiveDefenseData = {
            full_defense: {
                label: 'SR5.FullMatrixDefense',
                value: actor.getMatrixFullDefenseAttribute()?.value,
                initMod: -10,
            },
        };

        return activeDefenses;
    }

    /**
     * Calculate the defense pool of a grid when a mark is placed on it
     * See SR5#238 'Brute Force' and SR5#240 'Hack on the Fly'
     * @param grid The grid defending against a mark placement action.
     */
    static gridMarkPlacementDefensePool(grid: SR5Item<'grid'>) {
        if (!grid.isType('grid')) return;

        if (grid.system.category === 'local')
            return { name: SR5.gridCategories.local, value: 4 }
        else if (grid.system.category === 'global')
            return { name: SR5.gridCategories.global, value: 6 };
        else
            return { name: SR5.gridCategories.public, value: 0 };
    }

    /**
     * Get the amount of damage each extra mark does when getting attacked in the matrix
     * - this is defined on Data Spike SR5 pg239
     */
    static getExtraMarkDamageModifier() {
        return 2;
    }
}
