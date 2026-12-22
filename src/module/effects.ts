/**
 * All functions have been taken from : https://gitlab.com/foundrynet/dnd5e/-/blob/master/module/effects.js
 *
 * There have been some alterations made to fit the Shadowrun5e system.
 */

import { SR5Actor } from './actor/SR5Actor';
import { SR5Item } from './item/SR5Item';
import { SR5ActiveEffect } from './effect/SR5ActiveEffect';

/**
 * Sort effects by their name.
 * @param effects The effects to be sorted by name
 * @returns Instance of the given effects, not a copy.
 */
export function prepareSortedEffects(effects: SR5ActiveEffect[], byKey = "name") {
    return effects.sort((a, b) => (a[byKey] as string).localeCompare(b[byKey] as string));
}

/**
 * Collect all Active Effects which are present on any owned or nested Item.
 * 
 * TODO: Move into data preparation phase, similar to how actor.effects works.
 * @param document The document to collect item effects from.
 * @param options See allApplicableItemEffects documentation
 * @returns A data object containing all enabled effects with their name as key and sorted alphabetically.
 */
export function prepareSortedItemEffects(document: SR5Actor|SR5Item, options: ApplicableItemEffectOptions = {}): Shadowrun.AllEnabledEffectsSheetData {
    const enabledEffects: Shadowrun.AllEnabledEffectsSheetData = [];

    for (const effect of allApplicableItemsEffects(document, { ...options, includeInactive: true, includeUnfitted: true })) {
        enabledEffects.push(effect);
    }

    return prepareSortedEffects(enabledEffects, 'sheetName');
}

interface ApplicableDocumentEffectOptions {
    applyTo?: string[]
    /** Also yield effects that currently change nothing, for listing them on sheets. */
    includeInactive?: boolean
    /** Also yield effects whose duration ran out, unless something else holds them back. */
    ignoreExpiry?: boolean
}

interface ApplicableItemEffectOptions extends ApplicableDocumentEffectOptions {
    nestedItems?: boolean
    /** For an item, also yield effects of nested items that aren't equipped, for listing them on sheets. */
    includeUnfitted?: boolean
}

function isCollected(effect: SR5ActiveEffect, options: ApplicableDocumentEffectOptions) {
    if (options.applyTo?.length && !effect.appliesToAnyOf(options.applyTo)) return false;
    if (options.includeInactive) return true;
    if (options.ignoreExpiry) return !effect.disabled && !effect.isRestricted;
    return effect.active;
}

/** A nested item, like ammo or a modification, only takes part while equipped. */
function isFitted(nestedItem: SR5Item) {
    return !nestedItem.canBeEquipped() || nestedItem.isEquipped();
}

/**
 * Collect the active local effects from a given document.
 * 
 * To collect effects of embedded items, use allApplicableItemEffects.
 * 
 * @param document Either an actor or item document.
 * @param options.applyTo A iterable of apply-to target values
 */
export function *allApplicableDocumentEffects(document: SR5Actor|SR5Item, options: ApplicableDocumentEffectOptions = {}) {
    for (const effect of document.effects) {
        if (isCollected(effect, options)) yield effect;
    }
}

/**
 * Collect the active effects from a documents items and nested items.
 * Nested items that aren't equipped are skipped, unless unfitted items are included.
 * 
 * @param document Either a actor or item document.
 * @param options.applyTo A iterable of apply-to target values
 * @param options.nestedItems Whether to include nested items
 * @returns An iterator effect
 */
export function *allApplicableItemsEffects(document: SR5Actor|SR5Item, options: ApplicableItemEffectOptions = {}) {
    const nestedItems = options.nestedItems ?? true;

    for (const item of document.items) {
        // The items of an item are its nested items.
        if (document instanceof SR5Item && !options.includeUnfitted && !isFitted(item)) continue;

        for (const effect of item.effects) {
            if (isCollected(effect, options)) yield effect;
        }

        if (!nestedItems) continue;
        if (document instanceof SR5Item) continue;

        for (const nestedItem of item.items) {
            if (!options.includeInactive && !isFitted(nestedItem)) continue;

            for (const effect of nestedItem.effects) {
                if (isCollected(effect, options)) yield effect;
            }
        }
    }
}
