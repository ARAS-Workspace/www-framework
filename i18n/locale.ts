/**
 * The languages the shared modules carry their text in: every lang folder
 * holds one file for each of them. A site names the ones it serves, in its
 * own order, to LocaleProvider.
 */
export type Locale = 'en' | 'tr';

// The same languages by name, for a text that has to be held to them. The
// type holds this list to its own members: a name too few or too many does
// not pass the type check.
const LOCALES: Record<Locale, true> = { en: true, tr: true };

/**
 * Whether a text names one of the languages above. The values of a site come
 * as plain text (a JSON file), and this is what they are held to.
 */
export const isLocale = (name: string): name is Locale => Object.hasOwn(LOCALES, name);
