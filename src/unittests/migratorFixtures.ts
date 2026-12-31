import type { MigratableDocumentName } from '@/module/migrator/VersionMigration';

type StepFixtures = Partial<Record<MigratableDocumentName, () => any[]>>;

/**
 * Source data in the format each migration step converts, by the step's target version.
 * Every document type a step converts needs at least one entry.
 */
export const MigrationStepFixtures: Record<string, StepFixtures> = {
    '0.8.0': {
        Item: () => [{ type: 'weapon', system: { category: 'range', action: { test: '' } } }],
    },
    '0.16.0': {
        Actor: () => [{ type: 'spirit', system: { magic: { initiation: {} } } }],
    },
    '0.18.1': {
        Actor: () => [{ type: 'character', effects: [{ origin: 'Actor.a.Item.b' }, { origin: 'Actor.a' }], system: {} }],
        ActiveEffect: () => [{ label: 'Legacy label' }],
    },
    '0.27.0': {
        Actor: () => ['nocnitasa', 'greenman', 'vucub'].map(spiritType => ({ type: 'spirit', system: { spiritType } })),
    },
    '0.30.0': {
        Actor: () => [{ type: 'character', system: { matrix: { silent: true } } }],
        Item: () => [
            { type: 'modification', data: { mount_point: 'Under_Barrel', technology: { wireless: true } } },
            { type: 'device', system: { technology: { wireless: false } } },
            { type: 'sin', system: { licenses: { 0: { name: 'License' } } } },
        ],
        ActiveEffect: () => [{
            label: 'Legacy flags',
            flags: { shadowrun5e: { applyTo: 'test_all', onlyForEquipped: true, selection_skills: '[{"id":"pistols"}]' } },
        }],
    },
    '0.30.3': {
        Actor: () => [{ type: 'character', system: { inventories: { Carried: { name: 'Carried', showAll: true } } } }],
    },
    '0.31.0': {
        Actor: () => [{
            type: 'vehicle',
            effects: [],
            system: {
                attributes: { body: { label: 'SR5.AttrBody', temp: 2 } },
                matrix: { attack: { label: 'SR5.MatrixAttrAttack', temp: 1 } },
                vehicle_stats: { pilot: { label: 'SR5.Vehicle.Stats.Pilot', temp: 1 } },
                skills: { active: { pistols: { label: 'SR5.Skill.Pistols', temp: 3 } } },
            },
        }],
        Item: () => [
            { type: 'lifestyle', system: { type: 'luxory' } },
            { type: 'lifestyle', system: { type: 'middle' } },
            { type: 'complex_form', system: { duration: 'instant' } },
        ],
    },
    '0.31.5': {
        Actor: () => [{ type: 'spirit', system: { force: 6, attributes: { force: { base: 0, hidden: true } } } }],
        ActiveEffect: () => [{ system: { changes: [{ key: 'system.force', value: '1' }] } }],
    },
    '0.32.0': {
        Actor: () => [
            {
                type: 'critter',
                system: { skills: { active: { pilot_water_craft: { base: 1 }, exotic_melee: { base: 2 }, exotic_range: { base: 3 } } } },
            },
            { type: 'spirit', system: { spiritType: 'toxic_air' } },
            { type: 'vehicle', system: { modificationCategories: { power_train: 2 } } },
        ],
        ActiveEffect: () => [{ system: { selection_skills: [{ id: 'exotic_melee', value: 'Exotic' }] } }],
    },
    '0.32.1': {
        Item: () => [
            { type: 'critter_power', system: { range: 'LOS (A)', duration: 'S' } },
            { type: 'critter_power', system: { range: 'T', duration: 'i' } },
            { type: 'action', system: { action: { skill: 'exotic_range', opposed: { skill: 'exotic_melee', resist: { skill: 'pilot_water_craft' } } } } },
            { type: 'modification', system: { modification_category: 'power_train' } },
        ],
    },
    '0.32.4': {
        Actor: () => [{ type: 'character', system: { skills: { active: { demolitions: { id: 'deomilitions' } } } } }],
    },
    '0.33.0': {
        Actor: () => [{ type: 'character', items: [], system: { skills: { active: { pistols: { base: 4, attribute: 'agility' } } } } }],
        Item: () => [{
            type: 'weapon',
            system: {
                range: { ranges: { category: 'lightPistol', attribute: 'agility' } },
                thrown: { ranges: { category: 'shuriken', attribute: 'agility' } },
            },
        }],
        ActiveEffect: () => [{ system: { changes: [{ key: 'system.a', type: 'custom' }, { key: 'system.b', mode: CONST.ACTIVE_EFFECT_MODES.CUSTOM }] } }],
    },
    '0.33.1': {
        ActiveEffect: () => [
            { system: { applyTo: 'test_all', changes: [{ key: 'data.modifiers.mod' }] } },
            { system: { applyTo: 'actor', changes: [{ key: 'system.attributes.body.mod' }] } },
        ],
    },
    '0.34.0': {
        Actor: () => [{
            type: 'vehicle',
            system: { initiative: { edge: true }, vehicle_stats: { acceleration: { base: 3 } }, armor: { base: 9, fire: 2 } },
        }],
        Item: () => [
            { type: 'armor', system: { armor: { value: 12, mod: true, hardened: true, fire: 2 } } },
            { type: 'modification', system: { mount_point: 'barrel', dice_pool: 1, accuracy: 2, rc: 3, conceal: -1 } },
            { type: 'cyberware', system: { capacity: 4 } },
            { type: 'bioware', system: {} },
            { type: 'skill', system: { skill: {} } },
        ],
        ActiveEffect: () => [{
            system: {
                changes: [
                    { key: 'system.armor', value: '@system.armor.base + 1' },
                    { key: 'system.armor.mod', value: '@system.force' },
                ],
            },
        }],
        Combat: () => [{ flags: { shadowrun5e: { combatInitiativePass: 3 } }, system: {} }],
        Combatant: () => [{ flags: { shadowrun5e: { turnsSinceLastAttack: 1 } }, system: {} }],
    },
    '0.34.1': {
        Item: () => [{ type: 'skill', img: 'systems/shadowrun5e/dist/icons/skills/combat-pistols.svg', system: { type: 'skill' } }],
    },
    '0.35.1': {
        Item: () => [{ type: 'action', system: { action: { roll_mode: 'gmroll' } } }],
    },
    '0.35.2': {
        Item: () => [{
            type: 'spell',
            system: { category: 'combat', combat: { type: 'direct' }, action: { opposed: { resist: { test: 'PhysicalResistTest' } } } },
        }],
    },
    '0.36.0': {
        Actor: () => [
            {
                type: 'character',
                system: {
                    initiative: { meatspace: { dice: { base: 0 } }, astral: {}, matrix: {} },
                    modifiers: { meat_initiative: 2, meat_initiative_dice: 1, astral_initiative: 0, matrix_initiative_dice: 1 },
                },
            },
            { type: 'spirit', items: [], system: { spiritType: 'air', attributes: { force: { base: 0 } }, modifiers: { meat_initiative: 2 } } },
            {
                type: 'sprite',
                effects: [{ system: { changes: [{ key: 'system.level', value: '@system.level' }] } }],
                items: [{ type: 'skill', name: 'Hacking', effects: [], system: { type: 'skill', skill: { rating: 4 } } }],
                system: { spriteType: 'courier', level: 6, attributes: {}, modifiers: { matrix_initiative: 1 } },
            },
            { type: 'sprite', system: { spriteType: 'custom', level: 5, attributes: {}, modifiers: { matrix_initiative: 1 } } },
        ],
        ActiveEffect: () => [{
            system: {
                changes: [{ key: 'system.modifiers.meat_initiative', type: 'custom', value: '@system.initiative.astral.base.value + @system.force' }],
                selection_skills: [{ id: 'pistols', value: 'Pistols' }],
            },
        }],
    },
    '0.37.0': {
        Item: () => [{ type: 'action', system: { action: { extended: true, test: 'NaturalRecoveryStunTest' } } }],
        ActiveEffect: () => [{
            system: {
                applyTo: 'modifier',
                onlyForItemTest: true,
                selection_skills: ['pistols'],
                selection_skills_mode: 'exclude',
                changes: [{ key: 'environmental.low_light_vision', value: '1' }],
            },
        }],
    },
    '0.37.4': {
        Item: () => [{
            type: 'spell',
            system: { category: 'combat', combat: { type: 'indirect' }, action: { opposed: { test: 'CombatSpellDefenseTest' } } },
        }],
    },
    '0.37.9': {
        Actor: () => [{
            type: 'character',
            items: [{ type: 'skill', name: 'Pistols', system: { type: 'skill', skill: { group: 'Firearms' } } }],
            system: {},
        }],
        Item: () => [{ type: 'weapon', system: { category: 'range', action: { opposed: { resist: { test: 'PhysicalDefenseTest' } } } } }],
    },
    '0.38.0': {
        Actor: () => [{ type: 'vehicle', system: { availability: '12R' } }],
        Item: () => [{
            type: 'cyberware',
            flags: { shadowrun5e: { embeddedItems: [{ name: 'Nested', effects: [{ name: 'Nested effect' }] }] } },
            system: {
                essence: 0.5,
                technology: {
                    rating: 4,
                    cost: 100,
                    availability: '3R',
                    calculated: { essence: { value: 0.5 }, cost: { adjusted: true }, availability: { adjusted: true } },
                },
            },
        }],
    },
    '0.38.2': {
        Actor: () => [{ type: 'spirit', system: { attributes: { essence: { base: 0, applies_special: false } } } }],
        Item: () => [
            { type: 'spell', system: { category: 'illusion', action: { opposed: { test: 'OpposedTest' } } } },
            { type: 'complex_form', system: { action: { skill: 'compiling' } } },
            { type: 'action', name: 'Blaster IC', system: { action: {
                attribute: 'rating', attribute2: 'rating',
                opposed: { test: 'MatrixDefenseTest', attribute: 'intuition', attribute2: 'firewall' },
            } } },
        ],
    },
    '0.39.0': {
        Actor: () => [{
            type: 'character',
            system: { special: 'magic', magic: {}, visibilityChecks: { meat: { hasHeat: true } } },
            prototypeToken: { detectionModes: { thermographic: { enabled: true } } },
        }, { type: 'vehicle', items: [{ type: 'modification', name: 'Rigger Interface', system: { type: 'vehicle', mod_vehicle: { is_rigger_interface: false } } }] }],
        Item: () => [{
            type: 'equipment',
            name: 'Thermographic Vision',
            system: { technology: {}, importFlags: { sourceid: 'f7f74a85-bd3b-4a46-9c3b-80688c72ef51' } },
        }, { type: 'modification', name: 'Rigger Interface', system: { type: 'vehicle', mod_vehicle: { is_rigger_interface: false } } }],
        ActiveEffect: () => [{ system: { changes: [{ key: 'system.visibilityChecks.meat.hasHeat', value: 'true' }] } }],
    },
};
