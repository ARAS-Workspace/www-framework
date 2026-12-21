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
 * The content security policy of a site's documents.
 *
 * A script runs when its tag carries the nonce of the response it came in. The
 * build writes a placeholder where the nonce goes (Vite's html.cspNonce in
 * base/vite.config.ts, and the links the prerender adds), and the worker puts
 * a new nonce into each document and into the policy it sends with it. What
 * those scripts load is trusted with them ('strict-dynamic'), so a script the
 * site loads from another host needs no address here.
 *
 * Every site has the same policy, and adds to it the sources its pages need
 * (contentSecurityPolicy in src/local/site.json). A source written %NAME% is
 * the origin of the build variable NAME, so an address kept in a variable does
 * not stand in the repository.
 */

/** What the build writes where the nonce goes. The worker puts the nonce there. */
export const NONCE_PLACEHOLDER = 'csp-nonce-placeholder';

/** Where the worker writes the nonce in the policy. */
export const NONCE_SOURCE = `'nonce-${NONCE_PLACEHOLDER}'`;

/** The policy of every site. */
const COMMON = {
  'default-src': ["'self'"],
  // https: is for a browser that knows no 'strict-dynamic'; one that knows it
  // reads neither https: nor an address.
  'script-src': [NONCE_SOURCE, "'strict-dynamic'", 'https:'],
  // A page sets styles in its markup (style="…"), and a nonce would turn
  // 'unsafe-inline' off for them.
  'style-src': ["'self'", "'unsafe-inline'"],
  'img-src': ["'self'", 'data:'],
  'font-src': ["'self'"],
  'connect-src': ["'self'"],
  'object-src': ["'none'"],
  'base-uri': ["'self'"],
  'form-action': ["'self'"],
  'frame-ancestors': ["'none'"],
};

/** The directives a site may add sources to. */
export const SITE_DIRECTIVES = ['script-src', 'style-src', 'img-src', 'font-src', 'connect-src', 'frame-src', 'worker-src', 'media-src'];

/** What the browser is not asked to give a page. */
export const PERMISSIONS_POLICY = 'camera=(), microphone=(), geolocation=(), payment=(), usb=()';

/**
 * The policy a site's documents are sent with, the nonce left as
 * NONCE_SOURCE. A source written %NAME% is the origin of the variable NAME of
 * the build.
 * @param {Record<string, string[]>} added  The site's own sources.
 * @param {Record<string, string>} variables  The variables of the build.
 * @returns {string}
 */
export function contentSecurityPolicy(added, variables) {
  const policy = Object.fromEntries(Object.entries(COMMON).map(([directive, sources]) => [directive, [...sources]]));
  for (const [directive, sources] of Object.entries(added)) {
    for (const source of sources) {
      const name = source.match(/^%(\w+)%$/)?.[1];
      let value = source;
      if (name) {
        if (!variables[name]) throw new Error(`contentSecurityPolicy names %${name}%, and the build has no variable ${name}`);
        value = new URL(variables[name]).origin;
      }
      policy[directive] ??= [];
      if (!policy[directive].includes(value)) policy[directive].push(value);
    }
  }
  return Object.entries(policy).map(([directive, sources]) => `${directive} ${sources.join(' ')}`).join('; ');
}
