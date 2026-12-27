import { SR5_APPV2_CSS_CLASS } from '@/module/constants';

import { Identity } from 'fvtt-types/utils';
import { SR5Item } from '@/module/item/SR5Item';
import { SR5Actor } from '@/module/actor/SR5Actor';
import { SR5 } from '@/module/config';
import { LinksHelpers } from '@/module/utils/links';
import { SheetFlow } from '@/module/flows/SheetFlow';
import { SR5ActiveEffect } from '@/module/effect/SR5ActiveEffect';
import { isElementInstance } from '@/module/utils/dom';
import ApplicationV2 = foundry.applications.api.ApplicationV2;
import HandlebarsApplicationMixin = foundry.applications.api.HandlebarsApplicationMixin;
import HTMLProseMirrorElement = foundry.applications.elements.HTMLProseMirrorElement;

const { TextEditor, SearchFilter } = foundry.applications.ux;
const { fromUuid } = foundry.utils;
type SR5DragDropHandler = InstanceType<typeof foundry.applications.ux.DragDrop.implementation>;
type TrackableField = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

export namespace SR5ApplicationMixinTypes {
    export interface RenderContext extends ApplicationV2.RenderContext, HandlebarsApplicationMixin.RenderContext {
        user: User;
        config: typeof SR5;
        system: SR5Actor['system'] | SR5Item['system'];

        isLimited: boolean;
        isEditable: boolean;
        isEditMode: boolean;
        isPlayMode: boolean;

        systemFields: Record<string, any>;
        expandedUuids: Record<string, { html: string }>;

        tab?: ApplicationV2.Tab;
        primaryTabs?: Record<string, ApplicationV2.Tab>;
    };

    export interface Configuration extends ApplicationV2.Configuration, HandlebarsApplicationMixin.Configuration {
        filters?: foundry.applications.ux.SearchFilter.Configuration[];
        dragDrop?: foundry.applications.ux.DragDrop.Configuration[];
    };

    export interface RenderOptions extends ApplicationV2.RenderOptions, HandlebarsApplicationMixin.RenderOptions {
        mode?: 'play' | 'edit';
        renderContext?: string;
    };
};

declare abstract class AnyApplicationV2 extends ApplicationV2<
    any,
    SR5ApplicationMixinTypes.Configuration,
    SR5ApplicationMixinTypes.RenderOptions
> {
    constructor(...args: any[]);
}

