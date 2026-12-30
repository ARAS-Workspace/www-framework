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
 * The English texts of Carbon's chat component, read out of the installed
 * package. It ships with an English pack only, and the chat gives it the
 * words of the page's language for those a page can show
 * (src/shared/ai-chat/lang.<language>.json, under "carbon").
 *
 * The check of the English copy reads them here (test-carbon-texts.js), and so
 * does the browser suite, which holds the chat of a page in another language
 * to showing none of them (test-browser/chat.spec.js).
 */

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const PACKAGE = 'node_modules/@carbon/ai-chat';
// The file of the package that holds its English pack. The package gives the
// pack no name of its own, so it is found among what this file exports: the
// object that holds the texts asked for.
const PACK = `${PACKAGE}/dist/es/chat.languageUtils.js`;

/**
 * @param {string} root  Absolute path to the repository's root.
 * @param {string[]} keys  Some of the keys of the pack.
 * @returns {Promise<{ version: string, pack: Record<string, string> }>}
 */
export async function readCarbonTexts(root, keys) {
  if (!existsSync(path.join(root, PACK))) {
    throw new Error(`${PACK} is not there: the package is not installed (npm ci), or it keeps its texts elsewhere now`);
  }
  const { version } = JSON.parse(readFileSync(path.join(root, PACKAGE, 'package.json'), 'utf8'));
  const exported = Object.values(await import(pathToFileURL(path.join(root, PACK)).href));
  // How many of the keys asked for an exported value holds a text for.
  const held = (value) => (value && typeof value === 'object' ? keys.filter((key) => typeof value[key] === 'string').length : 0);
  /** @type {Record<string, string> | null} */
  const pack = exported.reduce((best, value) => (held(value) > held(best) ? value : best), null);
  if (!pack) throw new Error(`${PACK} exports no object that holds a text of the chat: the package keeps its texts elsewhere now`);
  return { version, pack };
}
