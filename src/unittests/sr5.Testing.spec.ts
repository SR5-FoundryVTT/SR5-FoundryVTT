import { SR5TestFactory } from "./utils";
import { QuenchBatchContext } from "@ethaks/fvtt-quench";
import { TestCreator } from "../module/tests/TestCreator";
import { DataDefaults } from "@/module/data/DataDefaults";
import { ModifiableValue } from "@/module/mods/ModifiableValue";
import { FLAGS, SYSTEM_NAME } from "../module/constants";
import { SpellCastingTest } from "@/module/tests/SpellCastingTest";
import { SuccessTest } from "@/module/tests/SuccessTest";
import { SR5Roll } from "@/module/rolls/SR5Roll";
import { OpposedTest } from "@/module/tests/OpposedTest";
import { NaturalRecoveryStunTest } from "@/module/tests/NaturalRecoveryStunTest";
import { NaturalRecoveryPhysicalTest } from "@/module/tests/NaturalRecoveryPhysicalTest";
import { TestDialog } from "../module/apps/dialogs/TestDialog";
import { DrainTest } from "@/module/tests/DrainTest";
import { FadeTest } from "@/module/tests/FadeTest";
import { RitualSpellcastingTest } from "@/module/tests/RitualSpellcastingTest";
import { CompileSpriteTest } from "@/module/tests/CompileSpriteTest";
import { SummonSpiritTest } from "@/module/tests/SummonSpiritTest";
import { ComplexFormTest } from "@/module/tests/ComplexFormTest";
import { SkillTest } from "@/module/tests/SkillTest";
import { SR5Actor } from "@/module/actor/SR5Actor";
import { SR5Item } from "@/module/item/SR5Item";

