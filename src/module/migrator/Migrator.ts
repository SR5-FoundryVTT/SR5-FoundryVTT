import { FLAGS } from "../constants";
import { Sanitizer } from "../sanitizer/Sanitizer";
import { Version0_8_0 } from "./versions/Version0_8_0";
import { Version0_16_0 } from './versions/Version0_16_0';
import { Version0_18_0 } from './versions/Version0_18_0';
import { Version0_27_0 } from './versions/Version0_27_0';
import { Version0_30_0 } from './versions/Version0_30_0';
import { Version0_30_3 } from './versions/Version0_30_3';
import { Version0_30_6 } from './versions/Version0_30_6';
import { Version0_31_0 } from './versions/Version0_31_0';
import { Version0_31_5 } from './versions/Version0_31_5';
import { Version0_32_0 } from './versions/Version0_32_0';
import { Version0_32_1 } from './versions/Version0_32_1';
import { Version0_32_4 } from './versions/Version0_32_4';
import { Version0_33_0 } from './versions/Version0_33_0';
import { Version0_33_1 } from './versions/Version0_33_1';
import { Version0_34_0 } from './versions/Version0_34_0';
import { Version0_34_1 } from './versions/Version0_34_1';
import { Version0_35_1 } from './versions/Version0_35_1';
import { Version0_35_2 } from './versions/Version0_35_2';
import { Version0_36_0 } from './versions/Version0_36_0';
import { Version0_37_0 } from './versions/Version0_37_0';
import { Version0_37_4 } from './versions/Version0_37_4';
import { Version0_37_9 } from './versions/Version0_37_9';
import { Version0_38_0 } from './versions/Version0_38_0';
import { Version0_38_2 } from './versions/Version0_38_2';
import { Version0_39_0 } from './versions/Version0_39_0';
import { VersionMigration, MigratableDocument, MigratableDocumentName, MigratableDocumentType } from "./VersionMigration";

const { deepClone, escapeHTML, setProperty } = foundry.utils;

type WorldCollections = Pick<typeof game, 'items' | 'actors' | 'combats' | 'scenes'>;

/** Names of the documents whose migration failed, and whether all other documents were saved. */
type MigrationResult = { failed: string[]; saved: boolean };

/**
 * Seamless data migrator for the SR5 system.
 * 
 * This will automatically migrate data during world load and persist the changes on a otherwise
 * unconnected document update.
 * 
 * Using this approach allows the system to both load collection, compendium and imported document data,
 * apply migrations for missing migration steps, based on the documents last system schema version.
 *
 * The migration is done during world load, to avoid documents entering the "invalid document" state
 * and allow users a seamless experience when opening an out-of-date world / document.
 * 
 * Documents will get remigrated so long until the migrated data can be applied on the next update made to
 * it. If a document is not updated, it will remain out-of-date and be remigrated on every world load.
 * 
 * When a migration step fails, the document is still converted by the other steps to be usable, but the
 * world migration doesn't save it. Its saved data stays out-of-date, so the next world load tries again.
 * 
 * For this, check these methods:
 * - migrate
 * - updateMigratedDocument
 */
export class Migrator {
    // List of all migrators.
    // ⚠️ Keep this list sorted in ascending order by version number (oldest → newest).
    private static readonly s_Versions = [
        new Version0_8_0(),
        new Version0_16_0(),
        new Version0_18_0(),
        new Version0_27_0(),
        new Version0_30_0(),
        new Version0_30_3(),
        new Version0_30_6(),
        new Version0_31_0(),
        new Version0_31_5(),
        new Version0_32_0(),
        new Version0_32_1(),
        new Version0_32_4(),
        new Version0_33_0(),
        new Version0_33_1(),
        new Version0_34_0(),
        new Version0_34_1(),
        new Version0_35_1(),
        new Version0_35_2(),
        new Version0_36_0(),
        new Version0_37_0(),
        new Version0_37_4(),
        new Version0_37_9(),
        new Version0_38_0(),
        new Version0_38_2(),
        new Version0_39_0(),
    ] as const;

    private static pendingMigrationCount = 0;
    private static hasFailures = false;

