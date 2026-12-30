import { SR5 } from '@/module/config';
import { SR5Actor } from '@/module/actor/SR5Actor';
import { SR5Item } from '@/module/item/SR5Item';
import { ModifiableValue } from '@/module/mods/ModifiableValue';
import { SkillNamingFlow } from '@/module/flows/SkillNamingFlow';
import { AttributeRules } from '@/module/rules/AttributeRules';
import { RiggingRules } from '@/module/rules/RiggingRules';
import { SkillRules } from '@/module/rules/SkillRules';
import type { SkillFieldType } from '@/module/types/template/Skills';
import type { Translation } from '@/module/utils/strings';

/** Why an autosoft doesn't work for a drone. Each one is a translation within SR5.Vehicle.Skills. */
type AutosoftProblem = 'RCCNotEquipped' | 'RunsItsOwn' | 'NotShared' | 'NoWeapon' | 'WrongModel' | 'BetterOne';

/** Something a vehicle can roll in place of a skill of its own. */
interface VehicleSkillRow {
    name: string;
    img: string;
    /** What this row is for: the type of an autosoft and its weapon. */
    detail?: string;
    /** The skill an autosoft stands in for. */
    skillLabel?: string;
    /** The RCC that shares an autosoft. */
    sharedBy?: string;
    /** The autosoft this row is about. */
    uuid?: string;
    rating: number;
    /** The dice of skill and attribute, before any modifiers. */
    pool: number;
    /** Either the key of a skill or the uuid of a weapon is rolled, or else the vehicle evades detection. */
    skill?: string;
    weapon?: string;
    problem?: AutosoftProblem;
}

export interface VehicleSkills {
    isAutopilot: boolean;
    driver?: string;
    rows: VehicleSkillRow[];
    /** Every other skill the vehicle can roll, most of them untrained. */
    others: SkillFieldType[];
}

/**
 * What a vehicle uses in place of skills: autosofts on autopilot, and else the skills of its driver.
 */
