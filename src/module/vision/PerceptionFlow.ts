import { FLAGS, LENGTH_UNIT_TO_METERS_MULTIPLIERS, SYSTEM_NAME } from '@/module/constants';
import { SR5Actor } from '@/module/actor/SR5Actor';
import { SR5Item } from '@/module/item/SR5Item';
import type { PerceptionCapabilitiesType } from '@/module/types/template/Visibility';
import { PerceptionResolver } from './PerceptionResolver';
import { PerceptionRules } from '../rules/PerceptionRules';
import { AUGMENTED_REALITY_RANGE_METERS } from './augmentedReality/arDetectionMode';
import { isAstralForm } from './astralProjection/AstralProjectionState';
import { getManualSenses } from './manualSenses';
import { Version0_39_0 } from '../migrator/versions/Version0_39_0';

type RefreshDocument = SR5Actor | SR5Item | ActiveEffect | TokenDocument;

/** A token's detection modes by id. */
export type DetectionModes = Record<string, { enabled: boolean; range: number | null }>;

/** Range of senses without a rules limit, far enough to cover any scene. */
const SENSE_RANGE = 10000;

export class PerceptionFlow {
    private static pendingTokens = new Set<TokenDocument>();
    private static refreshPending = foundry.utils.debounce(() => PerceptionFlow.flush(), 100);

    static registerHooks() {
        // World documents are migrated by now, but no scene has reconciled its tokens yet.
        Hooks.once('setup', () => this.keepManualSenses());
        for (const documentName of ['Actor', 'Item', 'ActiveEffect', 'Token'] as const) {
            Hooks.on(`create${documentName}`, (document: RefreshDocument) => this.schedule(document));
            Hooks.on(`update${documentName}`, (document: RefreshDocument) => this.schedule(document));
            Hooks.on(`delete${documentName}`, (document: RefreshDocument) => this.schedule(document));
        }
        Hooks.on('canvasReady', (canvas) => this.refreshScene(canvas.scene));
    }

    /**
     * Remember the senses set by hand on tokens from before senses were managed.
     *
     * Those tokens are the only record of such a sense, and reconciling would remove it. The world migration
     * saves the tokens together with this flag.
     */
    static keepManualSenses(scenes: Iterable<Scene> = game.scenes) {
        for (const scene of scenes) {
            for (const token of scene.tokens) {
                if (!token.actor || !Version0_39_0.migratedActorIds.has(token.actorId!)) continue;
                const { physical, matrix } = PerceptionResolver.resolve(token.actor);
                const granted = {
                    lowlight: physical.lowLight,
                    thermographic: physical.thermographic,
                    ultrasound: physical.ultrasound,
                    augmentedReality: matrix.augmentedReality,
                };
                const manual = getManualSenses(token.toObject().detectionModes).filter(id => !granted[id]);
                if (manual.length) token.updateSource({ flags: { [SYSTEM_NAME]: { [FLAGS.ManualSenses]: manual } } } as any);
            }
        }
    }

    /** Reconcile derived senses after loading or switching scenes. */
    static refreshScene(scene: Scene | null | undefined) {
        if (scene) this.refreshTokens(scene.tokens);
    }

    /** Reconcile derived senses of tokens, refreshing the canvas once if any of them is on it. */
    static refreshTokens(tokens: Iterable<TokenDocument>) {
        let refreshCanvas = false;
        for (const token of tokens) refreshCanvas = this.refreshTokenSource(token) || refreshCanvas;
        if (refreshCanvas) canvas.perception.update({ refreshVision: true, refreshLighting: true });
    }

    static schedule(document: RefreshDocument) {
        for (const token of this.tokensFor(document)) this.pendingTokens.add(token);
        this.refreshPending();
    }

    static isRefreshEnabled(token: TokenDocument, worldEnabled = this.worldSettingEnabled()) {
        if (!worldEnabled) return false;
        return foundry.utils.getProperty(token, `flags.${SYSTEM_NAME}.${FLAGS.AutomaticTokenSenses}`) !== false;
    }

