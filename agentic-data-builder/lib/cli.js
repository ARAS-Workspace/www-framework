/**
 *  █████╗ ██████╗  █████╗ ███████╗
 * ██╔══██╗██╔══██╗██╔══██╗██╔════╝
 * ███████║██████╔╝███████║███████╗
 * ██╔══██║██╔══██╗██╔══██║╚════██║
 * ██║  ██║██║  ██║██║  ██║███████║
 * ╚═╝  ╚═╝╚═╝  ╚═╝╚═╝  ╚═╝╚══════╝
 *
 * Copyright (C) 2026 Rıza Emre ARAS <r.emrearas@proton.me>
 *
 * This file is part of www-framework.
 *
 * www-framework is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program. If not, see <https://www.gnu.org/licenses/>.
 */
// noinspection JSValidateTypes

import path from 'node:path';
import { Command } from 'commander';
import { TOOL_ROOT } from './config.js';
import { log, rel } from './formatters.js';
import { generate, generateSite } from './generate.js';

/**
 * Say what was written, which components of the body had no rule, and which of
 * its icons Carbon's data gives no name to.
 * @param {import('./generate.js').Written} text
 */
function report({ input, output, unknown, nameless }) {
  log.success(`${rel(input)} → ${rel(output)}`);
  if (unknown.length) {
    log.warn(`No rule for: ${unknown.join(', ')} (used fallback directive)`);
  }
  if (nameless.length) {
    log.warn(`Icons Carbon's data does not name: ${nameless.join(', ')} (written by their tags)`);
  }
}

/**
 * Parse argv and run the generator:
 *   agentic-data-builder [options] [input]
 *
 * With the body of a page (`index.<locale>.mdx`) it writes that body's text
 * beside it, as `llms.<locale>.txt`. With none it goes through the pages of
 * the site it stands in (tools/agentic-data-builder under the site's root)
 * and writes the text of every body it finds there.
 *
 * @param {string[]} argv
 * @returns {Promise<void>}
 */
export async function run(argv) {
  const program = new Command();
  program
    .name('agentic-data-builder')
    .description('Generate LLM-friendly markdown from docs MDX sources')
    .version('1.0.0', '-v, --version')
    .argument('[input]', 'Path to one index.<locale>.mdx; without it, every page of the site')
    // Where a text is written is not asked: a second path would be left unread.
    .allowExcessArguments(false)
    .option('--no-header', 'Do not prepend the bilingual template header')
    .action(
      /**
       * @param {string | undefined} input
       * @param {{ header: boolean }} opts
       * @returns {Promise<void>}
       */
      async (input, opts) => {
        if (input !== undefined) {
          report(await generate(input, opts));
          return;
        }
        const { pages, idle } = await generateSite(path.resolve(TOOL_ROOT, '../..'), opts);
        for (const { texts } of pages) texts.forEach(report);
        if (idle.length) log.warn(`Rules of the site that no body asked for: ${[...idle].sort().join(', ')}`);
      },
    );

  await program.parseAsync(argv);
}
