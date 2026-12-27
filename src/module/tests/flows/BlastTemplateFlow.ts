import { TestDialogLike, TestDialogListener } from '../../apps/dialogs/TestDialog';
import { SR5Actor } from '../../actor/SR5Actor';
import { Helpers } from '../../helpers';
import { SR5Item } from '../../item/SR5Item';
import { getBlastCircleLayout, getBlastDamageAtDistance, BlastTemplateData } from '../../regions/BlastTemplate';
import { getScatterDirectionAngle, getScatterLaunchAngle, SCATTER_DIRECTIONS } from '../../rules/ScatterRules';
import { TestCreator } from '../TestCreator';
import type { SuccessTest } from '../SuccessTest';
import { onEscapeKeyWhilePending } from '../../utils/dom';

const BLAST_FILL_COLORS = [0xcc3333, 0xd9b300, 0x33aa33] as const;
const BLAST_FILL_ALPHA = 0.2;
const DEFAULT_BORDER_COLOR = 0x000000;
const SCATTER_ARROW_COLOR = 0xffffff;
const SCATTER_ARROW_LENGTH = 1.5;
const SCATTER_ARROWHEAD_ANGLE = Math.PI / 8;
const SCATTER_ARROWHEAD_LENGTH = 10;
// Directions 2 and 12 share the same bearing; nudge their labels apart so they stay legible.
const SCATTER_LABEL_OVERLAP_OFFSET = 10;

type Point = { x: number, y: number };
type RegionShapeData = { x?: number, y?: number, [key: string]: unknown };
type RegionPlacementEvent = PIXI.FederatedPointerEvent & {
    getLocalPosition: (displayObject: PIXI.DisplayObject) => Point
};

type RegionCreateEmbeddedDocuments = (
    embeddedName: 'Region',
    data: object[],
    options: {controlObject: boolean}
) => Promise<foundry.documents.RegionDocument[]>;

interface BlastTemplateFlowHost {
    actor: SR5Actor | undefined
    item: SR5Item | undefined
    data: {
        targetUuids: string[]
        targetActorsUuid: string[]
        damage?: { value: number, type?: { value: string } }
    }
    targets: (SR5Actor | SR5Item | TokenDocument)[]
}

interface BlastTemplateFlowOptions {
    getBlastData?: () => { radius: number, dropoff: number } | undefined
    prepareTargetData?: () => void
    /** Whether the test can scatter on a failed roll (SR5#182), used to preview scatter direction arrows. */
    canScatter?: () => boolean
}

type TestWithBlastTemplateFlow = SuccessTest & BlastTemplateFlowHost & {
    blastTemplateFlow?: BlastTemplateFlow
    populateDocuments: () => Promise<void>
};

type BlastTemplatePlacementCallback = (test: SuccessTest) => void | Promise<void>;

/**
 * Handles item area-template previews for tests that opt into this behavior.
 */
export class BlastTemplateFlow {
    #placement?: Promise<foundry.documents.RegionDocument | null>;
    #selectedRegion?: foundry.documents.RegionDocument;
    #overlay?: PIXI.Container;
    #graphics?: PIXI.Graphics;
    #blastTokenDamageLabels: foundry.canvas.containers.PreciseText[] = [];
    #scatterDirectionLabels: foundry.canvas.containers.PreciseText[] = [];
    #center: Point = {x: 0, y: 0};
    #blastData?: BlastTemplateData;
    #placedRegion?: foundry.documents.RegionDocument;
    #placedRegionOrigin?: Point;

    constructor(
        private readonly test: BlastTemplateFlowHost,
        private readonly options: BlastTemplateFlowOptions = {}
    ) { }

    get canPlace(): boolean {
        return this.test.item?.hasBlastTemplate ?? false;
    }

    /**
     * Whether this template preview should show scatter direction arrows (SR5#182).
     */
    get canScatter(): boolean {
        return this.options.canScatter?.() ?? false;
    }

    get placedRegion(): foundry.documents.RegionDocument | undefined {
        return this.#placedRegion;
    }

    get placedRegionOrigin(): Point | undefined {
        return this.#placedRegionOrigin;
    }

    async movePlacedRegion(offset: Point): Promise<void> {
        const region = this.#placedRegion;
        const origin = this.#placedRegionOrigin;
        if (!region || !origin) return;

        const regionData = region.toObject() as { shapes?: RegionShapeData[] };
        const shapes = regionData.shapes;
        if (!shapes?.length) return;

        const [shape, ...remainingShapes] = shapes;
        const updateData = {
            shapes: [{
                ...shape,
                x: origin.x + offset.x,
                y: origin.y + offset.y,
            }, ...remainingShapes],
        } as unknown as Parameters<typeof region.update>[0];
        await region.update(updateData);
    }

