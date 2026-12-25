import { useCallback } from 'react';
import type { MouseEvent } from 'react';
import { useNavigate } from 'react-router-dom';

/**
 * useLinkNavigation Hook
 *
 * A link keeps its href: the server render and the prerendered page carry a
 * real link, and the browser keeps its own way of opening it — a new tab with
 * a modifier key or the middle button, another site, an anchor on the page, a
 * mail address. A plain left click on an address of this site is taken over
 * in place instead: the router moves to it, the document is not loaded anew,
 * and what lives in the page's memory (the chat's session among it) goes on.
 *
 * Give the returned function the click and the link's href, from the link's
 * onClick. Where the page stands after the move is the layout's
 * (ScrollRestoration).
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
      navigate(href);
    },
    [navigate],
  );
}

/**
 * A plain left click, with no modifier key, on a link to an address of this
 * site (a path, not another host) that opens in this tab and downloads
 * nothing.
 */
export function isPlainClickOnSite(event: MouseEvent<HTMLElement>, href: string | undefined): href is string {
  if (!href || !href.startsWith('/') || href.startsWith('//')) return false;
  if (event.defaultPrevented || event.button !== 0) return false;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;
  const link = event.currentTarget;
  if (link.hasAttribute('download')) return false;
  const target = link.getAttribute('target');
  return target === null || target === '' || target === '_self';
}
