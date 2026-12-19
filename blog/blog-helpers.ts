// SPDX-License-Identifier: AGPL-3.0-or-later
/*
 * Copyright (C) 2026 Rıza Emre ARAS <r.emrearas@proton.me>
 *
 * This file is part of emrearas.com.
 *
 * emrearas.com is free software: you can redistribute it and/or modify it
 * under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or (at your
 * option) any later version. See <https://www.gnu.org/licenses/>.
 */

import { toISO } from '@shared/lib/date-helpers';

/**
 * Format a `meta.json` kv date ('DD/MM/YYYY HH:mm', Istanbul time) as a
 * localized long date, e.g. '23 Temmuz 2026' / 'July 23, 2026'.
 * Falls back to the raw string if the date can't be parsed.
 *
 * @param kvDate - The date as the post's meta.json holds it
 * @param language - The language and region to write it in, as a BCP 47 tag
 *   ('tr-TR'). A site names its regions in its own identity, and the caller
 *   takes the tag from there (`languageTag` of the SEO module).
 */
export const formatBlogDate = (kvDate: string, language: string): string => {
  const date = new Date(toISO(kvDate));
  if (Number.isNaN(date.getTime())) return kvDate;
  return new Intl.DateTimeFormat(language, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    // Istanbul's day wherever the page is rendered or read: the kv date is
    // Istanbul time, and a clock in another zone would show another day.
    timeZone: 'Europe/Istanbul',
  }).format(date);
};

/**
 * Comparator for sorting posts newest-first by their kv `createdAt`.
 * ISO 8601 strings compare lexicographically in chronological order.
 */
export const byCreatedDesc = (a: string, b: string): number => toISO(b).localeCompare(toISO(a));
