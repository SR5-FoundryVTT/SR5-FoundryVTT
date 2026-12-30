/**
 * Shared sensor limits, measured in meters.
 */
export class PerceptionRules {
    // SR5#446, Sensor Function table: ultrasound has a maximum range of 50 meters.
    static readonly ULTRASOUND_RANGE_METERS = 50;
}
