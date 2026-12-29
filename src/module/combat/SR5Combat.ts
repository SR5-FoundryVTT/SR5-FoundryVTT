import { SocketMessage } from "../sockets";
import { SR5Actor } from "../actor/SR5Actor";
import { SR5Combatant } from "./SR5Combatant";
import { Migrator } from "../migrator/Migrator";
import { CombatRules } from "../rules/CombatRules";
import { FLAGS, SR, SYSTEM_NAME } from "../constants";
import { SR5Die } from "../rolls/SR5Die";
import SocketMessageData = Shadowrun.SocketMessageData;
import BaseCombat = foundry.documents.BaseCombat;

type InitiativeSummaryRow = {
    name: string;
    initiative: number;
    base: number;
    dieResults: number[];
    combatantImage: string | null;
    modeClass: string;
    modeIcon: string;
    modeTitle: string;
    totalTooltipHtml: string;
    isBlitz: boolean;
    tokenId: string | null;
    documentUuid: string | null;
    document: TokenDocument | SR5Actor | null;

    // Dice So Nice animation support
    roll: Roll.Implementation;
    combatant: SR5Combatant;
};

/**
 * Foundry combat implementation for Shadowrun 5th Edition rules.
 *
 * TODO: Store what combatants already acted and with what initiative base and dice they did. This can be used to alter
 * initiative score without fully rerolling and maintain proper turn order after an actor raised their ini while
 * stepping over other actors that already had their action phase in the current initiative pass.
 * @see SR5 Core Rulebook, p. 160 'Changing Initiative'
 */
export class SR5Combat extends Combat<"base"> {

    // =========================================================
    // 1. STATIC CONFIGURATION & METHODS
    // =========================================================

    static readonly INITIATIVE_MODE_CONFIG = {
        meatspace: { cls: 'mode-physical', icon: 'fa-solid fa-person-running', label: 'SR5.COMBAT.ModeMeatspace' },
        astral:    { cls: 'mode-astral',   icon: 'fa-solid fa-star',           label: 'SR5.COMBAT.ModeAstral' },
        matrix:    { cls: 'mode-matrix',   icon: 'fa-solid fa-laptop-code',    label: 'SR5.COMBAT.ModeMatrix' },
        unknown:   { cls: 'mode-unknown',  icon: 'fa-solid fa-question',       label: 'SR5.COMBAT.ModeUnknown' }
    } as const;

    static override migrateData(source: any) {
        Migrator.migrate("Combat", source);
        return super.migrateData(source);
    }

    override async update(...args: Parameters<Combat["update"]>) {
        await Migrator.updateMigratedDocument(this);
        return super.update(...args);
    }

    override async updateEmbeddedDocuments<EmbeddedName extends Combat.Embedded.Name>(
        embeddedName: EmbeddedName,
        updates: foundry.abstract.Document.UpdateDataForName<EmbeddedName>[] = [],
        operation?: foundry.abstract.Document.Database.UpdateOperationForName<EmbeddedName>,
    ) {
        await Migrator.updateMigratedEmbeddedDocuments(this, embeddedName, updates);
        return super.updateEmbeddedDocuments(embeddedName, updates, operation);
    }

    override _onUpdate(...args: Parameters<Combat["_onUpdate"]>) {
        super._onUpdate(...args);

        // A new initiative pass can re-act the SAME combatant: SR5 inserts a pad combatant to shift
        // the initiative order (so the turn index moves), but combat.combatant may be unchanged from
        // Foundry's perspective. Drive the registry on turn/round changes after the acting combatant
        // has been selected; pass-only updates still point at the previous combatant.
        // Going back doesn't start an action phase.
        if (!game.user?.isActiveGM) return;
        const [changed, options] = args;
        const advanced = ('turn' in changed) || ('round' in changed);
        if (advanced && options.direction !== -1) {
            void foundry.documents.ActiveEffect.registry.refresh('sr5ActionPhaseStart', { combat: this });
        }
    }

