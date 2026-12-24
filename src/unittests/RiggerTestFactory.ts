import type { SR5Item } from '@/module/item/SR5Item';
import { SR5TestFactory } from './utils';

type RiggerSystem = NonNullable<Actor.CreateData<'character'>['system']>;
type VehicleSystem = NonNullable<Actor.CreateData<'vehicle'>['system']>;

const skillAttributes: Record<string, string> = {
    automatics: 'agility',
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

/**
 * Creates riggers, their vehicles and their gear.
 *
 * Actors only have the skills a test asks for, by the key the system uses for them.
 */
export class RiggerTestFactory extends SR5TestFactory {
    constructor() {
        super({ skipDefaultSkills: true });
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
