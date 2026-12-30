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
 * The deployed worker of the chat, asked from outside (lib/worker-questions.js).
 *
 * No question reaches the model: each is turned down before it, for the
 * session it lacks. A run costs nothing and leaves nothing on record.
 *
 * What it does not see: a security check whose secret is no longer good turns
 * a made-up token down as a good secret does, and whether the model answers is
 * known only to one who passed the check.
 *
 * Usage:
 *   npm run test:chat-worker -- https://ai.example.com
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSite } from './lib/site.js';
import { askWorker, inItsLanguage } from './lib/worker-questions.js';

const SITE = readSite(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'));

const [worker] = process.argv.slice(2);
if (!/^https?:\/\//.test(worker ?? '')) {
  console.error('[test-chat-worker] the address of the worker is not given');
  process.exit(2);
}

const json = { 'content-type': 'application/json' };
/** What the worker's envelope has to name as the reason. */
const refusal = (/** @type {string} */ type) => (/** @type {any} */ { error }) => (error?.type === type ? null : `the reason is ${error?.type}, not ${type}`);
const [chat, session] = [inItsLanguage(), inItsLanguage()];

process.exit(
  await askWorker({ name: 'test-chat-worker', worker, site: new URL(SITE.url).origin }, [
    ...SITE.locales.flatMap((language) => [
      {
        what: `a question without a session is turned down, in ${language}`,
        path: `/api/v1/chat?locale=${language}`,
        headers: json,
        body: JSON.stringify({ messages: [{ role: 'user', content: 'x' }] }),
        status: 401,
        says: (/** @type {any} */ answer) => refusal('SESSION_INVALID')(answer) ?? chat(language, answer.error.message),
      },
      {
        what: `a made-up token opens no session, in ${language}`,
        path: `/api/v1/session?locale=${language}`,
        headers: json,
        body: JSON.stringify({ turnstileToken: 'made-up', locale: language }),
        status: 403,
        says: (/** @type {any} */ answer) => refusal('TURNSTILE_FAILED')(answer) ?? session(language, answer.error.message),
      },
    ]),
    { what: 'a browser may ask from the site', path: '/api/v1/chat', method: 'OPTIONS', headers: { 'access-control-request-method': 'POST' }, status: 204 },
    { what: 'and from no other', path: '/api/v1/chat', method: 'OPTIONS', from: 'https://example.com', headers: { 'access-control-request-method': 'POST' }, status: 204, closed: true },
    { what: 'a question is sent, not looked up', path: '/api/v1/chat', method: 'GET', status: 405, says: refusal('METHOD_NOT_ALLOWED') },
    { what: 'an address the worker does not have', path: '/api/v1/none', method: 'GET', status: 404, says: refusal('NOT_FOUND') },
  ])
);
