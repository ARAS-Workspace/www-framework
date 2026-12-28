#!/usr/bin/env node
/*
 * Copyright (C) 2026 Rıza Emre ARAS <r.emrearas@proton.me>
 *
 * This file is part of www-framework.
 *
 * www-framework is free software: you can redistribute it and/or modify it
 * under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or (at your
 * option) any later version. See <https://www.gnu.org/licenses/>.
 */

/**
 * The structure check: src/ read as text and held to the rule its folders
 * follow. The entries every site starts from (base/entry) are read with it.
 *
 * The rule in short. A folder with a door (index.ts or index.tsx) is a unit:
 * a component in a folder that carries its name, or a module that does one
 * job. Code outside a unit takes what it needs through the door and names no
 * other file of the folder. A folder without a door that groups units is a
 * family. The shared modules (src/shared) take nothing of the site, and
 * from each other they take in one direction only. The site's own files
 * (src/local) take nothing of the pages. A text stands in a lang file
 * (lang.<language>.json) beside the code that reads it, one file for each
 * language. Whatever is written once for each language carries the language
 * in its name, last before the extension: <name>.<language>.<extension>. A
 * record of identity (a page's or a post's meta.json, the site's seo.json)
 * is one file that holds a block for each language.
 *
 * Thirteen things are checked, each reported under its own name:
 *
 *   1. the shared modules take nothing of the site, and the site nothing of
 *      its pages
 *   2. from outside a unit only its door is taken
 *   3. no unit stands inside a unit
 *   4. a door only exports
 *   5. a component taken from another folder stands in a unit
 *   6. the lang files of a folder are one for each language, with the same
 *      keys
 *   7. a folder with a capitalised name has a door
 *   8. no text is read out of a central bundle
 *   9. a shared module takes only from the steps below its own
 *  10. a file named with a language stands once for each language
 *  11. no name is a language alone, and none leaves the language out
 *  12. a record of identity holds every language
 *  13. a file named with a language is taken as that language's
 *
 * A rule that finds nothing to judge does not hold: a tree without a lang
 * file fails the sixth check, and a tree without a file named with a
 * language fails the tenth.
 *
 * What counts as a unit: a folder with a door under src/shared or src/local,
 * and any folder with a capitalised name. A page folder (src/pages/...) is
 * not one: its index.tsx is the page itself, called from the route table.
 * A page may still keep lang files of its own, and its components folder
 * follows the rule. The entry files and the router are outside the fifth
 * check.
 *
 * The steps. Every folder directly under src/shared is a module, and STEPS
 * (below) gives each of them a step, lowest first. A module takes from the
 * steps below its own: never from its own step and never from one above.
 * So no two modules take from each other, and what a module is built on
 * can be read off the table. A module gets its step in the change that
 * adds it and leaves the table in the change that removes it: a folder
 * without a step fails the check, and so do a step that names no folder
 * and a file that stands directly under src/shared.
 *
 * not-yet.json, beside this file, lists what breaks a rule today and is
 * known. The list cuts both ways: something found that the list does not
 * hold fails the check, and so does an entry of the list that is not found
 * any more. An entry is taken off in the change that mends it, so the list
 * only gets shorter.
 *
 * The check needs Node alone: no package and no build. It reads import
 * lines with patterns, not with a parser, and it fails when it meets a
 * project path it cannot follow, one that is put together while the page
 * runs, or a code file of a kind it does not read (.js, .css and their
 * like), so that nothing is judged unseen. The files a glob takes are
 * judged one by one, as paths written out, and a glob that takes no file
 * fails. A call of import.meta.glob the check reads no pattern from fails
 * too, as a path that is not written out: no call is passed by. The
 * languages are not written here: they are the keys of the language
 * module's own file, languages.json.
 *
 * Usage:
 *   npm run test:structure
 *   node tools/scripts/test-structure/check.js --root <a copy of the repository>
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const rootFlag = process.argv.indexOf('--root');
const ROOT = rootFlag !== -1 ? path.resolve(process.argv[rootFlag + 1]) : path.resolve(HERE, '../../..');

const SHARED = 'src/shared/';
const LOCAL = 'src/local/';
const PAGES = 'src/pages/';
/** The file the languages are read from, the language module's own: a key of it is a language. */
const LANGUAGES_FROM = 'src/shared/i18n/languages.json';
/** Where the entry files stand, outside src/. They take the site and the shared modules like any other file. */
const ENTRIES = 'base/entry';
/** The TypeScript settings every site extends. The aliases are read from them. */
const SETTINGS = 'base/tsconfig.json';
/** The site's record of identity: one block for each language. */
const IDENTITY = 'src/local/seo/seo.json';
/** The record of identity a page or a post keeps in its folder: under seo, one block for each language. */
const RECORD = 'meta.json';
/** The folder a post is started from. Its record holds the blocks, and their texts are written in the copy. */
const TEMPLATE = 'src/pages/blog/_template';

