import { VersionMigration } from '../VersionMigration';

/**
 * Repair spirits imported with Essence 0, which left them without Immunity to Normal Weapons.
 * Their Essence follows Force again, as the spirit presets define it.
 * Give resisted spells and preparations their own opposed test, so effects can target it.
 *
 * Correct the defense of IC attacks taken from the compendium with wrong values. These had no effect
 * while opposed tests ignored the configured attributes. Changed defenses are left alone.
 *
 * Thread imported complex forms with Software instead of Compiling. See SR5#250.
 */
export class Version0_38_2 extends VersionMigration {
    readonly TargetVersion = '0.38.2';

    // Compendium id, the attribute it was shipped with and the attribute to defend with. SR5#248, DT#76, KC#68
    private static readonly icDefenses = {
        'acid': { id: 'jcc9or6rjlSw7xhn', from: '', to: 'willpower' },
        'blaster': { id: '2QszeZgotxb4QJPa', from: 'intuition', to: 'logic' },
        'blue goo': { id: 'GEzglPiLS2oDoDdd', from: '', to: 'logic' },
        'crash': { id: '4mbZk7QT5X9irZK9', from: 'logic', to: 'intuition' },
        'shocker': { id: 'dxVmVkI0a7Oah1Ju', from: 'initiation', to: 'intuition' },
    } as const;

    private static outdatedICDefense(item: Readonly<any>) {
        const action = item?.system?.action;
        if (item?.type !== 'action' || action?.attribute !== 'rating' || action.attribute2 !== 'rating') return;

        // Chummer adds IC to the name.
        const name = String(item.name ?? '').toLowerCase().replace(/ ic$/, '');
        const source = String(item._stats?.compendiumSource ?? item.flags?.core?.sourceId ?? '');
        const [, defense] = Object.entries(this.icDefenses)
            .find(([icName, { id }]) => icName === name || source === `Compendium.shadowrun5e.sr5e-ic-actions.Item.${id}`) ?? [];
        if (!defense) return;

        const { test, skill, attribute, attribute2 } = action.opposed ?? {};
        const unchanged = !skill && (attribute ?? '') === defense.from && (attribute2 ?? '') === (defense.from && 'firewall')
            && (test || 'MatrixDefenseTest') === 'MatrixDefenseTest';
        return unchanged ? defense : undefined;
    }

    private static resistedSpell(item: Readonly<any>) {
        return (item?.type === 'spell' || item?.type === 'preparation')
            && ['detection', 'health', 'illusion', 'manipulation'].includes(item.system?.category)
            && item.system.action?.opposed?.test === 'OpposedTest';
    }

    private static compiledComplexForm(item: Readonly<any>) {
        return item?.type === 'complex_form' && item.system?.action?.skill === 'compiling';
    }

    override handlesItem(item: Readonly<any>) {
        return Version0_38_2.compiledComplexForm(item) || Version0_38_2.resistedSpell(item)
            || !!Version0_38_2.outdatedICDefense(item);
    }

    override migrateItem(item: any): void {
        if (Version0_38_2.compiledComplexForm(item)) {
            item.system.action.skill = 'software';
            return;
        }

        if (Version0_38_2.resistedSpell(item)) {
            item.system.action.opposed.test = 'SpellResistTest';
            return;
        }

        const defense = Version0_38_2.outdatedICDefense(item);
        if (!defense) return;

        item.system.action.opposed = {
            ...item.system.action.opposed,
            test: 'MatrixDefenseTest', attribute: defense.to, attribute2: 'firewall',
        };
    }

    override handlesActor(actor: Readonly<any>) {
        const essence = actor?.system?.attributes?.essence;
        return actor?.type === 'spirit'
            && essence?.applies_special === false
            && !Number(essence.base);
    }

    override migrateActor(actor: any): void {
        const essence = actor.system.attributes.essence;
        essence.applies_special = true;
        essence.base = 0;
    }
}
