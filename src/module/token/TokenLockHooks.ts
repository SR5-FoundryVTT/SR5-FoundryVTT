import { DeepReadonly } from 'fvtt-types/utils';
import { SR5Actor } from '@/module/actor/SR5Actor';
import { SYSTEM_NAME } from '@/module/constants';

export const TokenLockHooks = {
    registerHooks: () => {
        Hooks.on('preMoveToken', TokenLockHooks.onPreMoveToken_LockJumpedInRigger);
    },

    /**
     * Set or clear the jumped-in state for a driver actor.
     */
    setJumpedInState: async (driver: SR5Actor | null, vehicle: SR5Actor | null, isJumpedIn: boolean) => {
        if (!driver) return;

        if (isJumpedIn && vehicle) {
            await driver.setFlag(SYSTEM_NAME, 'jumpedInVehicle', vehicle.name ?? '');
            await driver.toggleStatusEffect('sr5jumpedIn', { active: true });
            await vehicle.toggleStatusEffect('sr5riggedVehicle', { active: true });
        } else {
            await driver.unsetFlag(SYSTEM_NAME, 'jumpedInVehicle');
            await driver.toggleStatusEffect('sr5jumpedIn', { active: false });
            if (vehicle) {
                await vehicle.toggleStatusEffect('sr5riggedVehicle', { active: false });
            }
        }
    },

    /**
     * Prevent movement of character token if the character is currently jumped into a drone or vehicle,
     * while still allowing GM unconstrained movement.
     */
    onPreMoveToken_LockJumpedInRigger: (
        tokenDoc: TokenDocument,
        movement: DeepReadonly<TokenDocument.MovementOperation>,
        _operation?: Partial<foundry.abstract.types.DatabaseUpdateOperation>
    ): boolean | void => {
        if (game.user?.isGM && (movement?.constrainOptions?.ignoreWalls || movement?.constrainOptions?.ignoreCost)) {
            return;
        }

        const actor = tokenDoc.actor as SR5Actor | null;
        if (!actor) return;

        const vehicleName = actor.getFlag(SYSTEM_NAME, 'jumpedInVehicle') as string | undefined;

        if (vehicleName) {
            ui.notifications?.warn(game.i18n.format('SR5.Warnings.TokenMovementLockedJumpedIn', {
                vehicle: vehicleName
            }));
            return false;
        }
    }
};
