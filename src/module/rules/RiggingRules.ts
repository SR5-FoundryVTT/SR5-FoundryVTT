import type { DeepPartial } from 'fvtt-types/utils';
import { SR5Actor } from '@/module/actor/SR5Actor';
import { SR5Item } from '@/module/item/SR5Item';
import { SR5 } from '@/module/config';
import { DataDefaults } from '@/module/data/DataDefaults';
import { ModifiableValue } from '@/module/mods/ModifiableValue';
import { AttributeRules } from '@/module/rules/AttributeRules';
import { SkillRules } from '@/module/rules/SkillRules';
import { SuccessTestData } from '@/module/tests/SuccessTest';
import type { ActionRollType, DamageType, MinimalActionType } from '@/module/types/item/Action';
import type { AutosoftType } from '@/module/types/item/Program';
import type { SkillFieldType } from '@/module/types/template/Skills';

/** An autosoft that works for a drone, and the rating it has there. */
interface EffectiveAutosoft {
    item: SR5Item<'program'>;
    rating: number;
    source: 'local' | 'rcc';
}

export class RiggingRules {
    /**
     * Modify the roll data by using the Driver's data
     * @param driver - the Actor that is driving
     * @param rollData
     */
    static modifyRollDataForDriver(driver: SR5Actor, rollData: SR5Actor['system']) {
        const injectAttributes = ['intuition', 'reaction', 'logic', 'agility'];
        AttributeRules.injectAttributes(injectAttributes, driver, rollData, { bigger: false });

        const injectSkills = [
            'perception', 'sneaking', 'gunnery', 'electronic_warfare', ...this.PilotSkills, ...this.MeleeSkills
        ];
        SkillRules.injectSkills(injectSkills, driver, rollData, { bigger: false });
    }
    /**
     * Inject the jumped-in rigger's Matrix VR initiative into vehicle rollData without mutating actor.system.
     */
    static injectDriverInitiative(driver: SR5Actor, rollData: SR5Actor['system']) {
        const driverInit = (driver.system.initiative as any)?.matrix ?? driver.system.initiative?.current;
        if (!driverInit || !rollData.initiative?.current) return;

        rollData.initiative = structuredClone(rollData.initiative);

        const constVal = driverInit.constant?.value ?? 0;
        const diceVal = driverInit.dice?.value ?? 0;

        ModifiableValue.addUnique(rollData.initiative.current.constant, 'SR5.Rigger.JumpedIn', constVal, {
            type: 'override',
            priority: ModifiableValue.Priority.TOP
        });
        ModifiableValue.addUnique(rollData.initiative.current.dice, 'SR5.Rigger.JumpedIn', diceVal, {
            type: 'override',
            priority: ModifiableValue.Priority.TOP
        });
        ModifiableValue.calcTotal(rollData.initiative.current.constant);
        ModifiableValue.calcTotal(rollData.initiative.current.dice, { min: 0, max: 5 });
        (rollData.initiative.current.dice as any).text = `${rollData.initiative.current.dice.value}d6`;
    }

    static readonly PilotSkills = [
        'pilot_aerospace',
        'pilot_aircraft',
        'pilot_exotic_vehicle',
        'pilot_ground_craft',
        'pilot_walker',
        'pilot_watercraft'
    ] as const;

    /**
     * Dice pool bonus of hot-sim on Vehicle actions while jumped in. See SR5#266 'VR and Rigging'
     */
    static hotSimModifier(): number {
        return 1;
    }

    /**
     * Skills to attack with the arm of a drone, see R5#165 'Mechanical Arm'
     */
    static readonly MeleeSkills = [
        'blades',
        'clubs',
        'exotic_melee_weapon',
        'unarmed_combat'
    ] as const;

