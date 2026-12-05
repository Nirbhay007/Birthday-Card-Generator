#!/usr/bin/env node
/**
 * Validate the hub content (src/content/**): counts, structure, voice, script,
 * duplicates. The same function backs the content-quality spec.
 *
 *   node scripts/seo/validate-content.mjs                          everything
 *   node scripts/seo/validate-content.mjs src/content/wishes/hi/mom.js ...
 *                                                                  only these files (duplicate
 *                                                                  and overlap checks still compare them with all content)
 *   --lang hi|hinglish|en      one language
 *   --ignore-stubs             skip placeholder files (what is not written yet)
 *   --warnings                 also list warnings
 *   --json                     machine-readable output
 *
 * Exit code 1 when a selected entry has an error.
 */
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// The content files are ES modules in a package without "type": "module"; Node
// handles them but prints a notice per file. Drop it.
process.removeAllListeners('warning');

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const langFlag = args.indexOf('--lang');
const lang = langFlag >= 0 ? args[langFlag + 1] : null;
const files = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--lang').map((a) => relative(ROOT, resolve(a)));

const { allContentEntries } = await import(pathToFileURL(resolve(ROOT, 'src/content/index.js')).href);
const { validateContent } = await import(pathToFileURL(resolve(ROOT, 'src/content/validate.js')).href);

const items = allContentEntries();
const selected = new Set(items.filter((i) => (!lang || i.lang === lang) && (!files.length || files.includes(i.file))).map((i) => i.key));
if (files.length && selected.size === 0) {
    console.error('No content file matches: ' + files.join(', '));
    process.exit(2);
}

const result = validateContent({ items });
const wanted = (issue) => (selected.has(issue.key) || (issue.keys || []).some((k) => selected.has(k))) && !(flag('--ignore-stubs') && issue.rule === 'stub');
const errors = result.errors.filter(wanted);
const warnings = result.warnings.filter(wanted);

if (flag('--json')) {
    console.log(JSON.stringify({ checked: selected.size, errors, warnings }, null, 2));
} else {
    const byKey = new Map();
    for (const issue of [...errors, ...(flag('--warnings') ? warnings : [])]) {
        if (!byKey.has(issue.key)) byKey.set(issue.key, []);
        byKey.get(issue.key).push(issue);
    }
    const fileOf = new Map(items.map((i) => [i.key, i.file]));
    for (const [key, list] of byKey) {
        console.log(`${key}  (${fileOf.get(key)})`);
        for (const i of list) console.log(`  ${i.severity.padEnd(7)} ${i.rule.padEnd(14)} ${i.message}`);
    }
    const affected = new Set(errors.map((e) => e.key)).size;
    console.log(`\n${errors.length} errors, ${warnings.length} warnings; ${affected} of ${selected.size} entries have errors`);
}
process.exit(errors.length ? 1 : 0);