const RULES = {
  1: 'the shared modules take nothing of the site, and the site nothing of its pages',
  2: 'from outside a unit only its door is taken',
  3: 'no unit stands inside a unit',
  4: 'a door only exports',
  5: 'a component taken from another folder stands in a unit',
  6: 'the lang files of a folder are one for each language, with the same keys',
  7: 'a folder with a capitalised name has a door',
  8: 'no text is read out of a central bundle',
  9: 'a shared module takes only from the steps below its own',
  10: 'a file named with a language stands once for each language',
  11: 'no name is a language alone, and none leaves the language out',
  12: 'a record of identity holds every language',
  13: "a file named with a language is taken as that language's",
};
const RULE_COUNT = Object.keys(RULES).length;

/**
 * The steps the shared modules stand on, lowest first: every folder directly
 * under src/shared, once. A module takes only from the steps below its own.
 */
const STEPS = [
  ['i18n', 'lib', 'styles'],
  ['measurement', 'seo', 'theme', 'ui'],
  ['mdx', 'site'],
  ['ai-chat', 'blog', 'errors', 'games'],
];

const log = (msg) => console.log(`[test-structure] ${msg}`);
const section = (title) => console.log(`\n── ${title} ${'─'.repeat(Math.max(1, 66 - title.length))}`);
const read = (file) => readFileSync(path.join(ROOT, file), 'utf8');

// ── What is read ─────────────────────────────────────────────────────────────

/** Every file under a folder, as a path from the repository's root. */
function walk(dir) {
  const found = [];
  for (const name of readdirSync(path.join(ROOT, dir)).sort()) {
    // A shared branch hung here as a submodule brings a .git file with it.
    if (name === '.DS_Store' || name === '.git') continue;
    const entry = path.posix.join(dir, name);
    if (statSync(path.join(ROOT, entry)).isDirectory()) found.push(...walk(entry));
    else found.push(entry);
  }
  return found;
}

if (!['src', ENTRIES, SETTINGS].every((name) => existsSync(path.join(ROOT, name)))) {
  console.error(`[test-structure] ${ROOT} holds no src/, ${ENTRIES}/ and ${SETTINGS} to read`);
  process.exit(1);
}

const FILES = [...walk('src'), ...walk(ENTRIES)];
const FILE_SET = new Set(FILES);
const DIRS = new Set();
for (const file of FILES) {
  for (let dir = path.posix.dirname(file); dir !== '.'; dir = path.posix.dirname(dir)) DIRS.add(dir);
}

const doorOf = (dir) =>
  ['index.ts', 'index.tsx'].map((name) => `${dir}/${name}`).find((file) => FILE_SET.has(file)) ?? null;
const capitalised = (dir) => /^[A-Z]/.test(path.posix.basename(dir));
const isUnit = (dir) => doorOf(dir) !== null && (capitalised(dir) || dir.startsWith(SHARED) || dir.startsWith(LOCAL));
const UNITS = [...DIRS].filter(isUnit).sort();
/** The unit a path stands in: the innermost one, or null. */
const unitOf = (target) =>
  UNITS.filter((unit) => target === unit || target.startsWith(`${unit}/`)).sort((a, b) => b.length - a.length)[0] ?? null;
/** A page folder: one under src/pages that holds the page's own index.tsx. */
const isPage = (dir) => dir.startsWith(PAGES) && !capitalised(dir) && FILE_SET.has(`${dir}/index.tsx`);

// ── What each file takes ─────────────────────────────────────────────────────

// The aliases are the ones TypeScript resolves: "@shared/*" → "src/shared/".
const ALIASES = Object.entries(JSON.parse(read(SETTINGS)).compilerOptions?.paths ?? {}).map(([from, [to]]) => [
  from.replace(/\*$/, ''),
  // ${configDir} is the folder of the site that extends the settings.
  path.posix.normalize(to.replace('${configDir}/', '').replace(/\*$/, '')),
]);

