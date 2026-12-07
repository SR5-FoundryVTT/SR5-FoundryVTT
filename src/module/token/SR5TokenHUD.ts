import { SR5Actor } from '@/module/actor/SR5Actor';
import { RiggerFlow } from '@/module/flows/RiggerFlow';

const { TokenHUD } = foundry.applications.hud;

/**
 * Custom SR5 Token HUD extending Foundry VTT App V2 TokenHUD natively.
 */
export class SR5TokenHUD extends TokenHUD {
    override async _onRender(context: any, options: any): Promise<void> {
        await super._onRender(context, options);
        await this.#injectRiggerButtons();
    }

    async #injectRiggerButtons() {
        const token = this.object;
        if (!token) return;

        const actor = token.actor as SR5Actor | null;
        if (!actor || !actor.isType('vehicle')) return;

        // Determine driver candidate
        const driver = RiggerFlow.resolveDriverCandidate(actor);

        // Hide Jump In button for GM if no rigger/driver is assigned or selected
        if (game.user.isGM && !driver) return;

        const rightColumn = this.element.querySelector('.col.right');
        if (!rightColumn) return;

        rightColumn.querySelectorAll('.rigger-jump-btn').forEach(el => el.remove());

        const isJumpedIn = actor.system.controlMode === 'rigger';
        const iconClass = isJumpedIn ? 'fas fa-sign-out-alt' : 'fas fa-steering-wheel';
        const tooltip = game.i18n.localize(isJumpedIn ? 'SR5.Rigger.JumpOut' : 'SR5.Rigger.JumpIn');

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.classList.add('control-icon', 'rigger-jump-btn');
        if (isJumpedIn) btn.classList.add('active');
        btn.dataset.tooltip = tooltip;
        btn.ariaLabel = tooltip;

        const icon = document.createElement('i');
        icon.className = iconClass;
        icon.inert = true;
        btn.appendChild(icon);

        btn.addEventListener('click', async (event) => {
            event.preventDefault();
            event.stopPropagation();

            await RiggerFlow.toggleJumpIn(driver, actor);
            this.render();
        });

        rightColumn.appendChild(btn);
    }
}
