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
 * post-tool — scaffold and touch blog posts.
 *
 *   node tools/scripts/post-tool.js create <slug>   (npm run new-post <slug>)
 *   node tools/scripts/post-tool.js touch  <slug>   (npm run touch-post <slug>)
 *
 * `create` copies `src/pages/blog/_template/` to `src/pages/blog/posts/<slug>/`
 * and stamps the timestamps. That is the whole publish step — the router is
 * never touched, because `/blog/:slug` resolves posts from this directory at
 * runtime and `tools/scripts/lib/route-sources.js` expands the same listing at build
 * time. To unpublish, move the directory out of `posts/`.
 *
 * `touch` bumps `kv.updatedAt` only.
 */

import { existsSync, mkdirSync, cpSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { addressIn, fileIn, readSite } from './lib/site.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TEMPLATE_DIR = path.join(ROOT, 'src/pages/blog/_template');
const POSTS_DIR = path.join(ROOT, 'src/pages/blog/posts');

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const die = (msg) => {
  console.error(`[post-tool] ${msg}`);
  process.exit(1);
};
const log = (msg) => console.log(`[post-tool] ${msg}`);

/**
 * The current wall-clock time in the site's time zone, as 'DD/MM/YYYY HH:mm'.
 * The site names its zone in its values (src/local/site.json).
 */
function nowStamp() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: readSite(ROOT).timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const get = (type) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}`;
}

/** @param {string} slug @returns {string} absolute post directory */
function postDir(slug) {
  if (!SLUG_RE.test(slug)) die(`invalid slug (kebab-case expected): ${slug}`);
  return path.join(POSTS_DIR, slug);
}

/**
 * Write dates into a post's meta.json. Each value is replaced where it stands
 * in the text, so the rest of the file stays the way it was written.
 *
 * @param {string} dir
 * @param {Record<string, string>} dates  The fields of `kv` and their new values.
 */
function stampMeta(dir, dates) {
  const metaPath = path.join(dir, 'meta.json');
  if (!existsSync(metaPath)) die(`meta.json not found: ${metaPath}`);
  let text = readFileSync(metaPath, 'utf8');
  const { kv } = JSON.parse(text);
  for (const [name, stamp] of Object.entries(dates)) {
    const field = new RegExp(`("${name}"\\s*:\\s*)"[^"]*"`, 'g');
    if (typeof kv?.[name] !== 'string' || text.match(field)?.length !== 1) {
      die(`${metaPath}: expected one date under kv.${name}`);
    }
    text = text.replace(field, (_, before) => `${before}"${stamp}"`);
  }
  writeFileSync(metaPath, text, 'utf8');
}

/** The words of a list as a sentence reads them: 'a', 'a and b', 'a, b and c'. */
function listed(words) {
  return words.length < 3 ? words.join(' and ') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
}

// ── Commands ───────────────────────────────────────────────────────

function createPost(slug) {
  const dir = postDir(slug);
  if (!existsSync(TEMPLATE_DIR)) die(`template not found: ${TEMPLATE_DIR}`);
  if (existsSync(dir)) die(`post already exists: ${dir}`);

  // The site's values are read first, and a post is not begun with values
  // that do not read: the stamp is taken in the site's time zone, and the
  // steps printed at the end name its languages.
  const stamp = nowStamp();
  const site = readSite(ROOT);
  const { locales } = site;

  // What a post holds for each language of the site: a seo block in
  // meta.json and a body file, index.<locale>.mdx.
  const blocks = locales.map((locale) => `seo.${locale}`).join(' / ');
  const bodies = locales.map((locale) => fileIn('index', locale, 'mdx'));

  // The template is copied as it stands, and the build reads none of it:
  // one that lacks a body would begin a post the build then stops on.
  const lacking = bodies.filter((body) => !existsSync(path.join(TEMPLATE_DIR, body)));
  if (lacking.length > 0) die(`src/pages/blog/_template holds no ${listed(lacking)}: the template has a body for every language of the site`);

  mkdirSync(POSTS_DIR, { recursive: true });
  cpSync(TEMPLATE_DIR, dir, { recursive: true });

  stampMeta(dir, { createdAt: stamp, updatedAt: stamp });

  log(`created '${slug}' → src/pages/blog/posts/${slug}/`);
  log('');
  log('Next:');
  log(`  1. fill in meta.json  → ${blocks} titles + descriptions, tags`);
  log(`  2. write ${listed(bodies)}`);
  // The post's address under the language an address without one is sent to.
  log(`  3. npm run dev        → https://localhost:5173${addressIn(site.defaultLocale, `/blog/${slug}`)}`);
  log('  4. npm run generate-llms && commit   (cover is built by prod, not committed)');
}

function touchPost(slug) {
  const dir = postDir(slug);
  if (!existsSync(dir)) die(`post not found: ${dir}`);
  const stamp = nowStamp();
  stampMeta(dir, { updatedAt: stamp });
  log(`bumped updatedAt for '${slug}' → ${stamp}`);
}

// ── Entry ──────────────────────────────────────────────────────────

const [cmd, slug] = process.argv.slice(2);
if (!cmd || !slug) die('usage: node tools/scripts/post-tool.js <create|touch> <slug>');

switch (cmd) {
  case 'create':
    createPost(slug);
    break;
  case 'touch':
    touchPost(slug);
    break;
  default:
    die(`unknown command: ${cmd}`);
}
