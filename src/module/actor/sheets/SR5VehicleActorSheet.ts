import { SR5Actor } from "../SR5Actor";
import { SR5Item } from '../../item/SR5Item';
import { MatrixNetworkFlow } from "@/module/item/flows/MatrixNetworkFlow";
import { MatrixActorSheetData, SR5MatrixActorSheet } from '@/module/actor/sheets/SR5MatrixActorSheet';
import { Helpers } from '@/module/helpers';
import { MatrixRules } from '@/module/rules/MatrixRules';
import { TestCreator } from '@/module/tests/TestCreator';
import { RiggingRules } from '@/module/rules/RiggingRules';
import { PackItemFlow } from "@/module/item/flows/PackItemFlow";
import { VehicleSkillFlow, type VehicleSkills } from '@/module/actor/flows/VehicleSkillFlow';
import { SheetFlow } from '@/module/flows/SheetFlow';
import { RiggerFlow } from '@/module/flows/RiggerFlow';
import { isElementInstance } from '@/module/utils/dom';
import { matchesFuzzyQuery } from '@/module/utils/fuzzySearch';

interface VehicleSheetDataFields extends MatrixActorSheetData {
    isVehicle: boolean;
    vehicle: {
        driver: SR5Actor|undefined,
        master: SR5Item | undefined
    };
    modifications: SR5Item<'modification'>[];
    vehicleSkills: VehicleSkills;
    autosoftInfo: {
        maxSlots: number;
        runningCount: number;
        isOverSlots: boolean;
    };
}

export class SR5VehicleActorSheet extends SR5MatrixActorSheet<VehicleSheetDataFields> {
    /**
     * Vehicle actors will handle these item types specifically.
     *
     * All others will be collected within the gear tab.
     *
     * @returns An array of item types from the template.json Item section.
     */
    override getHandledItemTypes(): Item.ConfiguredSubType[] {
        const itemTypes = super.getHandledItemTypes();

        return [
            ...itemTypes,
            'program',
        ];
    }

    static override DEFAULT_OPTIONS = {
        actions: {
            rollAttribute: SR5VehicleActorSheet.#rollVehicleAttribute,
            rollSkill: SR5VehicleActorSheet.#rollOtherSkill,
            rollVehicleSkill: SR5VehicleActorSheet.#rollVehicleSkill,
            pickDriver: SR5VehicleActorSheet.#pickDriver,
            connectToDriver: SR5VehicleActorSheet.#connectToDriver,
            removeMaster: SR5VehicleActorSheet.#removeMaster,
            removeVehicleDriver: SR5VehicleActorSheet.#removeVehicleDriver,
            toggleChaseEnvironment: SR5VehicleActorSheet.#toggleChaseEnvironment,
            toggleOffRoad: SR5VehicleActorSheet.#toggleOffRoad,
        }
    }

    /**
     * Vehicle actors will always show these item types.
     *
     * For more info see into super.getInventoryItemTypes jsdoc.
     *
     * @returns An array of item types from the template.json Item section.
     */
    override getInventoryItemTypes(): Item.ConfiguredSubType[] {
        const itemTypes = super.getInventoryItemTypes();

        return [
            ...itemTypes,
            'weapon',
            'ammo',
            'armor',
            'bioware',
            'cyberware',
            'device',
            'equipment',
            'modification',
        ];
    }

    override async _prepareContext(options: Parameters<SR5MatrixActorSheet["_prepareContext"]>[0]) {
        const data = await super._prepareContext(options);

        // Vehicle actor type specific fields.
        data.vehicle = this._prepareVehicleFields();
        data.modifications = this._prepareEquippedModifications();
        data.isVehicle = true;
        data.vehicleSkills = VehicleSkillFlow.prepareSkills(this.actor.asType('vehicle')!);

        const maxSlots = RiggingRules.getMaxAutosoftSlots(this.actor);
        const runningCount = RiggingRules.getRunningPrograms(this.actor).length;

        data.autosoftInfo = {
            maxSlots,
            runningCount,
            isOverSlots: runningCount > maxSlots
        };

        return data;
    }

