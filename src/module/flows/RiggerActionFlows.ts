import { SR5Actor } from '@/module/actor/SR5Actor';
import { SR5Item } from '@/module/item/SR5Item';
import { SuccessTest } from '@/module/tests/SuccessTest';
import { OpposedTest } from '@/module/tests/OpposedTest';
import { PhysicalResistTest, PhysicalResistTestData } from '@/module/tests/PhysicalResistTest';
import { ActiveSensorLockFlow } from './ActiveSensorLockFlow';
import { DamageApplicationFlow } from '@/module/actor/flows/DamageApplicationFlow';
import { DataDefaults } from '@/module/data/DataDefaults';
import { TestCreator } from '@/module/tests/TestCreator';
import { RiggingRules } from '@/module/rules/RiggingRules';
import { FLAGS } from '@/module/constants';
import { SocketMessage } from '@/module/sockets';
import type { DamageType } from '@/module/types/item/Action';

export const RIGGER_ACTION_IDS = {
    PIT_MANEUVER: 'fZF85kf04CQrV05s',
    RAMMING: 'nuqAIChUuGjet2ly',
    EMERGENCY_EXIT: 'crOluF36867RLGsf',
    EWAR_NOISE_REDUCTION: 'FR0zv1LJ3LajQr4V',
    CUT_OFF: 'aKHboc5xAtGckQYh',
    CATCH_UP_OR_BREAK_AWAY: '9yNH0EZJmhh48pHW'
} as const;

export function matchesActionId(
    item: SR5Item | undefined,
    sourceItemUuid: string | undefined,
    actionId: string,
    fallbackNames: string[],
    fallbackTitle?: string
): boolean {
    if (item?.id === actionId) return true;
    const compendiumSource = (item?._stats as any)?.compendiumSource as string | undefined;
    if (compendiumSource?.endsWith(actionId)) return true;
    if (sourceItemUuid?.endsWith(actionId)) return true;

    const name = (item?.name ?? fallbackTitle ?? '').toLowerCase();
    if (!name) return false;
    return fallbackNames.some(fb => name.includes(fb.toLowerCase()));
}

async function applyPhysicalDamageWithSocketGuard(target: SR5Actor, amount: number, sourceActorUuid?: string | null) {
    if (amount <= 0) return;

    if (!target.isOwner && !game.user?.isGM) {
        SocketMessage.emitForGM(FLAGS.ExecuteRiggerTargetMutation, {
            action: 'applyPhysicalDamage',
            targetUuid: target.uuid,
            amount,
            sourceActorUuid: sourceActorUuid ?? undefined,
            requestingUserId: game.user?.id
        });
        return;
    }

    await DamageApplicationFlow.addDamage(
        target,
        DataDefaults.createData('damage', { type: { base: 'physical', value: 'physical' }, base: amount, value: amount })
    );
}

function getAttackerMovementSpeed(attacker: SR5Actor): number {
    const tokenDoc = attacker.getToken?.();
    const history = tokenDoc?.movementHistory ?? (tokenDoc as any)?.document?.movementHistory;
    if (Array.isArray(history) && history.length > 1) {
        if (typeof tokenDoc?.measureMovementPath === 'function') {
            const measured = tokenDoc.measureMovementPath(history)?.cost;
            if (typeof measured === 'number' && measured > 0) {
                return measured;
            }
        }
        const lastCost = (history.at(-1) as any)?.cost;
        if (typeof lastCost === 'number' && lastCost > 0) {
            return lastCost;
        }
    }
    if (attacker.isType('vehicle')) {
        if (attacker.statuses?.has('sr5run') || attacker.statuses?.has('sr5sprint')) {
            return attacker.system.movement?.run?.value ?? 20;
        }
        return attacker.system.movement?.walk?.value ?? attacker.system.movement?.run?.value ?? 20;
    }
    return 20;
}

async function executePhysicalResistTest(
    actor: SR5Actor,
    incomingDamage: DamageType,
    triggeringTest: SuccessTest
): Promise<number> {
    const action = DataDefaults.createData('action_roll', {
        ...PhysicalResistTest._getDefaultTestAction(),
        test: 'PhysicalResistTest',
    });
    const data = TestCreator._prepareTestDataWithAction(action, actor, {
        ...TestCreator._minimalTestData(),
        action,
        type: 'PhysicalResistTest',
    }) as PhysicalResistTestData;
    data.incomingDamage = incomingDamage;
    data.modifiedDamage = foundry.utils.duplicate(incomingDamage) as DamageType;

    const showDialog = Boolean(triggeringTest.evaluated && triggeringTest.data?.options?.showDialog && game.user);
    const showMessage = triggeringTest.data?.options?.showMessage ?? true;
    const resistTest = TestCreator.fromTestData(
        data,
        { actor, source: actor },
        { showDialog, showMessage }
    );
    if (!resistTest) return incomingDamage.value;

    resistTest.prepareBaseValues();
    resistTest.calculateBaseValues();
    await resistTest.execute();

    const hits = resistTest.hits?.value ?? 0;
    return (resistTest.data as PhysicalResistTestData).modifiedDamage?.value ?? Math.max(0, incomingDamage.value - hits);
}

