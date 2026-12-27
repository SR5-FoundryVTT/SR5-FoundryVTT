import { SR5Actor } from './../SR5Actor';
import { FLAGS, SYSTEM_NAME } from "../../constants";
import { TestCreator } from '../../tests/TestCreator';

/**
 * Chat message mode for a public test message whose critical parts only show to GMs and owners of the tested actor.
 */
export const GM_ONLY_MESSAGE_MODE = 'gmOnly';

/**
 * Handle display of public test chat message content for users with and without owner permissions
 * for the actor used in that test.
 *
 * A test posted with the gm only message mode marks parts of its chat message as 'gm only content'.
 * During rendering of that chat message on each users client, the content marked as 'gm only content' will be
 * hidden, if they don't owned the used actor for that test.
 */
export const GmOnlyMessageContentFlow = {
    /**
     * Callback handler for the Foundry 'renderChatMessageHTML' hook.
     *
     * Shows the gm only content of a success test message to users that can see it; it stays hidden for anyone else.
     *
     * @param message The rendered chat message
     * @param html The DOM elements of the chat message
     */
    chatMessageListeners(message: ChatMessage, html: HTMLElement) {
        // Directly access test data to avoid unnecessary test creation.
        const testData = TestCreator.getTestDataFromMessage(message.id as string);
        if (!testData?.data) return;

        if (GmOnlyMessageContentFlow.canSeeGmOnlyContent(message)) {
            // Revealed content makes the card taller. Follow it only when the log was at the bottom,
            // so reading older messages isn't interrupted.
            const wasAtBottom = ui.chat.isAtBottom;
            html.querySelectorAll('.gm-only-content').forEach(element => element.classList.remove('gm-only-content'));
            if (wasAtBottom) void ui.chat.scrollBottom();
        }
    },

    /**
     * Register the gm only message mode with Foundry's chat message modes.
     *
     * The mode is added to the existing modes object, as data fields use it as their choices.
     */
    registerMessageMode() {
        CONFIG.ChatMessage.modes[GM_ONLY_MESSAGE_MODE] = {
            label: 'SR5.ChatMessageModes.GmOnly',
            icon: 'fa-solid fa-user-lock',
            // The message itself is public; only parts of its content are hidden.
            handler: (chatData) => {
                chatData.whisper = [];
                chatData.blind = false;
            },
        };
    },

    /**
     * Should GMOnly content be applied or not?
     *
     * @param rollMode The chat message mode of the test
     * @param actor The actor used for the test
     * @returns true, when GMOnlyContent is to be used for chat message.
     */
    applyGmOnlyContent(rollMode: string, actor?: SR5Actor | null): boolean {
        return rollMode === GM_ONLY_MESSAGE_MODE && !!actor;
    },

    /**
     * Was the message posted with gm only content applied?
     *
     * @param message A chat message posted by a SuccessTest
     */
    hasGmOnlyContent(message: ChatMessage): boolean {
        return message.content.includes('gm-only-content');
    },

    /**
     * Can the current user see the gm only content of a test message?
     *
     * GMs and owners of the test actor can. A test without an actor shows it to everyone.
     *
     * @param message A chat message posted by a SuccessTest
     */
    canSeeGmOnlyContent(message: ChatMessage): boolean {
        const user = game.user;
        if (!user || user.isGM) return true;

        const testData = message.getFlag(SYSTEM_NAME, FLAGS.Test) as { data?: { sourceActorUuid?: string } } | undefined;
        const actorUuid = testData?.data?.sourceActorUuid;
        const actor = actorUuid ? fromUuidSync(actorUuid) as Actor | null : null;

        return !actor || actor.isOwner;
    }
};