// An import or export line starts its own line, so a line of a comment
// (" * import …", "// import …") is not one.
const TAKES_ON_A_LINE = [
  /^[ \t]*import\s+['"]([^'"\n]+)['"]/gm,
  /^[ \t]*import\s+(?:type\s+)?[^'";]*?\sfrom\s*['"]([^'"\n]+)['"]/gm,
  /^[ \t]*export\s+(?:type\s+)?(?:\*(?:\s+as\s+\w+)?|\{[^}]*\})\s*from\s*['"]([^'"\n]+)['"]/gm,
];
// What is loaded on demand: import('…'). Read in code only, since an MDX file
// may write one in its prose.
const TAKES_ON_DEMAND = /\bimport\(\s*['"]([^'"\n]+)['"]\s*\)/g;
// A call of import.meta.glob: the name, with a type argument or a bracket
// after it. The name may be broken at its dots. It is read wherever it
// stands, in a comment too.
const GLOB_NAMED = /\bimport\s*\.\s*meta\s*\.\s*glob\s*(?=[<(])/g;
// A path that is put together while the page runs cannot be followed.
const NOT_WRITTEN_OUT = /\bimport\(\s*(?!['")])[^)]{0,40}/g;
// Nor can one that is written out in part and joined with something else:
// import('@local/' + name).
const JOINED = /\bimport\(\s*['"][^'"\n]*['"]\s*[^)\s][^)]{0,40}/g;
// The kinds of file the check reads, and the kinds of code it does not. A
// file of one of those would stand under src/ unjudged, so it fails the check.
const READ = ['.ts', '.tsx', '.mdx', '.scss'];
const NOT_READ = ['.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts', '.css', '.sass', '.less'];
const TAKES_IN_STYLE = [/^[ \t]*@(?:use|forward|import)\s+['"]([^'"\n]+)['"]/gm];

/** The source of an MDX file without its fenced code: a sample is not an import. */
const withoutFences = (text) => text.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[ \t]*$/gm, '');

/** The file or folder a specifier names, or null for a package. */
function follow(importer, specifier) {
  const bare = specifier.split('?')[0];
  const alias = ALIASES.find(([from]) => bare.startsWith(from));
  let target;
  if (alias) target = alias[1] + bare.slice(alias[0].length);
  else if (bare.startsWith('.')) target = path.posix.normalize(path.posix.join(path.posix.dirname(importer), bare));
  else if (bare.startsWith('/src/')) target = bare.slice(1);
  else return null;
  const tries = [
    target,
    ...['.ts', '.tsx', '.scss', '.json', '.mdx'].map((ext) => target + ext),
    `${target}/index.ts`,
    `${target}/index.tsx`,
  ];
  return { target, file: tries.find((file) => FILE_SET.has(file)) ?? null };
}

/**
 * Where a glob call opens its bracket, read from the end of its name: the
 * place after the bracket, or null where none stands. A type argument may
 * come before the bracket. It may hold others inside it
 * (Record<string, Array<string>>) and the arrow of a function type.
 */
function bracketAfter(text, from) {
  let at = from;
  if (text[at] === '<') {
    let depth = 0;
    for (; at < text.length; at += 1) {
      if (text[at] === '<') depth += 1;
      // The > of an arrow closes no type argument.
      else if (text[at] === '>' && text[at - 1] !== '=') depth -= 1;
      if (depth === 0) break;
    }
    at += 1;
    while (/\s/.test(text[at] ?? '')) at += 1;
  }
  return text[at] === '(' ? at + 1 : null;
}

/**
 * The patterns a glob call is given: its quoted texts, up to the options that
 * may follow them or the bracket that closes the call.
 */
function patternsOf(args) {
  const patterns = [];
  let quote = null;
  let from = 0;
  for (let at = 0; at < args.length; at += 1) {
    const char = args[at];
    if (quote === null && (char === '{' || char === ')')) break;
    if (quote === null && (char === "'" || char === '"')) {
      quote = char;
      from = at + 1;
    } else if (char === quote) {
      patterns.push(args.slice(from, at));
      quote = null;
    }
  }
  return patterns;
}

/** A glob pattern as a test of a path: * stays in a folder, ** crosses folders, ? is one character, {a,b} is either. */
function globTest(pattern) {
  let source = '';
  let depth = 0;
  for (let at = 0; at < pattern.length; at += 1) {
    const char = pattern[at];
    if (pattern.startsWith('**/', at)) {
      source += '(?:.*/)?';
      at += 2;
    } else if (pattern.startsWith('**', at)) {
      source += '.*';
      at += 1;
    } else if (char === '*') {
      source += '[^/]*';
    } else if (char === '?') {
      source += '[^/]';
    } else if (char === '{') {
      source += '(?:';
      depth += 1;
    } else if (char === '}' && depth > 0) {
      source += ')';
      depth -= 1;
    } else if (char === ',' && depth > 0) {
      source += '|';
    } else {
      source += char.replace(/[.+^$()|[\]\\]/g, '\\$&');
    }
  }
  return new RegExp(`^${source}$`);
}

/**
 * Whether a file of the site's own area names a type of the tools, the way
 * the rule files under src/local/llms do, by the short name @tools or by a
 * path. The line is an `import type`: the build holds nothing of it, so no
 * code of the tools comes into the application with it.
 */
const namesToolType = (importer, line, target) =>
  importer.startsWith(LOCAL) && /^\s*import\s+type\s/.test(line) && target.startsWith('tools/') && existsSync(path.join(ROOT, target));

/** Every project path a file takes: { importer, specifier, file } or { importer, specifier, glob }. */
const TAKES = [];
/** Every file a glob takes today: { importer, specifier, file }, judged as a path written out. */
const REACHED = [];
const LOST = [];
for (const importer of FILES) {
  const ext = path.posix.extname(importer);
  if (NOT_READ.includes(ext)) LOST.push(`${importer} is a ${ext} file, a kind of code the check does not read`);
  if (!READ.includes(ext)) continue;
  const text = ext === '.mdx' ? withoutFences(read(importer)) : read(importer);
  const patterns = ext === '.scss' ? TAKES_IN_STYLE : ext === '.mdx' ? TAKES_ON_A_LINE : [...TAKES_ON_A_LINE, TAKES_ON_DEMAND];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const followed = follow(importer, match[1]);
      if (followed === null) continue;
      if (namesToolType(importer, match[0], followed.target)) continue;
      if (followed.file === null) LOST.push(`${importer} takes ${match[1]}, which is no file under src/`);
      else TAKES.push({ importer, specifier: match[1], file: followed.file });
    }
  }
  if (ext !== '.ts' && ext !== '.tsx') continue;
  for (const pattern of [NOT_WRITTEN_OUT, JOINED]) {
    for (const match of text.matchAll(pattern)) {
      LOST.push(`${importer} takes a path that is not written out: ${match[0].replace(/\s+/g, ' ').trim()}`);
    }
  }
  for (const call of text.matchAll(GLOB_NAMED)) {
    const bracket = bracketAfter(text, call.index + call[0].length);
    const given = bracket === null ? '' : text.slice(bracket);
    // Brackets with nothing between them take nothing: the name of the
    // function, as a sentence writes it.
    if (/^\s*\)/.test(given)) continue;
    // What is given begins with a quoted text or a list of them. Anything
    // else is a path put together while the page runs.
    const patterns = /^\s*['"[]/.test(given) ? patternsOf(given) : [];
    // A call is followed through its patterns. One that gives none would be
    // judged by nothing, so it is said.
    if (patterns.length === 0) LOST.push(`${importer} takes a path that is not written out: ${text.slice(call.index, call.index + 80).replace(/\s+/g, ' ').trim()}`);
    for (const pattern of patterns) {
      // A pattern that starts with ! takes files out of what the others reach.
      if (pattern.startsWith('!')) continue;
      const followed = follow(importer, pattern);
      const taken = followed === null ? null : globTest(followed.target);
      const reached = taken === null ? [] : FILES.filter((file) => taken.test(file));
      // A pattern that takes nothing gives the page an empty table and no
      // error. One that names no path under src/ is such a pattern.
      if (reached.length === 0) LOST.push(`${importer} takes ${pattern}, a glob that reaches no file under src/`);
      if (followed === null) continue;
      TAKES.push({ importer, specifier: pattern, glob: followed.target });
      for (const file of reached) REACHED.push({ importer, specifier: pattern, file });
    }
  }
}

