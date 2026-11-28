import { SR5Die } from "./SR5Die";
import { FLAGS, SYSTEM_NAME } from "../constants";
import { GmOnlyMessageContentFlow } from "../actor/flows/GmOnlyMessageContentFlow";

type DiceSoNiceDieType = `d${string}`;

export type DiceSoNicePreset = {
    type: DiceSoNiceDieType,
    labels: string[],
    system: string,
    colorset?: string,
    font?: string,
    fontScale?: number | Record<string, number>,
    bumpMaps?: string[],
    values?: { min: number, max: number, step?: number },
    emissiveMaps?: string[],
    emissive?: string | number,
    emissiveIntensity?: number,
    atlas?: string,
    backgrounds?: {
        labels?: string[],
        bumpMaps?: string[],
        emissiveMaps?: string[],
    },
    labelScale?: number,
    modelFile?: string,
    scaleModifier?: number,
    valueMap?: Record<string | number, number>,
};

/**
 * A preset as Dice So Nice stores it once registered: a `DicePreset` instance,
 * not the plain registration data. Bump maps live on `bumps` here, while
 * `addDicePreset` expects them on `bumpMaps`.
 *
 * Instances can be shared between Dice So Nice rebuilds (the base presets are
 * module level singletons), so they must never be mutated.
 */
export type DiceSoNiceLoadedPreset = {
    type: DiceSoNiceDieType,
    labels: string[],
    system: string,
    colorset?: string | null,
    font?: string,
    fontScale?: number | Record<string, number> | null,
    bumps?: string[],
    emissiveMaps?: string[],
    emissive?: string | number,
    emissiveIntensity?: number,
    atlas?: string | null,
    backgrounds?: DiceSoNicePreset['backgrounds'],
    labelScale?: number,
    modelFile?: string | null,
    scaleModifier?: number,
    valueMap?: Record<string | number, number> | null,
};

export type DiceSoNiceSystem = {
    dice: Map<DiceSoNiceDieType, DiceSoNiceLoadedPreset>
};

/*
 * Interface to interact with Dice So Nice module.
 * https://gitlab.com/riccisi/foundryvtt-dice-so-nice/-/wikis/Integration
 */
export interface DiceSoNice {
    /**
     * Show the 3D Dice animation for the Roll made by the User.
     *
     * @param roll an instance of Roll class to show 3D dice animation.
     * @param user the user who made the roll (game.user by default).
     * @param synchronize if the animation needs to be sent and played for each players (true/false).
     * @param whisper list of users or userIds who can see the roll, leave it empty if everyone can see.
     * @param blind if the roll is blind for the current user
     * @param messageID ChatMessage related to this roll (default: null)
     * @param speaker Object based on the ChatSpeakerData data schema related to this roll. Useful to fully support DsN settings like "hide npc rolls". (Default: null)
     * @param options Object with 2 booleans: ghost (default: false) and secret (default: false)
     * @returns {Promise<boolean>} when resolved true if the animation was displayed, false if not.
     */
    showForRoll: (
        roll: Roll,
        user: User,
        synchronize: boolean,
        whisper: User[] | string[] | null,
        blind: boolean,
        messageID?: string | null,
        speaker?: foundry.documents.ChatMessage.SpeakerData | null,
        options?: { ghost?: boolean, secret?: boolean }
    ) => Promise<boolean>;

    /**
     * Register a new dice preset.
     * 
     * The dice parameter has the following attributes:
     * - type: should be a registered dice type (d4, d6, d8, d10, d12, d14, d16, d20, d24, d30, d100)
     * - labels: contains either strings (Unicode) or a path to a texture (png, gif, jpg, webp). The texture file size should be 256x256.
     * - system: should be a system ID previously registered.
     * - colorset (optional): the name of a colorset (either a custom one or from the DsN colorset list).
     * - font (optional): the name of the font family. This can be a Webfont too (e.g., Arial, monospace, etc). This setting overwrites the colorset font setting.
     * - fontScale (optional): the scale of the font size (default: 1). This setting overwrites the colorset fontScale setting.
     * - bumpMaps (optional): an array of bumpMap textures that should follow the exact same order as labels.
     * - values (optional): an object with the min and max value on the die.
     * - emissiveMaps (optional): an array of emissive textures that should follow the exact same order as labels.
     * - emissive (optional): the color of the light (hex code) emitted by the dice. Default: 0x000000 (no light).
     * - atlas (optional): a TexturePacker JSON spritesheet that contains labels/bumps/emissiveMaps for this dice preset. Can be used for multiple types to create a single spritesheet for a full dice set.
     */
    addDicePreset: (
        dice: DiceSoNicePreset,
        shape?: DiceSoNiceDieType,
    ) => void;

    /**
     * Get loaded Dice So Nice systems and their registered dice presets.
     */
    getLoadedDiceSystems: () => Map<string, DiceSoNiceSystem>;

    /**
     * Whether this client animates dice, following its own Dice So Nice settings.
     */
    isEnabled: () => boolean;
};

/**
 * Passed to the `diceSoNiceMessagePreProcess` hook on every client; set `willTrigger3DRoll`
 * to false to skip animating the message rolls on this client.
 */
export type DiceSoNiceInterception = {
    willTrigger3DRoll: boolean;
};

const D6_DIE_TYPE = 'd6';
const SR5_DIE_TYPE = `d${SR5Die.DENOMINATION}` as const;

