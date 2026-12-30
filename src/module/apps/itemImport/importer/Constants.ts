import { SR5 } from '../../../config';

export type CompendiumKey = keyof typeof Constants.MAP_COMPENDIUM_KEY;
export type ChummerFile =
    'actions' | 'armor' | 'bioware' | 'books' | 'complexforms' | 'contacts' | 'critterpowers' |
    'critters' | 'cyberware' | 'drugcomponents' | 'echoes' | 'gear' | 'improvements' | 'licenses' |
    'lifemodules' | 'lifestyles' | 'martialarts' | 'mentors' | 'metamagic' | 'metatypes' |
    'options' | 'packs' | 'paragons' | 'powers' | 'priorities' | 'programs' | 'qualities' | 'ranges' |
    'references' | 'settings' | 'sheets' | 'skills' | 'spells' | 'spiritpowers' | 'streams' |
    'strings' | 'tips' | 'traditions' | 'vehicles' | 'vessels' | 'weapons' | '_selectedsetting';

export type ChummerFileXML = `${ChummerFile}.xml`;

type CompendiumConfig = {
    pack: string;
    type: 'Actor' | 'Item';
    folder: string | null;
    subFolder: string | null;
};

export class Constants {
    public static readonly MAP_COMPENDIUM_CONFIG = {
        // Actors
        'Critter':          { pack: 'sr5critter',         type: 'Actor', folder: null, subFolder: null }, // Critters, Spirits and Sprites
        'Drone':            { pack: 'sr5drone',           type: 'Actor', folder: null, subFolder: null }, // Vehicles and Drones

        // Items
        'Gear':             { pack: 'sr5gear',            type: 'Item', folder: null, subFolder: null }, // Armor + General Gear
        'Trait':            { pack: 'sr5trait',           type: 'Item', folder: null, subFolder: null }, // Quality + Powers
        'Magic':            { pack: 'sr5magic',           type: 'Item', folder: null, subFolder: null }, // Spells, rituals, complex forms
        'Modification':     { pack: 'sr5modification',    type: 'Item', folder: null, subFolder: null }, // Armor/Vehicle/weapon mods + ammo
        'Ware':             { pack: 'sr5ware',            type: 'Item', folder: null, subFolder: null }, // Bioware + Cyberware
        'Weapon':           { pack: 'sr5weapon',          type: 'Item', folder: null, subFolder: null }, // Weapons

        // Miscs
        'Misc':             { pack: 'sr5misc',            type: 'Item', folder: null, subFolder: null }, // Actions and skills
    } as const satisfies Record<string, CompendiumConfig>;

    public static readonly MAP_COMPENDIUM_KEY = {
        // --- Critters ---
        Critter:        this.MAP_COMPENDIUM_CONFIG.Critter,
        Spirit:         this.MAP_COMPENDIUM_CONFIG.Critter,
        Sprite:         this.MAP_COMPENDIUM_CONFIG.Critter,
        Critter_Power:  this.MAP_COMPENDIUM_CONFIG.Trait,

        // --- Character Traits ---
        Quality:        this.MAP_COMPENDIUM_CONFIG.Trait,
        Ware:           this.MAP_COMPENDIUM_CONFIG.Ware,

        // --- Vehicles ---
        Drone:          this.MAP_COMPENDIUM_CONFIG.Drone,
        Vehicle:        this.MAP_COMPENDIUM_CONFIG.Drone,

        // --- Magic ---
        Adept_Power:    this.MAP_COMPENDIUM_CONFIG.Trait,
        Complex_Form:   this.MAP_COMPENDIUM_CONFIG.Magic,
        Echo:           this.MAP_COMPENDIUM_CONFIG.Trait,
        Spell:          this.MAP_COMPENDIUM_CONFIG.Magic,

        // --- Gear ---
        Ammo:           this.MAP_COMPENDIUM_CONFIG.Gear,
        Armor:          this.MAP_COMPENDIUM_CONFIG.Gear,
        Device:         this.MAP_COMPENDIUM_CONFIG.Gear,
        Program:        this.MAP_COMPENDIUM_CONFIG.Gear,
        Gear:           this.MAP_COMPENDIUM_CONFIG.Gear,
        Lifestyle:      this.MAP_COMPENDIUM_CONFIG.Gear,
        Weapon:         this.MAP_COMPENDIUM_CONFIG.Weapon,

        // --- Modifications ---
        Armor_Mod:      this.MAP_COMPENDIUM_CONFIG.Modification,
        Vehicle_Mod:    this.MAP_COMPENDIUM_CONFIG.Modification,
        Ware_Mod:       this.MAP_COMPENDIUM_CONFIG.Modification,
        Weapon_Mod:     this.MAP_COMPENDIUM_CONFIG.Modification,

        // Misc
        Action:         this.MAP_COMPENDIUM_CONFIG.Misc,
        Skill:          this.MAP_COMPENDIUM_CONFIG.Misc
    } as const satisfies Record<string, CompendiumConfig>;

