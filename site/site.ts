import { isLocale, type Locale } from '@shared/i18n';
import { isAppTheme, type ThemePair } from '@shared/theme';

/** The values of a site the way its file holds them: data, so each comes as plain text. */
interface SiteValues {
  url: string;
  defaultLocale: string;
  themes: { light: string; dark: string };
  timeZone: string;
  measurement?: Measurement;
}

/** How a site measures its visits. */
interface Measurement {
  /** The site's token of Cloudflare Web Analytics. It stands in the page for everyone to read. */
  token: string;
  /** The route of the page that says what is measured. */
  notice: string;
}

/** The same values held to the names the shared modules and the runtime know. */
interface Site {
  /** The address the site is served at. */
  url: string;
  /** The locale an address that names none is sent to. */
  defaultLocale: Locale;
  /** The two themes the switch goes between. The light one is what a first visit gets. */
  themes: ThemePair;
  /** The time zone the dates of the content are written in, by its name in the IANA database. */
  timeZone: string;
  /** How the site measures its visits. One that names nothing here measures none, and asks nobody. */
  measurement?: Measurement;
}

/**
 * A value as a name the shared modules know. The language module and the
 * theme module say which names they know (`isLocale`, `isAppTheme`): a name
 * they do not know stops the site where it starts, with the name in the
 * message.
 */
function known<Name extends string>(knows: (name: string) => name is Name, value: string, what: string): Name {
  if (!knows(value)) {
    throw new Error(`src/local/site.json: "${value}" is not ${what} the shared modules know`);
  }
  return value;
}

/** Whether the runtime takes a name as a time zone. */
function knowsZone(name: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

/**
 * The time zone as a zone the runtime knows. A name `Intl` does not take
 * stops the site where it starts, the way a language or a theme the shared
 * modules do not know does. A value that is no text is stopped too: `Intl`
 * would take the zone of the machine for it.
 */
function zone(value: unknown): string {
  if (typeof value !== 'string' || !knowsZone(value)) {
    throw new Error(`src/local/site.json: "${value}" is not a time zone the runtime knows`);
  }
  return value;
}

/**
 * The values of a site, held to what the shared modules take. A site gives
 * the values of its own file (src/local/site.json) once, where it starts,
 * and hands what comes back to the providers and to what writes a date or an
 * address. The address and what the site says of its measurement go through
 * as they stand: the build tools hold them to their form before they draw a
 * page with them (tools/scripts/lib/site.js).
 */
export const knownSite = ({ url, defaultLocale, themes, timeZone, measurement }: SiteValues): Site => ({
  url,
  defaultLocale: known(isLocale, defaultLocale, 'a language'),
  themes: {
    light: known(isAppTheme, themes.light, 'a theme'),
    dark: known(isAppTheme, themes.dark, 'a theme'),
  },
  timeZone: zone(timeZone),
  measurement,
});