// ── The checks ───────────────────────────────────────────────────────────────

/** What breaks each rule, as the line it is reported and listed under. */
const found = Object.fromEntries(Object.keys(RULES).map((rule) => [rule, new Set()]));

// 1. The shared modules take nothing of the site, and the site's own files
// (src/local) nothing of its pages.
for (const take of TAKES) {
  const target = take.file ?? take.glob;
  const upward =
    (take.importer.startsWith(SHARED) && !target.startsWith(SHARED)) || (take.importer.startsWith(LOCAL) && target.startsWith(PAGES));
  if (upward) found[1].add(`${take.importer} takes ${take.specifier}`);
}

// 2. From outside a unit only its door is taken.
for (const take of [...TAKES, ...REACHED]) {
  if (!take.file) continue;
  const unit = unitOf(take.file);
  if (unit === null || take.importer.startsWith(`${unit}/`) || take.file === doorOf(unit)) continue;
  found[2].add(`${take.importer} takes ${take.specifier}, past the door of ${unit}`);
}

// 3. No unit stands inside a unit.
for (const unit of UNITS) {
  const outer = unitOf(path.posix.dirname(unit));
  if (outer !== null) found[3].add(`${unit} is a unit inside the unit ${outer}`);
}

// 4. A door only exports: every statement gives names from a file, by name.
const EXPORT_BY_NAME = /^export\s+(?:type\s+)?\{[^}]*\}\s*from\s*['"][^'"]+['"]$/;
for (const unit of UNITS) {
  const door = doorOf(unit);
  const statements = read(door)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^[ \t]*\/\/.*$/gm, '')
    .split(';')
    .map((statement) => statement.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const other = statements.find((statement) => !EXPORT_BY_NAME.test(statement));
  if (other !== undefined) found[4].add(`${door} holds more than exports by name: ${other.slice(0, 60)}`);
}

