import { SR5Item } from '@/module/item/SR5Item';
import { testActor } from './Examples/TestActor';
import { SR5Actor } from '@/module/actor/SR5Actor';
import { PackItemFlow } from '@/module/item/flows/PackItemFlow';
import { SkillItemFlow } from '@/module/item/flows/SkillItemFlow';
import { SR5TestFactory } from 'src/unittests/utils';
import { QuenchBatchContext } from '@ethaks/fvtt-quench';
import { ImportHelper as IH } from '@/module/apps/itemImport/helper/ImportHelper';
import { CharacterImporter as CI, ImportOptionsType } from '../../module/apps/actorImport/characterImporter/CharacterImporter';
import { ClipParser } from '@/module/apps/actorImport/itemImporter/weaponImport/ClipParser';
import { AmmoParser } from '@/module/apps/actorImport/itemImporter/weaponImport/AmmoParser';
import { WeaponParser } from '@/module/apps/actorImport/itemImporter/weaponImport/WeaponParser';
import { LifestyleParser } from '@/module/apps/actorImport/itemImporter/bioImport/LifestyleParser';
import { ActorImporter } from '@/module/apps/itemImport/apps/ActorImporter';
import { ItemsParser } from '@/module/apps/actorImport/itemImporter/ItemsParser';
import { ActorSchema } from '@/module/apps/actorImport/ActorSchema';
import { FLAGS, SYSTEM_NAME } from '@/module/constants';