    dialogListeners(): TestDialogListener[] {
        return [{
            query: '#show-blast-template',
            on: 'click',
            callback: this.showPreview.bind(this)
        }];
    }

    showPreview(event: JQuery.Event, dialog: TestDialogLike) {
        event.preventDefault();
        event.stopPropagation();

        if (this.#placement || this.#selectedRegion) {
            void this.cancelPreview();
            return;
        }

        dialog.applyFormData?.();
        if (!this.test.item || !this.canPlace) return;

        void this.#startPreview(false, dialog);
    }

    /** Test against all tokens the user has targeted on the canvas. */
    private selectUserTargets(dialog: TestDialogLike) {
        const tokens = Helpers.getUserTargets().map(({ document }) => document);

        this.test.data.targetUuids = tokens.flatMap(({ uuid }) => uuid ?? []);
        this.test.data.targetActorsUuid = tokens.flatMap(({ actor }) => actor?.uuid ?? []);
        this.test.targets = tokens;
        this.options.prepareTargetData?.();
        void dialog.render({force: true});
    }

    private clearPreviewState() {
        this.#overlay?.destroy({children: true});
        this.#overlay = undefined;
        this.#graphics = undefined;
        this.#blastTokenDamageLabels = [];
        this.#scatterDirectionLabels = [];
        this.#selectedRegion?.object?.destroy({children: true});
        this.#selectedRegion = undefined;
    }

    async cancelPreview() {
        if (this.#placement) {
            const placement = this.#placement;
            this.#placement = undefined;
            canvas.regions._cancelPlacement();
            await placement;
        }
        this.clearPreviewState();
    }

    async finalizePreview() {
        if (!this.#selectedRegion) {
            await this.cancelPreview();
            return;
        }

        const region = this.#selectedRegion;
        const scene = canvas.scene;
        if (scene) {
            const createEmbeddedDocuments = scene.createEmbeddedDocuments.bind(scene) as unknown as RegionCreateEmbeddedDocuments;
            const [placedRegion] = await createEmbeddedDocuments('Region', [region.toObject()], {controlObject: true});
            if (placedRegion) this.#rememberPlacedRegion(placedRegion);
        }
        this.clearPreviewState();
    }