// 5. A component taken from another folder stands in a unit.
const heldToTheFifth = (file) =>
  file.startsWith(SHARED) || file.startsWith(LOCAL) || (file.startsWith(PAGES) && file.includes('/components/'));
for (const take of [...TAKES, ...REACHED]) {
  if (!take.file || !take.file.endsWith('.tsx') || !heldToTheFifth(take.file)) continue;
  if (path.posix.dirname(take.importer) === path.posix.dirname(take.file) || unitOf(take.file) !== null) continue;
  found[5].add(`${take.importer} takes ${take.file}, which stands in no unit`);
}

// 6. The lang files of a folder are one for each language, with the same keys.
const leaves = (node, trail = []) =>
  node !== null && typeof node === 'object' && !Array.isArray(node)
    ? Object.entries(node).flatMap(([key, value]) => leaves(value, [...trail, key]))
    : [{ key: trail.join('.'), value: node }];
const namesIn = (dir) =>
  FILES.filter((file) => path.posix.dirname(file) === dir).map((file) => path.posix.basename(file)).sort();
/**
 * The keys the texts of one language stand under, as one text. Every text is
 * held to two things on the way: it is a text, and it is not an empty one.
 */
function keysOf(where, whole, node) {
  const held = leaves(node);
  const other = held.find((leaf) => typeof leaf.value !== 'string');
  if (other !== undefined) found[6].add(`${where} holds a value that is not a text: ${other.key || whole}`);
  // A key with no text behind it is a text that is missing.
  const empty = held.find((leaf) => typeof leaf.value === 'string' && leaf.value.trim() === '');
  if (empty !== undefined) found[6].add(`${where} holds an empty text: ${empty.key || whole}`);
  return held.map((leaf) => leaf.key).sort().join(' ');
}
// The languages are the keys of the language module's file. What a language
// says of itself there is held to what a lang file is held to: the same keys
// under every language, and a text behind each.
let named;
try {
  named = JSON.parse(read(LANGUAGES_FROM));
} catch {
  named = null;
}
const tabled = named !== null && typeof named === 'object' && !Array.isArray(named);
if (!tabled) found[6].add(`${LANGUAGES_FROM} cannot be read as a table of languages`);
const LANGUAGES = tabled ? Object.keys(named).sort() : [];
if (tabled && LANGUAGES.length === 0) found[6].add(`${LANGUAGES_FROM} names no language`);
if (tabled) {
  const said = Object.entries(named).map(([name, own]) => keysOf(`${LANGUAGES_FROM}: ${name}`, 'the entry itself', own));
  if (new Set(said).size > 1) found[6].add(`${LANGUAGES_FROM}: its languages do not hold the same keys`);
}
/**
 * A file of texts, by its name: lang.<language>.json. A lang.json and a
 * lang.<anything>.json are read as one too, so that a name the rule does not
 * expect is said.
 */
const isLangFile = (file) => /^lang\.(?:.+\.)?json$/.test(path.posix.basename(file));
const LANG_HOMES = [...new Set(FILES.filter(isLangFile).map((file) => path.posix.dirname(file)))].sort();
if (LANG_HOMES.length === 0) found[6].add('no lang.<language>.json stands under src/: the rule has nothing to hold');
for (const home of LANG_HOMES) {
  if (!isUnit(home) && !isPage(home)) found[6].add(`the lang files of ${home} stand in no unit and in no page`);
  const names = namesIn(home).filter(isLangFile);
  const expected = LANGUAGES.map((language) => `lang.${language}.json`).sort();
  if (names.join(' ') !== expected.join(' ')) {
    found[6].add(`${home} holds ${names.join(', ')}, not one lang file for each of ${LANGUAGES.join(', ')}`);
  }
  const keys = {};
  for (const name of names) {
    let held;
    try {
      held = JSON.parse(read(`${home}/${name}`));
    } catch {
      found[6].add(`${home}/${name} is not JSON`);
      continue;
    }
    keys[name] = keysOf(`${home}/${name}`, 'the file itself', held);
  }
  if (new Set(Object.values(keys)).size > 1) found[6].add(`${home}: its lang files do not hold the same keys`);
}
for (const take of [...TAKES, ...REACHED]) {
  if (!take.file || !isLangFile(take.file)) continue;
  const home = path.posix.dirname(take.file);
  if (path.posix.dirname(take.importer) !== home) found[6].add(`${take.importer} reads ${take.file} from outside ${home}`);
}

