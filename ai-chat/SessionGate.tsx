import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { Button, InlineNotification } from '@carbon/react';

import { useLang, useLocale } from '@shared/i18n';
import { loadTurnstile } from '@shared/lib/turnstile';
import { isLightTheme, useTheme } from '@shared/theme';
import { LoadingSpinner } from '@shared/ui/LoadingSpinner';

import { AI_WORKER_ENDPOINT, AI_WORKER_ROUTES, TURNSTILE_SITE_KEY, type WorkerErrorBody } from './config';
import { onSessionChange, sessionState, useSessionState, writeSession } from './session';
import en from './lang.en.json';
import tr from './lang.tr.json';

// The text of the chat: one file for each language, read through useLang.
const lang = { en, tr };

/**
 * How long the check waits before it puts the challenge up again after the
 * worker refused a session: not at all the first time, then longer each time,
 * and the last wait from there on. A widget that passes by itself hands over a
 * token the moment it is reset, so a page the worker keeps refusing would
 * otherwise ask for a session several times a second, for as long as it is
 * open.
 */
const RETRY_WAITS_MS = [0, 5_000, 15_000, 60_000];

/** Stop a widget that may be gone already. */
const removeWidget = (id: string): void => {
  try {
    window.turnstile?.remove(id);
  } catch {
    // Widget already gone.
  }
};

/**
 * The keyboard is on the card while the check stands over a half question. In
 * Safari a key that writes or deletes still goes where the caret was left,
 * and that is the question, out of reach as it is: the letters would stand in
 * it back to front, and one Backspace would take all of it. The button on the
 * card keeps its keys.
 */
const writeNothing = (event: KeyboardEvent<HTMLDivElement>): void => {
  const writes = event.key.length === 1 && !event.metaKey && !event.ctrlKey;
  if (event.target === event.currentTarget && (writes || ['Backspace', 'Delete', 'Enter'].includes(event.key))) event.preventDefault();
};

/**
 * The security check: Turnstile, and the exchange of what it gives for the
 * worker's session. It ends by storing a session (session.ts), and is taken off
 * the screen by that.
 *
 * Whatever goes wrong is said, with a button to try again beside it.
 */
