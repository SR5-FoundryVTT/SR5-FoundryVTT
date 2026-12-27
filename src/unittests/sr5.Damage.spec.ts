import { SR5TestFactory } from "./utils";
import { QuenchBatchContext } from "@ethaks/fvtt-quench";
import { DataDefaults } from "../module/data/DataDefaults";
import { DamageTypeType } from "@/module/types/item/Action";
import { SR5Item } from "@/module/item/SR5Item";
import { SR5Actor } from "@/module/actor/SR5Actor";
import { SoakFlow } from "@/module/actor/flows/SoakFlow";
import { ClipParser } from "@/module/apps/actorImport/itemImporter/weaponImport/ClipParser";
import { ActionFlow } from "@/module/item/flows/ActionFlow";
import { Helpers } from "@/module/helpers";
import { ConditionRules } from "@/module/rules/ConditionRules";
import type { SR5BaseActorSheet } from "@/module/actor/sheets/SR5BaseActorSheet";
import { FLAGS, SYSTEM_NAME } from "@/module/constants";
import { NaturalRecoveryPhysicalTest } from "@/module/tests/NaturalRecoveryPhysicalTest";
import { TestCreator } from "@/module/tests/TestCreator";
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
            assert.equal(character.system.track.physical.overflow.value, 2);
        });
    });

    describe('Death by overflow', () => {
        it('keeps a character alive until the overflow exceeds Body (SR5 p. 170)', async () => {
            const troll = await factory.createActor({ type: 'character', system: { attributes: { body: { base: 9 } } } });

            await troll.addDamage(createDamage('physical', troll.system.track.physical.max + 9));
            assert.equal(troll.system.track.physical.overflow.value, 9);
            assert.isFalse(ConditionRules.determineDefeatedStatus(troll).dead);

            await troll.addDamage(createDamage('physical', 1));
            assert.equal(troll.system.track.physical.overflow.value, 10);
            assert.isTrue(ConditionRules.determineDefeatedStatus(troll).dead);
        });

        // A full Physical track. The default overflow maximum is that of a Body 3 character.
        const renderMonitor = async (overflowMax = 4) => {
            const track = { value: 10, max: 10, overflow: { value: 0, max: overflowMax } };
            const monitor = document.createElement('div');
            monitor.innerHTML = await foundry.applications.handlebars.renderTemplate(
                'systems/shadowrun5e/dist/templates/v2/actor/parts/condition-monitor.hbs',
                { id: 'physical', tooltip: 'SR5.Labels.ActorSheet.PhysicalTrack', track });
            return monitor;
        };

        it('marks only the last overflow box with a skull', async () => {
            const monitor = await renderMonitor();

            const marked = Array.from(monitor.querySelectorAll('.fa-skull'), skull => {
                const cell = skull.closest<HTMLElement>('.cell');
                return `${cell?.dataset.id} ${cell?.dataset.value}`;
            });
            assert.deepEqual(marked, ['overflow 4']);
            assert.deepEqual(Array.from(monitor.querySelectorAll<HTMLElement>('.death-box'), cell => cell.dataset.value), ['4']);
        });

        it('counts only the survivable boxes in the overflow tooltips', async () => {
            const monitor = await renderMonitor();
            const tooltips = (selector: string) => Array.from(monitor.querySelectorAll<HTMLElement>(selector), element => element.dataset.tooltip);
            const overflow = game.i18n.localize('SR5.Overflow');

            assert.deepEqual(tooltips('.overflow .cell'), [
                `${overflow}:\u00a01/3`,
                `${overflow}:\u00a02/3`,
                `${overflow}:\u00a03/3`,
                game.i18n.localize('EFFECT.StatusDead'),
            ]);
            assert.deepEqual(tooltips('.overflow .clear-container a'), [`${overflow}:\u00a00/3`]);
        });

        it('has no death box without an overflow, as on vehicles', async () => {
            const monitor = await renderMonitor(0);
            const clear = monitor.querySelector<HTMLElement>('.overflow .clear-container a');

            assert.strictEqual(clear?.dataset.tooltip, `${game.i18n.localize('SR5.Overflow')}:\u00a00/0`);
            assert.isNull(monitor.querySelector('.fa-skull'));
        });
    });

    describe('Overflow monitor clicks', () => {
        it('empties the overflow when its last marked box is clicked again', async () => {
            const actor = await factory.createActor({ type: 'character', system: { attributes: { body: { base: 3 } } } });
            const physical = actor.system.track.physical.max;
            await actor.update({ system: { track: { physical: { value: physical, overflow: { value: 2 } } } } });
            const sheet = actor.sheet as SR5BaseActorSheet;
            const wait = async (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds));
            try {
                await sheet.render({ force: true });
                sheet.element.querySelector<HTMLElement>('.overflow .cell[data-value="2"]')!.click();
                // The click has nothing to await, so wait for the sheet to show the emptied row.
                const started = Date.now();
                while (sheet.element.querySelector('.overflow .cell.filled') && Date.now() - started < 3000)
                    await wait(25);

                assert.strictEqual(actor.system.track.physical.overflow.value, 0);
                assert.strictEqual(actor.system.track.physical.value, physical);
            } finally {
                // The sheet filters its skill list shortly after each render and has to still be open then.
                await wait(500);
                await sheet.close();
            }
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

    describe('Gel round knockdown', () => {
        // Imported ammunition keeps its Chummer name in the import flags, whatever the item is called.
        const gel = { name: 'Gelgeschosse', system: { importFlags: { name: 'Ammo: Gel Rounds', category: 'Ammo', sourceid: '', isFreshImport: false } } };
        const regular = { name: 'Regular Rounds', system: {} };

        const arm = async (actor: SR5Actor, ammo: typeof gel | typeof regular) => {
            const [weapon] = await actor.createEmbeddedDocuments('Item', [{ type: 'weapon', name: 'Pistol', system: { category: 'range' } }]) as SR5Item<'weapon'>[];
            await weapon.createNestedItem(new SR5Item({ type: 'ammo', name: ammo.name, system: { ...ammo.system, technology: { equipped: true } } }).toObject());
            return weapon;
        };

        /** The damage of an attack, one box under the defender's limit, so only gel rounds knock down. */
        const attack = async (attacker: SR5Actor, weapon: SR5Item<'weapon'>) => {
            const defender = await factory.createActor({ type: 'character' });
            const value = defender.getLimit('physical')!.value - 1;
            const damage = ActionFlow.calcDamageData(createDamage('physical', value), attacker, weapon);
            return () => new SoakFlow().knocksDown(damage, defender);
        };

        it('knows imported gel rounds by their Chummer name', async () => {
            const attacker = await factory.createActor({ type: 'character' });

            assert.isTrue((await attack(attacker, await arm(attacker, gel)))());
            assert.isFalse((await attack(attacker, await arm(attacker, regular)))());
        });

        it('keeps the English name of a clip from a translated character import', async () => {
            const clip = { guid: '', name: 'Munition: Gelgeschosse', english_name: 'Ammo: Gel Rounds', count: '10' };
            const [ammo] = await new ClipParser({ currentammo: clip.name } as any).parseItems([clip] as any);

            assert.strictEqual(ammo.system!.importFlags!.name, 'Ammo: Gel Rounds');
        });

        it('judges the ammunition that was fired, not the one loaded since', async () => {
            const attacker = await factory.createActor({ type: 'character' });
            const weapon = await arm(attacker, gel);
            const knocksDown = await attack(attacker, weapon);

            await weapon.updateNestedItems({ _id: weapon.items[0].id!, system: { technology: { equipped: false } } });

            assert.isTrue(knocksDown());
        });

        it('keeps the fired ammunition through saved damage', async () => {
            const attacker = await factory.createActor({ type: 'character' });
            const weapon = await arm(attacker, gel);
            const defender = await factory.createActor({ type: 'character' });
            const value = defender.getLimit('physical')!.value - 1;
            const damage = ActionFlow.calcDamageData(createDamage('physical', value), attacker, weapon);
            assert.deepEqual(damage.source, { itemUuid: weapon.uuid!, ammoUuid: weapon.items[0].uuid! });

            const saved = JSON.parse(JSON.stringify(damage)) as typeof damage;
            await weapon.updateNestedItems({ _id: weapon.items[0].id!, system: { technology: { equipped: false } } });
            assert.isTrue(new SoakFlow().knocksDown(saved, defender));
        });

        it('finds the weapon of an unlinked token, not the one of its sidebar actor', async () => {
            const actor = await factory.createActor({ type: 'character' });
            await arm(actor, regular);
            const scene = await factory.createScene({});
            const [token] = await scene.createEmbeddedDocuments('Token', [{ name: '#QUENCH', actorId: actor.id, actorLink: false }]) as TokenDocument[];
            const attacker = token.actor as SR5Actor;
            const weapon = attacker.items.find(item => item.type === 'weapon') as SR5Item<'weapon'>;

            const damage = ActionFlow.calcDamageData(createDamage('physical', 5), attacker, weapon);

            assert.strictEqual(Helpers.findDamageSource(damage)?.uuid, weapon.uuid);
        });

        it('finds the ammunition of an unlinked token', async () => {
            const actor = await factory.createActor({ type: 'character' });
            const scene = await factory.createScene({});
            const [token] = await scene.createEmbeddedDocuments('Token', [{ name: '#QUENCH', actorId: actor.id, actorLink: false }]) as TokenDocument[];
            const attacker = token.actor as SR5Actor;

            assert.isTrue((await attack(attacker, await arm(attacker, gel)))());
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