    /**
     * The skills that are used to control a vehicle, and the attribute each of them is rolled with.
     */
    static readonly VehicleSkillAttributes: Readonly<Record<string, SkillFieldType['attribute']>> = {
        perception: 'intuition',
        sneaking: 'agility',
        gunnery: 'agility',
        electronic_warfare: 'logic',
        pilot_aerospace: 'reaction',
        pilot_aircraft: 'reaction',
        pilot_exotic_vehicle: 'reaction',
        pilot_ground_craft: 'reaction',
        pilot_walker: 'reaction',
        pilot_watercraft: 'reaction',
        blades: 'agility',
        clubs: 'agility',
        exotic_melee_weapon: 'agility',
        unarmed_combat: 'agility',
    };

    /**
     * Those of them nobody can use untrained. See SR5#142 'Electronic Warfare' and SR5#146 'Vehicle Skills'
     */
    static readonly VehicleSkillsWithoutDefaulting: readonly string[] = [
        'electronic_warfare', 'exotic_melee_weapon',
        'pilot_aerospace', 'pilot_aircraft', 'pilot_exotic_vehicle', 'pilot_walker'
    ];

    /**
     * The limit of a vehicle for a skill that is rolled with it. SR5#270 'Drone Perception' and 'Drone Infiltration'
     */
    static getVehicleSkillLimit(skill: string, environment: 'handling' | 'speed') {
        if (skill === 'perception') return 'sensor';
        if (skill === 'sneaking') return 'handling';
        return this.isPilotSkill(skill) ? environment : undefined;
    }

    /**
     * Is this the skill of a Vehicle Test? See SR5#199 'Vehicle Tests'
     */
    static isPilotSkill(skill: string): boolean {
        return (this.PilotSkills as readonly string[]).includes(skill);
    }

    /**
     * Is this one of the skills in the Vehicle Skills category? See SR5#146 'Vehicle Skills'
     */
    static isVehicleSkill(skill: string): boolean {
        return skill === 'gunnery' || this.isPilotSkill(skill);
    }

    /**
     * Determine if the provided testData should be considered a matrix action when a Rigger is jumped in
     * Defined in SR5 pg #266 "VR AND RIGGING"
     * @param testData
     */
    static isConsideredMatrixAction(testData: SuccessTestData): boolean {
        if (testData.categories.includes('rigging')) return true;
        if (['sensor', 'handling', 'speed'].includes(testData.action.limit.attribute)) return true;
        return this.isVehicleSkill(testData.action.skill);
    }

    /**
     * The speeds in meters per Combat Turn that change the damage of a ramming vehicle, and how often its Body counts
     * then. SR5#203 'Ramming Damage Table'
     */
    static readonly RammingSpeeds = [
        { min: 1, max: 10, multiplier: 0.5 },
        { min: 11, max: 50, multiplier: 1 },
        { min: 51, max: 200, multiplier: 2 },
        { min: 201, max: 300, multiplier: 3 },
        { min: 301, max: 500, multiplier: 5 },
        { min: 501, max: Infinity, multiplier: 10 },
    ] as const;

    /** The row of the Ramming Damage Table for a speed. The slowest one also stands for a vehicle that can't move. */
    static getRammingSpeed(speedMetersPerTurn: number) {
        return this.RammingSpeeds.find(({ max }) => speedMetersPerTurn <= max)!;
    }

    /**
     * Multiplier based on the Ramming Damage Table (SR5 CRB p. 203)
     */
    static calculateRammingMultiplier(speedMetersPerTurn: number): number {
        return speedMetersPerTurn <= 0 ? 0 : this.getRammingSpeed(speedMetersPerTurn).multiplier;
    }

    /**
     * Calculate the base damage of a ramming vehicle from its Body and speed (SR5 CRB p. 203).
     */
    static calculateRammingDV(attackerBody: number, speedMetersPerTurn: number): number {
        return Math.ceil(attackerBody * RiggingRules.calculateRammingMultiplier(speedMetersPerTurn));
    }

