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
// Rule: an icon of @carbon/icons-react → its name, `(icon: Chemistry)`.
//
// The name is the one Carbon's own data gives the icon: `friendlyName` in the
// metadata.json of @carbon/icons, the name the icon library of Carbon's site
// shows it by. It is written as it stands there, in every language the same.
// What the icon means on its page is left to the reader of the text.
//
// An icon is known by the package its body takes it from (transform.js), not
// by its tag: Link, Image and Table are names of icons too. So no icon has an
// entry in the registry, and one a page has not drawn before needs none.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

/** The package a body takes its icons from. */
export const ICONS = '@carbon/icons-react';

/** The data on them: a package of its own, which base/package.json names. */
const DATA = '@carbon/icons/metadata.json';

/** @type {Map<string, string> | null} */
let names = null;

/**
 * Component name → the name Carbon gives the icon. The file is large (it
 * holds the drawings too), so it is read when a body draws the first icon,
 * and once. A run without the data stops: every icon would be written by its
 * tag, and the texts would change with nothing wrong in the site.
 * @returns {Map<string, string>}
 */
function readNames() {
  if (names) return names;
  let file;
  try {
    file = createRequire(import.meta.url).resolve(DATA);
  } catch {
    throw new Error(`${DATA} is not there, and the names of the icons are read from it: the package is not installed (npm ci), or it keeps its data elsewhere now`);
  }
  const { icons } = JSON.parse(readFileSync(file, 'utf8'));
  const read = new Map();
  for (const icon of Array.isArray(icons) ? icons : []) {
    const component = icon.moduleInfo?.global;
    if (component && icon.friendlyName) read.set(component, icon.friendlyName);
  }
  if (read.size === 0) throw new Error(`${file} names no icon: its form is not the one read here (moduleInfo.global, friendlyName)`);
  names = read;
  return names;
}

/**
 * The name Carbon's data gives an icon, or null for one it does not hold:
 * the two packages have versions of their own, and an icon can be in one of
 * them alone.
 * @param {string} icon  The name the package gives the component by.
 * @returns {string | null}
 */
export function nameOf(icon) {
  return readNames().get(icon) ?? null;
}

/**
 * @param {import('../types.js').MdxProps} _props
 * @param {{ name: string }} node  Named by the package's name for the icon.
 * @returns {string}
 */
export function rule(_props, node) {
  return `(icon: ${nameOf(node.name) ?? node.name})`;
}
