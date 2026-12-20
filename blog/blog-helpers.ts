// SPDX-License-Identifier: AGPL-3.0-or-later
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

import { toISO, toPlainISO } from '@shared/lib/date-helpers';

/**
 * Format a `meta.json` kv date ('DD/MM/YYYY HH:mm', in the site's time zone)
 * as a localized long date, e.g. '23 Temmuz 2026' / 'July 23, 2026'.
 * Falls back to the raw string if the date can't be parsed.
 *
 * @param kvDate - The date as the post's meta.json holds it
 * @param language - The language and region to write it in, as a BCP 47 tag
 *   ('tr-TR'). A site names its regions in its own identity, and the caller
 *   takes the tag from there (`languageTag` of the SEO module).
 * @param timeZone - The zone the date is written in ('Europe/Istanbul'). A
 *   site names its own in its values, and its pages hand it down.
 */
export const formatBlogDate = (kvDate: string, language: string, timeZone: string): string => {
  const date = new Date(toISO(kvDate, timeZone));
  if (Number.isNaN(date.getTime())) return kvDate;
  return new Intl.DateTimeFormat(language, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    // The day of the site's zone wherever the page is rendered or read: the
    // kv date is written in that zone, and a clock in another would show
    // another day.
    timeZone,
  }).format(date);
};

/**
 * Comparator for sorting posts newest-first by their kv `createdAt`. The
 * dates of a site are written in one zone, so they are compared as they are
 * written: in ISO 8601 form they compare lexicographically in the order of
 * time.
 */
export const byCreatedDesc = (a: string, b: string): number => toPlainISO(b).localeCompare(toPlainISO(a));
