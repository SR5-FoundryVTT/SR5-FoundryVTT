import {SR5Item} from "../item/SR5Item";
import {SR5Actor} from "../actor/SR5Actor";
import {
    SuccessTest,
    SuccessTestMessageData,
    TestData,
    SuccessTestData,
    TestDocuments,
    TestOptions
} from "./SuccessTest";
import {DataDefaults} from "../data/DataDefaults";
import {ModifiableValue} from "../mods/ModifiableValue";
import {SkillRules} from "../rules/SkillRules";
import {FLAGS, SYSTEM_NAME} from "../constants";
import { Helpers } from "../helpers";
import {SR5Roll} from "../rolls/SR5Roll";
import {OpposedTest, OpposedTestData} from "./OpposedTest";
import {SR5} from "../config";
import {ActionFlow} from "../item/flows/ActionFlow";
import { ActionRollType, DamageType, MinimalActionType } from "../types/item/Action";
import { ValueFieldType } from "../types/template/Base";
import { DeepPartial } from "fvtt-types/utils";
import { PackItemFlow } from "../item/flows/PackItemFlow";

/**
 * Any test implementation can either be created by calling it's constructor directly or by using the TestCreator.
 * 
 * TestCreator provides a set of helper functions to create a test from different sources, as well as test data
 * based either on an items (or generic) action data or specific input (like from numerical values for pool, threshold,
 * and limit).
 * 
 * Usage:
 * See the different from* functions for entry points.
 * 
 * To retrieve a test implementation class, use the _getTestClass function.
 */