    /**
     * Characters have 6 dice less to resist the damage of a ramming vehicle, other vehicles don't. SR5#203 'Ramming'
     */
    static applyRammingArmorPenetration(damage: DamageType, target: SR5Actor) {
        ModifiableValue.setUnique(damage.ap, 'SR5.Tests.RammingTest', target.isType('vehicle') ? 0 : -6);
        ModifiableValue.calcTotal(damage.ap);
    }

    /**
     * A vehicle on autopilot defends itself with Pilot + autosoft [Handling].
     * SR5#184 'Sensor Defense Table' and SR5#205 'Attacks against Vehicles'
     */
    static readonly AutopilotDefense = {
        attribute: 'pilot',
        attribute2: '',
        skill: '',
        limit: { attribute: 'handling' }
    } as const satisfies DeepPartial<MinimalActionType>;

    static isAutopilotDefense(action: ActionRollType): boolean {
        const { attribute, skill, limit } = this.AutopilotDefense;
        return action.attribute === attribute && action.skill === skill && action.limit.attribute === limit.attribute;
    }

    /**
     * The dice pool modifier for sensors that look for this target. SR5#184 'Signature Table'
     *
     * Whether a vehicle is electric or oversized isn't known, so that part of the table is left to the user.
     */
    static getSignatureModifier(target: SR5Actor): number {
        const vehicle = target.asType('vehicle');
        if (!vehicle) return target.isType('character') ? -3 : 0;
        if (!vehicle.system.isDrone) return 0;
        return vehicle.system.category === 'micro' ? -6 : -3;
    }

    /**
     * Resolve opposed defense action fields for a vehicle or non-vehicle actor in rigging/sensor tests.
     */
    static resolveOpposedActorAction(
        actor: SR5Actor,
        variant: 'vehicle' | 'sensorLock',
        options: {
            limitAttribute?: MinimalActionType['limit']['attribute'];
            opposedSkill?: string;
            opposedAttribute?: MinimalActionType['attribute'];
        } = {}
    ): DeepPartial<MinimalActionType> {
        const vehicleData = actor.asType('vehicle');
        if (vehicleData) {
            const isAutopilot = vehicleData.system.controlMode === 'autopilot';
            const attribute = isAutopilot ? 'pilot' : 'reaction';
            if (variant === 'sensorLock') {
                return isAutopilot ? this.AutopilotDefense : {
                    attribute,
                    attribute2: '',
                    skill: 'sneaking',
                    limit: { attribute: 'handling' }
                };
            }

            // Both sides of a vehicle action use the same limit.
            const limitAttribute = ['handling', 'speed'].includes(options.limitAttribute ?? '')
                ? options.limitAttribute
                : vehicleData.system.environment;
            return {
                attribute,
                attribute2: '',
                skill: actor.getVehicleTypeSkillName() || 'pilot_ground_craft',
                limit: { attribute: limitAttribute }
            };
        }

        if (variant === 'sensorLock') {
            return {
                attribute: 'agility',
                attribute2: '',
                skill: 'sneaking',
                limit: { attribute: 'physical' }
            };
        }

        if (options.opposedSkill && options.opposedAttribute) {
            return {
                attribute: options.opposedAttribute,
                attribute2: '',
                skill: options.opposedSkill
            };
        }

        return {
            attribute: 'reaction',
            attribute2: 'intuition',
            skill: ''
        };
    }

    /**
     * Calculate how many programs a drone can run at once: half of its Device Rating, which is its Pilot rating.
     * Autosofts and cyberprograms share these slots. SR5#269 'Autosofts'
     */
    static getMaxAutosoftSlots(drone: SR5Actor): number {
        if (!drone.isType('vehicle')) return 0;
        const pilot = drone.system.vehicle_stats?.pilot?.value || 1;
        return Math.ceil(pilot / 2);
    }

