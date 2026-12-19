import languages from './languages.json';

/**
 * The languages the shared modules carry their text in. They stand in one
 * file, languages.json beside this one: a key of it is a language, and under
 * the key stands what the language says of itself. The type is read off
 * those keys. Every lang folder holds one file for each of them, and a site
 * is served in all of them: it names its default one to LocaleProvider.
 */
export type Locale = keyof typeof languages;

/**
 * Whether a text names one of the languages above. The values of a site come
 * as plain text (a JSON file), and this is what they are held to.
 */
export const isLocale = (name: string): name is Locale => Object.hasOwn(languages, name);

/**
 * The languages in the order a site lists them: its default one first, then
 * the others as the file names them. The build tools list them by the same
 * rule (tools/scripts/lib/site.js).
 */
export const localesLedBy = (first: Locale): readonly Locale[] => [
  first,
  ...Object.keys(languages)
    .filter(isLocale)
    .filter((name) => name !== first),
];
