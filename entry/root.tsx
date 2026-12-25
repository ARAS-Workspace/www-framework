import { useLayoutEffect } from 'react';
import { Outlet, ScrollRestoration, type Location, type RouteObject } from 'react-router-dom';

/** Where the router keeps the positions in sessionStorage. */
const POSITIONS = 'react-router-scroll-positions';

/** The key the router gives the entry a document is loaded into, whichever page it shows. */
const LOADED = 'default';

/**
 * The name a history entry's position is kept under. An entry the router made
 * has a key of its own. The entry a document was loaded into has none, so it
 * is named by its address: two documents loaded into one tab do not take each
 * other's place.
 */
const positionKey = (location: Pick<Location, 'key' | 'pathname' | 'search'>): string =>
  location.key === LOADED ? `${location.pathname}${location.search}` : location.key;

/**
 * The root of every site's route table: what holds for a move between any two
 * pages, whichever layouts they stand in.
 *
 * A move to a new page starts at its top, and going back or forward finds the
 * place the visitor left (ScrollRestoration). It is drawn here once, not by
 * the layouts: one that a layout draws forgets the places when the layout is
 * left.
 *
 * A document that is loaded is left where it stands (see browser.tsx). On a
 * reload, or a return to the document through the browser's history, the
 * browser puts the page back where it was left. Where it has not, the place
 * kept for the entry is taken.
 */
const Root = () => {
  useLayoutEffect(() => {
    const [load] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    if (!load || (load.type !== 'reload' && load.type !== 'back_forward') || window.scrollY !== 0) return;
    try {
      const kept: unknown = JSON.parse(sessionStorage.getItem(POSITIONS) ?? '{}');
      const state = window.history.state as { key?: string } | null;
      const { pathname, search } = window.location;
      const y = (kept as Record<string, unknown>)[positionKey({ key: state?.key ?? LOADED, pathname, search })];
      if (typeof y === 'number' && y > 0) window.scrollTo(0, y);
    } catch {
      // No storage, or nothing to read in it: the page stays where the browser put it.
    }
  }, []);

  return (
    <>
      <ScrollRestoration getKey={positionKey} storageKey={POSITIONS} />
      <Outlet />
    </>
  );
};

/** A site's route table under the root. The browser's router and the server render are made from the same one. */
export const rooted = (routes: RouteObject[]): RouteObject[] => [{ element: <Root />, children: routes }];
