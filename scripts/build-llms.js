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
 * Copy each page's committed `llms/` directory into the built `dist/` output at
 * its route path, then concatenate those pages into `dist/llms-full/<locale>.txt`
 * — so the CF worker can serve both `/<locale>/…/llms.txt` and
 * `/<locale>/llms-full.txt` as static text. Runs after prerender in
 * `npm run prod`. A page that ships a text ships it in every language of the
 * site: the worker serves a text under its language or not at all.
 *
 * `llms-full.txt` is a build artefact, not a committed file: it is a pure,
 * deterministic concatenation of the committed per-page `llms/` files, the same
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
  readdirSync,
  mkdirSync,
  copyFileSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRouteMap } from './lib/route-sources.js';
import { addressIn, readIdentity, readSite, siteHost } from './lib/site.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DIST = path.join(ROOT, 'dist');
const log = (msg) => console.log(`[llms] ${msg}`);

if (!existsSync(DIST)) {
  console.error('[llms] dist/ not found — run the build first');
  process.exit(1);
}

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
  const { file, name } = readIdentity(ROOT, site, locale);
  if (typeof name !== 'string' || name.length === 0) throw new Error(`${file}: name is not a name`);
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

const routeMap = buildRouteMap(path.join(ROOT, 'src/router/index.tsx'), path.join(ROOT, 'src'));

let copied = 0;
/** @type {string[]} */
const missing = [];
/** @type {string[]} */
const partial = [];
/** @type {Record<string, string[]>} */
const sections = Object.fromEntries(LOCALES.map((l) => [l, []]));

for (const [route, dir] of [...routeMap].sort((a, b) => a[0].localeCompare(b[0]))) {
  const src = path.join(dir, 'llms');
  const files = existsSync(src) ? readdirSync(src).filter((f) => f.endsWith('.txt')) : [];
  if (files.length === 0) {
    missing.push(route);
    continue;
  }
  const lacking = LOCALES.filter((locale) => !files.includes(`${locale}.txt`));
  if (lacking.length > 0) partial.push(`${route} (${lacking.map((locale) => `${locale}.txt`).join(', ')})`);
  // route '/' → dist/llms/ ; '/blog/merhaba-dunya' → dist/blog/merhaba-dunya/llms/
  const dest = path.join(DIST, route.replace(/^\//, ''), 'llms');
  mkdirSync(dest, { recursive: true });
  for (const file of files) {
    copyFileSync(path.join(src, file), path.join(dest, file));
    const locale = path.basename(file, '.txt');
    if (sections[locale]) {
      sections[locale].push(stripNotice(readFileSync(path.join(src, file), 'utf8')));
    }
  }
  copied += files.length;
}

if (partial.length > 0) {
  console.error(`[llms] a page ships its llms text in every language of the site or in none. Not there: ${partial.join('; ')}`);
  process.exit(1);
}

log(`Copied ${copied} file(s) across ${routeMap.size - missing.length} page(s).`);
if (missing.length) log(`No llms/: ${missing.join(', ')}`);

// llms-full — one file per locale, in the same route order as the copy pass
const fullDir = path.join(DIST, 'llms-full');
mkdirSync(fullDir, { recursive: true });
for (const locale of LOCALES) {
  const parts = sections[locale];
  if (parts.length === 0) continue;
  const out = `${fullHeader(locale, parts.length)}\n\n${SEPARATOR}\n\n${parts.join(`\n\n${SEPARATOR}\n\n`)}\n`;
  writeFileSync(path.join(fullDir, `${locale}.txt`), out, 'utf8');
  log(`llms-full/${locale}.txt — ${parts.length} page(s), ${(out.length / 1024).toFixed(1)} KB`);
}
