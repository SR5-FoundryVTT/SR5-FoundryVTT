import type { DeepPartial } from 'fvtt-types/utils';
import { SR5Actor } from '@/module/actor/SR5Actor';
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
            const attribute = vehicleData.system.controlMode === 'autopilot' ? 'pilot' : 'reaction';
            if (variant === 'sensorLock') {
                return {
                    attribute,
                    attribute2: '',
                    skill: 'sneaking',
                    limit: { attribute: 'handling' }
                };
            }

            const limitAttribute = options.limitAttribute === 'speed' ? 'speed' : (vehicleData.system.environment || 'handling');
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
}
