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

import { useSyncExternalStore } from 'react';

/**
 * The worker session, held for as long as the page is open, and the only thing
 * the chat and the security check know of each other.
 *
 * The check (SessionGate) stores the session the worker gave. The chat asks for
 * one (`sessionToken`) and waits where there is none. Neither calls the other:
 * the chat holds nothing of Turnstile, the check nothing of a conversation.
 *
 * It lives in module scope rather than component state for two reasons. The
 * chat is mounted from the body of a page, and is mounted anew each time the
 * visitor comes back to that page within the site, so component state would
 * be discarded and a still-valid session thrown away: the visitor would be
 * asked to solve Turnstile again for nothing. (Another language is another
 * document: the session ends with the one that is left, as it does on a
 * reload.) And the token has an expiry the page has to act on, which is easier
 * to reason about in one place than spread across renders.
 *
 * It is deliberately not written to storage: a bearer token that outlives the
 * tab buys nothing here, since solving Turnstile again is cheap and automatic.
 */

interface ActiveSession {
  token: string;
  /** When the session is given up, by the visitor's own clock: its expiry, less the safety margin. */
  usableUntil: number;
}

/**
 * How things stand: no session was given yet, one is in use, or the last one
 * ran out. The check is on screen in the first and the third.
 */
export type SessionState = 'none' | 'open' | 'over';

let active: ActiveSession | null = null;
/** Whether the worker gave a session since the document was loaded. */
let given = false;
/** The turns under way (`holdSession`). */
let holds = 0;
/** The requests that wait for a session. */
const waiters = new Set<(token: string) => void>();
let expiry: number | undefined;

let state: SessionState = 'none';
const listeners = new Set<() => void>();

/**
 * Work out how things stand and tell whoever listens. While a turn is under way
 * a session that ran out does not count as over: the worker took the question
 * while it was good, and the visitor reads the answer. It does count once
 * something waits for the next session, for that one only comes through the check.
 */
function settle(): void {
  let next: SessionState = 'open';
  if (active === null && !given) next = 'none';
  else if (active === null && (holds === 0 || waiters.size > 0)) next = 'over';
  if (next === state) return;
  state = next;
  for (const listener of [...listeners]) listener();
}

/** Hear of every change of state, before anything is drawn from it. Returns the way to stop. */
export function onSessionChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const sessionState = (): SessionState => state;

/** How things stand, for a component to draw. */
export const useSessionState = (): SessionState => useSyncExternalStore(onSessionChange, sessionState, () => 'none');

/**
 * Give a session up slightly early, so a request cannot leave carrying a token
 * that expires while it is in flight.
 */
const EXPIRY_MARGIN_MS = 60_000;

/**
 * How long the session lasts from now. The token says when the worker issued
 * it, so the two times that are compared are both the worker's, and the clock
 * of the visitor has no part in it: one that is twenty minutes ahead would put
 * the end of every session in the past. A token that does not say is measured
 * against the visitor's clock.
 */
function lifetimeOf(token: string, expiresAt: number): number {
  try {
    const { iat } = JSON.parse(atob(token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/'))) as { iat?: unknown };
    if (typeof iat === 'number') return expiresAt - iat * 1000;
  } catch {
    // Not a token of the worker's form.
  }
  return expiresAt - Date.now();
}

/**
 * The margin, never more than half of what the session was given.
 *
 * A fixed margin quietly assumes the worker hands out long sessions. Shorten
 * the token's lifetime to the margin or less, which is exactly what testing
 * expiry means, and every session arrives already spent: the check returns, the
 * challenge is solved, the new session is spent on arrival too, and the widget
 * spins forever without the chat ever opening. Scaling the margin down keeps
 * short sessions short but usable.
 */
function usableFor(lifetime: number): number {
  return lifetime - Math.min(EXPIRY_MARGIN_MS, Math.floor(lifetime / 2));
}

function drop(): void {
  window.clearTimeout(expiry);
  active = null;
  settle();
}

/**
 * Store a freshly issued session, and hand it to whoever waits for one.
 * Returns false when the token is unusable on arrival: a lifetime of zero.
 * Nothing is stored in that case, and the caller has to report it rather than
 * solve the challenge again, because solving it again would produce another
 * token just as dead.
 *
 * @example if (!writeSession(token, expiresAt)) setFailure(message);
 */
export function writeSession(token: string, expiresAt: number): boolean {
  const usable = usableFor(lifetimeOf(token, expiresAt));
  if (usable <= 0) return false;
  window.clearTimeout(expiry);
  active = { token, usableUntil: Date.now() + usable };
  given = true;
  expiry = window.setTimeout(drop, usable);
  const waited = [...waiters];
  waiters.clear();
  for (const hand of waited) hand(token);
  settle();
  return true;
}

/**
 * Give up a session the worker no longer takes. It is named by its token: the
 * one that came after it is left alone.
 */
export function endSession(token: string): void {
  if (active?.token === token) drop();
}

/**
 * The token to send with a request. Where there is none, the check comes up
 * and this waits for it, for `limit` milliseconds at most. Null when none came
 * in that time. The timer that ends a session does not run while a computer
 * sleeps, so the time is looked at here as well.
 *
 * @example const token = await sessionToken(turn.signal, SESSION_WAIT_MS);
 */
export function sessionToken(signal: AbortSignal, limit: number): Promise<string | null> {
  if (active !== null && Date.now() >= active.usableUntil) drop();
  if (active !== null) return Promise.resolve(active.token);

  return new Promise((resolve, reject) => {
    const stop = (): void => {
      window.clearTimeout(late);
      signal.removeEventListener('abort', aborted);
      waiters.delete(hand);
    };
    const hand = (token: string): void => {
      stop();
      resolve(token);
    };
    const aborted = (): void => {
      stop();
      reject(new DOMException('The turn was stopped.', 'AbortError'));
    };
    const late = window.setTimeout(() => {
      stop();
      resolve(null);
    }, limit);
    if (signal.aborted) {
      aborted();
      return;
    }
    signal.addEventListener('abort', aborted);
    waiters.add(hand);
    settle();
  });
}

/**
 * Keep the check away for as long as a turn is under way. Returns the way to
 * let go, which is called once.
 *
 * @example const letGo = holdSession(); try { … } finally { letGo(); }
 */
export function holdSession(): () => void {
  holds += 1;
  return () => {
    holds -= 1;
    settle();
  };
}
