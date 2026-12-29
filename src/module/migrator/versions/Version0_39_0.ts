import { RiggingRules } from '@/module/rules/RiggingRules';
import { VersionMigration } from '../VersionMigration';

/** Migrate data changes from branches shipping in 0.39.0. */
export class Version0_39_0 extends VersionMigration {
    readonly TargetVersion = '0.39.0';

    override handlesActor(actor: Readonly<any>): boolean {
        if (actor?.type !== 'vehicle') return false;
        if (this.hasBareDriverId(actor)) return true;
        return Array.isArray(actor.items) && actor.items.some((item: Readonly<any>) => this.isRiggerInterfaceModification(item));
    }

    override migrateActor(actor: any): void {
        this.migrateDriver(actor);
        this.migrateRiggerInterfaces(actor);
    }

    override handlesItem(item: Readonly<any>): boolean {
        return this.isRiggerInterfaceModification(item);
    }

    override migrateItem(item: any): void {
        this.migrateRiggerInterface(item);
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
