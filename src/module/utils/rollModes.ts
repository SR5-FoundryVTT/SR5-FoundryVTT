/**
 * Foundry's roll mode names before v14, mapped to the chat message modes that replaced them.
 */
export const LEGACY_ROLL_MODE_MAP = {
    publicroll: 'public',
    gmroll: 'gm',
    blindroll: 'blind',
    selfroll: 'self',
} as const;

/**
 * Translate a legacy roll mode name into a chat message mode, leaving other values as they are.
 *
 * Foundry replaces modes it doesn't know with the default mode of the user, so a legacy name for
 * a private roll could otherwise post publicly.
 */
export function toMessageMode(rollMode: string): ChatMessage.Mode {
    return Object.hasOwn(LEGACY_ROLL_MODE_MAP, rollMode)
        ? LEGACY_ROLL_MODE_MAP[rollMode as keyof typeof LEGACY_ROLL_MODE_MAP]
        : rollMode as ChatMessage.Mode;
}
