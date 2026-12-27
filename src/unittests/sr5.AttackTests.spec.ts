import { SR5 } from '../module/config';
import { SR5TestFactory } from './utils';
import { SR5Actor } from '../module/actor/SR5Actor';
import { SR5Item } from '../module/item/SR5Item';
import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { CombatRules } from '../module/rules/CombatRules';
import { DataDefaults } from '../module/data/DataDefaults';
import { FLAGS, SYSTEM_NAME } from '../module/constants';
import { FireModeRules } from '../module/rules/FireModeRules';
import { TestCreator } from '../module/tests/TestCreator';
import { MatrixDefenseTest } from '../module/tests/MatrixDefenseTest';
import { OpposedTest } from '../module/tests/OpposedTest';
import { PhysicalDefenseTest } from '../module/tests/PhysicalDefenseTest';
import { SuppressionDefenseTest } from '../module/tests/SuppressionDefenseTest';
import { MeleeAttackTest } from '../module/tests/MeleeAttackTest';
import { RangedAttackTest } from '../module/tests/RangedAttackTest';
import { ThrownAttackTest } from '../module/tests/ThrownAttackTest';
import { SuccessTestData } from '../module/tests/SuccessTest';
import { DamageType, DamageTypeType } from 'src/module/types/item/Action';
type DamageElementType = DamageType['element']['base'];