    /** Completed migration watermark, including migrations ahead of the development manifest. */
    static get migrationVersion(): string {
        const latest = this.s_Versions.at(-1)?.TargetVersion ?? "0.0.0";
        return this.compareVersion(latest, game.system.version) > 0 ? latest : game.system.version;
    }

    // Temporary marker for completed migrations that still need to be persisted.
    private static get _migrationMark() {
        return this.migrationVersion + ".0";
    }

    // Temporary marker for documents whose migration failed. It counts as up-to-date, so their converted data
    // isn't migrated again during the session.
    private static get _failureMark() {
        return this._migrationMark + ".0";
    }

    private static normalizeArray(data: any): any[] {
        if (data == null) return [];
        return Array.isArray(data) ? data : Object.values(data); 
    }

    private static markMigrated(data: { _stats: { systemVersion: string } }, nested: boolean, failed: boolean): void {
        // Foundry replaces the marks when it saves a document, but not in nested data. There, the parent is marked.
        if (failed && !nested) {
            data._stats.systemVersion = this._failureMark;
            this.hasFailures = true;
            return;
        }

        data._stats.systemVersion = nested ? this.migrationVersion : this._migrationMark;
        this.pendingMigrationCount += nested ? 0 : 1;
    }

    /** Whether the migration of a document, or of a document embedded in it, failed. */
    private static hasFailedMigration(source: any): boolean {
        if (!source) return false;
        if (source._stats?.systemVersion === this._failureMark) return true;

        return [source.items, source.effects, source.combatants, source.delta ? [source.delta] : []]
            .some(collection => this.normalizeArray(collection).some(embedded => this.hasFailedMigration(embedded)));
    }

    private static formatElapsedTime(milliseconds: number): string {
        const totalSeconds = Math.round(milliseconds / 1000);
        if (totalSeconds < 60) {
            return this.formatElapsedUnit(totalSeconds, 'second');
        }

        const wholeMinutes = Math.floor(totalSeconds / 60);
        const remainingSeconds = totalSeconds % 60;
        if (wholeMinutes < 60) {
            return `${this.formatElapsedUnit(wholeMinutes, 'minute')} ${this.formatElapsedUnit(remainingSeconds, 'second')}`;
        }

        const wholeHours = Math.floor(wholeMinutes / 60);
        const remainingMinutes = wholeMinutes % 60;
        return `${this.formatElapsedUnit(wholeHours, 'hour')} ${this.formatElapsedUnit(remainingMinutes, 'minute')}`;
    }

    private static formatElapsedUnit(value: number, unit: 'second' | 'minute' | 'hour'): string {
        return new Intl.NumberFormat(game.i18n.lang, { style: 'unit', unit, unitDisplay: 'long' }).format(value);
    }

    /**
     * Applies migration logic to a provided data object of the specified type during world load
     * 
     * This is connected to Migrator.updateMigratedDocument which will persist migrated data during the
     * update process.
     * 
     * Note: This method was previously called during `_initializeSource`,
     * but that caused migration of embedded items to be skipped in synthetic documents.
     */
    public static migrate(type: MigratableDocumentName, data: any): boolean {
        return this.migrateSource(type, data).migrated;
    }

