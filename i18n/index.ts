/**
 * The door of the language module.
 *
 * Code outside this folder takes what it needs from here ('@shared/i18n') and
 * names no file of the folder by its own path. The list holds what is taken
 * from outside today: a name is added when something outside needs it.
 */
export { LocaleProvider, useLocale } from './useLocale';
export { useLang } from './useLang';
export { fill } from './fill';
export { addressIn, isLocale, languageOfPath, type Locale } from './locale';
export { FlagIcon } from './FlagIcon';