    /**
     * Handles socket messages to trigger combat functions remotely.
     */
    static async _handleSocketMessage(message: SocketMessageData) {
        if (!game.user?.isGM) return;

        const { id, fnName } = message.data ?? {};
        if (typeof id !== 'string' || typeof fnName !== 'string') return;

        // Unlike Foundry's direct UI actions, SR5 forwards non-GM combat controls via socket and whitelists callable methods.
        const allowedFunctions = new Set(['nextTurn', 'previousTurn', 'nextPass', 'previousPass', 'nextRound', 'previousRound']);
        if (!allowedFunctions.has(fnName)) return;

        const combat = game.combats.get(id);
        const method = combat?.[fnName] as unknown;
        if (typeof method !== 'function') return;

        return await (method.call(combat) as Promise<unknown>);
    }

    // =========================================================
    // 2. GETTERS & PROPERTIES
    // =========================================================

    get pass(): number {
        return this.system.pass;
    }

    /**
     * A round is in review while no combatant holds the turn (turn is null).
     */
    get turnAsReview(): null {
        return null;
    }

    get turnInReview(): boolean {
        return this.turn === this.turnAsReview;
    }

    // Foundry's Combat interface defines nextCombatant as a getter, but SR5's initiative flow
    // doesn't have a single "next" combatant due to initiative passes.
    override get nextCombatant(): null { return null; }


    // =========================================================
    // 3. LIFECYCLE & CORE OVERRIDES
    // =========================================================

    /**
     * Clean up combat-related effects when the combat is deleted.
     */
    override async delete(operation?: BaseCombat.Database.DeleteOperation) {
        // Remove all combat-related modifiers.
        await Promise.all(this.combatants.map(async combatant => combatant.deleteFlow()));
        return super.delete(operation);
    }

    /**
     * Compares two combatants to determine their sort order in the initiative tracker.
     */
    protected override _sortCombatants(a: Combatant.Implementation, b: Combatant.Implementation): number {
        // Foundry defaults to initiative+id ordering; SR5 adds pad/seize/ERIC tie-break flow semantics.
        // Pad are made for pushing turns down the initiative order, so they always go first.
        if (a.system.pad || b.system.pad)
            return (b.system.pad ? 1 : 0) - (a.system.pad ? 1 : 0);

        // First check for seize the initiative status
        if (a.system.seize !== b.system.seize)
            return (b.system.seize ? 1 : 0) - (a.system.seize ? 1 : 0);

        // Primary comparison: Initiative score (higher acts first)
        const initA = typeof a.initiative === 'number' ? a.initiative : -Infinity;
        const initB = typeof b.initiative === 'number' ? b.initiative : -Infinity;
        if (initA !== initB || !a.actor || !b.actor) return initB - initA;

        // Tie-breaker comparisons: Edge, Reaction, Intuition (ERIC) (SR5 p. 159)
        const getAttr = (actor: SR5Actor, attribute: string): number => {
            return actor.findAttribute(attribute)?.value ?? 0;
        };

        const attributesToCompare = ["edge", "reaction", "intuition"] as const;

        for (const attr of attributesToCompare) {
            const diff = getAttr(b.actor, attr) - getAttr(a.actor, attr);
            if (diff !== 0) return diff;
        }

        // Final tie-breaker: a random coin flip value set at the start of the round.
        return a.system.coinFlip - b.system.coinFlip;
    }

    /**
     * Shadowrun does not clear movement history on turn start.
     */
    protected override async _clearMovementHistoryOnStartTurn(
        _combatant: Combatant.Implementation,
        _context: Combat.TurnEventContext,
    ) {}

    override async clearMovementHistories(...args: Parameters<Combat['clearMovementHistories']>) {
        await super.clearMovementHistories(...args);

        // Remove running/sprinting status effects from all combatants
        // TokenDocument is not triggered to clear movement history on this path.
        const combatants = args[0] ?? this.combatants;
        if (game.settings.get(SYSTEM_NAME, FLAGS.TokenAutoRunning)) {
            for (const combatant of combatants) {
                // Concurrently remove running/sprinting status effects.
                await Promise.all([
                    combatant.actor?.toggleStatusEffect("sr5run", { active: false }),
                    combatant.actor?.toggleStatusEffect("sr5sprint", { active: false }),
                ]);
            }
        }
    }