    public static readonly MAP_CATEGORY_TO_SKILL = {
        'Assault Cannons': 'heavy_weapons',
        'Assault Rifles': 'automatics',
        'Blades': 'blades',
        'Bows': 'archery',
        'Carbines': 'automatics',
        'Clubs': 'clubs',
        'Crossbows': 'archery',
        'Exotic Melee Weapons': 'exotic_melee_weapon',
        'Exotic Ranged Weapons': 'exotic_ranged_weapon',
        'Flamethrowers': 'exotic_ranged_weapon',
        'Grenade Launchers': 'heavy_weapons',
        'Heavy Machine Guns': 'heavy_weapons',
        'Heavy Pistols': 'pistols',
        'Holdouts': 'pistols',
        'Laser Weapons': 'exotic_ranged_weapon',
        'Light Machine Guns': 'heavy_weapons',
        'Light Pistols': 'pistols',
        'Machine Pistols': 'automatics',
        'Medium Machine Guns': 'heavy_weapons',
        'Micro-Torpedo': 'heavy_weapons',
        'Missile': 'heavy_weapons',
        'Missile Launchers': 'heavy_weapons',
        'Rocket': 'heavy_weapons',
        'Shotguns': 'longarms',
        'Sniper Rifles': 'longarms',
        'Sporting Rifles': 'longarms',
        'Submachine Guns': 'automatics',
        'Tasers': 'pistols',
        'Unarmed': 'unarmed_combat',
    } as const;

    public static readonly RANGE_CATEGORY_MAP = {
        'Tasers': 'taser',
        'Holdouts': 'holdOutPistol',
        'Light Pistols': 'lightPistol',
        'Heavy Pistols': 'heavyPistol',
        'Machine Pistols': 'machinePistol',
        'Submachine Guns': 'smg',
        'Assault Rifles': 'assaultRifle',
        'Shotguns': 'shotgunSlug',
        'Shotguns (slug)': 'shotgunSlug',
        'Shotguns (flechette)': 'shotgunFlechette',
        'Sniper Rifles': 'sniperRifle',
        'Sporting Rifles': 'sportingRifle',
        'Light Machine Guns': 'lightMachinegun',
        'Medium/Heavy Machinegun': 'mediumHeavyMachinegun',
        'Assault Cannons': 'assaultCannon',
        'Grenade Launchers': 'grenadeLauncher',
        'Missile Launchers': 'missileLauncher',
        'Bows': 'bow',
        'Light Crossbows': 'lightCrossbow',
        'Medium Crossbows': 'mediumCrossbow',
        'Heavy Crossbows': 'heavyCrossbow',
        'Thrown Knife': 'thrownKnife',
        'Net': 'net',
        'Shuriken': 'shuriken',
        'Standard Grenade': 'standardThrownGrenade',
        'Aerodynamic Grenade': 'aerodynamicThrownGrenade',
        'Harpoon Gun': 'harpoonGun',
        'Harpoon Gun (Underwater)': 'harpoonGunUnderwater',
        'Flamethrowers': 'flamethrower',
        'Spray Pen': 'sprayPen',
        'Carbines': 'carbine',
    } as const satisfies Record<string, Exclude<keyof typeof SR5.weaponRangeCategories, "manual">> ;

    /** All other vehicles drive on the ground. For drones, see DRONES_BY_VEHICLE_TYPE. */
    public static readonly MAP_CATEGORY_TO_VEHICLE_TYPE = {
        'Boats': 'water',
        'Submarines': 'water',
        'Fixed-Wing Aircraft': 'air',
        'LTAV': 'air',
        'Rotorcraft': 'air',
        'VTOL/VSTOL': 'air',
        'Drones: Anthro': 'walker',
        'Drones: Missile': 'air',
    } as const satisfies Record<string, keyof typeof SR5.vehicle.types>;

