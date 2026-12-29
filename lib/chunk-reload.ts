/**
 * Recover a tab whose module graph outlived the deployment that produced it.
 *
 * Every route is a `React.lazy` dynamic import, so a click fetches a
 * content-hashed chunk by name long after the document that named it loaded. A
 * deploy rotates those names — measured on this repository, editing four files
 * rotated 123 of 534 chunk filenames, because a chunk's name is written
 * literally into its importers' import statements and the rename cascades
 * upward. The file the open tab then asks for is no longer served.
 *
 * No cache header reaches this. The failing request is not a document request,
 * so nothing revalidates: the document was fetched an hour ago and the browser
 * has no reason to ask about it again until the reader navigates.
 *
 * Vite dispatches `vite:preloadError` for exactly this case and rethrows unless
 * a listener cancels it. We deliberately do not cancel. Reloading is what fixes
 * a stale graph, and on the occasions it cannot happen the error should still
 * reach the router's error page rather than leave a dead screen behind a
 * spinner.
 *
 * A document that is being left loses its parts too: the browser drops what
 * it was still asking for, and Firefox tells the page so before the next one
 * is there. A reload would take the place of the move the reader asked for,
 * so nothing is reloaded then. Safari tells the page of its lost part a moment
 * before it tells it of the move, so a lost part waits for that moment before
 * anything is decided. Safari on a phone has no `beforeunload` and may still
 * reload there, where the address bar takes the reader away.
 *
 * This protects a tab only if its entry chunk already contains it — that is,
 * from the deploy after the one that ships it.
 */

/** How long one recorded attempt suppresses another for the same path. */
const RETRY_WINDOW_MS = 10 * 60 * 1000;

const STORAGE_PREFIX = 'chunk-reload:';

/**
 * How long a document counts as being left once a move to another one has
 * begun. A move that comes to nothing (a stop, a link that opens another
 * program) leaves the page open, and it is a page like any other again after
 * this.
 */
const LEAVING_MS = 10 * 1000;

/** How long a lost part waits for word that the page is being left. Measured in WebKit: up to 17 milliseconds. */
const WORD_MS = 100;

/** What is read here of the Navigation API. TypeScript's own library does not name it. */
interface Moves {
  addEventListener(type: 'navigate', listener: (event: Move) => void): void;
}
interface Move {
  destination: { sameDocument: boolean; url: string };
  /** The name of the file, where the move is a download: it leaves nobody. */
  downloadRequest?: string | null;
}

type Decision = { reload: true } | { reload: false; reason: string };

/**
 * Whether to reload, and why not when the answer is no.
 *
 * The record lives in `sessionStorage` rather than a module variable because it
 * has to survive the very reload it guards — an in-memory flag is wiped by the
 * navigation and would let the loop run forever. When storage cannot be read or
 * written we refuse to reload at all: without somewhere to remember the attempt
 * there is no way to stop at one, and an endless reload is much worse than an
 * error page.
 */
function decide(key: string): Decision {
  let previous: string | null;
  try {
    previous = window.sessionStorage.getItem(key);
  } catch {
    return { reload: false, reason: 'session storage cannot be read, so a second attempt could not be prevented' };
  }

  // A malformed value yields NaN, and the comparison is then false — erring
  // towards one reload, which the write below immediately makes guardable.
  if (previous !== null && Date.now() - Number(previous) < RETRY_WINDOW_MS) {
    return { reload: false, reason: 'this path was reloaded once already and failed again' };
  }

  try {
    window.sessionStorage.setItem(key, String(Date.now()));
  } catch {
    return { reload: false, reason: 'the attempt could not be recorded, so a second one could not be prevented' };
  }

  return { reload: true };
}

/**
 * Listen for failed dynamic imports and reload the document once.
 *
 * Call once, before the app renders — the listener has to be in place before
 * the first lazy route is reached.
 */
export function installChunkReloadGuard(): void {
  // The Navigation API tells every move the page begins and the browser's Back.
  // Of an address typed over the page, or a bookmark, it says nothing: that
  // move is told by `beforeunload`, which asks nothing of the reader here.
  let leftAt = -Infinity;
  const leaving = (): void => {
    leftAt = Date.now();
  };
  // A download is told as a move too, and leaves nobody. Firefox tells it a
  // second time without saying what it is, so the address of it is kept.
  let downloaded: string | null = null;
  (window as Window & { navigation?: Moves }).navigation?.addEventListener('navigate', ({ destination, downloadRequest }) => {
    if (typeof downloadRequest === 'string') downloaded = destination.url;
    else if (!destination.sameDocument && destination.url !== downloaded) leaving();
  });
  window.addEventListener('beforeunload', leaving);
  // A page the browser had kept and shows again is not being left any more.
  window.addEventListener('pageshow', ({ persisted }) => {
    if (persisted) leftAt = -Infinity;
  });

  const recover = (event: VitePreloadErrorEvent, path: string): void => {
    // The page that stands there now is not the one that lost its part.
    if (window.location.pathname !== path) {
      console.warn('[chunk-reload] not reloading: the reader has moved on', event.payload);
      return;
    }

    if (Date.now() - leftAt < LEAVING_MS) {
      console.warn('[chunk-reload] not reloading: the page is being left', event.payload);
      return;
    }

    // Being offline is a different failure wearing the same symptom, and
    // reloading would trade an error page that explains itself for the
    // browser's offline screen. `onLine === false` is only ever a definite no;
    // `true` promises nothing, which is why it is not treated as a green light.
    if (!window.navigator.onLine) {
      console.warn('[chunk-reload] not reloading: the browser reports no network', event.payload);
      return;
    }

    const decision = decide(`${STORAGE_PREFIX}${path}`);
    if (!decision.reload) {
      console.warn(`[chunk-reload] not reloading: ${decision.reason}`, event.payload);
      return;
    }

    console.warn('[chunk-reload] this tab expects a chunk that is no longer deployed — reloading', event.payload);
    window.location.reload();
  };

  // The pathname is already the destination by this point: the router commits
  // the navigation, renders the route element, and only then does React
  // suspend on the import that fails.
  window.addEventListener('vite:preloadError', (event) => {
    window.setTimeout(recover, WORD_MS, event, window.location.pathname);
  });
}
