import { DeepPartial } from 'fvtt-types/utils';
import { SR5Actor } from '../actor/SR5Actor';
import { SR5Item } from '../item/SR5Item';
import { MinimalActionType } from '../types/item/Action';
import { MatrixTest } from './MatrixTest';

/**
 * Let a device do something that has no test of its own. See SR5#238 'Control Device'
 */
export class ControlDeviceTest extends MatrixTest {
    /**
     * This is a Sleaze action for deckers. Characters with a commlink or RCC have no Sleaze, so they are limited by
     * Data Processing, like in everything else they do with a device they control.
     *
     * Without any device there is no Data Processing either, and a limit of zero would be no limit.
     */
    static override _getDocumentTestAction(_item: SR5Item, actor: SR5Actor): DeepPartial<MinimalActionType> {
        const hasRating = (name: 'sleaze' | 'data_processing') => (actor.findAttribute(name)?.value ?? 0) > 0;
        const usesDataProcessing = actor.isType('character') && !hasRating('sleaze') && hasRating('data_processing');
        return { limit: { attribute: usesDataProcessing ? 'data_processing' : 'sleaze' } };
    }
}