export const TestCreator = {
    /**
     * A helper method to create a SuccessTest from a simple pool value, without
     * actor / item involvement.
     *
     * TODO: fromPool as a name for 'from values' doesn't quite describe the method anymore, since a pool doesn't need to be given.
     * @param values The values to use for the test.
     * @param options See TestOptions documentation.
     */
    fromPool: function(values: { pool: number, limit?: number, threshold?: number }={pool: 0, limit: 0, threshold: 0}, options: Partial<TestOptions> = {}): SuccessTest {
        const data = TestCreator._minimalTestData();
        data.pool.base = values.pool;
        data.threshold.base = values.threshold || 0;
        data.limit.base = values.limit || 0;

        // Use the registered SuccessTest implementation.
        const successTestCls = TestCreator._getTestClass('SuccessTest')!;
        return new successTestCls(data, undefined, options);
    },

    /**
     * Create a Test from action item configuration.
     *
     * @param item Any item type that defines an action.
     * @param document The actor to use for the resulting SR5Roll,
     *              will default to the items parent otherwise.
     * @param options See SuccessTestOptions documentation.
     *
     * @returns Tries to create a SuccessTest from given action item or undefined if it failed.
     */
    fromItem: async function(item: SR5Item, document?: SR5Actor|SR5Item|null, options?: Partial<TestOptions>): Promise<SuccessTest | undefined> {
        if (!document) document = item.parent;

        // A preparation rolls on its own Force and Potency, so one without an actor can still be triggered. SR5#306.
        if (!document && item.isType('preparation')) {
            const action = item.getAction();
            if (!action) return;
            return TestCreator.fromAction(foundry.utils.duplicate(action) as ActionRollType, item, options);
        }

        if (!(document instanceof SR5Actor)) {
            console.error("Shadowrun 5e | A SuccessTest can only be created with an explicit Actor or Item with an actor parent.")
            return;
        }

        const action = item.getAction();
        if (!action) return;

        if (!action.test) {
            action.test = 'SuccessTest';
            console.warn(`Shadowrun 5e | An action without a defined test handler defaulted to ${'SuccessTest'}`);
        }

        if (!Object.hasOwn(game.shadowrun5e.tests, action.test)) {
            console.error(`Shadowrun 5e | Test registration for test ${action.test} is missing`);
            return;
        }

        // Any action item will return a list of values to create the test pool from.
        const cls = TestCreator._getTestClass(action.test) || SuccessTest;
        const actor = cls._getTestingActor(document);
        if (!actor) return;

        const data = await TestCreator._getTestDataFromItemAction(cls, item, actor);
        return new cls(data, { item, actor }, options);
    },

    /**
     * Create a test from action data only, when not having an item.
     *
     * NOTE: While this method doesn't need to be async, keep async for consistency with other TestCreator.from* apis.
     *
     * @param action The action data to use for the test.
     * @param document The document to use for retrieving source values defined within the action.
     * @param options See TestOptions documentation.
     */
    // oxlint-disable-next-line typescript/require-await -- Public Promise based factory, callers await it.
    fromAction: async function(action: ActionRollType, document: SR5Actor | SR5Item, options: Partial<TestOptions> = {}): Promise<SuccessTest | undefined> {
        if (!action.test) {
            action.test = 'SuccessTest';
            console.warn(`Shadowrun 5e | An action without a defined test handler defaulted to ${'SuccessTest'}`);
        }

        if (!Object.hasOwn(game.shadowrun5e.tests, action.test)) {
            console.error(`Shadowrun 5e | Test registration for test ${action.test} is missing`);
            return;
        }

        // Any action item will return a list of values to create the test pool from.
        const cls = TestCreator._getTestClass(action.test) || SuccessTest;
        const data = TestCreator._prepareTestDataWithAction(action, document, TestCreator._minimalTestData());
        const actor = document instanceof SR5Actor ? document : undefined;
        const item = document instanceof SR5Item ? document : undefined;
        const documents = { actor, item };

        return new cls(data, documents, options);
    },

    /**
     * Create a test using an Action item stored in any collection
     * @param packName The package / compendium name to search for the action
     * @param actionName The items name within the given packName
     * @param document The document used to roll the test with
     * @param options General TestOptions
     */
    fromPackAction: async function(packName: string, actionName: string, document: SR5Actor | SR5Item, options: Partial<TestOptions> = {}): Promise<SuccessTest|undefined> {
        const item = await PackItemFlow.getPackAction(packName, actionName);
        if (!item) {
            console.error(`Shadowrun5 | The pack ${packName} doesn't include an item ${actionName}`);
            return;
        }

        return TestCreator.fromItem(item, document, options);
    },

    /**
     * Create a test implementation from a past test included within a message
     * 
     * @param id The message id to retrieve test data from.
     */
    // oxlint-disable-next-line typescript/require-await -- Public Promise based factory, callers await it.
    fromMessage: async function(id: string, options: Partial<TestOptions> = {}): Promise<SuccessTest | undefined> {
        const flagData = TestCreator.getTestDataFromMessage(id);
        if (flagData)
            return this._fromMessageTestData(flagData, options);
        return undefined;
    },

    /**
     * Retrieve possible test data from a given message id.
     * 
     * If you need the test implementation, use @fromMessage instead.
     * 
     * @param id The message id to retrieve test data from.
     * @returns Raw test data from message flags or undefined if none found.
     */
    getTestDataFromMessage(id: string): SuccessTestMessageData | undefined {
        const message = game.messages?.get(id);
        if (!message) {
            console.error(`Shadowrun 5e | Couldn't find a message for id ${id} to create a message action`);
            return;
        }

        // Check if message contains any test data.
        const flagData = message.getFlag(SYSTEM_NAME, FLAGS.Test) as SuccessTestMessageData;
        if (!flagData) return;

        return flagData;
    },
    
    
    /**
     * Create a test implementation directly from a message flags test data.
     */
    _fromMessageTestData: function(testData: SuccessTestMessageData, options: Partial<TestOptions> = {}) {
        // Use test data to create the original test from it.
        testData = foundry.utils.deepClone(testData);
        if (!testData?.rolls) return;

        // Rolls are stored as toJSON output, which fromData consumes at runtime, but
        // @ts-expect-error fvtt-types' Roll.Data stub doesn't match that shape.
        const rolls = testData.rolls.map(roll => SR5Roll.fromData(roll));
        const documents = {rolls};

        // Allow callers to overwrite previous test options, otherwise fall back to stored options.
        options = { ...testData.data.options, ...options };
        return TestCreator.fromTestData(testData.data, documents, options);
    },

    /**
     * Create a test implementation for a specific action on a message.
     *
     * This can be an opposed test, resist or followup test.
     *
     * @param id The id of the to be used message.
     * @param testClsName The test class name to be used with the message test data.
     * @param options See TestOptions documentation.
     */
    fromMessageAction: async function(id: string, testClsName: string, options: Partial<TestOptions>={}): Promise<void> {
        if (!game.user) return;
        
        const message = game.messages?.get(id);
        if (!message) {
            console.error(`Shadowrun 5e | Couldn't find a message for id ${id} to create a message action`);
            return;
        }

        // Avoid altering test in flag.
        const testData = foundry.utils.duplicate(message.getFlag(SYSTEM_NAME, FLAGS.Test)) as SuccessTestMessageData;
        if (!testData?.data || !testData.rolls) {
            console.error(`Shadowrun 5e | Message with id ${id} doesn't have valid test data in it's flags.`);
            return;
        }

        const testClass = TestCreator._getTestClass(testClsName);
        if (!testClass) {
            console.error(`Shadowrun 5e | Couldn't find a registered test implementation for ${testClsName}`);
            return;
        }   

        return testClass.executeMessageAction(testData.data, id, options);
    },

    /**
     * Helper method to create a test implementation from given test data directly.
     * 
     * Test values will be taken from data and not refreshed from the source actor.
     *
     * @param data The TestData of some test implementation within test registry.
     * @param documents Documents to connect test to. These don't have to match the ones originally used and 
     *                  won't be used for retrieving source values.
     * @param options Optional test options.
     */
    fromTestData: function(data: TestData, documents?: TestDocuments, options: Partial<TestOptions> = {}): SuccessTest {
        const cls = TestCreator._getTestClass(data.type) || SuccessTest;
        return new cls(data, documents, options);
    },

    /**
     * Use any kind of opposed test to create a resist test based on that.
     * 
     * This can be used for damage resistance tests.
     * 
     * Within a typical success test, opposed test and resist test flow, this will
     * happen after both main and opposed test have finished. The resiting test will be 
     * executed in context of both with the actor of the opposed test as source.
     * 
     * The original action provides both the opposing and resiting test.
     *
     * @param opposed The opposed test to create a resist test with.
     * @param options See TestOptions documentation.
     */
    // oxlint-disable-next-line typescript/require-await -- Public Promise based factory, callers await it.
    fromOpposedTestResistTest: async function(opposed: OpposedTest, options: Partial<TestOptions> = {}): Promise<SuccessTest | undefined> {
        // Don't change the data's source.
        const opposedData = foundry.utils.duplicate(opposed.data) as OpposedTestData;

        if (!opposedData?.against?.opposed?.resist?.test) {
            console.error(`Shadowrun 5e | Given test doesn't define an opposed resist test`, opposed);
            return undefined;
        }

        if (!opposed.source) {
            console.error(`Shadowrun 5e | Given test doesn't have a source actor`, opposed);
            return undefined;
        }

        const resistTestCls = TestCreator._getTestClass(opposedData.against.opposed.resist.test);
        if (!resistTestCls) return undefined;

        const data = TestCreator._getOpposedResistTestData(resistTestCls, opposedData, opposed.source, opposed.data.messageUuid);
        if (!data) return undefined;

        const documents = { source: opposed.source };

        return new resistTestCls(data, documents, options);
    },

    /**
     * Use any kind of test to create a followup test based on that.
     * 
     * This can be used for drain tests.
     * 
     * TODO: Describe a clear separation between resist and follow up test use cases.
     *
     * @param test Any test implementation with an action providing a follow up test.
     * @param options See TestOptions documentation.
     */
    // oxlint-disable-next-line typescript/require-await -- Public Promise based factory, callers await it.
    fromFollowupTest: async function(test: SuccessTest, options: Partial<TestOptions> = {}): Promise<SuccessTest | undefined> {
        if (!test?.data?.action?.followed?.test) return;
        if (!test.item) {
            console.error(`Shadowrun 5e | Test doesn't have a populated item document`);
            return;
        }
        if (!test.actor) {
            console.error(`Shadowrun 5e | Test doesn't have a populated actor document`);
            return;
        }

        const testCls = TestCreator._getTestClass(test.data.action.followed.test);
        if (!testCls) {
            console.error(`Shadowrun 5e | A ${test.constructor.name} has a unregistered follow up test configured`, this);
            return;
        }

        const data = Object.assign(TestCreator._minimalTestData(), {
            title: testCls.label,
            previousMessageId: test.data.messageUuid,
            against: test.data,
        });

        // Allow different elements of this to override action data.
        const action = TestCreator._mergeMinimalActionDataInOrder(
            DataDefaults.createData('action_roll', {test: testCls.name}),
            testCls._getDocumentTestAction(test.item, test.actor),
            testCls._getDefaultTestAction());

        const testData = testCls._prepareActionTestData(action, test.actor, data);
        (testData as { following?: unknown }).following = test.data;

        const documents = {source: test.source, item: test.item, actor: test.actor};

        return new testCls(testData, documents, options);
    },

    /*
     * Prompt the user for a default SuccessTest.
     */
    promptSuccessTest: async function() {
        // Get the last used pool size for simple SuccessTestDialogs
        const lastPoolValue = Number(game.user?.getFlag(SYSTEM_NAME, FLAGS.LastRollPromptValue)) || 0;

        const test = TestCreator.fromPool({pool: lastPoolValue});
        await test.execute();

        if (test.evaluated) {
            // Store the last used pool size for the next simple SuccessTest
            await game.user?.setFlag(SYSTEM_NAME, FLAGS.LastRollPromptValue, test.pool.value);
        }
    },

    /**
     * Return a test class from the global registry.
     *
     * @param testName A Test class constructor name registered as a test.
     */
    _getTestClass: function(testName: string | undefined | null): typeof SuccessTest | undefined {
        if (!testName) return undefined;
        if (!Object.hasOwn(game.shadowrun5e.tests, testName)) {
            console.error(`Shadowrun 5e | Tried getting a Test Class ${testName}, which isn't registered in: `, game.shadowrun5e.tests);
            return undefined;
        }
        return game.shadowrun5e.tests[testName] as typeof SuccessTest;
    },

    /**
     * Return test data based on an items action.
     *
     * @param testCls A test class implementation to use for retrieving action data.
     */
    // oxlint-disable-next-line typescript/require-await -- Promise based factory helper, callers await it.
    _getTestDataFromItemAction: async function(testCls: typeof SuccessTest, item: SR5Item, actor: SR5Actor): Promise<TestData> {
        // Prepare general data structure with labeling.
        const data = TestCreator._minimalTestData();
        data.sourceItemUuid = item.uuid ?? undefined;

        if (!item.getAction() || !actor) {
            return data;
        }

        const action = TestCreator.getActionForActor(item, actor, testCls);

        const testData = TestCreator._prepareTestDataWithAction(action, actor, data);
        TestCreator._mapItemSpecificLimitBase(item, action, testData);

        return testData;
    },

    /**
     * Get the user defined action of an item, with everything its test adds for this actor.
     */
    getActionForActor: function(item: SR5Item, actor: SR5Actor, testCls?: typeof SuccessTest): ActionRollType {
        const action = item.getAction() as ActionRollType;
        const cls = testCls ?? TestCreator._getTestClass(action.test) ?? SuccessTest;

        return TestCreator._mergeMinimalActionDataInOrder(
            action,
            cls._getDocumentTestAction(item, actor),
            cls._getDefaultTestAction()
        );
    },

    /**
     * Replace generic numerical base limit values with item specific labels where possible.
     *
     * For weapons this maps the base limit value to an Accuracy part to improve code readability.
     */
    _mapItemSpecificLimitBase: function(item: SR5Item, action: ActionRollType, data: TestData) {
        if (!item.isType('weapon')) return;

        const accuracy = Number(action.limit.base);
        if (!Number.isFinite(accuracy) || accuracy === 0) return;

        const hasAccuracyBasePart = data.limit.changes.some(change =>
            ModifiableValue.isBaseChange(change) && change.name === 'SR5.Accuracy');

        if (hasAccuracyBasePart) return;

        data.limit.base = 0;
        ModifiableValue.addUniqueBase(data.limit, 'SR5.Accuracy', accuracy);
    },

    /**
     * An opposed resist test is related to the result of an opposed test.
     *
     * This can be a physical damage resist test and will be derived from configuration
     * of the original test that's being opposed.
     *
     * @param resistTestCls The resist test class to be used.
     * @param opposedData The opposing test, including the original test being opposed.
     * @param document The actor doing the testing.
     * @param previousMessageId The Message id of the originating opposing test.
     */
    _getOpposedResistTestData: function(resistTestCls: typeof SuccessTest, opposedData: OpposedTestData, document: SR5Actor|SR5Item, previousMessageId?: string) {
        if (!opposedData.against.opposed.resist.test) {
            console.error(`Shadowrun 5e | Supplied test action doesn't contain an resist test in it's opposed test configuration`, opposedData, this);
            return;
        }
        if (!document) {
            console.error(`Shadowrun 5e | Can't resolve opposed test values due to missing actor`, resistTestCls);
        }

        // Prepare general data structure with labeling.
        const data = Object.assign(TestCreator._minimalTestData(), {
            previousMessageId,
            following: opposedData,
            // Make sure to give NO target actors. Otherwise, user selection will be used.
            targetActorsUuid: [] as string[],
        });

        // Setup the original item actions minimal action resist configuration as a complete item action.
        let action = DataDefaults.createData('action_roll', {
            ...opposedData.against.opposed.resist
        });

        // Allow the resist test to overwrite action data dynamically based on the source item.
        let documentAction: DeepPartial<MinimalActionType> = {};
        if (opposedData.sourceItemUuid) {
            const item = fromUuidSync(opposedData.sourceItemUuid);
            if (item instanceof SR5Item && document instanceof SR5Actor) {
                documentAction = resistTestCls._getDocumentTestAction(item, document);
            }
        }

        // Provide default action information.
        action = TestCreator._mergeMinimalActionDataInOrder(
            action,
            documentAction,
            resistTestCls._getDefaultTestAction()
        );

        // Alter default action information with user defined information.
        return TestCreator._prepareTestDataWithAction(action, document, data);
    },

    /**
     * Prepare test data with source values based on action data.
     *
     * @param action Action data to prepare test data with.
     * @param actor Actor to use for retrieving source values and execute test with.
     * @param data Any test implementations resulting basic test data.
     */
    _prepareTestDataWithAction: function(action: ActionRollType, document: SR5Actor|SR5Item, data: SuccessTestData, againstData?: SuccessTestData): SuccessTestData {
        // allow rule specific parts of the system to change the data that we pass in
        // - this can be used to change the test skills or attributes before building a dice pool
        // - one example is Gunnery, which should use Logic instead of Agility when remotely fired SR5 pg #183
        // this is done before preparing the test data to ensure Active Effects get applied through Test Resolution correctly
        Hooks.call('sr5_beforePrepareTestDataWithAction', action, document, againstData);

        data.codeTermTraces = [];

        // Store ActionRollData on TestData to allow for re-creation of the test during it's lifetime.
        data.action = action;

        if (document instanceof SR5Actor) TestCreator._prepareTestDataWithActionForActor(action, document, data, againstData);
        if (document instanceof SR5Item) TestCreator._prepareTestDataWithActionForItem(action, document, data, againstData);

        // Allow rule specific parts of the system to further extend some tests under non-general circumstances.
        Hooks.call('sr5_afterPrepareTestDataWithAction', data, action, document, againstData);

        return data;
    },

    /**
     * Prepare test data with SR5Actor source document for rollData
     * 
     * @param action The source action to base test data on
     * @param actor The source document to use values defined within the action from
     * @param data The resulting test data object to write those values into
     * @param againstData Optional testData to use for additional context. This is data from a previous test.
     * 
     * @returns resulting TestData
     */
    _prepareTestDataWithActionForActor: function(action: ActionRollType, actor: SR5Actor, data: SuccessTestData, againstData?: SuccessTestData) {
        // @ts-expect-error Both Success and Opposed Test data is used, though not typed here.
        const rollData = actor.getRollData({action, testData: data, againstData: againstData ?? data.following?.against, copySystem: true});

        const pool = new ModifiableValue(data.pool);

        // Prepare pool values.
        if (action.skill) {
            // Grab the skill by its id (default skills), or its label (custom skills).
            const skill = actor.getSkill(action.skill, { rollData }) ?? actor.getSkill(action.skill, {byLabel: true, rollData });

            // Notify user about their sins.
            if (skill && !SkillRules.allowRoll(skill)) ui.notifications?.warn('SR5.Warnings.SkillCantBeDefault', {localize: true});
            if (skill && !SkillRules.hasRequirements(actor, skill)) ui.notifications?.warn('SR5.Warnings.ActorMissingRequirements', {localize: true});

            // Add skill values to pool.
            if (skill) {
                pool.addBase(skill.label, SkillRules.level(skill));
                TestCreator.addCodeTermTrace(data, skill);
            }
            if (action.spec) pool.addUnique('SR5.Specialization', SkillRules.SpecializationModifier);
        }

        // The first attribute is either used for skill or attribute only tests.
        if (action.attribute) {
            const attribute = actor.getAttribute(action.attribute, { rollData });
            // Don't use addUniquePart as one attribute might be used twice.
            if (attribute) {
                pool.addBase(attribute.label, attribute.value);
                TestCreator.addCodeTermTrace(data, attribute);
            }
        }

        // The second attribute is only used for attribute only tests.
        if (!action.skill && action.attribute2) {
            const attribute = actor.getAttribute(action.attribute2, { rollData });
            // Don't use addUniquePart as one attribute might be used twice.
            if (attribute) {
                pool.addBase(attribute.label, attribute.value);
                TestCreator.addCodeTermTrace(data, attribute);
            }
        }

        // Include pool modifiers for opposed and resist tests.
        if (action.mod) {
            ModifiableValue.addUnique(data.pool, 'SR5.DicePoolModifier', action.mod);
        }

        // Include pool modifiers that have been collected on the action item.
        // These can come from nested items and more.
        if(action.dice_pool_mod) {
            action.dice_pool_mod.forEach(mod => ModifiableValue.addUnique(data.pool, mod.name, mod.value));
        }

        // Add the armor value as a pool modifier, since 'armor' is part of the test description.
        if (action.armor) {
            const armor = actor.getArmor();
            ModifiableValue.addUniqueBase(data.pool, 'SR5.Armor.label', armor.rating.value);
            TestCreator.addCodeTermTrace(data, { ...armor.rating, label: 'SR5.Armor.label' });
            if (armor.hardened.value) {
                ModifiableValue.addUniqueBase(data.pool, 'SR5.HardenedArmor', armor.hardened.value);
                TestCreator.addCodeTermTrace(data, { ...armor.hardened, label: 'SR5.HardenedArmor' });
            }
        }

        // Prepare limit values...
        if (action.limit.base) {
            data.limit.base = Number(action.limit.base);
        }

        //...add limit modifiers
        if (action.limit.changes) {
            action.limit.changes.forEach(change =>
                ModifiableValue.addUnique(data.limit, change.name, change.value, { type: change.type, priority: change.priority })
            );
        }

        //...add limit attribute value based on actor.
        if (action.limit.attribute) {
            // Get the limit connected to the defined attribute.
            // NOTE: This might differ from the USED attribute...
            const limit = actor.getLimit(action.limit.attribute);
            if (limit) {
                ModifiableValue.addUniqueBase(data.limit, limit.label, limit.value);
                TestCreator.addCodeTermTrace(data, limit);
            }
        }

        // Prepare threshold values...
        if (action.threshold.base) {
            data.threshold.base = Number(action.threshold.base);
        }

        // Prepare general damage values...
        // ...a test without damage, shouldn't contain any damage information.
        if (ActionFlow.hasDamage(action.damage)) {
            data.damage = foundry.utils.duplicate(action.damage) as DamageType;
        }

        // Prepare opposed and resist tests...
        if (action.opposed.test) {
            data.opposed = action.opposed;
        }

        // Prepare test modifiers and possible applicable selections
        const modifiers: Partial<Record<Shadowrun.ModifierTypes, string[]>> = {};
        for (const modifier of data.action.modifiers) {
            // A modifier with an applicable selection is found.
            if (modifier.includes('.')) {
                // Assert correct action modifier segment structure.
                const segments = modifier.split('.');
                if (segments.length > 2) console.error('Shadowrun 5e | Action contained a partial modifier with more than two segments', modifier, data.action);

                // Record the modifier category with it's single applicable.
                const [category, applicable] = segments as [Shadowrun.ModifierTypes, string];
                modifiers[category] = modifiers[category] ?? [];
                modifiers[category].push(applicable);

            // No applicable found yet, just collect the modifier
            } else {
                modifiers[modifier] = modifiers[modifier] ?? [];
            }
        }

        // Apply applicable selections and collect modifiers.
        for (const [name, applicable] of Object.entries(modifiers)) {
            // Setup the resulting modifier value.
            const label = SR5.modifierTypes[name];
            const options = {applicable};
            const value = actor.modifiers.totalFor(name, options);
            ModifiableValue.setUnique(data.pool, label, value);
        }

        // Mark test as extended and pre-fill the action interval for the dialog.
        data.extended = action.extended.value > 0;
        if (data.extended && !data.extendedInterval?.value) {
            data.extendedInterval = { value: action.extended.value, unit: action.extended.unit };
        }

        return data;
    },

    /**
     * Prepare Test Data with SR5Item source document for rollData
     * 
     * @param action The base action to configure test data with.
     * @param item The source document to pull values from.
     * @param data The test data to write values into.
     * @param againstData Optional testData to use for additional context. This is data from a previous test.
     * @returns TestData that's ready to be used to construct a new test instance.
     */
    _prepareTestDataWithActionForItem: function(action: ActionRollType, item: SR5Item, data: SuccessTestData, againstData?: SuccessTestData): SuccessTestData {
        // @ts-expect-error Both Success and Opposed Test data is used, though not typed here.
        const rollData = item.getRollData({action, testData: data, againstData: againstData ?? data.following?.against, copySystem: true});

        const pool = new ModifiableValue(data.pool);

        if (action.attribute) {
            const attribute = item.getAttribute(action.attribute, {rollData});
            if (attribute) {
                pool.addUniqueBase(attribute.label, attribute.value);
                TestCreator.addCodeTermTrace(data, attribute);
            }
        }

        if (action.attribute2) {
            const attribute = item.getAttribute(action.attribute2, {rollData});
            if (attribute) {
                pool.addUniqueBase(attribute.label, attribute.value);
                TestCreator.addCodeTermTrace(data, attribute);
            }
        }

        return data;
    },

    addCodeTermTrace(data: SuccessTestData, valueField: ValueFieldType) {
        const traces = (data.codeTermTraces ??= []);

        traces.push({ 
            valueField: DataDefaults.createData('value_field', valueField), 
            tooltipSource: `code-${traces.length}` 
        });
    },

    /**
     * Return minimal viable test data without test specific customization.
     */
    _minimalTestData: function(): SuccessTestData {
        return SuccessTest.applyStructuralDefaults({});
    },

    /**
     * Merge multiple MinimalActionData objects into one action object. This will only look at keys within a minimal action,
     * not all action keys.
     *
     * A value of a minimal action will only overwrite the main action value if that is not set.
     * 
     * For example:
     * A: action.skill == '' will be overwritten by minimalAction.skill == 'Spellcasting'
     * B: action.skill == 'ritual_spellcasting' won't be overwritten by minimalAction.skill == 'Spellcasting'
     * C: action.armor == true will be overwritten by minimalAction.armor == false
     *
     * @param sourceAction Main action, as defined by user input.
     * @param defaultActions List of partial actions, as defined by test implementations.
     * @returns A copy of the main action with all minimalActions properties applied in order of arguments.
     */
    _mergeMinimalActionDataInOrder: function(sourceAction: ActionRollType, ...defaultActions: DeepPartial<MinimalActionType>[]): ActionRollType {
        // This action might be taken from ItemData, causing changes to be reflected upstream.
        const resultAction = foundry.utils.duplicate(sourceAction) as ActionRollType;

        // Check if overwriting default 
        for (const defaultAction of defaultActions) {
            if (Object.keys(defaultAction).length === 0) continue;

            // Iterate over complete MinimalActionData to avoid tests providing other ActionRollData fields they're not
            // supposed to override.
            for (const key of Object.keys(defaultAction)) {
                if (TestCreator._keepItemActionValue(sourceAction, defaultAction, key)) continue;

                // @ts-expect-error defaultActions are DeepPartial<MinimalActionType>, so keys might not be present.
                resultAction[key] = defaultAction[key];
            }
        }

        return resultAction;
    },

    /**
     * Should an action value be kept even if a default action defines another value?
     * 
     * This comparison checks either a simple value against defaults OR checks values grouped as a 
     * logical unit (skill+attribute/2)
     * 
     * @param action The original action data.
     * @param defaultAction A partial action that may provide values to apply to the main action.
     * @param key The action key to take the value from
     * @returns true for when the original action value should be kept, false if it's to be overwritten.
     */
    _keepItemActionValue(action: ActionRollType, defaultAction: DeepPartial<MinimalActionType>, key: string): boolean {
        if (!Object.hasOwn(defaultAction, key)) return true;

        // Avoid user confusion. A user might change one value of a logical value grouping (skill+attribute)
        // and get a default value for the other. 
        // Instead check some values as a section and only use default values when not one value of that
        // section has been changed by user input.
        const skillSection = ['skill', 'attribute', 'attribute2', 'armor'];
        if (skillSection.includes(key)) {
            const noneDefault = skillSection.some(sectionKey => TestCreator._actionHasNoneDefaultValue(action, sectionKey));
            return noneDefault;
        }
    
        // Fallback to basic value checking.
        return TestCreator._actionHasNoneDefaultValue(action, key);
    },

    /**
     * Determine if the field value behind the action property 'key' is of a none-default value.
     * 
     * This can be used to determine if a user / automated change has been made.
     * 
     * @param action Any action configuration.
     * @param key A key of action configuration within action parameter
     * @returns false, when the value behind key is a default value. true, when it's a custom value.
     */
    _actionHasNoneDefaultValue(action: ActionRollType, key: string): boolean {
        if (!Object.hasOwn(action, key)) return false;
        // NOTE: A more complete comparison would take a default ActionRollData object and compare the sub-key against it.
        const value = action[key];
        const type = foundry.utils.getType(value);

        // A value name should only be overwritten when no value has been user selected.
        // This would affect .skill and .attribute like fields.
        if (type === 'string') return value.length > 0;
        // A list of value names should only be overwritten when not one has been user selected.
        // This would affect .modifiers like fields.
        if (type === 'Array') return value.length > 0;
        // Booleans don't have a intrinsic default value on ActionRollData.
        if (type === 'boolean' && key === 'armor') return action[key]; // default is false

        return false;
    },

    /**
     * Determine if a test's dialog should NOT be shown, when executing a test.
     * 
     * @param event A PointerEvent by user interaction
     */
    shouldHideDialog(event?: Event): boolean {
        if (!event) return false;
        return Helpers.isKeybindingHeld('hide-test-dialog', event);
    },

    /**
     * Determine if a test's dialog should be shown, when executing a test.
     * 
     * @param event A PointerEvent by user interaction
     */
    shouldShowDialog(event?: Event): boolean {
        return !TestCreator.shouldHideDialog(event);
    },

    /**
     * Determine if instead of rolling an item based test, only the item's description should be posted as a chat message.
     * 
     * @param event A PointerEvent by user interaction
     */
    shouldPostItemDescription(event?: Event): boolean {
        if (!event) return false;
        return Helpers.isKeybindingHeld('show-item-card', event);
    }
};
