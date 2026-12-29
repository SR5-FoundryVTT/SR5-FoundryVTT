import { PackItemFlow } from '@/module/item/flows/PackItemFlow';
import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { SR5Actor } from '@/module/actor/SR5Actor';
import type { SR5Item } from '@/module/item/SR5Item';
import { MatrixNetworkFlow } from '@/module/item/flows/MatrixNetworkFlow';
import { NetworkStorage } from '@/module/storage/NetworkStorage';
import { RiggingRules } from '@/module/rules/RiggingRules';
import type { SuccessTest } from '@/module/tests/SuccessTest';
import { TestCreator } from '@/module/tests/TestCreator';
import { clickInDialog, collectWarnings, RiggerTestFactory, rollDialogs, testOptions } from './RiggerTestFactory';

export const shadowrunAutosofts = (context: QuenchBatchContext) => {
    const { describe, it, after } = context;
    const assert: Chai.AssertStatic = context.assert;
    const factory = new RiggerTestFactory();

    after(async () => { await factory.destroy(); });

    /** Render the sheet of a document and hand its element to the check. */
    const withSheet = async (
        document: Item.Implementation | Actor.Implementation, check: (element: HTMLElement) => void | Promise<void>
    ) => {
        const sheet = document.sheet as foundry.applications.api.ApplicationV2;
        await sheet.render({ force: true });
        try {
            await check(sheet.element);
        } finally {
            await sheet.close();
        }
    };

    const attackWith = async (weapon: SR5Item<'weapon'>, vehicle: SR5Actor) => (await TestCreator.fromItem(weapon, vehicle, testOptions))!;

    describe('A weapon on a vehicle', () => {
        it('is fired with Gunnery, the skill a Targeting autosoft stands in for', async () => {
            const drone = await factory.createDrone();
            const rifle = await factory.createWeapon(drone, { skill: 'automatics' });
            await factory.createAutosoft(drone, 'targeting', { rating: 2, targetWeapon: 'FN HAR' });

            // Pilot 3 + Targeting 2
            assert.equal((await attackWith(rifle, drone)).pool.value, 5);
        });

        it('names the autosoft and Pilot instead of a skill and attribute the drone does not have', async () => {
            const drone = await factory.createDrone();
            const rifle = await factory.createWeapon(drone, { skill: 'automatics' });
            await factory.createAutosoft(drone, 'targeting', { rating: 2 });

            const { pool } = (await attackWith(rifle, drone)).codeTerms;

            assert.deepEqual(pool.map(({ text, valueText }) => [text, valueText]), [
                [game.i18n.format('SR5.AutosoftLabel', { type: game.i18n.localize('SR5.AutosoftTypes.Targeting') }), '2'],
                [game.i18n.localize('SR5.Vehicle.Stats.Pilot'), '3'],
            ]);
            assert.notEqual(drone.system.attributes.agility.label, 'SR5.Vehicle.Stats.Pilot');
        });

        it('names the skill of a drone that is better than its autosoft', async () => {
            const drone = await factory.createDrone({ skills: { gunnery: 5 } });
            const rifle = await factory.createWeapon(drone, { skill: 'automatics' });
            await factory.createAutosoft(drone, 'targeting', { rating: 2 });

            const { pool } = (await attackWith(rifle, drone)).codeTerms;

            assert.equal(pool[0].text, drone.getSkill('gunnery')!.label);
            assert.equal(pool[0].valueText, '5');
        });

        it('works with a Targeting autosoft that was set to the skill of the weapon', async () => {
            const drone = await factory.createDrone();
            const rifle = await factory.createWeapon(drone, { skill: 'automatics' });
            await factory.createAutosoft(drone, 'targeting', { rating: 2, skill: 'automatics' });

            // Pilot 3 + Targeting 2
            assert.equal((await attackWith(rifle, drone)).pool.value, 5);
        });

        it('is fired with the Gunnery of the rigger who controls it', async () => {
            const rigger = await factory.createRigger({ skills: { automatics: 1, gunnery: 4 } });
            const drone = await factory.createDrone({ system: { controlMode: 'remote', driver: rigger.uuid } });
            const rifle = await factory.createWeapon(drone, { skill: 'automatics' });

            // Gunnery 4 + Logic 5
            assert.equal((await attackWith(rifle, drone)).pool.value, 9);
        });

        it('gets the bonus of hot sim while its rigger is jumped in', async () => {
            const matrix = { vr: true, hot_sim: true, running_silent: false };
            const rigger = await factory.createRigger({ skills: { automatics: 1, gunnery: 4 }, system: { matrix } });
            const drone = await factory.createDrone({ system: { controlMode: 'rigger', driver: rigger.uuid } });
            const rifle = await factory.createWeapon(drone, { skill: 'automatics' });
            const attack = await attackWith(rifle, drone);
            await attack.execute();

            assert.isTrue(attack.pool.changes.some(change => change.name === 'SR5.HotSim' && change.value > 0));
        });

        it('uses the melee skill of the rigger when it is a melee weapon', async () => {
            const rigger = await factory.createRigger({ skills: { blades: 4, gunnery: 1 } });
            const drone = await factory.createDrone({ system: { controlMode: 'remote', driver: rigger.uuid } });
            const sword = await factory.createWeapon(drone, { name: 'Sword', skill: 'blades', category: 'melee' });

            // Blades 4 + Logic 5
            assert.equal((await attackWith(sword, drone)).pool.value, 9);
        });

        it('works with an autosoft for a melee weapon', async () => {
            const drone = await factory.createDrone();
            const sword = await factory.createWeapon(drone, { name: 'Sword', skill: 'blades', category: 'melee' });
            await factory.createAutosoft(drone, 'targeting', { rating: 2, targetWeapon: 'Sword' });

            // Pilot 3 + Targeting 2
            assert.equal((await attackWith(sword, drone)).pool.value, 5);
        });

        it('keeps its own skill in the hands of a character', async () => {
            const rigger = await factory.createRigger({ skills: { automatics: 2, gunnery: 6 } });
            const rifle = await factory.createWeapon(rigger, { skill: 'automatics' });

            // Automatics 2 + Agility 3
            assert.equal((await attackWith(rifle, rigger)).pool.value, 5);
        });

        it('warns when a drone fires it without an autosoft for it', async () => {
            const drone = await factory.createDrone();
            const rifle = await factory.createWeapon(drone);
            await factory.createAutosoft(drone, 'targeting', { rating: 2, targetWeapon: 'Ares Alpha' });

            assert.deepEqual(await collectWarnings(() => attackWith(rifle, drone)), ['SR5.Warnings.DroneNeedsTargetingAutosoft']);

            await factory.createAutosoft(drone, 'targeting', { rating: 2, targetWeapon: 'FN HAR' });
            assert.isEmpty(await collectWarnings(() => attackWith(rifle, drone)));
        });

        it("doesn't warn when a rigger fires it untrained", async () => {
            const rigger = await factory.createRigger();
            const drone = await factory.createDrone({ system: { controlMode: 'remote', driver: rigger.uuid } });
            const rifle = await factory.createWeapon(drone);

            assert.isEmpty(await collectWarnings(() => attackWith(rifle, drone)));
        });
    });

    describe('An autosoft', () => {
        const stealthRating = (drone: SR5Actor) => RiggingRules.getEffectiveAutosoft(drone, 'stealth').rating;

        it('only works for the whole name of a model', async () => {
            const drone = await factory.createDrone({ system: { model: 'GM-Nissan Doberman (Medium)' } });
            const autosoft = await factory.createAutosoft(drone, 'stealth', { targetModel: 'Doberman' });
            assert.equal(stealthRating(drone), 0);

            await autosoft.update({ system: { targetModel: 'gm-nissan doberman (medium) ' } });
            assert.equal(stealthRating(drone), 3);
        });

        it('knows a model by the name of the drone, which Chummer translates', async () => {
            const drone = await factory.createDrone({ system: { model: 'GM-Nissan Doberman (Medium)' } });
            await drone.update({ name: 'GM-Nissan Dobermann (Mittel)' });
            await factory.createAutosoft(drone, 'stealth', { targetModel: 'GM-Nissan Dobermann (Mittel)' });

            assert.equal(stealthRating(drone), 3);
        });

        it('only works for the whole name of a weapon', async () => {
            const drone = await factory.createDrone();
            const pistol = await factory.createWeapon(drone, { name: 'Ares Predator V', skill: 'gunnery' });
            await factory.createAutosoft(drone, 'targeting', { rating: 2, targetWeapon: 'Ares Predator' });

            // Pilot 3 and untrained
            assert.equal((await attackWith(pistol, drone)).pool.value, 2);
        });

        it('knows a renamed weapon by its name in Chummer', async () => {
            const drone = await factory.createDrone();
            const rifle = await factory.createWeapon(drone, { name: 'Betsy', chummerName: 'FN HAR', skill: 'gunnery' });
            await factory.createAutosoft(drone, 'targeting', { rating: 2, targetWeapon: 'FN HAR' });

            // Pilot 3 + Targeting 2
            assert.equal((await attackWith(rifle, drone)).pool.value, 5);
        });

        it('gives way to a better one of the same kind', async () => {
            const drone = await factory.createDrone();
            await factory.createAutosoft(drone, 'stealth', { rating: 1 });
            await factory.createAutosoft(drone, 'stealth', { rating: 3 });
            await factory.createAutosoft(drone, 'stealth', { rating: 2 });

            assert.equal(stealthRating(drone), 3);
            assert.equal(drone.getRollData({ copySystem: true }).skills.active.sneaking.value, 3);
        });

        it("isn't better than the Pilot program that runs it", async () => {
            const drone = await factory.createDrone();
            await factory.createAutosoft(drone, 'stealth', { rating: 6 });

            assert.equal(stealthRating(drone), 3);
            assert.equal(drone.getRollData({ copySystem: true }).skills.active.sneaking.value, 3);
        });

        it('can be better than the Pilot program when an RCC shares it', async () => {
            const rigger = await factory.createRigger();
            const rcc = await factory.createRcc(rigger, { sharing: 1 });
            const drone = await factory.createDrone({ system: { master: rcc.uuid } });
            await factory.createAutosoft(rigger, 'stealth', { rating: 6, technology: { master: rcc.uuid } });

            assert.equal(stealthRating(drone), 6);
            assert.equal(drone.getRollData({ copySystem: true }).skills.active.sneaking.value, 6);
        });

        it('is shared by rating when an RCC runs too many', async () => {
            const rigger = await factory.createRigger();
            const rcc = await factory.createRcc(rigger, { sharing: 1 });
            await factory.createAutosoft(rigger, 'stealth', { rating: 2, technology: { master: rcc.uuid } });
            const best = await factory.createAutosoft(rigger, 'clearsight', { rating: 5, technology: { master: rcc.uuid } });

            assert.deepEqual(RiggingRules.getLoadedRCCAutosofts(rcc).map(item => item.id), [best.id]);
        });

        it('stays on the RCC of a copied rigger', async () => {
            const rigger = await factory.createRigger();
            const rcc = await factory.createRcc(rigger, { sharing: 1 });
            await factory.createAutosoft(rigger, 'stealth', { technology: { master: rcc.uuid } });

            const copy = await SR5Actor.create(rigger.toObject()) as Actor.Stored;
            factory.actors.push(copy);
            const copiedRcc = copy.items.getName('RCC') as SR5Item<'device'>;

            assert.notEqual(copiedRcc.uuid, rcc.uuid);
            assert.lengthOf(RiggingRules.getLoadedRCCAutosofts(copiedRcc), 1);
        });
    });

    describe('The program slots of a drone', () => {
        it('are used by every running program', async () => {
            // Pilot 3 has two slots.
            const drone = await factory.createDrone();
            await factory.createAutosoft(drone, 'stealth');
            await factory.createItem({
                type: 'program',
                name: 'Encryption',
                system: { type: 'common_program', technology: { equipped: true } }
            }, { parent: drone } as Item.ConstructionContext);
            await factory.createItem({
                type: 'program',
                name: 'Armor',
                system: { type: 'hacking_program', technology: { equipped: false } }
            }, { parent: drone } as Item.ConstructionContext);
            await withSheet(drone, element => { assert.notInclude(element.textContent, '3 / 2'); });

            await drone.items.getName('Armor')!.update({ system: { technology: { equipped: true } } });
            await withSheet(drone, element => { assert.include(element.textContent, '3 / 2'); });
        });
    });

    describe('The sheet of a vehicle or rigger', () => {
        it('has no list of shared autosofts without any', async () => {
            const rigger = await factory.createRigger();
            const rcc = await factory.createRcc(rigger, { sharing: 1 });
            const drone = await factory.createDrone();
            await rcc.addSlave(drone);
            const header = '.rcc-shared-autosofts-header';

            await withSheet(drone, element => { assert.isNull(element.querySelector(header)); });

            await factory.createAutosoft(rigger, 'clearsight', { technology: { master: rcc.uuid } });
            await withSheet(drone, element => { assert.isNotNull(element.querySelector(header)); });
        });

        it('rolls the Device Rating twice for a vehicle, and nothing for its armor', async () => {
            const drone = await factory.createDrone({ system: { matrix: { rating: 3 } } } as never);

            await withSheet(drone, async element => {
                const { tests } = await rollDialogs(async () => {
                    element.querySelector<HTMLElement>('button[data-attribute-id="rating"]')!.click();
                    await new Promise(resolve => { setTimeout(resolve, 600); });
                });

                assert.lengthOf(tests, 1);
                assert.equal(tests[0].pool.value, 2 * (drone.system.matrix?.rating ?? 0));
            });
            await withSheet(drone, element => {
                const armor = element.querySelector<HTMLElement>('[data-modifier-tooltip-path="armor.rating"]')!;
                assert.isUndefined(armor.dataset.action);
            });
        });
    });

    describe('A vehicle without a skill', () => {
        const poolOf = async (roll: () => Promise<unknown>) => {
            const { tests } = await rollDialogs(roll);
            assert.lengthOf(tests, 1);
            return tests[0].pool.value;
        };

        it('rolls untrained on autopilot', async () => {
            const drone = await factory.createDrone();

            assert.equal(await poolOf(() => drone.rollSkill('perception')), 2);
            assert.equal(await poolOf(() => drone.rollVehiclePilotByLimit('handling')), 2);
        });

        it('rolls untrained when its driver does not have the skill either', async () => {
            const driver = await factory.createRigger();
            const vehicle = await factory.createDrone({ system: { controlMode: 'manual' } });
            await vehicle.addVehicleDriver(driver.uuid);

            assert.equal(await poolOf(() => vehicle.rollVehiclePilotByLimit('handling')), 2);
        });

        it('rolls untrained for any other skill of an action', async () => {
            const drone = await factory.createDrone();
            const action = await factory.createItem({
                type: 'action', system: { action: { test: 'SuccessTest', skill: 'computer', attribute: 'pilot' } }
            } as never, { parent: drone } as Item.ConstructionContext);

            const test = (await TestCreator.fromItem(action, drone, testOptions))!;
            await test.execute();
            assert.equal(test.pool.value, 2);
        });

        it('rolls its autosoft when Handling is clicked', async () => {
            const drone = await factory.createDrone();
            await factory.createAutosoft(drone, 'maneuvering', { rating: 2 });

            assert.equal(await poolOf(() => drone.rollVehiclePilotByLimit('handling')), 5);
        });

        it('warns for a skill nobody can use untrained', async () => {
            const plane = await factory.createDrone({ system: { vehicleType: 'air' } });
            const warnings = await collectWarnings(() => rollDialogs(() => plane.rollVehiclePilotByLimit('handling')));

            assert.include(warnings, 'SR5.Warnings.SkillCantBeDefault');
        });

        it('gets none when it is created', async () => {
            const vehicle = await factory.createActor({ type: 'vehicle' }, { skipDefaultSkills: false });
            assert.lengthOf(vehicle.itemsForType.get('skill') ?? [], 0);
        });

        it('gets none from the skill set for vehicles', async () => {
            const skillSets = await PackItemFlow.getAllPackSkillSets();
            const vehicle = skillSets.find(({ name }) => name === 'Vehicle')!;
            assert.isEmpty(vehicle.system.set.skills);
            assert.isEmpty(vehicle.system.set.groups);
        });
    });

    describe('The skills on the sheet of a vehicle', () => {
        /** What each row says: its name, source, rating and pool, and if it works. */
        const rowsOf = (element: HTMLElement) => [...element.querySelectorAll<HTMLElement>('.vehicle-skill')].map(row => ({
            name: row.querySelector('.vehicle-skill-name')!.textContent.trim(),
            rating: Number(row.querySelector('.vehicle-skill-rating')!.textContent),
            pool: row.querySelector('.vehicle-skill-pool')!.textContent.trim(),
            problem: row.querySelector<HTMLElement>('.vehicle-skill-problem')?.dataset.tooltip,
            button: row.querySelector<HTMLElement>('[data-action="rollVehicleSkill"]'),
        }));

        const rollRow = async (vehicle: SR5Actor, ...indices: number[]) => {
            const tests: SuccessTest[] = [];
            await withSheet(vehicle, async element => {
                for (const index of indices) {
                    const rolled = await rollDialogs(async () => {
                        rowsOf(element)[index].button!.click();
                        await new Promise(resolve => { setTimeout(resolve, 600); });
                    });
                    tests.push(...rolled.tests);
                }
            });
            return tests;
        };

        it('are the autosofts of a drone on autopilot', async () => {
            const drone = await factory.createDrone();
            await factory.createAutosoft(drone, 'clearsight', { rating: 2, name: 'Eyes' });
            await factory.createAutosoft(drone, 'evasion', { rating: 5, name: 'Dodge' });

            await withSheet(drone, element => {
                const rows = rowsOf(element);
                assert.sameDeepMembers(rows.map(({ name, rating, pool }) => ({ name, rating, pool })), [
                    { name: 'Eyes', rating: 2, pool: '5' },
                    // Its Pilot limits the rating.
                    { name: 'Dodge', rating: 3, pool: '6' },
                ]);
                assert.isTrue(rows.every(({ button, problem }) => button && !problem));
            });
        });

        it('roll the pool they show, with the limit of the vehicle', async () => {
            for (const [autosoftType, limit] of [
                ['clearsight', 'sensor'], ['stealth', 'handling'], ['maneuvering', 'handling'], ['evasion', 'handling']
            ]) {
                const drone = await factory.createDrone();
                await factory.createAutosoft(drone, autosoftType, { rating: 2 });

                const [test, ...others] = await rollRow(drone, 0);
                assert.lengthOf(others, 0, autosoftType);
                assert.equal(test.pool.value, 5, autosoftType);
                assert.equal(test.data.action.limit.attribute, limit, autosoftType);
            }
        });

        it('roll the attack of every weapon a Targeting autosoft is for', async () => {
            const drone = await factory.createDrone();
            await factory.createWeapon(drone, { name: 'LMG' });
            const taser = await factory.createWeapon(drone, { name: 'Taser' });
            await taser.update({ system: { action: { type: 'simple' } } });
            await factory.createAutosoft(drone, 'targeting', { rating: 2, targetWeapon: 'Taser' });

            await withSheet(drone, element => { assert.lengthOf(rowsOf(element), 1); });
            const [test] = await rollRow(drone, 0);
            assert.equal(test.item?.name, 'Taser');
            assert.equal(test.pool.value, 5);
        });

        it('say why an autosoft does not work', async () => {
            const problemsOf = async (vehicle: SR5Actor) => {
                let problems: (string | undefined)[] = [];
                await withSheet(vehicle, element => {
                    const rows = rowsOf(element);
                    assert.isTrue(rows.every(({ button, problem }) => !button === !!problem));
                    problems = rows.map(({ problem }) => problem);
                });
                return problems;
            };
            const text = (key: string) => game.i18n.localize(`SR5.Vehicle.Skills.${key}` as never);

            const rigger = await factory.createRigger();
            const rcc = await factory.createRcc(rigger, { sharing: 1 });
            const drone = await factory.createDrone();
            await rcc.addSlave(drone);
            const link = { technology: { master: rcc.uuid } };
            await factory.createAutosoft(rigger, 'clearsight', { rating: 4, ...link });
            await factory.createAutosoft(rigger, 'stealth', { rating: 2, ...link });
            assert.deepEqual(await problemsOf(drone), [undefined, text('NotShared')]);

            await factory.createAutosoft(drone, 'targeting');
            await factory.createAutosoft(drone, 'maneuvering', { targetModel: 'Other' });
            const own = await problemsOf(drone);
            assert.sameMembers(own as string[], [
                text('NoWeapon'), text('WrongModel'), text('RunsItsOwn'), text('RunsItsOwn')
            ]);
        });

        it('are those of the driver while someone drives', async () => {
            const driver = await factory.createRigger({ skills: { pilot_ground_craft: 4, gunnery: 2, sneaking: 1 } });
            const vehicle = await factory.createDrone({ system: { controlMode: 'remote' } });
            await vehicle.addVehicleDriver(driver.uuid);
            await factory.createAutosoft(vehicle, 'clearsight');

            // Reaction and Agility 3, Logic and Intuition 5. Agility gives way to Logic, and Perception is untrained.
            await withSheet(vehicle, element => {
                assert.deepEqual(rowsOf(element).map(({ rating, pool }) => [rating, pool]), [
                    [4, '7'], [2, '7'], [0, '4'], [1, '6']
                ]);
            });
            const tests = await rollRow(vehicle, 1, 2);
            assert.deepEqual(tests.map(test => test.pool.value), [7, 4]);
        });

        it('change on an open sheet along with the RCC and the driver', async () => {
            const shown = async (element: HTMLElement, wanted: string[]) => {
                const pools = () => rowsOf(element).map(({ pool }) => pool);
                for (let tries = 0; tries < 50 && pools().join() !== wanted.join(); tries++) {
                    await new Promise(resolve => { setTimeout(resolve, 20); });
                }
                assert.deepEqual(pools(), wanted);
            };

            const rigger = await factory.createRigger({ skills: { pilot_ground_craft: 4 } });
            const rcc = await factory.createRcc(rigger, { sharing: 1 });
            await factory.createAutosoft(rigger, 'clearsight', { rating: 2, technology: { master: rcc.uuid } });
            const drone = await factory.createDrone();
            await rcc.addSlave(drone);
            await withSheet(drone, async element => {
                await shown(element, ['5']);
                await rcc.update({ system: { sharing: 0 } });
                await shown(element, ['–']);
            });

            const van = await factory.createDrone({ system: { controlMode: 'manual' } });
            await van.addVehicleDriver(rigger.uuid);
            await withSheet(van, async element => {
                await shown(element, ['7', '2', '4', '2']);
                await rigger.update({ system: { attributes: { reaction: { base: 5 } } } });
                await shown(element, ['9', '2', '4', '2']);
            });
        });

        /** The names of all skills in the order they are shown. */
        const namesOf = (element: HTMLElement) =>
            [...element.querySelectorAll<HTMLElement>('[data-tab="skills"] :is(.vehicle-skill-name, [data-skill-name])')]
                .map(row => row.dataset.skillName ?? row.textContent.trim());

        it('end with every other skill of the vehicle', async () => {
            const drone = await factory.createDrone({ skills: { perception: 3, sneaking: 0 } });
            await factory.createAutosoft(drone, 'clearsight', { rating: 2, name: 'Eyes' });

            await withSheet(drone, element => {
                const [first, ...others] = namesOf(element);
                assert.equal(first, 'Eyes');
                assert.includeMembers(others, ['Perception', 'Sneaking', 'gunnery']);
                assert.notInclude(others, 'perception');
                assert.notInclude(others, 'sneaking');
            });
        });

        it('include the untrained ones of a vehicle nobody drives', async () => {
            const vehicle = await factory.createDrone({ system: { controlMode: 'manual' } });

            await withSheet(vehicle, element => {
                assert.sameMembers(namesOf(element), Object.keys(RiggingRules.VehicleSkillAttributes));
            });
        });

        it('are not repeated when an autosoft stands in for them', async () => {
            const drone = await factory.createDrone();
            await factory.createWeapon(drone, { name: 'LMG' });
            await factory.createAutosoft(drone, 'clearsight', { rating: 2 });
            await factory.createAutosoft(drone, 'targeting', { rating: 2 });

            await withSheet(drone, element => {
                const names = namesOf(element);
                assert.notInclude(names, 'perception');
                assert.notInclude(names, 'gunnery');
                assert.include(names, 'sneaking');
            });
        });

        it('are all searched by one filter above them', async () => {
            const search = async (element: HTMLElement, query: string) => {
                const input = element.querySelector<HTMLInputElement>('#filter-active-skills')!;
                input.value = query;
                input.dispatchEvent(new Event('input', { bubbles: true }));
                await new Promise(resolve => { setTimeout(resolve, 400); });
                return [...element.querySelectorAll<HTMLElement>('[data-tab="skills"] .list-item-container:not(.hidden)')]
                    .map(row => row.querySelector<HTMLElement>('[data-skill-name]')?.dataset.skillName
                        ?? row.querySelector('.vehicle-skill-name')!.textContent.trim());
            };

            const drone = await factory.createDrone();
            await factory.createWeapon(drone, { name: 'LMG' });
            await factory.createAutosoft(drone, 'clearsight', { rating: 2, name: 'Eyes' });
            await factory.createAutosoft(drone, 'targeting', { rating: 2, name: 'Aim' });

            await withSheet(drone, async element => {
                const input = element.querySelector('#filter-active-skills')!;
                const first = element.querySelector('.vehicle-skill')!;
                assert.isOk(input.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING);

                const all = await search(element, '');
                assert.includeMembers(all, ['Eyes', 'Aim', 'sneaking']);
                assert.deepEqual(await search(element, 'Eyes'), ['Eyes']);
                assert.deepEqual(await search(element, 'LMG'), ['Aim']);
                // An autosoft is also found by the skill it stands in for.
                assert.deepEqual(await search(element, game.i18n.localize('SR5.Skill.Gunnery')), ['Aim']);
                assert.deepEqual(await search(element, game.i18n.localize('SR5.Skill.Sneaking')), ['sneaking']);

                // The search stays when the sheet is rendered again.
                await search(element, 'Eyes');
                await drone.sheet!.render({ force: true } as never);
                assert.lengthOf(element.querySelectorAll('.list-item-container:not(.hidden) > .vehicle-skill'), 1);
                assert.sameMembers(await search(element, ''), all);
            });
        });

        it('roll an untrained one with the limit of the vehicle', async () => {
            const drone = await factory.createDrone();

            await withSheet(drone, async element => {
                const { tests: [test] } = await rollDialogs(async () => {
                    element.querySelector<HTMLElement>('[data-skill-name="perception"] [data-action="rollSkill"]')!.click();
                    await new Promise(resolve => { setTimeout(resolve, 600); });
                });
                assert.equal(test.pool.value, 2);
                assert.equal(test.data.action.limit.attribute, 'sensor');
            });
        });
    });

    describe('A PAN', () => {
        it('takes devices, but no programs or SINs', async () => {
            const rigger = await factory.createRigger();
            const rcc = await factory.createRcc(rigger);
            const weapon = await factory.createWeapon(rigger);
            const program = await factory.createAutosoft(rigger, 'clearsight');
            const sin = await factory.createItem({ type: 'sin', name: 'SIN' }, { parent: rigger } as Item.ConstructionContext);

            assert.isTrue(weapon.canBeSlave);
            for (const item of [program, sin as SR5Item]) {
                assert.isFalse(item.canBeSlave);
                assert.isTrue(item.isMatrixDevice);
                await rcc.addSlave(item);
            }
            assert.isEmpty(rcc.slaves);
        });

        it('lets go of a program that is still in it', async () => {
            const rigger = await factory.createRigger();
            const rcc = await factory.createRcc(rigger);
            const program = await factory.createAutosoft(rigger, 'clearsight');
            await NetworkStorage.addSlave(rcc, program);

            await program.disconnectFromNetwork();

            assert.isEmpty(rcc.slaves);
        });

        it('updates the sheet of the master when a device leaves it', async () => {
            const rigger = await factory.createRigger();
            const rcc = await factory.createRcc(rigger);
            const weapon = await factory.createWeapon(rigger);
            await rcc.addSlave(weapon);
            const updated: (string | null)[] = [];
            const hook = Hooks.on('updateItem', (item: Item.Implementation) => { updated.push(item.id); });

            try {
                await MatrixNetworkFlow.removeSlaveFromMaster(weapon);
            } finally {
                Hooks.off('updateItem', hook);
            }

            assert.includeMembers(updated, [rcc.id, weapon.id]);
        });
    });

    describe('The Sharing and Noise Reduction of an RCC', () => {
        it('are whole numbers', async () => {
            const rcc = await factory.createRcc(await factory.createRigger(), { sharing: 1 });

            await rcc.update({ system: { sharing: 1.6, noise_reduction: 2.2 } });

            assert.equal(rcc.system.sharing, 2);
            assert.equal(rcc.system.noise_reduction, 2);
        });

        const rccDialog = () => [...foundry.applications.instances.values()]
            .find(app => app instanceof foundry.applications.api.DialogV2 && app.title === game.i18n.localize('SR5.RCC.EditAllocation'));

        /** Move the slider in the programs tab, answer the dialog when there should be one, and count the chat cards of that. */
        const editAllocation = async (owner: SR5Actor, sharing: number, answer?: 'yes' | 'no' | 'close') => {
            const before = game.messages.size;
            await withSheet(owner, async element => {
                const row = () => element.querySelector<HTMLElement>('[data-tab="programs"] .rcc-allocation')!;
                const slider = () => row().querySelector<HTMLInputElement>('input[type="range"]')!;
                const shown = () => [...row().querySelectorAll('strong')].map(({ textContent }) => Number(textContent));
                const saved = shown();

                slider().value = String(sharing);
                slider().dispatchEvent(new Event('input', { bubbles: true }));
                assert.deepEqual(shown(), answer ? [5 - sharing, sharing] : saved);
                assert.notExists(rccDialog(), 'The dialog opens before the user lets go of the slider');

                slider().dispatchEvent(new Event('change', { bubbles: true }));
                await new Promise(resolve => { setTimeout(resolve, 300); });
                if (!answer) {
                    assert.notExists(rccDialog());
                    return;
                }

                assert.exists(rccDialog());
                if (answer === 'close') await rccDialog()!.close();
                else await clickInDialog(`[data-action="${answer}"]`);
                await new Promise(resolve => { setTimeout(resolve, 500); });

                assert.deepEqual(shown(), answer === 'yes' ? [5 - sharing, sharing] : saved);
                assert.equal(slider().valueAsNumber, answer === 'yes' ? sharing : saved[1]);
            });
            return game.messages.size - before;
        };

        it('are only changed when the user confirms it, with one card', async () => {
            const rigger = await factory.createRigger();
            const rcc = await factory.createRcc(rigger, { sharing: 1, noiseReduction: 4 });

            assert.equal(await editAllocation(rigger, 3, 'yes'), 1);

            assert.equal(rcc.system.sharing, 3);
            assert.equal(rcc.system.noise_reduction, 2);
        });

        it('stay the same when the user cancels', async () => {
            const rigger = await factory.createRigger();
            const rcc = await factory.createRcc(rigger, { sharing: 1, noiseReduction: 4 });

            assert.equal(await editAllocation(rigger, 3, 'no'), 0);

            assert.equal(rcc.system.sharing, 1);
        });

        it('stay the same when the user closes the dialog', async () => {
            const rigger = await factory.createRigger();
            const rcc = await factory.createRcc(rigger, { sharing: 1, noiseReduction: 4 });

            assert.equal(await editAllocation(rigger, 3, 'close'), 0);

            assert.equal(rcc.system.sharing, 1);
        });

        it('keep points nobody has spent when the slider goes back to where it was', async () => {
            const rigger = await factory.createRigger();
            const rcc = await factory.createRcc(rigger, { sharing: 1, noiseReduction: 2 });

            assert.equal(await editAllocation(rigger, 1), 0);

            assert.equal(rcc.system.noise_reduction, 2);
        });

        it('can be changed without any program', async () => {
            // The sheet of this actor hides what is empty.
            const rigger = await factory.createRigger({ system: { category_visibility: { default: false } } });
            const isHidden = (element: HTMLElement) =>
                element.querySelector('nav [data-tab="programs"]')!.classList.contains('hidden');
            await withSheet(rigger, element => { assert.isTrue(isHidden(element)); });

            await factory.createRcc(rigger, { sharing: 1, noiseReduction: 4 });

            await withSheet(rigger, element => { assert.isFalse(isHidden(element)); });
        });

        it('are next to a count of the autosofts that use Sharing', async () => {
            const rigger = await factory.createRigger();
            const rcc = await factory.createRcc(rigger, { sharing: 3, noiseReduction: 2 });
            const autosoft = await factory.createAutosoft(rigger, 'clearsight', {});
            await autosoft.update({ system: { technology: { equipped: true, master: rcc.uuid } } } as never);

            await withSheet(rigger, element => {
                assert.include(element.querySelector('[data-tab="programs"] .list-item-header .list-item-icons label')?.textContent, 'Autosofts (1/3)');
            });
        });
    });

    describe('Autosoft item sheet', () => {
        it('offers the skill an autosoft stands in for', async () => {
            const drone = await factory.createDrone();
            const autosoft = await factory.createAutosoft(drone, 'targeting', { skill: 'automatics' });

            await withSheet(autosoft, element => {
                const select = element.querySelector<HTMLSelectElement>('select[name="system.skill"]');
                assert.equal(select?.value, 'automatics');
            });
        });

        const selected = (element: HTMLElement, field: string) =>
            element.querySelector<HTMLSelectElement>(`select[name="system.${field}"]`)?.value;

        it('keeps a drone model its owner has no drone of', async () => {
            const drone = await factory.createDrone({ system: { model: 'Steel Lynx' } });
            const autosoft = await factory.createAutosoft(drone, 'stealth', { targetModel: 'MCT Fly-Spy' });

            await withSheet(autosoft, element => { assert.equal(selected(element, 'targetModel'), 'MCT Fly-Spy'); });
        });

        it('keeps a weapon its owner has none of', async () => {
            const drone = await factory.createDrone();
            await factory.createWeapon(drone, { name: 'FN HAR' });
            const autosoft = await factory.createAutosoft(drone, 'targeting', { targetWeapon: 'Ares Alpha' });

            await withSheet(autosoft, element => { assert.equal(selected(element, 'targetWeapon'), 'Ares Alpha'); });
        });

        it('offers the weapons of a drone by their name', async () => {
            const drone = await factory.createDrone();
            await factory.createWeapon(drone, { name: 'FN HAR' });
            const autosoft = await factory.createAutosoft(drone, 'targeting');

            await withSheet(autosoft, element => {
                const options = element.querySelectorAll<HTMLOptionElement>('select[name="system.targetWeapon"] option');
                assert.deepEqual([...options].map(option => option.value), ['', 'FN HAR']);
            });
        });

        it('shows the RCC of a copied rigger', async () => {
            const rigger = await factory.createRigger();
            const rcc = await factory.createRcc(rigger, { sharing: 1 });
            await factory.createAutosoft(rigger, 'stealth', { technology: { master: rcc.uuid } });

            const copy = await SR5Actor.create(rigger.toObject()) as Actor.Stored;
            factory.actors.push(copy);

            await withSheet(copy.items.getName('Autosoft')!, element => {
                assert.equal(selected(element, 'technology.master'), copy.items.getName('RCC')!.uuid);
            });
        });
    });
};