    /**
     * Migrate a document source, or data nested in an item.
     *
     * @param parent The item containing nested data, with the version its data had before migration.
     */
    private static migrateSource(
        type: MigratableDocumentName,
        data: any,
        parent?: { path: string[]; version: string }
    ): { migrated: boolean; failed: boolean } {
        const nested = !!parent;

        // Nested Items and AEs before V10 doesn't have _stats and also is not automatically added when loaded from server.
        // Nested data without a version was last migrated together with its parent, so it is as old as the parent.
        if (nested || (type === "ActiveEffect" && data.label)) {
            data.type ??= "base";
            data._stats ??= {};
            data._stats.systemVersion ??= parent?.version ?? "0.0.0";
        }

        // If _stats is missing, or systemVersion is not present, or the document is already migrated, skip migration.
        if (!data._stats || !('systemVersion' in data._stats)) return { migrated: false, failed: false };
        if (this.compareVersion(data._stats.systemVersion, this.migrationVersion) >= 0) return { migrated: false, failed: false };

        const path = [...(parent?.path ?? []), type, data._id ?? "unknown"];
        const migrationKey = path.join(".");
        const version: string = data._stats.systemVersion ?? "0.0.0";

        let migrated = false;
        let failed = false;
        const attempt = (step: string, run: () => void) => {
            try {
                run();
            } catch (error) {
                failed = true;
                console.error(
                    `Failed ${type} migration to ${step}.\n` +
                    `UUID: ${migrationKey}; Name: ${data.name};\n` +
                    `Type: ${type}; SubType: ${data.type}; Version: ${data._stats.systemVersion};\n`,
                    error
                );
            }
        };

        if (type === "Item") {
            const items = this.normalizeArray(data.flags?.shadowrun5e?.embeddedItems);
            for (const nestedItems of items) {
                const result = this.migrateSource("Item", nestedItems, { path, version });
                migrated = migrated || result.migrated;
                failed = failed || result.failed;
            }
            setProperty(data, 'flags.shadowrun5e.embeddedItems', items);

            if (nested) {
                const effects = this.normalizeArray(data.effects);
                for (const nestedEffect of effects) {
                    const result = this.migrateSource("ActiveEffect", nestedEffect, { path, version });
                    migrated = migrated || result.migrated;
                    failed = failed || result.failed;
                }
                setProperty(data, 'effects', effects);
            }
        }

        const migrators = this.s_Versions.filter(migrator => {
            if (this.compareVersion(migrator.TargetVersion, version) <= 0) return false;

            let handles = false;
            attempt(migrator.TargetVersion, () => { handles = migrator[`handles${type}`](data); });
            return handles;
        });

        if (migrators.length === 0 && !failed) {
            // Nested data keeps its own version, as saving the parent doesn't update it.
            if (migrated || nested)
                this.markMigrated(data, nested, false);

            return { migrated, failed: false };
        }

        for (const migrator of migrators)
            attempt(migrator.TargetVersion, () => migrator[`migrate${type}`](data));

        // After all migrations, sanitize the data model.
        // This ensures that the data conforms to the current schema.
        const schema = CONFIG[type].dataModels[data.type]?.schema;
        if (!schema) {
            console.error(
                `Skipping migration sanitization due to missing schema:\n` +
                `UUID: ${migrationKey}; Name: ${data.name};\n` +
                `Type: ${type}; SubType: ${data.type}; Version: ${data._stats.systemVersion};\n`
            );
        } else {
            attempt('a valid data model', () => {
                const correctionLogs = Sanitizer.sanitize(schema, data.system);
                if (!correctionLogs) return;

                console.warn(
                    `Document Sanitized on Migration:\n` +
                    `UUID: ${migrationKey}; Name: ${data.name};\n` +
                    `Type: ${type}; SubType: ${data.type}; Version: ${data._stats.systemVersion};\n`
                );
                console.table(correctionLogs);
            });
        }

        // Mark as a migratable document.
        this.markMigrated(data, nested, failed);
        return { migrated: true, failed };
    }

    /**
     * Apply migrated data to the document to persist and mark it as up-to-date.
     * 
     * This is connected to Migrator.migrate which will migrate document data on the fly
     * during a document migrateData call before data preparation.
     * 
     * To avoid endless migrations during world load, we assume the document is migrated and will
     * persist that migration based on an out of date document system version, whenever it's
     * updated next by the user.
     * 
     * An update makes Foundry store the current version, so a document whose migration failed is saved
     * as converted too. Otherwise the update would mix with the unconverted data and never be migrated.
     *
     * The actor of an unlinked token only inherits the mark of its base actor. Saving it as a whole would copy
     * the base actor into the token, so it's skipped. Its items are saved, as the token stores edited ones itself.
     * 
     * @param doc Updated document.
     */
    static async updateMigratedDocument(doc: MigratableDocument) {
        // No need to migrate if the document is not a migratable document.
        if (doc._stats.systemVersion !== this._migrationMark && doc._stats.systemVersion !== this._failureMark) return;
        if (doc instanceof Actor && doc.isToken) return;

        if (this.hasFailedMigration(doc._source))
            ui.notifications.warn('SR5.MIGRATION.IncompleteEdited', { format: { name: doc.name ?? doc.id ?? '' }, permanent: true });

        // Mark document as up-to-date first, as saving it below ends up here again.
        const mark = doc._stats.systemVersion;
        const setVersion = (version: string) => {
            doc._stats.systemVersion = version;
            doc._source._stats.systemVersion = version;
        };
        setVersion(this.migrationVersion);

        try {
            // Update Parent First
            if (doc.parent instanceof Actor || doc.parent instanceof Item || doc.parent instanceof Combat)
                await this.updateMigratedDocument(doc.parent);

            // Save migrated data silently (no hooks/renders) to avoid intermediate state issues.
            return await doc.update(doc.toObject() as any, { diff: false, recursive: false, noHook: true, render: false });
        } catch (error) {
            setVersion(mark);
            throw error;
        }
    }

