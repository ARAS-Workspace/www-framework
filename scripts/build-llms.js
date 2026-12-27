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
 * Copy each page's committed llms texts (`llms.<locale>.txt` in the page's
 * folder) into the built `dist/` output, under the same name in the folder of
 * its route, then concatenate those pages into `dist/llms-full.<locale>.txt`
 * — so the CF worker can serve both `/<locale>/…/llms.txt` and
 * `/<locale>/llms-full.txt` as static text. The name of a file is no address:
 * the worker asks for it by the same function that names it here (lib/site.js,
 * fileIn). Runs after prerender in `npm run prod`. A page that ships a
 * text ships it in every language of the site: the worker serves a text under
 * its language or not at all. Which texts a page ships is read by the site's
 * reader (lib/site.js), which stops on a page that ships some of them and on
 * a text named for no language of the site. The home page's text is the
 * index of the site, `/llms.txt`, where an agent looks first: a home page
 * without one stops the build here.
 *
 * `llms-full.txt` is a build artefact, not a committed file: it is a pure,
 * deterministic concatenation of the committed per-page texts, the same
 * way `robots.txt` and `sitemap.xml` are generated into `dist/` by prerender.js.
 * Route ↔ page directory comes from the router (lib/route-sources.js) — which
 * expands blog posts from disk — and the locales, the production URL and the
 * name of the site come from the site's reader (lib/site.js), the single
 * sources the rest of the pipeline already uses.
 *
 * Usage: node tools/scripts/build-llms.js   (requires dist/ — run the build first)
 */

import {
  existsSync,
  mkdirSync,
  copyFileSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRouteMap } from './lib/route-sources.js';
import { addressIn, fileIn, readIdentity, readSite, readTexts, siteHost } from './lib/site.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DIST = path.join(ROOT, 'dist');
const rel = (file) => path.relative(ROOT, file).split(path.sep).join('/');
const log = (msg) => console.log(`[llms] ${msg}`);
const die = (msg) => {
  console.error(`[llms] ${msg}`);
  process.exit(1);
};

if (!existsSync(DIST)) die('dist/ not found — run the build first');

const site = readSite(ROOT);
const BASE_URL = site.url.replace(/\/$/, '');
const LOCALES = site.locales;
const { name: HOST } = siteHost(site);

// Page boundary. Not `---`: pages use that as a horizontal rule, so it cannot
// mark a section break unambiguously. A long rule is still a markdown HR,
// occurs nowhere in the content, and splits cleanly on /^-{4,}$/.
const SEPARATOR = '-'.repeat(80);

/**
 * Drop a page's leading notice blockquote. It is identical in every page file,
 * so in a concatenation it would repeat once per page; the header carries it
 * once instead. The `**path:**` coordinate line that follows is kept — it is
 * what tells the reader which page a section came from.
 *
 * @param {string} text
 * @returns {string}
 */
function stripNotice(text) {
  const lines = text.split('\n');
  let i = 0;
  while (i < lines.length && lines[i].startsWith('>')) i++;
  while (i < lines.length && lines[i].trim() === '') i++;
  return lines.slice(i).join('\n').trim();
}

/**
 * @param {string} locale
 * @param {number} pageCount  Stated up front so a reader that counts fewer `path:`
 *   sections knows its copy was truncated in transit rather than trusting a short read.
 * @returns {string}
 */
