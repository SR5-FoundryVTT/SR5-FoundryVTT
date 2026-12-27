import { DataDefaults } from '@/module/data/DataDefaults';
import { SR5TestFactory } from './utils';
import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { DamageApplicationFlow } from '@/module/actor/flows/DamageApplicationFlow';
import { ConditionRules } from '@/module/rules/ConditionRules';

export const shadowrunNPC = (context: QuenchBatchContext) => {
    const factory = new SR5TestFactory();
    const { describe, it, after } = context;
    const assert: Chai.AssertStatic = context.assert;

    after(async () => { await factory.destroy(); });

    describe('NPC Character testing', () => {
        it('A NPC Grunt should only have physical track', async () => {
            const spirit = await factory.createActor({ type: 'character', system: { is_npc: true, npc: { is_grunt: true } } });

            assert.strictEqual(spirit.system.track.stun.value, 0);
            assert.strictEqual(spirit.system.track.stun.disabled, true);
            assert.strictEqual(spirit.system.track.physical.disabled, false);
        });
        
        it('A grunt npc should only take physical damage', async () => {
            // grunt NPCs only show a physical track and stun damage should transfer over to that.
            const systemData = { is_npc: true, npc: { is_grunt: true } };
            const actor = await factory.createActor({ type: 'character', system: systemData });
            
            assert.equal(actor.system.is_npc, true);
            assert.equal(actor.system.npc.is_grunt, true);
            assert.equal(actor.system.track.stun.value, 0);
            assert.equal(actor.system.track.physical.value, 0);

            const damage = DataDefaults.createData('damage', {type: { base: 'physical', value: 'physical' }, value: 3});
            await actor.addDamage(damage);

            assert.equal(actor.system.track.stun.value, 0);
            assert.equal(actor.system.track.physical.value, 3);
        });
    });

    describe('Grunt defeat', () => {
        // Body 3 and Willpower 3 give a single monitor of 10 boxes.
        const createGrunt = () => factory.createActor({ type: 'character', system: {
            is_npc: true,
            npc: { is_grunt: true },
            attributes: { body: { base: 3 }, willpower: { base: 3 } },
        } });

        const apply = (actor: Awaited<ReturnType<typeof createGrunt>>, type: 'physical' | 'stun', value: number) =>
            new DamageApplicationFlow().applyDamageToActor(actor, DataDefaults.createData('damage', { type: { base: type, value: type }, base: value, value }));

        it('leaves a grunt knocked out by Stun unconscious, not dead (SR5 p. 379)', async () => {
            const grunt = await createGrunt();
            await apply(grunt, 'stun', 30);

            assert.equal(grunt.system.track.physical.value, 10);
            assert.equal(grunt.system.track.physical.overflow.value, 0);
            const status = ConditionRules.determineDefeatedStatus(grunt);
            assert.isTrue(status.unconscious);
            assert.isFalse(status.dead);
        });

        it('kills a grunt only when Physical overflow is full', async () => {
            const grunt = await createGrunt();
            const { max, overflow } = grunt.system.track.physical;
            await apply(grunt, 'physical', max + overflow.max - 1);
            assert.isFalse(ConditionRules.determineDefeatedStatus(grunt).dead);

            await apply(grunt, 'physical', 1);
            assert.isTrue(ConditionRules.determineDefeatedStatus(grunt).dead);
        });
    });

    describe('NPC metatype armor', () => {
        const createTroll = (is_npc: boolean) => factory.createActor({ type: 'character', system: { is_npc, metatype: 'troll' } });

        it('gives a troll NPC +1 armor, on top of worn armor (SR5 p. 380)', async () => {
            const troll = await createTroll(true);
            assert.strictEqual(troll.system.armor.rating.value, 1);

            await troll.createEmbeddedDocuments('Item', [{ type: 'armor', name: 'Jacket', system: { armor: { base: 12 }, technology: { equipped: true } } }]);
            assert.strictEqual(troll.system.armor.rating.value, 13);

            troll.prepareData();
            assert.strictEqual(troll.system.armor.rating.value, 13);
        });

        it('gives a troll player character no extra armor', async () => {
            const troll = await createTroll(false);
            assert.strictEqual(troll.system.armor.rating.value, 0);
        });
    });
};