    /**
     * Apply migrated data to embedded documents that are about to be updated without calling their own update.
     */
    static async updateMigratedEmbeddedDocuments(
        parent: Actor.Implementation | Combat.Implementation | Item.Implementation,
        embeddedName: string,
        updates: readonly { _id?: unknown }[],
    ) {
        const collection = (parent as any).getEmbeddedCollection(embeddedName) as foundry.utils.Collection<MigratableDocument>;
        for (const { _id } of updates) {
            const doc = collection.get(String(_id));
            if (doc) await this.updateMigratedDocument(doc);
        }
    }

    public static BeginMigration() {
        const migratedVersion = game.settings.get(game.system.id, FLAGS.KEY_DATA_VERSION);
        if (this.compareVersion(migratedVersion, this.migrationVersion) >= 0) return;

        if (this.pendingMigrationCount === 0) {
            const failed = this.getFailedDocuments(game);
            if (failed.length > 0) void this.showIncompleteMigration({ failed, saved: true });
            return;
        }

        const localizedWarningTitle = game.i18n.localize('SR5.MIGRATION.WarningTitle');
        const localizedWarningHeader = game.i18n.localize('SR5.MIGRATION.WarningHeader');
        const localizedWarningRequired = game.i18n.localize('SR5.MIGRATION.WarningRequired');
        const localizedWarningDescription = game.i18n.localize('SR5.MIGRATION.WarningDescription');
        const localizedWarningBackup = game.i18n.localize('SR5.MIGRATION.WarningBackup');
        const localizedWarningBegin = game.i18n.localize('SR5.MIGRATION.BeginMigration');

        void foundry.applications.api.DialogV2.wait({
            window: { title: localizedWarningTitle },
            content:
                `<h2 style="color: red; text-align: center">${localizedWarningHeader} (${this.pendingMigrationCount})</h2>` +
                `<p style="text-align: center"><i>${localizedWarningRequired}</i></p>` +
                `<p>${localizedWarningDescription}</p>` +
                `<h3 style="color: red">${localizedWarningBackup}</h3>`,
            buttons: [
                {
                    action: 'ok',
                    label: localizedWarningBegin,
                    default: true,
                    callback: () => {
                        void this.updateAllMigratableDocuments();
                    },
                },
            ],
        });
    }

    // Track migration progress
    private static totalMigrations = 0;
    private static completedMigrations = 0;
    private static progressbar: foundry.applications.ui.Notifications.Notification | null = null;
    private static updateProgressbar() {
        this.completedMigrations++;
        const message = game.i18n.format('SR5.MIGRATION.Progress', { done: this.completedMigrations, total: this.totalMigrations });

        this.progressbar ??= ui.notifications.info(message, { progress: true });
        this.progressbar.update({ pct: this.completedMigrations / this.totalMigrations, message });
    }

    /** Max serialized length per update request, well below Foundry's 100MB socket message limit. */
    private static readonly MAX_BATCH_LENGTH = 10_000_000;

    /** Split documents into batches of at most MAX_BATCH_LENGTH serialized length. */
    private static *batchBySize<T>(docs: T[]): Generator<T[]> {
        let batch: T[] = [], length = 0;
        for (const doc of docs) {
            const docLength = JSON.stringify(doc).length;
            if (batch.length && length + docLength > this.MAX_BATCH_LENGTH) {
                yield batch;
                batch = []; length = 0;
            }
            batch.push(doc);
            length += docLength;
        }
        if (batch.length) yield batch;
    }

