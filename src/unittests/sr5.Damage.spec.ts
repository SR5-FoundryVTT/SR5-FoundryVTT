import { SR5TestFactory } from "./utils";
import { QuenchBatchContext } from "@ethaks/fvtt-quench";
import { DataDefaults } from "../module/data/DataDefaults";
import { DamageTypeType } from "@/module/types/item/Action";
import { SR5Item } from "@/module/item/SR5Item";
import { SR5Actor } from "@/module/actor/SR5Actor";
import { FLAGS, SYSTEM_NAME } from "@/module/constants";
import { NaturalRecoveryPhysicalTest } from "@/module/tests/NaturalRecoveryPhysicalTest";
import { TestCreator } from "@/module/tests/TestCreator";
import { ActionFlow } from "@/module/item/flows/ActionFlow";
import { ModifiableValue } from "@/module/mods/ModifiableValue";

export const shadowrunDamage = (context: QuenchBatchContext) => {
    const factory = new SR5TestFactory();
    const { describe, it, after } = context;
    const assert: Chai.AssertStatic = context.assert;

    after(async () => { await factory.destroy(); });

    const createDamage = (type: DamageTypeType, value: number) => {
        return DataDefaults.createData('damage', {type: {base: type, value: type}, base: value, value});
    }

    describe('Meat Damage', () => {
        it('apply stun damage', async () => {
            const character = await factory.createActor({ type: 'character' });
            assert.equal(character.system.track.stun.value, 0);

            const damageData = createDamage('stun', 1);
            await character.addDamage(damageData);
            assert.equal(character.system.track.stun.value, 1);
        });
        it('apply stun damage with overflow', async () => {
            const character = await factory.createActor({
                type: 'character',
                system: { attributes: { willpower: { base: 1 }}}
            });
            assert.equal(character.system.track.stun.value, 0);
            assert.equal(character.system.track.physical.value, 0);

            // 9 stun monitor, 1 for every 2 physical overflow
            const damageData = createDamage('stun', 12);
            await character.addDamage(damageData);
            assert.equal(character.system.track.stun.value, 9);
            assert.equal(character.system.track.physical.value, 1);
        });
        it('apply physical damage', async () => {
            const character = await factory.createActor({ type: 'character' });
            assert.equal(character.system.track.stun.value, 0);

            const damageData = createDamage('physical', 1);
            await character.addDamage(damageData);
            assert.equal(character.system.track.physical.value, 1);
        });
        it('apply physical damage with overflow', async () => {
            const character = await factory.createActor({
                type: 'character',
                system: { attributes: { body: { base: 1 }}}
            });
            assert.equal(character.system.track.physical.value, 0);
            assert.equal(character.system.track.physical.overflow.value, 0);

            const damageData = createDamage('physical', 12);
            await character.addDamage(damageData);
            assert.equal(character.system.track.physical.value, 9);
            assert.equal(character.system.track.physical.overflow.value, 1);
        });
    });

    describe('Healing Physical damage', () => {
        // Body 3 gives 10 boxes, so 13 damage leaves 3 boxes of overflow.
        const createHurt = async () => {
            const character = await factory.createActor({ type: 'character', system: { attributes: { body: { base: 3 } } } });
            await character.addDamage(createDamage('physical', 13));
            return character;
        };

        it('heals the overflow before the Physical track', async () => {
            const character = await createHurt();

            await character.healPhysicalDamage(2);
            assert.equal(character.system.track.physical.overflow.value, 1);
            assert.equal(character.system.track.physical.value, 10);

            await character.healPhysicalDamage(3);
            assert.equal(character.system.track.physical.overflow.value, 0);
            assert.equal(character.system.track.physical.value, 8);
        });

        it('counts the overflow boxes into the natural recovery threshold', async () => {
            const actor = await createHurt();

            const test = new NaturalRecoveryPhysicalTest(TestCreator._minimalTestData(), { actor }, { showMessage: false, showDialog: false });
            test.prepareBaseValues();
            test.calculateBaseValues();

            assert.strictEqual(test.threshold.value, 13);
        });
    });

    describe('Defeated status after healing', () => {
        // An unlinked token's actor knows its token without a canvas.
        const createTokenActor = async () => {
            const actor = await factory.createActor({ type: 'character', system: { attributes: { body: { base: 3 } } } });
            const scene = await factory.createScene({});
            const [token] = await scene.createEmbeddedDocuments('Token', [{ name: '#QUENCH', actorId: actor.id, actorLink: false }]) as TokenDocument[];
            return token.actor as SR5Actor;
        };

        const withDamageConditions = async (run: () => Promise<void>) => {
            const previous = game.settings.get(SYSTEM_NAME, FLAGS.UseDamageCondition);
            await game.settings.set(SYSTEM_NAME, FLAGS.UseDamageCondition, true);
            try {
                await run();
            } finally {
                await game.settings.set(SYSTEM_NAME, FLAGS.UseDamageCondition, previous);
            }
        };

        const isUnconscious = (actor: SR5Actor) => actor.getStatusEffectsId().has('unconscious');

        it('clears the status of a linked character without a token', async () => withDamageConditions(async () => {
            const actor = await factory.createActor({ type: 'character' });
            await actor.update({ system: { track: { stun: { value: actor.getStunTrack()!.max } } } });
            await actor.toggleStatusEffect('unconscious', { active: true });

            await actor.healStunDamage(1);
            assert.isFalse(isUnconscious(actor));

            await actor.toggleStatusEffect('dead', { active: true });
            await actor.resetRunData();
            assert.isFalse(actor.getStatusEffectsId().has('dead'));
        }));

        it('resetting for a new run clears recoil and the dead status', async () => withDamageConditions(async () => {
            const actor = await createTokenActor();
            await actor.addRecoil(3);
            const physical = actor.getPhysicalTrack()!;
            await actor.addDamage(createDamage('physical', physical.max + physical.overflow.max));
            assert.isTrue(actor.getStatusEffectsId().has('dead'));

            await actor.resetRunData();

            assert.strictEqual(actor.recoil(), 0);
            assert.isFalse(actor.getStatusEffectsId().has('dead'));
        }));

        it('removes the unconscious status once the Stun track has room', async () => withDamageConditions(async () => {
            const actor = await createTokenActor();
            await actor.addDamage(createDamage('stun', actor.getStunTrack()!.max));
            assert.isTrue(isUnconscious(actor));

            await actor.healStunDamage(1);
            assert.isFalse(isUnconscious(actor));
        }));

        it('keeps the unconscious status while the Physical track is still full', async () => withDamageConditions(async () => {
            const actor = await createTokenActor();
            await actor.addDamage(createDamage('stun', actor.getStunTrack()!.max));
            await actor.addDamage(createDamage('physical', actor.getPhysicalTrack()!.max));

            await actor.healStunDamage(1);
            assert.isTrue(isUnconscious(actor));
        }));
    });

    describe('Progressive recoil', () => {
        const createWithRecoilEffect = async (value: number) => {
            const actor = await factory.createActor({ type: 'character' });
            await actor.createEmbeddedDocuments('ActiveEffect', [{
                name: 'Recoil',
                system: { changes: [{ key: 'system.values.recoil', value: String(value), type: 'add' }] },
            }]);
            return actor;
        };

        it('counts an effect on recoil once, however many bursts are fired', async () => {
            const actor = await createWithRecoilEffect(2);

            for (let burst = 0; burst < 3; burst++) await actor.addRecoil(3);

            assert.strictEqual(actor.recoil(), 11);
        });

        it('clears recoil when an effect brings the total to 0', async () => {
            const actor = await createWithRecoilEffect(-3);
            await actor.addRecoil(3);
            assert.strictEqual(actor.recoil(), 0);

            await actor.clearProgressiveRecoil();

            assert.strictEqual(actor.system.values.recoil.base, 0);
        });

        it('does not bank negative recoil', async () => {
            const actor = await factory.createActor({ type: 'character' });

            await actor.addRecoil(-2);
            await actor.addRecoil(3);

            assert.strictEqual(actor.recoil(), 3);
        });
    });

    describe('Divide damage operator', () => {
        const divide = async (value: number, ap: number) => {
            const actor = await factory.createActor({ type: 'character', system: { attributes: { body: { base: 2 } } } });
            const damage = DataDefaults.createData('damage', {
                base: value, value, attribute: 'body', base_formula_operator: 'divide',
                ap: { base: ap, value: ap, attribute: 'body', base_formula_operator: 'divide' },
            });
            return ActionFlow.calcDamageData(damage, actor);
        };

        it('rounds the quotient up (SR5 p. 48)', async () => {
            const damage = await divide(5, 5);

            assert.strictEqual(damage.value, 3);
            assert.strictEqual(damage.ap.value, 3);
        });

        it('rounds a negative AP away from zero', async () => {
            const damage = await divide(5, -5);

            // Tests total the AP again, where it may be negative.
            assert.strictEqual(ModifiableValue.calcTotal(damage.ap), -3);
        });
    });

    describe('Wound tolerance', () => {
        it('takes at least one box per wound modifier, however low the tolerance', async () => {
            const actor = await factory.createActor({ type: 'character', system: { modifiers: { wound_tolerance: -3 } } });
            assert.strictEqual(actor.system.wounds.value, 0);

            await actor.addDamage(createDamage('physical', 2));
            assert.strictEqual(actor.system.wounds.value, 2);
        });
    });

    describe('Matrix Damage', () => {
        it('Should apply damage to device', async () => {
            const device = await factory.createItem({ type: 'device' });
            assert.equal(device.system.technology.condition_monitor.value, 0);

            const damageData = createDamage('matrix', 1);
            await device.addDamage(damageData);
            assert.equal(device.system.technology.condition_monitor.value, 1);
        });

        it('Should apply damage to active device and actor', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const items = await actor.createEmbeddedDocuments('Item', [{ type: 'device', name: 'Test', system: { technology: { equipped: true } } }]);
            const device = items[0] as SR5Item<'device'>;
            assert.equal(device.system.technology.condition_monitor.value, 0);

            const damageData = createDamage('matrix', 1);
            await actor.addDamage(damageData);
            assert.equal(device.system.technology.condition_monitor.value, 1);
            assert.equal(actor.system.matrix.condition_monitor.value, 1);
        });

        it('Should apply as stun damage to technomancers', async () => {
            const character = await factory.createActor({ type: 'character', system: { special: 'resonance' } });
            assert.equal(character.system.track.stun.value, 0);
            assert.equal(character.system.matrix.condition_monitor.value, 0);

            const damageData = createDamage('matrix', 1);
            await character.addDamage(damageData);
            assert.equal(character.system.track.stun.value, 1);
            assert.equal(character.system.matrix.condition_monitor.value, 0);
        });
    });

    describe('Damage on armor', () => {
        it('Should alter damage for hardened armor');
    });

    describe('Vehicle Damage', () => {
        it('Should alter damage for vehicle armor');
    });
};