export const characterImporterTesting = (context: QuenchBatchContext) => {
    const factory = new SR5TestFactory();
    const { describe, it, after } = context;
    const assert: Chai.AssertStatic = context.assert;

    let actor: SR5Actor<'character'> | null;
    let vehicles: SR5Actor<'vehicle'>[] = [];
    const character = testActor.characters.character;

    after(async () => { await factory.destroy(); });

    const importOptions = {
        armor: true,
        contacts: true,
        cyberware: true,
        equipment: true,
        lifestyles: true,
        metamagics: true,
        echoes: true,
        powers: true,
        qualities: true,
        rituals: true,
        spells: true,
        vehicles: true,
        weapons: true,
    } satisfies ImportOptionsType;

    describe('Character Importer', () => {
        it('Should import a chummer character', async function () {
            // Importing a full character (items, vehicle, etc.) can exceed the batch's default timeout.
            this.timeout(20000);

            [actor, ...vehicles] = await CI.import(character, {
                ...importOptions,
                folderId: await factory.getOrCreateFolderId('Actor'),
            });
            assert.notEqual(actor, null, 'Actor not created');
            factory.actors.push(actor as Actor.Stored<'character'>, ...vehicles as Actor.Stored<'vehicle'>[]);
            assert.lengthOf(vehicles, 1, 'Vehicle not created');
        });

        it('Should have the correct attributes and limits', () => {
            if (!actor) throw new Error('No actor created');

            assert.strictEqual(actor.name, character.name, 'Name');
            assert.strictEqual(actor.system.limits.physical.value, Number(character.limitphysical), 'Physical Limit');
            assert.strictEqual(actor.system.limits.mental.value, Number(character.limitmental), 'Mental Limit');

            // Must have Glamour data to have a social limit, otherwise it's not imported and defaults to 6.
            assert.strictEqual(actor.system.limits.social.value, Number(character.limitsocial), 'Social Limit');
            assert.strictEqual(actor.system.limits.astral.value, Number(character.limitastral), 'Astral Limit');

            for (const attr of Object.values(character.attributes[1].attribute)) {
                const parsedName = CI.parseAttName(attr.name_english);
                if (!parsedName) continue;

                console.log(parsedName, actor.system.attributes[parsedName], attr.total);
                assert.strictEqual(actor.system.attributes[parsedName].value, Number(attr.total), `Attribute ${parsedName}`);
            }
        });

        it('Should import the magical type', () => {
            if (!actor) throw new Error('No actor created');
            assert.strictEqual(actor.system.magic.type, 'mystic_adept', 'Chummer flags mystic adepts as magician and adept');

            const chummer = (flags: Record<string, string>, qualities: string[] = []) => ({
                ...flags,
                qualities: { quality: qualities.map(name => ({ name_english: name })) },
            }) as any;
            assert.strictEqual(CI.parseMagicalType(chummer({ magician: 'True', adept: 'False' })), 'magician');
            assert.strictEqual(CI.parseMagicalType(chummer({ magician: 'False', adept: 'True' })), 'adept');
            assert.strictEqual(
                CI.parseMagicalType(chummer({ magician: 'True', adept: 'False' }, ['Aspected Magician'])),
                'aspected_magician',
            );
        });

        it('Should have the correct skills', async () => {
            if (!actor) throw new Error('No actor created');

            const skills = IH.getArray(character.skills.skill);
            const languageSkills: typeof skills = [];
            const knowledgeSkills: typeof skills = [];
            const activeSkills: typeof skills = [];

            for (const skill of skills) {
                if (skill.islanguage === 'True') {
                    languageSkills.push(skill);
                } else if (skill.knowledge === 'True') {
                    knowledgeSkills.push(skill);
                } else {
                    activeSkills.push(skill);
                }
            }

            for (const skill of activeSkills) {
                const skillName = CI.parseSkillName(skill.name_english);
                const parsedSkill = actor.system.skills.active[skillName];
                assert.strictEqual(parsedSkill.value, Number(skill.rating), `Error Active Skill ${skill.name_english}`);
                assert.lengthOf(parsedSkill.specs, IH.getArray(skill.skillspecializations).length);
            }

            for (const skill of languageSkills) {
                const skillName = skill.name;
                const parsedSkill = Object.values(actor.system.skills.language).find(s => s.name === skillName)!;
                const expectedRating = String(skill.isnativelanguage) === 'True' ? 12 : Number(skill.rating);
                assert.strictEqual(parsedSkill.value, expectedRating, `Error Language Skill ${skill.name_english}`);
                assert.lengthOf(parsedSkill.specs, IH.getArray(skill.skillspecializations).length);
            }

            for (const skill of knowledgeSkills) {
                const skillName = skill.name;
                const skillGroupName = skill.skillcategory_english.toLowerCase() as keyof SR5Actor['system']['skills']['knowledge'];
                const skillGroup = actor.system.skills.knowledge[skillGroupName];
                if (!skillGroup) continue;

                const parsedSkill = Object.values(skillGroup).find(s => s.name === skillName)!;
                assert.strictEqual(parsedSkill.value, Number(skill.rating), `Error Knowledge Skill ${skill.name_english}`);
                assert.lengthOf(parsedSkill.specs, IH.getArray(skill.skillspecializations).length);
            }
        });

        it('Should only group skills of skill groups the character owns', () => {
            if (!actor) throw new Error('No actor created');

            assert.strictEqual(actor.system.skills.active.con.group, 'Acting');
            assert.strictEqual(actor.system.skills.active.blades.group, '');
            assert.strictEqual(actor.system.skills.active.archery.group, '');
        });

        it('Should have the correct item number', async () => {
            if (!actor) throw new Error('No actor created');

            const skills = IH.getArray(character.skills.skill);
            const skillGroups = IH.getArray(character.skills.skillgroup).filter(group => String(group.isbroken) !== 'True');
            const importedSkillSet = await fromUuid(actor.system.skillset) as SR5Item<'skill'> | null;

            let seededSkillCount = 0;
            let seededGroupCount = 0;
            const seededSkillKeys = new Set<string>();
            const seededGroupNames = new Set<string>();
            if (importedSkillSet) {
                const seededSkills = await PackItemFlow.prepareSkillsForSkillSet(importedSkillSet);
                const seededGroups = await PackItemFlow.prepareSkillGroupsForSkillSet(importedSkillSet);

                seededSkillCount = seededSkills.length;
                seededGroupCount = seededGroups.length;

                for (const seededSkill of seededSkills) {
                    const seededCategory = foundry.utils.getProperty(seededSkill, 'system.skill.category') as string | undefined;
                    const seededKey = SkillItemFlow.skillNameByCategoryKey(seededSkill.name ?? '', seededCategory);
                    if (seededKey) seededSkillKeys.add(seededKey);
                }

                for (const seededGroup of seededGroups) {
                    if (seededGroup.name) seededGroupNames.add(seededGroup.name.trim().toLowerCase());
                }
            }

            const extraImportedSkills = (skills as Array<{
                islanguage?: string;
                knowledge?: string;
                name?: string;
                name_english?: string;
            }>).filter(skill => {
                let category: 'active' | 'language' | 'knowledge' = 'active';
                let skillName = skill.name_english ?? skill.name ?? '';

                if (skill.islanguage === 'True') {
                    category = 'language';
                    skillName = skill.name ?? skill.name_english ?? '';
                } else if (skill.knowledge === 'True') {
                    category = 'knowledge';
                    skillName = skill.name ?? skill.name_english ?? '';
                }

                const skillKey = SkillItemFlow.skillNameByCategoryKey(skillName, category);
                return !skillKey || !seededSkillKeys.has(skillKey);
            }).length;

            const extraImportedGroups = skillGroups.filter(group => {
                const groupName = (group.name_english || group.name).trim().toLowerCase();
                return !seededGroupNames.has(groupName);
            }).length;

            const itemCount = IH.getArray(character.qualities.quality).length
                            + IH.getArray(character.contacts.contact).length
                            + IH.getArray(character.weapons.weapon).length
                            + IH.getArray(character.gears.gear).length
                            + IH.getArray(character.armors.armor).length
                            + IH.getArray(character.cyberwares.cyberware).length
                            + IH.getArray(character.spells.spell).length
                            + IH.getArray(character.powers.power).length
                            + IH.getArray(character.lifestyles.lifestyle).length
                            + IH.getArray(character.complexforms.complexform).length
                            + seededGroupCount
                            + seededSkillCount
                            + extraImportedGroups
                            + extraImportedSkills;
            
            assert.strictEqual(actor.items.size, itemCount, 'Item count');
        });

        it('Should have the correct weapon', () => {
            if (!actor) throw new Error('No actor created');
            const weapon = actor.items.find(i => i.name === 'Ruger Super Warhawk') as SR5Item<'weapon'>;
            if (!weapon) throw new Error('Weapon not found');

            //general info
            assert.strictEqual(weapon.type, 'weapon');

            //action
            assert.strictEqual(weapon.system.action.attribute, 'agility');
            assert.strictEqual(weapon.system.action.damage.base, 9);
            assert.strictEqual(weapon.system.action.damage.ap.base, -2);
            assert.strictEqual(weapon.system.action.damage.type.base, 'physical');
            assert.strictEqual(weapon.system.action.limit.base, 5);
            assert.strictEqual(weapon.system.action.type, 'varies');
            assert.strictEqual(weapon.system.action.test, 'RangedAttackTest');
            assert.strictEqual(weapon.system.action.opposed.test, 'PhysicalDefenseTest');
            assert.strictEqual(weapon.system.action.opposed.resist.test, 'PhysicalResistTest');

            //category
            assert.strictEqual(weapon.system.category, 'range');

            //import flags
            assert.strictEqual(weapon.system.importFlags?.isFreshImport, true);

            //range
            assert.strictEqual(weapon.system.range.ranges.extreme, 60);
            assert.strictEqual(weapon.system.range.ranges.long, 40);
            assert.strictEqual(weapon.system.range.ranges.medium, 20);
            assert.strictEqual(weapon.system.range.ranges.short, 5);
            assert.strictEqual(weapon.system.range.modes.single_shot, true);

            //embedded items
            assert.strictEqual(IH.getArray(weapon.flags.shadowrun5e?.embeddedItems).length, 1);
        });

        it('Should import strength-based weapon damage from raw Chummer damage', () => {
            if (!actor) throw new Error('No actor created');
            const weapon = actor.items.find(i => i.name === 'Unarmed Attack') as SR5Item<'weapon'>;
            if (!weapon) throw new Error('Weapon not found');

            assert.strictEqual(weapon.system.action.damage.base, 0);
            assert.strictEqual(weapon.system.action.damage.attribute, 'strength');
            assert.strictEqual(weapon.system.action.damage.type.base, 'stun');
        });

        it('Should have the correct vehicles', () => {
            const vehicle = vehicles[0];
            if (!vehicle) throw new Error('No vehicle created');

            assert.strictEqual(vehicle.name, 'Evo Falcon-EX', 'Name');
            assert.strictEqual(vehicle.system.vehicle_stats.pilot.value, 1, 'Pilot');
            assert.strictEqual(vehicle.system.vehicle_stats.handling.value, 3, 'Handling');
            assert.strictEqual(vehicle.system.vehicle_stats.off_road_handling.value, 5, 'Off-road Handling');
            assert.strictEqual(vehicle.system.vehicle_stats.speed.value, 2, 'Speed');
            assert.strictEqual(vehicle.system.vehicle_stats.off_road_speed.value, 3, 'Off-road Speed');
            assert.strictEqual(vehicle.system.vehicle_stats.acceleration.value, 1, 'Acceleration');
            assert.strictEqual(vehicle.system.vehicle_stats.off_road_acceleration.value, 2, 'Off-road Acceleration');
            assert.strictEqual(vehicle.system.attributes.body.value, 7, 'Body');
            assert.strictEqual(vehicle.system.armor.rating.value, 9, 'Armor');
            assert.strictEqual(vehicle.system.vehicle_stats.sensor.value, 1, 'Sensor');
            assert.strictEqual(vehicle.system.vehicle_stats.seats.value, 2, 'Seats');
            assert.strictEqual(vehicle.system.availability.value, 0, 'Availability');
            assert.strictEqual(vehicle.system.availability.label, '0', 'Availability label');
            assert.strictEqual(vehicle.system.cost, 10000, 'Cost');
            assert.strictEqual(vehicle.system.importFlags?.isFreshImport, true, 'Vehicle import flag');
            assert.strictEqual(vehicle.system.importFlags?.category, 'Bikes', 'Vehicle category import flag');

            const nonSkillItems = vehicle.items.filter(item => !item.isType('skill'));
            assert.strictEqual(nonSkillItems.length, 2, 'Non-skill item count');
        });
    });

    describe('Imported ammunition damage', () => {
        // Chummer's export strings, with the sign of the DV modifier. SR5 p. 433
        const cases = [
            { text: '-2S(e)', damage: -2, type: 'stun', element: 'electricity' },
            { text: '+2P(f)', damage: 2, type: 'physical', element: '' },
            { text: '-1', damage: -1, type: 'physical', element: '' },
            { text: '+0', damage: 0, type: 'physical', element: '' },
        ];

        for (const { text, damage, type, element } of cases) {
            it(`reads ${text} from gear ammo and from a weapon clip`, async () => {
                const [gear] = await new AmmoParser().parseItems([{
                    name: '#QUENCH Ammo', name_english: '#QUENCH Ammo',
                    weaponbonusdamage_english: text,
                }] as any);
                const [clip] = await new ClipParser({ currentammo: '' } as any).parseItems([{
                    name: '#QUENCH Clip', english_name: '#QUENCH Clip', count: '10',
                    ammotype: { weaponbonusdamage: text, weaponbonusdamage_english: text },
                }] as any);

                for (const item of [gear, clip]) {
                    assert.strictEqual(item.system.damage, damage);
                    assert.strictEqual(item.system.damageType, type);
                    assert.strictEqual(item.system.element, element);
                }
            });
        }
    });

    describe('Imported ammunition counts', () => {
        const revolver = IH.getArray(character.weapons?.weapon).find(weapon => weapon.name === 'Ruger Super Warhawk')!;
        const parseWeapon = async (ammo: object) => {
            const [weapon] = await new WeaponParser().parseItems([{ ...revolver, ...ammo }] as any);
            return weapon;
        };

        it('keeps a gun empty when its loaded clip has no rounds left', async () => {
            const weapon = await parseWeapon({
                currentammo: '#QUENCH Ammo', availableammo: '12',
                clips: { clip: { name: '#QUENCH Ammo', english_name: '#QUENCH Ammo', count: '0' } },
            });

            assert.strictEqual(weapon.system.ammo.current.value, 0);
            assert.strictEqual(weapon.system.ammo.current.max, 6);
            assert.strictEqual(weapon.system.ammo.spare_clips.value, 2);

            const [clip] = IH.getArray(weapon.flags.shadowrun5e.embeddedItems).filter(item => item.type === 'ammo');
            assert.strictEqual((clip.system as Item.SystemOfType<'ammo'>).technology.quantity, 0);
        });

        it('takes the rounds of the loaded clip', async () => {
            const weapon = await parseWeapon({
                currentammo: '#QUENCH Ammo', availableammo: '4',
                clips: { clip: { name: '#QUENCH Ammo', english_name: '#QUENCH Ammo', count: '4' } },
            });

            assert.strictEqual(weapon.system.ammo.current.value, 4);
            assert.strictEqual(weapon.system.ammo.current.max, 6);
        });

        it('fills a gun without clip data', async () => {
            const weapon = await parseWeapon({ currentammo: 'None', availableammo: '0', clips: null });

            assert.strictEqual(weapon.system.ammo.current.value, 6);
            assert.strictEqual(weapon.system.ammo.current.max, 6);
        });
    });

    describe('Imported lifestyles', () => {
        const parseLifestyle = async (data: object) => {
            const [lifestyle] = await new LifestyleParser().parseItems([{
                name: '#QUENCH Lifestyle', baselifestyle: 'Medium', totalmonthlycost: '0', purchased: 'False', ...data,
            }] as any);
            return lifestyle;
        };

        // Chummer writes amounts in the number format of the character's language.
        const costs = [
            { text: '5,000', cost: 5000 },
            { text: '5.000', cost: 5000 },
            { text: '5\u00a0000', cost: 5000 },
            { text: '1,234.5', cost: 1234.5 },
            { text: '1.234.567,25', cost: 1234567.25 },
            { text: '300', cost: 300 },
        ];

        for (const { text, cost } of costs) {
            it(`reads a monthly cost of ${text}`, async () => {
                const lifestyle = await parseLifestyle({ totalmonthlycost: text });
                assert.strictEqual(lifestyle.system.cost, cost);
            });
        }

        it('names an unnamed lifestyle after its type', async () => {
            for (const name of [null, '']) {
                const lifestyle = await parseLifestyle({ name });
                assert.strictEqual(lifestyle.name, 'Medium');
            }
        });

        it('keeps the name the player gave', async () => {
            const lifestyle = await parseLifestyle({ name: '#QUENCH Penthouse' });
            assert.strictEqual(lifestyle.name, '#QUENCH Penthouse');
        });
    });

    describe('Imported initiative', () => {
        const importCharacter = async (changes: Record<string, unknown>, options: ImportOptionsType = {}) => {
            const data = {
                ...foundry.utils.deepClone(character),
                critter: 'False',
                ...changes,
            } as unknown as ActorSchema;
            const [imported] = await CI.import(data, { ...options, folderId: await factory.getOrCreateFolderId('Actor') });
            factory.actors.push(imported as Actor.Stored<'character'>);
            return imported;
        };

        /** Import a character owning one rating 2 ware, found in a temporary compendium. */
        const importWithWare = async (
            effect: { key: string, value: string }[],
            changes: Record<string, unknown>,
        ) => {
            const pack = await foundry.documents.collections.CompendiumCollection.createCompendium(
                { type: 'Item', label: 'Quench Initiative', name: 'quench-initiative' });
            const order = game.settings.get(SYSTEM_NAME, FLAGS.ImporterCompendiumOrder);

            try {
                // The shape the item importer gives its compendium entries.
                await SR5Item.create({
                    name: '#QUENCH Ware',
                    type: 'cyberware',
                    flags: { shadowrun5e: { embeddedItems: [] } },
                    effects: [{
                        name: '#QUENCH Ware',
                        system: {
                            targets: [{ id: 'actor', name: 'Actor', applyTo: 'actor' }],
                            changes: effect.map(change => ({ ...change, type: 'add', target: 'actor' })),
                        },
                    }],
                } as any, { pack: pack.collection });
                await game.settings.set(SYSTEM_NAME, FLAGS.ImporterCompendiumOrder, [pack.collection]);

                const ware = {
                    ...foundry.utils.deepClone(IH.getArray(character.cyberwares!.cyberware)[0]),
                    name: '#QUENCH Ware', name_english: '#QUENCH Ware', fullname: '#QUENCH Ware',
                    sourceid: '', suid: undefined, improvementsource: 'Cyberware', rating: '2', children: null,
                };

                return await importCharacter({ ...changes, cyberwares: { cyberware: [ware] } }, { cyberware: true });
            } finally {
                await game.settings.set(SYSTEM_NAME, FLAGS.ImporterCompendiumOrder, order);
                await pack.deleteCompendium();
            }
        };

        const initiativeFix = (imported: SR5Actor) =>
            imported.effects.find(effect => effect.name === 'Initiative Fixes on Import');

        it('leaves augmentation dice to the imported ware', async function () {
            this.timeout(20000);

            // Wired Reflexes 2, which also raises Reaction.
            const attributes = foundry.utils.deepClone(character.attributes);
            const reaction = attributes[1].attribute.find(att => att.name_english === 'REA')! as { base: string, total: string };
            reaction.total = String(Number(reaction.base) + 2);

            const imported = await importWithWare(
                ['system.initiative.meatspace.dice', 'system.attributes.reaction']
                    .map(key => ({ key, value: '@system.technology.rating' })),
                { attributes, initdice: '3', initbonus: '0' },
            );
            const { dice, constant } = imported.system.initiative.meatspace!;

            assert.strictEqual(dice.base, 1);
            assert.strictEqual(constant.base, 0);
            assert.strictEqual(dice.value, 3);
            assert.isUndefined(initiativeFix(imported));
        });

        // Chummer exports no initiative bonus below zero.
        it('keeps the initiative penalty of an imported item', async function () {
            this.timeout(20000);

            const imported = await importWithWare(
                [{ key: 'system.initiative.meatspace.constant', value: '-1' }],
                { initdice: '1', initbonus: '0' },
            );
            const { constant } = imported.system.initiative.meatspace!;
            const { reaction, intuition } = imported.system.attributes;

            assert.strictEqual(constant.value, reaction.value + intuition.value - 1);
            assert.isUndefined(initiativeFix(imported));
        });

        // Critter metatypes and items without a compendium entry bring no effect of their own.
        it('keeps the Chummer totals that no imported item provides', async () => {
            const imported = await importCharacter({ critter: 'True', initdice: '3', initbonus: '2' });
            const { dice, constant } = imported.system.initiative.meatspace!;
            const { reaction, intuition } = imported.system.attributes;

            assert.strictEqual(dice.base, 1);
            assert.strictEqual(dice.value, 3);
            assert.strictEqual(constant.base, 0);
            assert.strictEqual(constant.value, reaction.value + intuition.value + 2);
        });

        // SR5 p. 159
        it('takes the Matrix initiative dice from the cold-sim value', async () => {
            const imported = await importCharacter({ matrixarinitdice: '1', matrixcoldinitdice: '3' });

            assert.strictEqual(imported.system.initiative.matrix.dice.value, 3);
        });
    });

    describe('Metamagic and echo options', () => {
        const chummerChar = {
            metamagics: {
                metamagic: [
                    { name: '#QUENCH Metamagic', improvementsource: 'Metamagic' },
                    { name: '#QUENCH Echo', improvementsource: 'Echo' },
                ],
            },
        };

        for (const option of ['metamagics', 'echoes'] as const) {
            it(`imports only ${option} when only that is selected`, async () => {
                const items = await new ItemsParser().parse(
                    foundry.utils.deepClone(chummerChar) as unknown as ActorSchema, { [option]: true });

                assert.deepEqual(items.map(item => item.type), [option === 'echoes' ? 'echo' : 'metamagic']);
            });
        }
    });

    describe('Import window', () => {
        it('imports metamagics and echoes as separate options', async () => {
            const original = ActorImporter.importActorData;
            let received: ImportOptionsType | undefined;
            ActorImporter.importActorData = (async (_data: ActorSchema, options: ImportOptionsType) => {
                received = options;
            }) as unknown as typeof ActorImporter.importActorData;

            const app = new ActorImporter();
            try {
                await app.render({ force: true });
                const option = (field: string) => app.element.querySelector<HTMLInputElement>(`input[data-field="${field}"]`);
                assert.isTrue(option('metamagics')?.checked, 'Metamagics option');
                assert.isTrue(option('echoes')?.checked, 'Echoes option');
                option('echoes')!.click();

                app.element.querySelector<HTMLTextAreaElement>('#chummer-input')!.value =
                    JSON.stringify({ characters: { character: { name: '#QUENCH' } } });
                app.element.querySelector<HTMLButtonElement>('button[data-action="import"]')!.click();
                for (let i = 0; i < 50 && !received; i++)
                    await new Promise(resolve => setTimeout(resolve, 50));

                assert.isTrue(received?.metamagics);
                assert.isFalse(received?.echoes);
            } finally {
                ActorImporter.importActorData = original;
                if (app.rendered) await app.close();
            }
        });
    });
};