    // =========================================================
    // 4. TURN & ROUND PROGRESSION FLOW
    // =========================================================

    override async startCombat() {
        await this.rollForActors({ updateTurn: false });
        await this.clearRiggedInitiative();
        return super.startCombat();
    }

    override async nextRound() {
        if (!game.user?.isGM) {
            SocketMessage.emitForGM(FLAGS.DoCombatFunction, { id: this.id, fnName: 'nextRound' });
            return this;
        }

        await this._recordCurrentMovementPhase();
        this._endActionPhase();

        // Foundry nextRound mainly advances round/turn; SR5 also persists state, clears pass padding, and resets initiative pass.
        await this.createHistorySnapshot();

        const padCombatants = this.combatants
            .filter(combatant => combatant.system.pad)
            .map(combatant => combatant.id);

        // If there are any pad combatants, remove them before starting the new round to clean up the initiative tracker.
        if (padCombatants.length)
            await this.deleteEmbeddedDocuments('Combatant', padCombatants);

        const nextRound = this.round + 1;
        const advanceTime = this.getTimeDelta(this.round, this.turn, nextRound, null);

        // Update the document, passing data through a hook first
        const updateData = {
            turn: this.turnAsReview,
            round: nextRound,
            system: { pass: SR.combat.FIRST_PASS },
            combatants: this.combatants.map((c) => c.roundUpdateData()),
        } as Combat.UpdateData;
        const updateOptions = {direction: 1, worldTime: { delta: advanceTime }} as Combat.Database.UpdateOperation;

        // @ts-expect-error TODO: fvtt-types v14 - The combatRound hook typings do not match the data passed here.
        Hooks.callAll("combatRound", this, updateData, updateOptions);
        await this.update(updateData, updateOptions);

        if (game.settings.get(SYSTEM_NAME, FLAGS.TokenMovementHistoryReset) === 'turnStart') {
            await this.clearMovementHistories();
        }

        if (this.combatants.size) {
            await this.resetAll();
            await this.rollForActors({ updateTurn: false });
        }

        return this;
    }

    async nextPass(): Promise<this> {
        if (!game.user?.isGM) {
            SocketMessage.emitForGM(FLAGS.DoCombatFunction, { id: this.id, fnName: 'nextPass' });
            return this;
        }

        await this._recordCurrentMovementPhase();
        this._endActionPhase();

        // Foundry has no initiative pass concept; SR5 creates a pass transition and reduces initiatives for all combatants.
        // Determine if any combatant has enough initiative for another pass
        const nextTurn = this.turns.findIndex((c) => {
            if (this.settings.skipDefeated && c.isDefeated) return false;
            if (c.riggerCombatant) return false;
            return c.initiative != null && CombatRules.initAfterPass(c.initiative) > 0;
        });

        // End of initiative pass
        if (nextTurn === -1)
            return this.nextRound();
        
        const updateData = {
            system: {
                history: this._nextHistory(),
                pass: this.pass + 1,
            }
        } as Combat.UpdateData;

        // Add padding combatants for the new pass.
        // These will be sorted to the end of the initiative order and can be used to track pass
        // changes in the UI and prevent issues with combatants being added mid-pass.
        const padData = this.turns.filter(c => !c.system.pad).map(() => ({ hidden: true, system: { pad: true } }));
        await this.createEmbeddedDocuments("Combatant", padData);

        updateData.combatants = this.combatants.map((c) => c.initPassUpdateData());
        await this.update(updateData);
        return this.nextTurn(true);
    }

