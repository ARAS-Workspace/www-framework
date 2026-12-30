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
 * The chat's English Carbon texts, held to the package they are a copy of.
 *
 * Carbon's chat component ships with an English language pack only. The lang
 * files of the chat (src/shared/ai-chat/lang.<language>.json) hold the texts
 * of it that a page can show, under "carbon", once for each language. The
 * English file holds Carbon's own text for them: a copy, made so that both
 * files carry the same keys. When a version of the package says one of them
 * another way, the copy still says the old words, and the page shows them in
 * place of Carbon's.
 *
 * This check reads the pack out of the installed package and compares the
 * copy with it, key by key. A text that is not the package's own fails the
 * check with both texts, and so does a key the package holds no text for.
 *
 * The package has to be installed (npm ci), which is why this is no rule of
 * the structure check: that one runs on Node alone.
 *
 *   npm run test:carbon-texts
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCarbonTexts } from './lib/carbon-texts.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const LANG = 'src/shared/ai-chat/lang.en.json';
const GROUP = 'carbon';

const log = (msg) => console.log(`[test-carbon-texts] ${msg}`);
const die = (msg) => {
  console.error(`[test-carbon-texts] ${msg}`);
  process.exit(1);
};

const ours = JSON.parse(readFileSync(path.join(ROOT, LANG), 'utf8'))[GROUP];
if (!ours || typeof ours !== 'object' || Object.keys(ours).length === 0) die(`${LANG} holds no "${GROUP}" group`);
const keys = Object.keys(ours);

const { version, pack } = await readCarbonTexts(ROOT, keys).catch((error) => die(error.message));

log(`@carbon/ai-chat ${version}: its English pack holds ${Object.keys(pack).length} texts, the lang file copies ${keys.length} of them`);
let differ = 0;
for (const key of keys) {
  if (typeof pack[key] !== 'string') {
    differ += 1;
    log(`  ✗ ${key}: the package holds no text for it`);
  } else if (pack[key] !== ours[key]) {
    differ += 1;
    log(`  ✗ ${key}: the lang file says ${JSON.stringify(ours[key])}, the package says ${JSON.stringify(pack[key])}`);
  } else {
    log(`  ✓ ${key}`);
  }
}
log(`${keys.length - differ} of ${keys.length} are the package's own text, ${differ} differ`);
process.exit(differ === 0 ? 0 : 1);