/**
 * Handles Rigger & Vehicle Action outcome flows and state/status/active effect applications.
 */
export const RiggerActionFlows = {
    /**
     * Process test completion and dispatch to specific rigger action handlers.
     */
    async processTestOutcome(test: SuccessTest) {
        if (!test) return;

        // Process Active Sensor Targeting
        await ActiveSensorLockFlow.processActiveSensorLock(test);

        // Process Evasion / Breaking Sensor Lock via Cut Off or Catch Up / Break Away
        await RiggerActionFlows.handleSensorLockEvasion(test);

        // Process Opposed PIT Maneuver
        await RiggerActionFlows.handlePitManeuver(test);

        // Process E-War Noise Reduction
        await RiggerActionFlows.handleEWarNoiseReduction(test);

        // Process Opposed Ramming
        await RiggerActionFlows.handleRamming(test);

        // Process Emergency Exit
        await RiggerActionFlows.handleEmergencyExit(test);
    },

    /**
     * When a defender succeeds on an opposed Cut Off or Catch Up / Break Away test against a locking attacker
     * (or an escaping target succeeds against a locking pursuer), remove the sensor lock from the locking attacker.
     */
    async handleSensorLockEvasion(test: SuccessTest) {
        if (!test.opposing || !(test instanceof OpposedTest) || !test.against) return;

        const againstItem = test.against.item;
        const sourceItemUuid = test.against.data?.sourceItemUuid ?? test.data?.sourceItemUuid;
        const againstTitle = test.against.data?.title;

        const isEvasionAction =
            matchesActionId(againstItem, sourceItemUuid, RIGGER_ACTION_IDS.CUT_OFF, ['cut off', 'cut-off', 'abdrängen'], againstTitle) ||
            matchesActionId(againstItem, sourceItemUuid, RIGGER_ACTION_IDS.CATCH_UP_OR_BREAK_AWAY, ['catch up', 'break away', 'aufholen', 'entkommen'], againstTitle);

        if (!isEvasionAction) return;

        const attacker = test.against.actor;
        const defender = test.actor;
        if (!attacker || !defender) return;

        if (test.success) {
            await ActiveSensorLockFlow.removeSensorLock(defender, attacker.uuid ?? undefined);
        } else {
            await ActiveSensorLockFlow.removeSensorLock(attacker, defender.uuid ?? undefined);
        }
    },

    /**
     * PIT Maneuver outcome: On defender failure, apply 'sr5spunOut' status effect to target vehicle.
     */
    async handlePitManeuver(test: SuccessTest) {
        if (!test.opposing || !(test instanceof OpposedTest) || !test.against) return;

        const againstItem = test.against.item;
        const sourceItemUuid = test.against.data?.sourceItemUuid ?? test.data?.sourceItemUuid;
        const isPitManeuver = matchesActionId(
            againstItem,
            sourceItemUuid,
            RIGGER_ACTION_IDS.PIT_MANEUVER,
            ['pit maneuver', 'pit-maneuver'],
            test.against.data?.title
        );

        if (isPitManeuver && !test.success) {
            const defender = test.actor;
            if (defender) {
                if (!defender.isOwner && !game.user?.isGM) {
                    SocketMessage.emitForGM(FLAGS.ExecuteRiggerTargetMutation, {
                        action: 'toggleStatusEffect',
                        targetUuid: defender.uuid,
                        statusId: 'sr5spunOut',
                        active: true,
                        sourceActorUuid: test.against?.actor?.uuid ?? test.actor?.uuid,
                        requestingUserId: game.user?.id
                    });
                } else {
                    await defender.toggleStatusEffect('sr5spunOut', { active: true });
                }
                ui.notifications?.info(game.i18n.format('SR5.Rigger.SpunOutInfo', {
                    target: defender.name
                }));
            }
        }
    },

    /**
     * Electronic Warfare: Noise Reduction outcome.
     * When successful, applies temporary ActiveEffect providing noise reduction equal to net hits.
     */
    async handleEWarNoiseReduction(test: SuccessTest) {
        if (test.opposing) return;

        const isNoiseReduction = matchesActionId(
            test.item,
            test.data?.sourceItemUuid,
            RIGGER_ACTION_IDS.EWAR_NOISE_REDUCTION,
            ['e-war noise reduction', 'rauschunterdrückung'],
            test.data?.title
        );

        if (isNoiseReduction && test.success && test.actor) {
            const netHits = test.netHits?.value ?? test.hits.value;
            if (netHits <= 0) return;

            // Apply active effect with 1 combat round duration
            await test.actor.createEmbeddedDocuments('ActiveEffect', [{
                name: game.i18n.localize('SR5.Rigger.EWarNoiseReductionEffect'),
                img: 'systems/shadowrun5e/dist/icons/redist/waveform.svg',
                origin: test.actor.uuid,
                duration: { value: 1, units: 'rounds', expiry: 'roundStart' },
                system: {
                    targets: [{ id: 'noise', applyTo: 'modifier' }],
                    changes: [
                        { key: 'noise.noise_reduction', type: 'add', value: String(netHits), target: 'noise' }
                    ]
                }
            }]);

            ui.notifications?.info(game.i18n.format('SR5.Rigger.EWarNoiseReductionSuccess', {
                actor: test.actor.name,
                hits: String(netHits)
            }));
        }
    },

    /**
     * Ramming outcome: Calculate collision damage based on vehicle Body, Speed table (SR5 p. 203), and net hits.
     * Target rolls Damage Resistance Test (characters use Body + Armor - 6 AP).
     * Rammer resists half DV (rounded up) with 0 AP.
     */
    async handleRamming(test: SuccessTest) {
        if (!test.opposing || !(test instanceof OpposedTest) || !test.against) return;

        const againstItem = test.against.item;
        const sourceItemUuid = test.against.data?.sourceItemUuid ?? test.data?.sourceItemUuid;
        const isRamming = matchesActionId(
            againstItem,
            sourceItemUuid,
            RIGGER_ACTION_IDS.RAMMING,
            ['ramming', 'rammen'],
            test.against.data?.title
        );

        if (isRamming && !test.success) {
            const attacker = test.against.actor;
            const defender = test.actor;
            const netHits = test.againstNetHits?.value ?? Math.max(1, test.against.hits.value - test.hits.value);

            if (attacker && defender) {
                const attackerBody = attacker.findAttribute('body')?.value ?? 4;
                const speedMetersPerTurn = getAttackerMovementSpeed(attacker);
                const rammingDV = RiggingRules.calculateRammingDV(attackerBody, speedMetersPerTurn, netHits);

                // Defender resists damage
                const defenderIncomingDamage = DataDefaults.createData('damage', {
                    type: { base: 'physical', value: 'physical' },
                    base: rammingDV,
                    value: rammingDV
                });
                defenderIncomingDamage.ap.base = -6;
                defenderIncomingDamage.ap.value = -6;

                const defenderDamageToApply = await executePhysicalResistTest(defender, defenderIncomingDamage, test);
                await applyPhysicalDamageWithSocketGuard(
                    defender,
                    defenderDamageToApply,
                    test.against?.actor?.uuid ?? test.actor?.uuid
                );

                // Rammer vehicle resists half DV (rounded up) with 0 AP
                const rammerDV = Math.ceil(rammingDV / 2);
                let rammerDamageToApply = 0;
                if (rammerDV > 0 && attacker.isType('vehicle')) {
                    const rammerIncomingDamage = DataDefaults.createData('damage', {
                        type: { base: 'physical', value: 'physical' },
                        base: rammerDV,
                        value: rammerDV
                    });
                    rammerIncomingDamage.ap.base = 0;
                    rammerIncomingDamage.ap.value = 0;

                    rammerDamageToApply = await executePhysicalResistTest(attacker, rammerIncomingDamage, test);
                    await applyPhysicalDamageWithSocketGuard(
                        attacker,
                        rammerDamageToApply,
                        defender.isOwner ? defender.uuid : attacker.uuid
                    );
                }

                ui.notifications?.info(game.i18n.format('SR5.Rigger.RammingBothDamaged', {
                    attacker: attacker.name,
                    target: defender.name,
                    damage: String(defenderDamageToApply),
                    selfDamage: String(rammerDamageToApply)
                }));
            }
        }
    },

    /**
     * Emergency Exit outcome: Calculate falling/impact damage on failed bailout test and resist.
     */
    async handleEmergencyExit(test: SuccessTest) {
        if (test.opposing) return;

        const isEmergencyExit = matchesActionId(
            test.item,
            test.data?.sourceItemUuid,
            RIGGER_ACTION_IDS.EMERGENCY_EXIT,
            ['emergency exit', 'notausstieg'],
            test.data?.title
        );

        if (isEmergencyExit && !test.success && test.actor) {
            const impactDamage = 6;
            const incomingDamage = DataDefaults.createData('damage', {
                type: { base: 'physical', value: 'physical' },
                base: impactDamage,
                value: impactDamage
            });

            const damageToApply = await executePhysicalResistTest(test.actor, incomingDamage, test);
            await applyPhysicalDamageWithSocketGuard(test.actor, damageToApply, test.actor.uuid);

            ui.notifications?.warn(game.i18n.format('SR5.Rigger.EmergencyExitFailure', {
                actor: test.actor.name,
                damage: String(damageToApply)
            }));
        }
    }
};