    protected override async _getMatrixPackActions() {
        // filter out illegal actions from the matrix actions
        return (await PackItemFlow.getMatrixPackActions()).filter((action) => {
            const { attribute, attribute2, limit } = TestCreator.getActionForActor(action, this.actor);
            return !MatrixRules.isIllegalAction(
                attribute as Shadowrun.ActorAttribute,
                attribute2 as Shadowrun.ActorAttribute,
                limit.attribute as Shadowrun.ActorAttribute,
            );
        });
    }

    override async _processSubmitData(
        ...[event, form, submitData, options]: Parameters<SR5MatrixActorSheet['_processSubmitData']>
    ) {
        const systemData = submitData.system as Record<string, unknown> | undefined;
        const nextMode = (submitData['system.controlMode'] ?? systemData?.controlMode) as
            Actor.SystemOfType<'vehicle'>['controlMode'] | undefined;
        const prevMode = this.actor.system.controlMode;

        if (nextMode && nextMode !== prevMode && (nextMode === 'rigger' || prevMode === 'rigger')) {
            delete submitData['system.controlMode'];
            if (systemData) delete systemData.controlMode;

            const result = await super._processSubmitData(event, form, submitData, options);

            if (nextMode === 'rigger') {
                const driver = this.actor.getVehicleDriver();
                if (driver) await RiggerFlow.jumpIn(driver, this.actor);
                else ui.notifications.error('SR5.Errors.NoDriverSelectedForJumpIn', { localize: true });
            } else {
                await RiggerFlow.jumpOut(this.actor, { targetMode: nextMode });
            }
            // Neither has to work out, so show the mode the vehicle really is in.
            void this.render();
            return result;
        }

        return await super._processSubmitData(event, form, submitData, options);
    }

    override async _onDropActor(event: DragEvent, actor: SR5Actor) {
        if (!actor.uuid) return null;
        await this.actor.addVehicleDriver(actor.uuid);
        return null;
    }

    override async _onDropItem(event: DragEvent, item: SR5Item) {
        if (item.canBeMaster) {
            await this.actor.connectNetwork(item);
            return null;
        }

        return super._onDropItem(event, item);
    }

    _prepareVehicleFields() {
        const driver = this.actor.getVehicleDriver();

        const master = this.actor.master || undefined;

        return {
            driver,
            master,
        };
    }

    /**
     * Allow gear (vehicle) modification to lie around in inventory while still allowing calculations around equipped modifications.
     */
    _prepareEquippedModifications() {
        return this.actor.itemsForType.get('modification')?.filter(item => item.isEquipped()) || [];
    }

    static override TABS = {
        ...super.TABS,
        primary: {
            initial: 'skills',
            labelPrefix: 'SR5.Tabs.Actor',
            tabs: [
                { id: 'actions', label: 'SR5.Tabs.Actor.Actions', cssClass: '' },
                { id: 'skills', label: 'SR5.Tabs.Actor.Vehicle', cssClass: '' },
                { id: 'inventory', label: 'SR5.Tabs.Actor.Inventory', cssClass: '' },
                { id: 'matrix', label: 'SR5.Tabs.Actor.Matrix', cssClass: '' },
                { id: 'effects', label: 'SR5.Tabs.Actor.Effects', cssClass: '' },
                { id: 'description', label: '', icon: 'far fa-info', tooltip: 'SR5.Tooltips.Actor.Description', cssClass: 'skinny' },
                { id: 'misc', label: '', icon: 'fas fa-gear', tooltip: 'SR5.Tooltips.Actor.MiscConfig', cssClass: 'skinny' },
            ]
        },
    }

    static override PARTS = {
        ...super.PARTS,
        matrix: {
            template: SheetFlow.templateBase('actor/tabs/matrix'),
            scrollable: [
                '#matrix-actions-scroll',
                '#marked-icons-scroll' ,
                '#owned-icons-scroll',
                '#network-icons-scroll',
                '#programs-scroll',
            ]
        },
        skills: {
            template: SheetFlow.templateBase('actor/tabs/vehicle-skills'),
            templates: [...SheetFlow.templateActorSystemParts(
                'active-skills', 'vehicle-skills-list', 'vehicle-attributes', 'vehicle-paired-attribute'
            ), ...SheetFlow.templateListItem('skill')],
            scrollable: ['#active-skills-scroll', '#vehicle-skills-scroll']
        },
        inventory: {
            template: SheetFlow.templateBase('actor/tabs/inventory'),
            scrollable: ['.scrollable']
        },
    }


