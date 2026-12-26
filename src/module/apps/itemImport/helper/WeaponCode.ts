/**
 * Chummer writes some weapon values as more than one value in a single text. An item only has room for one, so
 * these keep the first, which is the one for a normal hit.
 */
export const WeaponCode = {
    /**
     * Take the first damage of texts like '({STR}+3)S/12P' or '10Px2'.
     */
    primaryDamage(text: string): string {
        return /^(\(.+?\)[PSM]|\d+[PSM])\s*(?:\/\s*\d+[PSM]|x\d+)$/i.exec(text.trim())?.[1] ?? text;
    },

    /**
     * Take the first AP of texts like '-4//-10', where the second is against vehicles and barriers. SR5#436.
     */
    primaryAP(text: string): string {
        return text.split('//')[0].trim();
    },
};
