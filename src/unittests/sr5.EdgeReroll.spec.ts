import { SR5TestFactory } from './utils';
import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { SR5 } from '@/module/config';
import { SR5Item } from '@/module/item/SR5Item';
import { SR5Actor } from '@/module/actor/SR5Actor';
import { FLAGS, SYSTEM_NAME } from '@/module/constants';
import { DataDefaults } from '@/module/data/DataDefaults';
import { DrainTest } from '@/module/tests/DrainTest';
import { FadeTest } from '@/module/tests/FadeTest';
import { OpposedTest } from '@/module/tests/OpposedTest';
import { SuccessTest } from '@/module/tests/SuccessTest';
import { TestCreator } from '@/module/tests/TestCreator';
import { MeleeAttackTest } from '@/module/tests/MeleeAttackTest';
import { RangedAttackTest } from '@/module/tests/RangedAttackTest';
import { SpellCastingTest } from '@/module/tests/SpellCastingTest';
import { PhysicalResistTest } from '@/module/tests/PhysicalResistTest';
import { PhysicalDefenseTest } from '@/module/tests/PhysicalDefenseTest';
import { CombatSpellDefenseTest } from '@/module/tests/CombatSpellDefenseTest';
import { NaturalRecoveryStunTest } from '@/module/tests/NaturalRecoveryStunTest';
import { NaturalRecoveryPhysicalTest } from '@/module/tests/NaturalRecoveryPhysicalTest';
import { OpposedSummonSpiritTest } from '@/module/tests/OpposedSummonSpiritTest';
import { OpposedCompileSpriteTest } from '@/module/tests/OpposedCompileSpriteTest';
import { OpposedPreparationForceTest } from '@/module/tests/OpposedPreparationForceTest';
import { SuccessTestEffectsFlow } from '@/module/effect/flows/SuccessTestEffectsFlow';
import { SR5ActiveEffect } from '@/module/effect/SR5ActiveEffect';
import { SocketMessage } from '@/module/sockets';

/**
 * Edge used after a roll, see SR5#56. Every test is restored from its stored data before Edge is used,
 * as that's what the chat message context menu does.
 */