    async drawChatPreview(): Promise<foundry.documents.RegionDocument | undefined> {
        if (!this.test.item || !this.canPlace) return;
        if (this.#placement || this.#selectedRegion) {
            await this.cancelPreview();
            return;
        }

        return (await this.#startPreview(true)) ?? undefined;
    }

    static async drawChatPreviewFromMessage(event: Event | JQuery.ClickEvent): Promise<SuccessTest | undefined> {
        event.preventDefault();
        event.stopPropagation();

        const element = $(event.currentTarget as HTMLElement);
        const card = element.closest<HTMLElement>('.chat-message');
        const messageId = card[0]?.dataset.messageId;
        if (!messageId) return;
        const test = await TestCreator.fromMessage(messageId) as TestWithBlastTemplateFlow | undefined;
        if (!test) return;

        await test.populateDocuments();
        const blastTemplateFlow = test.blastTemplateFlow;
        if (!blastTemplateFlow) return;

        const placedRegion = await blastTemplateFlow.drawChatPreview();
        return placedRegion ? test : undefined;
    }

    static chatMessageListeners(html: HTMLElement | JQuery, onPlaced?: BlastTemplatePlacementCallback) {
        $(html).find('.place-template').on('click', async event => {
            const test = await this.drawChatPreviewFromMessage(event);
            if (test) await onPlaced?.(test);
        });
    }

    get blastData() {
        return this.options.getBlastData?.() ?? this.test.item?.getBlastData();
    }

    get previewData(): BlastTemplateData | undefined {
        const blast = this.blastData;
        if (!blast) return undefined;

        return {
            ...blast,
            damageValue: this.test.data.damage?.value,
            damageType: this.test.data.damage?.type?.value,
        };
    }

    #startPreview(persistOnConfirm: boolean, dialog?: TestDialogLike): Promise<foundry.documents.RegionDocument | null> | undefined {
        if (!canvas.ready || !canvas.regions || !canvas.grid || !canvas.dimensions) return;

        const blast = this.previewData;
        this.#blastData = blast;
        this.#center = {x: 0, y: 0};

        const placement = canvas.regions.placeRegion({
            name: game.i18n.localize('SR5.PlaceTemplate'),
            color: game.user?.color?.toString() ?? '#ffffff',
            shapes: [{
                type: 'circle',
                x: 0,
                y: 0,
                radius: (blast?.radius || 1) * Helpers.getPixelsPerMeter(),
                gridBased: false,
            }],
            elevation: {bottom: null, top: null, topInclusive: null},
            levels: [],
            visibility: CONST.REGION_VISIBILITY.ALWAYS,
            restriction: {enabled: false, type: 'move', priority: 0},
            attachment: {token: null},
            highlightMode: 'coverage',
            displayMeasurements: true,
            behaviors: [],
            ownership: {[game.user.id]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER},
        }, {
            create: persistOnConfirm,
            allowRotation: false,
            // @ts-expect-error #TODO fvtt-types v14 PlacementOptions omits the internal _destroyPreview option.
            _destroyPreview: persistOnConfirm,
            onMove: ({position, shape}) => {
                this.#updateCircle(shape as foundry.data.CircleShapeData, position);
                return false;
            },
            preConfirm: persistOnConfirm ? undefined : ({event, shape}) => {
                const placementEvent = event as RegionPlacementEvent;
                this.#updateCircle(shape as foundry.data.CircleShapeData, placementEvent.getLocalPosition(canvas.regions));
                const token = this.#getTokenAtPoint(placementEvent);
                if (token?.id) {
                    canvas.tokens?.setTargets([token.id], {mode: placementEvent.shiftKey ? 'acquire' : 'replace'});
                    this.selectUserTargets(dialog!);
                }
            },
        });

        this.#placement = placement.then(region => {
            this.#placement = undefined;
            if (persistOnConfirm && region) this.#rememberPlacedRegion(region);
            if (!persistOnConfirm && region) this.#selectedRegion = region;
            this.#overlay?.destroy({children: true});
            this.#overlay = undefined;
            this.#graphics = undefined;
            this.#blastTokenDamageLabels = [];
            this.#scatterDirectionLabels = [];
            return region;
        }).catch(error => {
            this.#placement = undefined;
            console.error('Blast Region placement failed', error);
            this.clearPreviewState();
            return null;
        });

        onEscapeKeyWhilePending(this.#placement, () => { void this.cancelPreview(); });

        this.#overlay = canvas.regions.preview!.addChild(new PIXI.Container());
        this.#graphics = this.#overlay.addChild(new PIXI.Graphics());
        this.#refreshBlastOverlay();

        return this.#placement;
    }

    #rememberPlacedRegion(region: foundry.documents.RegionDocument) {
        this.#placedRegion = region;
        const shape = region.toObject().shapes?.[0] as RegionShapeData | undefined;
        if (shape && typeof shape.x === 'number' && typeof shape.y === 'number') {
            this.#placedRegionOrigin = {x: shape.x, y: shape.y};
        }
    }

    #updateCircle(shape: foundry.data.CircleShapeData, position: Point) {
        const snapped = canvas.grid!.getSnappedPoint(position, {mode: CONST.GRID_SNAPPING_MODES.CENTER});
        shape.updateSource({x: snapped.x, y: snapped.y});
        this.#center = snapped;
        this.#refreshBlastOverlay();
    }

    #refreshBlastOverlay() {
        if (!this.#blastData || !this.#graphics || !this.#overlay || !canvas.dimensions) return;

        const scale = canvas.dimensions.uiScale;
        const layout = getBlastCircleLayout(this.#blastData, Helpers.getPixelsPerMeter());
        const graphics = this.#graphics.clear();
        this.#overlay.position.set(this.#center.x, this.#center.y);

        layout.forEach((circle, index) => {
            graphics.beginFill(BLAST_FILL_COLORS[index % BLAST_FILL_COLORS.length], BLAST_FILL_ALPHA)
                .drawCircle(0, 0, circle.radius);
            if (index > 0) {
                graphics.beginHole()
                    .drawCircle(0, 0, layout[index - 1].radius)
                    .endHole();
            }
            graphics.endFill();
            graphics.lineStyle(3 * scale, DEFAULT_BORDER_COLOR, 0.9).drawCircle(0, 0, circle.radius);
        });

        this.#refreshScatterArrows(graphics, scale);
        this.#refreshTokenDamageLabels(scale);
    }

    #refreshScatterArrows(graphics: PIXI.Graphics, scale: number) {
        for (const label of this.#scatterDirectionLabels) {
            this.#overlay?.removeChild(label);
            label.destroy();
        }
        this.#scatterDirectionLabels = [];

        if (!this.canScatter || !this.#blastData || !canvas.dimensions) return;

        const arrowLength = Helpers.getPixelsPerMeter() * SCATTER_ARROW_LENGTH;
        const source = this.test.actor?.getActiveTokens(true)[0];
        const launchAngle = getScatterLaunchAngle(this.#center, source?.center);

        graphics.lineStyle(2 * scale, SCATTER_ARROW_COLOR, 0.9);

        for (const direction of SCATTER_DIRECTIONS) {
            const angle = getScatterDirectionAngle(direction, launchAngle);
            const dx = Math.cos(angle);
            const dy = Math.sin(angle);
            const endX = dx * arrowLength;
            const endY = dy * arrowLength;

            graphics.moveTo(0, 0).lineTo(endX, endY);

            const headLength = SCATTER_ARROWHEAD_LENGTH * scale;
            const leftAngle = angle + Math.PI - SCATTER_ARROWHEAD_ANGLE;
            const rightAngle = angle + Math.PI + SCATTER_ARROWHEAD_ANGLE;
            graphics
                .moveTo(endX, endY)
                .lineTo(endX + (Math.cos(leftAngle) * headLength), endY + (Math.sin(leftAngle) * headLength))
                .moveTo(endX, endY)
                .lineTo(endX + (Math.cos(rightAngle) * headLength), endY + (Math.sin(rightAngle) * headLength));

            let labelX = endX + (dx * 14 * scale);
            let labelY = endY + (dy * 14 * scale);
            if (direction === 2 || direction === 12) {
                const side = direction === 2 ? -1 : 1;
                labelX += side * -dy * SCATTER_LABEL_OVERLAP_OFFSET * scale;
                labelY += side * dx * SCATTER_LABEL_OVERLAP_OFFSET * scale;
            }

            if (!this.#overlay) continue;
            const label = this.#overlay.addChild(this.#createBlastLabel());
            this.#refreshBlastLabel(label, `${direction}`, {x: labelX, y: labelY}, scale);
            this.#scatterDirectionLabels.push(label);
        }
    }

    #refreshTokenDamageLabels(scale: number) {
        for (const label of this.#blastTokenDamageLabels) {
            this.#overlay?.removeChild(label);
            label.destroy();
        }
        this.#blastTokenDamageLabels = [];

        if (!this.#blastData || this.#blastData.dropoff >= 0 || !this.#overlay) return;

        const metersPerUnit = Helpers.getMetersPerUnit(canvas.grid!.units);
        for (const token of canvas.tokens?.placeables ?? []) {
            if (!token.visible || !token.renderable) continue;

            // @ts-expect-error #TODO fvtt-types v14 BaseGrid.measurePath is typed with never instead of concrete grid waypoints.
            const distance = canvas.grid!.measurePath([
                this.#center,
                token.center,
            ], {}).distance;
            const damage = getBlastDamageAtDistance(this.#blastData, distance * metersPerUnit);
            if (damage === undefined) continue;

            const label = this.#overlay.addChild(this.#createBlastLabel());
            this.#refreshBlastLabel(label, `${damage}${this.#getDamageCode(this.#blastData.damageType)}`, {
                x: token.center.x - this.#center.x,
                y: token.y - this.#center.y - (24 / scale),
            }, scale);
            this.#blastTokenDamageLabels.push(label);
        }
    }

    #getTokenAtPoint(event: RegionPlacementEvent): TokenDocument | undefined {
        const tokens = canvas.tokens;
        if (!tokens) return;

        const point = event.getLocalPosition(tokens);
        const token = tokens.placeables.find(candidate => {
            if (!candidate.visible || !candidate.renderable) return false;
            return candidate.bounds.contains(point.x, point.y);
        });
        return token?.document;
    }

    #getDamageCode(damageType?: string) {
        const key = {
            physical: 'SR5.DmgCodePhysical',
            stun: 'SR5.DmgCodeStun',
            matrix: 'SR5.DmgCodeMatrix',
        }[damageType ?? ''];
        if (key) return game.i18n.localize(key);
        return damageType?.charAt(0).toUpperCase() ?? '';
    }

    #createBlastLabel() {
        const label = new foundry.canvas.containers.PreciseText('', CONFIG.canvasTextStyle);
        label.anchor.set(0.5);
        return label;
    }

    #refreshBlastLabel(label: foundry.canvas.containers.PreciseText, text: string, position: Point, scale: number) {
        label.text = text;
        label.position.set(position.x, position.y);
        label.scale.set(scale);
    }
}