/**
 * Build SR5 `ds` registration data from a loaded `d6` Dice So Nice preset.
 *
 * The new preset keeps the original asset references and presentation
 * settings, but changes the die type to `ds` so SR5 rolls continue to use
 * their own denomination and any `ds`-specific effects keep working.
 *
 * The source is read field by field into a new plain object: it is a
 * `DicePreset` instance, which `foundry.utils.deepClone` returns by reference.
 */
export function mirrorD6Preset(source: DiceSoNiceLoadedPreset, system: string): DiceSoNicePreset {
    const preset: DiceSoNicePreset = {
        type: SR5_DIE_TYPE,
        labels: [...source.labels],
        system,
    };

    if (source.colorset) preset.colorset = source.colorset;
    if (source.font) preset.font = source.font;
    if (source.fontScale != null) preset.fontScale = foundry.utils.deepClone(source.fontScale);
    if (source.bumps?.length) preset.bumpMaps = [...source.bumps];
    if (source.emissiveMaps?.length) preset.emissiveMaps = [...source.emissiveMaps];
    if (source.emissive) preset.emissive = source.emissive;
    if (source.emissiveIntensity != null) preset.emissiveIntensity = source.emissiveIntensity;
    if (source.atlas) preset.atlas = source.atlas;
    if (source.backgrounds) preset.backgrounds = foundry.utils.deepClone(source.backgrounds);
    if (source.labelScale != null) preset.labelScale = source.labelScale;
    if (source.modelFile) preset.modelFile = source.modelFile;
    if (source.scaleModifier != null) preset.scaleModifier = source.scaleModifier;
    if (source.valueMap) preset.valueMap = { ...source.valueMap };

    return preset;
}

/**
 * Build SR5 `ds` presets for every loaded Dice So Nice system that exposes a
 * `d6` preset.
 *
 * Systems without a `d6` entry are ignored. The returned presets are meant to
 * be re-registered with Dice So Nice during `diceSoNiceReady` so the SR5 `ds`
 * die can use the same visual systems as `d6`.
 */
export function mirrorD6Presets(systems: Map<string, DiceSoNiceSystem>): DiceSoNicePreset[] {
    const presets: DiceSoNicePreset[] = [];

    for (const [system, diceSystem] of systems) {
        const d6Preset = diceSystem.dice.get(D6_DIE_TYPE);
        if (!d6Preset) continue;

        presets.push(mirrorD6Preset(d6Preset, system));
    }

    return presets;
}

/**
 * The chat message fields that decide who sees a roll's dice.
 */
export type DiceSoNiceMessage = {
    whisper: readonly (string | null | undefined)[];
    isContentVisible: boolean;
};

/**
 * Arguments for `dice3d.showForRoll` that control which clients animate a roll.
 */
export type DiceSoNiceAudience = {
    /** User ids of the other clients that animate the roll; `null` means everyone. */
    users: string[] | null;
    /** Skip the animation on this client. */
    blind: boolean;
};

/**
 * Decide which clients animate the dice of a chat message, matching who can read it.
 *
 * Other clients animate the roll when they receive the message: its whisper recipients,
 * otherwise everyone. This client animates the roll when it can read the content, so the
 * author of a blind roll doesn't see the dice unless they are a GM.
 *
 * @param message The chat message posted for the roll.
 */
export function diceSoNiceAudience(message: DiceSoNiceMessage): DiceSoNiceAudience {
    const whisper = message.whisper.filter((id): id is string => !!id);
    return {
        users: whisper.length > 0 ? whisper : null,
        blind: !message.isContentVisible,
    };
}

/**
 * Drop Foundry's dice sound from an initiative message whose dice this client animates.
 *
 * Initiative dice are shown through `dice3d.showForRoll` rather than the message rolls, so
 * Dice So Nice doesn't remove the sound itself. Foundry plays the message sound after the
 * `createChatMessage` hooks have run.
 */
function muteAnimatedInitiativeSound(message: ChatMessage) {
    if (!message.getFlag('core', 'initiativeRoll') || message.sound !== CONFIG.sounds.dice) return;
    if (!message.isContentVisible || !game.dice3d?.isEnabled()) return;
    // @ts-expect-error Accessing a setting from another module; no types available.
    if (game.settings.get('dice-so-nice', 'disabledForInitiative') === true) return;

    message.updateSource({ sound: null });
}

/**
 * Keep Dice So Nice from animating the dice of a test message on clients that can't see its
 * gm only content. The card itself stays visible.
 */
function skipHiddenGmOnlyDice(messageId: string, interception: DiceSoNiceInterception) {
    const message = game.messages.get(messageId);
    if (!message?.getFlag(SYSTEM_NAME, FLAGS.Test)) return;

    if (GmOnlyMessageContentFlow.hasGmOnlyContent(message) && !GmOnlyMessageContentFlow.canSeeGmOnlyContent(message))
        interception.willTrigger3DRoll = false;
}

export function initDiceSoNice() {
    Hooks.once('diceSoNiceReady', (dice3d) => {
        if (!dice3d) return;

        for (const preset of mirrorD6Presets(dice3d.getLoadedDiceSystems())) {
            dice3d.addDicePreset(preset, D6_DIE_TYPE);
        }
    });

    Hooks.on('diceSoNiceMessagePreProcess', skipHiddenGmOnlyDice);
    Hooks.on('createChatMessage', muteAnimatedInitiativeSound);
}
