import { addressIn, isLocale, languageOfPath, type Locale } from '@shared/i18n';
import { site } from '@local/site';

let settled: Locale | undefined;

/**
 * The language of the document in the browser. This is the one place it is
 * read: the router is started under it (browser.tsx) and the application is
 * told it (main.tsx), so the two cannot differ.
 *
 * A document rendered at build time says its language itself (<html lang>):
 * the worker chose the file by the address, and the application adopts the
 * document in the language it was written in. An empty root (the development
 * server, which serves one shell at every address) has no language of its
 * own, and takes the one the address names, or the site's default one where
 * it names none.
 *
 * The address is then held to the language. A page is served under its
 * language and nowhere else, so the address of a rendered page already
 * stands there. Two documents are opened at other addresses: the not-found
 * document, which the worker serves for an address without a language as it
 * serves it for any other, and the shell of the development server. For
 * those the address is written under the language here, before the router
 * reads it: the router is started under a language and knows no address
 * outside it.
 */
export function documentLanguage(): Locale {
  if (settled === undefined) settled = settle();
  return settled;
}

function settle(): Locale {
  const { pathname, search, hash } = window.location;
  const named = languageOfPath(pathname);
  const rendered = document.getElementById('root')?.hasChildNodes() ?? false;
  const written = document.documentElement.lang;

  if (rendered && !isLocale(written)) {
    throw new Error(`The document says it is in "${written}", which is no language of the site`);
  }
  if (rendered && named.locale !== null && named.locale !== written) {
    throw new Error(`The document is in "${written}" and its address names "${named.locale}": it was not served by the site's worker`);
  }
  const language = rendered && isLocale(written) ? written : (named.locale ?? site.defaultLocale);

  const route = named.route.length > 1 ? named.route.replace(/\/+$/, '') : named.route;
  const own = addressIn(language, route);
  if (pathname !== own) window.history.replaceState(window.history.state, '', `${own}${search}${hash}`);
  return language;
}
