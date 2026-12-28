/** What a visitor said when they were asked whether their visits may be measured. */
export type Answer = 'yes' | 'no';

/** Where the browser keeps the answer. */
const KEPT = 'measurement';

/** The script of Cloudflare Web Analytics, and the attribute it finds its own tag by. */
const SCRIPT = 'https://static.cloudflareinsights.com/beacon.min.js';
const SETTINGS = 'data-cf-beacon';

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
 * Have the visit measured: the script is added to the document, the way
 * Cloudflare hands it out, with the site's token on it. It reads how the page
 * loaded and follows the moves from page to page by itself.
 */
export function measure(token: string): void {
  const script = document.createElement('script');
  script.type = 'module';
  script.src = SCRIPT;
  script.setAttribute(SETTINGS, JSON.stringify({ token }));
  document.head.append(script);
}
