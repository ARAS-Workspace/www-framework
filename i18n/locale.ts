import languages from './languages.json';

/**
 * The languages the shared modules carry their text in. They stand in one
 * file, languages.json beside this one: a key of it is a language, and under
 * the key stands what the language says of itself. The type is read off
 * those keys. A unit or a page that has text holds one lang.<language>.json
 * for each, and a site is served in all of them, each under its own name:
 * the address of a page in a language is the page's route under the
 * language's name (/en/company).
 */
export type Locale = keyof typeof languages;

/**
 * Whether a text names one of the languages above. The values of a site come
 * as plain text (a JSON file), and this is what they are held to.
 */
export const isLocale = (name: string): name is Locale => Object.hasOwn(languages, name);

/**
 * The languages in the order they are listed wherever a site lists them: as
 * the file names them. The build tools list them by the same rule
 * (tools/scripts/lib/site.js).
 */
export const LOCALES: readonly Locale[] = Object.keys(languages).filter(isLocale);

/**
 * The address of a page in a language, from the root of the site: its route
 * under the language's name. The build tools write it by the same rule.
 */
export const addressIn = (locale: Locale, route: string): string => (route === '/' ? `/${locale}` : `/${locale}${route}`);

/**
 * The language a path names, and the route that follows it. The name is the
 * first part of the path, read without regard to letter case, as the worker
 * reads it. A path that names no language has none, and is its own route.
 */
export const languageOfPath = (pathname: string): { locale: Locale | null; route: string } => {
  const [, first = '', ...rest] = pathname.split('/');
  const name = first.toLowerCase();
  return isLocale(name) ? { locale: name, route: `/${rest.join('/')}` } : { locale: null, route: pathname };
};
