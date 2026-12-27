import { SR5 } from "../../../config";
import { AttributesPrep } from "./AttributesPrep";
import { SR5Item } from 'src/module/item/SR5Item';
import { ModifiableValue } from '@/module/mods/ModifiableValue';
import { DataDefaults } from '@/module/data/DataDefaults';
import { ModifiableValueType } from '@/module/types/template/Base';

export class MatrixPrep {
    /**
     * Prepare Matrix data on the actor
     * - if an item is equipped, it will use that data
     * - if it isn't and player is technomancer, it will use that data
     */
    static prepareMatrix(system: Actor.SystemOfType<'character'>, items: SR5Item[]) {
        const { matrix, attributes, modifiers } = system;

        const MatrixList = ['firewall', 'sleaze', 'data_processing', 'attack'] as const;

        // clear matrix data to defaults
        for (const key of MatrixList) {
            matrix[key].base = 0;
            ModifiableValue.calcTotal(matrix[key]);
        }

        matrix.condition_monitor.max = 0;
        matrix.rating = 0;
        matrix.name = '';
        matrix.device = '';
        matrix.condition_monitor.label = 'SR5.ConditionMonitor';

        // get the first equipped device, we don't care if they have more equipped -- it shouldn't happen
        const device = items.find((item) => item.isEquipped() && item.isType('device')) as SR5Item<'device'>;

        if (device && !device.isLivingPersona()) {
            matrix.device = device._id!;

            const conditionMonitor = device.getConditionMonitor();

            matrix.condition_monitor.max = conditionMonitor.max + modifiers.matrix_track;
            matrix.condition_monitor.value = conditionMonitor.value;
            matrix.rating = device.getRating();
            matrix.is_cyberdeck = device.system.category === 'cyberdeck';
            matrix.name = device.name;
            matrix.item = device.system;
            matrix.running_silent = device.isRunningSilent();
            const deviceAtts = device.getASDF();
            // setup the actual matrix attributes for the actor
            for (const [key, value] of Object.entries(deviceAtts)) {
                if (!value) continue;
                // create a new attribute field from the current one, this also works if the matrix[key] field doesn't exist
                const att = DataDefaults.createData('matrix_attribute_field', matrix[key]);
                att.base = value.value;
                att.device_att = value.device_att;
                matrix[key] = att;
            }
        } // if we don't have a device, use living persona
        else if (system.special === 'resonance') {
            matrix.firewall.base = attributes.willpower.value;
            matrix.data_processing.base = attributes.logic.value;
            matrix.rating = attributes.resonance.value;
            matrix.attack.base = attributes.charisma.value;
            matrix.sleaze.base = attributes.intuition.value;
            // if we have a Living Persona device, we want to use some of its data to make the sheet sync up best
            if (device?.isLivingPersona()) {
                matrix.device = device._id!;
                // use the living persona item to determine if we are running silent
                matrix.running_silent = device.isRunningSilent();
                // use the name of the item rather than a localization of ours, allows for more customization
                matrix.name = device.name;
            } else {
                // if we didn't have a Living Persona device, set the name to Living Persona as a basic thing
                matrix.name = game.i18n.localize('SR5.LivingPersona');
            }
        }

        // set matrix condition monitor to max if greater than
        if (matrix.condition_monitor.value > matrix.condition_monitor.max) {
            matrix.condition_monitor.value = matrix.condition_monitor.max;
        }

        MatrixPrep.prepareRatingAttribute(system);
    }

    /**
     * Add the device rating of an actor to its attributes, for tests using it.
     */
    static prepareRatingAttribute(system: Actor.SystemOfType<'character' | 'vehicle'>) {
        const { matrix, attributes } = system;
        attributes.rating = MatrixPrep.deriveField('rating', { base: matrix.rating, changes: [] }, attributes.rating);
    }

    /**
     * Derive the attributes and limits tests use from the matrix attributes.
     *
     * Changes to a matrix attribute apply to both. Changes to the attribute or limit only apply to that one.
     *
     * Call this after matrix attributes and all other limits are calculated.
     */
    static prepareMatrixToLimitsAndAttributes(system: Actor.SystemOfType<'character' | 'ic' | 'sprite' | 'vehicle'>) {
        const { matrix, attributes, limits } = system;

        // add matrix attributes to both limits and attributes as hidden entries
        for (const attributeName of Object.keys(SR5.matrixAttributes) as (keyof typeof SR5.matrixAttributes)[]) {
            const attribute = matrix[attributeName];

            AttributesPrep.prepareAttribute(attributeName, attribute);

            // Each matrix attribute also functions as a limit.
            limits[attributeName] = {
                ...MatrixPrep.deriveField(attributeName, attribute, limits[attributeName]),
                attribute: attributeName
            };

            // Copy matrix attribute data into attributes for ease of access during testing.
            attributes[attributeName] = MatrixPrep.deriveField(attributeName, attribute, attributes[attributeName]);
        }
    }

    /**
     * Build a hidden field with the value of another one, keeping the changes made to the field itself.
     *
     * @param name The attribute name of both fields.
     * @param source The field to take base value and changes from.
     * @param target The field to be replaced.
     */
    private static deriveField(
        name: string,
        source: Pick<ModifiableValueType, 'base' | 'changes'>,
        target: Pick<ModifiableValueType, 'changes'>,
    ) {
        // Calculating a total marks changes as masked, so fields can't share them.
        const changes = foundry.utils.deepClone([...source.changes, ...target.changes]);
        const field = DataDefaults.createData('attribute_field', { base: source.base, changes, hidden: true });
        AttributesPrep.prepareAttribute(name, field);
        return field;
    }

    static prepareMatrixAttributesForDevice(system: Actor.SystemOfType<'vehicle'>, rating?: number) {
        const { matrix } = system;
        rating = rating ?? matrix.rating;
        const matrixAttributes = ['firewall', 'data_processing'] as const;

        for (const attribute of matrixAttributes)
            matrix[attribute].base = rating;
        for (const attId of [...matrixAttributes, 'sleaze', 'attack'])
            ModifiableValue.calcTotal(matrix[attId]);
    }
}
