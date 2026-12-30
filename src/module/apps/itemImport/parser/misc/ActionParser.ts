import { Parser } from "../Parser";
import { SR5 } from "@/module/config";
import { Action } from "../../schema/ActionsSchema";
import { TestCreator } from "@/module/tests/TestCreator";
import { ActionRollType } from "@/module/types/item/Action";
import { ImportHelper as IH } from "../../helper/ImportHelper";
import { CompendiumKey, Constants } from "../../importer/Constants";

// Define constants to avoid "magic strings"
const DICE_POOL_SEPARATOR = 'v.';
const ACTION_PREFIX = "Action:";
const THRESHOLD_PREFIX = "Threshold:";

export class ActionParser extends Parser<'action'> {
    protected readonly parseType = 'action';

    private readonly attrs = Object.keys(SR5.attributes);
    private readonly limits = Object.keys(SR5.limits);
    private readonly skills = Object.keys(SR5.activeSkills);
    private storedActions: Record<string, ActionRollType> = {};
    private readonly systemActions: Item.Stored[];

    constructor(matrixActions: Item.Stored[]) {
        super(); this.systemActions = matrixActions;
    }

    private searchSystemActionByName(name: string): Item.Stored | undefined {
        // Remove values inside parenthesis and trailing "IC" when searching for the default matrix action
        const queryName = name.replace(/\s*\(.*?\)\s*/g, '').replace(/\s*IC\s*$/i, '').trim();
        return this.systemActions.find(ma => ma.name === queryName);
    }

    // Parse the action and set the image if a system action is found
    public override async Parse(jsonData: Action, compendiumKey: CompendiumKey) {
        const item = await super.Parse(jsonData, compendiumKey);
        const systemAction = this.searchSystemActionByName(jsonData.name._TEXT);
        if (systemAction) item.img = systemAction.img;
        return item;
    }

    protected override getSystem(jsonData: Action) {
        const system = this.getBaseSystem();
        const { action, description } = system;

        const systemAction = this.searchSystemActionByName(jsonData.name._TEXT);
        if (systemAction) {
            foundry.utils.mergeObject(system, systemAction.system, { insertKeys: false, insertValues: false });
            description.value = jsonData.test?.bonusstring?._TEXT ?? "";
            return system;
        }

        // 1. Set basic action properties
        action.type = this.getActionType(jsonData);
        // Chummer only marks an action extended, without an interval. One minute is the
        // default the system applied to every extended action before intervals existed.
        action.extended = jsonData.type._TEXT === "Extended"
            ? { value: 1, unit: 'minutes' }
            : { value: 0, unit: 'minutes' };
        description.value = jsonData.test?.bonusstring?._TEXT ?? "";
        if (jsonData.initiativecost?._TEXT)
            action.initiative_mod = -Number(jsonData.initiativecost._TEXT);

        // 2. Parse the test dice pools if they exist
        if (jsonData.test) {
            const [dicePoolStr, opposedDicePoolStr] = jsonData.test.dice._TEXT.split(DICE_POOL_SEPARATOR);
            this.parseDicePool(system, action, dicePoolStr);
            if (opposedDicePoolStr)
                this.parseOpposedPool(system, action, opposedDicePoolStr);

            if (jsonData.test.limit?._TEXT) {
                const limit = IH.formatAsSlug(jsonData.test.limit._TEXT).replaceAll("-", "_");
                action.limit.attribute = this.limits.find(l => limit.includes(l)) || "";
            }
        }

        // 3. Determine the specific test type based on various conditions
        this.setTestAction(action, jsonData);

        if (jsonData.test?.bonusstring?._TEXT)
            this.handleSpecial(action, jsonData.test.bonusstring._TEXT);

        // 4. Store the parsed action for potential reuse by other actions
        this.storedActions[jsonData.name._TEXT] = action;
        return system;
    }

    /**
     * Chummer calls the type of a defense or resistance 'No', and an extended action 'Extended', which takes a
     * Complex Action each time. Edge effects like Blitz also have the type 'No', but nothing to roll.
     */
    private getActionType(jsonData: Action): ActionRollType['type'] {
        const type = jsonData.type._TEXT.toLowerCase();
        if (type === 'extended') return 'complex';
        if (type === 'no') return jsonData.test && jsonData.test.dice._TEXT !== 'None' ? 'none' : '';
        return type as ActionRollType['type'];
    }

