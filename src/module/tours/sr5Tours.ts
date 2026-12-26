import { SR5Actor } from "../actor/SR5Actor";
const { DOCUMENT_OWNERSHIP_LEVELS } = foundry.CONST;

export default class Sr5Tour extends foundry.nue.Tour {
    //the tab for the tour
    tab?: string

    //this field is only for internal handling
    actor?: SR5Actor;

    override async _preStep() {
        await super._preStep();

        //create actor if needed
        if(this.actor == null) {
            this.actor = new SR5Actor({
                name: "Tour " + this.id,
                type: 'character',
                ownership: {
                    default: DOCUMENT_OWNERSHIP_LEVELS.OWNER
                }
            });
        }

        await this.actor.sheet?.render(true, {editable: false} as any);

        // TODO: fvtt-types v14 - The tour config type does not declare the custom tab property.
        const { tab } = this.config as { tab?: string };
        if (tab) {
            (this.actor?.sheet as { changeTab: (tab: string, group: string) => void } | null | undefined)?.changeTab(tab, 'primary');
        }
    }

    /**
     * Steps point into the tour's own sheet, other open sheets have the same elements.
     */
    override _getTargetElement(selector: string) {
        const sheet = this.actor?.sheet?.element as HTMLElement | undefined;
        return sheet?.querySelector<HTMLElement>(selector) ?? super._getTargetElement(selector);
    }

    override async complete() {
        await this.actor?.sheet?.close()
        return super.complete()
    }
}
