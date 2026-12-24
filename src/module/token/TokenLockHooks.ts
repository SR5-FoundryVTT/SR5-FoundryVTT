import { SR5Actor } from '@/module/actor/SR5Actor';
import { RiggerFlow } from '@/module/flows/RiggerFlow';

export const TokenLockHooks = {
    registerHooks: () => {
        Hooks.on('preMoveToken', TokenLockHooks.onPreMoveToken_LockJumpedInRigger);
    },

    /**
     * Keep the token of a character in place while they are jumped into a vehicle.
     *
     * GMs can still move it, as the body of a rigger often rides along in another vehicle.
     */
    onPreMoveToken_LockJumpedInRigger: (tokenDoc: TokenDocument): boolean | void => {
        const actor = tokenDoc.actor as SR5Actor | null;
        if (!actor || game.user.isGM) return;

        const vehicle = RiggerFlow.getJumpedInVehicle(actor);
        if (!vehicle) return;

        ui.notifications.warn(game.i18n.format('SR5.Warnings.TokenMovementLockedJumpedIn', { vehicle: vehicle.name }));
        return false;
    }
};
