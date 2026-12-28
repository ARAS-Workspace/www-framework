#!/usr/bin/env node
// noinspection JSUnusedGlobalSymbols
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
 * Generate `llms.<locale>.txt` for every MDX-backed page, beside the body it
 * is written from (`index.<locale>.mdx`), in every locale the page is
 * written in. The work is the agentic-data-builder's: it goes through the
 * pages of the site and writes the text of every body it finds. This command
 * is what the site and its CI call: it holds the pages to the languages of
 * the site (lib/site.js) first, hands the run to the builder, and says what
 * was written.
 *
 * Route → page directory comes from the router (lib/route-sources.js), which
 * also expands `/blog/:slug` into one entry per post — so posts are covered
 * without this script knowing anything about the blog.
 *
 * Pages with no MDX source are skipped, which is how a text written by hand
 * beside a page survives: a home page drawn from data has no
 * `index.<locale>.mdx`, and is therefore never overwritten (nor flagged by
 * the CI drift check, since nothing regenerates it).
 *
 * The output is committed. `tools/scripts/build-llms.js` then copies it into dist/.
 *
 * Usage: npm run generate-llms
 */

import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildRouteMap } from './lib/route-sources.js';
import { fileIn, readSite } from './lib/site.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TOOL = path.join(ROOT, 'tools/agentic-data-builder/lib/generate.js');
const log = (msg) => console.log(`[gen-llms] ${msg}`);
const die = (msg) => {
  console.error(`[gen-llms] ${msg}`);
  process.exit(1);
};

const site = readSite(ROOT);

// A page written in MDX has a body in every language of the site, as the
// prerender holds it too. The builder writes a text for each body it finds
// and knows nothing of the site's languages: a page with a body in some of
// them would get some of its texts again, and keep an older one beside them.
// So the pages are read first, and nothing is generated for a site that has
// such a page.
const readRoutes = () => {
  try {
    return buildRouteMap(path.join(ROOT, 'src/router/index.tsx'), path.join(ROOT, 'src'));
  } catch (error) {
    return die(error.message);
  }
};
const half = [];
for (const [route, dir] of readRoutes()) {
  const bodies = site.locales.map((locale) => path.join(dir, fileIn('index', locale, 'mdx')));
  const lacking = bodies.filter((file) => !existsSync(file));
  if (lacking.length > 0 && lacking.length < bodies.length) {
    half.push(`${route} is not written in every language of the site: ${lacking.map((file) => path.relative(ROOT, file).split(path.sep).join('/')).join(', ')} is not there`);
  }
}
if (half.length > 0) die(half.join('\n[gen-llms] '));

if (!existsSync(TOOL)) die(`tool not found: ${TOOL}`);
const { generateSite } = await import(pathToFileURL(TOOL).href).catch((error) => {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
  return die(`${error.message}\n[gen-llms] run: npm --prefix tools/agentic-data-builder ci`);
});

const { pages, skipped, idle } = await generateSite(ROOT, { header: true }).catch((error) => die(error.message));

for (const { route } of pages) log(route);
const texts = pages.flatMap((page) => page.texts);
const fallback = new Set(texts.flatMap((text) => text.unknown));
const nameless = new Set(texts.flatMap((text) => text.nameless));

log(`Generated ${texts.length} file(s) across ${pages.length} page(s).`);
if (nameless.size) log(`Icons Carbon's data does not name, written by their tags: ${[...nameless].sort().join(', ')}`);
if (idle.length) log(`Rules of the site that no body asked for: ${[...idle].sort().join(', ')}`);
if (skipped.length) log(`No MDX (hand-written or manual pages, skipped): ${skipped.join(', ')}`);
// A component no rule speaks for leaves a mark in the text and none of its
// content. The run says so last and fails, and the CI step that runs it with it.
if (fallback.size) die(`no llms rule for ${[...fallback].sort().join(', ')}: write one in src/local/llms/lib/ and name it in src/local/llms/rules.ts`);