    /**
     * Connect to the PAN of the Driver
     * @param event
     */
    static async #connectToDriver(this: SR5VehicleActorSheet, event: PointerEvent) {
        event.preventDefault();
        if (!isElementInstance(event.target, HTMLElement)) return;
        const driver = this.actor.getVehicleDriver();
        if (driver) {
            const device = driver.getMatrixDevice();
            if (device) {
                await device.addSlave(this.actor);
                void this.render({ force: false });
            } else {
                ui.notifications.error("No Device found on Driver")
            }
        } else {
            ui.notifications.error("No Driver found")
        }
    }

    static async #pickDriver(this: SR5VehicleActorSheet, event: Event) {
        event.preventDefault();
        const actors = Helpers.getControlledTokenActors();
        if (actors.length > 0) {
            // pick the first controlled actor
            const actor = actors[0];
            if (!actor.uuid) return;
            await this.actor.addVehicleDriver(actor.uuid);
            void this.render();
        }

    }

    static async #removeVehicleDriver(this: SR5VehicleActorSheet, event: Event) {
        event.preventDefault();
        await this.actor.removeVehicleDriver();
        void this.render();
    }

    static async #toggleChaseEnvironment(this: SR5VehicleActorSheet, event: Event) {
        event.preventDefault();
        const environment = this.actor.system.environment === 'handling' ? 'speed' : 'handling';
        await this.actor.update({system: { environment }});
    }

    static async #toggleOffRoad(this: SR5VehicleActorSheet, event: Event) {
        event.preventDefault();
        const isOffRoad = !this.actor.system.isOffRoad;
        await this.actor.update({system: { isOffRoad }});
    }

    static async #rollVehicleAttribute(this: SR5VehicleActorSheet, event: PointerEvent) {
        event.preventDefault();
        if (!isElementInstance(event.target, HTMLElement)) return;

        const attribute = event.target?.closest<HTMLElement>('[data-attribute-id]')?.dataset?.attributeId;
        if (!attribute) return;

        const limit = attribute.includes('speed') ? 'speed' :
                      attribute.includes('handling') ? 'handling' : undefined;

        if (limit) {
            await this.actor.rollVehiclePilotByLimit(limit, { event });
        } else if (attribute === 'rating') {
            await this.actor.rollDeviceRating({ event });
        } else {
            // fallback to normal attribute roll if no limit could be found
            await this.actor.rollAttribute(attribute, { event });
        }
    }

    /** The autosofts and the skills of the driver are searched along with the skills of the vehicle. */
    override _filterActiveSkillsElements() {
        super._filterActiveSkillsElements();

        for (const row of this.element?.querySelectorAll<HTMLElement>('.vehicle-skill') ?? []) {
            const isMatch = matchesFuzzyQuery(this._filters.skills, row.dataset.search ?? '');
            row.parentElement?.classList.toggle('hidden', !isMatch);
        }
    }

    static async #rollVehicleSkill(this: SR5VehicleActorSheet, event: PointerEvent, target: HTMLElement) {
        event.preventDefault();

        const { skill, weapon } = target.dataset;
        const item = weapon ? fromUuidSync(weapon) : undefined;
        if (item instanceof SR5Item) await this._handleRollItem(item, event);
        else if (skill) await VehicleSkillFlow.rollSkill(this.actor.asType('vehicle')!, skill, { event });
        else await this.actor.rollVehicleAction('Evade Detection' as Shadowrun.PackActionName, { event });
    }

    static async #rollOtherSkill(this: SR5VehicleActorSheet, event: PointerEvent, target: HTMLElement) {
        event.preventDefault();

        const skill = target.closest<HTMLElement>('[data-skill-name]')?.dataset.skillName;
        if (skill) await VehicleSkillFlow.rollSkill(this.actor.asType('vehicle')!, skill, { event });
    }

    static async #removeMaster(this: SR5VehicleActorSheet, event: Event) {
        event.preventDefault();

        await MatrixNetworkFlow.removeSlaveFromMaster(this.actor);
        await this.render();
    }
}
