import { VersionMigration } from '../VersionMigration';

// Old flat filter dimensions -> new condition type.
const flatDimensions = [
    { valueKey: 'selection_tests', modeKey: 'selection_tests_mode', type: 'tests' },
    { valueKey: 'selection_categories', modeKey: 'selection_categories_mode', type: 'categories' },
    { valueKey: 'selection_skills', modeKey: 'selection_skills_mode', type: 'skills' },
    { valueKey: 'selection_attributes', modeKey: 'selection_attributes_mode', type: 'attributes' },
    { valueKey: 'selection_limits', modeKey: 'selection_limits_mode', type: 'limits' },
] as const;

// Natural recovery intervals, SR5 CRB p. 207.
const recoveryIntervals: Record<string, { value: number, unit: string }> = {
    NaturalRecoveryStunTest: { value: 1, unit: 'hours' },
    NaturalRecoveryPhysicalTest: { value: 1, unit: 'days' },
};

/**
 * Migrate Active Effect filters/apply-to to the per-target model.
 *
 * New shape:
 * - effect.system.targets: [{ id, applyTo, conditions: [{ type, mode, values }], onlyForItemTest }]
 * - each effect.system.changes[i].target references the created target.
 *
 * The former effect-level `onlyForItemTest` flag is folded onto the created target (it only ever
 * gated 'modifier' application).
 */
export class Version0_37_0 extends VersionMigration {
    readonly TargetVersion = '0.37.0';

    /**
     * Turn the action extended flag into the interval it always implied.
     *
     * Recovery gets its book interval, everything else the one minute TestCreator used to
     * apply to any extended action.
     */
    override migrateItem(item: any): void {
        const action = item.system?.action;
        // Only a boolean is unmigrated. The migrator reruns until a document can persist.
        if (typeof action?.extended !== 'boolean') return;

        action.extended = action.extended
            ? recoveryIntervals[action.test] ?? { value: 1, unit: 'minutes' }
            : { value: 0, unit: 'minutes' };
    }

    override migrateActiveEffect(effect: any): void {
        const system = effect.system;
        if (!system || typeof system !== 'object') return;
        // An effect with targets is already converted, and its legacy fields are gone.
        if (Array.isArray(system.targets)) return;

        // Build conditions cleanly, dropping empty ones
        const conditions = flatDimensions.flatMap(({ valueKey, modeKey, type }) => {
            const values = system[valueKey];
            return Array.isArray(values) && values.length > 0
                ? [{ type, mode: system[modeKey] ?? 'include', values }]
                : [];
        });

        // Generate a single ID and assign the target directly.
        const applyTo = system.applyTo ?? 'actor';
        const targetId = foundry.utils.randomID();
        system.targets = [{
            id: targetId,
            applyTo,
            conditions,
            onlyForItemTest: applyTo === 'modifier' ? !!system.onlyForItemTest : false,
        }];

        // Remove legacy per-effect routing/filter fields now represented by targets+conditions.
        delete system.applyTo;
        delete system.onlyForItemTest;
        for (const { valueKey, modeKey } of flatDimensions) {
            delete system[valueKey];
            delete system[modeKey];
        }

        // Assign the target to existing changes
        for (const change of system.changes ?? []) {
            change.target = targetId;
        }
    }
}
