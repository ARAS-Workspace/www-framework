import { useCallback } from 'react';
import type { MouseEvent } from 'react';
import { useNavigate } from 'react-router-dom';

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
 * Give the returned function the click and the link's href, from the link's
 * onClick. Where the page stands after the move is settled at the root of the
 * route table (base/entry/root.tsx).
 *
 * @example
 *   const go = useLinkNavigation();
 *   <a href="/contact" onClick={(event) => go(event, '/contact')}>…</a>
 */
export function useLinkNavigation(): (event: MouseEvent<HTMLElement>, href: string | undefined) => void {
  const navigate = useNavigate();
  return useCallback(
    (event: MouseEvent<HTMLElement>, href: string | undefined) => {
      if (!isPlainClickOnSite(event, href)) return;
      event.preventDefault();
      navigate(href, { replace: isOpen(href) });
    },
    [navigate],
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
