import type { SR5Actor } from '@/module/actor/SR5Actor';
import { TestDialog } from '@/module/apps/dialogs/TestDialog';
import { SR5 } from '@/module/config';
import { RiggerSocketFlow } from '@/module/flows/RiggerSocketFlow';
import type { SR5Item } from '@/module/item/SR5Item';
import { PackItemFlow } from '@/module/item/flows/PackItemFlow';
import { ModifiableValue } from '@/module/mods/ModifiableValue';
import { SocketMessage } from '@/module/sockets';
import type { OpposedTest } from '@/module/tests/OpposedTest';
import type { SuccessTest, SuccessTestData } from '@/module/tests/SuccessTest';
import { TestCreator } from '@/module/tests/TestCreator';
import { SR5TestFactory } from './utils';

type RiggerSystem = NonNullable<Actor.CreateData<'character'>['system']>;
type VehicleSystem = NonNullable<Actor.CreateData<'vehicle'>['system']>;

const skillAttributes: Record<string, string> = {
    automatics: 'agility',
    blades: 'agility',
    electronic_warfare: 'logic',
    gunnery: 'agility',
    gymnastics: 'agility',
    hardware: 'logic',
    perception: 'intuition',
    pilot_aircraft: 'reaction',
    pilot_ground_craft: 'reaction',
    sneaking: 'agility',
    spellcasting: 'magic',
};

export const testOptions = { showDialog: false, showMessage: false };

/** An action of the vehicle action pack, by its name. */
export const vehicleAction = async (name: string) => {
    const action = await PackItemFlow.getPackAction(SR5.packNames.VehicleActionsPack, name);
    if (!action) throw new Error(`The vehicle action pack has no ${name}`);
    return action;
};

/** Let a test score exactly this many hits, whatever its dice pool and limit are. */
export const setHits = (test: SuccessTest, hits: number) => {
    const override = { type: 'override', priority: ModifiableValue.Priority.TOP } as const;
    test.data.buyHits = true;
    // Four dice buy one hit, and a limit of zero is no limit.
    ModifiableValue.addUnique(test.data.pool, 'Test', hits * 4, override);
    ModifiableValue.addUnique(test.data.limit, 'Test', 0, override);
};

/**
 * Roll a test with six dice that show these faces, and a 1 after them. Unlike bought hits, these can be rerolled with Edge.
 *
 * @param edge Roll the test on the chat card of this one again, by using Edge.
 */
export const rollFaces = async (test: SuccessTest, faces: number[], edge?: 'executeWithSecondChance' | 'executeWithPushTheLimit') => {
    const { randomUniform } = CONFIG.Dice;
    const left = [...faces];
    let rolled = test;
    if (edge) {
        const message = fromUuidSync(test.data.messageUuid as `ChatMessage.${string}`) as ChatMessage.Stored;
        rolled = await TestCreator.fromMessage(message.id) as unknown as SuccessTest;
    } else {
        const override = { type: 'override', priority: ModifiableValue.Priority.TOP } as const;
        ModifiableValue.addUnique(test.data.pool, 'Test', 6, override);
        ModifiableValue.addUnique(test.data.limit, 'Test', 0, override);
    }

    CONFIG.Dice.randomUniform = () => 1 - ((left.shift() ?? 1) - 0.5) / 6;
    try {
        await rolled[edge ?? 'execute']();
    } finally {
        CONFIG.Dice.randomUniform = randomUniform;
    }
    return rolled;
};

const wait = (milliseconds: number) => new Promise(resolve => { setTimeout(resolve, milliseconds); });

/** Click a button of a dialog as soon as that dialog is there. */
export const clickInDialog = async (selector: string) => {
    for (let tries = 0; tries < 100; tries++) {
        const button = document.querySelector<HTMLElement>(`dialog ${selector}, .dialog ${selector}`);
        if (button) return button.click();
        await wait(20);
    }
    throw new Error(`No dialog has a button ${selector}`);
};

/**
 * Roll every test dialog that opens while something runs.
 *
 * @returns The rolled tests in their order, and how many dialogs were open at the same time.
 */
export const rollDialogs = async (run: () => Promise<unknown>) => {
    const tests: SuccessTest[] = [];
    let open = 0;
    let running = true;

    // A dialog that is closing isn't rendered any more, even while it is still visible.
    const openDialogs = () => [...foundry.applications.instances.values()]
        .filter((app): app is TestDialog => app instanceof TestDialog && app.rendered);

    const answer = async () => {
        while (running) {
            for (const dialog of openDialogs()) {
                if (tests.includes(dialog.test)) continue;
                // Leave time for another dialog to open next to this one.
                await wait(150);
                open = Math.max(open, openDialogs().length);
                tests.push(dialog.test);
                dialog.element.querySelector<HTMLElement>('[data-action="roll"]')!.click();
            }
            await wait(20);
        }
    };

    const answers = answer();
    try {
        await run();
    } finally {
        running = false;
        await answers;
    }
    return { tests, open };
};

