/**
 * Apply Shadowrun 5 rules to a FoundryVTT Roll.
 */
export class SR5Roll extends Roll {
    get diceResults(): number[] {
        return this.dice.flatMap(d => d.results.filter(r => r.active).map(r => r.result));
    }

    get results() {
        return this.dice[0]?.results ?? [];
    }

    /**
     * The amount of dice going into the throw (the pool used).
     * NOTE: this can be different from the amount of dice actually thrown.
     */
    get pool(): number {
        return this.dice[0]?.number || 0;
    }

    /**
     * The amount of dice actually thrown after all dice explosions have been resolved.
     */
    get poolThrown(): number {
        return this.results.length;
    }

    /**
     * Did this roll throw any dice?
     *
     * A roll can have a dice term without results, as an empty pool rolls `0ds`; bought hits roll no dice at all.
     */
    get throwsDice(): boolean {
        return this.dice.some(die => die.results.length > 0);
    }

    get hits(): number {
        return this.results.filter(result => result.success).length;
    }

    /**
     * The dice showing a one, without those replaced by a Second Chance.
     */
    get glitches(): number {
        return this.results.filter(result => result.failure && !result.rerolled).length;
    }

    get glitched(): boolean {
        return this.glitches > Math.floor(this.pool / 2);
    }

    evaluated() {
        return this._evaluated;
    }
}
