import { RiggerFlow } from '@/module/flows/RiggerFlow';
import { FLAGS, SYSTEM_NAME } from '../constants';

export class SR5Token extends foundry.canvas.placeables.Token {
    /** Tokens that can't be moved don't start to be dragged either, the way Foundry treats locked ones. */
    override _canDragLeftStart(...args: Parameters<foundry.canvas.placeables.Token['_canDragLeftStart']>) {
        if (!super._canDragLeftStart(...args)) return false;
        if (!RiggerFlow.blocksMovement(this.document, { method: 'dragging' })) return true;
        if (args[2]?.notify !== false) RiggerFlow.notifyBlockedMovement(this.document);
        return false;
    }

    override _onUpdate(...args: Parameters<foundry.canvas.placeables.Token['_onUpdate']>) {
        super._onUpdate(...args);

        const [changed] = args;
        if (foundry.utils.hasProperty(changed, `flags.${SYSTEM_NAME}.${FLAGS.TokenMovementPhaseMarkers}`)) {
            // The ruler reads these markers while displaying the token's movement history.
            this.renderFlags.set({ refreshRuler: true });
        }
    }

    override _drawBar(number: number, bar: PIXI.Graphics, data: NonNullable<TokenDocument.GetBarAttributeReturn>) {
        const tokenHealthBars = game.settings.get(SYSTEM_NAME, FLAGS.TokenHealthBars);
        // FoundryVTT draws resource bars as full/good when the value is the
        // same as the max and empty/bad at 0 (colored along a gradient).
        // Shadowrun condition trackers count up from 0 to the maximum.
        // We flip the values from Shadowrun format to FoundryVTT format here
        // for drawing.
        const isConditionMonitor = data.attribute.startsWith('track') || data.attribute === 'matrix.condition_monitor';
        if (tokenHealthBars && data.type === 'bar' && isConditionMonitor) {
            data.value = data.max - data.value;
        }
        return super._drawBar(number, bar, data);
    }
}