/** Collect the tests that are completed while something runs, in that order. */
export const collectTests = async (run: () => Promise<unknown>) => {
    const tests: SuccessTest[] = [];
    const hook = Hooks.on('sr5_afterTestComplete', (test: SuccessTest) => { tests.push(test); });
    try {
        await run();
    } finally {
        Hooks.off('sr5_afterTestComplete', hook);
    }
    return tests;
};

/** Collect the warnings a user gets while something runs. */
export const collectWarnings = async (run: () => Promise<unknown>) => {
    const notifications = ui.notifications as { warn: (message: string) => unknown };
    const warnings: string[] = [];
    Object.defineProperty(notifications, 'warn', { value: (message: string) => warnings.push(message), configurable: true });
    try {
        await run();
    } finally {
        delete (notifications as { warn?: unknown }).warn;
    }
    return warnings;
};

const changingHooks = [
    'preUpdateActor', 'preDeleteActor',
    'preCreateItem', 'preUpdateItem', 'preDeleteItem',
    'preCreateActiveEffect', 'preUpdateActiveEffect', 'preDeleteActiveEffect',
] as const;

/**
 * Let the current user be a player while something runs.
 *
 * The server still knows them as the GM, so changes a player isn't allowed to make are stopped here.
 */
export const asPlayer = async (run: () => unknown) => {
    // Foundry locks the role itself. Both isGM and the ownership of documents ask hasRole.
    const asPlayerRole = foundry.documents.BaseUser.prototype.hasRole.bind({ role: CONST.USER_ROLES.PLAYER } as User);
    Object.defineProperty(game.user, 'hasRole', { value: asPlayerRole, configurable: true });
    const isAllowed = (document: { isOwner: boolean }) => document.isOwner;
    for (const hook of changingHooks) Hooks.on(hook, isAllowed);
    try {
        await run();
    } finally {
        for (const hook of changingHooks) Hooks.off(hook, isAllowed);
        delete (game.user as { hasRole?: unknown }).hasRole;
    }
};

/**
 * Let the current user act as a player, and then their GM do what this player asked for.
 *
 * There is only one client in a test run, so the current user takes both parts.
 */
export const asPlayerWithGM = async (player: User.Stored, run: () => unknown) => {
    const requests: Shadowrun.SocketMessageData[] = [];
    const { emitForGM } = SocketMessage;
    SocketMessage.emitForGM = (type, data) => {
        requests.push(foundry.utils.duplicate(SocketMessage._createMessage(type, data)) as Shadowrun.SocketMessageData);
    };
    try {
        await asPlayer(run);
    } finally {
        SocketMessage.emitForGM = emitForGM;
    }
    for (const request of requests) {
        await RiggerSocketFlow.handleSocketMessage(request, player.id);
    }
};

/** Create the opposing test the way a click on the chat card does. */
export const opposingTest = async (test: SuccessTest, defender: SR5Actor, options = testOptions) => {
    const againstData = foundry.utils.duplicate(test.data) as unknown as SuccessTestData;
    const OpposingTest = TestCreator._getTestClass(againstData.opposed.test)!;
    const data = await OpposingTest._getOpposedActionTestData(againstData, defender, 'no message');
    return new OpposingTest(data!, { source: defender }, options) as OpposedTest;
};

/** Roll an action and its defense, both with a fixed number of hits. */
export const rollOpposed = async (
    action: SR5Item, attacker: SR5Actor, defender: SR5Actor, { hits, defenseHits }: { hits: number; defenseHits: number },
    options = testOptions
) => {
    const test = (await TestCreator.fromItem(action, attacker, testOptions))!;
    setHits(test, hits);
    await test.execute();

    const defense = await opposingTest(test, defender, options);
    setHits(defense, defenseHits);
    await defense.execute();

    return { test, defense };
};

