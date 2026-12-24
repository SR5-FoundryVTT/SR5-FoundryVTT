import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { RiggerTestFactory } from './RiggerTestFactory';

export const shadowrunAutosofts = (context: QuenchBatchContext) => {
    const { describe, it, after } = context;
    const assert: Chai.AssertStatic = context.assert;
    const factory = new RiggerTestFactory();

    after(async () => { await factory.destroy(); });

    /** Render the sheet of an item and hand its element to the check. */
    const withSheet = async (item: Item.Implementation, check: (element: HTMLElement) => void | Promise<void>) => {
        const sheet = item.sheet as foundry.applications.api.ApplicationV2;
        await sheet.render({ force: true });
        try {
            await check(sheet.element);
        } finally {
            await sheet.close();
        }
    };

    describe('Autosoft item sheet', () => {
        it('offers the skill an autosoft stands in for', async () => {
            const drone = await factory.createDrone();
            const autosoft = await factory.createAutosoft(drone, 'targeting', { skill: 'automatics' });

            await withSheet(autosoft, element => {
                const select = element.querySelector<HTMLSelectElement>('select[name="system.skill"]');
                assert.equal(select?.value, 'automatics');
            });
        });
    });
};
