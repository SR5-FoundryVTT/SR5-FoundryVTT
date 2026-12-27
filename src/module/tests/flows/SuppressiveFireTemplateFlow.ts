import { TestDialogListener } from '../../apps/dialogs/TestDialog';
import { Helpers } from '../../helpers';
import { FireModeType } from '../../types/flags/ItemFlags';
import { TestCreator } from '../TestCreator';
import { onEscapeKeyWhilePending } from '../../utils/dom';

interface SuppressiveFireTemplateFlowHost {
    actor: {
        getToken: () => TokenDocument | null
    } | undefined
    data: {
        fireMode: FireModeType
        suppressiveFireWidth: number
    }
}

interface SuppressiveFireTest extends SuppressiveFireTemplateFlowHost {
    populateDocuments: () => Promise<void>
    suppressiveFireTemplateFlow: SuppressiveFireTemplateFlow
}

type Point = { x: number, y: number };

/**
 * Handles the placement of a suppressive-fire cone with a selected outer width.
 */
export class SuppressiveFireTemplateFlow {
    #placement?: Promise<foundry.documents.RegionDocument | null>;
    #placedRegionId?: string;
    #base!: Point;
    #width = 10;

    constructor(private readonly test: SuppressiveFireTemplateFlowHost) { }

    get canPlace(): boolean {
        return this.test.data.fireMode.suppression;
    }

    dialogListeners(getMeters: () => number): TestDialogListener[] {
        return [{
            query: '#show-suppressive-fire-template',
            on: 'click',
            callback: (event: JQuery.Event) => { void this.showPreview(event, getMeters()); }
        }];
    }

    async showPreview(event: JQuery.Event, meters: number) {
        event.preventDefault();
        event.stopPropagation();

        if (!this.canPlace) return;
        if (this.#placement) {
            void this.cancelPreview();
            return;
        }

        await this.#startPreview(meters);
    }

    async drawChatPreview() {
        if (this.#placement) {
            void this.cancelPreview();
            return;
        }

        await this.#startPreview(this.test.data.suppressiveFireWidth);
    }

    static async drawChatPreviewFromMessage(event: Event | JQuery.ClickEvent) {
        event.preventDefault();
        event.stopPropagation();

        const element = $(event.currentTarget as HTMLElement);
        const card = element.closest<HTMLElement>('.chat-message');
        const messageId = card[0]?.dataset.messageId;
        if (!messageId) return;
        const test = await TestCreator.fromMessage(messageId) as SuppressiveFireTest | undefined;
        if (!test) return;

        await test.populateDocuments();
        await test.suppressiveFireTemplateFlow.drawChatPreview();
    }

    static chatMessageListeners(html: HTMLElement | JQuery) {
        $(html).find('.place-suppressive-fire-template').on('click', this.drawChatPreviewFromMessage.bind(this));
    }

    async #startPreview(meters: number) {
        if (!canvas.ready || !canvas.regions) return;

        const token = this.test.actor?.getToken();
        if (!token) {
            ui.notifications?.warn('SR5.TargetingNeedsActorWithToken', { localize: true });
            return;
        }

        const gridSize = canvas.grid?.size;
        if (!gridSize) return;

        const scene = canvas.scene;
        if (!scene) return;

        if (this.#placedRegionId) {
            await scene.deleteEmbeddedDocuments('Region', [this.#placedRegionId]);
            this.#placedRegionId = undefined;
        }

        this.#base = {
            x: token.x + token.width * gridSize / 2,
            y: token.y + token.height * gridSize / 2,
        };
        this.#width = meters;

        this.#placement = canvas.regions.placeRegion({
            name: game.i18n.localize('SR5.SuppressiveFire.Label'),
            color: game.user?.color?.toString() ?? '#ffffff',
            shapes: [{
                type: 'cone',
                x: this.#base.x,
                y: this.#base.y,
                radius: 1,
                angle: 0,
                rotation: 0,
                curvature: 'flat',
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
            create: true,
            allowRotation: false,
            onMove: ({position, shape}) => {
                this.#updateShape(shape as foundry.data.ConeShapeData, position);
                return false;
            },
        }).then(region => {
            this.#placement = undefined;
            if (region?.id) this.#placedRegionId = region.id;
            return region;
        }).catch(error => {
            this.#placement = undefined;
            console.error('Suppressive fire Region placement failed', error);
            return null;
        });
        onEscapeKeyWhilePending(this.#placement, () => { void this.cancelPreview(); });
    }

    async cancelPreview() {
        if (this.#placement) {
            const placement = this.#placement;
            canvas.regions._cancelPlacement();
            this.#placement = undefined;
            await placement;
        }

        const regionId = this.#placedRegionId;
        this.#placedRegionId = undefined;
        if (regionId) await canvas.scene?.deleteEmbeddedDocuments('Region', [regionId]);
    }

    async finalizePreview() {
        if (!this.#placement) return;

        const placement = this.#placement;
        canvas.regions._cancelPlacement();
        this.#placement = undefined;
        await placement;
    }

    #updateShape(shape: foundry.data.ConeShapeData, pointer: Point) {
        const pixelsPerMeter = Helpers.getPixelsPerMeter();
        const distancePixels = Math.hypot(pointer.x - this.#base.x, pointer.y - this.#base.y);
        const distance = Math.max(distancePixels / pixelsPerMeter, this.#width / 2);
        const radius = distance * pixelsPerMeter;
        const angle = Math.atan2(pointer.y - this.#base.y, pointer.x - this.#base.x);
        const coneAngle = 2 * Math.atan((this.#width / 2) / distance) * 180 / Math.PI;
        shape.updateSource({
            x: this.#base.x,
            y: this.#base.y,
            radius,
            angle: coneAngle,
            rotation: angle * 180 / Math.PI,
        });
    }
}