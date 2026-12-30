/* eslint-disable @typescript-eslint/method-signature-style */
import { Quench } from "@ethaks/fvtt-quench";
import { SR5Item } from "../item/SR5Item";
import { SR5Actor } from "../actor/SR5Actor";
import { SR5ChatMessage } from "../chatMessage/SR5ChatMessage";
import { SR5Combat } from "../combat/SR5Combat";
import { SR5Combatant } from "../combat/SR5Combatant";
import { SR5ActiveEffect } from "../effect/SR5ActiveEffect";
import { SR5Roll } from "../rolls/SR5Roll";
import { SR5Token } from "../token/SR5Token";
import { MovementPhaseMarker, SR5TokenDocument } from "../token/SR5TokenDocument";

import { Translation } from '../utils/strings';

import { CombatDM } from "./combat/Combat";
import { CombatantDM } from "./combat/Combatant";

import { Character } from "./actor/Character";
import { IC } from "./actor/IC";
import { Spirit } from "./actor/Spirit";
import { Sprite } from "./actor/Sprite";
import { Vehicle } from "./actor/Vehicle";

import { ActiveEffectDM } from "./effect/ActiveEffect";
import { Action } from './item/Action';
import { AdeptPower } from './item/AdeptPower';
import { Ammo } from './item/Ammo';
import { Armor } from './item/Armor';
import { Bioware } from './item/Bioware';
import { CallInAction } from './item/CallInAction';
import { ComplexForm } from './item/ComplexForm';
import { Contact } from './item/Contact';
import { CritterPower } from './item/CritterPower';
import { Cyberware } from './item/Cyberware';
import { Device } from './item/Device';
import { Echo } from './item/Echo';
import { Equipment } from './item/Equipment';
import { Grid } from "./item/Grid";
import { Host } from './item/Host';
import { Lifestyle } from './item/Lifestyle';
import { Metamagic } from './item/Metamagic';
import { Modification } from './item/Modification';
import { Program } from './item/Program';
import { Quality } from './item/Quality';
import { Preparation } from "./item/Preparation";
import { Ritual } from "./item/Ritual";
import { Sin } from './item/Sin';
import { Spell } from './item/Spell';
import { SpritePower } from './item/SpritePower';
import { Weapon } from './item/Weapon';
import { ComplexFormLevelType, FireModeType, FireRangeType, SpellForceType } from "./flags/ItemFlags";

import SR5CompendiaSettings from "../settings/SR5CompendiaSettings";
import AstralPerceptionDetectionMode from "../vision/astralPerception/astralPerceptionDetectionMode";
import AugmentedRealityVisionDetectionMode from "../vision/augmentedReality/arDetectionMode";
import LowlightVisionDetectionMode from "../vision/lowlightVision/lowlightDetectionMode";
import ThermographicVisionDetectionMode from "../vision/thermographicVision/thermographicDetectionMode";
import UltrasoundDetectionMode from '../vision/ultrasoundVision/ultrasoundDetectionMode';
import type { AstralProjectionState } from '../vision/astralProjection/AstralProjectionState';
import type { PreviousTokenVision } from '../vision/astralPerception/AstralPerceptionFlow';
import type { AstralBarrierRegionBehavior, AstralWardRegionBehavior } from './regionBehavior/AstralBoundary';
import type { EnvironmentalRegionBehavior } from './regionBehavior/Environmental';
import { DiceSoNice } from "../rolls/DiceSoNice";
import { Skill } from "./item/Skill";

/**
 * TODO: fvtt-types v14 - Update global module declarations to match updated types in fvtt-types.
 */

declare module "fvtt-types/configuration" {
    interface DocumentClassConfig {
        ActiveEffect: typeof SR5ActiveEffect;
        Actor: typeof SR5Actor<Actor.ConfiguredSubType>;
        ChatMessage: typeof SR5ChatMessage;
        Combat: typeof SR5Combat;
        Combatant: typeof SR5Combatant;
        Item: typeof SR5Item<Item.ConfiguredSubType>;
        Token: typeof SR5TokenDocument;
        Roll: typeof SR5Roll;
        Sheet: typeof foundry.applications.api.DocumentSheetV2;
    }

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    interface ConfiguredActiveEffect<SubType extends ActiveEffect.SubType> {
        document: SR5ActiveEffect;
    }