    private handleSpecial(action: ActionRollType, bonusstring: string) {
        const marks = Number(/Requires\s+(\d+)\s+marks?/i.exec(bonusstring)?.[1]);
        if (marks)
            action.category.matrix.marks = marks;

        if (bonusstring.includes("resist {Icon: Attack}")) {
            action.damage.type.base = "matrix";
            action.damage.attribute = "attack";

            action.opposed.resist.test = "MatrixDefenseTest";

            if (bonusstring.toLowerCase().includes("biofeedback")) {
                action.opposed.resist.test = "BiofeedbackResistTest";

                if (bonusstring.toLowerCase().includes("stun"))
                    action.damage.biofeedback = "stun";
            }
        }

        if (bonusstring.toLowerCase().includes("resist fading"))
            action.followed.test = "FadeTest";
    }

    /**
     * Parses a dice pool string and applies its components (attributes, skill, modifier) to a target object.
     */
    private parseDicePool(
        system: ReturnType<typeof this.getBaseSystem>,
        target: ActionRollType | ActionRollType['opposed'],
        dicePoolStr: string
    ) {
        if (dicePoolStr === 'None') return;

        const components = [...dicePoolStr.matchAll(/\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/g)].map(m => m[1]);

        // Handle references to other actions
        if (components[0]?.includes(ACTION_PREFIX) || this.storedActions[components[0]]) {
            const actionName = components[0].replace(ACTION_PREFIX, "").trim();
            const otherAction = this.storedActions[actionName];
            if (otherAction) {
                foundry.utils.mergeObject(target, otherAction, { insertKeys: false, insertValues: false });
            } else {
                console.warn(`Action reference not found: ${actionName}`);
            }
            return;
        }

        // Parse attributes and skill
        if (components[0]) target.attribute  = Constants.attributeTable[components[0]];
        if (components[1]) target.attribute2 = Constants.attributeTable[components[1]];

        if (dicePoolStr.trim() === "2 * {Icon: Rating}") {
            target.attribute = "rating";
            target.attribute2 = "rating";
        }

        if (components[0] && !target.attribute) {
            const attrSlug = IH.formatAsSlug(components[0]).replaceAll("-", "_");
            target.attribute = this.attrs.find(a => attrSlug.includes(a)) || "";
        }

        if (components[1] && !target.attribute2) {
            const attrSlug = IH.formatAsSlug(components[1]).replaceAll("-", "_");
            target.attribute2 = this.attrs.find(a => attrSlug.includes(a)) || "";
        }

        if (components[1] && !target.attribute2){
            const skillSlug = IH.formatAsSlug(components[1]).replaceAll("-", "_");
            target.skill = this.skills.find(s => skillSlug.includes(s)) || "";
        }

        if (!isNaN(Number(components[0])))
            target.mod = Number(components[0]);

        // Parse constant modifier
        const modifier = [...dicePoolStr.replace("2 *", "").matchAll(/([+-]?\s*\d+)/g)]
            .map(m => Number(m[1].replaceAll(/\s+/g, "")))
            .reduce((acc, curr) => acc + curr, 0);

        if (modifier)
            target.mod += modifier;

        if (!target.attribute || !(target.attribute2 || target.skill)) {
            if (!target.attribute && components[0])
                this.addException(system.description, components[0]);
            if (!(target.attribute2 || target.skill) && components[1])
                this.addException(system.description, components[1]);
        }

        for (const comp of components.slice(2))
            this.addException(system.description, comp);
    }

    private addException(
        description: ReturnType<typeof this.getBaseSystem>['description'],
        exception: string
    ) {
        if (exception.includes("Improvement Value:")) return;
        description.value += `\n\n[Cannot automate pool: {${exception}}]`;
    }

    /**
     * Parses the opposed part of a test string.
     */
    private parseOpposedPool(
        system: ReturnType<typeof this.getBaseSystem>,
        action: ActionRollType,
        opposedDicePoolStr: string
    ) {
        const components = [...opposedDicePoolStr.matchAll(/\{([^}]+)\}/g)].map(m => m[1]);
        const { opposed, threshold } = action;

