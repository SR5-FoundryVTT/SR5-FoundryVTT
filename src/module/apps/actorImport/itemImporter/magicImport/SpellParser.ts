import { BlankItem, ExtractItemType, Parser } from "../Parser";
import { ImportHelper as IH } from "@/module/apps/itemImport/helper/ImportHelper";

export class SpellParser extends Parser<'spell'> {
    protected readonly parseType = 'spell';

    protected parseItem(item: BlankItem<'spell'>, itemData: ExtractItemType<'spells', 'spell'>) {
        const system = item.system;

        this.prepareSystem(system, itemData);

        this.parseDuration(system, itemData);
        this.prepareAction(system);
        this.handleSpellTypeSpecifics(system, itemData);
    }

    private prepareSystem(system: BlankItem<'spell'>['system'], itemData: ExtractItemType<'spells', 'spell'>) {
        system.category = itemData.category_english.toLowerCase().replace(/\s+/g, '_') as typeof system.category;

        const type = itemData.type_english ?? itemData.type;
        system.type = type === 'M' ? 'mana' : 'physical';

        const rangeRaw = itemData.range_english ?? itemData.range;
        system.range = rangeRaw === 'T'
            ? 'touch'
            : rangeRaw.toLowerCase()
                .replace(/\s+/g, '_')
                .replace(/[()]/g, '') as typeof system.range;

        const dvRaw = itemData.dv_english ?? itemData.dv;
        system.drain = parseInt(dvRaw.replace(/[A-Z]+/gi, ''), 10);

        // Chummer tracks the alchemical variant of a spell as a separate known spell. SR5#304.
        system.alchemical = itemData.alchemy === 'True';

        // Exports from Chummer versions without spell elements keep the compendium's element.
        if (itemData.elements_english !== undefined) {
            const element = IH.parseElements(itemData.elements_english);
            system.action.damage.element.base = element;
            system.action.damage.element.value = element;
        }
    }

    private parseDuration(system: BlankItem<'spell'>['system'], itemData: ExtractItemType<'spells', 'spell'>) {
        const duration = (itemData.duration_english ?? itemData.duration).toLowerCase();
        if (duration === 's')
            system.duration = 'sustained';
        else if (duration === 'i')
            system.duration = 'instant';
        else if (duration === 'p')
            system.duration = 'permanent';
    }

    private prepareAction(system: BlankItem<'spell'>['system']) {
        system.action.type = 'varies';
        system.action.skill = 'spellcasting';
        system.action.attribute = 'magic';
    }

    private handleSpellTypeSpecifics(system: BlankItem<'spell'>['system'], itemData: ExtractItemType<'spells', 'spell'>) {
        const category = itemData.category_english.toLowerCase();
        if (itemData.descriptors_english) {
            const desc = itemData.descriptors_english.toLowerCase();
            if (category === 'combat') {
                this.handleCombatSpellSpecifics(system, desc, itemData.damage_english)
            }
            if (category === 'detection') {
                this.handleDetectionSpellSpecifics(system, desc)
            }
            if (category === 'illusion') {
                this.handleIllusionSpellSpecifics(system, desc)
            }
            if (category === 'manipulation') {
                this.handleManipulationSpellSpecifics(system, desc)
            }
        }
    }

    private handleCombatSpellSpecifics(system: BlankItem<'spell'>['system'], desc: string, damage: string) {
        if (desc.includes('indirect')) {
            system.combat.type = 'indirect';
            system.action.opposed.type= 'defense';
        } else {
            system.combat.type = 'direct';
            if (system.type === 'mana') {
                system.action.opposed.type = 'soak';
                system.action.opposed.attribute = 'willpower'
            } else if (system.type === 'physical') {
                system.action.opposed.type = 'soak';
                system.action.opposed.attribute = 'body';
            }
        }

        if (/\d/.test(damage)) {
            system.action.damage.type.base = /[SG]/.exec(damage) !== null  ? 'stun' : 'physical' ;
            system.action.damage.type.value = system.action.damage.type.base;
        }
    }

    private handleDetectionSpellSpecifics(system: BlankItem<'spell'>['system'], desc: string) {
        system.detection.extended = desc.includes('extended');

        const split = desc.split(',');
        split.forEach((token) => {
            token = token || '';
            token = token.replace(' detection spell', '');
            if (!token) return;
            if (token.includes('area')) return;

            if (token.includes('passive'))
                system.detection.passive = true;
            else if (token.includes('active'))
                system.detection.passive = false;
            else if (token)
                system.detection.type = token.toLowerCase() as typeof system.detection.type;
        });
        if (!system.detection.passive) {
            system.action.opposed.type = 'custom';
            system.action.opposed.attribute = 'willpower';
            system.action.opposed.attribute2 = 'logic';
        }
    }

    private handleIllusionSpellSpecifics(system: BlankItem<'spell'>['system'], desc: string) {
        const split = desc.split(',');
        split.forEach((token) => {
            token = token || '';
            token = token.replace(' illusion spell', '');
            if (!token) return;
            if (token.includes('area')) return;

            if (token.includes('sense'))
                system.illusion.sense = token.toLowerCase() as typeof system.illusion.sense;
            else if (token)
                system.illusion.type = token.toLowerCase() as typeof system.illusion.type;
        });
        if (system.type === 'mana') {
            system.action.opposed.type = 'custom';
            system.action.opposed.attribute = 'willpower';
            system.action.opposed.attribute2 = 'logic';
        } else {
            system.action.opposed.type = 'custom';
            system.action.opposed.attribute = 'intuition';
            system.action.opposed.attribute2 = 'logic';
        }
    }

    private handleManipulationSpellSpecifics(system: BlankItem<'spell'>['system'], desc: string){
        const keywords = desc.split(',').map(keyword => keyword.trim());
        system.manipulation.environmental = keywords.includes('environmental');
        system.manipulation.physical = keywords.includes('physical');
        system.manipulation.mental = keywords.includes('mental');
        system.manipulation.damaging = keywords.includes('damaging');

        if (system.manipulation.mental) {
            system.action.opposed.type = 'custom';
            system.action.opposed.attribute = 'willpower';
            system.action.opposed.attribute2 = 'logic';
        }
        if (system.manipulation.physical) {
            system.action.opposed.type = 'custom';
            system.action.opposed.attribute = 'body';
            system.action.opposed.attribute2 = 'strength';
        }
        if (system.manipulation.damaging)
            system.action.opposed.type = 'soak';
    }
}