export function SR5ApplicationMixin<BaseClass extends Identity<typeof AnyApplicationV2>>(base: BaseClass) {
    type BaseType = InstanceType<
        HandlebarsApplicationMixin.Mix<
            typeof ApplicationV2<
                ApplicationV2.RenderContext,
                SR5ApplicationMixinTypes.Configuration,
                SR5ApplicationMixinTypes.RenderOptions
            >
        >
    >;

    return class SR5ApplicationMixin extends HandlebarsApplicationMixin(base) {

        // isEditable and document will come from the classes
        declare isEditable?: boolean;
        declare document?: SR5Item | SR5Actor;

        readonly #filters: foundry.applications.ux.SearchFilter[];
        readonly #dragDrop: SR5DragDropHandler[];
        private readonly expandedUuids = new Set<string>();
        private editIcon?: HTMLElement;
        private wrenchIcon?: HTMLElement;
        private formFocusAbortController?: AbortController;

        /**
         * Rerender focus memory:
         * Stores the index of the currently focused form field (input/textarea/select)
         * right before a render caused by submitOnChange.
         *
         * We use a simple index instead of selector/caret state so unnamed fields
         * (like list inputs) are still restorable across rerenders.
         */
        private pendingFormFieldIndex?: number;

        static override DEFAULT_OPTIONS = {
            classes: [SR5_APPV2_CSS_CLASS] as string[],
            form: {
                submitOnChange: true,
                closeOnSubmit: false,
            },
            window: {
                resizable: true,
            },
            actions: {
                toggleEditMode: SR5ApplicationMixin.#toggleEditMode,
                showItemDescription: SR5ApplicationMixin.#toggleListItemDescription,
                openSource: SR5ApplicationMixin.#openSource,
                openUuid: SR5ApplicationMixin.#openUuid,
                refresh: SR5ApplicationMixin.#refresh,
            },
        };

        constructor(...args: any[]) {
            super(...args);
            this.#filters = this.#createFilters();
            this.#dragDrop = this.#createDragDropHandlers();
        }

        /**
         * Save rich text editors holding unsaved content, which a rerender or close would discard.
         * Only the editor fields are updated, so changes made by whatever triggered the rerender are kept.
         * A failed update is reported and doesn't stop the rerender or close.
         */
        async #savePendingEditors() {
            if (!this.document || !this.isEditable) return;
            const editors = Array.from(this.form?.querySelectorAll<HTMLProseMirrorElement>('prose-mirror') ?? []);
            const changes = Object.fromEntries(editors
                .filter(editor => editor.name && editor.isDirty())
                .map(editor => [editor.name, editor.value]));
            if (foundry.utils.isEmpty(changes)) return;

            try {
                await this.document.update(changes);
            } catch (error) {
                ui.notifications?.error(error as Error, { console: true });
            }
        }

        protected override async _preClose(options: Parameters<BaseType['_preClose']>[0]) {
            await this.#savePendingEditors();
            await super._preClose(options);
        }

        #isTrackableFormField(t: EventTarget | null): t is TrackableField {
            return isElementInstance(t, HTMLInputElement) || isElementInstance(t, HTMLTextAreaElement) || isElementInstance(t, HTMLSelectElement);
        }

        #getFormFields() {
            if (!this.element) return [];
            return Array.from(
                this.element.querySelectorAll<TrackableField>('input, textarea, select')
            );
        }

        /**
         * Capture the focused field before rerender.
         *
         * If focus is outside this application (or not a trackable field),
         * the memory is cleared to avoid stale focus restoration.
         */
        #captureFormFieldState(target: EventTarget | null) {
            this.pendingFormFieldIndex = undefined;
            if (!this.#isTrackableFormField(target) || !this.element) return;
            if (!this.element.contains(target)) return;
            const index = this.#getFormFields().indexOf(target);
            this.pendingFormFieldIndex = index >= 0 ? index : undefined;
        }

        #selectAllFieldText(target: HTMLInputElement | HTMLTextAreaElement) {
            if (target.disabled || target.readOnly) return;
            try {
                target.select();
            } catch { /* Some input types may not support select(). Ignore safely. */ }
        }

        /**
         * Restore focus to the previously captured form field after rerender.
         *
         * Why immediate + requestAnimationFrame?
         * - Immediate handles very fast typing right after Tab.
         * - RAF handles post-render browser/foundry focus side-effects that can overwrite selection.
         */
        #restoreFormFieldState() {
            const index = this.pendingFormFieldIndex;
            this.pendingFormFieldIndex = undefined;
            if (index === undefined || !this.element) return;

            const target = this.#getFormFields()[index];
            if (!this.#isTrackableFormField(target)) return;

            const focusAndSelect = () => {
                if (!this.element?.contains(target)) return;
                target.focus({ preventScroll: true });

                if (!(isElementInstance(target, HTMLInputElement) || isElementInstance(target, HTMLTextAreaElement))) return;
                this.#selectAllFieldText(target);
            };

            // Apply immediately so rapid typing after Tab still replaces the full value.
            focusAndSelect();
            // Re-apply on next frame to survive browser/foundry focus side effects.
            requestAnimationFrame(focusAndSelect);
        }

        /**
         * Track field focus changes while the sheet is live.
         *
         * On `focusin`, we eagerly select text to prevent caret-at-start race conditions
         * during quick tab-and-type interactions on rerendering forms.
         */
        #bindFormFocusTracking() {
            if (!this.element) return;

            this.formFocusAbortController?.abort();
            const controller = new AbortController();
            this.formFocusAbortController = controller;

            const captureTarget = (event: Event) => {
                this.#captureFormFieldState(event.target);

                // Select as soon as focus changes so quick typing doesn't insert at caret start.
                if (event.type === 'focusin') {
                    const target = event.target;
                    if (isElementInstance(target, HTMLInputElement) || isElementInstance(target, HTMLTextAreaElement)) {
                        queueMicrotask(() => {
                            if (target.ownerDocument.activeElement === target) {
                                this.#selectAllFieldText(target);
                            }
                        });
                    }
                }
            };

            this.element.addEventListener('focusin', captureTarget, { capture: true, signal: controller.signal });
        }

        #createFilters() {
            return this.options?.filters?.map((s) => {
                s.callback = s.callback?.bind(this);
                return new SearchFilter(s);
            }) ?? [];
        }

        #createDragDropHandlers() {
            return this.options?.dragDrop?.map((dragDrop) => {
                dragDrop.permissions = {
                    dragstart: this._canDragStart.bind(this),
                    drop: this._canDragDrop.bind(this),
                };
                dragDrop.callbacks = {
                    dragstart: this._onDragStart.bind(this),
                    dragover: this._onDragOver.bind(this),
                    drop: this._onDrop.bind(this),
                };
                return new foundry.applications.ux.DragDrop.implementation(dragDrop);
            }) ?? [];
        }

        static async #toggleEditMode(this: SR5ApplicationMixin, event: MouseEvent) {
            event.preventDefault();
            event.stopPropagation();
            if (this.isEditable) {
                if (this.isEditMode) {
                    await this.submit();
                }
                this._mode = this.isEditMode ? 'play' : 'edit';
            } else {
                this._mode = 'play';
            }
            await this.render();
        }

        protected _mode: 'play' | 'edit' = 'play';

        get isEditMode() {
            return this._mode === 'edit';
        }

        get isPlayMode() {
            return this._mode === 'play';
        }

        /**
         * Dragging only copies a reference, so a sheet that can't be edited allows it.
         * This includes documents in locked compendiums and those only observed.
         */
        protected _canDragStart(_selector?: string | null): boolean {
            return true;
        }

        protected _canDragDrop(_selector?: string | null): boolean {
            return !!this.isEditable;
        }

        protected _onDragStart(_event: DragEvent) { }

        protected _onDragOver(_event: DragEvent) { }

        protected async _onDrop(_event: DragEvent) { }

        protected override async _prepareContext(
            options: Parameters<BaseType["_prepareContext"]>[0]
        ): Promise<SR5ApplicationMixinTypes.RenderContext> {
            // Runs first on every render, before the context reads the document.
            await this.#savePendingEditors();
            const context = await super._prepareContext(options) as SR5ApplicationMixinTypes.RenderContext;
            context.isEditMode = this.isEditMode;
            context.isPlayMode = this.isPlayMode;
            if (this.document) {
                if (!context.system) {
                    if (this.isEditMode) {
                        context.system = this.document.toObject(false).system;
                    } else {
                        context.system = this.document.getRollData({copySystem: true});
                    }
                }
                context.systemFields = this.document.system.schema.fields;
            }

            context.user = game.user;
            context.config = SR5;
            context.isLimited = !game.user?.isGM && !!this.document?.limited;
            context.isEditable = !!this.isEditable;

            context.primaryTabs = this._prepareTabs('primary');

            context.expandedUuids = {};
            for (const uuid of this.expandedUuids) {
                // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
                const document = await fromUuid(uuid) as SR5Item | SR5Actor | SR5ActiveEffect | null;
                if (document) {
                    if (document instanceof SR5Item || document instanceof SR5Actor) {
                        const html = await TextEditor.enrichHTML(document.system.description.value, {
                            secrets: document.isOwner,
                            rollData: document.getRollData({copySystem: true}),
                        });

                        context.expandedUuids[uuid] = { html };
                    } else if (document instanceof SR5ActiveEffect) {
                        const html = await TextEditor.enrichHTML(document.description, {
                            secrets: document.isOwner,
                        });

                        context.expandedUuids[uuid] = { html };
                    }
                }
            }

            return context;
        }

        protected override _prepareTabs(group: string) {
            const parts = super._prepareTabs(group);
            for (const part of Object.values(parts)) {
                if (part.label) {
                    part.label = game.i18n.localize(part.label);
                }
            }
            return parts;
        }

        protected override async _preparePartContext(
            ...[partId, context, options]: Parameters<BaseType["_preparePartContext"]>
        ) {
            const partContext = await super._preparePartContext(partId, context, options) as SR5ApplicationMixinTypes.RenderContext;

            if (partContext?.primaryTabs) {
                if (partId in partContext.primaryTabs) {
                    partContext.tab = partContext.primaryTabs[partId];
                }
            }

            return partContext;
        }

        protected override _configureRenderOptions(options: Parameters<BaseType["_configureRenderOptions"]>[0]) {
            this.pendingFormFieldIndex = undefined;
            // Capture whichever field is currently active before render mutates the DOM.
            this.#captureFormFieldState(this.element?.ownerDocument.activeElement ?? null);
            super._configureRenderOptions(options);
            if (options.mode && this.isEditable) this._mode = options.mode;
            // New sheets should always start in edit mode
            else if (options.renderContext === `create${this.document?.documentName}`) this._mode = 'edit';
        }

        /**
         * Help enriching editor field values to HTML used to display editor values as read-only HTML in sheets.
         *
         * @param editorValue A editor field value like Item.system.description.value
         * @param options TextEditor, enrichHTML.options passed through
         * @returns Enriched HTML result
         */
        async enrichEditorFieldToHTML(editorValue: string, options?: foundry.applications.ux.TextEditor.EnrichmentOptions): Promise<string> {
            return foundry.applications.ux.TextEditor.implementation.enrichHTML(editorValue, options);
        }

        /**
         * Show / hide the items description within a sheet item list.
         */
        static async #toggleListItemDescription(this: SR5ApplicationMixin, event: PointerEvent) {
            event.preventDefault();
            const target = event.target as HTMLElement;
            const uuid = SheetFlow.closestUuid(target);
            if (!uuid) return;
            if (this.expandedUuids.has(uuid)) {
                this.expandedUuids.delete(uuid);
                target.closest('.list-item-container')?.classList.remove('expanded');
            } else {
                this.expandedUuids.add(uuid);
                target.closest('.list-item-container')?.classList.add('expanded');
                const document = await fromUuid(uuid);
                let html: string | null = null;
                if (document instanceof SR5Item || document instanceof SR5Actor) {
                    html = await TextEditor.enrichHTML((document as any).system.description.value, {
                        secrets: document.isOwner,
                        rollData: document.getRollData({copySystem: true}),
                    });
                } else if (document instanceof SR5ActiveEffect) {
                    html = await TextEditor.enrichHTML(document.description, {
                        secrets: document.isOwner,
                    });
                }
                if (html) {
                    target.closest('.list-item-container')!.querySelector('.description-body')!.innerHTML = html;
                }
            }
        }

        static async #refresh(this: SR5ApplicationMixin) {
            await this.render();
        }

        static async #openSource(event: PointerEvent) {
            const sourceId = SheetFlow.closestSource(event.target);
            if (sourceId) {
                await LinksHelpers.openSource(sourceId);
            }
        }

        static async #openUuid(event: PointerEvent) {
            const uuid = SheetFlow.closestUuid(event.target);
            if (uuid) {
                const document = await fromUuid(uuid);
                if (document instanceof SR5Item || document instanceof SR5Actor || document instanceof SR5ActiveEffect) {
                    await document.sheet?.render(true);
                }
            }
        }

        /**
         * Do any final preparations when rendering the sheet
         */
        protected override async _renderHTML(...[context, options]: Parameters<BaseType["_renderHTML"]>) {
            // push footer to the end of parts os it is rendered at the bottom
            if (options.parts?.includes('footer')) {
                const index = options.parts.indexOf('footer');
                if (index !== options.parts.length - 1) {
                    options.parts.push(options.parts.splice(index, 1)[0]);
                }
            }
            if (options.parts?.includes('header')) {
                const index = options.parts.indexOf('header');
                if (index !== 0) {
                    options.parts.unshift(options.parts.splice(index, 1)[0]);
                }
            }
            return super._renderHTML(context, options) as Promise<Record<string, HTMLElement>>;
        }

        protected override async _onRender(...args: Parameters<BaseType["_onRender"]>): Promise<void> {
            this.#filters.forEach(d => d.bind(this.element));
            this.#dragDrop.forEach(d => d.bind(this.element));
            this.#bindFormFocusTracking();
            await super._onRender(...args);
            this.#restoreFormFieldState();
        }

        /**
         * Handle anything needed after the sheet has been rendered
         * - register tagify inputs
         */
        protected override async _postRender(...[context, options]: Parameters<BaseType["_postRender"]>) {
            await super._postRender(context, options);
            // once we render, process the Tagify Elements to we rendered
            Hooks.call('sr5_processTagifyElements', this.element);

            if (this.editIcon && this.wrenchIcon) {
                this.editIcon.className = this.isEditMode ? 'fas fa-toggle-large-off fa-stack-2x'
                    : 'fas fa-toggle-large-on fa-stack-2x';
                this.wrenchIcon.style.visibility = this.isEditMode ? 'hidden' : 'visible';
            }
        }

        protected override async _renderFrame(options: Parameters<BaseType["_renderFrame"]>[0]) {
            const frame = await super._renderFrame(options);
            if (this.isEditable) {
                const button = document.createElement('button');
                button.className = 'header-control icon fa-stack';
                button.dataset.tooltip = 'SR5.Tooltips.ToggleEditMode';
                button.dataset.action = 'toggleEditMode';

                this.editIcon = document.createElement('i');
                button.appendChild(this.editIcon);
                this.editIcon.className = this.isEditMode ? 'fas fa-toggle-large-off fa-stack-2x'
                    : 'fas fa-toggle-large-on fa-stack-2x';

                this.wrenchIcon = document.createElement('i');
                button.appendChild(this.wrenchIcon);
                this.wrenchIcon.className = 'fas fa-wrench fa-stack-1x fa-rotate-270 edit-wrench-icon';

                this.window?.header?.prepend(button);
            }

            return frame;
        }
    };
}