    interface ConfiguredActor<SubType extends Actor.SubType> {
        document: SR5Actor<SubType & Actor.ConfiguredSubType>;
    }

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    interface ConfiguredChatMessage<SubType extends ChatMessage.SubType> {
        document: SR5ChatMessage;
    }

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    interface ConfiguredCombat<SubType extends Combat.SubType> {
        document: SR5Combat;
    }

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    interface ConfiguredCombatant<SubType extends Combatant.SubType> {
        document: SR5Combatant;
    }

    interface ConfiguredItem<SubType extends Item.SubType> {
        document: SR5Item<SubType & Item.ConfiguredSubType>;
    }

    interface ObjectClassConfig {
        token: typeof SR5Token;
    }

    interface AssumeHookRan {
        ready: true;
    }

    interface SystemNameConfig {
        name: "shadowrun5e";
    }

    namespace CONFIG.ActiveEffect {
        interface ExpiryEvents {
            sr5MyActionStart: string;
            sr5MyActionEnd: string;
        }
    }

    namespace CONFIG.Canvas {
        interface DetectionModes {
            astralPerception: AstralPerceptionDetectionMode;
            thermographic: ThermographicVisionDetectionMode;
            lowlight: LowlightVisionDetectionMode;
            ultrasound: UltrasoundDetectionMode;
            augmentedReality: AugmentedRealityVisionDetectionMode;
        }

        interface VisionModes {
            astralPerception: foundry.canvas.perception.VisionMode;
            astralProjection: foundry.canvas.perception.VisionMode;
            ultrasound: foundry.canvas.perception.VisionMode;
        }
    }

    namespace CONFIG.ChatMessage {
        interface Modes {
            gmOnly: ModeConfig;
        }
    }

    interface ReadyGame {
        shadowrun5e: {
            inputDelay: number;
            [key: string]: any;
        };
        action_manager?: any;
    }

    interface DataModelConfig {
        ActiveEffect: {
            base: typeof ActiveEffectDM;
        };
        Actor: {
            character: typeof Character;
            ic: typeof IC;
            spirit: typeof Spirit;
            sprite: typeof Sprite;
            vehicle: typeof Vehicle;
        };
        Combat: {
            base: typeof CombatDM;
        };
        Combatant: {
            base: typeof CombatantDM;
        };
        RegionBehavior: {
            'shadowrun5e.astralBarrier': typeof AstralBarrierRegionBehavior;
            'shadowrun5e.astralWard': typeof AstralWardRegionBehavior;
            'shadowrun5e.environment': typeof EnvironmentalRegionBehavior;
        };
        Item: {
            action: typeof Action;
            adept_power: typeof AdeptPower;
            ammo: typeof Ammo;
            armor: typeof Armor;
            bioware: typeof Bioware;
            call_in_action: typeof CallInAction;
            complex_form:  typeof ComplexForm;
            contact: typeof Contact;
            critter_power: typeof CritterPower;
            cyberware: typeof Cyberware;
            device: typeof Device;
            echo: typeof Echo;
            equipment: typeof Equipment;
            grid: typeof Grid;
            host: typeof Host;
            lifestyle: typeof Lifestyle;
            metamagic: typeof Metamagic;
            modification: typeof Modification;
            program: typeof Program;
            quality: typeof Quality;
            preparation: typeof Preparation;
            ritual: typeof Ritual;
            sin: typeof Sin;
            skill: typeof Skill;
            spell: typeof Spell;
            sprite_power: typeof SpritePower;
            weapon: typeof Weapon;
        }
    }

