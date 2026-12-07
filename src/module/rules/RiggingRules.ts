import { SR5Actor } from '@/module/actor/SR5Actor';
import { SR5Item } from '@/module/item/SR5Item';
import { AttributeRules } from '@/module/rules/AttributeRules';
import { SkillRules } from '@/module/rules/SkillRules';
import { SuccessTestData } from '@/module/tests/SuccessTest';
import { SR5 } from '@/module/config';
import { DataDefaults } from '@/module/data/DataDefaults';
import { ModifiableValue } from '@/module/mods/ModifiableValue';

export class RiggingRules {
    /**
     * Modify the roll data by using the Driver's data
     * @param driver - the Actor that is driving
     * @param rollData
     */
    static modifyRollDataForDriver(driver: SR5Actor, rollData: SR5Actor['system']) {
        const injectAttributes = ['intuition', 'reaction', 'logic', 'agility'];
        AttributeRules.injectAttributes(injectAttributes, driver, rollData, { bigger: false });

        const injectSkills = ['perception', 'sneaking', 'gunnery', ...this.PilotSkills];
        SkillRules.injectSkills(injectSkills, driver, rollData, { bigger: false });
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
     * Determine if the provided testData should be considered a matrix action when a Rigger is jumped in
     * Defined in SR5 pg #266 "VR AND RIGGING"
     * @param testData
     */
    static isConsideredMatrixAction(testData: SuccessTestData): boolean {
        if (testData.categories.includes('rigging')) return true;
        if (['sensor', 'handling', 'speed'].includes(testData.action.limit.attribute)) return true;
        if (['gunnery', ...this.PilotSkills].includes(testData.action.skill)) return true;
        return false;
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
