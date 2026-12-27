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
// Rule: <Figure src alt caption /> → the picture as a markdown image and, on a
// line of its own beneath it, its caption. A text shows no picture: what the
// picture is (alt) and what the page says under it (caption) are all of it
// that can be read, and the address lets a reader fetch the file.
//
// The three are read from the body as they are written there, each on one
// line, and written as they are: what is markdown in them is markdown in the
// text. A picture with no address or no words for what it shows, and a value
// given between braces ({…}) whatever it holds, stop the run, as they do for
// every rule (transform.js): the text would name a picture it cannot describe,
// or leave out one the page shows, and nothing would say so. The size the tag gives is for the page's layout and
// is not read.

/** @typedef {import('../types.js').MdxProps} MdxProps */

/**
 * A value of the tag as one line of text, or null where the tag does not give
 * it. One that is given and is no text written in the body stops the run.
 * @param {MdxProps} props
 * @param {string} name
 * @returns {string | null}
 */
function written(props, name) {
  const value = props[name];
  if (value === undefined) return null;
  if (typeof value !== 'string') throw new Error(`Figure: its ${name} is not a text written in the body`);
  return value.replace(/\s+/g, ' ').trim();
}

/**
 * @param {MdxProps} props
 * @returns {string}
 */
export function rule(props) {
  const src = written(props, 'src');
  const alt = written(props, 'alt');
  const caption = written(props, 'caption');
  if (!src) throw new Error('Figure: the body gives it no src');
  if (!alt) throw new Error('Figure: the body gives it no alt');
  // The address is one word of the link: a space or a bracket would end it
  // early, so each is written as its code.
  const target = src.replace(/[\s()<>]/g, (mark) => `%${mark.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`);
  const image = `![${alt}](${target})`;
  return caption ? `${image}\n\n_${caption}_` : image;
}
