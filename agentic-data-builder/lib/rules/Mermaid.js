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
// Rule (mechanical): <Mermaid chart={`…`} /> → a fenced ```mermaid block.
//
// The diagram is the text the body writes in `chart`. One that is put together
// while the page runs, or taken from a name, stops the run: the block would
// hold the name and not the diagram.

import { writtenText } from './_shared/mdast-text.js';

/** @typedef {import('../types.js').MdxProps} MdxProps */

/**
 * @param {MdxProps} props
 * @returns {string}
 */
export function rule({ chart }) {
  const source = typeof chart === 'object' ? writtenText(chart.estree) : chart;
  if (typeof source !== 'string') throw new Error('Mermaid: its chart is not a text written in the body');
  return '```mermaid\n' + source.trim() + '\n```';
}
