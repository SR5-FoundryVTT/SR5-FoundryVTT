import { QuenchBatchContext } from "@ethaks/fvtt-quench";
import { MatrixRules } from "../module/rules/MatrixRules";

export const shadowrunMatrix = (context: QuenchBatchContext) => {
    const { describe, it } = context;
    const assert: Chai.AssertStatic = context.assert;

    describe('Matrix Rules', () => {
        it('calculate IC device rating', () => {
            let hostRating = 5;
            assert.strictEqual(MatrixRules.getICDeviceRating(hostRating), hostRating);
            // Negative values shouldn't break the system.
            hostRating = -1;
            assert.strictEqual(MatrixRules.getICDeviceRating(hostRating), 0);
        });

        it('calculate IC condition monitor', () => {
            // 8 is the minimum value possible
            assert.strictEqual(MatrixRules.getConditionMonitor(0), 8);
            // Check round up
            assert.strictEqual(MatrixRules.getConditionMonitor(1), 9);
            // Check no rounding
            assert.strictEqual(MatrixRules.getConditionMonitor(4), 10);
            // Negative values shouldn't break the system.
            assert.strictEqual(MatrixRules.getConditionMonitor(-1), 8);
        });

        it('calculate IC matrix initiative base', () => {
            // 0 is the minimum value possible
            assert.strictEqual(MatrixRules.getICInitiativeBase(0), 0);
            assert.strictEqual(MatrixRules.getICInitiativeBase(-3), 0);
            // Check expected value scaling
            assert.strictEqual(MatrixRules.getICInitiativeBase(1), 2);
            assert.strictEqual(MatrixRules.getICInitiativeBase(2), 4);
            assert.strictEqual(MatrixRules.getICInitiativeBase(3), 6);
            assert.strictEqual(MatrixRules.getICInitiativeBase(12), 24);
        });

        it('calculate IC matrix initiative dice', () => {
            // 4 is the only value possible
            assert.strictEqual(MatrixRules.getICInitiativeDice(), 4);
        });

        it('calculate meat attribute base with the host rating', () => {
            // 0 is the minimum value possible
            assert.strictEqual(MatrixRules.getICMeatAttributeBase(0), 0);
            assert.strictEqual(MatrixRules.getICMeatAttributeBase(-3), 0);

            // All other values should equal
            assert.strictEqual(MatrixRules.getICMeatAttributeBase(3), 3);
            assert.strictEqual(MatrixRules.getICMeatAttributeBase(27), 27);
        });

        it('disallow invalid marks counters', () => {
            assert.isTrue(MatrixRules.isValidMarksCount(0));
            assert.isTrue(MatrixRules.isValidMarksCount(1));
            assert.isTrue(MatrixRules.isValidMarksCount(2));
            assert.isTrue(MatrixRules.isValidMarksCount(3));

            assert.isFalse(MatrixRules.isValidMarksCount(-1));
            assert.isFalse(MatrixRules.isValidMarksCount(4));

            assert.isFalse(MatrixRules.isValidMarksCount(1.5));
        });

        it('return valid marks counts', () => {
            assert.strictEqual(MatrixRules.getValidMarksCount(-1), MatrixRules.minMarksCount());
            assert.strictEqual(MatrixRules.getValidMarksCount(0), 0);
            assert.strictEqual(MatrixRules.getValidMarksCount(1), 1);
            assert.strictEqual(MatrixRules.getValidMarksCount(2), 2);
            assert.strictEqual(MatrixRules.getValidMarksCount(3), 3);
            assert.strictEqual(MatrixRules.getValidMarksCount(4), MatrixRules.maxMarksCount());
        });

        it('return expected host matrix attribute ratings', () => {
            assert.deepEqual(MatrixRules.hostMatrixAttributeRatings(1), [1, 2, 3, 4]);
            assert.deepEqual(MatrixRules.hostMatrixAttributeRatings(2), [2, 3, 4, 5]);
            assert.deepEqual(MatrixRules.hostMatrixAttributeRatings(10), [10, 11, 12, 13]);
        });

        it('calculate the maximum amount of PAN slaves from device rating', () => {
            assert.strictEqual(MatrixRules.maxPANSlaves(0), 0);
            assert.strictEqual(MatrixRules.maxPANSlaves(1), 3);
            assert.strictEqual(MatrixRules.maxPANSlaves(2), 6);
            assert.strictEqual(MatrixRules.maxPANSlaves(6), 18);
        });

        it('validate PAN slave counts against device rating', () => {
            assert.isTrue(MatrixRules.validPANSlaveCount(0, 0));
            assert.isTrue(MatrixRules.validPANSlaveCount(1, 3));
            assert.isTrue(MatrixRules.validPANSlaveCount(2, 5));

            assert.isFalse(MatrixRules.validPANSlaveCount(1, 4));
            assert.isFalse(MatrixRules.validPANSlaveCount(2, 7));
        });

        it('resist biofeedback with willpower and firewall', () => {
            assert.deepEqual(MatrixRules.biofeedbackResistAction(), { attribute: 'willpower', attribute2: 'firewall' });
        });

        it('resist biofeedback with willpower only when the device is destroyed', () => {
            assert.deepEqual(MatrixRules.biofeedbackResistAction(true), { attribute: 'willpower', attribute2: '' });
        });

        it('show icons in a host only to icons of the same host', () => {
            assert.isTrue(MatrixRules.iconIsVisibleOnNetwork('host-a', 'host-a'));
            assert.isFalse(MatrixRules.iconIsVisibleOnNetwork('host-a', 'host-b'), 'another host');
            assert.isFalse(MatrixRules.iconIsVisibleOnNetwork(null, 'host-a'), 'grid or no network viewer');
            assert.isFalse(MatrixRules.iconIsVisibleOnNetwork('host-a', null), 'host viewer, outside icon');
        });

        it('show icons on a grid and without a network to each other', () => {
            // A grid and no network both count as outside any host.
            assert.isTrue(MatrixRules.iconIsVisibleOnNetwork(null, null));
        });

        it('show IC only inside its own host', () => {
            assert.isTrue(MatrixRules.iconIsVisibleOnNetwork('host-a', 'host-a', true));
            assert.isFalse(MatrixRules.iconIsVisibleOnNetwork('host-a', 'host-b', true));
            assert.isFalse(MatrixRules.iconIsVisibleOnNetwork(null, null, true), 'IC without a host');
            assert.isFalse(MatrixRules.iconIsVisibleOnNetwork(null, 'host-a', true));
        });
    })
};
