import { RiggingRules } from '@/module/rules/RiggingRules';
import { VersionMigration } from '../VersionMigration';
import { BonusConstant } from '@/module/apps/itemImport/helper/BonusConstant';
import { FLAGS, SYSTEM_NAME } from '@/module/constants';
import { getManualSenses } from '@/module/vision/manualSenses';

const { getProperty, randomID, setProperty } = foundry.utils;

/** Detection mode of each physical sense an item can grant. */
const SENSE_DETECTION_MODES = { lowLight: 'lowlight', thermographic: 'thermographic', ultrasound: 'ultrasound' } as const;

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

    /** Actors migrated by this version, whose tokens can hold senses set by hand. See PerceptionFlow.keepManualSenses. */
    static readonly migratedActorIds = new Set<string>();

    override migrateActor(actor: any): void {
        if (actor._id) Version0_39_0.migratedActorIds.add(actor._id);
        this.migratePrototypeSenses(actor);
        this.migrateVision(actor);
        this.migrateMagicalType(actor);
        this.migrateDriver(actor);
        this.migrateRiggerInterfaces(actor);
    }

    override handlesItem(item: Readonly<any>): boolean {
        return this.isRiggerInterfaceModification(item) || !!this.senseGrantOf(item);
    }

    override migrateItem(item: any): void {
        this.migrateSenseItem(item);
        this.migrateRiggerInterface(item);
    }

    override migrateActiveEffect(effect: any): void {
        this.migrateVisionEffect(effect);
    }

    /** Vision: senses set by hand on the prototype token stay, unless an item of the actor grants them now. */
    private migratePrototypeSenses(actor: any): void {
        const items: any[] = actor.items ?? [];
        const granted = items
            .map(item => this.senseGrantOf(item))
            .filter(sense => !!sense)
            .map(sense => SENSE_DETECTION_MODES[sense] as string);
        const manual = getManualSenses(actor.prototypeToken?.detectionModes).filter(id => !granted.includes(id));
        if (manual.length) setProperty(actor.prototypeToken, `flags.${SYSTEM_NAME}.${FLAGS.ManualSenses}`, manual);
    }

    /** The sense a known item grants to its actor. */
    private senseGrantOf(item: Readonly<any>) {
        return BonusConstant.senseGrants[item?.system?.importFlags?.sourceid];
    }

    /** Vision: items imported before they granted a sense get the same effect as newly imported ones. */
    private migrateSenseItem(item: any): void {
        const sense = this.senseGrantOf(item);
        if (!sense) return;

        const key = `system.visibilityChecks.capabilities.physical.${sense}`;
        item.effects ??= [];
        const effects = item.effects as unknown[];
        if (effects.some(effect => (getProperty(effect as object, 'system.changes') as { key?: string }[] | undefined)?.some(change => change.key === key))) return;

        effects.push({
            _id: randomID(),
            name: item.name,
            img: item.img,
            type: 'base',
            system: {
                onlyForEquipped: !!item.system.technology,
                targets: [{ id: 'actor', applyTo: 'actor' }],
                changes: [{ key, type: 'override', value: true, target: 'actor' }],
            },
        });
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
     *
     * A critter's Magic doesn't make it a magician. It perceives astrally through its Dual Natured power (SR5#395).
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
        if (actor.system.is_critter) return;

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

    /** Rigger: the driver of a vehicle is stored by uuid. Older and imported vehicles only have the id of the actor. */
    private migrateDriver(actor: any): void {
        if (actor?.type !== 'vehicle' || !this.hasBareDriverId(actor)) return;
        actor.system.driver = `Actor.${actor.system.driver}`;
    }

    /** Rigger: the modifications of a vehicle are migrated together with it. */
    private migrateRiggerInterfaces(actor: any): void {
        if (actor?.type !== 'vehicle' || !Array.isArray(actor.items)) return;
        for (const item of actor.items) this.migrateRiggerInterface(item);
    }

    /** Rigger: modifications that are a rigger interface say so in their system data. */
    private migrateRiggerInterface(item: any): void {
        if (!this.isRiggerInterfaceModification(item)) return;
        item.system ??= {};
        if (!item.system.type) item.system.type = 'vehicle';
        item.system.mod_vehicle ??= { is_rigger_interface: false };
        item.system.mod_vehicle.is_rigger_interface = true;
    }

    private hasBareDriverId(vehicle: Readonly<any>): boolean {
        const driver = vehicle.system?.driver;
        return typeof driver === 'string' && driver !== '' && !driver.includes('.');
    }

    private isRiggerInterfaceModification(item: Readonly<any>): boolean {
        if (item?.type !== 'modification') return false;
        const modType = item.system?.type;
        if (modType && modType !== 'vehicle' && modType !== 'drone') return false;

        if (item.flags?.shadowrun5e?.isRiggerInterface === true) return true;

        const importFlags = item.system?.importFlags;
        return RiggingRules.isRiggerInterfaceImport({
            sourceId: importFlags?.sourceid,
            englishName: importFlags?.name,
            fallbackName: item.name,
        });
    }
}
