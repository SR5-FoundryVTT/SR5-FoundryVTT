import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { SR5TestFactory } from 'src/unittests/utils';
import { FLAGS, SYSTEM_NAME } from '@/module/constants';
import { WeaponModParser } from '@/module/apps/itemImport/parser/mod/WeaponModParser';

export const recoilAccessoriesTesting = (context: QuenchBatchContext) => {
    const { describe, it, after } = context;
    const assert: Chai.AssertStatic = context.assert;
    const factory = new SR5TestFactory();

    after(async () => { await factory.destroy(); });

    const xml = (data: Record<string, unknown>) => Object.fromEntries(Object.entries(data).map(([key, value]) =>
        [key, typeof value === 'string' ? { _TEXT: value } : value])) as any;

    describe('Recoil accessories', () => {
        const totalOf = async (restrict: boolean) => {
            const original = game.settings.get(SYSTEM_NAME, FLAGS.RestrictRecoilAccessories);
            const settings = game.settings as any;
            const get = settings.get;
            // Only pretend, as changing the setting of the world would affect everyone in it.
            settings.get = function (namespace: string, key: string, ...args: unknown[]) {
                return key === FLAGS.RestrictRecoilAccessories ? restrict : get.call(this, namespace, key, ...args);
            };
            try {
                const mod = (name: string, rc: number, rc_group: number) => ({
                    _id: foundry.utils.randomID(), name, type: 'modification', system: { type: 'weapon', technology: { equipped: true }, mod_weapon: { rc, rc_group } },
                });
                const weapon = await factory.createItem({
                    name: 'Test', type: 'weapon', system: { category: 'range', range: { rc: { base: 1 } } },
                    flags: { shadowrun5e: { embeddedItems: [mod('Foregrip', 1, 1), mod('Bipod', 2, 1), mod('Stock', 1, 2), mod('Gas-Vent', 3, 0)] } },
                } as any);
                return (weapon.system as any).range.rc.value;
            } finally {
                settings.get = get;
                assert.equal(game.settings.get(SYSTEM_NAME, FLAGS.RestrictRecoilAccessories), original);
            }
        };

        it('adds all of them without the setting', async () => { assert.equal(await totalOf(false), 8); });
        it('counts the best of each group with the setting', async () => { assert.equal(await totalOf(true), 7); });

        it('reads the group from Chummer', () => {
            const group = (data: object) => (new WeaponModParser() as any).getSystem(xml({ name: 'Bipod', rc: '2', ...data })).mod_weapon.rc_group;
            assert.equal(group({ rcgroup: '1' }), 1);
            assert.equal(group({}), 0);
        });
    });
};
