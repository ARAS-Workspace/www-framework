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

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { readSite } from './site.js';

/** The file a browser installs the site from. It names the site and its colour. */
export const MANIFEST_FILE = 'public/manifest.json';

const escaped = (/** @type {string} */ text) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/**
 * What index.html says of the site, by the names it stands under there. The
 * name and the colour are the ones the manifest gives a home screen, the
 * language is the site's default one. The build writes each document's own
 * language and title over the two later (prerender.js). A value that is
 * missing stops the build with its name.
 *
 * @param {string} root  Absolute path to the repository's root.
 * @returns {Record<string, string>}
 */
export function readShellValues(root) {
  const manifest = JSON.parse(readFileSync(path.join(root, MANIFEST_FILE), 'utf8'));
  const text = (/** @type {string} */ name) => {
    const value = manifest[name];
    if (typeof value !== 'string' || value.length === 0) throw new Error(`${MANIFEST_FILE}: ${name} is not a text`);
    return value;
  };
  return { SITE_LOCALE: readSite(root).defaultLocale, SITE_NAME: text('short_name'), SITE_COLOR: text('theme_color') };
}

/**
 * The Vite plugin that writes those values into index.html, in the build and
 * on the development server. A place index.html names and nothing gives stops
 * it, and so does a value no place asks for.
 *
 * @param {string} root  Absolute path to the repository's root.
 * @returns {import('vite').Plugin}
 */
export function siteShell(root) {
  return {
    name: 'site-shell',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        const values = readShellValues(root);
        const asked = new Set([...html.matchAll(/%(SITE_\w+)%/g)].map((place) => place[1]));
        const unmet = [...asked].filter((name) => !(name in values));
        const unasked = Object.keys(values).filter((name) => !asked.has(name));
        if (unmet.length > 0) throw new Error(`index.html asks for ${unmet.join(', ')}, which tools/scripts/lib/shell.js does not give`);
        if (unasked.length > 0) throw new Error(`index.html does not ask for ${unasked.join(', ')}`);
        return html.replace(/%(SITE_\w+)%/g, (_place, name) => escaped(values[name]));
      },
    },
  };
}
