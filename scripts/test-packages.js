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
 * The packages the site is built, tested and served with, looked up in the
 * list of known flaws (npm audit).
 *
 * GitHub looks up the default branch of a repository alone, and not the
 * repositories its submodules come from. The workers stand on branches of
 * their own, and the tools of the build are a submodule. So every lock file is
 * read here: those of all branches of the repository as GitHub holds them, and
 * those of the submodules at the commits this checkout has. Nothing is
 * installed, and the checkout is not written to.
 *
 * Not every flaw concerns the site: one may stand in a part of a package that
 * is not used, and wait for a release that mends it. Such a flaw is accepted
 * by its name and with the reason, in scripts/accepted-advisories.json of the
 * site:
 *
 *   [{ "id": "GHSA-xxxx-xxxx-xxxx", "why": "The site does not ..." }]
 *
 * A flaw that is not on the list fails the run. So does an entry without a
 * reason, and one that no lock file has any more: a list nobody tends would
 * let the next flaw of that name through.
 *
 * Usage:
 *   npm run test:packages
 */

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ACCEPTED_FILE = 'scripts/accepted-advisories.json';

const log = (/** @type {string} */ msg) => console.log(`[test-packages] ${msg}`);
const git = (/** @type {string} */ at, /** @type {string[]} */ ...args) => execFileSync('git', ['-C', at, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 });
const lines = (/** @type {string} */ text) => text.split('\n').filter((line) => line !== '');

/** @type {{ id: string, why: string }[]} */
const accepted = existsSync(path.join(ROOT, ACCEPTED_FILE)) ? JSON.parse(readFileSync(path.join(ROOT, ACCEPTED_FILE), 'utf8')) : [];

/**
 * The lock files, each with the package it belongs to.
 *
 * @param {string} work  A folder of its own to clone into.
 * @returns {{ from: string, lock: string, manifest: string }[]}
 */
function lockFiles(work) {
  const found = [];
  const locksIn = (/** @type {string} */ list) => lines(list).filter((file) => path.posix.basename(file) === 'package-lock.json');
  const beside = (/** @type {string} */ file) => path.posix.join(path.posix.dirname(file), 'package.json');

  // Read over HTTPS, which asks for no key, whatever the checkout is pushed over.
  const origin = git(ROOT, 'remote', 'get-url', 'origin').trim().replace(/^git@([^:]+):/, 'https://$1/');
  const clone = path.join(work, 'branches');
  execFileSync('git', ['clone', '--quiet', '--bare', '--depth', '1', '--no-single-branch', '--filter=blob:none', origin, clone], { stdio: ['ignore', 'ignore', 'inherit'] });
  for (const branch of lines(git(clone, 'for-each-ref', '--format=%(refname:short)', 'refs/heads'))) {
    for (const file of locksIn(git(clone, 'ls-tree', '-r', '--name-only', branch))) {
      found.push({ from: `${branch}: ${file}`, lock: git(clone, 'show', `${branch}:${file}`), manifest: git(clone, 'show', `${branch}:${beside(file)}`) });
    }
  }

  const modules = existsSync(path.join(ROOT, '.gitmodules')) ? lines(git(ROOT, 'config', '-f', '.gitmodules', '--get-regexp', '\\.path$')).map((line) => line.split(' ')[1]) : [];
  for (const module of modules) {
    const at = path.join(ROOT, module);
    for (const file of locksIn(git(at, 'ls-files'))) {
      found.push({ from: `${module}/${file}`, lock: readFileSync(path.join(at, file), 'utf8'), manifest: readFileSync(path.join(at, beside(file)), 'utf8') });
    }
  }
  return found;
}

/**
 * The known flaws of what a lock file names.
 *
 * @param {string} at  A folder of its own.
 * @param {{ lock: string, manifest: string }} files
 * @returns {{ packages: number, flaws: { id: string, title: string, severity: string, name: string, range: string }[] }}
 */
function audit(at, { lock, manifest }) {
  mkdirSync(at);
  writeFileSync(path.join(at, 'package-lock.json'), lock);
  writeFileSync(path.join(at, 'package.json'), manifest);
  const { stdout, stderr } = spawnSync('npm', ['audit', '--package-lock-only', '--json'], { cwd: at, encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, npm_config_update_notifier: 'false' } });
  let report;
  try {
    report = JSON.parse(stdout);
  } catch {
    report = {};
  }
  // The list that cannot be reached is no list without a flaw.
  if (report.vulnerabilities === undefined) throw new Error(`npm audit gave no report: ${report.message ?? report.error?.summary ?? stderr.trim().slice(0, 300)}`);
  // A package that only depends on a flawed one names it in words, and is left out: the flaw stands under its own package.
  const flaws = Object.values(report.vulnerabilities).flatMap(({ via }) => via.filter((/** @type {any} */ flaw) => typeof flaw === 'object'));
  return { packages: report.metadata.dependencies.total, flaws: flaws.map(({ url, title, severity, name, range }) => ({ id: path.posix.basename(url), title, severity, name, range })) };
}

const work = mkdtempSync(path.join(tmpdir(), 'test-packages-'));
const wrong = [];
/** @type {Map<string, { title: string, severity: string, name: string, range: string, places: string[] }>} */
const known = new Map();
try {
  const locks = lockFiles(work);
  if (locks.length === 0) throw new Error('no lock file was found');
  for (const [index, files] of locks.entries()) {
    const { packages, flaws } = audit(path.join(work, `lock-${index}`), files);
    log(`${files.from}: ${packages} packages, ${flaws.length === 0 ? 'no known flaw' : `${new Set(flaws.map(({ id }) => id)).size} known`}`);
    for (const { id, ...flaw } of flaws) {
      const entry = known.get(id) ?? { ...flaw, places: [] };
      if (!entry.places.includes(files.from)) entry.places.push(files.from);
      known.set(id, entry);
    }
  }
} catch (error) {
  console.error(`[test-packages] ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
} finally {
  rmSync(work, { recursive: true, force: true });
}

if (process.exitCode !== 1) {
  for (const [id, { title, severity, name, range, places }] of known) {
    const reason = accepted.find((entry) => entry.id === id)?.why;
    if (reason) log(`accepted: ${id}, ${name} ${range}. ${reason}`);
    else wrong.push(`${severity}: ${name} ${range}, ${title}\n      https://github.com/advisories/${id}\n      in ${places.join('\n         ')}`);
  }
  for (const { id, why } of accepted) {
    if (!why) wrong.push(`${ACCEPTED_FILE}: ${id} is accepted without a reason`);
    else if (!known.has(id)) wrong.push(`${ACCEPTED_FILE}: ${id} is in no lock file, and comes off the list`);
  }
  for (const line of wrong) console.log(`  ✗ ${line}`);
  log(wrong.length === 0 ? 'nothing to look into' : `${wrong.length} to look into`);
  process.exitCode = wrong.length === 0 ? 0 : 1;
}
