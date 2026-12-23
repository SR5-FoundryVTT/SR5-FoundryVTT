import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { DataImporter } from '../module/apps/itemImport/importer/DataImporter';

export const itemImportTesting = (context: QuenchBatchContext) => {
    const { describe, it, before, after } = context;
    const assert: Chai.AssertStatic = context.assert;

    describe('Writing parsed documents to a compendium', () => {
        const packName = 'sr5-item-import-test';
        let pack: CompendiumCollection<'Item'>;

        before(async () => {
            pack = await foundry.documents.collections.CompendiumCollection.createCompendium({
                type: 'Item', name: packName, label: 'Item import test',
            }) as CompendiumCollection<'Item'>;
        });

        after(async () => {
            await game.packs.get(`world.${packName}`)?.deleteCompendium();
        });

        const item = (id: string, name: string) => ({ _id: id, name, type: 'equipment' }) as Item.CreateData;

        it('writes items into a pack that already holds them', async () => {
            await DataImporter.writeToPack(pack, [item('importTestId0001', 'First'), item('importTestId0002', 'Second')]);
            await DataImporter.writeToPack(pack, [item('importTestId0001', 'First, renamed'), item('importTestId0003', 'Third')]);

            const names = (await pack.getDocuments()).map(doc => doc.name).sort();
            assert.deepEqual(names, ['First, renamed', 'Second', 'Third']);
        });
    });
};
