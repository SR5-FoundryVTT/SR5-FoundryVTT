import { BlankItem, ExtractItemType, Parser } from "../Parser";

type Unwrap<T> = T extends Array<infer U> ? U : T;
type ClipType = Unwrap<NonNullable<ExtractItemType<'weapons', 'weapon'>['clips']>['clip']> & { guid: string; };

export class ClipParser extends Parser<'ammo'> {
    protected readonly parseType = 'ammo';

    private readonly currentWeapon: ExtractItemType<'weapons', 'weapon'>;
 
    constructor(currentWeapon: ExtractItemType<'weapons', 'weapon'>) {
        super(); this.currentWeapon = currentWeapon;
    }

    protected parseItem(item: BlankItem<'ammo'>, itemData: ClipType) {
        const system = item.system;
        const ammobonus = itemData.ammotype;

        system.technology.quantity = Number(itemData.count ?? 1) || 0;
        system.technology.equipped = itemData.name === this.currentWeapon.currentammo;

        if (!ammobonus) return;

        system.ap = Number(ammobonus.weaponbonusap_english) || 0;
        system.accuracy = Number(ammobonus.weaponbonusacc) || 0;

        if (ammobonus.weaponbonusdamage != null) {
            system.damage = Number(/^\s*([+-]?\d+)/.exec(ammobonus.weaponbonusdamage_english)?.[1]) || 0;
            system.damageType = /S/.exec(ammobonus.weaponbonusdamage_english)?.pop() === 'S' ? 'stun' : 'physical';
            system.element = /\(e\)/.exec(ammobonus.weaponbonusdamage_english || '')?.pop() === '(e)' ? 'electricity' : '';
        }
    }

    protected override parseImportFlags(item: BlankItem<'ammo'>, itemData: ClipType) {
        super.parseImportFlags(item, itemData);
        // Clips name their English text differently from other imported items.
        item.system.importFlags!.name = itemData.english_name;
    }

    protected override parseCategoryFlags(item: BlankItem<'ammo'>, itemData: ClipType) {
        return itemData.english_name.split(':')[0];
    }
}
