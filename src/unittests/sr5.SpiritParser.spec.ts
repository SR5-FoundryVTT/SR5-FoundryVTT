import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { SpiritParser } from '../module/apps/itemImport/parser/metatype/SpiritParser';
import { Metatype } from '../module/apps/itemImport/schema/MetatypeSchema';
import { CritterParser } from '../module/apps/itemImport/parser/metatype/CritterParser';

class TestCritterParser extends CritterParser {
    public override getSystem(jsonData: Metatype) {
        return super.getSystem(jsonData);
    }
}

/** A Chummer critter entry. Movement rates are given for ground, water and air. */
function critter(overrides: Record<string, string>): Metatype {
    const values: Record<string, string> = {
        name: 'Critter', category: 'Mundane Critters',
        bodmin: '4', agimin: '3', reamin: '4', strmin: '4',
        wilmin: '3', logmin: '2', intmin: '4', chamin: '3',
        edgmin: '3', essmin: '6', essmax: '6', inimin: '8',
        ...overrides,
    };
    return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { _TEXT: value }])) as unknown as Metatype;
}

class TestSpiritParser extends SpiritParser {
    public override getSystem(jsonData: Metatype) {
        return super.getSystem(jsonData);
    }
    public override getEssenceEffect(jsonData: Metatype) {
        return super.getEssenceEffect(jsonData);
    }
}

/**
 * A Chummer spirit entry. Chummer gives spirits an Essence range of 0 to F.
 */
function spiritOfFire(overrides: Record<string, string> = {}): Metatype {
    const values: Record<string, string> = {
        name: 'Spirit of Fire', category: 'Spirits',
        bodmin: 'F+1', agimin: 'F+2', reamin: 'F+3', strmin: 'F-2',
        wilmin: 'F', logmin: 'F', intmin: 'F+1', chamin: 'F',
        magmin: 'F', essmin: '0', essmax: 'F',
        inimin: '(F*2)+3', edgmin: 'F/2',
        ...overrides,
    };
    return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { _TEXT: value }])) as unknown as Metatype;
}

export const spiritParserTesting = (context: QuenchBatchContext) => {
    const { describe, it } = context;
    const assert: Chai.AssertStatic = context.assert;
    const parser = new TestSpiritParser();

    describe('Movement', () => {
        const movementOf = (jsonData: Metatype) => {
            const system = new TestCritterParser().getSystem(jsonData);
            const actor = new CONFIG.Actor.documentClass({ name: '#QUENCH', type: 'character', system } as Actor.CreateData<'character'>);
            const { walk, run } = (actor.system as Actor.SystemOfType<'character'>).movement;
            return [walk.value, run.value];
        };

        it('uses the rates of the critter', () => {
            // Dog and Horse (SR5 p. 402)
            assert.deepEqual(movementOf(critter({ walk: '2/1/0', run: '8/0/0' })), [6, 24]);
            assert.deepEqual(movementOf(critter({ agimin: '5', walk: '3/1/0', run: '10/0/0' })), [15, 50]);
        });

        it('keeps the usual rates when Chummer gives none', () => {
            assert.deepEqual(movementOf(critter({})), [6, 12]);
        });

        it('uses the rates in water or air for a critter that does not walk', () => {
            assert.deepEqual(movementOf(critter({ walk: '0/3/0', run: '0/8/0' })), [9, 24]);
            assert.deepEqual(movementOf(critter({ walk: '0/0/2', run: '0/0/6' })), [6, 18]);
        });
    });

    describe('Spirit attributes', () => {
        it('lets Essence follow Force when Chummer gives an Essence range of 0 to F', () => {
            const system = parser.getSystem(spiritOfFire());

            assert.isTrue(system.attributes.essence.applies_special);
            assert.strictEqual(system.attributes.essence.base, 0);
        });

        it('lets Essence follow Force when Chummer gives a constant Essence', () => {
            const system = parser.getSystem(spiritOfFire({ essmax: '6' }));

            assert.isTrue(system.attributes.essence.applies_special);
            assert.strictEqual(system.attributes.essence.base, 0);
        });

        it('adds an effect that sets a constant Essence', () => {
            const effect = parser.getEssenceEffect(spiritOfFire({ essmax: '6' }));

            assert.isDefined(effect);
            const change = (effect!.system as any).changes[0];
            assert.strictEqual(change.key, 'system.attributes.essence');
            assert.strictEqual(change.type, 'override');
            assert.strictEqual(change.value, '6');
        });

        it('adds no effect when Essence follows Force', () => {
            assert.isUndefined(parser.getEssenceEffect(spiritOfFire()));
        });

        it('keeps Force offsets on the other attributes', () => {
            const system = parser.getSystem(spiritOfFire());

            assert.isTrue(system.attributes.strength.applies_special);
            assert.strictEqual(system.attributes.strength.base, -2);
            assert.isTrue(system.attributes.magic.applies_special);
        });
    });
};