    interface FlagConfig {
        Actor: {
            shadowrun5e: {
                overwatchScore?: number;
                jumpedInVehicleUuid?: string;
                jumpedInVehicle?: string;
                jumpedInEffectId?: string;
                previousInitiativeMode?: string;
                hasRiggerInterface?: boolean;
                isTourDocument?: boolean;
                astralProjecting?: boolean;
                matrixSession?: string;
                lostIcons?: Record<string, string>;
            }
        };
        ActiveEffect: {
            shadowrun5e: {
                appliedByMessage?: string;
                isJumpedInEffect?: boolean;
                driverUuid?: string;
                riggerInterfaceItemId?: string | null;
                isSensorLock?: boolean;
                attackerUuid?: string | null;
                netHits?: number;
            };
        };
        ChatMessage: {
            shadowrun5e: {
                TestData?: any;
                MatrixNetworkMarkInvite: {actorUuid: string, targetUuid: string};
            }
        };
        Combat: {
            shadowrun5e: {
                combatInitiativePass?: number;
            };
        };
        Combatant: {
            shadowrun5e: {
                turnsSinceLastAttack?: number;
            };
        };
        Item: {
            shadowrun5e: {
                lastFireMode?: FireModeType;
                lastSpellForce?: SpellForceType;
                lastComplexFormLevel?: ComplexFormLevelType;
                lastFireRange?: FireRangeType;
                embeddedItems: Item.Source[];
                isRiggerInterface?: boolean;
                isTourDocument?: boolean;
            };
        };
        Macro: {
            shadowrun5e: {
                itemMacro?: boolean;
            }
        };
        User: {
            shadowrun5e: {
                showApplication?: boolean;
                changelogShownForVersion?: string;
                lastRollPromptValue?: number;
            }
        };
        Scene: {
            shadowrun5e: {
                modifier?: Shadowrun.SituationModifiersSourceData;
            }
        };
        Token: {
            shadowrun5e: {
                AutomaticTokenSenses?: boolean;
                manualSenses?: string[];
                astralPerceptionVision?: PreviousTokenVision;
                astralProjection?: AstralProjectionState;
                TokenMovementPhaseMarkers?: MovementPhaseMarker[];
            };
        };
    }

    namespace Hooks {
        interface HookConfig {
            sr5_beforePrepareTestDataWithAction: any;
            sr5_afterPrepareTestDataWithAction: any;
            sr5_afterDamageAppliedToActor: any;
            sr5_testPrepareBaseValues: any;
            sr5_testProcessResults: any;
            sr5_afterTestComplete: any;
            sr5_processTagifyElements: any;
            // Fired on all clients on global data storage changes, with the changed keys.
            'sr5e.storageChanged': (changedKeys: string[]) => void;
            SR5_CastItemAction: (arg0: SR5Item) => void;
            SR5_PreActorItemRoll: (arg0: SR5Actor, arg1: SR5Item) => void;
            getSceneControlButtons: (arg0: any) => void;
            getCombatTrackerEntryContext: (arg0: HTMLElement, arg1: any[]) => void;
            getChatMessageContextOptions: (args0: any, args1: any) => void;
            quenchReady: (args0: Quench) => void;
            renderChatMessage: (args0: SR5ChatMessage, args1: any, arg2: any) => void;
            diceSoNiceReady: (dice3d: DiceSoNice) => void;
            diceSoNiceMessagePreProcess: (messageId: string, interception: { willTrigger3DRoll: boolean }) => void;
            moveToken: (...args: Parameters<typeof SR5TokenDocument.moveToken>) => void;
            dropItemSheetData: any;
            // Hooks for Autocomplete Inline Properties integration
            aipSetup: (packageConfig: {packageName: string}[]) => void;
        }
    }