const SessionCheck: React.FC<{ card: RefObject<HTMLDivElement | null>; expired: boolean }> = ({ card, expired }) => {
  const { locale } = useLocale();
  const { theme } = useTheme();
  const t = useLang(lang);
  const [failure, setFailure] = useState<string | null>(null);
  // Whether the widget is in its place. It may have nothing to show yet.
  const [drawn, setDrawn] = useState(false);
  // Counted up by the button: each count draws the widget anew, and asks for
  // the script again where it did not load.
  const [attempt, setAttempt] = useState(0);
  const place = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  // Sessions refused in a row, and the wait before the next challenge.
  const refusals = useRef(0);
  const retryTimer = useRef<number | undefined>(undefined);

  /**
   * Exchange a solved Turnstile token for the worker's session token.
   *
   * A Turnstile token is single-use, so a failed exchange has to reset the
   * widget: the one on screen has already fired its callback and will not
   * produce another token. Each refusal in a row makes the wait before that
   * longer (RETRY_WAITS_MS).
   */
  const openSession = useCallback(
    async (turnstileToken: string): Promise<void> => {
      const refused = (message: string): void => {
        setFailure(message);
        const wait = RETRY_WAITS_MS[Math.min(refusals.current, RETRY_WAITS_MS.length - 1)];
        refusals.current += 1;
        window.clearTimeout(retryTimer.current);
        retryTimer.current = window.setTimeout(() => {
          if (!window.turnstile || !widget.current) return;
          try {
            window.turnstile.reset(widget.current);
          } catch {
            // Widget already gone: what is said, and the button, still stand.
          }
        }, wait);
      };

      try {
        // The locale rides on the query string as well, as it does on a turn:
        // the worker says some refusals before it has read the body.
        const response = await fetch(`${AI_WORKER_ENDPOINT}${AI_WORKER_ROUTES.session}?locale=${locale}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ turnstileToken, locale }),
        });
        if (!response.ok) {
          const body = (await response.json().catch(() => ({}))) as WorkerErrorBody;
          refused(body.error?.message ?? t.errors.sessionFailed);
          return;
        }
        const { token, expiresAt } = (await response.json()) as { token: string; expiresAt: number };
        // A session that is already spent: the next challenge would only earn
        // another one just like it, so it is said and nothing is tried.
        if (!writeSession(token, expiresAt)) setFailure(t.errors.sessionFailed);
      } catch {
        refused(t.errors.network);
      }
    },
    [locale, t.errors.network, t.errors.sessionFailed]
  );

  // Turnstile cannot restyle an existing widget, so a theme change tears this
  // one down and renders a new one, and a challenge already in progress is lost
  // with it. That is the cheaper side: the alternative leaves a light-palette
  // challenge sitting in a dark page.
  useEffect(() => {
    const draw = (): void => {
      if (!window.turnstile || !place.current) return;
      try {
        const id = window.turnstile.render(place.current, {
          sitekey: TURNSTILE_SITE_KEY,
          theme: isLightTheme(theme) ? 'light' : 'dark',
          callback: (token) => {
            void openSession(token);
          },
          'error-callback': () => setFailure(t.errors.turnstile),
          'expired-callback': () => window.turnstile?.reset(id),
        });
        widget.current = id;
        setDrawn(true);
        setFailure(null);
      } catch {
        setFailure(t.errors.turnstile);
      }
    };

    const stopWaiting = loadTurnstile(draw, () => setFailure(t.errors.turnstileLoad));

    return () => {
      stopWaiting();
      window.clearTimeout(retryTimer.current);
      if (widget.current) removeWidget(widget.current);
      widget.current = null;
      setDrawn(false);
    };
  }, [attempt, theme, openSession, t.errors.turnstile, t.errors.turnstileLoad]);

  const retry = (): void => {
    // The button goes with what it stood beside, and would take the keyboard along.
    card.current?.focus({ preventScroll: true });
    setFailure(null);
    setAttempt((count) => count + 1);
  };

  return (
    <div className="ai-chat__check">
      <div className="ai-chat__check-card" ref={card} tabIndex={-1} onKeyDown={writeNothing}>
        {failure !== null ? (
          <InlineNotification
            kind="error"
            lowContrast
            hideCloseButton
            // Carbon defaults notifications to role="status" (polite). This one
            // stands where the visitor waits for a challenge, so it has to
            // interrupt rather than queue behind other output.
            role="alert"
            title={t.errors.title}
            subtitle={failure}
          />
        ) : (
          expired && (
            <InlineNotification kind="info" lowContrast hideCloseButton title={t.expired.title} subtitle={t.expired.text} />
          )
        )}
        {/* The spinner stands under the widget. Turnstile does not tell when
            its frame has something to show, and what it shows covers the
            spinner. A screen reader hears of it until the widget is there. */}
        <div className="ai-chat__turnstile" hidden={failure !== null && !drawn}>
          {failure === null && (
            <div className="ai-chat__turnstile-spinner" aria-hidden={drawn}>
              <LoadingSpinner small />
            </div>
          )}
          <div className="ai-chat__turnstile-widget" ref={place} />
        </div>
        {failure !== null && (
          <Button kind="tertiary" size="md" onClick={retry}>
            {t.retry}
          </Button>
        )}
      </div>
    </div>
  );
};

interface SessionGateProps {
  /** What needs a session. It stays drawn whether there is one or not. */
  children: ReactNode;
  /** The check was passed, and the keyboard belongs in what it stood over. */
  onReturn: () => void;
}

/**
 * Stands over the chat while there is no session.
 *
 * The chat is drawn from the start and is never taken down for the check: it
 * is out of reach (`inert`: no click, no key, no screen reader) and the check
 * is drawn over it. A visitor whose session ran out finds the conversation, and
 * a question half written, as they left them.
 */
export const SessionGate: React.FC<SessionGateProps> = ({ children, onReturn }) => {
  const state = useSessionState();
  const closed = state !== 'open';
  const frame = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);

  // Where the keyboard was when things changed. It is read before the change is
  // drawn, because a part that goes out of reach, or off the screen, lets go of it.
  const before = useRef(state);
  const within = useRef(false);
  useEffect(
    () =>
      onSessionChange(() => {
        const at = document.activeElement;
        // The page opens with the keyboard nowhere, and the chat takes it when it
        // opens. A session that is renewed later takes it from nobody: the
        // visitor may be reading another part of the page.
        const free = before.current === 'none' && (at === null || at === document.body);
        within.current = free || (frame.current?.contains(at) ?? false);
        before.current = sessionState();
      }),
    []
  );
  useLayoutEffect(() => {
    if (!within.current) return;
    within.current = false;
    if (closed) card.current?.focus({ preventScroll: true });
    else onReturn();
  }, [closed, onReturn]);

  return (
    <div className="ai-chat" ref={frame}>
      <div className="ai-chat__conversation" inert={closed}>
        {children}
      </div>
      {closed && <SessionCheck card={card} expired={state === 'over'} />}
    </div>
  );
};