    /**
     * Update documents of a specific type.
     *
     * @returns Whether all updates were saved.
     */
    private static async updateDocuments<Doc extends MigratableDocumentType>(
        cls: Doc,
        docs: NonNullable<Parameters<Doc['implementation']['updateDocuments']>[0]>,
        parent: NonNullable<Parameters<Doc['implementation']['updateDocuments']>[1]>['parent'] = null
    ): Promise<boolean> {
        let saved = true;
        this.updateProgressbar();
        const migratedDocs = docs.filter(d => d._stats?.systemVersion === this._migrationMark);

        for (const batch of this.batchBySize(migratedDocs)) {
            try {
                await cls.implementation.updateDocuments(
                    batch as any,
                    // Save migrated data silently (no hooks/renders) to avoid intermediate state issues.
                    { parent: parent as any, diff: false, recursive: false, noHook: true, render: false }
                );
            } catch (error) {
                saved = false;
                console.error(`Failed migration update for ${cls.documentName} documents (parent: ${parent?.uuid ?? 'none'}).`, error);
            }
        }

        return saved;
    }

    /** Name the world documents and tokens whose migration failed, for the GM to find them. */
    private static getFailedDocuments({ items, actors, combats, scenes }: WorldCollections): string[] {
        // Reading the tokens creates their actors, so only do it when there is something to find.
        if (!this.hasFailures) return [];

        const describe = (documentName: string, sources: Iterable<any>) => [...sources]
            .filter(source => this.hasFailedMigration(source))
            .map(source => `${game.i18n.localize(`DOCUMENT.${documentName}`)}: ${source.name ?? source._id}`);

        return [
            ...describe('Item', items._source),
            ...describe('Actor', actors._source),
            ...describe('Combat', combats._source),
            ...[...scenes].flatMap(scene =>
                describe('Token', scene.tokens.map(token => token.toObject())).map(name => `${scene.name} - ${name}`)
            ),
        ];
    }

    /**
     * Save the migrated documents of the given world collections.
     *
     * A document is left out as a whole when it or anything embedded in it failed to migrate. Saving a
     * parent replaces its embedded documents, which would overwrite the data the next attempt needs.
     */
    private static async updateWorldDocuments(world: WorldCollections): Promise<MigrationResult> {
        const { items, actors, combats, scenes } = world;
        const isMigrated = (source: any) => !this.hasFailedMigration(source);
        let saved = true;

        // Estimate total migration steps
        this.totalMigrations =
            1 + items.size +                              // Items + their effects
            1 + actors.size * 2 +                         // Actor + their items + their effects
            [...actors].reduce((sum, actor) => sum + actor.items.size, 0) +  // Actor item effects
            1 + combats.size +                            // Combats + their combatants
            scenes.size;                                  // Non-actor tokens

        /* Items and its embedded Effects */
        saved = await this.updateDocuments(Item, deepClone(items._source.filter(isMigrated))) && saved;

        for (const item of items) {
            if (!isMigrated(item._source)) continue;
            saved = await this.updateDocuments(ActiveEffect, item.toObject().effects, item) && saved;
        }

        /* Actors and its embedded documents */
        saved = await this.updateDocuments(Actor, deepClone(actors._source.filter(isMigrated))) && saved;

        for (const actor of actors) {
            if (!isMigrated(actor._source)) continue;
            saved = await this.updateDocuments(Item, actor.toObject().items, actor) && saved;
            saved = await this.updateDocuments(ActiveEffect, actor.toObject().effects, actor) && saved;

            for (const item of actor.items)
                saved = await this.updateDocuments(ActiveEffect, item.toObject().effects, item) && saved;
        }

        /* Combats and its embedded combatants */
        saved = await this.updateDocuments(Combat, deepClone(combats._source.filter(isMigrated))) && saved;

        for (const combat of combats) {
            if (!isMigrated(combat._source)) continue;
            saved = await this.updateDocuments(Combatant, combat.toObject().combatants ?? [], combat) && saved;
        }

        /* Tokens */
        for (const scene of scenes) {
            this.updateProgressbar();
            const tokens = scene.tokens.map(token => {
                const data = token.toObject();

                // Foundry uses the parent token ID as the ActorDelta ID.
                // Provide it upfront to avoid ActorDeltaField._updateDiff assigning _id to the cleaned update value.
                if (!token.actorLink && data.delta && !data.delta._id)
                    data.delta._id = token.id;

                return data;
            }).filter(isMigrated);

            for (const batch of this.batchBySize(tokens)) {
                try {
                    await TokenDocument.implementation.updateDocuments(
                        batch,
                        // Save migrated data silently (no hooks/renders) to avoid intermediate state issues.
                        { parent: scene, diff: false, recursive: false, noHook: true, render: false }
                    );
                } catch (error) {
                    saved = false;
                    console.error(`Failed migration update for Token documents in ${scene.uuid}.`, error);
                }
            }
        }

        return { failed: this.getFailedDocuments(world), saved };
    }