export const VehicleSkillFlow = {
    prepareSkills(vehicle: SR5Actor<'vehicle'>): VehicleSkills {
        const isAutopilot = vehicle.system.controlMode === 'autopilot';
        const isDriven = vehicle.isControlledByDriver();
        const rows = isAutopilot ? this.prepareAutosofts(vehicle) : isDriven ? this.prepareDriverSkills(vehicle) : [];

        return {
            isAutopilot,
            driver: isDriven ? vehicle.getVehicleDriver()?.name : undefined,
            rows,
            others: this.prepareOtherSkills(vehicle, rows),
        };
    },

    /**
     * List the skill items of a vehicle, and those skills it only gets for a roll that no row is about.
     */
    prepareOtherSkills(vehicle: SR5Actor<'vehicle'>, rows: VehicleSkillRow[]): SkillFieldType[] {
        const own = vehicle.system.skills.active;
        const rollData = vehicle.getRollData() as SR5Actor['system'];
        const listed = new Set(rows.filter(row => !row.problem).map(row => row.skill));

        const others = Object.entries(rollData.skills.active).filter(([key, skill]) =>
            !own[key] && !listed.has(key) && new ModifiableValue(skill).get('SR5.Autosoft') === undefined
        );
        return [...Object.values(own), ...others.map(([, skill]) => skill)];
    },

    /**
     * List the autosofts a drone runs or could get from its RCC, the working ones first.
     *
     * A Targeting autosoft is listed once for each weapon it is for.
     */
    prepareAutosofts(drone: SR5Actor<'vehicle'>): VehicleSkillRow[] {
        const pilot = drone.system.vehicle_stats.pilot.value;
        const own = RiggingRules.getRunningLocalAutosofts(drone);
        const master = drone.master;
        const shared = master ? RiggingRules.getAllMatchingRCCAutosofts(master) : [];
        const loaded = master ? RiggingRules.getLoadedRCCAutosofts(master) : [];

        const rows = [...own, ...shared].flatMap(item => {
            const isOwn = own.includes(item);
            const isTargeting = item.system.autosoftType === 'targeting';
            const weapons = isTargeting
                ? (drone.itemsForType.get('weapon') ?? []).filter(weapon => RiggingRules.doesAutosoftMatchDrone(drone, item, weapon))
                : [];

            const findProblem = (weapon?: SR5Item<'weapon'>): AutosoftProblem | undefined => {
                if (!isOwn && !master?.isEquipped()) return 'RCCNotEquipped';
                if (!isOwn && own.length > 0) return 'RunsItsOwn';
                if (!isOwn && !loaded.includes(item)) return 'NotShared';
                if (isTargeting && !weapon) return 'NoWeapon';
                if (!RiggingRules.doesAutosoftMatchDrone(drone, item, weapon)) return 'WrongModel';

                const best = RiggingRules.getAllEffectiveAutosofts(drone, weapon)
                    .find(({ item: { system } }) => system.autosoftType === item.system.autosoftType);
                return best?.item === item ? undefined : 'BetterOne';
            };

            return (weapons.length > 0 ? weapons : [undefined]).map((weapon): VehicleSkillRow => {
                const rating = isOwn ? Math.min(item.getRating(), pilot) : item.getRating();
                const skill = RiggingRules.getSkillForAutosoft(item, drone);
                const type = SR5.autosoftTypes[item.system.autosoftType as keyof typeof SR5.autosoftTypes];
                return {
                    name: item.name,
                    img: item.img ?? '',
                    detail: [type ? game.i18n.localize(type as Translation) : '', weapon?.name].filter(Boolean).join(': '),
                    skillLabel: SkillNamingFlow.localizeSkillName(skill),
                    sharedBy: isOwn ? undefined : master?.name,
                    uuid: item.uuid ?? undefined,
                    rating,
                    pool: pilot + rating,
                    skill: isTargeting ? undefined : skill,
                    weapon: weapon?.uuid ?? undefined,
                    problem: findProblem(weapon),
                };
            });
        });

        return rows.sort((a, b) => Number(!!a.problem) - Number(!!b.problem));
    },

    /**
     * List the skills a driver uses for this vehicle. The roll data of a driven vehicle has the values of its driver.
     */
    prepareDriverSkills(vehicle: SR5Actor<'vehicle'>): VehicleSkillRow[] {
        const rollData = vehicle.getRollData() as SR5Actor['system'];
        const keys = [vehicle.getVehicleTypeSkillName(), 'gunnery', 'perception', 'sneaking'];

        return keys.flatMap(key => {
            const skill = key ? vehicle.getSkillByKey(key, rollData.skills) : undefined;
            if (!skill || !key) return [];

            const name = vehicle.isControlledByDriver('rigger', 'remote')
                ? AttributeRules.getMentalAttribute(skill.attribute)
                : skill.attribute;
            const attribute = vehicle.getAttribute(name, { rollData });

            return {
                name: skill.label,
                img: skill.img,
                rating: skill.value,
                pool: Math.max(SkillRules.level(skill) + (attribute?.value ?? 0), 0),
                skill: key,
            };
        });
    },

    registerHooks() {
        Hooks.on('updateActor', (actor) => { this.refreshSheets(actor); });
        for (const hook of ['createItem', 'updateItem', 'deleteItem'] as const) {
            Hooks.on(hook, (item: SR5Item) => { this.refreshSheets(item.actorOwner); });
        }
    },

    /**
     * Render the open sheets of vehicles that show the skills or autosofts of this actor.
     */
    refreshSheets(source: SR5Actor | null | undefined) {
        if (!source) return;

        for (const app of foundry.applications.instances.values()) {
            const vehicle = 'document' in app && app.document instanceof SR5Actor ? app.document.asType('vehicle') : undefined;
            if (!vehicle || vehicle === source || !app.rendered) continue;
            if (source === vehicle.getVehicleDriver() || source === vehicle.master?.actorOwner) void app.render();
        }
    },

    /**
     * Roll a skill of a vehicle with the limit of the vehicle, whoever controls it. SR5#270 'Drone Perception'
     */
    async rollSkill(vehicle: SR5Actor<'vehicle'>, skill: string, options: Shadowrun.ActorRollOptions = {}) {
        const action = vehicle.skillActionData(skill);
        if (!action) return;

        action.limit.attribute = RiggingRules.getVehicleSkillLimit(action.skill, vehicle.system.environment) ?? action.limit.attribute;
        const test = await vehicle.tests.fromAction(action, vehicle, { showDialog: vehicle.tests.shouldShowDialog(options.event) });
        return test?.execute();
    },
};
