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
 * A command that asks something over the network, run up to three times.
 *
 * Now and then a request gets no answer, and for a while after a deploy the
 * platform answers from the earlier build as well. Neither is a fault of the
 * site, and nobody should be woken for it. So a command that fails is run
 * anew after two minutes, and once more after another five. The last run
 * counts. One that passed only then leaves a warning on the run: a thing that
 * fails every few days is a finding too.
 *
 * Usage:
 *   node tools/scripts/again.js npm run test:deployed
 */

import { spawnSync } from 'node:child_process';

/** The seconds before the second run and before the third. Overridable, so that the script can be tried without them. */
const WAITS = (process.env.AGAIN_WAITS ?? '120,300').split(',').map(Number);

const [command, ...args] = process.argv.slice(2);
if (command === undefined) {
  console.error('[again] no command was given');
  process.exit(2);
}

for (let run = 0; ; run += 1) {
  const { status, error } = spawnSync(command, args, { stdio: 'inherit' });
  if (error) throw error;
  if (status === 0) {
    if (run > 0) console.log(`::warning::"${[command, ...args].join(' ')}" passed on run ${run + 1} of ${WAITS.length + 1}, after it had failed.`);
    process.exit(0);
  }
  if (run === WAITS.length) {
    console.error(`::error::"${[command, ...args].join(' ')}" failed ${run + 1} times in a row.`);
    process.exit(status ?? 1);
  }
  console.log(`[again] run ${run + 1} of ${WAITS.length + 1} failed. The next one starts in ${WAITS[run]} seconds.`);
  await new Promise((resolve) => setTimeout(resolve, WAITS[run] * 1000));
}
