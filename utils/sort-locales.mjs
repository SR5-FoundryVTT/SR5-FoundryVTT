#!/usr/bin/env node

/**
 * Sorts the keys of every public/locale/<language>/config.json alphabetically, recursively, in place.
 * Files that are already sorted are not rewritten.
 *
 * Usage:
 *   npm run locale:sort
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const LOCALE_DIR = path.join(__dirname, '..', 'public', 'locale');
const CONFIG_FILE = 'config.json';

/**
 * Recursively sort object keys, keeping array order intact.
 * @param {unknown} value
 * @returns {unknown}
 */
function sortKeysDeep(value) {
    if (Array.isArray(value)) return value.map(sortKeysDeep);
    if (value && typeof value === 'object')
        return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortKeysDeep(value[key])]));
    return value;
}

/**
 * @param {string} filePath
 * @returns {boolean} true when the file was rewritten
 */
function sortLocaleFile(filePath) {
    const content = fs.readFileSync(filePath, 'utf8');
    const sorted = JSON.stringify(sortKeysDeep(JSON.parse(content)), null, 4);
    if (sorted === content) return false;
    fs.writeFileSync(filePath, sorted, 'utf8');
    return true;
}

function main() {
    const languages = fs.readdirSync(LOCALE_DIR, { withFileTypes: true });
    let rewritten = 0;
    let checked = 0;

    for (const language of languages) {
        const filePath = path.join(LOCALE_DIR, language.name, CONFIG_FILE);
        if (!language.isDirectory() || !fs.existsSync(filePath)) continue;

        checked++;
        if (sortLocaleFile(filePath)) {
            rewritten++;
            console.log(`Sorted ${path.relative(process.cwd(), filePath)}`);
        }
    }

    console.log(`Checked ${checked} locale file(s), sorted ${rewritten}.`);
}

try {
    main();
} catch (error) {
    console.error(error);
    process.exit(1);
}
