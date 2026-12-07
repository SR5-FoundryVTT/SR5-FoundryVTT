import { RiggingRules } from '@/module/rules/RiggingRules';
import { VersionMigration } from '../VersionMigration';

/** Migrate data changes from branches shipping in 0.39.0. */
export class Version0_39_0 extends VersionMigration {
    readonly TargetVersion = '0.39.0';

    override handlesActor(actor: Readonly<any>): boolean {
        if (actor?.type !== 'vehicle' || !Array.isArray(actor.items)) return false;
        return actor.items.some((item: Readonly<any>) => this.isRiggerInterfaceModification(item));
    }

    override migrateActor(actor: any): void {
        if (actor?.type !== 'vehicle' || !Array.isArray(actor.items)) return;
        for (const item of actor.items) {
            if (this.isRiggerInterfaceModification(item)) {
                this.applyRiggerInterfaceModification(item);
            }
        }
    }

    override handlesItem(item: Readonly<any>): boolean {
        return this.isRiggerInterfaceModification(item);
    }

    override migrateItem(item: any): void {
        if (this.isRiggerInterfaceModification(item)) {
            this.applyRiggerInterfaceModification(item);
        }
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

    private applyRiggerInterfaceModification(item: any): void {
        item.system ??= {};
        if (!item.system.type) item.system.type = 'vehicle';
        item.system.mod_vehicle ??= { is_rigger_interface: false };
        item.system.mod_vehicle.is_rigger_interface = true;
    }
}
