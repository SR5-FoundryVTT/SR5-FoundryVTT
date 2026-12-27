import { DamageType, DamageTypeType } from '../../../types/item/Action';
import { BlastType } from '../../../types/item/Weapon';
import { Constants } from '../importer/Constants';

type DamageElement = DamageType['element']['base'];

type ParsedAttributeFormula = {
    base: number;
    attribute: DamageType['attribute'];
    base_formula_operator: DamageType['base_formula_operator'];
};

/**
 * Reads the weapon values Chummer writes as text, for both the compendium and the actor importer.
 */
export class WeaponHelper {
    /**
     * Take the first damage of texts like '({STR}+3)S/12P' or '10Px2'. An item only has room for one damage,
     * so this is the one for a normal hit.
     */
    public static primaryDamage(text: string): string {
        return /^(\(.+?\)[PSM]|\d+[PSM])\s*(?:\/\s*\d+[PSM]|x\d+)$/i.exec(text.trim())?.[1] ?? text;
    }

    /**
     * Take the first AP of texts like '-4//-10', where the second is against vehicles and barriers. SR5#436.
     */
    public static primaryAP(text: string): string {
        return text.split('//')[0].trim();
    }

    /**
     * Read an attribute formula like '{STR}+2' or '-{MAG}*0.5'. Divisions aren't supported.
     */
    public static parseAttributeFormula(text: string): ParsedAttributeFormula | null {
        const expression = text.replace(/\s/g, '');
        const attributeFormula = /^(-)?\{([A-Z]+)\}(?:(\+|-|\*|\/)([+-]?\d+(?:\.\d+)?))?$/i.exec(expression);
        if (!attributeFormula) return null;

        const mappedAttribute = Constants.attributeTable[attributeFormula[2].toUpperCase() as keyof typeof Constants.attributeTable];
        if (!mappedAttribute) return null;
        const attribute = mappedAttribute as DamageType['attribute'];

        const sign = attributeFormula[1] === '-' ? -1 : 1;
        const operator = attributeFormula[3];
        const operand = Number(attributeFormula[4]) || 0;

        switch (operator) {
            case '+':
                return { base: operand, attribute, base_formula_operator: 'add' };
            case '-':
                return { base: -operand, attribute, base_formula_operator: 'add' };
            case '*':
                return { base: sign * operand, attribute, base_formula_operator: 'multiply' };
            case '/':
                return null;
            default:
                return { base: 0, attribute, base_formula_operator: sign === -1 ? 'subtract' : 'add' };
        }
    }

    /** The letter after a damage value, like the 'S' of '8S(e)'. Physical if there is none. */
    public static parseDamageType(letter: string | undefined): DamageTypeType {
        switch (letter?.toUpperCase()) {
            case 'S':
                return 'stun';
            case 'M':
                return 'matrix';
            default:
                return 'physical';
        }
    }

    /** The text in parentheses after a damage value. Chummer's '(f)' marks flechette damage, which has no element. */
    public static parseDamageElement(text: string | undefined): DamageElement {
        const element = text?.toLowerCase();
        switch (element) {
            case 'e':
                return 'electricity';
            case 'electricity':
            case 'fire':
            case 'cold':
            case 'acid':
            case 'pollutant':
            case 'radiation':
            case 'water':
                return element;
            default:
                return '';
        }
    }

    /**
     * Split the blast, like '(-1/m)' or '(10m Radius)', from the rest of a damage text.
     */
    public static parseBlast(damageText: string): BlastType & { damageCode: string } {
        let damageCode = damageText;
        let radius = 0;
        let dropoff = 0;

        const dropoffMatch = /\((-?\d+)\/m\)/i.exec(damageCode);
        if (dropoffMatch) {
            dropoff = Number(dropoffMatch[1]) || 0;
            damageCode = damageCode.replace(dropoffMatch[0], '').trim();
        }

        const radiusMatch = /\((\d+)m(?:\s+radius)?\)/i.exec(damageCode);
        if (radiusMatch) {
            radius = Number(radiusMatch[1]) || 0;
            damageCode = damageCode.replace(radiusMatch[0], '').trim();
        }

        return { damageCode, radius, dropoff };
    }

    /**
     * A blast with only a dropoff reaches as far as its damage lasts.
     */
    public static blastRadius({ radius, dropoff }: BlastType, damage: number): number {
        return dropoff && !radius ? damage / Math.abs(dropoff) : radius;
    }
}