    /**
     * Get all programs a drone runs itself, each of them uses one of its slots.
     */
    static getRunningPrograms(drone: SR5Actor): SR5Item<'program'>[] {
        if (!drone.isType('vehicle')) return [];
        return (drone.itemsForType.get('program') ?? []).filter(item => item.isEquipped());
    }

    /**
     * Get the autosofts a drone runs itself.
     */
    static getRunningLocalAutosofts(drone: SR5Actor): SR5Item<'program'>[] {
        return this.getRunningPrograms(drone).filter(({ system }) => system.type === 'autosoft');
    }

    /**
     * Get all running autosofts that are linked to this RCC.
     *
     * Both always belong to the same actor. Only the id within the link counts, since a copy or an unlinked token
     * of that actor has another uuid.
     */
    static getAllMatchingRCCAutosofts(rccItem: SR5Item): SR5Item<'program'>[] {
        if (!rccItem.isType('device') || rccItem.system.category !== 'rcc') return [];

        const programs = rccItem.actorOwner?.itemsForType.get('program') ?? [];
        return programs.filter(({ system }) =>
            system.type === 'autosoft'
            && system.technology.equipped
            && system.technology.master.split('.').at(-1) === rccItem.id
        );
    }

    /**
     * Get the autosofts an RCC shares with its drones. The best ones count, if it runs more than its Sharing rating.
     */
    static getLoadedRCCAutosofts(rccItem: SR5Item): SR5Item<'program'>[] {
        if (!rccItem.isType('device') || rccItem.system.category !== 'rcc') return [];

        const sharing = Number(rccItem.system.sharing || 0);
        if (sharing <= 0) return [];

        return this.getAllMatchingRCCAutosofts(rccItem)
            .sort((a, b) => b.getRating() - a.getRating() || a.name.localeCompare(b.name))
            .slice(0, sharing);
    }

    /**
     * Get the active equipped RCC for an actor (either its own equipped matrix device or its equipped master RCC).
     */
    static getActiveRCC(actor: SR5Actor): SR5Item<'device'> | undefined {
        const dev = actor.getMatrixDevice?.();
        if (dev?.isType('device') && dev.system.category === 'rcc' && dev.isEquipped()) return dev;
        const master = actor.master;
        if (master?.isType('device') && master.system.category === 'rcc' && master.isEquipped()) return master;
        return undefined;
    }

    /**
     * Clamp RCC sharing and noise_reduction within its Device Rating.
     */
    static clampRCCAllocation(
        rating: number,
        sharing: number,
        noiseReduction: number,
        changedField: 'sharing' | 'noise_reduction' | 'both' = 'both'
    ): { sharing: number; noise_reduction: number } {
        const maxRating = Math.max(0, Number(rating) || 0);
        let clampedSharing = Math.max(0, Math.min(maxRating, Number(sharing) || 0));
        let clampedNoise = Math.max(0, Math.min(maxRating, Number(noiseReduction) || 0));

        if (changedField === 'noise_reduction') {
            if (clampedSharing + clampedNoise > maxRating) {
                clampedSharing = Math.max(0, maxRating - clampedNoise);
            }
        } else if (clampedSharing + clampedNoise > maxRating) {
            clampedNoise = Math.max(0, maxRating - clampedSharing);
        }

        return { sharing: clampedSharing, noise_reduction: clampedNoise };
    }

    /**
     * Calculate RCC Sharing vs Noise Reduction state and soft warnings.
     */
    static getRCCSharingInfo(rccItem: SR5Item) {
        if (!rccItem.isType('device') || rccItem.system.category !== 'rcc') {
            return {
                deviceRating: 0,
                sharing: 0,
                noiseReduction: 0,
                isOverAllocated: false,
                loadedAutosoftsCount: 0,
                isOverSharingLimit: false
            };
        }

        const deviceRating = rccItem.getRating();
        const sharing = Number(rccItem.system.sharing || 0);
        const noiseReduction = Number(rccItem.system.noise_reduction || 0);

        const allMatching = this.getAllMatchingRCCAutosofts(rccItem);
        const loadedAutosoftsCount = allMatching.length;

        return {
            deviceRating,
            sharing,
            noiseReduction,
            isOverAllocated: (sharing + noiseReduction) > deviceRating,
            loadedAutosoftsCount,
            isOverSharingLimit: loadedAutosoftsCount > sharing
        };
    }