        action.opposed.test = "OpposedTest";

        if (components[0]?.includes(THRESHOLD_PREFIX)) {
            threshold.base = Number(components[0].replace(THRESHOLD_PREFIX, "").trim()) || 0;
        } else {
            // If it's not a threshold, it's a standard opposed dice pool
            this.parseDicePool(system, opposed, opposedDicePoolStr);
        }
    }

    /**
     * Sets the final 'test' property on the action based on its name, category, or skill.
     */
    private setTestAction(action: ActionRollType, jsonData: Action) {
        const name = jsonData.name._TEXT;
        const category = jsonData.category?._TEXT;

        // Use a mapping for simple name-to-test assignments
        const testMap: Record<string, string> = {
            "Melee Attack": "MeleeAttackTest",
            "Melee Defense": "PhysicalDefenseTest",
            "Ranged Defense": "PhysicalDefenseTest",
            "Suppressive Fire Defense": "PhysicalDefenseTest",
            "Use Skill": "SkillTest",
        };

        if (name.includes("Reckless Spellcasting")) {
            action.followed.mod = 3;
        }

        if (testMap[name]) {
            action.test = testMap[name];
        } else if (name.includes("Spell Defense")) {
            action.test = "CombatSpellDefenseTest";
        } else if (action.skill === "spellcasting") {
            action.test = "SpellCastingTest";
            action.followed.test = "DrainTest";
        } else if (name.includes("Brute Force")) {
            action.test = "BruteForceTest";
            action.opposed.test = "OpposedBruteForceTest";
            action.opposed.resist.test = "MatrixResistTest";
        } else if (name.includes("Hack on the Fly")) {
            action.test = "HackOnTheFlyTest";
            action.opposed.test = "OpposedHackOnTheFlyTest";
        } else if (name === "Hide" || name === "Jack Out") {
            action.test = "MatrixTest";
            action.opposed.test = name === "Hide" ? "OpposedHideTest" : "OpposedJackOutTest";
        } else if (name === "Matrix Perception") {
            action.test = "MatrixTest";
            action.opposed.test = "OpposedMatrixPerceptionTest";
        } else if (name.includes("Trace Icon")) {
            action.test = "MatrixTest";
            action.opposed.test = "OpposedTraceIconTest";
        } else if (action.skill === "throwing_weapon") {
            action.test = "ThrownAttackTest";
        } else if (action.skill === "summoning") {
            action.test = "SummonSpiritTest";
            action.followed.test = "DrainTest";
            action.opposed.test = "OpposedSummonSpiritTest";
        } else if (action.skill === "compiling") {
            action.test = "CompileSpriteTest";
            action.followed.test = "FadeTest";
            action.opposed.test = "OpposedCompileSpriteTest";
        }else if (jsonData.test?.dice._TEXT.includes("Ranged Defense")) {
            action.test = "RangedAttackTest";
        } else if (category === "Matrix" && name.includes("Defense")) {
            action.test = "MatrixDefenseTest";
        } else if (category === "Matrix" || action.opposed.test === "MatrixDefenseTest") {
            action.test = "MatrixTest";
            if (action.test === "MatrixTest" && action.opposed.test === "OpposedTest")
                action.opposed.test = "MatrixDefenseTest";
        }

        const cls = TestCreator._getTestClass(action.test);
        if (cls) {
            try {
                const testCls = new cls(TestCreator._minimalTestData());
                action.categories = testCls.testCategories;
                action.modifiers = testCls.testModifiers;
            } catch (error) {
                console.error("Error creating test class:", error);
            }
        }
    }

    protected override async getFolder(jsonData: Action, compendiumKey: CompendiumKey): Promise<Folder> {
        const isMatrixAction =
            this.searchSystemActionByName(jsonData.name._TEXT) !== undefined ||
            (this.storedActions[jsonData.name._TEXT]?.test?.includes('Matrix') ?? false);
        const matrixLabel = game.i18n.localize("SR5.Labels.ActorSheet.Matrix");
        const rootFolder = game.i18n.localize("TYPES.Item.action") + (isMatrixAction ? ` (${matrixLabel})` : "");
        const subFolder = jsonData.type?._TEXT || "Unknown";
        return IH.getFolder(compendiumKey, rootFolder, subFolder);
    }
}
