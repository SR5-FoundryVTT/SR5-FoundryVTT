import { SR5 } from "@/module/config";
import { Movement } from "../template/Movement";
import { MatrixData } from "../template/Matrix";
import { MatrixLimits, VehicleLimits } from "../template/Limits";
import { ActorArmorData } from "../template/Armor";
import { Initiative } from "../template/Initiative";
import { AvailabilityField } from "../template/Technology";
import { Tracks } from "../template/ConditionMonitors";
import { VisibilityChecks } from "../template/Visibility";
import { ModifiableField } from "../fields/ModifiableField";
import { Attributes, AttributeField, MatrixActorAttributes } from "../template/Attributes";
import { CommonData, PhysicalCombatValues, CreateModifiers, ActorBase } from "./Common";
const { SchemaField, NumberField, BooleanField, StringField } = foundry.data.fields;

const VehicleStats = () => ({
    pilot: new ModifiableField(AttributeField()),
    handling: new ModifiableField(AttributeField()),
    off_road_handling: new ModifiableField(AttributeField()),
    speed: new ModifiableField(AttributeField()),
    off_road_speed: new ModifiableField(AttributeField()),
    acceleration: new ModifiableField(AttributeField()),
    off_road_acceleration: new ModifiableField(AttributeField()),
    sensor: new ModifiableField(AttributeField()),
    seats: new ModifiableField(AttributeField()),
});

const VehicleData = () => ({
    // === Common Base ===
    ...CommonData(),

    // === Identity & Classification ===
    special: new StringField({ required: true, initial: "mundane", choices: ["mundane"], readonly: true }),
    vehicleType: new StringField({
        required: true,
        initial: "ground",
        choices: SR5.vehicle.types,
    }),
    controlMode: new StringField({
        required: true,
        initial: "manual",
        choices: SR5.vehicle.control_modes,
    }),
    environment: new StringField({
        required: true,
        initial: "speed",
        choices: SR5.vehicle.environments,
    }),
    terrain: new StringField({
        required: true,
        initial: "open",
        choices: SR5.vehicle.terrains,
    }),
    category: new StringField({
        required: true,
        initial: "medium",
        choices: SR5.vehicle.categories,
    }),
    model: new StringField({
        required: false,
        blank: true,
        initial: "",
    }),
    availability: AvailabilityField(),
    cost: new NumberField({ required: true, nullable: false, initial: 0 }),
    isDrone: new BooleanField(),
    isOffRoad: new BooleanField(),

    // === Core Stats & Attributes ===
    attributes: new SchemaField({
        ...Attributes(),
        ...MatrixActorAttributes(),
    }),
    values: new SchemaField(PhysicalCombatValues()),
    limits: new SchemaField({
        ...VehicleLimits(),
        ...MatrixLimits(),
    }),
    vehicle_stats: new SchemaField(VehicleStats()),
    modPoints: new NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    modificationCategories: new SchemaField({
        body: new NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
        powertrain: new NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
        protection: new NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
        electromagnetic: new NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
        cosmetic: new NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
        weapons: new NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    }),

    // === Matrix & Initiative ===
    matrix: new SchemaField(MatrixData()),
    initiative: new SchemaField(Initiative({
        meatspace: { attributeA: 'pilot', attributeB: 'pilot', constant: 0, dice: 4 },
        matrix: { attributeA: 'intuition', attributeB: 'data_processing', constant: 0, dice: 3 },
    })),
    full_defense_attribute: new StringField({
        required: true,
        initial: "willpower",
        choices: SR5.attributes
    }),
    visibilityChecks: new SchemaField(VisibilityChecks("matrix", "meatspace")),

    // === Driver & Networking ===
    driver: new StringField({ required: true }),
    master: new StringField({ required: true }),

    // === Condition & Movement ===
    track: new SchemaField(Tracks('physical', 'matrix')),
    movement: new SchemaField(Movement()),

    // === Protection ===
    armor: new SchemaField(ActorArmorData()),

    // === Modifiers ===
    modifiers: new SchemaField(CreateModifiers(
        // Limits
        "physical_limit", "astral_limit", "social_limit", "mental_limit",
        // Tracks
        "stun_track", "matrix_track", "physical_track", "physical_overflow_track",
        // Movement
        "walk", "run",
        // Tolerance
        "wound_tolerance", "pain_tolerance_stun", "pain_tolerance_physical",
        // Combat/Defense
        "armor", "multi_defense", "reach", "defense", "defense_dodge", "defense_parry",
        "defense_block", "defense_melee", "defense_ranged", "soak", "recoil",
        // Magic/Matrix
        "drain", "fade", "essence", "public_grid", "mark_damage",
        // Miscellaneous
        "composure", "lift_carry", "judge_intentions", "memory", "global"
    )),
});

export class Vehicle extends ActorBase<ReturnType<typeof VehicleData>> {
    static override defineSchema() {
        return VehicleData();
    }
    static override LOCALIZATION_PREFIXES = ["SR5.Vehicle", "SR5.Actor"];
}

export type VehicleStatsType = foundry.data.fields.SchemaField.InitializedData<ReturnType<typeof VehicleStats>>;