    /**
     * Apply resolved action fields onto an ActionRollType in-place.
     */
    static applyResolvedAction(action: ActionRollType, resolved: DeepPartial<MinimalActionType>) {
        if (resolved.attribute !== undefined) action.attribute = resolved.attribute;
        if (resolved.attribute2 !== undefined) action.attribute2 = resolved.attribute2;
        if (resolved.skill !== undefined) action.skill = resolved.skill;
        if (resolved.limit?.attribute !== undefined) action.limit.attribute = resolved.limit.attribute;
    }

    static readonly RIGGER_INTERFACE_SOURCE_IDS = new Set([
        '354bd92f-dafc-42a4-979c-e3631be6cf45', // Rigger Interface (SR5 p. 461)
        'f62c6ac8-66cf-4606-893c-76386afd0f9b', // Rigger Adaptation (2050 p. 212)
    ]);

    static readonly RIGGER_INTERFACE_ENGLISH_NAMES = new Set([
        'rigger interface',
        'rigger adaptation',
        'rigger adaptation (2050)',
    ]);

    /**
     * Determine whether a Chummer modification source ID designates a Rigger Interface.
     */
    static isRiggerInterfaceSourceId(sourceId?: string | null): boolean {
        if (!sourceId) return false;
        return this.RIGGER_INTERFACE_SOURCE_IDS.has(sourceId.trim().toLowerCase());
    }

    /**
     * Determine whether a canonical English vehicle modification name designates a Rigger Interface.
     */
    static isRiggerInterfaceModName(name?: string | null): boolean {
        if (!name) return false;
        return this.RIGGER_INTERFACE_ENGLISH_NAMES.has(name.trim().toLowerCase());
    }

    /**
     * Determine whether Chummer/importer metadata designates a Rigger Interface vehicle modification.
     */
    static isRiggerInterfaceImport(options: {
        sourceId?: string | null;
        englishName?: string | null;
        fallbackName?: string | null;
    }): boolean {
        if (this.isRiggerInterfaceSourceId(options.sourceId)) return true;
        if (options.englishName) return this.isRiggerInterfaceModName(options.englishName);
        return this.isRiggerInterfaceModName(options.fallbackName);
    }

    static readonly CONTROL_RIG_SOURCE_IDS = new Set([
        '16b45886-2916-48eb-aea5-ecb74da835bd', // Control Rig (SR5 p. 452)
        '35203a28-d5fa-477f-b2e1-fd6b00aa6649', // Vehicle Control Rig (2050 p. 203)
    ]);

    static readonly CONTROL_RIG_ENGLISH_NAMES = new Set([
        'control rig',
        'vehicle control rig',
        'vehicle control rig (2050)',
    ]);

    /**
     * Determine whether an item is the implant that lets a character jump into vehicles.
     */
    static isControlRig(item: SR5Item): boolean {
        if (!item.isType('cyberware')) return false;

        const { sourceid, name } = item.system.importFlags ?? {};
        return this.CONTROL_RIG_SOURCE_IDS.has(sourceid?.trim().toLowerCase() ?? '')
            || this.CONTROL_RIG_ENGLISH_NAMES.has((name || item.name).trim().toLowerCase());
    }