// 7. A folder with a capitalised name has a door.
for (const dir of [...DIRS].sort()) {
  if (capitalised(dir) && doorOf(dir) === null) found[7].add(`${dir} has no door`);
}

// 8. No text is read out of a central bundle.
for (const dir of [...DIRS].sort()) {
  if (path.posix.basename(dir) === 'translations') found[8].add(`${dir} is a folder of bundled text`);
}
for (const file of FILES) {
  if (!['.ts', '.tsx', '.mdx'].includes(path.posix.extname(file))) continue;
  if (/^[ \t]*import\s[^'";]*\btranslate\b[^'";]*\sfrom\s/m.test(read(file))) found[8].add(`${file} imports translate`);
}

// 9. A shared module takes only from the steps below its own.
const SHARED_DIR = SHARED.slice(0, -1);
const MODULES = [...DIRS].filter((dir) => path.posix.dirname(dir) === SHARED_DIR).map((dir) => path.posix.basename(dir)).sort();
const stepOf = new Map();
for (const [at, names] of STEPS.entries()) {
  for (const name of names) {
    if (stepOf.has(name)) found[9].add(`the steps name ${name} twice`);
    else stepOf.set(name, at + 1);
  }
}
for (const name of MODULES) {
  if (!stepOf.has(name)) found[9].add(`${SHARED}${name} has no step`);
}
for (const name of stepOf.keys()) {
  if (!MODULES.includes(name)) found[9].add(`the steps name ${name}, which is no folder under ${SHARED_DIR}`);
}
for (const file of FILES) {
  if (path.posix.dirname(file) === SHARED_DIR) found[9].add(`${file} stands in no module`);
}
/** The shared module a path stands in, or null outside src/shared. */
const moduleOf = (target) => (target.startsWith(SHARED) ? target.slice(SHARED.length).split('/')[0] : null);
for (const take of TAKES) {
  const from = moduleOf(take.importer);
  const to = moduleOf(take.file ?? take.glob);
  // A folder without a step is said above, once, not with every path it takes.
  if (from === null || to === null || from === to || !stepOf.has(from) || !stepOf.has(to)) continue;
  const [own, other] = [stepOf.get(from), stepOf.get(to)];
  if (other >= own) {
    found[9].add(`${take.importer} takes ${take.specifier}: ${from} is on step ${own} and takes from ${to} on step ${other}`);
  }
}

// 10. A file named with a language stands once for each language. The
// language is a key of the language module's file and stands last before the
// extension: index.tr.mdx, data.en.json, flag.tr.svg.
/** Every name that carries a language, in its folder, with the languages it is written in. */
const FAMILIES = new Map();
for (const file of FILES) {
  const parts = path.posix.basename(file).split('.');
  if (parts.length < 3 || !LANGUAGES.includes(parts.at(-2))) continue;
  const [dir, stem, ext] = [path.posix.dirname(file), parts.slice(0, -2).join('.'), parts.at(-1)];
  const family = `${dir}/${stem}.<language>.${ext}`;
  if (!FAMILIES.has(family)) FAMILIES.set(family, { dir, stem, ext, written: [] });
  FAMILIES.get(family).written.push(parts.at(-2));
}
if (FAMILIES.size === 0) found[10].add('no file under src/ is named <name>.<language>.<extension>: the rule has nothing to hold');
for (const { dir, stem, ext, written } of FAMILIES.values()) {
  if (LANGUAGES.every((language) => written.includes(language))) continue;
  const names = written.map((language) => `${stem}.${language}.${ext}`).join(', ');
  found[10].add(`${dir} holds ${names}, not ${stem}.<language>.${ext} for each of ${LANGUAGES.join(', ')}`);
}

// 11. No name is a language alone, and none leaves the language out. A file
// or a folder called by a language (lang/tr.json, data/faq/tr/) does not say
// what it holds, and a file without a language beside the ones that carry
// theirs (index.mdx beside index.en.mdx) says its own by leaving it out.
for (const file of FILES) {
  const name = path.posix.basename(file);
  const ext = path.posix.extname(name);
  const language = name.slice(0, name.length - ext.length);
  if (LANGUAGES.includes(language)) found[11].add(`${file} is named by a language alone, not <name>.${language}${ext}`);
}
for (const dir of [...DIRS].sort()) {
  const language = path.posix.basename(dir);
  if (LANGUAGES.includes(language)) found[11].add(`${dir} is a folder named by a language: a file carries it, as <name>.${language}.<extension>`);
}
for (const { dir, stem, ext, written } of FAMILIES.values()) {
  const bare = `${dir}/${stem}.${ext}`;
  if (FILE_SET.has(bare)) found[11].add(`${bare} names no language and stands beside ${stem}.${written[0]}.${ext}`);
}

// 12. A record of identity holds every language. A page's or a post's
// meta.json says a title and a description in each of them. The site's
// seo.json holds a block for each, and the blocks hold the same keys, with
// no empty text among them (a value the site does not have is null). A
// record is one file: one for each language (meta.en.json) is none.
const isTable = (node) => node !== null && typeof node === 'object' && !Array.isArray(node);
const isText = (value) => typeof value === 'string' && value.trim() !== '';
/** What a record holds, or null when it cannot be read as a table. */
function recordIn(file) {
  let held;
  try {
    held = JSON.parse(read(file));
  } catch {
    held = null;
  }
  if (isTable(held)) return held;
  found[12].add(`${file} cannot be read as a record`);
  return null;
}
const RECORDS = FILES.filter((file) => file.startsWith(PAGES) && path.posix.basename(file) === RECORD);
if (LANGUAGES.length === 0) found[12].add(`${LANGUAGES_FROM} names no language to hold a record to`);
for (const file of RECORDS) {
  const held = recordIn(file);
  if (held === null) continue;
  // A template is what a post starts from: it holds the keys, and the texts are written in the copy.
  const template = path.posix.dirname(file) === TEMPLATE;
  for (const language of LANGUAGES) {
    const said = isTable(held.seo) ? held.seo[language] : undefined;
    if (!isTable(said)) {
      found[12].add(`${file} holds no seo block for ${language}`);
      continue;
    }
    for (const key of ['title', 'description']) {
      const there = template ? typeof said[key] === 'string' : isText(said[key]);
      if (!there) found[12].add(`${file}: seo.${language} holds no ${key}`);
    }
  }
}
if (!FILE_SET.has(IDENTITY)) {
  found[12].add(`${IDENTITY} is not there`);
} else {
  const held = recordIn(IDENTITY);
  const said = [];
  for (const language of held === null ? [] : LANGUAGES) {
    if (!isTable(held[language])) {
      found[12].add(`${IDENTITY} holds no block for ${language}`);
      continue;
    }
    const texts = leaves(held[language]);
    said.push(texts.map((leaf) => leaf.key).sort().join(' '));
    for (const { key, value } of texts) {
      if (typeof value === 'string' && value.trim() === '') found[12].add(`${IDENTITY}: ${language}.${key} is an empty text`);
    }
  }
  if (new Set(said).size > 1) found[12].add(`${IDENTITY}: its blocks do not hold the same keys`);
}
for (const { dir, stem, ext, written } of FAMILIES.values()) {
  const record = `${stem}.${ext}`;
  if (record !== RECORD && record !== path.posix.basename(IDENTITY)) continue;
  found[12].add(`${dir} holds ${written.map((language) => `${stem}.${language}.${ext}`).join(', ')}: a record of identity is one ${record} with a block for each language`);
}

// 13. A file named with a language is taken as that language's. A body that
// stands under the other language's key draws the wrong text on a page whose
// address, title and llms text are right, and nothing else says so. Where the
// file that takes it is named with a language itself (index.tr.mdx), the two
// are the same. Everywhere else the place it is put says the language: the
// name of the import (tr, faqTr, trFlag), and the key of the table (tr: …)
// that the import or its name stands under.
const languageIn = (file) => {
  const parts = path.posix.basename(file).split('.');
  return parts.length > 2 && LANGUAGES.includes(parts.at(-2)) ? parts.at(-2) : null;
};
/** The language a name says: all of it, its last word or its first. */
const languageSaid = (name) =>
  LANGUAGES.find((language) => {
    const word = language[0].toUpperCase() + language.slice(1);
    return name === language || name.endsWith(word) || new RegExp(`^${language}[A-Z]`).test(name);
  }) ?? null;
const IMPORTED_AS = /^[ \t]*import\s+(?:type\s+)?([^'";]*?)\sfrom\s*['"]([^'"\n]+)['"]/gm;
const KEY_BEFORE = /([\w$]+)\s*:\s*(?:lazy\(\s*)?(?:\(\s*\)\s*=>\s*)?$/;
let bound = 0;
for (const importer of FILES) {
  if (!['.ts', '.tsx', '.mdx'].includes(path.posix.extname(importer))) continue;
  const text = importer.endsWith('.mdx') ? withoutFences(read(importer)) : read(importer);
  const own = languageIn(importer);
  for (const [, names, specifier] of text.matchAll(IMPORTED_AS)) {
    const language = languageIn(follow(importer, specifier)?.file ?? '');
    if (language === null) continue;
    bound += 1;
    if (own !== null) {
      if (own !== language) found[13].add(`${importer} takes ${specifier}, which is in ${language}`);
      continue;
    }
    const name = names.replace(/^\*\s+as\s+/, '').trim();
    if (languageSaid(name) !== language) found[13].add(`${importer} takes ${specifier} as ${name}, a name that does not say ${language}`);
    for (const [, key] of text.matchAll(new RegExp(`\\b(${LANGUAGES.join('|')})\\s*:\\s*${name.replace(/\$/g, '\\$')}(?![\\w$])`, 'g'))) {
      if (key !== language) found[13].add(`${importer} puts ${specifier} under ${key}`);
    }
  }
  if (importer.endsWith('.mdx')) continue;
  for (const call of text.matchAll(TAKES_ON_DEMAND)) {
    const language = languageIn(follow(importer, call[1])?.file ?? '');
    if (language === null) continue;
    bound += 1;
    const key = own ?? text.slice(0, call.index).match(KEY_BEFORE)?.[1] ?? 'no language';
    if (key !== language) found[13].add(`${importer} loads ${call[1]} under ${key}`);
  }
}
if (FAMILIES.size > 0 && bound === 0) found[13].add('no file named with a language is taken by name: the rule has nothing to hold');

// ── What is known, and the verdict ───────────────────────────────────────────

const LIST = 'tools/scripts/test-structure/not-yet.json';
let known = [];
const unreadable = [];
try {
  known = JSON.parse(readFileSync(path.join(HERE, 'not-yet.json'), 'utf8'));
} catch (error) {
  unreadable.push(`${LIST} cannot be read: ${error.message}`);
}
if (!Array.isArray(known)) {
  unreadable.push(`${LIST} cannot be read: it is not a list`);
  known = [];
}
for (const [at, entry] of known.entries()) {
  if (!(entry && String(entry.rule) in RULES && typeof entry.found === 'string' && typeof entry.open === 'string')) {
    unreadable.push(`${LIST}: entry ${at + 1} does not hold a rule from 1 to ${RULE_COUNT}, what was found and why it is open`);
  }
}
const sameEntry = (a, b) => a && b && String(a.rule) === String(b.rule) && a.found === b.found;
const listed = (rule) => known.filter((entry) => entry && String(entry.rule) === String(rule)).map((entry) => entry.found);
for (const [at, entry] of known.entries()) {
  if (entry && known.findIndex((other) => sameEntry(other, entry)) !== at) unreadable.push(`${LIST}: entry ${at + 1} stands twice`);
}

let hold = 0;
let differ = 0;
let exceptions = 0;

section('what is read');
const languages = LANGUAGES.join(', ') || 'none';
console.log(`  ${FILES.length} files under src/ and ${ENTRIES}/, ${TAKES.length} project paths taken, ${UNITS.length} units, languages: ${languages}`);
console.log(`  ${MODULES.length} shared modules on ${STEPS.length} steps`);
console.log(`  ${LANG_HOMES.length} folders with lang files, ${FAMILIES.size} names that carry a language, ${RECORDS.length} records of identity under ${PAGES}`);
for (const line of [...LOST, ...unreadable]) console.log(`  ✗ ${line}`);
const unread = LOST.length + unreadable.length;

for (const rule of Object.keys(RULES)) {
  section(`${rule}. ${RULES[rule]}`);
  const now = [...found[rule]].sort();
  const before = listed(rule);
  const fresh = now.filter((line) => !before.includes(line));
  const mended = before.filter((line) => !now.includes(line));
  const stillOpen = now.filter((line) => before.includes(line));
  exceptions += stillOpen.length;
  for (const line of stillOpen) console.log(`  · ${line}  (known, in not-yet.json)`);
  for (const line of fresh) console.log(`  ✗ ${line}`);
  for (const line of mended) console.log(`  ✗ not found any more, take it out of not-yet.json: ${line}`);
  if (fresh.length + mended.length === 0) {
    hold += 1;
    console.log(`  ✓ holds${stillOpen.length > 0 ? `, ${stillOpen.length} known beside` : ''}`);
  } else {
    differ += 1;
  }
}

console.log('');
log(`${hold} of ${RULE_COUNT} hold, ${differ} differ, ${unread > 0 ? `${unread} not read, ` : ''}${exceptions} known in not-yet.json`);
process.exit(differ + unread === 0 ? 0 : 1);
