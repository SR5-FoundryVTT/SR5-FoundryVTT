import type { DeepPartial } from 'fvtt-types/utils';
import { SR5Actor } from '@/module/actor/SR5Actor';
import { SR5Item } from '@/module/item/SR5Item';
import { SR5 } from '@/module/config';
import { DataDefaults } from '@/module/data/DataDefaults';
import { ModifiableValue } from '@/module/mods/ModifiableValue';
import { AttributeRules } from '@/module/rules/AttributeRules';
import { SkillRules } from '@/module/rules/SkillRules';
import { SuccessTestData } from '@/module/tests/SuccessTest';
import type { ActionRollType, MinimalActionType } from '@/module/types/item/Action';

export class RiggingRules {
    /**
     * Modify the roll data by using the Driver's data
     * @param driver - the Actor that is driving
     * @param rollData
     */
    static modifyRollDataForDriver(driver: SR5Actor, rollData: SR5Actor['system']) {
        const injectAttributes = ['intuition', 'reaction', 'logic', 'agility'];
        AttributeRules.injectAttributes(injectAttributes, driver, rollData, { bigger: false });

        const injectSkills = ['perception', 'sneaking', 'gunnery', 'electronic_warfare', ...this.PilotSkills];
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
     * Multiplier based on the Ramming Damage Table (SR5 CRB p. 203)
     */
    static calculateRammingMultiplier(speedMetersPerTurn: number): number {
        if (speedMetersPerTurn <= 0) return 0;
        if (speedMetersPerTurn <= 10) return 0.5;
        if (speedMetersPerTurn <= 50) return 1;
        if (speedMetersPerTurn <= 200) return 2;
        if (speedMetersPerTurn <= 300) return 3;
        if (speedMetersPerTurn <= 500) return 5;
        return 10;
    }

    /**
     * Calculate total ramming DV from attacker Body, movement speed, and net hits (SR5 CRB p. 203).
     */
    static calculateRammingDV(attackerBody: number, speedMetersPerTurn: number, netHits: number): number {
        const mult = RiggingRules.calculateRammingMultiplier(speedMetersPerTurn);
        const baseDV = Math.ceil(attackerBody * mult);
        return baseDV + Math.max(0, netHits);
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
     * Calculate maximum local autosoft slots for a drone.
     * SR5 CRB pg 269: Drones have autosoft program slots equal to ceil(Device Rating / 2) [or ceil(Pilot / 2)].
     */
    static getMaxAutosoftSlots(drone: SR5Actor): number {
        if (!drone.isType('vehicle')) return 0;
        const pilot = drone.system.vehicle_stats?.pilot?.value || 1;
        return Math.ceil(pilot / 2);
    }

    /**
     * Get running/equipped local autosofts on a drone actor.
     */
    static getRunningLocalAutosofts(drone: SR5Actor): SR5Item<'program'>[] {
        if (!drone.isType('vehicle')) return [];
        const programs = (drone.itemsForType.get('program') || []).filter(item => item.isType('program'));
        return programs.filter(item => {
            return item.system.type === 'autosoft' && item.isEquipped();
        });
    }

    /**
     * Get all equipped autosofts on the RCC owner that belong to this RCC device.
     * Requires autosofts to be explicitly linked to this RCC via technology.master.
     */
    static getAllMatchingRCCAutosofts(rccItem: SR5Item): SR5Item<'program'>[] {
        if (!rccItem.isType('device') || rccItem.system.category !== 'rcc') return [];

        const owner = rccItem.actorOwner;
        if (!owner) return [];

        const programs = (owner.itemsForType.get('program') || []).filter(item => item.isType('program'));

        return programs.filter(item => {
            if (item.system.type !== 'autosoft' || !item.isEquipped()) return false;
            return item.system.technology?.master === rccItem.uuid;
        });
    }

    /**
     * Get loaded/equipped autosofts from an RCC device, capped by its Sharing rating.
     */
    static getLoadedRCCAutosofts(rccItem: SR5Item): SR5Item<'program'>[] {
        if (!rccItem.isType('device') || rccItem.system.category !== 'rcc') return [];

        const sharing = Number(rccItem.system.sharing || 0);
        if (sharing <= 0) return [];

        return this.getAllMatchingRCCAutosofts(rccItem).slice(0, sharing);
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
     * Check whether an autosoft's targetModel and targetWeapon restrictions match a given drone (and optional weapon/model context).
     */
    static doesAutosoftMatchDrone(
        drone: SR5Actor,
        item: SR5Item<'program'>,
        options?: { model?: string; weapon?: string; weaponUuid?: string }
    ): boolean {
        if (!drone.isType('vehicle')) return false;

        const requestedWeapon = options?.weapon || '';
        const requestedWeaponUuid = options?.weaponUuid || '';

        // 1. Targeting autosoft matches specific targetWeapon if specified
        if (item.system.autosoftType === 'targeting' && item.system.targetWeapon) {
            const tw = item.system.targetWeapon.trim();
            const droneWeapons = (drone.itemsForType?.get('weapon') || []).filter(w => w.isType('weapon'));
            const twName = droneWeapons.find(w => w.uuid === tw || w.id === tw)?.name?.trim().toLowerCase()
                ?? item.targetWeaponLabel.trim().toLowerCase();

            if (requestedWeapon || requestedWeaponUuid) {
                const rw = requestedWeapon.trim().toLowerCase();
                const uuidMatch = requestedWeaponUuid && tw === requestedWeaponUuid;
                const nameMatch = rw && (twName === rw || rw.includes(twName) || twName.includes(rw));
                if (!uuidMatch && !nameMatch) {
                    return false;
                }
            } else {
                const hasMatchingWeapon = droneWeapons.some(w => {
                    if (w.uuid === tw || w.id === tw) return true;
                    const wName = (w.name || '').trim().toLowerCase();
                    return Boolean(wName && (twName === wName || wName.includes(twName) || twName.includes(wName)));
                });
                if (!hasMatchingWeapon) {
                    return false;
                }
            }
        }

        // 2. Maneuvering / Stealth / Evasion autosofts match specific model if specified
        if (['maneuvering', 'stealth', 'evasion'].includes(item.system.autosoftType || '') && item.system.targetModel) {
            const tm = item.system.targetModel.trim().toLowerCase();
            const candidateModels = [
                options?.model,
                drone.system.model,
                drone.prototypeToken?.name,
                drone.name
            ].filter((m): m is string => Boolean(m)).map(m => m.trim().toLowerCase());

            const modelMatches = candidateModels.some(
                cm => cm === tm || cm.includes(tm) || tm.includes(cm) || item.system.targetModel === drone.uuid
            );
            if (!modelMatches) {
                return false;
            }
        }

        return true;
    }

    /**
     * Get all effective autosofts running on a drone.
     * Follows SR5 CRB p. 267: if any local autosoft is running, all RCC shared autosofts are ignored.
     */
    static getAllEffectiveAutosofts(drone: SR5Actor): SR5Item<'program'>[] {
        if (!drone.isType('vehicle')) return [];

        const localAutosofts = this.getRunningLocalAutosofts(drone);
        if (localAutosofts.length > 0) {
            return localAutosofts.filter(item => this.doesAutosoftMatchDrone(drone, item));
        }

        const masterItem = drone.master;
        if (masterItem && masterItem.isType('device') && masterItem.system.category === 'rcc' && masterItem.isEquipped()) {
            return this.getLoadedRCCAutosofts(masterItem).filter(item => this.doesAutosoftMatchDrone(drone, item));
        }

        return [];
    }

    /**
     * Resolve effective autosoft rating for a drone action.
     * Hierarchy:
     * 1. If drone has ANY local running autosofts: use local matching autosoft (RCC ignored).
     * 2. Else if drone is slaved to an active RCC: use RCC loaded matching autosoft.
     * 3. Else rating = 0.
     */
    static getEffectiveAutosoft(
        drone: SR5Actor,
        autosoftType: string,
        options?: { model?: string; weapon?: string; weaponUuid?: string; skill?: string }
    ): { rating: number; source: 'local' | 'rcc' | 'none'; name?: string } {
        if (!drone.isType('vehicle')) return { rating: 0, source: 'none' };

        const requestedSkill = options?.skill || '';

        const matchesAutosoft = (item: SR5Item<'program'>) => {
            const itemSkill = RiggingRules.getSkillForAutosoft(item, drone);

            // 1. Skill / Autosoft Type match check
            if (autosoftType && item.system.autosoftType !== autosoftType) {
                return false;
            }
            if (requestedSkill && itemSkill !== requestedSkill) {
                return false;
            }

            // 2. Target Weapon & Target Model match check
            return RiggingRules.doesAutosoftMatchDrone(drone, item, options);
        };

        const localAutosofts = this.getRunningLocalAutosofts(drone);

        if (localAutosofts.length > 0) {
            const match = localAutosofts.find(matchesAutosoft);
            if (match) {
                return {
                    rating: match.getRating(),
                    source: 'local',
                    name: match.name
                };
            }
            return { rating: 0, source: 'local' };
        }

        // Check if slaved to an active equipped RCC master device
        const masterItem = drone.master;
        if (masterItem && masterItem.isType('device') && masterItem.system.category === 'rcc' && masterItem.isEquipped()) {
            const rccAutosofts = this.getLoadedRCCAutosofts(masterItem);
            const match = rccAutosofts.find(matchesAutosoft);
            if (match) {
                return {
                    rating: match.getRating(),
                    source: 'rcc',
                    name: match.name
                };
            }
        }

        return { rating: 0, source: 'none' };
    }

    /**
     * Inject effective autosoft ratings into vehicle rollData skills without mutating actor.system.
     */
    static injectAutosoftSkills(
        drone: SR5Actor,
        rollData: SR5Actor['system'],
        options?: { weaponItem?: SR5Item; localize?: (key: string) => string }
    ) {
        if (!drone.isType('vehicle')) return;

        rollData.skills = structuredClone(rollData.skills);

        for (const skill of Object.values(rollData.skills.active)) {
            if (new ModifiableValue(skill).get('SR5.Autosoft') !== undefined) {
                ModifiableValue.remove(skill, 'SR5.Autosoft');
                ModifiableValue.calcTotal(skill);
            }
        }

        const effectiveAutosofts = this.getAllEffectiveAutosofts(drone);
        if (effectiveAutosofts.length === 0) return;

        const allWeapons = (drone.itemsForType?.get('weapon') || []).filter(w => w.isType('weapon'));
        const equippedWeapons = allWeapons.filter(w => w.isEquipped());
        const candidateWeapons = equippedWeapons.length > 0 ? equippedWeapons : allWeapons;

        for (const autosoft of effectiveAutosofts) {
            const skillKey = this.getSkillForAutosoft(autosoft, drone);
            if (!skillKey) continue;

            const autosoftType = autosoft.system.autosoftType || '';
            let rating = 0;

            if (autosoftType === 'targeting' && autosoft.system.targetWeapon) {
                if (options?.weaponItem) {
                    rating = this.getEffectiveAutosoft(drone, 'targeting', {
                        weapon: options.weaponItem.name ?? '',
                        weaponUuid: options.weaponItem.uuid ?? '',
                        skill: skillKey,
                    }).rating;
                } else {
                    for (const weapon of candidateWeapons) {
                        const effective = this.getEffectiveAutosoft(drone, 'targeting', {
                            weapon: weapon.name ?? '',
                            weaponUuid: weapon.uuid ?? '',
                            skill: skillKey,
                        });
                        if (effective.rating > rating) {
                            rating = effective.rating;
                        }
                    }
                }
            } else {
                rating = this.getEffectiveAutosoft(drone, autosoftType, { skill: skillKey }).rating;
            }

            if (rating <= 0) continue;

            const existingSkill = rollData.skills.active[skillKey];
            if (existingSkill) {
                const currentAutoRating = new ModifiableValue(existingSkill).get('SR5.Autosoft') ?? 0;
                ModifiableValue.addUnique(existingSkill, 'SR5.Autosoft', Math.max(currentAutoRating, rating), { type: 'upgrade' });
                ModifiableValue.calcTotal(existingSkill);
            } else {
                const skillName = (SR5.activeSkills as Record<string, string>)[skillKey] || skillKey;
                const skillField = DataDefaults.createData('skill_field', {
                    id: autosoft.id || skillKey,
                    key: skillKey,
                    name: skillName,
                    img: autosoft.img || 'icons/svg/item-bag.svg',
                    label: options?.localize ? options.localize(skillName) : skillName,
                    base: 0,
                    attribute: 'pilot',
                    canDefault: true,
                    specs: [],
                });
                ModifiableValue.addUnique(skillField, 'SR5.Autosoft', rating, { type: 'upgrade' });
                ModifiableValue.calcTotal(skillField);
                rollData.skills.active[skillKey] = skillField;
            }
        }
    }
}