    /**
     * @param manualSenses Managed modes that were set by hand and stay without the actor having the sense.
     */
    static reconcileDetectionModes(
        detectionModes: DetectionModes,
        capabilities: PerceptionCapabilitiesType,
        range: number,
        sceneUnit = 'm',
        manualSenses: readonly string[] = [],
    ) {
        const next = foundry.utils.deepClone(detectionModes);
        // Rules ranges are only the defaults of a newly granted sense; a range the GM set on the token stays.
        const ultrasoundRange = detectionModes.ultrasound?.range ?? this.metersToSceneUnits(PerceptionRules.ULTRASOUND_RANGE_METERS, sceneUnit);
        const arRange = detectionModes.augmentedReality?.range
            ?? this.metersToSceneUnits(AUGMENTED_REALITY_RANGE_METERS, sceneUnit);
        const managed = {
            lowlight: { enabled: capabilities.physical.lowLight, range },
            thermographic: { enabled: capabilities.physical.thermographic, range },
            ultrasound: { enabled: capabilities.physical.ultrasound, range: ultrasoundRange },
            augmentedReality: { enabled: capabilities.matrix.augmentedReality, range: arRange },
        };

        for (const [id, sense] of Object.entries(managed)) {
            if (sense.enabled) next[id] = { enabled: true, range: sense.range };
            else if (!manualSenses.includes(id)) delete next[id];
        }
        return next;
    }

    static reconcileAstralDetectionModes(
        detectionModes: DetectionModes,
        range: number,
    ) {
        const next = foundry.utils.deepClone(detectionModes);
        for (const id of ['lowlight', 'thermographic', 'ultrasound', 'augmentedReality']) delete next[id];
        next.basicSight = { enabled: false, range: null };
        delete next.lightPerception;
        next.astralPerception = { enabled: true, range };
        return next;
    }

    /** A perceiving token keeps its physical senses and adds astral perception to them (SR5#312). */
    static reconcilePerceivingDetectionModes(
        detectionModes: DetectionModes,
        range: number,
    ) {
        const next = foundry.utils.deepClone(detectionModes);
        next.astralPerception = { enabled: true, range };
        return next;
    }

    static detectionModeUpdate(
        current: DetectionModes,
        next: DetectionModes,
    ) {
        const update = foundry.utils.deepClone(next) as Record<string, unknown>;
        for (const id of Object.keys(current)) {
            if (!(id in next)) update[`-=${id}`] = null;
        }
        return update;
    }

    static metersToSceneUnits(meters: number, sceneUnit: string) {
        const normalizedUnit = sceneUnit.trim().toLowerCase() as keyof typeof LENGTH_UNIT_TO_METERS_MULTIPLIERS;
        const multiplier = LENGTH_UNIT_TO_METERS_MULTIPLIERS[normalizedUnit];
        return multiplier ? meters / multiplier : meters;
    }

    static senseRange(token: TokenDocument) {
        return Math.max(token.sight.range ?? 0, SENSE_RANGE);
    }

    private static worldSettingEnabled() {
        return game.settings.get(SYSTEM_NAME, FLAGS.AutomaticTokenSenses);
    }

    static refreshTokenSource(token: TokenDocument) {
        if (!this.isRefreshEnabled(token) || !token.actor) return false;
        const source = token.toObject();
        const range = this.senseRange(token);
        let detectionModes: DetectionModes;
        if (isAstralForm(token)) {
            detectionModes = this.reconcileAstralDetectionModes(source.detectionModes, range);
        } else {
            detectionModes = this.reconcileDetectionModes(
                source.detectionModes,
                PerceptionResolver.resolve(token.actor),
                range,
                token.parent?.grid.units,
                token.getFlag(SYSTEM_NAME, FLAGS.ManualSenses) ?? [],
            );
            if (PerceptionResolver.alwaysPerceivesAstrally(token.actor) || token.getFlag(SYSTEM_NAME, FLAGS.AstralPerceptionVision)) {
                detectionModes = this.reconcilePerceivingDetectionModes(detectionModes, range);
            }
        }
        token.updateSource({
            detectionModes: this.detectionModeUpdate(source.detectionModes, detectionModes) as any,
        });
        if (token.parent !== canvas.scene) return false;
        token.object?.initializeSources();
        return true;
    }

    private static tokensFor(document: RefreshDocument): TokenDocument[] {
        if (document instanceof TokenDocument) return [document];
        const owner = document instanceof ActiveEffect ? document.parent : document;
        const actor = owner instanceof SR5Item ? owner.actor : owner;
        if (!(actor instanceof SR5Actor)) return [];

        return game.scenes.contents.flatMap(scene => scene.tokens.filter(token => token.actor === actor));
    }

    private static flush() {
        const tokens = [...this.pendingTokens];
        this.pendingTokens.clear();
        this.refreshTokens(tokens);
    }
}
