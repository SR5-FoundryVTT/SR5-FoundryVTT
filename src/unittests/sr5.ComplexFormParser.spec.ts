import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { ComplexFormParser } from '../module/apps/itemImport/parser/complex-form/ComplexFormParser';
import { Complexform } from '../module/apps/itemImport/schema/ComplexformsSchema';

class TestComplexFormParser extends ComplexFormParser {
    public override getSystem(jsonData: Complexform) {
        return super.getSystem(jsonData);
    }
}

export const complexFormParserTesting = (context: QuenchBatchContext) => {
    const { describe, it } = context;
    const assert: Chai.AssertStatic = context.assert;

    describe('Complex Form Parser', () => {
        it('threads imported complex forms with Software and Resonance', () => {
            const cleaner = {
                name: { _TEXT: 'Cleaner' }, target: { _TEXT: 'Persona' },
                duration: { _TEXT: 'P' }, fv: { _TEXT: 'L+1' },
            } as unknown as Complexform;

            const { action } = new TestComplexFormParser().getSystem(cleaner);

            assert.strictEqual(action.skill, 'software');
            assert.strictEqual(action.attribute, 'resonance');
        });
    });
};
