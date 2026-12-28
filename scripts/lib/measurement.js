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
 * What the measurement of visits (Cloudflare Web Analytics) needs of the
 * build and of the worker. The script of it is not in a document: the
 * application adds it in the browser, for a visitor who may be measured
 * (src/shared/measurement). A document says one thing about it, whether its
 * visitor is asked first. The build writes every document for a visitor who
 * is, and the worker writes the other word into the answer for one who is
 * not: a document no worker went over asks.
 */

/**
 * The countries whose visitors are asked before anything is measured, by
 * their ISO 3166 codes: the European Economic Area, the United Kingdom and
 * Switzerland. Reading how a page performed out of a visitor's browser may
 * need their word there, cookies or none. A part of a member state that has a
 * code of its own and stands in the Union (Åland, the French outermost
 * regions) is named too.
 */
export const ASKED_COUNTRIES = [
  ...['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE'],
  ...['IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE'],
  ...['IS', 'LI', 'NO'],
  ...['GB', 'CH'],
  ...['AX', 'GF', 'GP', 'MF', 'MQ', 'RE', 'YT'],
];

/** What a document holds for a visitor who is asked first, as the build writes it into every document. */
export const ASKED_MARK = '<meta name="measurement" content="asked">';

/** What the worker writes in its place for a visitor who is not. */
export const UNASKED_MARK = '<meta name="measurement" content="unasked">';

/** The origin the script reports to. The policy of a document has to let the page reach it. */
export const REPORTS_TO = 'https://cloudflareinsights.com';