    /** Chummer sorts most drones by size only, so the ones that don't drive on the ground are listed here. */
    public static readonly DRONES_BY_VEHICLE_TYPE = {
        air: [
            "Aerodesign Systems Condor LDSD-23 (Minidrone)",
            "Aeroquip M.E.D.-1 'Dustoff' Medical Evacuation Drone (Large)",
            "Ammo Drone (Small)",
            "Cyberspace Designs Dalmatian (Large)",
            "Cyberspace Designs Dragonfly (Minidrone)",
            "Cyberspace Designs Dragonfly (Small)",
            "Cyberspace Designs Wolfhound (Small)",
            "F-B Bumblebee",
            "Federated-Boeing Kull (Medium)",
            "GTS Tower (Large)",
            "Horizon CU^3 (Minidrone)",
            "Horizon CU^3 Professional (Minidrone)",
            "Horizon Flying Eye (Minidrone)",
            "Horizon Flying Eye w/Flash-Pak and Grenade (Minidrone)",
            "Horizon Mini-Zep (Small)",
            "Horizon Noizquito (Microdrone)",
            "Lockheed Optic-X2 (Small)",
            "MCT Fly-Spy (Minidrone)",
            "MCT Seven (Hovers) (Small)",
            "MCT Seven (Soars) (Small)",
            "MCT-Nissan Roto-drone (Medium)",
            "Messerschmitt-Kawasaki Heuschrecke 2",
            "Messerschmitt-Kawasaki Hugin",
            "Messerschmitt-Kawasaki Jagdschrecke",
            "Messerschmitt-Kawasaki Libelle",
            "Messerschmitt-Kawasaki Munin",
            "Mitsuhama FED-11",
            "Mitsuhama Malakim (Large)",
            "NeoNET Avenging Angel (Huge)",
            "Ocular Drone",
            "PW Sundowner (Small)",
            "Renraku Dove-4 (Small)",
            "Renraku LEBD-2 (Medium)",
            "Renraku Pelican (Small)",
            "Siemens FWD Screamer",
        ],
        water: [
            "Evo Barrakuda",
            "MCT Guppy",
            "MCT Seven (Swims) (Small)",
            "Proteus Krake (Small)",
            "Proteus Nachtaal",
            "Saeder-Krupp MK-17D Neptune (Large)",
            "Sony Goldfish (Microdrone)",
        ],
        walker: [
            "Ares Cheetah (Medium)",
            "Ares Mule (Large)",
            "Aztechnology Crawler (Small)",
            "Clockwork Greyhound",
            "Jena Robotnik Araneus",
            "Jena Robotnik Tegenaria",
            "MCT Seven (Quad) (Small)",
            "Microweave Spider (Mini)",
            "Remote Cyberhand",
            "Ruhrmetall Wolfspinne 8V2",
            "Shiawase Kanmushi (Microdrone)",
        ],
        exotic: [
            "Festo Pigeon 2.0 (Minidrone)",
            "Schiebel Robotic Crust Mark II",
        ],
    } as const satisfies Partial<Record<keyof typeof SR5.vehicle.types, readonly string[]>>;

    public static readonly MAP_AUTOSOFT_TO_TYPE = {
        'Clearsight Autosoft': 'clearsight',
        'Electronic Warfare Autosoft': 'electronic_warfare',
        '[Model] Evasion Autosoft': 'evasion',
        '[Model] Maneuvering Autosoft': 'maneuvering',
        '[Model] Stealth Autosoft': 'stealth',
        '[Weapon] Melee Autosoft': 'targeting',
        '[Weapon] Targeting Autosoft': 'targeting',
    } as const satisfies Record<string, keyof typeof SR5.autosoftTypes>;

    public static readonly attributeTable = {
        "BOD": "body", "AGI": "agility", "REA": "reaction",
        "STR": "strength", "WIL": "willpower","LOG": "logic",
        "INT": "intuition", "CHA": "charisma", "EDG": "edge",
        "MAG": "magic", "RES": "resonance", "ESS": "essence",
        "DEP": "depth"
    } as const;
}
