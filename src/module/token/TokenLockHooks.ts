import { SR5Actor } from '@/module/actor/SR5Actor';
import { CORE_NAME } from '@/module/constants';
import { RiggerFlow } from '@/module/flows/RiggerFlow';

export const TokenLockHooks = {
    registerHooks: () => {
        Hooks.on('preMoveToken', TokenLockHooks.onPreMoveToken_LockJumpedInRigger);
    },

    /**
     * Keep the token of a character in place while they are jumped into a vehicle.
     *
     * The body of a rigger often rides along in another vehicle, so GMs can still move it with unconstrained movement.
     * Nothing stops the regions and macros of a GM, only a token that is dragged or moved with the keyboard.
     */
    onPreMoveToken_LockJumpedInRigger: (tokenDoc: TokenDocument, movement: { method: string }): boolean | void => {
        const actor = tokenDoc.actor as SR5Actor | null;
        if (!actor) return;

        const { isGM } = game.user;
        if (isGM && !['dragging', 'keyboard'].includes(movement.method)) return;
        if (isGM && game.settings.get(CORE_NAME, 'unconstrainedMovement')) return;

        const vehicle = RiggerFlow.getJumpedInVehicle(actor);
        if (!vehicle) return;

        const warning = isGM ? 'SR5.Warnings.TokenMovementLockedJumpedInGM' : 'SR5.Warnings.TokenMovementLockedJumpedIn';
        ui.notifications.warn(game.i18n.format(warning, { vehicle: vehicle.name }));
        return false;
    }
};