export const shadowrunAttackTesting = (context: QuenchBatchContext) => {
    const factory = new SR5TestFactory();
    const { describe, it, before, after, afterEach } = context;
    const assert: Chai.AssertStatic = context.assert;

    after(async () => { await factory.destroy(); });

    const silent = { showDialog: false, showMessage: false };

    const createDefender = async () => factory.createActor({
        type: 'character',
        system: {
            attributes: {
                reaction: { base: 2 }, intuition: { base: 3 }, willpower: { base: 4 }, logic: { base: 6 }, edge: { base: 5 },
            },
        },
    });

    const prepareAttack = async (item: SR5Item, attacker: SR5Actor) => {
        const attack = await TestCreator.fromItem(item, attacker, silent);
        if (!attack) throw new Error('Failed to create the attack test');
        await attack._prepareExecution();
        return attack;
    };

    interface DefenseTestClass<T> {
        new (...args: any[]): T;
        _getOpposedActionTestData: typeof OpposedTest._getOpposedActionTestData;
    }

    const prepareDefense = async <T extends { _prepareExecution: () => Promise<void> }>(
        cls: DefenseTestClass<T>, againstData: SuccessTestData, defender: SR5Actor
    ): Promise<T> => {
        const data = await cls._getOpposedActionTestData(againstData, defender, '');
        if (!data) throw new Error('Failed to create the defense test data');
        const defense = new cls(data, { actor: defender, source: defender }, silent);
        await defense._prepareExecution();
        return defense;
    };

    describe('Configured defense', () => {
        afterEach(async () => { await factory.destroy(); });

        const attributePool = (actor: SR5Actor, ...names: string[]) =>
            names.reduce((pool, name) => pool + actor.getAttribute(name)!.value, 0);

        const attackWith = async (opposed: object) => {
            const attacker = await factory.createActor({ type: 'character' });
            const action = await factory.createItem({
                type: 'action', system: { action: { test: 'SuccessTest', attribute: 'body', opposed } },
            });
            return prepareAttack(action, attacker);
        };

        for (const cls of [MatrixDefenseTest, PhysicalDefenseTest]) {
            it(`${cls.name} rolls the attributes configured on the action`, async () => {
                const defender = await createDefender();
                const attack = await attackWith({ test: cls.name, attribute: 'willpower', attribute2: 'logic' });
                const defense = await prepareDefense<OpposedTest<any>>(cls, attack.data, defender);

                assert.strictEqual(defense.pool.value, attributePool(defender, 'willpower', 'logic'));
            });
        }

        it('falls back to the default of the test when nothing is configured', async () => {
            const defender = await createDefender();
            const attack = await attackWith({ test: 'PhysicalDefenseTest' });
            const defense = await prepareDefense(PhysicalDefenseTest, attack.data, defender);

            assert.strictEqual(defense.pool.value, attributePool(defender, 'reaction', 'intuition'));
        });

        it('defends against suppressive fire with Reaction + Edge whatever the weapon configures', async () => {
            const defender = await createDefender();
            const attack = await attackWith({ test: 'PhysicalDefenseTest', attribute: 'willpower', attribute2: 'logic' });
            const defense = await prepareDefense(SuppressionDefenseTest, attack.data, defender);

            // SR5 p. 179
            assert.strictEqual(defense.pool.value, attributePool(defender, 'reaction', 'edge'));
        });

        it('defends against an indirect combat spell with Reaction + Intuition after it was a direct one', async () => {
            const caster = await factory.createActor({ type: 'character', system: { special: 'magic', attributes: { magic: { base: 4 } } } });
            const defender = await createDefender();
            const [spell] = await caster.createEmbeddedDocuments('Item', [{
                type: 'spell', name: 'Former Direct Spell',
                system: {
                    category: 'combat', type: 'physical', combat: { type: 'indirect' },
                    action: { opposed: { attribute: 'willpower' } },
                },
            }]);

            const attack = await prepareAttack(spell, caster);
            const defense = await prepareDefense(PhysicalDefenseTest, attack.data, defender);

            // SR5 p. 283
            assert.strictEqual(attack.data.opposed.attribute, 'willpower');
            assert.strictEqual(defense.pool.value, attributePool(defender, 'reaction', 'intuition'));
        });

        it('gives each IC attack its defense', async () => {
            const defenses = {
                // SR5 p. 248-249
                'Acid': ['willpower', 'firewall'],
                'Binder': ['willpower', 'data_processing'],
                'Black': ['intuition', 'firewall'],
                'Blaster': ['logic', 'firewall'],
                'Crash': ['intuition', 'firewall'],
                'Jammer': ['willpower', 'attack'],
                'Killer': ['intuition', 'firewall'],
                'Marker': ['willpower', 'sleaze'],
                'Probe': ['intuition', 'firewall'],
                'Scramble': ['willpower', 'firewall'],
                'Tar Baby': ['logic', 'firewall'],
                'Track': ['willpower', 'sleaze'],
                // DT p. 76
                'Shocker': ['intuition', 'firewall'],
                // KC p. 67-68
                'Blue Goo': ['logic', 'firewall'],
                'Flicker': ['logic', 'firewall'],
                'Sleuther': ['logic', 'firewall'],
            };

            const pack = game.packs.get('shadowrun5e.sr5e-ic-actions');
            const actions = await pack!.getDocuments() as SR5Item<'action'>[];

            for (const [name, [attribute, attribute2]] of Object.entries(defenses)) {
                const opposed = actions.find(action => action.name === name)?.system.action.opposed;
                assert.deepEqual(
                    [opposed?.test, opposed?.attribute, opposed?.attribute2],
                    ['MatrixDefenseTest', attribute, attribute2], name
                );
            }
        });
    });

    describe('RangedAttackTest', () => {
        it('exposes blast templates for equipped explosive ammo', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const [weapon] = await actor.createEmbeddedDocuments('Item', [{
                type: 'weapon',
                name: 'Explosive Ammo Weapon',
                system: { category: 'range' },
            }]);
            const ammo = await factory.createItem({
                type: 'ammo',
                system: {
                    technology: { equipped: true },
                    blast: { radius: 4, dropoff: 1 },
                },
            });

            await (weapon as SR5Item<'weapon'>).createNestedItem(ammo.toObject());
            const test = await TestCreator.fromItem(weapon, actor, {
                showDialog: false,
                showMessage: false,
            });

            assert.instanceOf(test, RangedAttackTest);
            const rangedTest = test;
            assert.isTrue(rangedTest.canPlaceBlastTemplate);
            assert.deepEqual(rangedTest.blastTemplateFlow.blastData, { radius: 4, dropoff: 1 });
        });
    });

    describe('Fire Mode Rules', () => {
        it('apply defense modifier per fire mode', () => {
            // Check no modifier
            assert.strictEqual(FireModeRules.fireModeDefenseModifier({
                label: "SR5.Weapon.Mode.Full.SingleShot",
                value: 1,
                recoil: false,
                defense: 0,
                suppression: false,
                action: 'simple',
                mode: 'single_shot'
            }), 0);
            // Check positive modifiers
            assert.strictEqual(FireModeRules.fireModeDefenseModifier({
                label: "SR5.Weapon.Mode.Full.SingleShot",
                value: 1,
                recoil: false,
                defense: 3,
                suppression: false,
                action: 'simple',
                mode: 'single_shot'
            }), 3);
            // Check correct negative modifiers
            assert.strictEqual(FireModeRules.fireModeDefenseModifier({
                label: "SR5.Weapon.Mode.Full.SingleShot",
                value: 1,
                recoil: false,
                defense: -3,
                suppression: false,
                action: 'simple',
                mode: 'single_shot'
            }), -3);
        })

        it('reduce defense modifier per firemode by ammo available', () => {
            // Check with enough ammo
            assert.strictEqual(FireModeRules.fireModeDefenseModifier({
                label: "SR5.Weapon.Mode.Full.SingleShot",
                value: 3,
                recoil: false,
                defense: -3,
                suppression: false,
                action: 'simple',
                mode: 'single_shot'
            }, 3), -3);

            // Check with to little ammo
            assert.strictEqual(FireModeRules.fireModeDefenseModifier({
                label: "SR5.Weapon.Mode.Full.SingleShot",
                value: 6,
                recoil: false,
                defense: -6,
                suppression: false,
                action: 'simple',
                mode: 'single_shot'
            }, 3), -3);
        })

        it('apply attack modifier per fire mode', () => {
            // A mode without recoil, shouldn't cause recoil modifiers.
            assert.strictEqual(FireModeRules.recoilModifierAfterAttack({
                label: "SR5.Weapon.Mode.Full.BurstFireLong",
                value: 6,
                recoil: false,
                defense: -5,
                suppression: false,
                action: 'complex',
                mode: 'burst_fire',
            }, 0), 0);
            
            // No compensation should cause full recoil modifier
            assert.strictEqual(FireModeRules.recoilModifierAfterAttack({
                label: "SR5.Weapon.Mode.Full.BurstFireLong",
                value: 6,
                recoil: true,
                defense: -5,
                suppression: false,
                action: 'complex',
                mode: 'burst_fire',
            }, 0), -6);

            // recoil modifier should be reduced by compensation,
            // compensation shouldbe reduced
            assert.strictEqual(FireModeRules.recoilModifierAfterAttack({
                label: "SR5.Weapon.Mode.Full.BurstFireLong",
                value: 6,
                recoil: true,
                defense: -5,
                suppression: false,
                action: 'complex',
                mode: 'burst_fire',
            }, 3), -3);

            // handle faulty value input gracefully, don't fire. Keep compensation.
            assert.strictEqual(FireModeRules.recoilModifierAfterAttack({
                label: "SR5.Weapon.Mode.Full.BurstFireLong",
                value: -6,
                recoil: true,
                defense: -5,
                suppression: false,
                action: 'complex',
                mode: 'burst_fire',
            }, 3), 0);
        })

        it('reduce the available fire modes', () => {            
            assert.lengthOf(FireModeRules.availableFireModes({
                single_shot: true,
                semi_auto: true,
                burst_fire: true,
                full_auto: true
            }), SR5.fireModes.length);

            assert.lengthOf(FireModeRules.availableFireModes({
                single_shot: true,
                semi_auto: false,
                burst_fire: false,
                full_auto: false
            }), 1); // per default rules only one single shot mode

            assert.lengthOf(FireModeRules.availableFireModes({
                single_shot: false,
                semi_auto: true,
                burst_fire: false,
                full_auto: false
            }), 2); // per default rules only one single shot mode

            assert.lengthOf(FireModeRules.availableFireModes({
                single_shot: false,
                semi_auto: false,
                burst_fire: true,
                full_auto: false
            }), 2); // per default rules only one single shot mode

            assert.lengthOf(FireModeRules.availableFireModes({
                single_shot: false,
                semi_auto: false,
                burst_fire: false,
                full_auto: true
            }), 3); // per default rules only one single shot mode
        })

    })

    describe('PhysicalDefenseTest', () => {
        afterEach(async () => { await factory.destroy(); });

        it('includes defender reach from Active Effects in melee defense reach modifiers', async () => {
            const attacker = await factory.createActor({ type: 'character' });
            const defender = await factory.createActor({ type: 'character' });
            const [weapon] = await attacker.createEmbeddedDocuments('Item', [{
                name: 'Attack Weapon',
                type: 'weapon',
                system: {
                    category: 'melee',
                    melee: { reach: 0 },
                    action: {
                        test: 'MeleeAttackTest',
                        opposed: { test: 'PhysicalDefenseTest' },
                    },
                    technology: { equipped: true },
                },
            }]);

            await defender.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Reach Effect',
                system: { changes: [{ key: 'system.modifiers.reach', value: '1', type: 'add' }] },
            }]);

            const attackTest = await TestCreator.fromItem(weapon, attacker, { showDialog: false, showMessage: false });
            if (!attackTest) return assert.fail('Failed to create melee attack test');
            await attackTest._prepareExecution();

            const defenseData = await PhysicalDefenseTest._getOpposedActionTestData(attackTest.data, defender, '');
            if (!defenseData) return assert.fail('Failed to create physical defense test data');

            const defenseTest = new PhysicalDefenseTest(defenseData, { actor: defender, source: defender }, { showDialog: false, showMessage: false });
            await defenseTest._prepareExecution();

            const reachModifier = defenseTest.pool.changes.find(change => change.name === 'SR5.Weapon.Reach');

            assert.strictEqual(defender.system.modifiers.reach, 1);
            assert.strictEqual(defenseTest.data.defenseReach, 1);
            assert.strictEqual(reachModifier?.value, 1);
        });

        describe('active defenses', () => {
            const setSkills = async (actor: SR5Actor, skills: Record<string, number>) => {
                for (const [name, rating] of Object.entries(skills)) {
                    const skill = actor.items.find(item => item.isType('skill') && item.name === name);
                    if (skill) await skill.update({ system: { skill: { rating } } });
                    else await actor.createEmbeddedDocuments('Item', [{ type: 'skill', name, system: { type: 'skill', skill: { category: 'active', rating } } }]);
                }
            };

            const createWeapon = async (actor: SR5Actor, name: string, skill: string, equipped = true) => {
                const [weapon] = await actor.createEmbeddedDocuments('Item', [{
                    type: 'weapon', name, system: { category: 'melee', action: { skill }, technology: { equipped } },
                }]) as SR5Item<'weapon'>[];
                return weapon;
            };

            /** Defend against someone attacking with a sword. */
            const defendAgainstSword = async (defender: SR5Actor) => {
                const attacker = await factory.createActor({ type: 'character' });
                const attack = await prepareAttack(await createWeapon(attacker, 'Sword', 'blades'), attacker);
                return prepareDefense(PhysicalDefenseTest, attack.data, defender);
            };

            const select = (defense: { data: { activeDefense: string }, prepareBaseValues(): void, calculateBaseValues(): void }, name: string) => {
                defense.data.activeDefense = name;
                defense.prepareBaseValues();
                defense.calculateBaseValues();
            };

            describe('parry', () => {
                it('uses the weapon and skill of the defender', async () => {
                    const defender = await createDefender();
                    await setSkills(defender, { 'Blades': 6, 'Clubs': 3 });
                    await createWeapon(defender, 'Club', 'clubs');
                    const defense = await defendAgainstSword(defender);

                    assert.strictEqual(defense.data.activeDefenses.parry?.weapon, 'Club');
                    assert.strictEqual(defense.data.activeDefenses.parry?.value, 3);

                    const pool = defense.pool.value;
                    select(defense, 'parry');
                    assert.strictEqual(defense.pool.value, pool + 3);
                });

                it('uses the equipped weapon the defender is most skilled with', async () => {
                    const defender = await createDefender();
                    await setSkills(defender, { 'Blades': 4, 'Clubs': 3, 'Unarmed Combat': 6 });
                    await createWeapon(defender, 'Club', 'clubs');
                    await createWeapon(defender, 'Knife', 'blades');
                    await createWeapon(defender, 'Unarmed Attack', 'unarmed_combat');
                    const defense = await defendAgainstSword(defender);

                    assert.strictEqual(defense.data.activeDefenses.parry?.weapon, 'Knife');
                    assert.strictEqual(defense.data.activeDefenses.parry?.value, 4);
                });

                it('needs an equipped melee weapon and skill with it', async () => {
                    // SR5 p. 191
                    const defender = await createDefender();
                    await setSkills(defender, { 'Blades': 6, 'Clubs': 0, 'Unarmed Combat': 4 });
                    await createWeapon(defender, 'Packed Sword', 'blades', false);
                    await createWeapon(defender, 'Club', 'clubs');
                    await createWeapon(defender, 'Unarmed Attack', 'unarmed_combat');
                    const defense = await defendAgainstSword(defender);

                    assert.notProperty(defense.data.activeDefenses, 'parry');
                    assert.strictEqual(defense.data.activeDefenses.block?.value, 4);
                });
            });

            describe('Physical limit', () => {
                let applyLimits: boolean;
                before(async () => {
                    applyLimits = game.settings.get(SYSTEM_NAME, FLAGS.ApplyLimits);
                    if (!applyLimits) await game.settings.set(SYSTEM_NAME, FLAGS.ApplyLimits, true);
                });
                after(async () => {
                    if (!applyLimits) await game.settings.set(SYSTEM_NAME, FLAGS.ApplyLimits, false);
                });

                const createArmedDefender = async (attributes = {}) => {
                    const defender = await createDefender();
                    await defender.update({ system: { attributes } });
                    await setSkills(defender, { 'Clubs': 3, 'Gymnastics': 3, 'Unarmed Combat': 3 });
                    await createWeapon(defender, 'Club', 'clubs');
                    return defender;
                };

                for (const name of ['dodge', 'block', 'parry']) {
                    it(`caps ${name}`, async () => {
                        // SR5 p. 188
                        const defender = await createArmedDefender();
                        const defense = await defendAgainstSword(defender);
                        assert.isFalse(defense.hasLimit);

                        select(defense, name);
                        assert.isTrue(defense.hasLimit);
                        assert.strictEqual(defense.limit.value, defender.getLimit('physical')!.value);
                    });
                }

                it('is removed with the selection and never caps Full Defense', async () => {
                    const defense = await defendAgainstSword(await createArmedDefender());

                    for (const name of ['full_defense', '']) {
                        select(defense, 'dodge');
                        assert.isTrue(defense.hasLimit);
                        select(defense, name);
                        assert.isFalse(defense.hasLimit, name);
                    }
                });

                it('still caps a defense rerolled with Second Chance', async () => {
                    // Enough dice to be sure of more hits than the limit.
                    const defender = await createArmedDefender({ intuition: { base: 40 } });
                    const defense = await defendAgainstSword(defender);
                    select(defense, 'dodge');
                    defense.createRoll();
                    await defense.evaluate();

                    const limit = defender.getLimit('physical')!.value;
                    const restored = TestCreator._fromMessageTestData(foundry.utils.duplicate(defense.toJSON()) as any) as PhysicalDefenseTest;
                    await restored.executeWithSecondChance();

                    assert.lengthOf(restored.rolls, 2);
                    assert.strictEqual(restored.hits.value, limit);
                });
            });

            describe('initiative cost', () => {
                it('is removed with the selection of a physical defense', async () => {
                    const defense = await defendAgainstSword(await createDefender());

                    select(defense, 'dodge');
                    assert.strictEqual(defense.initiativeModifier, -5);
                    select(defense, 'full_defense');
                    assert.strictEqual(defense.initiativeModifier, -10);
                    select(defense, '');
                    assert.isFalse(defense.hasChangedInitiative);
                });

                it('is removed with the selection of a Matrix defense', async () => {
                    const attacker = await factory.createActor({ type: 'character' });
                    const action = await factory.createItem({
                        type: 'action', system: { action: { test: 'SuccessTest', attribute: 'body', opposed: { test: 'MatrixDefenseTest' } } },
                    });
                    const attack = await prepareAttack(action, attacker);
                    const defense = await prepareDefense<MatrixDefenseTest>(MatrixDefenseTest, attack.data, await createDefender());

                    select(defense, 'full_defense');
                    assert.strictEqual(defense.initiativeModifier, -10);
                    select(defense, '');
                    assert.isFalse(defense.hasChangedInitiative);
                });

                it('is kept by a defense restored from its message', async () => {
                    const defense = await defendAgainstSword(await createDefender());
                    select(defense, 'dodge');

                    const restored = TestCreator._fromMessageTestData(foundry.utils.duplicate(defense.toJSON()) as any) as PhysicalDefenseTest;
                    restored.calculateBaseValues();
                    assert.strictEqual(restored.initiativeModifier, -5);
                });
            });
        });

        describe('fire mode', () => {
            const fireModeModifier = (defense: PhysicalDefenseTest) =>
                defense.pool.changes.find(change => change.name === 'SR5.Weapon.Mode.Full.FullAutoShort')?.value;

            /** Fire full auto and then once in single shot, returning the first attack as stored on its message. */
            const fireTwice = async (reroll?: (attack: RangedAttackTest) => Promise<unknown>) => {
                const attacker = await factory.createActor({ type: 'character', system: { attributes: { edge: { base: 3 } } } });
                const [weapon] = await attacker.createEmbeddedDocuments('Item', [{
                    type: 'weapon', name: 'Machine Pistol',
                    system: {
                        category: 'range',
                        range: { modes: { single_shot: true, full_auto: true } },
                        ammo: { current: { value: 30, max: 30 } },
                    },
                }]) as SR5Item<'weapon'>[];

                const fire = async (label: string) => {
                    const attack = await prepareAttack(weapon, attacker) as RangedAttackTest;
                    attack.data.fireModeSelected = attack.data.fireModes.findIndex(mode => mode.label === label);
                    attack.prepareBaseValues();
                    attack.calculateBaseValues();
                    await attack.saveUserSelectionAfterDialog();
                    return attack;
                };
                const store = (attack: RangedAttackTest) => foundry.utils.duplicate(attack.toJSON());

                const attack = await fire('SR5.Weapon.Mode.Full.FullAutoShort');
                attack.createRoll();
                await attack.evaluate();
                let stored = store(attack);

                if (reroll) {
                    const restored = TestCreator._fromMessageTestData(stored as any) as RangedAttackTest;
                    await reroll(restored);
                    stored = store(restored);
                }

                await fire('SR5.Weapon.Mode.Full.SingleShot');
                return { attacker, weapon, data: stored.data as unknown as SuccessTestData };
            };

            it('uses the mode the attack was fired with for every defender', async () => {
                const { data } = await fireTwice();
                const first = await prepareDefense(PhysicalDefenseTest, data, await createDefender());
                const second = await prepareDefense(PhysicalDefenseTest, data, await createDefender());

                // SR5 p. 190
                assert.strictEqual(fireModeModifier(first), -5);
                assert.strictEqual(fireModeModifier(second), -5);
            });

            it('keeps the mode of an attack rerolled with Edge without firing again', async () => {
                const { weapon, data } = await fireTwice(async attack => attack.executeWithPushTheLimit());
                const defense = await prepareDefense(PhysicalDefenseTest, data, await createDefender());

                assert.strictEqual(fireModeModifier(defense), -5);
                assert.strictEqual(weapon.system.ammo.current.value, 30);
            });

            it('uses the last mode of the weapon when the attack was saved without one', async () => {
                const { weapon, data } = await fireTwice();
                (data as any).fireMode = { value: 0, defense: 0, label: '' };
                await weapon.setLastFireMode({ ...weapon.getLastFireMode(), label: 'SR5.Weapon.Mode.Full.FullAutoShort', defense: -5 });
                const defense = await prepareDefense(PhysicalDefenseTest, data, await createDefender());

                assert.strictEqual(fireModeModifier(defense), -5);
            });
        });
    });

    describe('CombatRules', () => {
        const getCharacterWithArmor = async (armorValue: number, {
            hardened = false
        }: {
            hardened?: boolean
        } = {}): Promise<SR5Actor> => {
            const characterActor = await factory.createActor({ type: 'character' });
            const armor = await factory.createItem({
                type: 'armor',
                system: {
                    armor: {
                        base: armorValue,
                        is_hardened: hardened,
                        accessory: false,
                    },
                    technology: {
                        equipped: true,
                    }
                }
            });
            await characterActor.createEmbeddedDocuments('Item',  [armor]);
            return characterActor;
        }

        const getVehicleWithArmor = async (armorValue: number): Promise<SR5Actor> => {
            const armor = DataDefaults.createData('armor', { rating: { value: armorValue, base: armorValue } });
            return factory.createActor({ type: 'vehicle', system: { armor } });
        }

        const getDamage = (
            damageValue: number,
            {
                type = "physical",
                ap = 0,
                element,
                normal_weapon = false
            }: {
                type?: DamageTypeType,
                ap?: number,
                element?: DamageElementType,
                normal_weapon?: boolean
            } = {}
        ): DamageType => {
            return DataDefaults.createData('damage', {
                type: {
                    value: type,
                    base: type,
                },
                value: damageValue,
                base: damageValue,
                normal_weapon,
                ...(ap && {
                    ap: {
                        base: ap,
                        value: ap,
                    }
                }),
                ...(element && {
                    element: {
                        base: element,
                        value: element,
                    }
                }),
            });
        }

        const getCharacterWithImmunities = async (
            armorValue: number,
            immunities: (keyof typeof SR5.armorImmunityTypes)[]
        ): Promise<SR5Actor> => {
            const characterActor = await factory.createActor({ type: 'character' });
            const armor = await factory.createItem({
                type: 'armor',
                system: {
                    armor: {
                        base: armorValue,
                        is_hardened: false,
                        accessory: false,
                        immunities: {
                            base: immunities,
                            value: immunities,
                        },
                    },
                    technology: {
                        equipped: true,
                    }
                }
            });
            await characterActor.createEmbeddedDocuments('Item', [armor]);
            return characterActor;
        }

        const getCharacterWithSplitArmorAndImmunity = async (): Promise<SR5Actor> => {
            const characterActor = await factory.createActor({ type: 'character' });
            await characterActor.createEmbeddedDocuments('Item', [
                {
                    type: 'armor',
                    name: 'Base Armor',
                    system: {
                        armor: {
                            base: 6,
                            is_hardened: false,
                            accessory: false,
                            immunities: {
                                base: ['normal_weapons'],
                                value: ['normal_weapons'],
                            },
                        },
                        technology: {
                            equipped: true,
                        }
                    }
                },
                {
                    type: 'armor',
                    name: 'Hardened Accessory',
                    system: {
                        armor: {
                            base: 4,
                            is_hardened: true,
                            accessory: true,
                        },
                        technology: {
                            equipped: true,
                        }
                    }
                }
            ]);

            return characterActor;
        }

        describe("isBlockedByVehicleArmor", () => {
            it('blocks damage due to vehicle armor', async () => {
                const vehicle = await getVehicleWithArmor(50);
                const damage = getDamage(4);

                const result = CombatRules.isBlockedByVehicleArmor(damage, 5, 2, vehicle);

                assert.isTrue(result);
            });

            it("doesn't block damage for non-vehicle actors", async () => {
                const vehicleActor = await getVehicleWithArmor(50);
                const characterActor = await getCharacterWithArmor(50);
                const damage = getDamage(4);

                const characterResult = CombatRules.isBlockedByVehicleArmor(damage, 5, 2, characterActor);
                const vehicleResult = CombatRules.isBlockedByVehicleArmor(damage, 5, 2, vehicleActor);

                assert.isFalse(characterResult);
                assert.isTrue(vehicleResult);
            });

            it("takes net hits into account", async () => {
                const vehicle = await getVehicleWithArmor(6);
                const damage = getDamage(4);

                const blockedResult = CombatRules.isBlockedByVehicleArmor(damage, 5, 4, vehicle);
                const notBlockedResult = CombatRules.isBlockedByVehicleArmor(damage, 5, 3, vehicle);

                assert.isTrue(blockedResult);
                assert.isFalse(notBlockedResult);
            });

            it("takes AP into account", async () => {
                const vehicle = await getVehicleWithArmor(6);
                // This is "high" AP but a negative number, just go with it
                const highApDamage = getDamage(4, { ap: -5 });
                const lowApDamage = getDamage(4, { ap: 5 });

                const blockedResult = CombatRules.isBlockedByVehicleArmor(lowApDamage, 5, 3, vehicle);
                const notBlockedResult = CombatRules.isBlockedByVehicleArmor(highApDamage, 5, 3, vehicle);

                assert.isTrue(blockedResult);
                assert.isFalse(notBlockedResult);
            });
        });

        describe("isBlockedByHardenedArmor", () => {
            it('blocks damage due to hardened armor', async () => {
                const vehicle = await getCharacterWithArmor(50, { hardened: true });
                const damage = getDamage(4);

                const result = CombatRules.isBlockedByHardenedArmor(damage, 5, 2, vehicle);

                assert.isTrue(result);
            });

            it("doesn't block damage for non-vehicle actors", async () => {
                const hardenedArmorActor = await getCharacterWithArmor(50, { hardened: true });
                const normalArmorActor = await getCharacterWithArmor(50);
                const damage = getDamage(4);

                const characterResult = CombatRules.isBlockedByHardenedArmor(damage, 5, 2, normalArmorActor);
                const vehicleResult = CombatRules.isBlockedByHardenedArmor(damage, 5, 2, hardenedArmorActor);

                assert.isFalse(characterResult);
                assert.isTrue(vehicleResult);
            });

            it("takes net hits into account", async () => {
                const actor = await getCharacterWithArmor(6, { hardened: true });
                const damage = getDamage(4);

                const blockedResult = CombatRules.isBlockedByHardenedArmor(damage, 5, 4, actor);
                const notBlockedResult = CombatRules.isBlockedByHardenedArmor(damage, 5, 3, actor);

                assert.isTrue(blockedResult);
                assert.isFalse(notBlockedResult);
            });
        });

        describe("doesNoPhysicalDamageToVehicle", () => {
            it("blocks non-physical damage to vehicle", async () => {
                const vehicle = await factory.createActor({ type: 'vehicle' });
                const damage = getDamage(4, { type: 'stun' });

                const result = CombatRules.doesNoPhysicalDamageToVehicle(damage, vehicle);

                assert.isTrue(result);
            });

            it("does not block physical damage to vehicle", async () => {
                const vehicle = await factory.createActor({ type: 'vehicle' });
                const damage = getDamage(4, { type: 'physical' });

                const result = CombatRules.doesNoPhysicalDamageToVehicle(damage, vehicle);

                assert.isFalse(result);
            });

            it("does not block electric stun damage to vehicle", async () => {
                const vehicle = await factory.createActor({ type: 'vehicle' });
                const damage = getDamage(4, { type: 'stun', element: 'electricity' });

                const result = CombatRules.doesNoPhysicalDamageToVehicle(damage, vehicle);

                assert.isFalse(result);
            });
        });

        describe("AP cascade behavior", () => {
            it("merges the highest matching immunity into hardened armor", async () => {
                const actor = await getCharacterWithImmunities(0, ['normal_weapons', 'fire']);
                const damage = getDamage(4, { normal_weapon: true, element: 'fire' });

                const armor = actor.getArmor(damage);
                const normalWeaponImmunity = armor.immunities.normal_weapons.value;
                const fireImmunity = armor.immunities.fire.value;

                assert.strictEqual(armor.hardened.value, Math.max(normalWeaponImmunity, fireImmunity));
            });

            it("applies positive AP to normal armor only", async () => {
                const actor = await getCharacterWithSplitArmorAndImmunity();
                const damage = getDamage(4, { normal_weapon: true, ap: 2 });

                const armor = actor.getArmor(damage);

                assert.strictEqual(armor.rating.value, 8);
                assert.strictEqual(armor.hardened.value, 16);
                assert.strictEqual(armor.immunities.normal_weapons.value, 12);
            });

            it("cascades negative AP from matching immunity to hardened then normal armor", async () => {
                const actor = await getCharacterWithSplitArmorAndImmunity();
                const damage = getDamage(4, { normal_weapon: true, ap: -14 });

                const armor = actor.getArmor(damage);

                assert.strictEqual(armor.immunities.normal_weapons.value, 12);
                assert.strictEqual(armor.hardened.value, 2);
                assert.strictEqual(armor.rating.value, 6);
            });

            it("clamps cascaded AP results at zero", async () => {
                const actor = await getCharacterWithSplitArmorAndImmunity();
                const damage = getDamage(4, { normal_weapon: true, ap: -30 });

                const armor = actor.getArmor(damage);

                assert.strictEqual(armor.immunities.normal_weapons.value, 12);
                assert.strictEqual(armor.hardened.value, 0);
                assert.strictEqual(armor.rating.value, 0);
            });
        });

        describe("Physical resist armor pool", () => {
            it("adds normal and hardened armor as separate pool contributors when non-zero", async () => {
                const actor = await getCharacterWithSplitArmorAndImmunity();
                const action = DataDefaults.createData('action_roll', {
                    test: 'PhysicalResistTest',
                    armor: true,
                    attribute: 'body',
                });

                const test = await TestCreator.fromAction(action, actor, { showDialog: false, showMessage: false });
                if (!test) return assert.fail('Failed to create PhysicalResistTest');

                // Immunity is merged into hardened only when it matches incoming damage context.
                (test as any).data.incomingDamage.normal_weapon = true;
                test.prepareBaseValues();
                test.calculateBaseValues();

                const normalArmor = test.pool.changes.find(change => change.name === 'SR5.Armor.label');
                const hardenedArmor = test.pool.changes.find(change => change.name === 'SR5.HardenedArmor');

                assert.strictEqual(normalArmor?.value, 6);
                assert.strictEqual(hardenedArmor?.value, 16);
            });
        });
    });

    describe('Attack test verdict', () => {
        // An attack needs its defense result before showing a success verdict.
        it('shows hits rather than a Success verdict', async () => {
            const attacker = await factory.createActor({ type: 'character' });
            const [weapon] = await attacker.createEmbeddedDocuments('Item', [{
                name: 'Attack Weapon',
                type: 'weapon',
                system: {
                    category: 'melee',
                    action: { test: 'MeleeAttackTest', opposed: { test: 'PhysicalDefenseTest' } },
                    technology: { equipped: true },
                },
            }]);

            const attackTest = await TestCreator.fromItem(weapon, attacker, { showDialog: false, showMessage: false });
            if (!attackTest) return assert.fail('Failed to create melee attack test');
            await attackTest._prepareExecution();

            attackTest.data.values.hits = DataDefaults.createData('value_field', { label: 'SR5.Hits', base: 4, value: 4 });

            assert.isFalse(attackTest.hasThreshold, 'an attack test has no threshold of its own');
            assert.isTrue(attackTest.success);
            assert.isFalse(attackTest.showSuccessLabel);
        });

        it('leaves showSuccessLabel to the base test for every attack type', () => {
            for (const Test of [MeleeAttackTest, RangedAttackTest, ThrownAttackTest])
                assert.isUndefined(
                    Object.getOwnPropertyDescriptor(Test.prototype, 'showSuccessLabel'),
                    `${Test.name} must not override showSuccessLabel — see the verdict test above`);
        });
    });
};
