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
 * A deployed worker, asked from outside the way a page of the site asks it.
 *
 * Nothing here has passed a security check, and nothing pretends to. The
 * worker is asked what it refuses, and it is held to refusing it the way it
 * is meant to: with its status, to the site alone, in the language that was
 * asked for. A worker that is down, that lost its address or that no longer
 * lets the site read its answers fails here.
 */

/** How long an answer is waited for. */
const TIMEOUT_MS = 20_000;

/**
 * @typedef {Object} Question
 * @property {string} what  What is asked, in words.
 * @property {string} [path]  The path at the worker. Its root where none is named.
 * @property {string} [method]  POST where none is named.
 * @property {string} [from]  The origin the request comes from. The site where none is named.
 * @property {Record<string, string>} [headers]
 * @property {string} [body]
 * @property {number} status  What the worker has to answer with.
 * @property {boolean} [closed]  Whether the answer may be read by nobody: it names no origin.
 * @property {(answer: any) => string | null} [says]  What is wrong with the JSON of the answer. Null when nothing is.
 */

/**
 * Asks a worker one question after the other and prints how each went.
 *
 * @param {{ name: string, worker: string, site: string }} of  The name the lines begin with, the address of the worker and the origin of the site.
 * @param {Question[]} questions
 * @returns {Promise<number>} the exit code
 */
export async function askWorker({ name, worker, site }, questions) {
  let failed = 0;
  console.log(`[${name}] ${worker} is asked ${questions.length} questions`);
  for (const { what, path = '', method = 'POST', from = site, headers = {}, body, status, closed = false, says } of questions) {
    let wrong;
    try {
      const answer = await fetch(worker.replace(/\/$/, '') + path, { method, headers: { origin: from, ...headers }, body, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
      const text = await answer.text();
      const readers = answer.headers.get('access-control-allow-origin');
      if (answer.status !== status) wrong = `status ${answer.status}, not ${status}`;
      else if (readers !== (closed ? null : from)) wrong = `may be read by ${readers ?? 'nobody'}`;
      else wrong = says ? says(JSON.parse(text)) : null;
    } catch (error) {
      wrong = `no answer that can be read (${error instanceof Error ? error.message : error})`;
    }
    if (wrong !== null) failed += 1;
    console.log(wrong === null ? `  ✓ ${what}` : `  ✗ ${what}\n      ${wrong}`);
  }
  console.log(`[${name}] ${questions.length - failed} passed, ${failed} failed`);
  return failed === 0 ? 0 : 1;
}

/**
 * Holds the sentences a worker gives for one question to being there, and
 * another one in each language.
 *
 * @returns {(language: string, sentence: unknown) => string | null}
 */
export function inItsLanguage() {
  /** @type {Map<unknown, string>} */
  const given = new Map();
  return (language, sentence) => {
    if (typeof sentence !== 'string' || sentence === '') return 'no sentence for the visitor';
    const before = given.get(sentence);
    given.set(sentence, language);
    return before === undefined || before === language ? null : `the sentence of "${before}" for "${language}": ${sentence}`;
  };
}
