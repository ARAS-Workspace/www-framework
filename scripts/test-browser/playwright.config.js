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
 * The browser suite: every page of the built site, opened in a browser, with
 * what goes wrong while it takes its document over followed, and every link
 * the pages draw (hydration.js). The question that goes before a visit is
 * measured, with what reaches Cloudflare (measurement.spec.js). And the chat
 * with the assistant, with what reaches its worker (chat.spec.js).
 *
 * A site that has something of its own to ask puts it under
 * scripts/test-browser of its repository: a file there that ends in .spec.js
 * is run with the others.
 *
 * Like the worker's contract suite it runs against the production artefact,
 * `wrangler pages dev` over the built `dist/`, the same worker and the same
 * asset store the deployment uses. Playwright starts that server for the run
 * and stops it afterwards.
 *
 * Usage:
 *   npm run prod            # the suite tests the build output — build first
 *   npm run test:browser
 *
 * And once more on a build that carries React's development build, which
 * says what a production build keeps to itself (hydration.js):
 *   NODE_ENV=development npm run prod
 *   npm run test:browser
 *   npm run prod            # the production build back in dist/
 *
 * The browsers are the three engines a visitor may come with: Chromium (its
 * headless shell), Firefox and WebKit, at the builds this package's
 * Playwright names. Once per Playwright version, from tools/scripts/:
 *   npx playwright install --only-shell chromium firefox webkit
 *
 * One engine alone:
 *   npm run test:browser -- --project=firefox
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
// A port of its own, so the suite can run beside the worker's contract suite.
// Overridable for the same reason that one is.
const PORT = Number(process.env.TEST_BROWSER_PORT) || 8791;
const BASE = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: ROOT,
  testMatch: ['tools/scripts/test-browser/*.spec.js', 'scripts/test-browser/*.spec.js'],
  // Playwright's own records of a run. build/ is ignored by the repository.
  outputDir: path.join(ROOT, 'build/test-browser'),
  fullyParallel: true,
  // The machine of a run stands still now and then: for eight seconds, on a
  // runner of GitHub. What is awaited is given longer than that, and the time
  // is spent only where it does not come.
  timeout: 60_000,
  expect: { timeout: 20_000 },
  // A test narrowed with .only would pass a run that skipped the rest.
  forbidOnly: !!process.env.CI,
  // On GitHub a failed step is also written onto the run as an annotation.
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: { baseURL: BASE },
  // A page that is taken over without a fault in one engine can differ in
  // another: they do not share the code that reads a document, formats a
  // date or runs a script.
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'firefox', use: { browserName: 'firefox' } },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
  webServer: {
    command: `tools/scripts/node_modules/.bin/wrangler pages dev dist --port ${PORT} --ip 127.0.0.1`,
    cwd: ROOT,
    url: `${BASE}/robots.txt`,
    // The suite tests the build it started a server for, never one left running.
    reuseExistingServer: false,
    // wrangler runs workerd as a child: the whole group is asked to end, so
    // no stray workerd keeps the port.
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
  },
});