    /**
     * After all combatants have had their action phase, handle Shadowrun rules for
     * initiative passes and combat turns.
     * @param passedPass If true, the next combatant will be selected without marking the current one as having acted.
     * Used when moving to the next initiative pass, since combatants get a new turn without necessarily having acted in the previous pass.
     */
    override async nextTurn(passedPass?: boolean): Promise<this> {
        if (!game.user?.isGM) {
            SocketMessage.emitForGM(FLAGS.DoCombatFunction, { id: this.id, fnName: 'nextTurn' });
            return this;
        }

        if (!passedPass) {
            await this._recordCurrentMovementPhase();
            this._endActionPhase();
        }

        const nextTurn = this.turns.findIndex(combatant => {
            if (this.settings.skipDefeated && combatant.isDefeated) return false;
            if (!passedPass && combatant.id === this.combatant?.id) return false;
            return combatant.canAct() && !combatant.acted();
        });

        // End of Pass
        if (nextTurn === -1)
            return this.nextPass();

        const updateData = { round: this.round, turn: nextTurn } as Combat.UpdateData;
        const advanceTime = this.getTimeDelta(this.round, this.turn, this.round, nextTurn);
        const updateOptions = { direction: 1, worldTime: { delta: advanceTime }} as Combat.Database.UpdateOperation;

        // Foundry advances turns without snapshotting per move; SR5 snapshots on regular turn progression for rewind support.
        if (!passedPass) {
            updateData.system = { history: this._nextHistory() };

            if (this.combatant)
                updateData.combatants = [{ _id: this.combatant.id, system: { acted: true } }];
        }

        // @ts-expect-error TODO: fvtt-types v14 - The combatTurn hook typings do not match the data passed here.
        Hooks.callAll("combatTurn", this, updateData, updateOptions);
        await this.update(updateData, updateOptions);

        // Handle start of turn updates for the new combatant
        if (this.combatant)
            await this.combatant.turnUpdate(this.pass);

        return this;
    }

    /** Record the active combatant's endpoint before advancing out of an action phase. */
    private async _recordCurrentMovementPhase(): Promise<void> {
        if (!this.combatant?.token || this.combatant.system.pad || !this.id) return;
        const { id, round, pass } = this;
        for (const { token } of [this.combatant, ...this.combatant.riggedCombatants]) {
            await token?.recordMovementPhaseMarker(id, round, pass);
        }
    }

    /** Expire effects that last until the end of the current action phase. */
    private _endActionPhase(): void {
        if (!this.combatant?.actor) return;
        void foundry.documents.ActiveEffect.registry.refresh('sr5ActionPhaseEnd', { combat: this });
    }

    override async previousRound(): Promise<this> {
        if (!game.user?.isGM) {
            SocketMessage.emitForGM(FLAGS.DoCombatFunction, { id: this.id, fnName: 'previousRound' });
            return this;
        }

        // Foundry rewinds round numerically; SR5 restores the prior round snapshot to keep pass and per-combatant state consistent.
        const history = [...(this.system.history ?? [])];
        let snapshot = history.pop();

        while (snapshot?.round === this.round) {
            snapshot = history.pop();
        }

        if (!snapshot) {
            ui.notifications?.warn(game.i18n.localize('SR5.COMBAT.NoHistoryAvailable'));
            return this;
        }

        return this._restoreSnapshot(snapshot, history);
    }
    
    async previousPass(): Promise<this> {
        if (!game.user?.isGM) {
            SocketMessage.emitForGM(FLAGS.DoCombatFunction, { id: this.id, fnName: 'previousPass' });
            return this;
        }

        // Foundry has no initiative pass rewind; SR5 rewinds to the latest snapshot of a strictly earlier pass.
        const history = [...(this.system.history ?? [])];
        let snapshot = history.pop();
        while (snapshot?.round === this.round && snapshot.pass === this.pass) {
            snapshot = history.pop();
        }

        if (!snapshot) {
            ui.notifications?.warn(game.i18n.localize('SR5.COMBAT.NoHistoryAvailable'));
            return this;
        }

        return this._restoreSnapshot(snapshot, history);
    }