function fullHeader(locale, pageCount) {
  // The name of the site, as its identity says it in the language of the text.
  const { file, name } = readIdentity(ROOT, site, locale);
  if (typeof name !== 'string' || name.length === 0) throw new Error(`${file}: ${locale}.name is not a name`);
  const others = LOCALES.filter((l) => l !== locale)
    .map((l) => `**${l}:** ${BASE_URL}${addressIn(l, '/llms-full.txt')}`)
    .join(' · ');
  return [
    `# ${name}`,
    '',
    '> **Full site content — every page that ships an llms.txt, in a single file.**',
    '>',
    `> **EN:** The ${pageCount} pages of ${HOST} that carry an \`llms.txt\`,`,
    '> concatenated from those files. Pages are separated by a rule of',
    '> exactly 80 dashes, and each page opens with the `path:` coordinate it came',
    `> from — so this file holds ${pageCount} such separators and ${pageCount} \`path:\` lines. A plain`,
    "> `---` inside a page is that page's own horizontal rule, NOT a page break.",
    '> Interactive components are replaced by their source data or a short directive',
    '> — read those as data pointers, not missing content.',
    '>',
    `> **TR:** ${HOST} sitesinin \`llms.txt\` taşıyan ${pageCount} sayfası,`,
    '> bu dosyalardan birleştirildi. Sayfalar tam',
    '> olarak 80 çizgilik bir ayraçla ayrılır ve her sayfa geldiği `path:`',
    `> koordinatıyla başlar — yani bu dosyada ${pageCount} ayraç ve ${pageCount} adet \`path:\` satırı`,
    "> vardır. Sayfa içindeki düz `---` o sayfanın kendi yatay çizgisidir, sayfa",
    '> ayracı DEĞİLDİR. İnteraktif bileşenler kaynak verisiyle veya kısa bir',
    '> direktifle değiştirildi — eksik içerik değil, veri işaretçisi olarak okuyun.',
    '',
    `**locale:** ${locale} · **pages:** ${pageCount} · ${others}`,
  ].join('\n');
}

/** The pages of the site, by their routes. A route table that cannot be read stops the build here. */
const readRoutes = () => {
  try {
    return buildRouteMap(path.join(ROOT, 'src/router/index.tsx'), path.join(ROOT, 'src'));
  } catch (error) {
    return die(error.message);
  }
};
const routeMap = readRoutes();

// Every page is read before anything is copied: a page that ships its text
// in some languages, or a text that names no language of the site, stops the
// build with nothing of it in dist/.
/** @type {Array<{ route: string, texts: Record<string, string> }>} */
const shipped = [];
/** @type {string[]} */
const missing = [];
/** @type {string[]} */
const wrong = [];
for (const [route, dir] of [...routeMap].sort((a, b) => a[0].localeCompare(b[0]))) {
  try {
    const texts = readTexts(ROOT, site, dir);
    if (texts) shipped.push({ route, texts });
    else missing.push(route);
  } catch (error) {
    wrong.push(`${route}: ${error.message}`);
  }
}
if (wrong.length > 0) die(wrong.join('\n[llms] '));
if (!shipped.some(({ route }) => route === '/')) {
  die(`the home page ships no llms text: ${LOCALES.map((locale) => rel(path.join(routeMap.get('/') ?? ROOT, fileIn('llms', locale, 'txt')))).join(' and ')} would be the site's /llms.txt`);
}

/** @type {Record<string, string[]>} */
const sections = Object.fromEntries(LOCALES.map((l) => [l, []]));
for (const { texts } of shipped) {
  for (const locale of LOCALES) sections[locale].push(stripNotice(readFileSync(texts[locale], 'utf8')));
}
// The whole file of each language is put together before anything is
// written: an identity that does not give the site's name in a language
// stops the build here.
/** @type {Record<string, string>} */
const full = {};
for (const locale of LOCALES) {
  try {
    full[locale] = `${fullHeader(locale, sections[locale].length)}\n\n${SEPARATOR}\n\n${sections[locale].join(`\n\n${SEPARATOR}\n\n`)}\n`;
  } catch (error) {
    die(error.message);
  }
}

for (const { route, texts } of shipped) {
  // route '/' → dist/ ; '/blog/merhaba-dunya' → dist/blog/merhaba-dunya/
  const dest = path.join(DIST, route.replace(/^\//, ''));
  mkdirSync(dest, { recursive: true });
  for (const locale of LOCALES) copyFileSync(texts[locale], path.join(dest, fileIn('llms', locale, 'txt')));
}

log(`Copied ${shipped.length * LOCALES.length} file(s) across ${shipped.length} page(s).`);
if (missing.length) log(`No llms text: ${missing.join(', ')}`);

// llms-full — one file per locale, in the same route order as the copy pass
for (const locale of LOCALES) {
  const name = fileIn('llms-full', locale, 'txt');
  writeFileSync(path.join(DIST, name), full[locale], 'utf8');
  log(`${name} — ${sections[locale].length} page(s), ${(full[locale].length / 1024).toFixed(1)} KB`);
}
