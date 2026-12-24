import { SR5Actor } from '../SR5Actor';
import {FLAGS, SYSTEM_NAME} from '../../constants';
import { SocketMessage } from "../../sockets";
import { SuccessTest } from '../../tests/SuccessTest';
import { Helpers } from '../../helpers'

export interface TeamworkMessageData {
    skill: string,
    additionalDice: number,
    additionalLimit: number,
    criticalGlitch: boolean
}

/** What one assistant adds to a teamwork test. */
export interface TeamworkParticipant {
    name: string,
    hits: number,
    glitched: boolean,
    criticalGlitch: boolean
}

export class TeamworkTest {
    /** Results are added to messages one after another, each to what the one before saved. */
    static readonly #updates = new foundry.utils.Semaphore(1);

    static chatMessageListeners(message: ChatMessage, html: HTMLElement | JQuery) {
        html = $(html);
        if( !html?.find('.sr5-teamwork-addparticipant') ) return;

        $(html).find('.sr5-teamwork-addparticipant').on('click', async () => await this.addParticipant(message));
        $(html).find('.sr5-teamwork-start').on('click', () => this.rollTeamworkTest(message));
    }

    /**
     * This method prompts the user to roll the skill chosen in the teamwork test from a chosen actor @see Helpers.chooseFromAvailableActors
     * The result is forwarded to @see addResultsToMessage to add text and flag data to the original message
     * 
     * @param message 
     * @returns 
     */
    static async addParticipant(message: ChatMessage) {
        const actor = await Helpers.chooseFromAvailableActors() as SR5Actor;

        if (!actor) {
            //in a normal running game this should not happen
            ui.notifications?.error('SR5.Errors.NoAvailableActorFound', {localize: true});
            return
        }

        const teamworkData = message.getFlag(SYSTEM_NAME, FLAGS.Test) as TeamworkMessageData
        const results = await actor.rollSkill(teamworkData.skill) as SuccessTest | undefined;
        if (results?.rolls.length) {
            await this.addResultsToMessage(message, actor, results);
        }
    }

    /**
     * Add the result of an assistant to the original message, through a GM for other users.
     * @param message to add the result to
     * @param actor that made the roll
     * @param results of the roll
     */
    static async addResultsToMessage(message: ChatMessage, actor: SR5Actor, results: SuccessTest) {
        const roll = results.rolls[0];
        const participant: TeamworkParticipant = {
            name: actor.name,
            hits: results.data.values.netHits.value,
            glitched: roll.glitched,
            criticalGlitch: roll.total === 0 && roll.glitched,
        };

        if (game.user?.isGM) {
            await this.#updates.add(this._addParticipantToMessage.bind(this), message, participant);
        } else {
            this._sendUpdateSocketMessage(message, participant);
        }
    }

    /**
     * Add the text and flag data of an assistant to what the message holds now.
     */
    static async _addParticipantToMessage(message: ChatMessage, participant: TeamworkParticipant) {
        const teamworkData = foundry.utils.deepClone(message.getFlag(SYSTEM_NAME, FLAGS.Test)) as TeamworkMessageData;
        teamworkData.additionalDice = (teamworkData.additionalDice ?? 0) + participant.hits;
        if (participant.hits > 0 && !participant.glitched) {
            teamworkData.additionalLimit = (teamworkData.additionalLimit ?? 0) + 1;
        }
        if (participant.criticalGlitch) {
            teamworkData.criticalGlitch = true;
        }

        const wrapper = document.createElement('div');
        wrapper.innerHTML = message.content;
        const entry = document.createElement('div');
        entry.textContent = `${participant.name}: ${participant.hits}`;
        if (participant.glitched) entry.textContent += ` ${game.i18n.localize('SR5.Skill.Teamwork.Glitched')}`;
        wrapper.querySelector('.sr5-teamwork-participants')?.append(entry);

        await message.update({
            content: wrapper.innerHTML,
            flags: { [SYSTEM_NAME]: { [FLAGS.Test]: teamworkData } },
        });
    }

    /**
     * This method prompts the roll of the final teamwork test of the leader
     * @param message 
     */
    static rollTeamworkTest(message: ChatMessage) {
        const teamworkData = message.getFlag(SYSTEM_NAME, FLAGS.Test) as TeamworkMessageData
        const actor = game.actors?.get(message.speaker.actor!) as SR5Actor;
        
        void actor?.rollTeamworkTest(teamworkData.skill, teamworkData)
    }

    /**
     * Send out a socket message to a connected GM to add the result of an assistant.
     */
    static _sendUpdateSocketMessage(message: ChatMessage, participant: TeamworkParticipant) {
        return SocketMessage.emitForGM(FLAGS.TeamworkTestFlow, { messageUuid: message.uuid, participant });
    }

    /**
     * Handle a sent socket message to add the result of an assistant to a message.
     */
    static async _handleUpdateSocketMessage(socketMessage: Shadowrun.SocketMessageData) {
        if (!game.user?.isGM) return;

        const requiredProps = ['messageUuid', 'participant'] as const;
        const missingProps = requiredProps.some(prop => !Object.hasOwn(socketMessage.data, prop));
        if (missingProps) {
            console.error(`Shadowrun 5e | Teamwork Socket Message is missing necessary properties`, socketMessage);
            return;
        }

        const message = fromUuidSync(socketMessage.data.messageUuid) as ChatMessage | null;
        if (!message) return;

        await this.#updates.add(this._addParticipantToMessage.bind(this), message, socketMessage.data.participant as TeamworkParticipant);
    }
}
