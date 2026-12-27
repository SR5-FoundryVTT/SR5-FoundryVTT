import { VersionMigration } from '../VersionMigration';

/**
 * Repair spirits imported with Essence 0, which left them without Immunity to Normal Weapons.
 * Their Essence follows Force again, as the spirit presets define it.
 */
export class Version0_38_2 extends VersionMigration {
    readonly TargetVersion = '0.38.2';

    override handlesActor(actor: Readonly<any>) {
        const essence = actor?.system?.attributes?.essence;
        return actor?.type === 'spirit'
            && essence?.applies_special === false
            && !Number(essence.base);
    }

    override migrateActor(actor: any): void {
        const essence = actor.system.attributes.essence;
        essence.applies_special = true;
        essence.base = 0;
    }
}
