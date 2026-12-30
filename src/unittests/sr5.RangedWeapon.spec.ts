import { SR5TestFactory } from './utils';
import { SR5Item } from '../module/item/SR5Item';
import { Helpers } from '../module/helpers';
import { TestCreator } from '../module/tests/TestCreator';
import { RangedAttackTest } from '../module/tests/RangedAttackTest';
import { QuenchBatchContext } from '@ethaks/fvtt-quench';

/**
 * Unit tests around rules for ranged weapons.
 * 
 * Recoil, firemode and so forth.
 * @param context 
 */
export const shadowrunSR5RangedWeaponRules = (context: QuenchBatchContext) => {
    const factory = new SR5TestFactory();
    const { describe, it, after } = context;
    const assert: Chai.AssertStatic = context.assert;

    after(async function () {
        // Deleting the actors and items of this batch takes longer than a single test.
        this.timeout(30000);
        await factory.destroy();
    });


    const getWeaponWithEquippedAmmo = async (weaponAmmo: number, weaponAmmoMax: number, ammoQuantity: number) => {
        const actor = await factory.createActor({ type: 'character', system: { attributes: { agility: { base: 3 } } } });
        const items = await actor.createEmbeddedDocuments('Item', [{type: 'weapon', name: 'weapon', system: {category: 'range', ammo: {current: {value: weaponAmmo, max: weaponAmmoMax}}}}]);
        const item = items[0] as SR5Item<'weapon'>;

        const ammoItem = await factory.createItem({type: 'ammo', system: {technology: {quantity: ammoQuantity, equipped: true}}});
        await item.createNestedItem(ammoItem.toObject());

        return item;
    };

    describe('Distance between tokens', () => {
        /** Measure from a token on the first square to another one. */
        const measure = (grid: { distance: number, units: string }, target: { x: number, y?: number, width?: number, height?: number }) => {
            const token = { y: 0, width: 1, height: 1 };
            const scene = new CONFIG.Scene.documentClass({
                name: '#QUENCH',
                grid: { type: CONST.GRID_TYPES.SQUARE, size: 100, ...grid },
                tokens: [{ ...token, x: 0 }, { ...token, ...target }],
            });
            const [origin, destination] = scene.tokens.contents;
            return Helpers.measureTokenDistance(origin, destination);
        };

        it('is measured to the center of a large token', () => {
            assert.strictEqual(measure({ distance: 1, units: 'm' }, { x: 1000 }), 10);
            assert.strictEqual(measure({ distance: 1, units: 'm' }, { x: 1000, y: -200, width: 5, height: 5 }), 12);
        });

        it('is in meters on maps in feet and kilometers', () => {
            assert.strictEqual(measure({ distance: 5, units: 'ft' }, { x: 1000 }), 15);
            assert.strictEqual(measure({ distance: 0.1, units: 'km' }, { x: 200 }), 200);
            assert.strictEqual(measure({ distance: 0.1, units: 'KM' }, { x: 2300 }), 2300);
        });

        it('reads a missing or unknown unit as meters', () => {
            assert.strictEqual(measure({ distance: 2, units: '' }, { x: 1000 }), 20);
            assert.strictEqual(measure({ distance: 2, units: 'squares' }, { x: 1000 }), 20);
        });
    });

    describe('Recoil of heavy weapons', () => {
        /** The modifier for firing five rounds with 2 points of recoil compensation. */
        const recoilModifier = async (subcategory: string, skill: string) => {
            const actor = await factory.createActor({ type: 'character', system: { attributes: { strength: { base: 1 } } } });
            const [weapon] = await actor.createEmbeddedDocuments('Item', [{
                type: 'weapon',
                name: '#QUENCH',
                system: { category: 'range', subcategory, action: { skill, attribute: 'agility' }, ammo: { current: { value: 50, max: 50 } } },
            }]);
            const test = await TestCreator.fromItem(weapon, actor, { showDialog: false, showMessage: false }) as RangedAttackTest;
            test.data.fireMode = { ...test.data.fireMode, value: 5, recoil: true };
            return actor.getSituationModifiers().getTotalFor('recoil', { reapply: true, test });
        };

        it('doubles the uncompensated part, whatever skill fires them', async () => {
            assert.strictEqual(await recoilModifier('heavy machine guns', 'heavy_weapons'), -6);
            assert.strictEqual(await recoilModifier('light machine guns', 'gunnery'), -6);
            assert.strictEqual(await recoilModifier('assault cannons', 'heavy_weapons'), -6);
        });

        it('leaves other weapons at a single modifier', async () => {
            assert.strictEqual(await recoilModifier('assault rifles', 'automatics'), -3);
            assert.strictEqual(await recoilModifier('assault rifles', 'gunnery'), -3);
            assert.strictEqual(await recoilModifier('laser weapons', 'heavy_weapons'), -3);
        });

        it('goes by the skill for a weapon without a subcategory', async () => {
            assert.strictEqual(await recoilModifier('', 'heavy_weapons'), -6);
            assert.strictEqual(await recoilModifier('', 'automatics'), -3);
        });
    });

    describe('Handle recoil, recoil compensation and recoil modifier', () => {
        it('Item recoil compensation', async () => {
            const weapon = await factory.createItem({type: 'weapon', system: {category: 'range' }});
            const modification = await factory.createItem({type: 'modification', system: {type: 'weapon', mod_weapon: {rc: 2}, technology: {equipped: true}}});
            await weapon.createNestedItem(modification.toObject());

            assert.strictEqual(weapon.system.range.rc.value, 2);
        });

        it('Reload weapon causes reduction in available clips', async () => {
            const actor = await factory.createActor({type: 'character'});
            const items = await actor.createEmbeddedDocuments('Item', [{type: 'weapon', name: 'weapon', system: {category: 'range', ammo: {current: {value: 0, max: 30}, spare_clips: {value: 1, max: 1}}}}]);
            const item = items[0] as SR5Item<'weapon'>;
            assert.strictEqual(item.system.ammo.spare_clips.value, 1);
            await item.reloadAmmo(false);
            assert.strictEqual(item.system.ammo.spare_clips.value, 0);
        });

        it('Reloads weapon fully when no ammo is used', async () => {
            const actor = await factory.createActor({type: 'character'});
            const items = await actor.createEmbeddedDocuments('Item', [{type: 'weapon', name: 'weapon', system: {category: 'range', ammo: {current: {value: 0, max: 30}}}}]);
            const item = items[0] as SR5Item<'weapon'>;

            assert.strictEqual(item.system.ammo.current.value, 0);
            await item.reloadAmmo(true);
            assert.strictEqual(item.system.ammo.current.value, item.system.ammo.current.max);
        });

        it('Reloads weapon fully when ammo is equipped and reduced ammo', async () => {
            // Set current bullets to partial value.
            const item = await getWeaponWithEquippedAmmo(15, 30, 30);

            const ammo = item.getEquippedAmmo()!;
            assert.strictEqual(item.system.ammo.current.value, 15);
            assert.strictEqual(ammo.system.technology?.quantity, 30);
            await item.reloadAmmo(true);
            assert.strictEqual(item.system.ammo.current.value, item.system.ammo.current.max);
            assert.strictEqual(ammo.system.technology?.quantity, 15);
        });

        it('Does not reload when equipped ammo has no bullets left', async () => {
            // Set current bullets to partial value.
            const item = await getWeaponWithEquippedAmmo(15, 30, 0);

            const ammo = item.getEquippedAmmo()!;
            assert.strictEqual(item.system.ammo.current.value, 15);
            assert.strictEqual(ammo.system.technology?.quantity, 0);
            await item.reloadAmmo(true);
            assert.strictEqual(item.system.ammo.current.value, 15);
            assert.strictEqual(ammo.system.technology?.quantity, 0);
        });

        it('Does full reload when equipped ammo has some bullets left', async () => {
            // Set current bullets to partial value.
            const item = await getWeaponWithEquippedAmmo(15, 30, 10);

            const ammo = item.getEquippedAmmo()!;
            assert.strictEqual(item.system.ammo.current.value, 15);
            assert.strictEqual(ammo.system.technology?.quantity, 10);
            await item.reloadAmmo(false);
            assert.strictEqual(item.system.ammo.current.value, 25);
            assert.strictEqual(ammo.system.technology?.quantity, 0);
        });

        it('Does partially reload when equipped ammo has some bullets left', async () => {
            // Set current bullets to partial value.
            const item = await getWeaponWithEquippedAmmo(15, 30, 10);

            const ammo = item.getEquippedAmmo()!;
            assert.strictEqual(item.system.ammo.current.value, 15);
            assert.strictEqual(ammo.system.technology?.quantity, 10);
            await item.reloadAmmo(true);
            assert.strictEqual(item.system.ammo.current.value, 25);
            assert.strictEqual(ammo.system.technology?.quantity, 0);
        });

        it('Does partially reload on break action clip type', async () => {
            // Set current bullets to partial value.
            const item = await getWeaponWithEquippedAmmo(15, 30, 10);

            const ammo = item.getEquippedAmmo()!;
            assert.strictEqual(item.system.ammo.current.value, 15);
            assert.strictEqual(ammo.system.technology?.quantity, 10);
            item.system.ammo.clip_type = 'break_action';
            await item.reloadAmmo(true);
            assert.strictEqual(item.system.ammo.current.value, 17);
            assert.strictEqual(ammo.system.technology?.quantity, 8);
        });

        it('Does partially reload on cylinder clip type', async () => {
            // Set current bullets to partial value.
            const item = await getWeaponWithEquippedAmmo(15, 30, 10);

            const ammo = item.getEquippedAmmo()!;
            assert.strictEqual(item.system.ammo.current.value, 15);
            assert.strictEqual(ammo.system.technology?.quantity, 10);
            item.system.ammo.clip_type = 'cylinder';
            await item.reloadAmmo(true);
            assert.strictEqual(item.system.ammo.current.value, 18);
            assert.strictEqual(ammo.system.technology?.quantity, 7);
        });

        it('Does partially reload on bow clip type', async () => {
            // Set current bullets to partial value.
            const item = await getWeaponWithEquippedAmmo(15, 30, 10);

            const ammo = item.getEquippedAmmo()!;
            assert.strictEqual(item.system.ammo.current.value, 15);
            assert.strictEqual(ammo.system.technology?.quantity, 10);
            item.system.ammo.clip_type = 'bow';
            await item.reloadAmmo(true);
            assert.strictEqual(item.system.ammo.current.value, 16);
            assert.strictEqual(ammo.system.technology?.quantity, 9);
        });
    });

    describe('Spare clips on reload', () => {
        const weaponWithSpareClip = async (current: number, clip_type: string) => {
            const actor = await factory.createActor({ type: 'character', system: { attributes: { agility: { base: 3 } } } });
            const [weapon] = await actor.createEmbeddedDocuments('Item', [{
                type: 'weapon', name: 'weapon',
                system: { category: 'range', ammo: { clip_type, current: { value: current, max: 6 }, spare_clips: { value: 1, max: 1 } } },
            }] as any) as SR5Item<'weapon'>[];
            return weapon;
        };

        it('adding single rounds uses none', async () => {
            const weapon = await weaponWithSpareClip(1, 'cylinder');
            await weapon.reloadAmmo(true);
            assert.strictEqual(weapon.system.ammo.current.value, 4);
            assert.strictEqual(weapon.system.ammo.spare_clips.value, 1);
        });

        it('reloading a full weapon uses none', async () => {
            const weapon = await weaponWithSpareClip(6, 'removable_clip');
            await weapon.reloadAmmo(false);
            assert.strictEqual(weapon.system.ammo.spare_clips.value, 1);
        });

        it('swapping the clip uses one, also from the partial reload button', async () => {
            const weapon = await weaponWithSpareClip(1, 'removable_clip');
            await weapon.reloadAmmo(true);
            assert.strictEqual(weapon.system.ammo.spare_clips.value, 0);
        });
    });
}