    interface SettingConfig {
        "shadowrun5e.applyLimits": boolean;
        "shadowrun5e.diagonalMovement": string;
        "shadowrun5e.GlobalDataStorage": Record<string, unknown>;
        "shadowrun5e.showGlitchAnimation": boolean;
        "shadowrun5e.systemMigrationVersion": string;
        "shadowrun5e.showTokenNameInsteadOfActor": boolean;
        "shadowrun5e.onlyAllowRollOnDefaultableSkills": boolean;
        "shadowrun5e.showSkillsWithDetails": boolean;
        "shadowrun5e.onlyAutoRollNPCInCombat": boolean;
        "shadowrun5e.InitiativeModeUpdateStrategy": 'delta_dice' | 'reroll';
        "shadowrun5e.tokenHealthBars": boolean;
        "shadowrun5e.MustConsumeRessourcesOnTest": boolean;
        "shadowrun5e.UseDamageCondition": boolean;
        "shadowrun5e.AutomateMultiDefenseModifier": boolean;
        "shadowrun5e.AutomateProgressiveRecoil": boolean;
        "shadowrun5e.ModifyRollExpanded": boolean;
        "shadowrun5e.DefaultOpposedTestActorSelection": boolean;
        "shadowrun5e.MarkImports": string;
        "shadowrun5e.ImportIconFolder": string;
        "shadowrun5e.UseImportIconOverrides": boolean;
        "shadowrun5e.TokenRulerColorWalking": foundry.data.fields.ColorField<{ initial: '00FF00' }>;
        "shadowrun5e.TokenRulerColorRunning": foundry.data.fields.ColorField<{ initial: '0000FF' }>;
        "shadowrun5e.TokenRulerColorSprinting": foundry.data.fields.ColorField<{ initial: 'FF0000' }>;
        "shadowrun5e.TokenRulerColorPhaseMarker": foundry.data.fields.ColorField<{ initial: 'FFFF00' }>;
        "shadowrun5e.TokenRulerOpacity": foundry.data.fields.NumberField<{ nullable: false, initial: 0.5, min: 0, max: 1, step: 0.01 }>;
        "shadowrun5e.CompendiaSettingsMenu": typeof SR5CompendiaSettings;
        "shadowrun5e.GeneralActionsPack": string;
        "shadowrun5e.MatrixActionsPack": string;
        "shadowrun5e.VehicleActionsPack": string;
        "shadowrun5e.ICActionsPack": string;
        "shadowrun5e.SkillsPack": string;
        "shadowrun5e.SkillGroupsPack": string;
        "shadowrun5e.SkillSetsPack": string;
        "shadowrun5e.CompendiumBrowserBlacklist": string[];
        "shadowrun5e.ImporterCompendiumOrder": string[];
        "shadowrun5e.TokenAutoRunning": boolean;
        "shadowrun5e.EnforceExtendedTestInterval": boolean;
        "shadowrun5e.ExtendedTestDueMessage": boolean;
        "shadowrun5e.WorldTimeInitialized": boolean;
        "shadowrun5e.AutomaticTokenSenses": boolean;
        "shadowrun5e.TokenMovementHistoryReset": 'firstActionPhase' | 'turnStart';
        "shadowrun5e.requireRiggerInterface": boolean;
    }
}

// Helper type to ensure Object.fromEntries returns 'unknown' instead of 'never'
type _NormalizeNever<T> = [T] extends [never] ? unknown : T;

// Normalizes empty array entries in a type for Object.entries
type _NormalizeEmptyEntries<T> = [T] extends [never[]] ? [string, unknown][] : T;

declare global {
    interface Game {
        dice3d: DiceSoNice | undefined;
    }

    // Use declaration merging to add strong typing to Foundry's game.i18n localize and format functions,
    // sourcing valid translation strings from this system's english translations file
    interface Localization {
        localize(stringId: Translation): string;

        format(stringId: Translation, data?: Record<string, unknown>): string;
    }

    interface UI {
        pdfpager?: {
            openPDFByCode: (pdfcode: string, options?: { page?: number | string; uuid?: string }) => void;
        }
    }

    interface ObjectConstructor {
        keys<T extends object>(o: T):
            T extends readonly unknown[]
                ? Array<{ [K in keyof T]: number extends K ? `${bigint}` : K }[number]>
                : Array<`${Exclude<keyof T, symbol>}`>

        entries<T extends object>(obj: T):
            T extends readonly unknown[]
                ? Array<{ [K in keyof T]: [number extends K ? `${bigint}` : K, T[K]] }[number]>
                : _NormalizeEmptyEntries<Array<{ [K in keyof T & string]: [K, T[K]] }[keyof T & string]>>;

        fromEntries<E extends readonly [PropertyKey, unknown]>(obj: Array<E>):
            { [K in E[0]]: _NormalizeNever<Extract<E, readonly [K, unknown]>[1]> };
        fromEntries<K extends PropertyKey, V>(obj: Iterable<readonly [K, V]>): Record<K, V>;
    }
}
