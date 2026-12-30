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
 * The site as it is served, held to a build of it, file by file.
 *
 * Every file of dist/ is asked of the deployed site and compared with the one
 * in the build, byte for byte. The build has to be one of the commit that is
 * deployed. What differs was changed without a deploy: by a setting of the
 * platform that writes into the pages, by a cache that holds on to an earlier
 * build, by a deploy nobody knows of.
 *
 * A document is asked for at the address of its page, in its language and its
 * theme. The not-found document is asked for where no page stands. An llms
 * text is asked for at its address, any other file at its own. The worker's
 * code is served nowhere, and is not asked for: what it does is the matter of
 * the contract suite (test-worker.js).
 *
 * Three things differ in a document that is the same: the nonce, which every
 * answer has of its own, the word on whether the visitor is asked before the
 * visit is measured, which follows the country of the request, and a link to
 * a site Cloudflare knows to be served over https, which it writes that way.
 *
 * Usage:
 *   npm run prod            # a build of the commit that is deployed
 *   npm run test:deployed   # asks the address in src/local/site.json
 *   npm run test:deployed -- --url https://preview.example.pages.dev
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { ASKED_MARK, UNASKED_MARK } from './lib/measurement.js';
import { addressIn, documentFile, fileIn, readSite } from './lib/site.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DIST = path.join(ROOT, 'dist');
const SITE = readSite(ROOT);

const urlFlag = process.argv.indexOf('--url');
const BASE = (urlFlag !== -1 ? process.argv[urlFlag + 1] : SITE.url).replace(/\/$/, '');

/** How many files are asked for at once. */
const LANES = 16;
/** How long an answer is waited for. */
const TIMEOUT_MS = 30_000;
/** How many differences are named. A site that is another build differs in every file. */
const NAMED = 20;

const log = (/** @type {string} */ msg) => console.log(`[test-deployed] ${msg}`);

/** What a document says of itself by its name: its theme and its language. */
const DOCUMENTS = new Map(Object.values(SITE.themes).flatMap((theme) => SITE.locales.map((locale) => [documentFile(theme, locale), { theme, locale }])));
/** The same of an llms text: the name it is asked for by, and its language. */
const TEXTS = new Map(['llms', 'llms-full'].flatMap((stem) => SITE.locales.map((locale) => [fileIn(stem, locale, 'txt'), { name: `${stem}.txt`, locale }])));
/** The folder of the document that stands in for a page that is not there (the prerender's config.yaml). */
const { not_found_route: NOT_FOUND } = yaml.load(readFileSync(path.join(ROOT, 'tools/scripts/utils/prerender-utility/config.yaml'), 'utf8'));

/**
 * How a file of the build is asked for.
 *
 * @param {string} file  From the root of the build.
 * @returns {{ kind: 'document' | 'text' | 'file', address: string, status: number, cookie?: string }}
 */
function questionFor(file) {
  const { dir, base } = path.posix.parse(file);
  const document = DOCUMENTS.get(base);
  if (document) {
    const missing = `/${dir}` === NOT_FOUND;
    return { kind: 'document', address: addressIn(document.locale, missing ? '/no-page-stands-here' : `/${dir}`), status: missing ? 404 : 200, cookie: `preferred_theme=${document.theme}` };
  }
  const text = TEXTS.get(base);
  if (text) return { kind: 'text', address: `${addressIn(text.locale, `/${dir}`)}/${text.name}`, status: 200 };
  return { kind: 'file', address: `/${file.split('/').map(encodeURIComponent).join('/')}`, status: 200 };
}

/** A document without what differs from answer to answer. */
const bare = (/** @type {Buffer} */ body) => body.toString('utf8').replace(/\snonce="[^"]*"/g, '').replace(UNASKED_MARK, ASKED_MARK).replaceAll('href="http://', 'href="https://');

/**
 * What is wrong with the answer to a file. Null when it is the build's.
 *
 * @param {string} file
 * @param {ReturnType<typeof questionFor>} question
 */
async function wrongWith(file, { kind, address, status, cookie }) {
  let answer;
  let body;
  try {
    answer = await fetch(BASE + address, { headers: cookie ? { cookie } : {}, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
    body = Buffer.from(await answer.arrayBuffer());
  } catch (error) {
    return `no answer (${error instanceof Error ? error.message : error})`;
  }
  if (answer.status !== status) return `status ${answer.status}, not ${status}`;
  const held = readFileSync(path.join(DIST, file));
  return (kind === 'document' ? bare(body) === bare(held) : body.equals(held)) ? null : 'not the content of the build';
}

const files = existsSync(DIST)
  ? readdirSync(DIST, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name !== '_worker.js' && entry.name !== '.DS_Store')
      .map((entry) => path.relative(DIST, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
  : [];
const asked = files.map((file) => ({ file, question: questionFor(file) }));
const count = (/** @type {string} */ kind) => asked.filter(({ question }) => question.kind === kind).length;
// A build that holds no document would be found on any site.
if (count('document') === 0 || count('file') === 0) {
  console.error('[test-deployed] dist/ holds no build — run `npm run prod` first');
  process.exit(1);
}

log(`${BASE} is asked for ${count('document')} documents, ${count('text')} llms texts and ${count('file')} other files`);
/** @type {string[]} */
const wrong = [];
const waiting = [...asked];
await Promise.all(
  Array.from({ length: LANES }, async () => {
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      const reason = await wrongWith(next.file, next.question);
      if (reason !== null) wrong.push(`${next.question.address}${next.question.cookie ? ` (${next.question.cookie})` : ''}: ${reason}`);
    }
  })
);

for (const line of wrong.sort().slice(0, NAMED)) console.log(`  ✗ ${line}`);
if (wrong.length > NAMED) console.log(`  ✗ and ${wrong.length - NAMED} more`);
log(`${asked.length - wrong.length} of ${asked.length} are the build's`);
process.exit(wrong.length === 0 ? 0 : 1);