    /**
     * Record the world as migrated, unless documents are left to migrate or save on the next world load.
     */
    private static async finishMigration({ failed, saved }: MigrationResult): Promise<boolean> {
        if (failed.length > 0 || !saved) return false;

        await game.settings.set(game.system.id, FLAGS.KEY_DATA_VERSION, this.migrationVersion);
        this.pendingMigrationCount = 0;
        return true;
    }

    private static async showIncompleteMigration({ failed, saved }: MigrationResult) {
        const paragraph = (key: string) => `<p>${game.i18n.localize(`SR5.MIGRATION.${key}`)}</p>`;
        const names = failed.map(name => `<li>${escapeHTML(name)}</li>`).join('');

        await foundry.applications.api.DialogV2.wait({
            window: { title: 'SR5.MIGRATION.IncompleteTitle' },
            position: { width: 500 },
            // One wrapper, so the dialog's gap between its children doesn't add to the paragraph margins.
            content:
                '<div>' +
                (failed.length > 0
                    ? `${paragraph('IncompleteDocuments')}<p><b>${game.i18n.format('SR5.MIGRATION.IncompleteCount', { count: failed.length })}</b></p><ul style="max-height: 300px; overflow: auto">${names}</ul>${paragraph('IncompleteEdit')}`
                    : '') +
                (saved ? '' : paragraph('IncompleteSave')) +
                paragraph('IncompleteDetails') +
                '</div>',
            buttons: [{ action: 'ok', label: 'SR5.MIGRATION.SuccessConfirm', default: true }],
        });
        this.progressbar?.remove();
    }

    /**
     * Migrate all documents in the game.
     */
    private static async updateAllMigratableDocuments() {
        const start = performance.now();
        const result = await this.updateWorldDocuments(game);
        if (!await this.finishMigration(result)) return this.showIncompleteMigration(result);

        await foundry.applications.api.DialogV2.wait({
            window: { title: 'SR5.MIGRATION.SuccessHeader' },
            content: `
                <h2 style="color: red; text-align: center">${game.i18n.localize('SR5.MIGRATION.SuccessHeader')}</h2>
                <p style="text-align: center">${game.i18n.format('SR5.MIGRATION.Duration', { duration: this.formatElapsedTime(performance.now() - start) })}</p>
            `,
            buttons: [
                {
                    action: 'ok',
                    label: 'SR5.MIGRATION.SuccessConfirm',
                    default: true,
                    callback: () => {
                        this.progressbar?.remove();
                        ui.notifications.info(game.i18n.localize('SR5.MIGRATION.Migrated'));
                    },
                },
            ],
        });
    }

    /**
     * compare two version numbers
     * @return 1 if v1 > v2, -1 if v1 < v2, 0 if equal
     */
    public static compareVersion(v1: string | null, v2: string | null): number {
        v1 ??= '0.0.0'; v2 ??= '0.0.0';
        const s1 = v1.split('.').map(Number);
        const s2 = v2.split('.').map(Number);
        const length = Math.max(s1.length, s2.length);

        for (let i = 0; i < length; i++) {
            const n1 = s1[i] ?? 0;
            const n2 = s2[i] ?? 0;
            if (n1 > n2) return 1;
            if (n1 < n2) return -1;
        }

        return 0;
    }
}
