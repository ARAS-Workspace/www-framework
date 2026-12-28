// SPDX-License-Identifier: AGPL-3.0-or-later
/*
 * Copyright (C) 2026 Rıza Emre ARAS <r.emrearas@proton.me>
 *
 * This file is part of www-framework.
 *
 * www-framework is free software: you can redistribute it and/or modify it
 * under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or (at your
 * option) any later version. See <https://www.gnu.org/licenses/>.
 */

/**
 * Cloudflare Turnstile's browser API, for every part of a site that asks for a
 * security check: the chat, and a site's own forms. The script is loaded when
 * the first of them is drawn, the widget is rendered explicitly.
 */

interface TurnstileRenderOptions {
  sitekey: string;
  theme?: 'light' | 'dark' | 'auto';
  callback?: (token: string) => void;
  'error-callback'?: () => void;
  'expired-callback'?: () => void;
}

interface TurnstileAPI {
  render: (container: HTMLElement | string, options: TurnstileRenderOptions) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileAPI;
    onTurnstileLoadCallback?: () => void;
  }
}

const SCRIPT_URL =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?onload=onTurnstileLoadCallback';

/** How long to wait for the API before calling the load a failure. */
const LOAD_TIMEOUT_MS = 10_000;

/** One who waits for the API. */
interface Waiter {
  ready: () => void;
  failed: () => void;
}

const waiting = new Set<Waiter>();

/** Takes back the request for the script that is under way. Null while none is. */
let forget: (() => void) | null = null;

/** Whether the script was asked for before in this document. */
let asked = false;

/**
 * Ask for the script. A request that fails, or that brings nothing within the
 * time given, is taken back out of the document, so that the next caller asks
 * anew: a tag that failed and is left there looks like one that is loading.
 */
function ask(): void {
  const script = document.createElement('script');
  const failed = (): void => {
    if (forget !== undo) return;
    undo();
    for (const waiter of [...waiting]) waiter.failed();
  };
  const timeout = window.setTimeout(failed, LOAD_TIMEOUT_MS);
  const undo = (): void => {
    window.clearTimeout(timeout);
    script.remove();
    forget = null;
  };
  forget = undo;

  // The script calls this by its name once the API is there. One that was
  // given up and comes after all is as good as any.
  window.onTurnstileLoadCallback = (): void => {
    forget?.();
    const arrived = [...waiting];
    waiting.clear();
    for (const waiter of arrived) waiter.ready();
  };

  // A request for the same address joins the one that hangs, so another try
  // carries a parameter that makes it a new one. It is the one Turnstile's own
  // script uses when it loads itself anew, and any other would be warned of.
  script.src = asked ? `${SCRIPT_URL}&_cb=${Date.now()}` : SCRIPT_URL;
  asked = true;
  script.async = true;
  script.onerror = failed;
  document.body.appendChild(script);
}

/**
 * Run `onReady` when the API is there, and load it if nobody has yet. Several
 * callers share one request for the script.
 *
 * `onFailure` matters as much as `onReady`: a script that is blocked or cannot
 * be reached would otherwise leave an empty place with nothing to tell the
 * visitor why. It is not the end: a caller that was told of a failure still
 * hears `onReady` if the script comes late, and calling again asks for the
 * script again.
 *
 * Returns the way to stop waiting, for a component that goes before the API
 * arrives.
 *
 * @example useEffect(() => loadTurnstile(renderWidget, showFailure), [...]);
 */
export function loadTurnstile(onReady: () => void, onFailure: () => void): () => void {
  if (typeof window === 'undefined') return () => {};

  if (window.turnstile) {
    onReady();
    return () => {};
  }

  const waiter: Waiter = { ready: onReady, failed: onFailure };
  waiting.add(waiter);
  if (forget === null) ask();
  return () => {
    waiting.delete(waiter);
  };
}