    /**
     * Move to the previous turn in the combat.
     */
    override async previousTurn(): Promise<this> {
        if (!game.user?.isGM) {
            SocketMessage.emitForGM(FLAGS.DoCombatFunction, { id: this.id, fnName: 'previousTurn' });
            return this;
        }

        // Foundry's previous turn logic rewinds index/round state; SR5 restores a full snapshot to include pass, acted, and pad state.
        const history = [...(this.system.history ?? [])];
        const snapshot = history.pop();
        if (!snapshot) {
            ui.notifications?.warn(game.i18n.localize('SR5.COMBAT.NoHistoryAvailable'));
            return this;
        }

        return this._restoreSnapshot(snapshot, history);
    }


    // =========================================================
    // 5. INITIATIVE & COMBATANT MANAGEMENT
    // =========================================================

    override async rollInitiative(
        ids: string | string[],
        options: Combat.InitiativeOptions & { hasBlitz?: boolean } = {},
    ) {
        const { formula = null, updateTurn = true, hasBlitz = false, messageOptions = {} } = options;

        const combatantIds = Array.isArray(ids) ? ids : [ids];
        const updates: Combatant.UpdateData[] = [];
        const messageGroups = {
            public: [] as InitiativeSummaryRow[],
            gm: [] as InitiativeSummaryRow[],
        } satisfies Partial<Record<ChatMessage.Mode, InitiativeSummaryRow[]>>;

        for (const id of combatantIds) {
            const combatant = this.combatants.get(id) as SR5Combatant | undefined;
            if (!combatant || !combatant.isOwner || combatant.system.pad || combatant.riggerCombatant) continue;

            const actor = combatant.actor;
            const blitz = actor?.system.initiative.blitz || hasBlitz;
            const roll = combatant.getInitiativeRoll(formula ?? undefined, { hasBlitz: blitz });
            await roll.evaluate();

            const initiative = roll.total ?? 0;
            const lastInitiative = combatant.getCurrentInitiative({ hasBlitz: blitz });

            updates.push({ _id: id, initiative, system: { initiative: { blitz, last: lastInitiative } } });

            const rollMode = combatant.hidden ? 'gm' : 'public';
            messageGroups[rollMode].push(this._buildInitiativeRow(combatant, initiative, roll));
        }

        if (!updates.length) return this;

        const updateOptions = { turnEvents: false } as Combatant.Database.UpdateOperation;
        if (!updateTurn && this.turn !== null) updateOptions.combatTurn = this.turn;
        await this.updateEmbeddedDocuments('Combatant', updates, updateOptions);

        await this._createInitiativeMessages(messageGroups, messageOptions);

        // SR5-specific blitz cleanup: consume and reset blitz flag after Foundry resolves initiative rolls.
        for (const id of combatantIds) {
            if (!updates.some(({ _id }) => _id === id)) continue;
            const actor = this.combatants.get(id)?.actor;
            if (actor?.system.initiative.blitz) {
                const edge = actor.system.attributes.edge;
                await actor.update({
                    system: {
                        initiative: { blitz: false },
                        attributes: { edge: { uses: Math.max(edge.uses - 1, 0) } }
                    }
                });
            }
        }

        return this;
    }

    /**
     * Rolls initiative for actors based on system settings.
     */
    private async rollForActors(options?: Combat.InitiativeOptions) {
        const rollForAll = !game.settings.get(SYSTEM_NAME, FLAGS.OnlyAutoRollNPCInCombat);
        return rollForAll ? this.rollAll(options) : this.rollNPC(options);
    }

    /**
     * Take the initiative score from vehicles that share the one of their rigger.
     */
    async clearRiggedInitiative() {
        const updates = this.combatants
            .filter(combatant => combatant.isOwner && combatant.initiative !== null && !!combatant.riggerCombatant)
            .map(({ id }) => ({ _id: id, initiative: null }));
        if (updates.length) await this.updateEmbeddedDocuments('Combatant', updates);
    }

