import {InitiativePrep} from "./functions/InitiativePrep";
import {AttributesPrep} from "./functions/AttributesPrep";
import {SR5} from "../../config";
import {MatrixPrep} from "./functions/MatrixPrep";
import {DataDefaults} from "../../data/DataDefaults";
import {MatrixRules} from "../../rules/MatrixRules";
import { ICSkillPrep } from '@/module/actor/prep/functions/ICSkillPrep';
import {SkillsPrep} from "./functions/SkillsPrep";
import { SR5Item } from "src/module/item/SR5Item";
import { ModifiableFieldPrep } from './functions/ModifiableFieldPrep';
import { ModifiableValue } from "@/module/mods/ModifiableValue";


export class ICPrep {
    static prepareBaseData(system: Actor.SystemOfType<'ic'>) {
        ModifiableFieldPrep.resetAllModifiers(system);

        ICPrep.hideMeatAttributes(system);
        ICPrep.addHostAttributes(system);
    }

    /**
     * @param isOnHost Whether this IC, or the actor its token was made from, is connected to a host.
     */
    static prepareDerivedData(system: Actor.SystemOfType<'ic'>, _items: SR5Item[], isOnHost: boolean) {
        ICPrep.prepareMatrixAttributes(system);

        ICSkillPrep.prepareSkills(system);
        SkillsPrep.prepareSkills(system);

        ICPrep.prepareHostAttributes(system, isOnHost);
        ICPrep.prepareMeatAttributes(system);

        MatrixPrep.prepareMatrixToLimitsAndAttributes(system);

        ICPrep.prepareMatrix(system);
        ICPrep.prepareMatrixTrack(system);

        InitiativePrep.prepareInit('ic', system);
    }

    static prepareMatrix(system: Actor.SystemOfType<'ic'>) {
        system.matrix.rating = MatrixRules.getICDeviceRating(system.host.rating);
    }

    static prepareMatrixTrack(system: Actor.SystemOfType<'ic'>) {
        const { modifiers, track, matrix } = system;

        // Prepare internal matrix condition monitor values
        // LEGACY: matrix.condition_monitor is no TrackType. It will only be used as a info, should ever be needed anywhere
        matrix.condition_monitor.max = Number(modifiers['matrix_track']) + MatrixRules.getConditionMonitor(matrix.rating);

        // Prepare user visible matrix track values
        track.matrix.base = MatrixRules.getConditionMonitor(matrix.rating);
        ModifiableValue.addUnique(track.matrix, "SR5.Bonus", Number(modifiers['matrix_track']));
        track.matrix.max = matrix.condition_monitor.max;
        track.matrix.label = SR5.damageTypes.matrix;
    }

    /**
     * On a host, overwrite matrix attributes with those of the host. Without a host, use the values entered for
     * this IC. If there are none, the values of its last host stay in use.
     */
    static prepareHostAttributes(system: Actor.SystemOfType<'ic'>, isOnHost: boolean) {
        const hostAttributes = Object.entries(system.host.atts);
        if (!hostAttributes.some(([, attribute]) => attribute.value > 0)) return;

        const hasOwnValues = Object.keys(SR5.matrixAttributes).some(name => system.matrix[name].base > 0);
        if (!isOnHost && hasOwnValues) return;

        hostAttributes.forEach(([deviceAttribute, attribute]) => {
            system.matrix[attribute.att].base = attribute.value;
            system.matrix[attribute.att].device_att = deviceAttribute;
        });
    }

    /**
     * Hide all meat attributes from display
     */
    static hideMeatAttributes(system: Actor.SystemOfType<'ic'>) {
        const { attributes } = system;

        for (const attribute of Object.values(attributes)) {
            attribute.hidden = true;
        }
    }

    /**
     * Add derived attributes based on host values.
     * 
     * As the rating attribute is only derived, it's not included in base data or template.json.
     */
    static addHostAttributes(system: Actor.SystemOfType<'ic'>) {
        system.attributes['rating'] = DataDefaults.createData('attribute_field', {label: 'SR5.Rating'});
    }

    static prepareMeatAttributes(system: Actor.SystemOfType<'ic'>) {
        const { attributes, host } = system;

        for (const id of Object.keys(SR5.attributes)) {
            if (!Object.hasOwn(attributes, id)) continue;
            // Exclude invalid attributes for IC
            if (['magic', 'edge', 'essence', 'resonance'].includes(id)) continue
            // Matrix attributes are derived from matrix data.
            if (Object.hasOwn(SR5.matrixAttributes, id)) continue;

            const attribute = attributes[id];

            // Overwrite the base as it's missing on new actors and IC should only derive it's meat attributes
            // from it's host attributes.
            attribute.base = 0;

            ModifiableValue.add(attribute, 'SR5.Host.Rating', MatrixRules.getICMeatAttributeBase(host.rating));

            AttributesPrep.prepareAttribute(id, attribute);
        }
    }

    /**
     * Calculate all matrix attributes without the meat attributes
     */
    static prepareMatrixAttributes(system: Actor.SystemOfType<'ic'>) {
        const { matrix } = system;

        for (const id of Object.keys(SR5.matrixAttributes)) {
            if (!Object.hasOwn(matrix, id)) continue;

            const attribute = matrix[id];
            AttributesPrep.prepareAttribute(id, attribute);
        }
    }
}
