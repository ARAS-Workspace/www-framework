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
 * Generate a per-locale OG cover for every blog post.
 *
 *   node tools/scripts/generate-covers.js            → all posts, every locale of the site
 *   node tools/scripts/generate-covers.js <slug> …   → only the named posts
 *
 * Covers are a **build artifact**, not committed source. This reads each post's
 * meta.json, draws the site's card design (src/local/brand/cover.ts) with
 * tools/scripts/og, and writes it to
 * public/assets/blog/<slug>/cover.<locale>.png. Vite copies public/ verbatim
 * into dist/, so the card ships at the stable, unhashed URL an OG crawler needs
 * (/assets/blog/<slug>/cover.<locale>.png) with no copy step of our own.
 *
 * Because it runs in `prod` before the build, a change to a post's title or
 * description regenerates its cover automatically — there is nothing to commit
 * and nothing to drift, so no CI check is needed. When no slugs are given it
 * clears the output directory first, so a deleted post leaves no stale cover.
 */

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { createRenderer } from './og/lib/render.js';
import { readIdentity, readSite } from './lib/site.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
// The design of the card is the site's. It is read once there is a post to
// draw: a site without posts need not have one.
const DESIGN = 'src/local/brand/cover.ts';
const POSTS_DIR = path.join(ROOT, 'src/pages/blog/posts');
const OUT_DIR = path.join(ROOT, 'public/assets/blog');
// The locales come from the site's reader, the author and the regions from
// the site's SEO identity, each from the block of its own language.
const site = readSite(ROOT);
const LOCALES = site.locales;

// The author of a post that names none is the site's, where the application
// takes it too (meta.author ?? site.author.name): in the language of the
// cover, as the page of that language names it.
const OWNER = Object.fromEntries(
  LOCALES.map((locale) => {
    const { file, author } = readIdentity(ROOT, site, locale);
    if (typeof author?.name !== 'string' || author.name.length === 0) {
      throw new Error(`${file}: ${locale}.author.name is not a name`);
    }
    return [locale, author.name];
  })
);

// The region a date is written in, for each locale. The identity names it the
// way Open Graph does ('tr_TR'), and Intl takes the same with a hyphen.
const INTL_LOCALE = Object.fromEntries(
  LOCALES.map((locale) => {
    const { file, locale: region } = readIdentity(ROOT, site, locale);
    if (typeof region !== 'string' || !/^[a-z]{2,3}_[A-Z]{2}$/.test(region)) {
      throw new Error(`${file}: ${locale}.locale is not a language and a region ('tr_TR')`);
    }
    return [locale, region.replace('_', '-')];
  })
);

const log = (msg) => console.log(`[covers] ${msg}`);

/**
 * 'DD/MM/YYYY HH:mm' → the day it names, as a Date at the midnight of that
 * day in UTC. The stamp is wall-clock time in the site's zone, and a cover
 * shows the day as it is written: that takes no zone.
 */
function parseKvDay(kv) {
  const [datePart] = kv.split(' ');
  const [d, m, y] = datePart.split('/').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

/** Long localized date, e.g. '20 Temmuz 2026' / 'July 20, 2026'. */
function formatDate(kv, locale) {
  const date = parseKvDay(kv);
  if (Number.isNaN(date.getTime())) return kv;
  return new Intl.DateTimeFormat(INTL_LOCALE[locale], {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    // The day of the Date above, whatever the zone of the machine that draws.
    timeZone: 'UTC',
  }).format(date);
}

/** Tags as a single line: 'ağ · wireguard'. */
const formatTags = (tags) => (Array.isArray(tags) ? tags.filter(Boolean).join('  ·  ') : '');

/** Map a post's meta.json to the renderer's field values for one locale. */
function valuesFor(meta, locale) {
  const seo = meta.seo?.[locale] ?? {};
  return {
    title: seo.title ?? '',
    description: seo.description ?? '',
    author: meta.author ?? OWNER[locale],
    date: formatDate(meta.kv?.createdAt ?? '', locale),
    tags: formatTags(seo.tags),
  };
}

// ── Main ───────────────────────────────────────────────────────────

const filter = new Set(process.argv.slice(2));

if (!existsSync(POSTS_DIR)) {
  log('no posts directory — nothing to do');
  process.exit(0);
}

const slugs = readdirSync(POSTS_DIR, { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => e.name)
  .filter((slug) => existsSync(path.join(POSTS_DIR, slug, 'meta.json')))
  .filter((slug) => filter.size === 0 || filter.has(slug))
  .sort();

if (slugs.length === 0) {
  log(filter.size ? `no matching posts: ${[...filter].join(', ')}` : 'no posts found');
  process.exit(0);
}

// A full run owns the whole output directory, so a post deleted since the last
// run leaves no orphan cover behind. A filtered run only touches its slugs.
if (filter.size === 0) {
  rmSync(OUT_DIR, { recursive: true, force: true });
}

if (!existsSync(path.join(ROOT, DESIGN))) throw new Error(`${DESIGN} not found: the site has posts and no design of their cover`);
const { cover } = await import(pathToFileURL(path.join(ROOT, DESIGN)).href);
const { renderPng } = createRenderer(cover, path.join(ROOT, path.dirname(DESIGN)));

let written = 0;
for (const slug of slugs) {
  const meta = JSON.parse(readFileSync(path.join(POSTS_DIR, slug, 'meta.json'), 'utf8'));
  const dest = path.join(OUT_DIR, slug);
  mkdirSync(dest, { recursive: true });

  for (const locale of LOCALES) {
    const png = renderPng(valuesFor(meta, locale));
    writeFileSync(path.join(dest, `cover.${locale}.png`), png);
    written += 1;
  }
  log(`${slug} → cover.{${LOCALES.join(',')}}.png`);
}

log(`Wrote ${written} cover(s) across ${slugs.length} post(s).`);