export const shadowrunEdgeReroll = (context: QuenchBatchContext) => {
    const factory = new SR5TestFactory();
    const { describe, it, after, beforeEach, afterEach } = context;
    const assert: Chai.AssertStatic = context.assert;

    const chat = { showDialog: false, showMessage: true };

    const randomUniform = CONFIG.Dice.randomUniform;
    let faces: number[] = [];

    const messageIds: string[] = [];
    let messageHook = 0;

    beforeEach(() => {
        faces = [];
        // Dice show the faces a test has set, and a 2 after that: neither a hit nor a glitch.
        CONFIG.Dice.randomUniform = () => 1 - ((faces.shift() ?? 2) - 0.5) / 6;
        messageHook = Hooks.on('createChatMessage', (message: ChatMessage) => { messageIds.push(message.id!); });
    });

    afterEach(async () => {
        CONFIG.Dice.randomUniform = randomUniform;
        Hooks.off('createChatMessage', messageHook);
        await ChatMessage.deleteDocuments(messageIds.splice(0).filter(id => game.messages.has(id)));
        // Deleting the actors of all tests at once takes longer than a hook may.
        await Actor.deleteDocuments(factory.actors.splice(0).map(actor => actor.id));
    });

    after(async () => { await factory.destroy(); });

    /** Change a world setting for the duration of one action. */
    const withSetting = async (key: string, value: boolean, action: () => Promise<void>) => {
        const before = game.settings.get(SYSTEM_NAME, key as any);
        await game.settings.set(SYSTEM_NAME, key as any, value as any);
        try {
            await action();
        } finally {
            await game.settings.set(SYSTEM_NAME, key as any, before as any);
        }
    };

    /** Put an actor into the viewed combat for the duration of one action. */
    const withCombat = async (actor: SR5Actor, initiative: number | null, action: () => Promise<void>) => {
        const combat = (await Combat.create({ scene: null, combatants: [{ actorId: actor.id, initiative }] } as any)) as unknown as Combat;
        Object.defineProperty(game, 'combat', { get: () => combat, configurable: true });
        try {
            await action();
        } finally {
            delete (game as any).combat;
            await combat.delete();
        }
    };

    /** Results stored by hooks or the storage arrive after the test itself is done. */
    const until = async (condition: () => boolean) => {
        for (let i = 0; i < 40 && !condition(); i++)
            await new Promise(resolve => setTimeout(resolve, 25));
    };

    const createActor = async (system: Record<string, any> = {}) => factory.createActor({
        type: 'character',
        system: foundry.utils.mergeObject({ attributes: { edge: { base: 3, uses: 3 } } }, system) as any,
    });

    const edgeLeft = (actor: SR5Actor) => actor.getEdge().uses;

    /** Restore a test from the chat message it was saved to. */
    const restore = async <T extends SuccessTest<any>>(test: T): Promise<T> => {
        const { id } = foundry.utils.parseUuid(test.data.messageUuid!)!;
        return await TestCreator.fromMessage(id) as unknown as T;
    };

    const execute = async <T extends SuccessTest<any>>(test: T, ...showing: number[]) => {
        faces = showing;
        await test.execute();
        return test;
    };
    const secondChance = async <T extends SuccessTest<any>>(test: T, ...showing: number[]) => {
        const restored = await restore(test);
        faces = showing;
        await restored.executeWithSecondChance();
        return restored;
    };
    const pushTheLimit = async <T extends SuccessTest<any>>(test: T, ...showing: number[]) => {
        const restored = await restore(test);
        faces = showing;
        await restored.executeWithPushTheLimit();
        return restored;
    };

    const testData = (pool: number, data: object = {}): any => {
        const prepared = TestCreator._minimalTestData();
        prepared.pool.base = pool;
        return Object.assign(prepared, data);
    };
    const createTest = (actor: SR5Actor, pool: number) =>
        new SuccessTest(testData(pool), { actor }, chat);

    const damage = (value: number) => DataDefaults.createData('damage', { base: value, value });

    describe('damage of a restored test', () => {
        /** A Force 6 indirect spell cast with 3 hits, as its message stores it. */
        const castIndirectSpell = async () => {
            const caster = await createActor({ attributes: { magic: { base: 6 } } });
            const [spell] = await caster.createEmbeddedDocuments('Item', [{
                type: 'spell', name: 'Fireball',
                system: {
                    category: 'combat', type: 'physical', combat: { type: 'indirect' },
                    action: { test: 'SpellCastingTest', attribute: 'magic', opposed: { test: 'CombatSpellDefenseTest' } },
                },
            }] as any) as SR5Item<'spell'>[];

            const cast = await TestCreator.fromItem(spell, caster, chat) as SpellCastingTest;
            await cast._prepareExecution();
            cast.data.force = 6;
            cast.prepareBaseValues();
            cast.calculateBaseValues();
            faces = [5, 5, 5];
            cast.createRoll();
            await cast.evaluate();
            return JSON.parse(JSON.stringify(cast.data));
        };
        const defend = async (cls: typeof CombatSpellDefenseTest | typeof PhysicalDefenseTest, defender: SR5Actor) => {
            const data = await cls._getOpposedActionTestData(await castIndirectSpell(), defender, 'messageId');
            return execute(new cls(data as any, { source: defender }, chat) as PhysicalDefenseTest);
        };
        const createToken = async (actor: SR5Actor) => {
            const scene = await factory.createScene({});
            const source = await actor.getTokenDocument({ x: 0, y: 0, actorLink: false } as any);
            const [token] = await scene.createEmbeddedDocuments('Token', [source.toObject()] as any);
            return token as TokenDocument;
        };

        for (const cls of [CombatSpellDefenseTest, PhysicalDefenseTest]) {
            it(`keeps the Force of an indirect spell when Edge is used on a ${cls.name}`, async () => {
                const defender = await createActor({ attributes: { reaction: { base: 3 }, intuition: { base: 3 } } });
                for (const useEdge of [secondChance, pushTheLimit]) {
                    const defense = await defend(cls, defender);
                    assert.strictEqual(defense.data.incomingDamage.value, 6);
                    assert.strictEqual(defense.data.incomingDamage.ap.value, -6);

                    const rerolled = await useEdge(defense, 5);
                    assert.strictEqual(rerolled.hits.value, 1);
                    assert.strictEqual(rerolled.data.incomingDamage.value, 6);
                    assert.strictEqual(rerolled.data.incomingDamage.ap.value, -6);
                    // Two net hits of the caster are left.
                    assert.strictEqual(rerolled.data.modifiedDamage.value, 8);
                }
            });
        }

        it('keeps the Force of an indirect spell for the actor of an unlinked token', async () => {
            const token = await createToken(await createActor({ attributes: { reaction: { base: 3 }, intuition: { base: 3 } } }));
            const defense = await defend(CombatSpellDefenseTest, token.actor as SR5Actor);
            const rerolled = await secondChance(defense, 5);

            assert.strictEqual(rerolled.actor?.uuid, token.actor!.uuid);
            assert.strictEqual(rerolled.data.incomingDamage.value, 6);
            assert.strictEqual(edgeLeft(token.actor as SR5Actor), 2);
        });

        it('keeps incoming drain entered by hand', async () => {
            const against = { type: 'SpellCastingTest', drainDamage: damage(6) };
            const drain = new DrainTest(testData(10, { against }), { actor: await createActor() }, chat);
            assert.strictEqual(drain.data.incomingDrain.value, 6);
            drain.data.incomingDrain.base = 8;
            await execute(drain, 5, 5, 5);
            assert.strictEqual(drain.data.modifiedDrain.value, 5);

            const rerolled = await secondChance(drain, 5);
            assert.strictEqual(rerolled.data.incomingDrain.value, 8);
            assert.strictEqual(rerolled.data.modifiedDrain.value, 4);
        });

        it('keeps incoming fade entered by hand', async () => {
            const against = { type: 'ComplexFormTest', fadeDamage: damage(6) };
            const fade = new FadeTest(testData(10, { against }), { actor: await createActor() }, chat);
            fade.data.incomingFade.base = 8;
            await execute(fade, 5, 5, 5);
            assert.strictEqual(fade.data.modifiedFade.value, 5);

            const rerolled = await secondChance(fade, 5);
            assert.strictEqual(rerolled.data.incomingFade.value, 8);
            assert.strictEqual(rerolled.data.modifiedFade.value, 4);
        });

        it('keeps incoming damage of a resist test entered by hand', async () => {
            const following = { modifiedDamage: damage(6) };
            // The damage before the defense isn't the damage to resist.
            const data = testData(10, { following, incomingDamage: damage(4) });
            const resist = new PhysicalResistTest(data, { actor: await createActor() }, chat);
            assert.strictEqual(resist.data.incomingDamage.value, 6);
            resist.data.incomingDamage.base = 8;
            await execute(resist, 5, 5, 5);
            assert.strictEqual(resist.data.modifiedDamage.value, 5);

            const rerolled = await secondChance(resist, 5);
            assert.strictEqual(rerolled.data.incomingDamage.value, 8);
            assert.strictEqual(rerolled.data.modifiedDamage.value, 4);
        });
    });

    describe('natural recovery', () => {
        it('heals only the new hits of Second Chance', async () => {
            const actor = await createActor({ track: { stun: { value: 6 } } });
            const recovery = await execute(new NaturalRecoveryStunTest(testData(12), { actor }, chat), 5, 5);
            assert.strictEqual(actor.getStunTrack()?.value, 4);

            await secondChance(recovery, 5);
            assert.strictEqual(actor.getStunTrack()?.value, 3);
        });

        it('heals only the new hits of Push the Limit', async () => {
            const actor = await createActor({ track: { physical: { value: 6 } } });
            const recovery = await execute(new NaturalRecoveryPhysicalTest(testData(12), { actor }, chat), 5, 5);
            assert.strictEqual(actor.getPhysicalTrack()?.value, 4);

            await pushTheLimit(recovery, 5);
            assert.strictEqual(actor.getPhysicalTrack()?.value, 3);
        });
    });

    describe('Overwatch Score', () => {
        it('rises only by the new hits of a Matrix defense', async () => {
            const hacker = await createActor();
            const against = testData(5, {
                type: 'SuccessTest', categories: ['matrix'], sourceActorUuid: hacker.uuid,
                action: DataDefaults.createData('action_roll', { limit: { attribute: 'sleaze' } } as any),
            });
            const defense = new OpposedTest(testData(10, { against }), { actor: await createActor() }, chat);

            await execute(defense, 5, 5, 5);
            await until(() => hacker.getOverwatchScore() !== 0);
            assert.strictEqual(hacker.getOverwatchScore(), 3);

            await secondChance(defense, 5, 5);
            await until(() => hacker.getOverwatchScore() !== 3);
            assert.strictEqual(hacker.getOverwatchScore(), 5);

            await hacker.setOverwatchScore(0);
        });
    });

    describe('consecutive defenses', () => {
        for (const cls of [PhysicalDefenseTest, CombatSpellDefenseTest]) {
            it(`counts a rerolled ${cls.name} once`, async () => {
                const [spell] = await (await createActor()).createEmbeddedDocuments('Item', [{
                    type: 'spell', name: 'Fireball', system: { category: 'combat', type: 'physical', combat: { type: 'indirect' } },
                }] as any) as SR5Item<'spell'>[];
                const defender = await createActor();
                const penalty = () => (defender.system.modifiers as any).multi_defense;

                await withSetting(FLAGS.AutomateMultiDefenseModifier, true, () => withCombat(defender, 10, async () => {
                    const data = { against: testData(5, { sourceItemUuid: spell.uuid, force: 1 }), sourceItemUuid: spell.uuid };
                    const defend = () => new cls(testData(10, foundry.utils.deepClone(data)), { source: defender, actor: defender }, chat) as PhysicalDefenseTest;

                    const defense = await execute(defend());
                    await until(() => penalty() !== 0);
                    assert.strictEqual(penalty(), -1);

                    await secondChance(defense);
                    await new Promise(resolve => setTimeout(resolve, 100));
                    assert.strictEqual(penalty(), -1);

                    await execute(defend());
                    await until(() => penalty() !== -1);
                    assert.strictEqual(penalty(), -2);
                }));
            });
        }
    });

    describe('one point of Edge per roll', () => {
        for (const [name, useEdge] of [['Second Chance', secondChance], ['Push the Limit', pushTheLimit]] as const) {
            it(`is refused on the result of ${name}`, async () => {
                const actor = await createActor();
                const rerolled = await useEdge(await execute(createTest(actor, 5)));
                assert.lengthOf(rerolled.rolls, 2);
                assert.strictEqual(edgeLeft(actor), 2);

                for (const again of [await secondChance(rerolled), await pushTheLimit(rerolled)])
                    assert.lengthOf(again.rolls, 2);
                assert.strictEqual(edgeLeft(actor), 2);
            });
        }

        it('is refused on the message Edge was already used on', async () => {
            const actor = await createActor();
            const test = await execute(createTest(actor, 5));
            const fromMessage = async () => (await TestCreator.fromMessage(messageIds[0]))!;

            await (await fromMessage()).executeWithSecondChance();
            assert.strictEqual(edgeLeft(actor), 2);
            assert.lengthOf(messageIds, 2);

            await (await fromMessage()).executeWithSecondChance();
            await (await fromMessage()).executeWithPushTheLimit();
            assert.strictEqual(edgeLeft(actor), 2);
            assert.lengthOf(messageIds, 2);
            // The message still shows its own result.
            assert.lengthOf((await fromMessage()).rolls, 1);
            assert.strictEqual((await fromMessage()).data.messageUuid, test.data.messageUuid);
        });

        it('is refused on a rerolled test saved without a record of its Edge use', async () => {
            const actor = await createActor();
            const rerolled = await secondChance(await execute(createTest(actor, 5)));
            rerolled.data.edgeSpent = false;
            await rerolled.saveToMessage();

            await pushTheLimit(rerolled);
            assert.strictEqual(edgeLeft(actor), 2);
        });

        it('is available again on the next roll of an extended test', async () => {
            const actor = await createActor();
            const first = createTest(actor, 5);
            first.data.extendedInterval = { value: 1, unit: 'hours' };
            // Marks the roll as part of a record, so it doesn't register one of its own.
            first.data.extendedManagedId = 'quenchNoRecord00';
            const rerolled = await secondChance(await execute(first));

            const next = (await (await restore(rerolled)).executeAsExtended())!;
            assert.lengthOf(next.rolls, 1);
            await secondChance(next);
            assert.strictEqual(edgeLeft(actor), 1);
        });
    });

    it('refuses Second Chance without dice to reroll and keeps the Edge', async () => {
        const actor = await createActor();
        const rerolled = await secondChance(await execute(createTest(actor, 2), 5, 6));

        assert.lengthOf(rerolled.rolls, 1);
        assert.strictEqual(edgeLeft(actor), 3);
    });

    it('refuses Push the Limit after buying hits and keeps the Edge', async () => {
        const actor = await createActor();
        const test = createTest(actor, 8);
        test.data.buyHits = true;
        const pushed = await pushTheLimit(await execute(test));

        assert.strictEqual(pushed.hits.value, 2);
        assert.lengthOf(pushed.rolls, 1);
        assert.strictEqual(edgeLeft(actor), 3);
    });

    describe('glitches with Second Chance', () => {
        it('counts only the dice showing', async () => {
            const actor = await createActor();
            // SR5#45: a glitch needs more than half of the dice rolled to show a one.
            const glitched = await secondChance(await execute(createTest(actor, 10)), 1, 1, 1, 1, 1, 1);
            assert.strictEqual(glitched.glitches.value, 6);
            assert.isTrue(glitched.glitched);

            const fine = await secondChance(await execute(createTest(actor, 10), 1, 1, 1, 1, 1), 1, 1, 1, 1, 1);
            assert.strictEqual(fine.glitches.value, 5);
            assert.isFalse(fine.glitched);
        });

        it('keeps the dice pool of the test', async () => {
            const rerolled = await secondChance(await execute(createTest(await createActor(), 10), 5, 5));

            assert.strictEqual(rerolled.pool.value, 10);
            assert.strictEqual(rerolled.rolls[1].pool, 8);
        });

        it('is allowed on a glitch, which stays', async () => {
            const actor = await createActor();
            const test = await execute(createTest(actor, 10), 1, 1, 1, 1, 1, 1, 5);
            assert.isTrue(test.glitched);
            assert.isFalse(test.criticalGlitched);

            const rerolled = await secondChance(test, 5, 5, 5, 5, 5, 5, 5, 5, 5);
            assert.strictEqual(rerolled.hits.value, 10);
            assert.strictEqual(edgeLeft(actor), 2);
            for (const result of [rerolled, await restore(rerolled)]) {
                assert.isTrue(result.glitched);
                assert.isFalse(result.criticalGlitched);
            }
        });

        it('is allowed on a critical glitch, which stays critical', async () => {
            const test = await execute(createTest(await createActor(), 5), 1, 1, 1);
            assert.isTrue(test.criticalGlitched);

            const rerolled = await secondChance(test, 5, 5, 5, 5, 5);
            assert.strictEqual(rerolled.hits.value, 5);
            for (const result of [rerolled, await restore(rerolled)])
                assert.isTrue(result.criticalGlitched);
        });

        it('leaves the glitch behind on the next roll of an extended test', async () => {
            const first = createTest(await createActor(), 5);
            first.data.extendedInterval = { value: 1, unit: 'hours' };
            first.data.extendedManagedId = 'quenchNoRecord00';
            const rerolled = await secondChance(await execute(first, 1, 1, 1));

            const next = (await (await restore(rerolled)).executeAsExtended())!;
            assert.isFalse(next.glitched);
        });
    });

    describe('ammunition of a rerolled attack', () => {
        const createWeapon = async (actor: SR5Actor, system: object) => {
            const [weapon] = await actor.createEmbeddedDocuments('Item', [{ type: 'weapon', name: 'Weapon', system }] as any);
            return weapon as SR5Item<'weapon'>;
        };

        it('is not used again by a melee attack', async () => {
            const actor = await createActor();
            const weapon = await createWeapon(actor, {
                category: 'melee', action: { test: 'MeleeAttackTest' }, ammo: { current: { value: 2, max: 2 } },
            });
            const attack = await execute(await TestCreator.fromItem(weapon, actor, chat) as MeleeAttackTest);
            assert.strictEqual(weapon.system.ammo.current.value, 1);

            await pushTheLimit(attack);
            assert.strictEqual(weapon.system.ammo.current.value, 1);
            assert.strictEqual(edgeLeft(actor), 2);
        });

        it('is not needed to reroll the last charge of a melee weapon', async () => {
            const actor = await createActor();
            const weapon = await createWeapon(actor, {
                category: 'melee', action: { test: 'MeleeAttackTest' }, ammo: { current: { value: 1, max: 1 } },
            });
            await withSetting(FLAGS.MustHaveRessourcesOnTest, true, async () => {
                const attack = await execute(await TestCreator.fromItem(weapon, actor, chat) as MeleeAttackTest);
                assert.strictEqual(weapon.system.ammo.current.value, 0);

                const rerolled = await pushTheLimit(attack, 5);
                assert.strictEqual(rerolled.hits.value, 1);
                assert.strictEqual(edgeLeft(actor), 2);
            });
        });

        it('does not replace the Edge needed to reroll', async () => {
            const actor = await createActor({ attributes: { edge: { uses: 1 } } });
            const attacks = [
                await createWeapon(actor, { category: 'melee', action: { test: 'MeleeAttackTest' } }),
                await createWeapon(actor, {
                    category: 'range', action: { test: 'RangedAttackTest' },
                    range: { modes: { single_shot: true } }, ammo: { current: { value: 5, max: 5 } },
                }),
            ];
            await withSetting(FLAGS.MustHaveRessourcesOnTest, true, async () => {
                for (const weapon of attacks) {
                    await actor.update({ system: { attributes: { edge: { uses: 1 } } } });
                    const attack = await execute((await TestCreator.fromItem(weapon, actor, chat))!);
                    await actor.update({ system: { attributes: { edge: { uses: 0 } } } });

                    const rerolled = await pushTheLimit(attack, 5);
                    assert.strictEqual(rerolled.hits.value, 0, weapon.system.category);
                }
            });
        });

        it('is not used again by a ranged attack, which keeps its fire mode', async () => {
            const actor = await createActor();
            const weapon = await createWeapon(actor, {
                category: 'range', action: { test: 'RangedAttackTest', opposed: { test: 'PhysicalDefenseTest' } },
                range: { modes: { full_auto: true } }, ammo: { current: { value: 30, max: 30 } },
            });
            const suppression = SR5.fireModes.find(mode => mode.suppression)!;
            await weapon.setLastFireMode(suppression);

            const attack = await execute(await TestCreator.fromItem(weapon, actor, chat) as RangedAttackTest);
            assert.strictEqual(attack.data.fireMode.label, suppression.label);
            assert.strictEqual(weapon.system.ammo.current.value, 30 - suppression.value);

            // The weapon being fired in another mode doesn't change what happened.
            await weapon.setLastFireMode(SR5.fireModes[0]);
            const rerolled = await pushTheLimit(attack);
            assert.strictEqual(rerolled.data.fireMode.label, suppression.label);
            assert.strictEqual(rerolled._opposedTestClass?.name, 'SuppressionDefenseTest');
            assert.strictEqual(weapon.system.ammo.current.value, 30 - suppression.value);
        });
    });

    describe('cost of an active defense', () => {
        const defend = (actor: SR5Actor, data: object = {}) =>
            new PhysicalDefenseTest(testData(5, { against: testData(5), iniMod: -5, ...data }), { source: actor, actor }, chat);

        it('is refused with an Initiative Score of 0', async () => {
            const actor = await createActor();
            await withCombat(actor, 0, async () => { assert.isFalse(defend(actor).canConsumeDocumentResources()); });
            await withCombat(actor, 5, async () => { assert.isTrue(defend(actor).canConsumeDocumentResources()); });
        });

        it('does not replace the Edge needed before initiative is rolled', async () => {
            const actor = await createActor({ attributes: { edge: { uses: 0 } } });
            await withCombat(actor, null, async () => {
                assert.isTrue(defend(actor).canConsumeDocumentResources());
                assert.isFalse(defend(actor, { pushTheLimit: true }).canConsumeDocumentResources());
            });
        });

        it('is not asked again when the defense is rerolled', async () => {
            const actor = await createActor();
            for (const initiative of [0, 3]) {
                await withCombat(actor, initiative, async () => {
                    assert.isTrue(defend(actor, { evaluated: true, secondChance: true }).canConsumeDocumentResources());
                });
            }
            await actor.update({ system: { attributes: { edge: { uses: 0 } } } });
            await withCombat(actor, 0, async () => {
                assert.isFalse(defend(actor, { evaluated: true, secondChance: true }).canConsumeDocumentResources());
            });
        });
    });
    describe('effects on the target', () => {
        const name = 'Targeted Effect';

        const createItem = async (actor: SR5Actor) => {
            const [item] = await actor.createEmbeddedDocuments('Item', [{ type: 'action', name: 'Test Action' }]);
            await item.createEmbeddedDocuments('ActiveEffect', [{
                name,
                system: {
                    targets: [{ id: 't', applyTo: 'targeted_actor' }],
                    changes: [{ key: 'system.attributes.body', value: '@data.values.hits.value', type: 'add', target: 't' }],
                },
            }] as any);
            return item as SR5Item;
        };
        const applied = (actor: SR5Actor) => actor.effects.filter(effect => effect.name === name) as SR5ActiveEffect[];
        const values = (actor: SR5Actor) => applied(actor).map(effect => Number(effect.system.changes[0].value));

        /** A defense against an item with an effect on its target, which needs three hits to succeed. */
        const defend = async (...showing: number[]) => {
            const attacker = await createActor();
            return defendAgainst(attacker, await createItem(attacker), ...showing);
        };
        const defendAgainst = async (attacker: SR5Actor, item: SR5Item, ...showing: number[]) => {
            const defender = await createActor();
            const data = testData(10, {
                against: testData(5, { type: 'SuccessTest', sourceItemUuid: item.uuid, sourceActorUuid: attacker.uuid }),
                sourceItemUuid: item.uuid, sourceActorUuid: defender.uuid,
            });
            data.threshold.base = 3;
            const defense = await execute(new OpposedTest(data, { actor: defender, item }, chat), ...showing);
            return { defender, defense };
        };

        it('are replaced when the defense still fails', async () => {
            const { defender, defense } = await defend(5);
            assert.deepEqual(values(defender), [1]);

            await secondChance(defense, 5);
            assert.deepEqual(values(defender), [2]);
        });

        it('are removed when the defense now succeeds', async () => {
            const { defender, defense } = await defend(5);
            await secondChance(defense, 5, 5);
            assert.lengthOf(applied(defender), 0);
        });

        it('leave those of another test alone', async () => {
            const { defender, defense } = await defend(5);
            await defender.createEmbeddedDocuments('ActiveEffect', [{ name, system: { appliedByTest: true } }] as any);
            await secondChance(defense, 5, 5);
            assert.lengthOf(applied(defender), 1);
        });

        it('do not come back after being removed by hand', async () => {
            const { defender, defense } = await defend(5);
            await applied(defender)[0].delete();
            await secondChance(defense, 5);
            assert.lengthOf(applied(defender), 0);
        });

        it('of an unopposed test are replaced', async () => {
            const actor = await createActor();
            const target = await createActor();
            const item = await createItem(actor);
            const data = testData(10, { sourceItemUuid: item.uuid, sourceActorUuid: actor.uuid, targetUuids: [target.uuid] });
            const test = new SuccessTest(data, { actor, item }, chat);
            // Targets are tokens, all that's used of them here is their actor.
            const targets = [{ actor: target }] as any;
            test.targets = targets;
            await execute(test, 5);
            assert.deepEqual(values(target), [1]);

            const restored = await restore(test);
            restored.targets = targets;
            faces = [5];
            await restored.executeWithSecondChance();
            assert.deepEqual(values(target), [2]);
        });

        describe('of a player', () => {
            /** Use Edge as a player and deliver what that sent to the GM. */
            const secondChanceAsPlayer = async (test: OpposedTest, ...showing: number[]) => {
                const sent: any[] = [];
                const emitForGM = SocketMessage.emitForGM;
                SocketMessage.emitForGM = (type, data) => { sent.push(JSON.parse(JSON.stringify({ type, data }))); };
                game.user.hasRole = (role: any) =>
                    (typeof role === 'string' ? CONST.USER_ROLES[role] : role) <= CONST.USER_ROLES.PLAYER;
                try {
                    await secondChance(test, ...showing);
                } finally {
                    delete (game.user as any).hasRole;
                    SocketMessage.emitForGM = emitForGM;
                }
                const messages = sent.filter(message => message.type === FLAGS.CreateTargetedEffects);
                for (const message of messages) await SuccessTestEffectsFlow._handleCreateTargetedEffectsSocketMessage(message);
                return messages;
            };

            it('are replaced by the GM', async () => {
                const { defender, defense } = await defend(5);
                await secondChanceAsPlayer(defense, 5);
                assert.deepEqual(values(defender), [2]);
            });

            it('need no GM when there are none to remove', async () => {
                const attacker = await createActor();
                const [item] = await attacker.createEmbeddedDocuments('Item', [{ type: 'action', name: 'Test Action' }]);
                const { defense } = await defendAgainst(attacker, item as SR5Item, 5);
                assert.lengthOf(await secondChanceAsPlayer(defense, 5, 5), 0);
            });

            it('are removed by the GM', async () => {
                const { defender, defense } = await defend(5);
                await secondChanceAsPlayer(defense, 5, 5);
                assert.lengthOf(applied(defender), 0);
            });
        });
    });

    describe('a summoned spirit, compiled sprite or preparation', () => {
        const packName = 'sr5-edge-reroll-test';
        const deletePack = async () => { await game.packs.get(`world.${packName}`)?.deleteCompendium(); };

        const scenarios = [
            {
                cls: OpposedSummonSpiritTest, type: 'spirit', against: 'SummonSpiritTest', rating: 'force',
                prepared: 'preparedSpiritUuid', created: 'summonedSpiritUuid',
            },
            {
                cls: OpposedCompileSpriteTest, type: 'sprite', against: 'CompileSpriteTest', rating: 'level',
                prepared: 'preparedSpriteUuid', created: 'compiledSpriteUuid',
            },
        ] as const;

        const createdIds: string[] = [];
        const existing = () => createdIds.filter(id => game.actors.has(id));
        let actorHook = 0;

        beforeEach(async () => {
            createdIds.length = 0;
            actorHook = Hooks.on('createActor', (actor: SR5Actor) => { if (!actor.pack) createdIds.push(actor.id!); });
            await deletePack();
        });

        afterEach(async () => {
            Hooks.off('createActor', actorHook);
            await Actor.deleteDocuments(existing().filter(id => !factory.actors.some(actor => actor.id === id)));
            await deletePack();
        });

        for (const { cls, type, against, rating, prepared, created } of scenarios) {
            /** A summoner's four hits against one hit of what is summoned from a compendium. */
            const conjure = async () => {
                const pack = await foundry.documents.collections.CompendiumCollection.createCompendium({
                    type: 'Actor', name: packName, label: 'Edge reroll test',
                } as any) as any;
                const source = await SR5Actor.create({
                    name: 'Quench conjured', type, system: { attributes: { edge: { base: 3, uses: 3 } } },
                } as any, { pack: pack.collection }) as SR5Actor;
                const summoner = await createActor();
                createdIds.length = 0;

                const summon = testData(10, { type: against, sourceActorUuid: summoner.uuid, [rating]: 6, [prepared]: source.uuid });
                summon.values.hits = DataDefaults.createData('value_field', { base: 4, value: 4 });
                summon.values.netHits = DataDefaults.createData('value_field', { base: 4, value: 4 });
                const data = testData(0, { against: summon });
                data.threshold.base = 4;
                const test = await execute(new cls(data, { source: summoner }, chat) as any, 5) as any;

                assert.lengthOf(existing(), 1);
                const conjured = game.actors.get(existing()[0]) as SR5Actor;
                assert.strictEqual(test.data[created], conjured.uuid);
                await conjured.update({ system: { attributes: { edge: { base: 3, uses: 3 } } } } as any);
                return { test, conjured, source };
            };

            it(`${cls.name} doesn't create a second actor`, async () => {
                const { test, conjured, source } = await conjure();

                const rerolled = await secondChance(test, 5) as any;
                assert.strictEqual(rerolled.hits.value, 2);
                assert.deepEqual(existing(), [conjured.id]);
                assert.strictEqual(rerolled.data[created], conjured.uuid);
                if (type === 'spirit') assert.strictEqual((conjured.system as any).services, 2);
                assert.strictEqual(edgeLeft(conjured), 2);
                assert.strictEqual(edgeLeft(await fromUuid(source.uuid) as SR5Actor), 3);
            });

            it(`${cls.name} removes the actor when it now resists`, async () => {
                const { test } = await conjure();

                const rerolled = await secondChance(test, 5, 5, 5) as any;
                assert.isTrue(rerolled.success);
                assert.lengthOf(existing(), 0);

                // Its card is still shown, without the removed actor.
                assert.notStrictEqual(rerolled.data.messageUuid, test.data.messageUuid);
                const restored = await restore(rerolled);
                assert.isTrue(restored.success);
                assert.strictEqual(restored.data[created], '');
                assert.isUndefined(restored.actor);
            });
        }

        it('OpposedPreparationForceTest replaces the preparation', async () => {
            const alchemist = await createActor({ attributes: { magic: { base: 6 } } });
            const [spell] = await alchemist.createEmbeddedDocuments('Item', [{ type: 'spell', name: 'Fireball', system: { category: 'combat' } }] as any);
            const creation = testData(10, {
                type: 'PreparationCreationTest', sourceActorUuid: alchemist.uuid, sourceItemUuid: spell.uuid, force: 6,
            });
            creation.values.hits = DataDefaults.createData('value_field', { base: 4, value: 4 });
            const data = testData(0, { against: creation, sourceUuid: alchemist.uuid });
            data.threshold.base = 4;
            const preparations = () => alchemist.items.filter(item => item.type === 'preparation').map(item => (item.system as any).potency.value);

            const test = await execute(new OpposedPreparationForceTest(data, { source: alchemist }, chat) as any, 5) as any;
            assert.deepEqual(preparations(), [3]);

            await secondChance(test, 5);
            assert.deepEqual(preparations(), [2]);
        });
    });
};
