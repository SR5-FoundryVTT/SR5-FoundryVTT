import { Helpers } from '@/module/helpers';
import { SR5Actor } from '@/module/actor/SR5Actor';
import { RiggerFlow } from '@/module/flows/RiggerFlow';

export class RiggerHUD {
    /**
     * Add a button for jumping in or out to the HUD of a vehicle token.
     */
    static onRenderTokenHUD(
        app: foundry.applications.hud.TokenHUD,
        html: HTMLElement,
        context: foundry.applications.hud.TokenHUD.RenderContext & { _id?: string },
        _options: foundry.applications.hud.TokenHUD.RenderOptions,
    ) {
        if (!context._id) return;
        const vehicle = Helpers.getToken(context._id)?.actor as SR5Actor | null | undefined;
        if (!vehicle?.isType('vehicle')) return;

        const isJumpedIn = vehicle.system.controlMode === 'rigger';
        const rigger = RiggerFlow.getJumpedInRigger(vehicle) ?? RiggerFlow.findRigger(vehicle);
        if (!rigger?.isOwner) return;

        const rightColumn = html.querySelector<HTMLElement>('.col.right');
        if (!rightColumn) return;
        rightColumn.querySelectorAll('.sr5-rigger-jump').forEach(button => { button.remove(); });

        const label = game.i18n.localize(isJumpedIn ? 'SR5.Rigger.JumpOut' : 'SR5.Rigger.JumpIn');
        const control = document.createElement('button');
        control.type = 'button';
        control.className = 'control-icon sr5-rigger-jump';
        control.dataset.tooltip = label;
        control.setAttribute('aria-label', label);
        control.innerHTML = `<i class="fa-solid ${isJumpedIn ? 'fa-sign-out-alt' : 'fa-steering-wheel'}" aria-hidden="true"></i>`;
        control.classList.toggle('active', isJumpedIn);
        control.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            const jump = isJumpedIn ? RiggerFlow.jumpOut(vehicle) : RiggerFlow.jumpIn(rigger, vehicle);
            void jump.then(() => app.render());
        });
        rightColumn.append(control);
    }
}
