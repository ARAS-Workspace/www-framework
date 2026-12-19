import languages from './languages.json';

/**
 * The languages the shared modules carry their text in. They stand in one
 * file, languages.json beside this one: a key of it is a language, and under
 * the key stands what the language says of itself. The type is read off
 * those keys. Every lang folder holds one file for each of them. A site
 * names the ones it serves, in its own order, to LocaleProvider.
 */
export type Locale = keyof typeof languages;

/**
 * Whether a text names one of the languages above. The values of a site come
 * as plain text (a JSON file), and this is what they are held to.
 */
export const isLocale = (name: string): name is Locale => Object.hasOwn(languages, name);