    /**
     * Give vehicles a score of their own after their rigger jumped out.
     *
     * @param vehicles The vehicles, along with the combatant of the rigger they shared a turn with.
     */
    async rollAfterJumpOut(vehicles: { vehicle: Combatant.Stored; rigger: Combatant.Stored }[]) {
        for (const { vehicle, rigger } of vehicles) {
            if (rigger.initiative === null || vehicle.isDefeated) continue;

            // Both had only one turn in this pass.
            const acted = rigger.acted() || this.combatant?.id === rigger.id;
            await vehicle.update({ system: { acted } });
            await this.rollInitiative(vehicle.id);
        }
    }

    /**
     * Helper method to adjust an actor's combatant's initiative.
     * @param actor      The actor that should have their initiative score adjusted.
     * @param adjustment The delta to adjust the initiative score with.
     */
    async adjustActorInitiative(actor: SR5Actor, adjustment: number) {
        for (const combatant of this.getCombatantsByActor(actor as Actor.Stored))
            await combatant.adjustInitiative(adjustment);
    }

    /**
     * Helper method to get a combatant for a specific actor.
     * If multiple combatants exist, tries to resolve by controlled tokens.
     *
     * For a vehicle this is the combatant of a rigger who is jumped in, as both share one initiative score.
     */
    getActorCombatant(actor: SR5Actor): SR5Combatant | null {
        const combatants = this.getCombatantsByActor(actor as Actor.Stored);

        // If only one combatant, return it directly
        if (combatants.length === 1) {
            return combatants[0].riggerCombatant ?? combatants[0];
        }

        // If multiple combatants, try to resolve by controlled tokens
        if (combatants.length > 1) {
            const activeTokens = actor.getActiveTokens();
            const matchingCombatants = (canvas.tokens?.controlled ?? [])
                .filter(token => activeTokens.includes(token))
                .map(token => token.combatant)
                .filter(c => c?.combat?.id === this.id);

            if (matchingCombatants.length === 1)
                return matchingCombatants[0]?.riggerCombatant ?? matchingCombatants[0];

            ui.notifications.warn(
                `SR5 | Actor '${actor.name}' has multiple combatants in Combat '${this.id}'. Please select one token.`
            );
            throw new Error('Multiple combatants found for actor.');
        }

        // No combatant found
        return null;
    }


    // =========================================================
    // 6. HISTORY & STATE SNAPSHOTS
    // =========================================================

    /**
     * Forces the creation of a history snapshot without advancing the turn.
     */
    async createHistorySnapshot() {
        return this.update({ system: { history: this._nextHistory() } });
    }

    /**
     * Generates a snapshot of the current combat state to be stored in the history array.
     * @returns {SR5Combat['system']['history']}
     * @private
     */
    private _nextHistory(): SR5Combat['system']['history'] {
        const history = [...(this.system.history ?? [])];
        history.push({
            turn: this.turn,
            pass: this.pass,
            round: this.round,
            // Listed in turn order, so that the turn can still be found after a combatant was removed.
            combatants: this.turns.map((combatant) => ({
                _id: combatant.id,
                initiative: combatant.initiative ?? null,
                system: structuredClone(combatant.system),
            }))
        });
        return history.slice(-SR.combat.MAX_HISTORY_SIZE);
    }

