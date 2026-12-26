import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { getBlastCircleLayout, getBlastDamageAtDistance } from '../module/regions/BlastTemplate';
import { getWeaponRangeCircleLayout } from '../module/regions/WeaponRangeOverlay';
import { hasValidWeaponRanges } from '../module/tests/flows/WeaponRangeOverlayFlow';
import { RangesTemplateType } from '../module/types/template/Weapon';
import { BlastTemplateFlow } from '../module/tests/flows/BlastTemplateFlow';
import { WeaponRangeOverlay } from '../module/regions/WeaponRangeOverlay';
import { ShotgunTemplateFlow } from '../module/tests/flows/ShotgunTemplateFlow';
import { SuppressiveFireTemplateFlow } from '../module/tests/flows/SuppressiveFireTemplateFlow';
import { Helpers } from '../module/helpers';

export const regionsTesting = (context: QuenchBatchContext) => {
    const { describe, it } = context;
    const assert: Chai.AssertStatic = context.assert;

    describe('Weapon range template layout', () => {
        const ranges: RangesTemplateType = {
            short: { label: 'Short', distance: 5, modifier: 0 },
            medium: { label: 'Medium', distance: 10, modifier: -1 },
            long: { label: 'Long', distance: 20, modifier: -3 },
            extreme: { label: 'Extreme', distance: 40, modifier: -6 },
        };

        it('places each weapon range and modifier at cardinal positions', () => {
            const layout = getWeaponRangeCircleLayout(ranges, 10);

            assert.deepEqual(layout.map(circle => circle.radius), [50, 100, 200, 400]);
            assert.deepEqual(layout.map(circle => circle.borderLabel), [
                'Short: 5 m',
                'Medium: 10 m',
                'Long: 20 m',
                'Extreme: 40 m',
            ]);
            assert.deepEqual(layout.map(circle => circle.modifierLabel), ['0', '-1', '-3', '-6']);
            assert.deepEqual(layout.map(circle => circle.borderPositions.length), [4, 4, 4, 4]);
            assert.deepEqual(layout.map(circle => circle.modifierPositions.length), [4, 4, 4, 4]);
            assert.deepEqual(layout[0].borderPositions, [
                { x: 0, y: -50 },
                { x: 50, y: 0 },
                { x: -50, y: 0 },
                { x: 0, y: 50 },
            ]);
            assert.deepEqual(layout[0].modifierPositions, [
                { x: 0, y: -25 },
                { x: 25, y: 0 },
                { x: -25, y: 0 },
                { x: 0, y: 25 },
            ]);
        });

        it('accepts ascending, non-zero weapon ranges only', () => {
            assert.isTrue(hasValidWeaponRanges(ranges));
            assert.isFalse(hasValidWeaponRanges({
                ...ranges,
                long: { ...ranges.long, distance: 8 },
            }));
            assert.isFalse(hasValidWeaponRanges({
                ...ranges,
                extreme: { ...ranges.extreme, distance: 0 },
            }));
        });
    });

    describe('Blast template layout', () => {
        it('shows each positive damage band through the effective radius', () => {
            const layout = getBlastCircleLayout({
                radius: 8,
                dropoff: -2,
                damageValue: 16,
                damageType: 'P',
            }, 10);

            assert.deepEqual(layout.map(circle => circle.distance), [1, 2, 3, 4, 5, 6, 7, 8]);
            assert.deepEqual(layout.map(circle => circle.radius), [10, 20, 30, 40, 50, 60, 70, 80]);
        });

        it('uses the item falloff and caps bands at the template radius', () => {
            const layout = getBlastCircleLayout({
                radius: 3,
                dropoff: -3,
                damageValue: 20,
            }, 10);

            assert.deepEqual(layout.map(circle => circle.radius), [10, 20, 30]);
        });

        it('does not create damage bands for zero dropoff or zero damage', () => {
            assert.deepEqual(getBlastCircleLayout({ radius: 10, dropoff: 0, damageValue: 16 }, 10), []);
            assert.deepEqual(getBlastCircleLayout({ radius: 10, dropoff: -2, damageValue: 0 }, 10), []);
        });

        it('calculates the damage received by a token at a measured distance', () => {
            const blast = { radius: 8, dropoff: -2, damageValue: 16 };

            assert.strictEqual(getBlastDamageAtDistance(blast, 0), 16);
            assert.strictEqual(getBlastDamageAtDistance(blast, 2), 12);
            assert.strictEqual(getBlastDamageAtDistance(blast, 2.9), 12);
            assert.strictEqual(getBlastDamageAtDistance(blast, 7.9), 2);
            assert.isUndefined(getBlastDamageAtDistance(blast, 8));
            assert.isUndefined(getBlastDamageAtDistance(blast, 9));
        });
    });

    type PlacementOptions = Parameters<NonNullable<typeof canvas.regions>['placeRegion']>[1];

    /** Record what a flow asks Foundry to place, without placing it. */
    const recordPlacement = async (place: () => unknown) => {
        const regions = canvas.regions as any;
        let shape: any;
        let options: any;
        regions.placeRegion = (data: any, placementOptions: PlacementOptions) => {
            shape = data.shapes[0];
            options = placementOptions;
            return Promise.resolve(null);
        };
        try {
            await place();
        } finally {
            delete regions.placeRegion;
        }
        return { shape, options };
    };

    const blastHost = () => ({
        actor: undefined,
        item: { hasBlastTemplate: true, getBlastData: () => ({ radius: 10, dropoff: -2 }) },
        data: { targetUuids: [] as string[], targetActorsUuid: [] as string[] },
        targets: [] as TokenDocument[],
    });

    describe('Areas on a map in feet', () => {
        /** Pixels of a length in meters, when a grid unit is a foot. */
        const pixels = (meters: number) => meters / 0.3048 * canvas.dimensions!.distancePixels;
        const event = { preventDefault: () => undefined, stopPropagation: () => undefined } as unknown as JQuery.Event;
        const token = { x: 0, y: 0, width: 1, height: 1 } as TokenDocument;
        const ranges: RangesTemplateType = {
            short: { label: 'Short', distance: 5, modifier: 0 },
            medium: { label: 'Medium', distance: 10, modifier: -1 },
            long: { label: 'Long', distance: 20, modifier: -3 },
            extreme: { label: 'Extreme', distance: 40, modifier: -6 },
        };

        /** Run a callback while the viewed scene is measured in feet. */
        const inFeet = async (callback: () => unknown) => {
            const grid = canvas.grid as { units: string };
            const { units } = grid;
            grid.units = 'ft';
            try {
                await callback();
            } finally {
                grid.units = units;
            }
        };

        it('gives a blast its radius in meters', async function () {
            if (!canvas.ready) { this.skip(); return; }
            await inFeet(async () => {
                const flow = new BlastTemplateFlow(blastHost() as any);
                const { shape } = await recordPlacement(async () => flow.drawChatPreview());
                assert.approximately(shape.radius, pixels(10), 0.01);
            });
        });

        it('gives a shotgun its range and spread in meters', async function () {
            if (!canvas.ready) { this.skip(); return; }
            await inFeet(async () => {
                const flow = new ShotgunTemplateFlow({ actor: { getToken: () => token }, data: { ranges, shotgunChoke: 'medium' } });
                const { shape } = await recordPlacement(async () => flow.showPreview(event, ranges, 'medium'));
                assert.approximately(shape.length, pixels(5), 0.01);
                assert.approximately(shape.width, pixels(2), 0.01);
            });
        });

        it('gives suppressive fire its width in meters', async function () {
            if (!canvas.ready) { this.skip(); return; }
            await inFeet(async () => {
                const flow = new SuppressiveFireTemplateFlow({
                    actor: { getToken: () => token },
                    data: { fireMode: { suppression: true } as any, suppressiveFireWidth: 10 },
                });
                const { options } = await recordPlacement(async () => flow.showPreview(event, 10));

                let cone: any;
                const size = canvas.grid!.size;
                options.onMove({ position: { x: pixels(20) + size / 2, y: size / 2 }, shape: { updateSource: (data: any) => { cone = data; } } });
                assert.approximately(cone.radius, pixels(20), 0.01);
                assert.approximately(cone.angle, 2 * Math.atan(5 / 20) * 180 / Math.PI, 0.01);
            });
        });

        it('draws and labels weapon ranges in meters', async function () {
            if (!canvas.ready) { this.skip(); return; }
            await inFeet(() => {
                const overlay = new WeaponRangeOverlay(ranges);
                try {
                    overlay.drawAt({ x: 0, y: 0 });
                    const labels = overlay.children.filter((child): child is foundry.canvas.containers.PreciseText => 'text' in child);
                    const short = labels.filter(({ text }) => text.startsWith('Short'));
                    assert.deepEqual(short.map(({ text }) => text), Array(4).fill('Short: 5 m'));
                    assert.approximately(Math.max(...short.map(({ position }) => position.x)), pixels(5), 0.01);
                } finally {
                    overlay.remove();
                }
            });
        });
    });

    describe('Targets picked with a blast preview', () => {
        it('are all kept when more are picked with Shift', async function () {
            if (!canvas.ready) { this.skip(); return; }
            const tokens = canvas.tokens as any;
            const createToken = (id: string, x: number) => ({
                id,
                visible: true,
                renderable: true,
                y: 0,
                center: { x: x + 50, y: 50 },
                bounds: new PIXI.Rectangle(x, 0, 100, 100),
                document: { id, uuid: `Scene.x.Token.${id}`, actor: { uuid: `Actor.${id}` } },
            });
            const placeables = [createToken('a', 0), createToken('b', 100), createToken('c', 200)];
            let targeted: typeof placeables = [];
            const getUserTargets = Helpers.getUserTargets;
            Helpers.getUserTargets = () => targeted as any;
            Object.defineProperty(tokens, 'placeables', { value: placeables, configurable: true });
            tokens.setTargets = (ids: string[], { mode }: { mode: string }) => {
                const picked = placeables.filter(({ id }) => ids.includes(id));
                targeted = mode === 'replace' ? picked : [...targeted.filter(({ id }) => !ids.includes(id)), ...picked];
            };

            try {
                const host = blastHost();
                const flow = new BlastTemplateFlow(host as any);
                const dialog = { render: () => Promise.resolve(), applyFormData: () => undefined };
                const click = { preventDefault: () => undefined, stopPropagation: () => undefined };
                const { options } = await recordPlacement(() => flow.showPreview(click as any, dialog as any));
                const pick = (x: number, shiftKey: boolean) => options.preConfirm({
                    event: { shiftKey, getLocalPosition: () => ({ x, y: 50 }) },
                    shape: { updateSource: () => undefined },
                });

                pick(50, false);
                assert.deepEqual(host.data.targetUuids, ['Scene.x.Token.a']);

                pick(150, true);
                pick(250, true);
                assert.deepEqual(host.data.targetUuids, ['Scene.x.Token.a', 'Scene.x.Token.b', 'Scene.x.Token.c']);
                assert.deepEqual(host.data.targetActorsUuid, ['Actor.a', 'Actor.b', 'Actor.c']);
                assert.lengthOf(host.targets, 3);

                pick(150, false);
                assert.deepEqual(host.data.targetUuids, ['Scene.x.Token.b']);
            } finally {
                Helpers.getUserTargets = getUserTargets;
                delete tokens.placeables;
                delete tokens.setTargets;
            }
        });
    });
};