/** The chat card of a test, and what its buttons for resisting do. */
export const cardOf = (test: SuccessTest) => {
    const card = fromUuidSync(test.data.messageUuid as `ChatMessage.${string}`) as ChatMessage.Stored;
    return {
        buttons: [...card.content.matchAll(/resist-action" data-action="(\w+)"/g)].map(([, action]) => action),
        /** Click one of these buttons, and get the tests it rolls. */
        click: (action: string) => collectTests(() => TestCreator.fromMessageAction(card.id, action, testOptions)),
    };
};

/**
 * Creates riggers, their vehicles and their gear.
 *
 * Actors only have the skills a test asks for, by the key the system uses for them.
 */
export class RiggerTestFactory extends SR5TestFactory {
    private readonly players: User.Stored[] = [];
    private otherMessages?: Set<string>;

    constructor() {
        super({ skipDefaultSkills: true });
    }

    override async getOrCreateFolderId(type: 'Actor' | 'Item' | 'Scene') {
        this.otherMessages ??= new Set(game.messages.map(message => message.id!));
        return super.getOrCreateFolderId(type);
    }

    /** A player owning the given actors but none of the others, for use with asPlayerWithGM. */
    async createPlayer({ owned = [], others = [] }: { owned?: Actor.Stored[]; others?: Actor.Stored[] }) {
        const player = await User.create({ name: `#QUENCH ${foundry.utils.randomID()}`, role: CONST.USER_ROLES.PLAYER }) as User.Stored;
        this.players.push(player);

        const { OWNER, NONE } = CONST.DOCUMENT_OWNERSHIP_LEVELS;
        for (const actor of [...owned, ...others]) {
            const level = owned.includes(actor) ? OWNER : NONE;
            await actor.update({ ownership: { [game.user.id]: level, [player.id]: level } });
        }
        return player;
    }

    override async destroy() {
        // Some outcomes always post a card.
        const messages = game.messages.filter(({ id, author }) => author?.isSelf === true && !this.otherMessages?.has(id!));
        await ChatMessage.deleteDocuments(messages.map(message => message.id!));
        this.otherMessages = undefined;

        await super.destroy();
        await User.deleteDocuments(this.players.map(player => player.id));
        this.players.length = 0;
    }

    private skillItems(skills: Record<string, number>) {
        return Object.entries(skills).map(([key, rating]) => ({
            name: key.split('_').map(word => word[0].toUpperCase() + word.slice(1)).join(' '),
            type: 'skill' as const,
            system: {
                type: 'skill',
                skill: { category: 'active', rating, defaulting: true, attribute: skillAttributes[key] },
            },
        }));
    }

    /** A character with Reaction, Agility and Willpower 3 and Intuition and Logic 5. */
    async createRigger(
        { skills = {}, controlRig = 0, system = {} }: { skills?: Record<string, number>; controlRig?: number; system?: RiggerSystem } = {}
    ) {
        return this.createActor({
            type: 'character',
            system: foundry.utils.mergeObject({
                attributes: {
                    reaction: { base: 3 },
                    agility: { base: 3 },
                    willpower: { base: 3 },
                    intuition: { base: 5 },
                    logic: { base: 5 },
                },
                values: { control_rig_rating: { base: controlRig } },
            }, system),
            items: this.skillItems(skills),
        } as Actor.CreateData<'character'> & { type: 'character' });
    }

    /** A ground drone with Pilot, Handling, Speed, Sensor and Body 3 unless told otherwise. */
    async createDrone({ skills = {}, system = {} }: { skills?: Record<string, number>; system?: VehicleSystem } = {}) {
        return this.createActor({
            type: 'vehicle',
            system: foundry.utils.mergeObject({
                isDrone: true,
                vehicleType: 'ground',
                controlMode: 'autopilot',
                environment: 'handling',
                attributes: { body: { base: 3 } },
                vehicle_stats: {
                    pilot: { base: 3 },
                    handling: { base: 3 },
                    speed: { base: 3 },
                    sensor: { base: 3 },
                },
            }, system),
            items: this.skillItems(skills),
        } as Actor.CreateData<'vehicle'> & { type: 'vehicle' });
    }

    async createRcc(owner: Actor.Stored, { rating = 5, sharing = 0, noiseReduction = 0 } = {}) {
        const rcc = await this.createItem({
            type: 'device',
            name: 'RCC',
            system: {
                category: 'rcc',
                sharing,
                noise_reduction: noiseReduction,
                technology: { rating, equipped: true },
            },
        }, { parent: owner } as Item.ConstructionContext);
        await owner.update({ system: { matrix: { device: rcc.id } } });
        return rcc as SR5Item<'device'>;
    }

    /** A weapon with 30 rounds that is rolled with the given skill in someone's hands. */
    async createWeapon(
        owner: Actor.Stored,
        { name = 'FN HAR', skill = 'automatics', category = 'range', chummerName = '' } = {}
    ) {
        return await this.createItem({
            type: 'weapon',
            name,
            system: {
                category,
                action: { skill, attribute: 'agility' },
                ammo: { current: { value: 30, max: 30 } },
                range: { modes: { single_shot: true } },
                importFlags: chummerName ? { name: chummerName, category: '', sourceid: '', isFreshImport: false } : null,
                technology: { equipped: true },
            },
        } as Item.CreateData<'weapon'> & { type: 'weapon' }, { parent: owner } as Item.ConstructionContext) as SR5Item<'weapon'>;
    }

    async createAutosoft(
        owner: Actor.Stored,
        autosoftType: string,
        { rating = 3, name = 'Autosoft', ...system }: { rating?: number; name?: string } & Record<string, unknown> = {}
    ) {
        return await this.createItem({
            type: 'program',
            name,
            system: foundry.utils.mergeObject({
                type: 'autosoft',
                autosoftType,
                technology: { rating, equipped: true },
            }, system),
        } as Item.CreateData<'program'> & { type: 'program' }, { parent: owner } as Item.ConstructionContext) as SR5Item<'program'>;
    }
}
