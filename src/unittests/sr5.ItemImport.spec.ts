import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { DataImporter } from '../module/apps/itemImport/importer/DataImporter';
import { DeviceParser } from '../module/apps/itemImport/parser/gear/DeviceParser';

const text = (value: string) => ({ _TEXT: value });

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

    describe('Device Rating of bulk imported devices', () => {
        const parser = new DeviceParser([]) as any;
        const technologyFor = (json: Record<string, unknown>) => {
            const system = parser.getBaseSystem();
            parser.setTechnology(system.technology, { avail: text('8'), cost: text('1000'), ...json }, {});
            return system.technology;
        };

        it('reads the Device Rating from Chummer instead of the 0 in <rating>', () => {
            const technology = technologyFor({ rating: text('0'), devicerating: text('4') });
            assert.strictEqual(technology.rating, 4);
        });

        it('keeps the rating of a device Chummer lists without a Device Rating', () => {
            const technology = technologyFor({ rating: text('0') });
            assert.strictEqual(technology.rating, 0);
        });
    });
};