    /**
     * Restores the combat document to the state defined in the provided snapshot.
     * @param snapshot - The historical state to restore.
     * @param history - The remaining history array to persist.
     * @private
     */
    private async _restoreSnapshot(
        snapshot: SR5Combat['system']['history'][number],
        history: SR5Combat['system']['history']
    ): Promise<this> {
        // Check if the current combat has more pads than the snapshot had
        const currentPads = this.combatants.filter(c => c.system.pad).map(c => c.id);
        const snapshotPads = snapshot.combatants.filter(c => c.system.pad).map(c => c._id);

        // Find pads that exist now but didn't exist in the snapshot, and delete them
        const padsToDelete = currentPads.filter(id => !snapshotPads.includes(id));
        if (padsToDelete.length > 0)
            await this.deleteEmbeddedDocuments("Combatant", padsToDelete);

        // Combatants removed since the snapshot stay removed, as it doesn't hold their token or actor.
        const isRemoved = ({ _id, system }: typeof snapshot.combatants[number]) => !system.pad && !this.combatants.has(_id);
        const combatants = snapshot.combatants.filter(combatant => !isRemoved(combatant));
        let turn = snapshot.turn;
        if (turn !== null) {
            const removedBefore = snapshot.combatants.slice(0, turn).filter(isRemoved).length;
            const lastTurn = snapshotPads.length + this.combatants.filter(({ system }) => !system.pad).length - 1;
            turn = Math.clamp(turn - removedBefore, 0, Math.max(lastTurn, 0));
        }

        const advanceTime = this.getTimeDelta(this.round, this.turn, snapshot.round, turn);
        const seizeCosts = this._getSeizeCostsSince(this.system.history.slice(history.length));

        // Now restore the state safely
        await this.update(
            {
                turn,
                round: snapshot.round,
                combatants,
                system: { pass: snapshot.pass, history }
            },
            { diff: false, direction: -1, worldTime: { delta: advanceTime } }
        );

        for (const [actor, cost] of seizeCosts) {
            const { uses, value } = actor.getEdge();
            await actor.update({ system: { attributes: { edge: { uses: Math.clamp(uses + cost, 0, value) } } } });
        }

        return this;
    }

    /**
     * The Edge each actor spent on Seize the Initiative since a snapshot. It is negative when undoing it
     * returned a point that had been spent before the snapshot.
     * @param snapshots - All snapshots from that moment until now, oldest first.
     * @private
     */
    private _getSeizeCostsSince(snapshots: SR5Combat['system']['history']): Map<SR5Actor, number> {
        const costs = new Map<SR5Actor, number>();

        for (const { id, actor, system } of this.combatants) {
            const states = snapshots.map(({ round, combatants }) => ({
                round,
                seize: combatants.find(({ _id }) => _id === id)?.system.seize,
            }));
            // A combatant who joined later isn't part of what is restored.
            if (!actor || states[0]?.seize === undefined) continue;
            states.push({ round: this.round, seize: system.seize });

            for (const [index, { round, seize }] of states.slice(1).entries()) {
                const previous = states[index];
                // A new Combat Turn ends it without returning the Edge.
                if (previous.seize === seize || (previous.seize && previous.round !== round)) continue;
                costs.set(actor, (costs.get(actor) ?? 0) + (seize ? 1 : -1));
            }
        }

        return costs;
    }


    // =========================================================
    // 7. UI & PRESENTATION HELPERS
    // =========================================================

    /**
     * Renders and posts grouped initiative summary chat messages to the Foundry chat log.
     * Groups are separated by roll mode (e.g., Public vs. Private) to ensure hidden NPCs 
     * are not revealed to players. Ensures the dice rolling sound is only triggered once.
     * @param messageGroups - A record mapping Foundry roll modes to arrays of initiative row data.
     * @param messageOptions - Base configuration options for the created ChatMessage documents.
     */
    private async _createInitiativeMessages(
        messageGroups: Partial<Record<ChatMessage.Mode, InitiativeSummaryRow[]>>,
        messageOptions: ChatMessage.CreateData,
    ) {
        let hasPlayedSound = false;

        for (const [rollMode, rows] of Object.entries(messageGroups)) {
            if (!rows?.length) continue;

            const content = await foundry.applications.handlebars.renderTemplate(
                'systems/shadowrun5e/dist/templates/chat/initiative-summary-message.hbs',
                { rows }
            );

            const messageData = foundry.utils.mergeObject(
                {
                    user: game.user.id,
                    speaker: foundry.documents.ChatMessage.implementation.getSpeaker({
                        alias: game.i18n.localize('SR5.Initiative'),
                    }),
                    content,
                    flags: { core: { initiativeRoll: true } },
                    sound: hasPlayedSound ? null : CONFIG.sounds.dice,
                },
                messageOptions,
            );

            ChatMessage.applyMode(messageData, rollMode);
            const message = await foundry.documents.ChatMessage.implementation.create(messageData);

            if (message)
                for (const { combatant, roll } of rows)
                    void combatant.playDSNInitiativeAnimation(roll, message);

            hasPlayedSound = true;
        }
    }

