import { SR5TestFactory } from "./utils";
import { QuenchBatchContext } from "@ethaks/fvtt-quench";
import { DataDefaults } from "../module/data/DataDefaults";
import { DamageTypeType } from "@/module/types/item/Action";
import { SR5Item } from "@/module/item/SR5Item";
import { ConditionRules } from "@/module/rules/ConditionRules";
import type { SR5BaseActorSheet } from "@/module/actor/sheets/SR5BaseActorSheet";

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
