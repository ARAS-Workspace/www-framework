// SPDX-License-Identifier: AGPL-3.0-or-later
// noinspection JSUnusedGlobalSymbols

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
 * OG card renderer.
 *
 * The card is *built* from a design object rather than filled into an exported
 * Illustrator SVG: the layout (canvas, background, signature placement, and one
 * spec per text field) is the site's (`src/local/brand/cover.ts`), and this
 * module turns it plus a set of values into a PNG. Swapping the design is an
 * edit of that file — the signature and the fonts are the only drawings read.
 *
 * resvg runs with `loadSystemFonts: false` and only the two faces below, so the
 * output is byte-identical on every machine (a CI runner without IBM Plex
 * installed renders exactly what a local machine does).
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

import { loadFont, wrap, escapeXml } from './text.js';

const FONT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '../fonts');
// The faces a design may name. resvg selects fonts by these family names;
// `family` must match the font's internal name (SemiBold registers as "IBM Plex
// Sans SemiBold", not weight 600 on the base family).
const FONTS = {
  regular: { file: path.join(FONT_DIR, 'IBMPlexSans-Regular.ttf'), family: 'IBM Plex Sans' },
  semibold: { file: path.join(FONT_DIR, 'IBMPlexSans-SemiBold.ttf'), family: 'IBM Plex Sans SemiBold' },
};

/** Pull the inner markup out of the signature SVG's single `<g>`. */
function readSignatureInner(file) {
  const svg = readFileSync(file, 'utf8');
  const match = svg.match(/<g[^>]*>([\s\S]*?)<\/g>/);
  if (!match) throw new Error(`signature file has no <g>: ${file}`);
  return match[1].trim();
}

/**
 * Prepare the reusable pieces a design needs — fonts loaded for measurement
 * and the signature markup — once, so a batch of cards doesn't re-read them per
 * post. The path of the signature is resolved relative to `designDir`.
 *
 * @param {object} design
 * @param {string} designDir  The directory the design stands in.
 */
export function createRenderer(design, designDir) {
  const measureFonts = Object.fromEntries(
    Object.entries(FONTS).map(([key, { file }]) => [key, loadFont(file)])
  );
  const signatureInner = design.signature ? readSignatureInner(path.resolve(designDir, design.signature.file)) : null;

  /**
   * Build the card's SVG string for one set of values.
   * @param {Record<string, string>} values  Keyed by field name (title, …).
   */
  function buildSvg(values) {
    const { canvas, fields } = design;
    const parts = [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" ` +
        `viewBox="0 0 ${canvas.width} ${canvas.height}">`,
      // An opaque background: OG images land on unpredictable chat backdrops.
      `<rect width="${canvas.width}" height="${canvas.height}" fill="${canvas.background}" />`,
    ];

    if (design.signature && signatureInner) {
      const { x = 0, y = 0, scale = 1, fill } = design.signature;
      parts.push(
        `<g transform="translate(${x} ${y}) scale(${scale})" fill="${fill}">${signatureInner}</g>`
      );
    }

    // Field order follows the design object's key order.
    for (const [key, spec] of Object.entries(fields)) {
      const raw = values[key];
      if (raw == null || raw === '') continue;

      const fontSpec = FONTS[spec.font];
      const lines = spec.maxWidth
        ? wrap(measureFonts[spec.font], raw, spec.fontSize, spec.maxWidth, spec.maxLines)
        : [String(raw)];

      const lineHeight = spec.lineHeight ?? spec.fontSize * 1.25;
      const anchor = spec.anchor ?? 'start';
      const tspans = lines
        .map(
          (line, i) =>
            `<tspan x="${spec.x}" y="${spec.y + i * lineHeight}">${escapeXml(line)}</tspan>`
        )
        .join('');

      parts.push(
        `<text font-family="${fontSpec.family}" font-size="${spec.fontSize}" ` +
          `fill="${spec.fill}" text-anchor="${anchor}"` +
          `${spec.letterSpacing ? ` letter-spacing="${spec.letterSpacing}"` : ''}>${tspans}</text>`
      );
    }

    parts.push('</svg>');
    return parts.join('\n');
  }

  /**
   * Render one card to a PNG buffer.
   * @param {Record<string, string>} values
   * @returns {Buffer}
   */
  function renderPng(values) {
    const svg = buildSvg(values);
    const resvg = new Resvg(svg, {
      background: design.canvas.background,
      fitTo: { mode: 'width', value: design.canvas.width },
      font: {
        fontFiles: Object.values(FONTS).map(({ file }) => file),
        loadSystemFonts: false, // determinism: only the fonts we ship
        defaultFontFamily: FONTS.regular.family,
      },
    });
    return resvg.render().asPng();
  }

  return { buildSvg, renderPng };
}
