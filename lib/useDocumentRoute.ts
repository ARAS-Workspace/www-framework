import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';

/**
 * The route a document was rendered from, as the prerender wrote it on <html>
 * (data-route). Read once, when the code is loaded: before the application
 * takes the document over.
 */
const RENDERED = typeof document === 'undefined' ? null : document.documentElement.getAttribute('data-route');

/** Whether the application has taken its document over. From then on the router's own route is drawn. */
let adopted = false;

/**
 * Says that the application has taken its document over. The root of the
 * route table calls it (base/entry/root.tsx): it is drawn for every
 * document, whichever layout the page stands in and where it stands in
 * none, and its effect runs after those of everything it draws. A page
 * without a layout draws nothing that reads the route, and a layout mounted
 * after a move from it must not take that document's route for its own.
 */
export function useAdoption(): void {
  useEffect(() => {
    adopted = true;
  }, []);
}

/** A route without a slash at its end. */
const plain = (route: string): string => (route.length > 1 ? route.replace(/\/+$/, '') : route);

/**
 * Whether the first draw of the document is still to be adopted. What a
 * component draws from the address beside its route (a query, a fragment) is
 * left out of that draw, and this tells it so.
 */
export const beforeAdoption = (): boolean => !adopted;

/**
 * The route to draw from.
 *
 * A document is written once, at build time, from one route, and the
 * application's first render in the browser has to be the render that
 * document was. The address the document is opened at is not always that
 * route: the not-found document of a language and a theme is served for
 * every address no page stands behind. So what is drawn from the route (the mark on a menu,
 * the link to the page in another language) is drawn, the first time, from
 * the route the document was rendered from, and follows the router once the
 * document is taken over.
 *
 * Where the two agree, which is every document but that one, nothing is held
 * and nothing changes after the first draw. A layout that draws from here
 * stands around the page, and a change of its state while the page's own
 * code is still on its way would have React draw the page again.
 *
 * This is the one place the application reads that route from.
 */
export function useDocumentRoute(): string {
  const { pathname } = useLocation();
  const [held, setHeld] = useState<string | null>(() =>
    !adopted && RENDERED !== null && plain(RENDERED) !== plain(pathname) ? RENDERED : null
  );
  useEffect(() => setHeld(null), []);
  return plain(held ?? pathname);
}
