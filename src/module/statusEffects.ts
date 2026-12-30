import { FLAGS, SYSTEM_NAME } from './constants';
import { ASTRAL_PERCEPTION_STATUS } from './vision/astralPerception/astralVisionModes';
import { MANIFEST_STATUS, MATERIALIZE_STATUS } from './vision/astralProjection/ManifestationState';

const DEFAULT_MOVEMENT_EXPIRY = 'firstActionPhase';

function getMovementExpiry() {
    const resetSetting = game.settings.get(SYSTEM_NAME, FLAGS.TokenMovementHistoryReset);
    if (resetSetting === 'firstActionPhase')
        return 'firstActionPhase';

    return 'roundStart';
}

const SRStatus = [
    {
        id: ASTRAL_PERCEPTION_STATUS,
        name: 'SR5.StatusEffects.AstralPerception',
        img: 'icons/svg/eye.svg',
        hud: false,
        system: {
            targets: [
                {
                    id: 'actor',
                    applyTo: 'actor',
                },
                {
                    id: 'physicalAction',
                    applyTo: 'test_all',
                    conditions: [{
                        type: 'skills',
                        mode: 'exclude',
                        values: ['assensing', 'astral_combat'],
                    }, {
                        // SR5#312 penalizes actions. Resisting damage and healing are not actions.
                        type: 'categories',
                        mode: 'exclude',
                        values: [
                            'addiction', 'recovery', 'resist', 'resist_biofeedback', 'resist_disease',
                            'resist_toxin', 'attack_matrix', 'brute_force', 'compiling', 'complex_form',
                            'defense_matrix', 'drain', 'fade', 'hack_on_the_fly', 'magic',
                            'matrix', 'resist_matrix', 'resonance', 'spell_combat',
                            'spell_detection', 'spell_healing', 'spell_illusion',
                            'spell_manipulation', 'spell_ritual', 'summoning',
                        ],
                    }],
                },
            ],
            changes: [
                {
                    key: 'system.visibilityChecks.targets.astral.astralActive',
                    type: 'override',
                    value: true,
                    target: 'actor',
                },
                { key: 'data.pool', type: 'add', value: '-2', target: 'physicalAction' },
            ],
        },
    },
    {
        // SR5#314 a manifesting astral being is seen as a ghostly image; see physicalDetectionMode.
        id: MANIFEST_STATUS,
        name: 'SR5.StatusEffects.Manifesting',
        img: 'icons/svg/aura.svg',
        hud: false,
    },
    {
        // SR5#301 a materialized spirit has a physical body and is dual-natured.
        id: MATERIALIZE_STATUS,
        name: 'SR5.StatusEffects.Materialized',
        img: 'icons/svg/mystery-man.svg',
        hud: false,
        system: {
            targets: [{ id: 'actor', applyTo: 'actor' }],
            changes: [
                {
                    key: 'system.visibilityChecks.targets.physical.hasBody',
                    type: 'override',
                    value: true,
                    target: 'actor',
                },
            ],
        },
    },
    {
        id: 'sr5run',
        name: 'SR5.StatusEffects.Running',
        img: 'systems/shadowrun5e/dist/icons/status-effects/run.svg',
        duration: { value: 1, units: 'rounds', expiry: DEFAULT_MOVEMENT_EXPIRY },
        system: {
            targets: [
                {
                    id: 'penalty',
                    applyTo: 'test_all',
                    conditions: [
                        // Exclude defense and resist tests from the penalty.
                        { type: 'tests', mode: 'exclude', values: ['PhysicalDefenseTest', 'SuppressionDefenseTest', 'PhysicalResistTest'] },
                        // Exclude the running skill test itself from the penalty.
                        { type: 'skills', mode: 'exclude', values: ['running'] },
                    ],
                },
                {
                    // Running grants +2 physical defense.
                    id: 'defense',
                    applyTo: 'test_all',
                    conditions: [
                        { type: 'tests', mode: 'include', values: ['PhysicalDefenseTest'] },
                        { type: 'categories', mode: 'include', values: ['defense'] },
                    ],
                },
                {
                    // +4 raw on melee attacks = net +2 after the general -2 penalty.
                    id: 'melee',
                    applyTo: 'test_all',
                    conditions: [
                        { type: 'tests', mode: 'include', values: ['MeleeAttackTest'] },
                    ],
                },
                {
                    // -2 to a ranged/thrown attack made against this running actor (applies to the attacker's test).
                    id: 'targetRanged',
                    applyTo: 'test_target',
                    conditions: [
                        { type: 'tests', mode: 'include', values: ['RangedAttackTest', 'ThrownAttackTest', 'SpellCastingTest', 'PreparationTriggerTest'] },
                        { type: 'categories', mode: 'include', values: ['attack_ranged', 'attack_thrown'] },
                    ],
                },
            ],
            changes: [
                { key: "data.pool", type: "add", value: "-2", target: 'penalty' },
                { key: "data.pool", type: "add", value: "2", target: 'defense' },
                { key: "data.pool", type: "add", value: "4",  target: 'melee' },
                { key: "data.pool", type: "add", value: "-2", target: 'targetRanged' },
            ],
        },
    },
    {
        id: 'sr5sprint',
        name: 'SR5.StatusEffects.Sprinting',
        img: 'systems/shadowrun5e/dist/icons/status-effects/sprint.svg',
        duration: { value: 1, units: 'rounds', expiry: DEFAULT_MOVEMENT_EXPIRY },
        system: {
            targets: [
                {
                    id: 'penalty',
                    applyTo: 'test_all',
                    conditions: [
                        { type: 'tests', mode: 'exclude', values: ['PhysicalDefenseTest', 'SuppressionDefenseTest', 'PhysicalResistTest'] },
                        { type: 'skills', mode: 'exclude', values: ['running'] },
                    ],
                },
                {
                    // Running grants +2 physical defense.
                    id: 'defense',
                    applyTo: 'test_all',
                    conditions: [
                        { type: 'tests', mode: 'include', values: ['PhysicalDefenseTest'] },
                        { type: 'categories', mode: 'include', values: ['defense'] },
                    ],
                },
                {
                    // +4 raw on melee attacks = net +2 after the general -2 penalty.
                    id: 'melee',
                    applyTo: 'test_all',
                    conditions: [
                        { type: 'tests', mode: 'include', values: ['MeleeAttackTest'] },
                    ],
                },
                {
                    // -4 to a ranged/thrown attack made against this sprinting actor (applies to the attacker's test).
                    id: 'targetRanged',
                    applyTo: 'test_target',
                    conditions: [
                        { type: 'tests', mode: 'include', values: ['RangedAttackTest', 'ThrownAttackTest', 'SpellCastingTest', 'PreparationTriggerTest'] },
                        { type: 'categories', mode: 'include', values: ['attack_ranged', 'attack_thrown'] },
                    ],
                },
            ],
            changes: [
                { key: "data.pool", type: "add", value: "-2", target: 'penalty' },
                { key: "data.pool", type: "add", value: "2", target: 'defense' },
                { key: "data.pool", type: "add", value: "4",  target: 'melee' },
                { key: "data.pool", type: "add", value: "-4", target: 'targetRanged' },
            ],
        },
    },
] as const satisfies CONFIG.StatusEffect[];

export function getSRStatus(): CONFIG.StatusEffect[] {
    const expiry = getMovementExpiry();

    return SRStatus.map(status => 'duration' in status
        ? { ...status, duration: { ...status.duration, expiry } }
        : status);
}
