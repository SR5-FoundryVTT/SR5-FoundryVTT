import {SuccessTest, SuccessTestData, TestOptions} from "./SuccessTest";
import {SpellCastingTestData} from "./SpellCastingTest";
import {DrainRules} from "../rules/DrainRules";
import ModifierTypes = Shadowrun.ModifierTypes;
import { Translation } from '../utils/strings';
import { DataDefaults } from "../data/DataDefaults";
import { DamageType, MinimalActionType } from "../types/item/Action";
import { DeepPartial } from "fvtt-types/utils";
import { SR5Item } from "../item/SR5Item";
import { SR5Actor } from "../actor/SR5Actor";
import { ModifiableValue } from "../mods/ModifiableValue";

export interface DrainTestData extends SuccessTestData {
    incomingDrain: DamageType
    modifiedDrain: DamageType

    against: SpellCastingTestData
}


/**
 * Implement a Drain Test as is defined in SR5#282 'Step 6 - Resist Drain'
 * 
 * Drain defines it's incoming drain and modifies it to it's modified drain,
 * both of which the user can apply.
 */
export class DrainTest extends SuccessTest<DrainTestData> {

    override _prepareData(data: DeepPartial<DrainTestData>, options: Partial<TestOptions>): DrainTestData {
        const prepared: DeepPartial<DrainTestData> = super._prepareData(data, options);

        // Is this test part of a followup test chain? spell => drain
        // A restored test keeps its own value, as the user can have changed it.
        if (prepared.against && !prepared.evaluated) {
            prepared.incomingDrain = foundry.utils.duplicate(prepared.against.drainDamage);
            prepared.modifiedDrain = foundry.utils.duplicate(prepared.incomingDrain);
        // This test is part of either a standalone test or created with its own data (i.e. edge reroll).
        } else {
            prepared.incomingDrain ??= DataDefaults.createData('damage', { type: { base: 'stun', value: 'stun' } });
            prepared.modifiedDrain = foundry.utils.duplicate(prepared.incomingDrain);
        }

        return prepared as DrainTestData;
    }

    override get _dialogTemplate(): string {
        return 'systems/shadowrun5e/dist/templates/apps/dialogs/drain-test-dialog.hbs';
    }

    override get _chatMessageTemplate(): string {
        return 'systems/shadowrun5e/dist/templates/rolls/success-test-message.hbs';
    }

    static override _getDefaultTestAction(): DeepPartial<MinimalActionType> {
        return {
            'attribute2': 'willpower'
        };
    }

    /**
     * This test type can't be extended.
     */
    override get canBeExtended() {
        return false;
    }

    override get testCategories(): Shadowrun.ActionCategories[] {
        return ['drain'];
    }

    override get testModifiers(): ModifierTypes[] {
        return ['global', 'drain']
    }

    static override _getDocumentTestAction(item: SR5Item, actor: SR5Actor): DeepPartial<MinimalActionType> {
        const documentAction = super._getDocumentTestAction(item, actor);

        if (!actor.isAwakened) {
            console.error(`Shadowrun 5e | A ${this.name} expected an awakened actor but got this`, actor);
            return documentAction;
        }

        // Get magic school attribute.
        const attribute = actor.system.magic!.attribute;
        foundry.utils.mergeObject(documentAction, {attribute});

        // Return the school attribute based on actor configuration.
        return documentAction;
    }

    /**
     * Re-calculate incomingDrain in case of user input
     */
    override calculateBaseValues() {
        super.calculateBaseValues();

        ModifiableValue.calcTotal(this.data.incomingDrain, { min: 0 });

        // The total already includes a value entered by the user. Keeping that override would also undo the hits.
        this.data.modifiedDrain = foundry.utils.duplicate(this.data.incomingDrain) as DamageType;
        this.data.modifiedDrain.base = this.data.incomingDrain.value;
        this.data.modifiedDrain.changes = [];
    }

    /**
     * Drain isn't really a pass/fail thing, it always "succeeds".
     */
    override get success(): boolean {
        return true;
    }

    override get successLabel(): Translation {
        if(this.data.modifiedDrain.value <= 0){
            return 'SR5.TestResults.ResistedAllDamage';
        }
        return 'SR5.TestResults.ResistedSomeDamage';
    }

    override async processResults() {
        // Don't use incomingDrain as it might have a user value override applied.
        this.data.modifiedDrain = DrainRules.modifyDrainDamage(this.data.modifiedDrain, this.hits.value);

        await super.processResults();
    }

    override get showSuccessLabel(): boolean {
        return this.success;
    }
}