export const shadowrunTesting = (context: QuenchBatchContext) => {
    const factory = new SR5TestFactory();
    const { describe, it, after } = context;
    const assert: Chai.AssertStatic = context.assert;

    after(async () => { await factory.destroy(); });

    describe('SuccessTest', () => {
        it('allows multiple test dialogs to remain open', async () => {
            const firstTest = TestCreator.fromPool({ pool: 10 }, { showMessage: false, showDialog: true });
            const secondTest = TestCreator.fromPool({ pool: 8 }, { showMessage: false, showDialog: true });
            const firstDialog = new TestDialog(firstTest);
            const secondDialog = new TestDialog(secondTest);

            try {
                await Promise.all([
                    firstDialog.render({ force: true }),
                    secondDialog.render({ force: true }),
                ]);

                assert.notEqual(firstDialog.id, secondDialog.id);
                assert.exists(document.getElementById(firstDialog.id));
                assert.exists(document.getElementById(secondDialog.id));
            } finally {
                await Promise.all([firstDialog.close(), secondDialog.close()]);
            }
        });

        it('accept the roll mode names from before Foundry v14', () => {
            const modes = { publicroll: 'public', gmroll: 'gm', blindroll: 'blind', selfroll: 'self', gm: 'gm' };
            for (const [rollMode, expected] of Object.entries(modes)) {
                const test = TestCreator.fromPool({ pool: 1 }, { rollMode: rollMode as ChatMessage.Mode });
                assert.strictEqual(test.data.options?.rollMode as string, expected, rollMode);
            }
        });

        it('evaluate a roll from action data', async () => {
            const action = await factory.createItem({
                type: 'action',
                system: {
                    action: {
                        test: 'SuccessTest',
                        type: 'simple',
                        attribute: 'body',
                        skill: 'automatics',
                        limit: {
                            base: 1,
                            value: 1,
                            attribute: 'physical',
                        },
                        threshold: {
                            base: 1,
                            value: 1,
                        },
                        damage: {
                            ap: { value: 5, base: 5 },
                            base: 5,
                            type: { value: 'physical', base: 'physical' },
                            value: 5
                        }
                    }
                },
            });

            const actor = await factory.createActor({
                type: 'character',
                system: {
                    attributes: { body: { base: 5 }, strength: { base: 1 }, reaction: { base: 1 } },
                }
            }, { skipDefaultSkills: true });
            await actor.createEmbeddedDocuments('Item', [
                {
                    type: 'skill',
                    name: 'Automatics',
                    system: {
                        type: 'skill',
                        skill: {
                            attribute: 'agility',
                            rating: 45
                        }
                    }
                }
            ]);

            const test = await TestCreator.fromItem(action, actor, {showMessage: false, showDialog: false});

            // For a broken test just fail.v
            if (!test) assert.strictEqual(true, false);

            // Evaluate a working test.
            if (test) {
                await test.evaluate();

                assert.strictEqual(test.pool.value, 50); // 5 body, 45 automatics
                assert.strictEqual(test.threshold.value, 1); // 1
                assert.strictEqual(test.limit.value, 4); // 4 Physical + 1

                // TODO: Implement mocking for SR5Roll to test none-random results
            }
        });

        it('evaluate a roll from simple pool data', async () => {
            const test = TestCreator.fromPool({pool: 10}, {showMessage: false, showDialog: false});
            await test.evaluate();

            assert.strictEqual(test.pool.value, 10);
        });

        describe('outcome hits', () => {
            it('reports the rolled hits for a normal test', () => {
                const test = TestCreator.fromPool({ pool: 10 }, { showMessage: false, showDialog: false });

                assert.isFalse(test.extended);
                assert.strictEqual(test.outcomeHits, test.hits);
            });

            it('reports the accumulated hits for an extended test', () => {
                const test = TestCreator.fromPool({ pool: 10 }, { showMessage: false, showDialog: false });
                test.data.extendedInterval = { value: 30, unit: 'minutes' };

                assert.isTrue(test.extended);
                assert.strictEqual(test.outcomeHits, test.extendedHits);
            });
        });

        describe('outcome label visibility', () => {
            it('shows a generic failure verdict without a threshold', () => {
                const test = TestCreator.fromPool({ pool: 10 }, { showMessage: false, showDialog: false });

                assert.isFalse(test.hasThreshold);
                assert.strictEqual(test.failureLabel, 'SR5.TestResults.Failure');
                assert.isTrue(test.showsFailureOutcome);
            });

            it('never shows the Results placeholder, threshold or not', () => {
                const test = TestCreator.fromPool(
                    { pool: 10, threshold: 3 }, { showMessage: false, showDialog: false });
                Object.defineProperty(test, 'failureLabel', { get: () => 'SR5.TestResults.Results' });

                assert.isTrue(test.hasThreshold);
                assert.isFalse(test.showsFailureOutcome);
            });
        });

        describe('chat card verdict band', () => {
            const renderCard = async (test: SuccessTest): Promise<HTMLElement> => {
                const html = await foundry.applications.handlebars.renderTemplate(
                    'systems/shadowrun5e/dist/templates/rolls/success-test-message.hbs',
                    await test._prepareMessageTemplateData());
                const wrapper = document.createElement('div');
                wrapper.innerHTML = html;
                return wrapper;
            };
            const codeLine = (card: HTMLElement) => card.querySelector('.test-code')?.textContent ?? '';

            // The card prints term names without their values, so a zero threshold would be empty parens.
            it('omits the threshold group when the threshold totals zero', async () => {
                const test = TestCreator.fromPool({ pool: 10 }, { showMessage: false, showDialog: false });
                ModifiableValue.addUniqueBase(test.data.threshold, 'SR5.StunTrack', 0);

                assert.lengthOf(test.codeTerms.threshold, 1);
                assert.isFalse(test.hasThreshold);

                assert.notInclude(codeLine(await renderCard(test)), '(');
            });

            it('renders the threshold group when the threshold applies', async () => {
                const test = TestCreator.fromPool(
                    { pool: 10, threshold: 3 }, { showMessage: false, showDialog: false });

                assert.isTrue(test.hasThreshold);

                assert.include(codeLine(await renderCard(test)), '(3)');
            });

            it('marks a critical glitch even when the test shows a success verdict', async () => {
                const test = TestCreator.fromPool(
                    { pool: 10, threshold: 1 }, { showMessage: false, showDialog: false });
                test.data.values.hits = DataDefaults.createData(
                    'value_field', { label: 'SR5.Hits', base: 2, value: 2 });
                Object.defineProperty(test, 'criticalGlitched', { get: () => true });

                assert.isTrue(test.showSuccessLabel);

                const band = (await renderCard(test)).querySelector('.card-test-content--status');
                assert.exists(band?.querySelector('.glitch-content--critical'));
                assert.include(band?.textContent ?? '', game.i18n.localize('SR5.GlitchCritical'));
                assert.equal(band?.querySelector('.test-outcome-hits-value')?.textContent, '2');
            });
        });

        describe('description control visibility', () => {
            it('hides the control when there is nothing to show', async () => {
                const test = TestCreator.fromPool({ pool: 10 }, { showMessage: false, showDialog: false });

                assert.isFalse(test._hasDescriptionContent(''));
                assert.isFalse(test._hasDescriptionContent({ description: { value: '  ' } }));

                const templateData = await test._prepareMessageTemplateData();
                assert.isTrue(test._canShowDescription);
                assert.isFalse(templateData.showDescription);
            });

            it('keeps the control for description text or properties', () => {
                const test = TestCreator.fromPool({ pool: 10 }, { showMessage: false, showDialog: false });

                assert.isTrue(test._hasDescriptionContent({ description: { value: '<p>Text</p>' } }));
                assert.isTrue(test._hasDescriptionContent({ properties: ['Semi-Auto'] }));
            });
        });

        describe('limit usage UI state', () => {
            const COMMON_PARTIAL = 'systems/shadowrun5e/dist/templates/apps/dialogs/parts/success-test-common.hbs';

            // Extract just the limit field's input element from the rendered dialog markup.
            const renderLimitInput = async (test): Promise<string> => {
                const html = await foundry.applications.handlebars.renderTemplate(
                    COMMON_PARTIAL, {
                        test, expandedPaths: [],
                        rollModes: CONFIG.ChatMessage.modes, rollMode: game.settings.get('core', 'messageMode') 
                    }
                );
                return (/<input[^>]*name="test\.data\.limit"[^>]*>/.exec(html))?.[0] ?? '';
            };
            const manualLimitOverride = (test: SuccessTest) =>
                test.limit.changes.find(change => change.name === 'SR5.ManualOverride');

            it('renders an applied limit (>0) as a normal editable number', async () => {
                const test = TestCreator.fromPool({ pool: 10, limit: 3 }, { showMessage: false, showDialog: false });
                assert.deepEqual(test.limitUsage, { infinity: false, disabled: false });

                const input = await renderLimitInput(test);
                assert.include(input, 'type="number"');
                assert.include(input, 'value="3"');
                assert.notInclude(input, 'limit-infinity');
                assert.notInclude(input, 'disabled');
            });

            it('renders a disabled infinity field when Push The Limit is active', async () => {
                const test = TestCreator.fromPool({ pool: 10, limit: 3 }, { showMessage: false, showDialog: false });
                test.data.pushTheLimit = true;
                assert.deepEqual(test.limitUsage, { infinity: true, disabled: true });

                const input = await renderLimitInput(test);
                assert.include(input, 'class="limit-infinity"');
                assert.include(input, 'value="∞"');
                assert.include(input, 'disabled');
                assert.include(input, 'data-tooltip="SR5.Tooltips.Test.LimitIgnored"');
            });

            it('renders a disabled infinity field when global limits are disabled', async () => {
                const previous = game.settings.get(SYSTEM_NAME, FLAGS.ApplyLimits);
                await game.settings.set(SYSTEM_NAME, FLAGS.ApplyLimits, false);
                try {
                    const test = TestCreator.fromPool({ pool: 10, limit: 3 }, { showMessage: false, showDialog: false });
                    assert.deepEqual(test.limitUsage, { infinity: true, disabled: true });

                    const input = await renderLimitInput(test);
                    assert.include(input, 'class="limit-infinity"');
                    assert.include(input, 'value="∞"');
                    assert.include(input, 'disabled');
                    assert.include(input, 'data-tooltip="SR5.Tooltips.Test.LimitIgnored"');
                } finally {
                    await game.settings.set(SYSTEM_NAME, FLAGS.ApplyLimits, previous);
                }
            });

            it('renders a literal 0 limit as an editable infinity field', async () => {
                const test = TestCreator.fromPool({ pool: 10, limit: 0 }, { showMessage: false, showDialog: false });
                assert.deepEqual(test.limitUsage, { infinity: true, disabled: false });

                const input = await renderLimitInput(test);
                assert.include(input, 'class="limit-infinity"');
                assert.include(input, 'value="∞"');
                assert.notInclude(input, 'disabled');
            });

            it('resets the limit to its computed value when the field is emptied', () => {
                const test = TestCreator.fromPool({ pool: 10, limit: 4 }, { showMessage: false, showDialog: false });
                const dialog = new TestDialog(test, [], {});

                // Override the limit, then clear the field to revert back to the computed value.
                dialog._updateData({ 'test.data.limit': '7' });
                assert.strictEqual(test.limit.value, 7);

                dialog._updateData({ 'test.data.limit': '' });
                assert.strictEqual(test.limit.value, 4);
                assert.isUndefined(manualLimitOverride(test));
            });

            it('submits the infinity symbol as an explicit 0 limit', () => {
                const test = TestCreator.fromPool({ pool: 10, limit: 4 }, { showMessage: false, showDialog: false });
                const dialog = new TestDialog(test, [], {});

                dialog._updateData({ 'test.data.limit': '7' });
                dialog._updateData({ 'test.data.limit': '∞' });
                assert.strictEqual(test.limit.value, 0);
                assert.strictEqual(manualLimitOverride(test)?.value, 0);
            });

            it('keeps an explicit 0 limit and renders it as ∞', async () => {
                const test = TestCreator.fromPool({ pool: 10, limit: 4 }, { showMessage: false, showDialog: false });
                const dialog = new TestDialog(test, [], {});

                dialog._updateData({ 'test.data.limit': '0' });
                assert.strictEqual(test.limit.value, 0);
                assert.strictEqual(manualLimitOverride(test)?.value, 0);
                assert.deepEqual(test.limitUsage, { infinity: true, disabled: false });

                const input = await renderLimitInput(test);
                assert.include(input, 'class="limit-infinity"');
                assert.include(input, 'value="∞"');
            });

            it('applies a numeric limit entry as an override', () => {
                const test = TestCreator.fromPool({ pool: 10, limit: 0 }, { showMessage: false, showDialog: false });
                const dialog = new TestDialog(test, [], {});

                dialog._updateData({ 'test.data.limit': '5' });
                assert.strictEqual(test.limit.value, 5);
            });

            it('ignores invalid non-empty limit text', () => {
                const test = TestCreator.fromPool({ pool: 10, limit: 4 }, { showMessage: false, showDialog: false });
                const dialog = new TestDialog(test, [], {});

                dialog._updateData({ 'test.data.limit': '6' });
                assert.strictEqual(test.limit.value, 6);

                dialog._updateData({ 'test.data.limit': 'not a number' });
                assert.strictEqual(test.limit.value, 6);
                assert.strictEqual(manualLimitOverride(test)?.value, 6);
            });
        });

        describe('threshold usage UI state', () => {
            const COMMON_PARTIAL = 'systems/shadowrun5e/dist/templates/apps/dialogs/parts/success-test-common.hbs';

            const renderThresholdInput = async (test): Promise<string> => {
                const html = await foundry.applications.handlebars.renderTemplate(
                    COMMON_PARTIAL, {
                        test, expandedPaths: [],
                        rollModes: CONFIG.ChatMessage.modes, rollMode: game.settings.get('core', 'messageMode')
                    }
                );
                return (/<input[^>]*name="test\.data\.threshold"[^>]*>/.exec(html))?.[0] ?? '';
            };
            const manualThresholdOverride = (test: SuccessTest) =>
                test.threshold.changes.find(change => change.name === 'SR5.ManualOverride');

            it('renders an applied threshold (>0) as a normal editable number', async () => {
                const test = TestCreator.fromPool({ pool: 10, threshold: 3 }, { showMessage: false, showDialog: false });
                assert.deepEqual(test.thresholdUsage, { dash: false });

                const input = await renderThresholdInput(test);
                assert.include(input, 'type="number"');
                assert.include(input, 'value="3"');
                assert.notInclude(input, 'threshold-dash');
                assert.notInclude(input, 'disabled');
            });

            it('renders a literal 0 threshold as an editable dash field', async () => {
                const test = TestCreator.fromPool({ pool: 10, threshold: 0 }, { showMessage: false, showDialog: false });
                assert.deepEqual(test.thresholdUsage, { dash: true });

                const input = await renderThresholdInput(test);
                assert.include(input, 'class="threshold-dash"');
                assert.include(input, 'value="-"');
                assert.notInclude(input, 'disabled');
            });

            it('resets the threshold to its computed value when the field is emptied', () => {
                const test = TestCreator.fromPool({ pool: 10, threshold: 4 }, { showMessage: false, showDialog: false });
                const dialog = new TestDialog(test, [], {});

                dialog._updateData({ 'test.data.threshold': '7' });
                assert.strictEqual(test.threshold.value, 7);

                dialog._updateData({ 'test.data.threshold': '' });
                assert.strictEqual(test.threshold.value, 4);
                assert.isUndefined(manualThresholdOverride(test));
            });

            it('submits the dash as an explicit 0 threshold', () => {
                const test = TestCreator.fromPool({ pool: 10, threshold: 4 }, { showMessage: false, showDialog: false });
                const dialog = new TestDialog(test, [], {});

                dialog._updateData({ 'test.data.threshold': '7' });
                dialog._updateData({ 'test.data.threshold': '-' });
                assert.strictEqual(test.threshold.value, 0);
                assert.strictEqual(manualThresholdOverride(test)?.value, 0);
            });

            it('keeps an explicit 0 threshold and renders it as a dash', async () => {
                const test = TestCreator.fromPool({ pool: 10, threshold: 4 }, { showMessage: false, showDialog: false });
                const dialog = new TestDialog(test, [], {});

                dialog._updateData({ 'test.data.threshold': '0' });
                assert.strictEqual(test.threshold.value, 0);
                assert.strictEqual(manualThresholdOverride(test)?.value, 0);
                assert.deepEqual(test.thresholdUsage, { dash: true });

                const input = await renderThresholdInput(test);
                assert.include(input, 'class="threshold-dash"');
                assert.include(input, 'value="-"');
            });

            it('ignores invalid non-empty threshold text', () => {
                const test = TestCreator.fromPool({ pool: 10, threshold: 4 }, { showMessage: false, showDialog: false });
                const dialog = new TestDialog(test, [], {});

                dialog._updateData({ 'test.data.threshold': '6' });
                assert.strictEqual(test.threshold.value, 6);

                dialog._updateData({ 'test.data.threshold': 'not a number' });
                assert.strictEqual(test.threshold.value, 6);
                assert.strictEqual(manualThresholdOverride(test)?.value, 6);
            });
        });

        it('marks manual-priority changes as manual modifiers', () => {
            const valueField = DataDefaults.createData('value_field', {
                label: 'SR5.DicePool',
                base: 10,
            });

            ModifiableValue.add(valueField, 'Custom Modifier', 3, {
                type: 'add',
                priority: ModifiableValue.Priority.MANUAL,
            });

            const createdChange = valueField.changes.find(change => change.name === 'Custom Modifier');
            if (!createdChange) assert.fail('Expected manual-priority modifier to exist');
            if (!createdChange) return;

            assert.strictEqual(createdChange.priority, ModifiableValue.Priority.MANUAL);
            assert.isTrue(ModifiableValue.isManualChange(createdChange));
        });

        it('applies subtract changes when calculating totals', () => {
            const valueField = DataDefaults.createData('value_field', {
                label: 'SR5.DicePool',
                base: 10,
            });

            ModifiableValue.add(valueField, 'Penalty', 3, { type: 'subtract' });
            ModifiableValue.calcTotal(valueField);

            assert.strictEqual(valueField.value, 7);
            assert.strictEqual(valueField.changes[0].type, 'subtract');
        });

        it('buy hits uses floor(pool / 4) and has no glitches', async () => {
            const test = TestCreator.fromPool({ pool: 10, limit: 2, threshold: 1 }, { showMessage: false, showDialog: false });
            test.data.buyHits = true;

            await test.evaluate();

            assert.strictEqual(test.boughtHits, 2);
            assert.strictEqual(test.hits.value, 2);
            assert.strictEqual(test.glitches.value, 0);
            assert.strictEqual(test.netHits.value, 1);
        });

        describe('chat message rolls', () => {
            it('carries only the latest roll', async () => {
                const test = TestCreator.fromPool({ pool: 4 }, { showMessage: false, showDialog: false });
                await test.evaluate();
                const reroll = await new SR5Roll('2ds').evaluate();
                test.rolls.push(reroll);

                const messageData = await test._prepareMessageData('');

                assert.deepEqual(messageData.rolls, [reroll]);
            });

            it('carries no roll for an empty pool', async () => {
                const test = TestCreator.fromPool({ pool: 0 }, { showMessage: false, showDialog: false });
                await test.evaluate();

                const messageData = await test._prepareMessageData('');

                assert.deepEqual(messageData.rolls, []);
                assert.strictEqual(messageData.sound, CONFIG.sounds.notification);
            });

            it('carries no roll for bought hits', async () => {
                const test = TestCreator.fromPool({ pool: 8 }, { showMessage: false, showDialog: false });
                test.data.buyHits = true;
                await test.evaluate();

                const messageData = await test._prepareMessageData('');

                assert.deepEqual(messageData.rolls, []);
            });
        });

        it('buy hits allows push the limit but blocks second chance', () => {
            const test = TestCreator.fromPool({ pool: 8 }, { showMessage: false, showDialog: false });
            test.data.buyHits = true;

            assert.strictEqual(test.canPushTheLimit, true);
            assert.strictEqual(test.canSecondChance, false);
        });

        it('stores code term traces for labeled pool and limit parts', async () => {
            const actor = await factory.createActor({
                type: 'character',
                system: {
                    attributes: {
                        agility: { base: 3 },
                        body: { base: 3 },
                        strength: { base: 3 },
                        reaction: { base: 3 }
                    },
                }
            }, { skipDefaultSkills: true });

            await actor.createEmbeddedDocuments('Item', [
                {
                    type: 'skill',
                    name: 'Archery',
                    system: {
                        type: 'skill',
                        skill: {
                            attribute: 'agility',
                            rating: 4
                        }
                    }
                }
            ]);

            const action = DataDefaults.createData('action_roll', {
                test: 'SuccessTest',
                skill: 'archery',
                attribute: 'agility',
                spec: true,
                threshold: {
                    base: 3,
                    value: 3,
                },
                limit: {
                    attribute: 'physical',
                }
            });

            const test = await TestCreator.fromAction(action, actor, { showMessage: false, showDialog: false });
            if (!test) assert.fail('Expected success test to be created');
            if (!test) return;

            const traces = test.data.codeTermTraces;
            if (!traces) assert.fail('Expected code term traces to be present');
            if (!traces) return;

            assert.isAtLeast(traces.length, 3);

            assert.isTrue(traces.every(trace => {
                return typeof trace.tooltipSource === 'string'
                    && trace.valueField
                    && trace.tooltipSource.length > 0
                    && Array.isArray(trace.valueField.changes);
            }));

            assert.isTrue(test.codeTerms.pool.every(term => {
                return typeof term.tooltipSource === 'string' && term.tooltipSource.length > 0;
            }));
            assert.isTrue(test.codeTerms.pool.every(term => typeof term.valueText === 'string'));

            assert.isTrue(test.codeTerms.threshold.every(term => !term.tooltipSource));
        });

        it('creates structural test data without contextual values', () => {
            const data = SuccessTest.applyStructuralDefaults({});

            assert.isUndefined(data.type);
            assert.isUndefined(data.title);
            assert.isUndefined(data.sourceActorUuid);
            assert.isUndefined(data.sourceItemUuid);
            assert.isUndefined(data.sourceUuid);
            assert.isUndefined(data.targetUuids);
        });

        it('stamps subclass identity from structural test data', () => {
            const test = new SpellCastingTest({});

            assert.strictEqual(test.data.type, 'SpellCastingTest');
            assert.strictEqual(test.data.title, 'SR5.Tests.SpellCastingTest');
        });

        it('preserves subclass test identity through serialization and rehydration', async () => {
            const actor = await factory.createActor({
                type: 'character',
                system: {
                    attributes: {
                        magic: { base: 5 },
                        willpower: { base: 4 },
                        body: { base: 3 },
                        strength: { base: 3 },
                        reaction: { base: 3 }
                    },
                }
            });

            const action = DataDefaults.createData('action_roll', {
                test: 'SpellCastingTest',
                followed: { test: 'DrainTest' }
            });

            const test = await TestCreator.fromAction(action, actor, { showMessage: false, showDialog: false });
            assert.instanceOf(test, SpellCastingTest);
            assert.strictEqual(test?.data.type, 'SpellCastingTest');
            assert.strictEqual(test?.data.title, 'SR5.Tests.SpellCastingTest');

            const serialized = test?.toJSON().data;
            assert.strictEqual(serialized?.type, 'SpellCastingTest');

            const restored = serialized ? TestCreator.fromTestData(serialized) : undefined;
            assert.instanceOf(restored, SpellCastingTest);
            assert.strictEqual(restored?.canBeExtended, false);
        });

        it('keeps the stun recovery threshold fixed on extended rolls', async () => {
            const actor = await factory.createActor({
                type: 'character',
                system: {
                    track: {
                        stun: { value: 5 }
                    }
                }
            });

            const test = new NaturalRecoveryStunTest(TestCreator._minimalTestData(), { actor }, { showMessage: false, showDialog: false });
            test.prepareBaseValues();
            test.calculateBaseValues();

            assert.strictEqual(test.threshold.value, 5);

            await actor.update({ system: { track: { stun: { value: 2 } } } });

            const extendedData = foundry.utils.deepClone(test.data);
            extendedData.extendedRoll = true;
            const extendedTest = new NaturalRecoveryStunTest(extendedData, { actor }, { showMessage: false, showDialog: false });
            extendedTest.prepareBaseValues();
            extendedTest.calculateBaseValues();

            assert.strictEqual(extendedTest.threshold.value, 5);
        });

        it('keeps the physical recovery threshold fixed on extended rolls', async () => {
            const actor = await factory.createActor({
                type: 'character',
                system: {
                    track: {
                        physical: { value: 6 }
                    }
                }
            });

            const test = new NaturalRecoveryPhysicalTest(TestCreator._minimalTestData(), { actor }, { showMessage: false, showDialog: false });
            test.prepareBaseValues();
            test.calculateBaseValues();

            assert.strictEqual(test.threshold.value, 6);

            await actor.update({ system: { track: { physical: { value: 3 } } } });

            const extendedData = foundry.utils.deepClone(test.data);
            extendedData.extendedRoll = true;
            const extendedTest = new NaturalRecoveryPhysicalTest(extendedData, { actor }, { showMessage: false, showDialog: false });
            extendedTest.prepareBaseValues();
            extendedTest.calculateBaseValues();

            assert.strictEqual(extendedTest.threshold.value, 6);
        });

        it('evaluate an opposed roll from a opposed action', async () => {
            const action = await factory.createItem({
                type: 'action',
                system: {
                    action: {
                        test: 'SuccessTest',
                        type: 'simple',
                        attribute: 'body',
                        skill: 'automatics',
                        spec: false,
                        limit: {
                            base: 1,
                            value: 1,
                            attribute: 'physical',
                        },
                        threshold: {
                            base: 1,
                            value: 1,
                        },
                        opposed: {
                            type: 'custom',
                            test: 'OpposedTest',
                            attribute: 'reaction',
                            attribute2: 'intuition',
                            skill: '',
                            description: ''
                        }
                    }
                }
            });
            const actor = await factory.createActor({
                type: 'character',
                system: {
                    attributes: { body: { base: 5 } },
                    skills: { active: { automatics: { base: 45 } } }
                }
            });

            const test = await TestCreator.fromItem(action, actor, {showMessage: false, showDialog: false});

            if (test) {
                await test.toMessage();
            }
        });

        describe('opposed test ties', () => {
            const oppose = async (hits: number, opposedHits: number) => {
                const attacker = await factory.createActor({ type: 'character' });
                const defender = await factory.createActor({ type: 'character' });
                const action = await factory.createItem({
                    type: 'action',
                    system: { action: { test: 'SuccessTest', attribute: 'body', opposed: { test: 'OpposedTest', attribute: 'reaction' } } },
                    effects: [{ name: 'Target Effect', system: { targets: [{ id: 't', applyTo: 'targeted_actor' }] } }],
                } as any);

                const setHits = (test: SuccessTest, value: number) => {
                    test.rolls = [{ hits: value, glitches: 0, evaluated: () => true, toJSON: () => ({}) } as any];
                    test.data.evaluated = true;
                    test.calculateDerivedValues();
                };

                const options = { showMessage: false, showDialog: false };
                const test = await TestCreator.fromItem(action, attacker, options);
                await test!._prepareExecution();
                setHits(test!, hits);

                const data = await OpposedTest._getOpposedActionTestData(test!.data, defender, '');
                const opposed = new OpposedTest(data!, { actor: defender, source: defender }, options);
                await opposed._prepareExecution();
                setHits(opposed, opposedHits);
                await opposed.processResults();
                await opposed.afterTestComplete();

                return { opposed, defender };
            };

            it('is won by the defender when neither side has a hit', async () => {
                const { opposed, defender } = await oppose(0, 0);

                assert.isTrue(opposed.success);
                assert.isFalse(opposed.failure);
                assert.strictEqual(opposed.outcomeLabel, opposed.successLabel);
                assert.strictEqual(defender.effects.size, 0);
            });

            it('is won by the defender when both sides have the same hits', async () => {
                const { opposed, defender } = await oppose(2, 2);

                assert.isTrue(opposed.success);
                assert.strictEqual(defender.effects.size, 0);
            });

            it('is lost by the defender with fewer hits', async () => {
                const { opposed, defender } = await oppose(1, 0);

                assert.isFalse(opposed.success);
                assert.isTrue(opposed.failure);
                assert.strictEqual(defender.effects.size, 1);
            });
        });
    });

    describe('Drain and Fade resistance', () => {
        const options = { showMessage: false, showDialog: false };
        const createDrain = () => new DrainTest(TestCreator._minimalTestData(), {}, options);
        const createFade = () => new FadeTest(TestCreator._minimalTestData(), {}, options);

        it('resists a value entered by hand', async () => {
            const drain = createDrain();
            new TestDialog(drain, [], {})._updateData({ 'test.data.incomingDrain': 8 });
            drain.hits.value = 3;
            await drain.processResults();

            assert.strictEqual(drain.data.incomingDrain.value, 8);
            assert.strictEqual(drain.data.modifiedDrain.value, 5);

            const fade = createFade();
            new TestDialog(fade, [], {})._updateData({ 'test.data.incomingFade': 8 });
            fade.hits.value = 3;
            await fade.processResults();

            assert.strictEqual(fade.data.incomingFade.value, 8);
            assert.strictEqual(fade.data.modifiedFade.value, 5);
        });

        it('resists a value entered by hand again after restoring the test', async () => {
            const drain = createDrain();
            new TestDialog(drain, [], {})._updateData({ 'test.data.incomingDrain': 8 });
            const restoredDrain = new DrainTest(foundry.utils.deepClone(drain.data), {}, options);
            restoredDrain.calculateBaseValues();
            restoredDrain.hits.value = 3;
            await restoredDrain.processResults();

            assert.strictEqual(restoredDrain.data.modifiedDrain.value, 5);

            const fade = createFade();
            new TestDialog(fade, [], {})._updateData({ 'test.data.incomingFade': 8 });
            const restoredFade = new FadeTest(foundry.utils.deepClone(fade.data), {}, options);
            restoredFade.calculateBaseValues();
            restoredFade.hits.value = 3;
            await restoredFade.processResults();

            assert.strictEqual(restoredFade.data.modifiedFade.value, 5);
        });

        /** Choose a damage type in the rendered dialog, as a user would. */
        const chooseDamageType = async (test: SuccessTest, type: string) => {
            const dialog = new TestDialog(test);
            try {
                await dialog.render({ force: true });
                const select = Array.from(dialog.element.querySelectorAll('select'))
                    .find(element => Array.from(element.options).some(option => option.value === 'physical'));
                assert.exists(select);
                assert.strictEqual(select!.value, 'stun');
                select!.value = type;
                dialog.applyFormData();
            } finally {
                await dialog.close();
            }
        };

        it('applies the damage type chosen in the dialog', async () => {
            const drain = createDrain();
            await chooseDamageType(drain, 'physical');
            await drain.processResults();
            assert.strictEqual(drain.data.modifiedDrain.type.value, 'physical');

            const fade = createFade();
            await chooseDamageType(fade, 'physical');
            await fade.processResults();
            assert.strictEqual(fade.data.modifiedFade.type.value, 'physical');
        });

        it('deals Stun when rolled without a spell or complex form', async () => {
            const drain = createDrain();
            drain.calculateBaseValues();
            await drain.processResults();
            assert.strictEqual(drain.data.modifiedDrain.type.value, 'stun');

            const fade = createFade();
            fade.calculateBaseValues();
            await fade.processResults();
            assert.strictEqual(fade.data.modifiedFade.type.value, 'stun');
        });
    });

    describe('Ritual spellcasting', () => {
        const createRitual = async (data: { force: number, reagents?: number, lodge?: number }) => {
            const actor = await factory.createActor({
                type: 'character',
                system: { special: 'magic', attributes: { magic: { base: 6 } } }
            });
            return new RitualSpellcastingTest(
                { ...TestCreator._minimalTestData(), ...data }, { actor }, { showMessage: false, showDialog: false }
            );
        };

        const collectWarnings = async (callback: () => unknown): Promise<string[]> => {
            const notifications = ui.notifications as any;
            const warnings: string[] = [];
            notifications.warn = (message: string) => { warnings.push(message); };
            try {
                await callback();
            } finally {
                delete notifications.warn;
            }
            return warnings;
        };

        it('takes the Drain type from the hits of the leader and the value from the opposing hits', async () => {
            const ritual = await createRitual({ force: 4 });
            ritual.prepareBaseValues();

            ritual.hits.value = 8;
            ritual.calcDrain(1);
            assert.strictEqual(ritual.data.drainDamage.type.value, 'physical');
            assert.strictEqual(ritual.data.drainDamage.value, 2);

            ritual.hits.value = 3;
            ritual.calcDrain(7);
            assert.strictEqual(ritual.data.drainDamage.type.value, 'stun');
            assert.strictEqual(ritual.data.drainDamage.value, 14);
        });

        it('waits for the opposing test before resisting Drain or Fade', async () => {
            const original = TestCreator.fromFollowupTest;
            const followed: string[] = [];
            TestCreator.fromFollowupTest = async (test) => { followed.push(test.type); return undefined; };

            try {
                const ritual = await createRitual({ force: 4 });
                const ritualWarnings = await collectWarnings(() => ritual.executeFollowUpTest());
                assert.deepEqual(ritualWarnings, ['SR5.Warnings.RitualNotConcluded']);

                const compilation = new CompileSpriteTest(TestCreator._minimalTestData(), {}, { showMessage: false, showDialog: false });
                const compilationWarnings = await collectWarnings(() => compilation.executeFollowUpTest());
                assert.deepEqual(compilationWarnings, ['SR5.Warnings.CompilationNotConcluded']);
                assert.deepEqual(followed, []);

                ritual.data.drainReady = true;
                await ritual.executeFollowUpTest();
                compilation.data.fadeReady = true;
                await compilation.executeFollowUpTest();
                assert.deepEqual(followed, ['RitualSpellcastingTest', 'CompileSpriteTest']);
            } finally {
                TestCreator.fromFollowupTest = original;
            }
        });

        it('waits for the opposing test before resisting Drain from summoning', async () => {
            const original = TestCreator.fromFollowupTest;
            const followed: string[] = [];
            TestCreator.fromFollowupTest = async (test) => { followed.push(test.type); return undefined; };

            try {
                const summoning = new SummonSpiritTest(TestCreator._minimalTestData(), {}, { showMessage: false, showDialog: false });
                const warnings = await collectWarnings(() => summoning.executeFollowUpTest());
                assert.deepEqual(warnings, ['SR5.Warnings.SummoningNotConcluded']);
                assert.deepEqual(followed, []);

                summoning.data.drainReady = true;
                await summoning.executeFollowUpTest();
                assert.deepEqual(followed, ['SummonSpiritTest']);
            } finally {
                TestCreator.fromFollowupTest = original;
            }
        });

        it('warns when Force is higher than the lodge rating', async () => {
            const warning = 'SR5.Warnings.RitualInvalidForce';

            const lowLodge = await createRitual({ force: 6, lodge: 3 });
            lowLodge.prepareBaseValues();
            assert.include(await collectWarnings(() => { lowLodge.validateBaseValues(); }), warning);

            const equalLodge = await createRitual({ force: 6, lodge: 6 });
            equalLodge.prepareBaseValues();
            assert.notInclude(await collectWarnings(() => { equalLodge.validateBaseValues(); }), warning);

            const unknownLodge = await createRitual({ force: 6 });
            unknownLodge.prepareBaseValues();
            assert.notInclude(await collectWarnings(() => { unknownLodge.validateBaseValues(); }), warning);
        });

        it('takes the lodge rating from the dialog', async () => {
            const ritual = await createRitual({ force: 6 });
            const dialog = new TestDialog(ritual);

            try {
                await dialog.render({ force: true });
                const input = dialog.element.querySelector<HTMLInputElement>('input[name="test.data.lodge"]');
                assert.exists(input);
                assert.strictEqual(input!.value, '');

                input!.value = '3';
                const warnings = await collectWarnings(() => { dialog.applyFormData(); });
                assert.strictEqual(ritual.data.lodge, 3);
                assert.include(warnings, 'SR5.Warnings.RitualInvalidForce');
            } finally {
                await dialog.close();
            }
        });

        it('keeps updating the dialog while the lodge rating is empty', async () => {
            const ritual = await createRitual({ force: 1 });
            const dialog = new TestDialog(ritual);

            try {
                await dialog.render({ force: true });
                const input = (name: string) => dialog.element.querySelector<HTMLInputElement>(`input[name="test.data.${name}"]`)!;

                await collectWarnings(() => {
                    input('force').value = '2';
                    dialog.applyFormData();
                    input('force').value = '5';
                    dialog.applyFormData();
                });

                assert.strictEqual(ritual.data.force, 5);
                assert.isNull(ritual.data.lodge);
            } finally {
                await dialog.close();
            }
        });

        it('reduces Drain only for complete extra offerings', async () => {
            const drainFor = { 3: 6, 4: 6, 5: 6, 7: 6, 8: 5 };
            for (const [drams, drain] of Object.entries(drainFor)) {
                const ritual = await createRitual({ force: 4, reagents: Number(drams) });
                ritual.prepareBaseValues();
                ritual.calcDrain(3);

                assert.strictEqual(ritual.data.reagents, Number(drams));
                assert.strictEqual(ritual.data.drain, drain, `${drams} drams`);
            }
        });

        it('warns about an offering below Force', async () => {
            const warning = 'SR5.Warnings.RitualNotEnoughReagents';

            const ritual = await createRitual({ force: 4, reagents: 3 });
            ritual.prepareBaseValues();
            assert.include(await collectWarnings(() => { ritual.validateBaseValues(); }), warning);

            ritual.data.reagents = 4;
            ritual.prepareBaseValues();
            assert.notInclude(await collectWarnings(() => { ritual.validateBaseValues(); }), warning);
        });

        it('offers reagents equal to Force until the user changes them', async () => {
            const ritual = await createRitual({ force: 4 });
            ritual.prepareBaseValues();
            assert.strictEqual(ritual.data.reagents, 4);

            const dialog = new TestDialog(ritual, [], {});
            dialog._updateData({ 'test.data.force': 6, 'test.data.reagents': 4 });
            assert.strictEqual(ritual.data.reagents, 6);

            dialog._updateData({ 'test.data.force': 6, 'test.data.reagents': 13 });
            dialog._updateData({ 'test.data.force': 5, 'test.data.reagents': 13 });
            assert.strictEqual(ritual.data.reagents, 13);
        });
    });

    describe('Background count', () => {
        const backgroundCount = (test: SuccessTest) =>
            test.pool.changes.find(change => change.name === 'SR5.ModifierTypes.BackgroundCount')?.value;

        it('applies to rituals and to skills that need magic', async () => {
            const actor = await factory.createActor({
                type: 'character',
                system: {
                    special: 'magic',
                    attributes: { magic: { base: 6 } },
                    situation_modifiers: { background_count: { active: { value: -3 } } }
                }
            });
            await actor.createEmbeddedDocuments('Item', [
                { name: 'Assensing', type: 'skill', system: { type: 'skill', skill: { category: 'active', rating: 5, attribute: 'intuition', requirement: 'magic' } } },
                { name: 'Perception', type: 'skill', system: { type: 'skill', skill: { category: 'active', rating: 5, attribute: 'intuition' } } },
            ]);
            const options = { showMessage: false, showDialog: false };

            const ritual = new RitualSpellcastingTest(TestCreator._minimalTestData(), { actor }, options);
            ritual.prepareBaseValues();
            assert.strictEqual(backgroundCount(ritual), -3);

            for (const [skill, expected] of [['assensing', -3], ['perception', undefined]] as const) {
                const action = DataDefaults.createData('action_roll', { test: 'SkillTest', skill, attribute: 'intuition' });
                const test = await TestCreator.fromAction(action, actor, options) as SkillTest;
                test.prepareBaseValues();
                assert.strictEqual(backgroundCount(test), expected, skill);
            }
        });
    });

    describe('Threading complex forms', () => {
        const createThreading = async () => {
            const actor = await factory.createActor({
                type: 'character',
                system: { special: 'resonance', attributes: { resonance: { base: 2 } }, matrix: { hot_sim: true } }
            });
            const [form] = await actor.createEmbeddedDocuments('Item', [{ type: 'complex_form', name: '#QUENCH' }]) as SR5Item[];
            const threading = await TestCreator.fromItem(form, actor, { showMessage: false, showDialog: false }) as ComplexFormTest;
            await threading.populateDocuments();
            return { actor, form, threading };
        };

        it('limits the level to three times Resonance', async () => {
            const { form, threading } = await createThreading();
            const dialog = new TestDialog(threading, [], {});

            dialog._updateData({ 'test.data.level': 6 });
            assert.strictEqual(threading.data.level, 6);

            dialog._updateData({ 'test.data.level': 7 });
            assert.strictEqual(threading.data.level, 6);
            assert.strictEqual(threading.limit.value, 6);

            await form.setLastComplexFormLevel({ value: 9 });
            await threading.prepareDocumentData();
            threading.prepareBaseValues();
            assert.strictEqual(threading.data.level, 6);
        });

        const modifier = (test: ComplexFormTest, name: string) =>
            test.pool.changes.find(change => change.name === name)?.value;

        it('takes the penalties of noise and the public grid, without the bonus for hot-sim', async () => {
            const { actor, threading } = await createThreading();
            threading.prepareBaseValues();
            assert.isUndefined(modifier(threading, 'SR5.PublicGrid'));
            assert.isUndefined(modifier(threading, 'SR5.ModifierTypes.Noise'));
            assert.isUndefined(modifier(threading, 'SR5.ModifierTypes.DifferentGrid'));

            await actor.update({ system: { situation_modifiers: { noise: { active: { value: -3 } } } } });
            await actor.connectNetwork(await factory.createItem({ type: 'grid', system: { category: 'public' } }));
            threading.prepareBaseValues();

            assert.strictEqual(modifier(threading, 'SR5.PublicGrid'), -2);
            assert.strictEqual(modifier(threading, 'SR5.ModifierTypes.Noise'), -3);
            assert.isUndefined(modifier(threading, 'SR5.ModifierTypes.DifferentGrid'));
            assert.isUndefined(modifier(threading, 'SR5.HotSim'));
        });

        it('takes a penalty when the user marks the target as being on another grid', async () => {
            const { threading } = await createThreading();
            const dialog = new TestDialog(threading);

            try {
                await dialog.render({ force: true });
                const input = dialog.element.querySelector<HTMLInputElement>('input[name="test.data.sameGrid"]');
                assert.exists(input);
                assert.isTrue(input!.checked);

                input!.checked = false;
                dialog.applyFormData();
                assert.strictEqual(modifier(threading, 'SR5.ModifierTypes.DifferentGrid'), -2);
            } finally {
                await dialog.close();
            }
        });

        it('compares the grids of the technomancer and the target', async () => {
            const { actor, threading } = await createThreading();
            const target = await factory.createActor({ type: 'character', system: { special: 'resonance' } }) as SR5Actor;
            const publicGrid = await factory.createItem({ type: 'grid', system: { category: 'public' } });
            const localGrid = await factory.createItem({ type: 'grid', system: { category: 'local' } });
            threading.targets = [await target.getTokenDocument({ actorLink: true })];

            await actor.connectNetwork(publicGrid);
            await target.connectNetwork(localGrid);
            threading.prepareBaseValues();
            assert.isFalse(threading.data.sameGrid);
            assert.isTrue(threading.data.sameGridDisabled);
            assert.strictEqual(modifier(threading, 'SR5.ModifierTypes.DifferentGrid'), -2);
            assert.strictEqual(modifier(threading, 'SR5.PublicGrid'), -2);

            await actor.connectNetwork(localGrid);
            threading.prepareBaseValues();
            assert.isTrue(threading.data.sameGrid);
            assert.isUndefined(modifier(threading, 'SR5.ModifierTypes.DifferentGrid'));
            assert.isUndefined(modifier(threading, 'SR5.PublicGrid'));
        });
    });

    
    /**
     * Testing around the TestCreator and SuccessTest getting their rolldata from an SR5Item instead of an SR5Actor.
     */
    describe('Item Based Testing', () => {
        it('Extract roll data from an SR5Item as source', async () => {
            const item = await factory.createItem({ type: 'host', system: { rating: 5 } });
            const action = DataDefaults.createData('action_roll', { attribute: 'willpower', attribute2: 'firewall' });
            const data = TestCreator._prepareTestDataWithActionForItem(action, item, TestCreator._minimalTestData());

            ModifiableValue.calcTotal(data.pool);

            assert.strictEqual(data.pool.value, 10);
        });

        it('Name the rating used for mental attributes, and count two of them', async () => {
            const item = await factory.createItem({ type: 'host', system: { rating: 5 } });
            const action = DataDefaults.createData('action_roll', { attribute: 'willpower', attribute2: 'logic' });
            const data = TestCreator._prepareTestDataWithActionForItem(action, item, TestCreator._minimalTestData());
            ModifiableValue.calcTotal(data.pool);

            assert.strictEqual(data.pool.value, 10);
            assert.deepEqual(data.pool.changes.map(change => change.name), [
                'SR5.RatingAsAttribute.Willpower', 'SR5.RatingAsAttribute.Logic',
            ]);
        });

        it('Use an source item to execute a test', async () => {
            const item = await factory.createItem({ type: 'host', system: { rating: 5 } });
            const action = DataDefaults.createData('action_roll', { attribute: 'willpower', attribute2: 'firewall' });
            const test = await TestCreator.fromAction(action, item, { showMessage: false, showDialog: false });
            await test?.execute();

            assert.equal(test?.data.evaluated, true);
            assert.equal(test?.data.pool.value, 10);
        });
    });

    describe('Hits breakdown', () => {
        const breakdown = (rolled: number, bonus: number) => {
            const test = TestCreator.fromPool({ pool: 12, limit: 4 }, { showMessage: false, showDialog: false });
            ModifiableValue.add(test.hits, 'SR5.Value', bonus);
            test.rolls.push({ hits: rolled, glitches: 0 } as any);
            test.calculateHits();
            return test.hitsBreakdown;
        };

        it('counts only the rolled hits that fit under the limit', () => {
            assert.strictEqual(breakdown(7, 2), '4');
            assert.strictEqual(breakdown(3, 2), '3 + 1');
            assert.strictEqual(breakdown(1, 2), '1 + 2');
            assert.strictEqual(breakdown(5, -2), '5 + -2');
            assert.strictEqual(breakdown(7, -2), '4');
        });

        it('never shows more rolled hits than were rolled', () => {
            assert.strictEqual(breakdown(1, -3), '0');
            assert.strictEqual(breakdown(0, -2), '0');
        });
    });

    describe('SkillTest dialog selections', () => {
        it('takes a blank attribute and limit out of the roll, and back in', async () => {
            const actor = await factory.createActor({
                type: 'character', system: { attributes: { agility: { base: 3 }, logic: { base: 4 } } },
            });
            const action = DataDefaults.createData('action_roll', {
                test: 'SkillTest', attribute: 'agility', limit: { attribute: 'physical' },
            });
            const test = await TestCreator.fromAction(action, actor, { showDialog: false, showMessage: false }) as SkillTest;
            const names = (field: { changes: { name: string }[] }) => field.changes.map(change => change.name);
            const select = (attribute: string, limit: string) => {
                test.data.attribute = attribute as any;
                test.data.limitSelection = limit;
                test.prepareBaseValues();
            };

            select('', '');
            assert.notInclude(names(test.data.pool), actor.getAttribute('agility')!.label);
            assert.notInclude(names(test.limit), actor.getLimit('physical')!.label);

            select('logic', 'mental');
            assert.include(names(test.data.pool), actor.getAttribute('logic')!.label);
            assert.include(names(test.limit), actor.getLimit('mental')!.label);
        });
    });
};