    /**
     * Resolve the target skill key for an autosoft program.
     * Uses item.system.skill if explicitly set, otherwise infers from autosoftType.
     */
    static getSkillForAutosoft(item: SR5Item<'program'>, drone?: SR5Actor): string {
        if (item.system.skill) return item.system.skill;

        switch (item.system.autosoftType) {
            case 'clearsight':
                return 'perception';
            case 'stealth':
                return 'sneaking';
            case 'targeting':
                return 'gunnery';
            case 'electronic_warfare':
                return 'electronic_warfare';
            case 'maneuvering':
                return (drone?.isType('vehicle') ? drone.getVehicleTypeSkillName() : undefined) || 'pilot_ground_craft';
            case 'evasion':
                return '';
            default:
                return '';
        }
    }

    /**
     * Autosofts are written for one model of drone or weapon, which is known by its name.
     */
    private static isModel(model: string, ...names: (string | null | undefined)[]): boolean {
        const wanted = model.trim().toLowerCase();
        return names.some(name => name?.trim().toLowerCase() === wanted);
    }

    /**
     * Check whether an autosoft was written for a drone and its weapon. SR5#269 'Autosofts'
     *
     * @param weapon Limit Targeting autosofts to this weapon. By default, any weapon of the drone will do.
     */
    static doesAutosoftMatchDrone(drone: SR5Actor, autosoft: SR5Item<'program'>, weapon?: SR5Item<'weapon'>): boolean {
        if (!drone.isType('vehicle')) return false;

        const { autosoftType, targetModel, targetWeapon } = autosoft.system;

        if (autosoftType === 'targeting' && targetWeapon) {
            const weapons = weapon ? [weapon] : drone.itemsForType.get('weapon') ?? [];
            return weapons.some(({ name, system }) => this.isModel(targetWeapon, name, system.importFlags?.name));
        }

        if (['maneuvering', 'stealth', 'evasion'].includes(autosoftType ?? '') && targetModel) {
            return this.isModel(targetModel, drone.system.model, drone.name, drone.system.importFlags?.name);
        }

        return true;
    }

    /**
     * Get the autosofts that work for a drone, the best ones first.
     *
     * A drone that runs an autosoft of its own gets none from its RCC, see SR5#267 'Sharing'. Its Pilot program
     * limits the rating of its own autosofts, but not of shared ones, see R5#127 'Autosofts'.
     *
     * @param weapon Limit Targeting autosofts to this weapon.
     */
    static getAllEffectiveAutosofts(drone: SR5Actor, weapon?: SR5Item<'weapon'>): EffectiveAutosoft[] {
        if (!drone.isType('vehicle')) return [];

        const pilot = drone.system.vehicle_stats.pilot.value;
        const own = this.getRunningLocalAutosofts(drone);
        const shared = drone.master?.isEquipped() ? this.getLoadedRCCAutosofts(drone.master) : [];

        const autosofts: EffectiveAutosoft[] = own.length > 0
            ? own.map(item => ({ item, rating: Math.min(item.getRating(), pilot), source: 'local' }))
            : shared.map(item => ({ item, rating: item.getRating(), source: 'rcc' }));

        return autosofts
            .filter(({ item }) => this.doesAutosoftMatchDrone(drone, item, weapon))
            .sort((a, b) => b.rating - a.rating);
    }

    /**
     * Get the best autosoft of a type that works for a drone.
     */
    static getEffectiveAutosoft(
        drone: SR5Actor,
        autosoftType: AutosoftType
    ): { rating: number; source: EffectiveAutosoft['source'] | 'none'; name?: string } {
        const autosoft = this.getAllEffectiveAutosofts(drone).find(({ item }) => item.system.autosoftType === autosoftType);
        if (!autosoft) return { rating: 0, source: 'none' };

        const { item, rating, source } = autosoft;
        return { rating, source, name: item.name };
    }

