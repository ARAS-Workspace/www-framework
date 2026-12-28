import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { Outlet, ScrollRestoration, useHref, useLocation, type Location, type RouteObject } from 'react-router-dom';
import { useAdoption } from '@shared/lib/useDocumentRoute';
import { MeasurementProvider } from '@shared/measurement';
import { site } from '@local/site';

/** Where the router keeps the positions in sessionStorage. */
const POSITIONS = 'react-router-scroll-positions';

/** The key the router gives the entry a document is loaded into, whichever page it shows. */
const LOADED = 'default';

/**
 * The name a history entry's position is kept under. An entry the router made
 * has a key of its own. The entry a document was loaded into has none, so it
 * is named by its address: two documents loaded into one tab do not take each
 * other's place. The address is the whole one, with the language the router
 * was started under: the same page in two languages is two documents.
 */
const positionKey = (key: string, pathname: string, search: string): string =>
  key === LOADED ? `${pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname}${search}` : key;

/** The element the app is drawn into (index.html). */
const APP = 'root';

/** Out of sight, and still read out by a screen reader. */
const UNSEEN: CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  margin: -1,
  padding: 0,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
  border: 0,
};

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
 *
 * A move ends the way a loaded page begins. The keyboard goes on from the top
 * of the document: the focus is taken to the element the app is drawn into,
 * so the first Tab reaches the link that skips to the content. A link that
 * stays drawn across a move (a footer's) would keep the focus at the foot of
 * the new page. And the new page's title is said, in a line out of sight: a
 * browser reads out the title of a document it loads and says nothing of a
 * title that changes under it. At the first load the line stays empty.
 *
 * The measurement of the visit stands here too, around the page: the question
 * a visitor may be asked stays where it is while they move through the site,
 * and a layout can offer them their choice again (@shared/measurement).
 */
const Root = () => {
  // From the first commit on, the document is the application's: what was
  // drawn from the route the document was rendered from follows the router.
  useAdoption();
  const { pathname } = useLocation();
  // What the router was started under (browser.tsx): it gives a location
  // without it, and the address bar holds it.
  const home = useHref('/');
  const under = home === '/' ? '' : home.replace(/\/$/, '');
  const shown = useRef(pathname);
  const moved = useRef(false);
  const [told, setTold] = useState('');

  useLayoutEffect(() => {
    const [load] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    if (!load || (load.type !== 'reload' && load.type !== 'back_forward') || window.scrollY !== 0) return;
    try {
      const kept: unknown = JSON.parse(sessionStorage.getItem(POSITIONS) ?? '{}');
      const state = window.history.state as { key?: string } | null;
      const { pathname, search } = window.location;
      const y = (kept as Record<string, unknown>)[positionKey(state?.key ?? LOADED, pathname, search)];
      if (typeof y === 'number' && y > 0) window.scrollTo(0, y);
    } catch {
      // No storage, or nothing to read in it: the page stays where the browser put it.
    }
  }, []);

  useEffect(() => {
    if (shown.current === pathname) return;
    shown.current = pathname;
    moved.current = true;
    const app = document.getElementById(APP);
    if (!app) return;
    app.tabIndex = -1;
    app.style.outline = 'none';
    app.focus({ preventScroll: true });
  }, [pathname]);

  // The page a move led to writes its title when it is drawn, which may be
  // after the move (its code is loaded first): the head is watched for it.
  useEffect(() => {
    const titles = new MutationObserver(() => {
      if (moved.current) setTold(document.title);
    });
    titles.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => titles.disconnect();
  }, []);

  // One function for as long as the language stands: the router starts
  // keeping positions anew each time it is handed another.
  const nameOf = useCallback(
    (location: Pick<Location, 'key' | 'pathname' | 'search'>) => positionKey(location.key, `${under}${location.pathname}`, location.search),
    [under]
  );

  return (
    <>
      <ScrollRestoration getKey={nameOf} storageKey={POSITIONS} />
      <div role="status" aria-live="polite" aria-atomic="true" style={UNSEEN}>
        {told}
      </div>
      <MeasurementProvider url={site.url} measurement={site.measurement}>
        <Outlet />
      </MeasurementProvider>
    </>
  );
};

/** A site's route table under the root. The browser's router and the server render are made from the same one. */
export const rooted = (routes: RouteObject[]): RouteObject[] => [{ element: <Root />, children: routes }];
