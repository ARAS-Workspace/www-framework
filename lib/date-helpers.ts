/**
 * The dates of the content are written as wall-clock stamps, 'DD/MM/YYYY HH:mm',
 * in the time zone the site names. The time may be left out, and is then
 * midnight. These helpers turn a stamp into ISO 8601.
 */

/**
 * A stamp as ISO 8601 without an offset: the date and the time as they are
 * written. Among stamps written in one zone this form sorts in the order of
 * time.
 *
 * @param date - Format: 'DD/MM/YYYY HH:mm'
 * @returns e.g. '1997-08-02T23:55:00'
 */
export function toPlainISO(date: string): string {
  const [datePart, timePart] = date.split(' ');
  const [day, month, year] = datePart.split('/');
  const [hour, minute] = (timePart || '00:00').split(':');
  return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}T${hour.padStart(2, '0')}:${minute.padStart(2, '0')}:00`;
}

/** One formatter for each zone that was asked about: building one is the costly part. */
const clocks = new Map<string, Intl.DateTimeFormat>();

/** What the clocks of a zone show at an instant, read as if it were UTC. */
function shownIn(timeZone: string, instant: number): number {
  let clock = clocks.get(timeZone);
  if (!clock) {
    clock = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    clocks.set(timeZone, clock);
  }
  const shown: Record<string, number> = {};
  for (const { type, value } of clock.formatToParts(instant)) shown[type] = Number(value);
  return Date.UTC(shown.year, shown.month - 1, shown.day, shown.hour % 24, shown.minute, shown.second);
}

/**
 * The offset of a zone from UTC at a wall-clock time there, as ISO 8601
 * writes it ('+03:00'). `wall` is that wall-clock time read as if it were UTC.
 *
 * The zone is asked twice. The first answer is taken at `wall` itself, an
 * instant that is off by the very offset being looked for, so it is wrong
 * where the clocks change in between. The second is taken at the instant the
 * first answer gives, and is the offset in force at the wall-clock time. An
 * hour the clocks skip or repeat has no single answer: it gets one of the two
 * offsets around the change.
 */
function offsetAt(timeZone: string, wall: number): string {
  const first = shownIn(timeZone, wall) - wall;
  const second = shownIn(timeZone, wall - first) - (wall - first);
  const minutes = Math.round(second / 60000);
  const size = Math.abs(minutes);
  return `${minutes < 0 ? '-' : '+'}${String(Math.floor(size / 60)).padStart(2, '0')}:${String(size % 60).padStart(2, '0')}`;
}

/**
 * A stamp as ISO 8601 with the offset its zone had at that time.
 *
 * @param date - Format: 'DD/MM/YYYY HH:mm', wall-clock time in `timeZone`
 * @param timeZone - The zone by its name in the IANA database
 *   ('Europe/Istanbul'). A site names its own in its values.
 * @returns e.g. '1997-08-02T23:55:00+03:00'. A stamp that is no date is
 *   returned as `toPlainISO` gives it, with no offset.
 *
 * @example
 * toISO('02/08/1997 23:55', 'Europe/Istanbul') // '1997-08-02T23:55:00+03:00'
 * toISO('16/01/2025 00:00', 'Europe/Berlin')   // '2025-01-16T00:00:00+01:00'
 */
export function toISO(date: string, timeZone: string): string {
  const plain = toPlainISO(date);
  const wall = Date.parse(`${plain}Z`);
  return Number.isNaN(wall) ? plain : `${plain}${offsetAt(timeZone, wall)}`;
}