    /**
     * Inject effective autosoft ratings into vehicle rollData skills without mutating actor.system.
     *
     * @param options.attack The weapon the drone attacks with, and the skill it is rolled with. Only Targeting autosofts
     *                       for this weapon work then, and they stand in for that skill.
     * @param options.format Used to name a skill after the autosoft it comes from.
     */
    static injectAutosoftSkills(
        drone: SR5Actor,
        rollData: SR5Actor['system'],
        options: {
            attack?: { weapon: SR5Item<'weapon'>; skill: string };
            localize?: (key: string) => string;
            format?: (key: string, data: Record<string, string>) => string;
        } = {}
    ) {
        if (!drone.isType('vehicle')) return;

        rollData.skills = structuredClone(rollData.skills);

        const { attack, localize = (key: string) => key, format } = options;
        for (const { item, rating } of this.getAllEffectiveAutosofts(drone, attack?.weapon)) {
            const skillKey = attack && item.system.autosoftType === 'targeting'
                ? attack.skill
                : this.getSkillForAutosoft(item, drone);
            if (!skillKey || rating <= 0) continue;

            const skill = rollData.skills.active[skillKey] ??= this.createVehicleSkill(skillKey, localize, {
                id: item.id || skillKey,
                img: item.img || 'icons/svg/item-bag.svg',
                attribute: 'pilot',
                canDefault: true,
            });
            const current = new ModifiableValue(skill).get('SR5.Autosoft') ?? 0;
            const before = skill.value;
            ModifiableValue.addUnique(skill, 'SR5.Autosoft', Math.max(current, rating), { type: 'upgrade' });
            ModifiableValue.calcTotal(skill);

            // Name what is really rolled, unless the drone has a skill of its own that is better.
            const typeLabel = SR5.autosoftTypes[item.system.autosoftType as keyof typeof SR5.autosoftTypes];
            if (skill.value > before && typeLabel && format) {
                skill.label = format('SR5.AutosoftLabel', { type: localize(typeLabel) });
            }
        }
    }

    /**
     * A drone on autopilot uses its Pilot in place of these attributes, so name it that way. SR5#199 'Pilot'
     */
    static namePilotInRollData(rollData: SR5Actor<'vehicle'>['system']) {
        const { attributes } = rollData;
        const replaced = ['agility', 'reaction', 'willpower', 'logic', 'intuition', 'charisma'] as const;
        const named = replaced.map(name => [name, { ...attributes[name], label: SR5.vehicle.stats.pilot }] as const);
        rollData.attributes = { ...attributes, ...Object.fromEntries(named) } as typeof attributes;
    }

    /**
     * Vehicles have no skills of their own, so whatever neither an autosoft nor a driver knows is rolled untrained.
     *
     * @param actionSkill Another skill that an action needs.
     */
    static addUntrainedSkills(rollData: SR5Actor['system'], actionSkill: string | undefined, localize: (key: string) => string) {
        const { active, knowledge, language } = rollData.skills;
        const known = [active, language, ...Object.values(knowledge)].flatMap(skills => Object.entries(skills));

        for (const key of new Set([...Object.keys(this.VehicleSkillAttributes), actionSkill])) {
            // An action can also name its skill the way a sheet does.
            if (!key || known.some(([id, { name, label }]) => [id, name, label].includes(key))) continue;

            active[key] = this.createVehicleSkill(key, localize, {
                attribute: this.VehicleSkillAttributes[key] ?? '',
                canDefault: !this.VehicleSkillsWithoutDefaulting.includes(key),
            });
        }
    }

    /**
     * Create a skill without a rating for a vehicle that has no such item.
     */
    private static createVehicleSkill(
        key: string,
        localize: (key: string) => string,
        data: { attribute: SkillFieldType['attribute']; canDefault: boolean; id?: string; img?: string }
    ) {
        const label = (SR5.activeSkills as Record<string, string>)[key];

        return DataDefaults.createData('skill_field', {
            id: key,
            key,
            // Skills are found again by their name.
            name: key,
            img: 'icons/svg/item-bag.svg',
            label: label ? localize(label) : key,
            base: 0,
            specs: [],
            ...data,
        });
    }
}
