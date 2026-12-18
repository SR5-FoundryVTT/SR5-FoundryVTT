import { VersionMigration } from '../VersionMigration';

const PERCEPTION_TARGET_PATHS = {
    'system.visibilityChecks.astral.hasAura': 'system.visibilityChecks.targets.astral.hasAura',
    'system.visibilityChecks.astral.astralActive': 'system.visibilityChecks.targets.astral.astralActive',
    'system.visibilityChecks.astral.affectedBySpell': 'system.visibilityChecks.targets.astral.affectedBySpell',
    'system.visibilityChecks.matrix.hasIcon': 'system.visibilityChecks.targets.matrix.hasIcon',
    'system.visibilityChecks.matrix.runningSilent': 'system.visibilityChecks.targets.matrix.runningSilent',
    'system.visibilityChecks.meat.hasHeat': 'system.visibilityChecks.targets.physical.heatSignature',
} as const;

/** Qualities naming a magical type, checked in order so that e.g. Mystic Adept wins over Adept. */
const MAGICAL_TYPE_QUALITIES = [
    ['mystic adept', 'mystic_adept'],
    ['aspected magician', 'aspected_magician'],
    ['adept', 'adept'],
    ['magician', 'magician'],
] as const;

export class Version0_39_0 extends VersionMigration {
    readonly TargetVersion = '0.39.0';

    override migrateActor(actor: any): void {
        this.migrateVision(actor);
        this.migrateMagicalType(actor);
    }

    override migrateActiveEffect(effect: any): void {
        this.migrateVisionEffect(effect);
    }

    /** Vision: visibility checks moved under system.visibilityChecks.targets, heat became a signature level. */
    private migrateVision(actor: any): void {
        const visibility = actor.system?.visibilityChecks;
        if (!visibility) return;

        visibility.targets ??= {};
        visibility.targets.physical ??= {};
        visibility.targets.astral ??= {};
        visibility.targets.matrix ??= {};

        visibility.targets.physical.hasBody ??= ['character', 'critter', 'vehicle'].includes(actor.type);
        // Spirits read warm once materialized, like a new spirit does.
        visibility.targets.physical.heatSignature ??= visibility.meat?.hasHeat || actor.type === 'spirit' ? 'warm' : 'none';
        visibility.targets.astral.hasAura ??= !!visibility.astral?.hasAura;
        visibility.targets.astral.astralActive ??= !!visibility.astral?.astralActive;
        visibility.targets.astral.affectedBySpell ??= !!visibility.astral?.affectedBySpell;
        visibility.targets.matrix.hasIcon ??= !!visibility.matrix?.hasIcon;
        visibility.targets.matrix.runningSilent ??= !!visibility.matrix?.runningSilent;

        delete visibility.meat;
        delete visibility.astral;
        delete visibility.matrix;
    }

    /**
     * Vision: astral senses now follow the magical type, so awakened characters need one.
     *
     * A magic type quality decides it. Without one, adept powers and spells tell adepts, mystic
     * adepts and magicians apart. Aspected magicians are only recognized by their quality.
     */
    private migrateMagicalType(actor: any): void {
        const magic = actor.system?.magic;
        if (actor.type !== 'character' || actor.system?.special !== 'magic' || !magic || magic.type) return;

        const items: any[] = actor.items ?? [];
        const qualities = new Set(items.filter(item => item.type === 'quality').map(item => String(item.name).toLowerCase()));
        const fromQuality = MAGICAL_TYPE_QUALITIES.find(([quality]) => qualities.has(quality));
        if (fromQuality) {
            magic.type = fromQuality[1];
            return;
        }

        const hasPowers = items.some(item => item.type === 'adept_power');
        const hasSpells = items.some(item => item.type === 'spell');
        magic.type = hasPowers && hasSpells ? 'mystic_adept' : hasPowers ? 'adept' : 'magician';
    }

    /** Vision: effect changes follow the moved visibility check paths. */
    private migrateVisionEffect(effect: any): void {
        this.migrateEffectChanges(effect, PERCEPTION_TARGET_PATHS);
        for (const change of effect.system?.changes ?? []) {
            if (change.key !== PERCEPTION_TARGET_PATHS['system.visibilityChecks.meat.hasHeat']) continue;
            const value = String(change.value).toLowerCase();
            if (value === 'true' || value === '1') change.value = 'warm';
            else if (value === 'false' || value === '0') change.value = 'none';
        }
    }
}
