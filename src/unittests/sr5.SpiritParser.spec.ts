import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { SpiritParser } from '../module/apps/itemImport/parser/metatype/SpiritParser';
import { Metatype } from '../module/apps/itemImport/schema/MetatypeSchema';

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
