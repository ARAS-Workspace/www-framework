import { useCallback } from 'react';
import type { MouseEvent } from 'react';
import { useHref, useNavigate } from 'react-router-dom';

/**
 * useLinkNavigation Hook
 *
 * A link keeps its href: the server render and the prerendered page carry a
 * real link, and the browser keeps its own way of opening it — a new tab with
 * a modifier key or the middle button, another site, an anchor on the page, a
 * mail address, a file of the site. A plain left click on a page of this site
 * is taken over in place instead: the router moves to it, the document is not
 * loaded anew, and what lives in the page's memory (the chat's session among
 * it) goes on. A click on the link of the page already open adds nothing to
 * the history.
 *
 * Give the returned function the click and the route the link leads to, from
 * the link's onClick. The route is what the router is told, and it adds the
 * language of the document itself. The href the link is drawn with is that
 * route under the language (useSiteHref): the two are not the same text, and
 * the function is given the route. Where the page stands after the move is
 * settled at the root of the route table (base/entry/root.tsx).
 *
 * @example
 *   const go = useLinkNavigation();
 *   const drawn = useSiteHref();
 *   <a href={drawn('/contact')} onClick={(event) => go(event, '/contact')}>…</a>
 */
export function useLinkNavigation(): (event: MouseEvent<HTMLElement>, href: string | undefined) => void {
  const navigate = useNavigate();
  const drawn = useSiteHref();
  return useCallback(
    (event: MouseEvent<HTMLElement>, href: string | undefined) => {
      if (!isPlainClickOnSite(event, href)) return;
      event.preventDefault();
      navigate(href, { replace: isOpen(drawn(href)) });
    },
    [navigate, drawn],
  );
}

/**
 * The href a link to the site is drawn with. A page is served under the
 * language of the document (/en/contact), and a link that is written out as
 * a plain href says so itself: the server render and the prerendered page
 * carry the address a reader, a crawler and a new tab can open. The router's
 * own links (Link, navigate) add it without being told. A file of the site
 * (a PDF, an image) has one address for every language, and is left as it
 * is, as an address of another site or an anchor on the page is. An llms
 * text is a file the browser opens itself, and stands under the language as
 * the page it belongs to does (/en/llms-full.txt).
 *
 * The language is asked of the router, which was started under it
 * (base/entry): nothing here knows which languages there are.
 */
export function useSiteHref(): <Route extends string | undefined>(route: Route) => Route | string {
  const home = useHref('/');
  return useCallback(
    <Route extends string | undefined>(route: Route): Route | string => {
      // A menu item may have no address of its own: it has none drawn either.
      if (route === undefined || !route.startsWith('/') || route.startsWith('//')) return route;
      if (isFile(route) && !isText(route)) return route;
      const under = home === '/' ? '' : home.replace(/\/$/, '');
      return route === '/' ? under || '/' : `${under}${route}`;
    },
    [home],
  );
}

/**
 * A plain left click, with no modifier key, on a link to a page of this site
 * (a path, not another host and not a file) that opens in this tab and
 * downloads nothing.
 */
export function isPlainClickOnSite(event: MouseEvent<HTMLElement>, href: string | undefined): href is string {
  if (!href || !href.startsWith('/') || href.startsWith('//')) return false;
  if (isFile(href)) return false;
  if (event.defaultPrevented || event.button !== 0) return false;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;
  const link = event.currentTarget;
  if (link.hasAttribute('download')) return false;
  const target = link.getAttribute('target');
  return target === null || target === '' || target === '_self';
}

/**
 * A file of the site, by its extension (/llms.txt, a PDF, an image): the server
 * answers for it, and the route table knows no page of that name.
 */
function isFile(href: string): boolean {
  return /\.[a-z0-9]+$/i.test(href.split(/[?#]/)[0]);
}

/** An llms text of the site (/llms.txt, /llms-full.txt, a page's own): served under a language, as a page is. */
function isText(href: string): boolean {
  return /(^|\/)llms(-full)?\.txt$/.test(href.split(/[?#]/)[0]);
}

/** Whether the address is the one the tab shows now. */
function isOpen(href: string): boolean {
  const { pathname, search, hash } = new URL(href, window.location.href);
  const plain = (path: string) => (path.length > 1 ? path.replace(/\/$/, '') : path);
  return (
    plain(pathname) === plain(window.location.pathname) &&
    search === window.location.search &&
    hash === window.location.hash
  );
}
