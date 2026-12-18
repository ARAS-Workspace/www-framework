import { useLocale } from './useLocale';
import type { Locale } from './translations';

/**
 * The one wire from the language of the context to a unit's own text.
 *
 * A unit keeps its text beside its code, one file for each language
 * (lang/en.json, lang/tr.json), and hands the pair over. What comes back is
 * the text of the language the page is shown in.
 */
export const useLang = <T>(lang: Record<Locale, T>): T => lang[useLocale().locale];
