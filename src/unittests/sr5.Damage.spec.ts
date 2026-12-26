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
