/** What a visitor said when they were asked whether their visits may be measured. */
export type Answer = 'yes' | 'no';

/** Where the browser keeps the answer. */
const KEPT = 'measurement';

/** The script of Cloudflare Web Analytics, and the attribute it finds its own tag by. */
const SCRIPT = 'https://static.cloudflareinsights.com/beacon.min.js';
const SETTINGS = 'data-cf-beacon';

/** Where the script sends its reports. */
const REPORTS = 'https://cloudflareinsights.com';

/** Whether the browser keeps anything for a site. One whose visitor closed its storage does not, and says so with an error. */
function keepsAnswers(): boolean {
  try {
    return window.localStorage !== null;
  } catch {
    return false;
  }
}

/** The answer the browser keeps. Null where none was given, and where the browser keeps nothing. */
export function keptAnswer(): Answer | null {
  try {
    const kept = window.localStorage.getItem(KEPT);
    return kept === 'yes' || kept === 'no' ? kept : null;
  } catch {
    return null;
  }
}

/** Keep an answer. A browser that keeps nothing is asked again in the next document. */
export function keepAnswer(answer: Answer): void {
  try {
    window.localStorage.setItem(KEPT, answer);
  } catch {
    // No storage: the answer holds for as long as the document is open.
  }
}

/**
 * Whether the visitor is asked before anything is measured. The worker writes
 * it into the document, by the country the request came from
 * (tools/scripts/lib/measurement.js). A document that does not say so asks:
 * the development server sends one. A visitor whose browser keeps no answer is
 * asked wherever they come from: their no would be forgotten with the
 * document, and the next one would measure them again.
 */
export const isAsked = (): boolean =>
  !keepsAnswers() || document.querySelector('meta[name="measurement"]')?.getAttribute('content') !== 'unasked';

/** Whether the script is in the document. Once it is there it measures until the document is left. */
export const isMeasuring = (): boolean => document.querySelector(`script[${SETTINGS}]`) !== null;

/**
 * Tell when the answer may have changed without this page: it was given in
 * another tab of the site, or while the page lay in the browser's memory and
 * the visitor came back to it. Returns the way to stop listening.
 */
export function onAnswerElsewhere(changed: () => void): () => void {
  // A key of null says that the whole storage was emptied.
  const kept = ({ key }: StorageEvent) => {
    if (key === KEPT || key === null) changed();
  };
  const shown = ({ persisted }: PageTransitionEvent) => {
    if (persisted) changed();
  };
  window.addEventListener('storage', kept);
  window.addEventListener('pageshow', shown);
  return () => {
    window.removeEventListener('storage', kept);
    window.removeEventListener('pageshow', shown);
  };
}

/** Whether a report may leave the document. Null until a report was first kept back: up to then the browser is left as it is. */
let reporting: boolean | null = null;

const isReport = (address: string | URL): boolean => new URL(address, window.location.href).origin === REPORTS;

/**
 * Stand before the ways a script sends a report by, a beacon and the two kinds
 * of request, and let none through while visits are not measured. The script is
 * Cloudflare's and comes without a version: which of them it uses is its own
 * affair, and may change. Everything else that is sent goes out as it did.
 */
function standBefore(): void {
  const sendBeacon = navigator.sendBeacon.bind(navigator);
  navigator.sendBeacon = (address, data) => (!reporting && isReport(address) ? true : sendBeacon(address, data));

  const fetched = window.fetch.bind(window);
  window.fetch = (request, init) =>
    !reporting && isReport(request instanceof Request ? request.url : request)
      ? Promise.resolve(new Response(null, { status: 204 }))
      : fetched(request, init);

  const { open, send } = XMLHttpRequest.prototype;
  const reports = new WeakSet<XMLHttpRequest>();
  XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, ...request: unknown[]) {
    if (isReport(request[1] as string | URL)) reports.add(this);
    else reports.delete(this);
    return (open as (...given: unknown[]) => void).apply(this, request);
  } as typeof open;
  XMLHttpRequest.prototype.send = function (this: XMLHttpRequest, body) {
    if (reporting || !reports.has(this)) send.call(this, body);
  };
}

/**
 * Have the visit measured no longer, in a document that holds the script. It
 * cannot be taken back out, and it reports at every move and once more as the
 * page is left. So what it sends is kept back.
 */
export function stopMeasuring(): void {
  if (!isMeasuring()) return;
  if (reporting === null) standBefore();
  reporting = false;
}

/**
 * Have the visit measured: the script is added to the document, the way
 * Cloudflare hands it out, with the site's token on it. It reads how the page
 * loaded and follows the moves from page to page by itself. A document that
 * holds it already, because the visitor said no and then yes, only lets its
 * reports out again.
 */
export function measure(token: string): void {
  if (isMeasuring()) {
    reporting = true;
    return;
  }
  const script = document.createElement('script');
  script.type = 'module';
  script.src = SCRIPT;
  script.setAttribute(SETTINGS, JSON.stringify({ token }));
  document.head.append(script);
}