    /**
     * Constructs the data payload required to render a single combatant's row 
     * inside the initiative summary chat message. Normalizes actor references, 
     * extracts die results, and resolves UI presentation settings (icons, tooltips).
     * @param combatant - The SR5Combatant instance rolling initiative.
     * @param initiative - The final calculated initiative total.
     * @param roll - The evaluated Foundry Roll object.
     * @returns The formatted InitiativeSummaryRow object used by the Handlebars template.
     */
    private _buildInitiativeRow(
        combatant: SR5Combatant,
        initiative: number,
        roll: Roll.Implementation,
    ): InitiativeSummaryRow {
        const { actor, token, name } = combatant;
        const initiativeData = actor
            ? (actor.getRollData({ copySystem: true }) as typeof actor.system).initiative
            : undefined;

        const base = Number(initiativeData?.current?.constant?.value ?? 0);

        // Fallback to 'unknown' if mode is undefined or an invalid string at runtime
        const mode = initiativeData?.perception;
        const safeMode = (mode && SR5Combat.INITIATIVE_MODE_CONFIG[mode]) ? mode : 'unknown';
        const config = SR5Combat.INITIATIVE_MODE_CONFIG[safeMode];
        const dieResults = this._extractRollResults(roll);

        return {
            // Identity & References
            combatant,
            document: token ?? actor,
            tokenId: token?.id ?? null,
            documentUuid: actor?.uuid ?? token?.uuid ?? null,
            name: name ?? game.i18n.localize('COMBAT.UnknownCombatant'),
            combatantImage: token?.texture?.src ?? actor?.img ?? null,

            // Core Values
            base,
            initiative,
            dieResults,
            roll,

            // UI & Presentation
            modeClass: config.cls,
            modeIcon: config.icon,
            modeTitle: game.i18n.format('SR5.COMBAT.ModeTitle', { 
                mode: game.i18n.localize(config.label)
            }),
            totalTooltipHtml: this._buildInitiativeTooltipHtml(token?.actor ?? actor, roll, base),

            // Flags
            isBlitz: Boolean(initiativeData?.blitz),
        };
    }

    private _extractRollResults(roll: Roll.Implementation): number[] {
        return roll.dice.flatMap(d => d.results.filter(r => r.active).map(r => r.result));
    }

    /**
     * Generates the detailed HTML string for the initiative roll's hover tooltip.
     * Displays individual die results alongside a breakdown of modifiers, 
     * such as base initiative, wound penalties, and cumulative pass penalties.
     * @param actor - The SR5Actor rolling initiative (used to check for wound penalties).
     * @param roll - The evaluated Foundry Roll object containing the dice results.
     * @param base - The combatant's base initiative score.
     * @returns A formatted HTML string representing the tooltip.
     */
    private _buildInitiativeTooltipHtml(actor: SR5Actor | null, roll: Roll.Implementation, base: number): string {
        const wounds = actor?.system.wounds?.value;
        const penalty = Math.abs((this.pass - SR.combat.FIRST_PASS) * SR.combat.PASS_PENALTY);

        const dieItems = roll.dice.flatMap(d => d.results.filter(r => r.active).map(r => {
            const cssClasses = SR5Die.getResultCSS(r).filter(Boolean).join(' ');
            return `<li class="roll ${cssClasses}">${r.result}</li>`;
        }));

        if (!dieItems.length) {
            dieItems.push('<li class="roll">-</li>');
        }

        const modifiers = [`+ ${base}`];
        if (wounds) modifiers.push(`- ${wounds}[Wounds]`);
        if (penalty) modifiers.push(`- ${penalty}[Pass]`);

        return `
            <div class="dice-tooltip initiative-total-tooltip">
                <span class="initiative-tooltip-paren">(</span>
                <ol class="dice-rolls">
                    ${dieItems.join('')}
                </ol>
                <span class="initiative-tooltip-paren">)</span>
                <span class="initiative-tooltip-base">${modifiers.join(' ')}</span>
            </div>
        `;
    }
}
