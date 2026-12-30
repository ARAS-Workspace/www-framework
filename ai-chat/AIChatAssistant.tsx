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

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BusEventType, CarbonTheme, ChatCustomElement, MessageResponseTypes } from '@carbon/ai-chat';
import type {
  ChatInstance,
  CustomSendMessageOptions,
  HistoryItem,
  LanguagePack,
  MessageRequest,
} from '@carbon/ai-chat';
import { InlineNotification } from '@carbon/react';

import { useIsClient } from '@shared/lib/useIsClient';
import { useLocale, useLang } from '@shared/i18n';
import { useTheme, type AppTheme } from '@shared/theme';
import { LoadingSpinner } from '@shared/ui/LoadingSpinner';

import { AI_WORKER_ENDPOINT, AI_WORKER_ROUTES, isAiChatConfigured, type WorkerErrorBody } from './config';
import { MESSAGE_TEXT } from './messageText';
import { endSession, holdSession, sessionToken } from './session';
import { SessionGate } from './SessionGate';
import { usePersistedChatHistory, type ApiMessage } from './usePersistedChatHistory';
import en from './lang.en.json';
import tr from './lang.tr.json';
import './AIChatAssistant.scss';

// The text of the chat: one file for each language, read through useLang.
const lang = { en, tr };

/** The widget's own name for each Carbon theme. */
const CARBON_THEME: Record<AppTheme, CarbonTheme> = {
  white: CarbonTheme.WHITE,
  g10: CarbonTheme.G10,
  g90: CarbonTheme.G90,
  g100: CarbonTheme.G100,
};

/**
 * The AI assistant of the site, in-page.
 *
 * Three things make this more than a chat box wrapper:
 *
 * 1. **One Turnstile solve per session.** The visible widget is answered once,
 *    exchanged for the worker's signed session token, and never shown again
 *    unless that token expires — messages themselves carry no challenge. The
 *    check stands over the chat (SessionGate) and is a process of its own: a
 *    turn asks for a session (session.ts) and waits where there is none.
 * 2. **Byte-exact history.** The worker hash-chains every turn, so the
 *    assistant text stored locally must equal the concatenation of the
 *    streamed deltas exactly. A turn is stored only once it completes. One
 *    that was interrupted, or that the model did not finish, enters neither
 *    the local transcript nor the chain — what it did spend is still
 *    recorded, by the gateway the worker calls through.
 * 3. **Client-only.** Carbon AI Chat has no SSR path, so the whole thing sits
 *    behind `useIsClient` with a skeleton in the prerendered HTML.
 */

/**
 * Carbon AI Chat only ships a fixed set of dayjs locales and Turkish is not
 * among them; passing `tr` logs a warning and falls back anyway. The setting
 * governs date and number formatting only — the UI language comes from the
 * strings we pass — so map to a supported code explicitly. British English
 * writes the time of a message as Turkish does, on a clock of 24 hours.
 */
const carbonLocale = (locale: string): string => (locale === 'tr' ? 'en-gb' : locale);

/** Structural copy — strips the frozen prototypes Carbon hands back. */
const plainCopy = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/**
 * Carbon ships an English pack only, so the lang files carry Carbon's own UI
 * chrome under "carbon": the strings this page can actually surface, in each
 * language. The English file holds Carbon's own text for them, and the rest
 * fall back to Carbon's defaults. A key Carbon's pack does not have fails the
 * type check here.
 */
type CarbonStrings = Pick<LanguagePack, keyof typeof en.carbon>;

/**
 * Whether the conversation on screen can still be continued.
 *
 * Module scope, for the same reason the session is: leaving the page for
 * another one of the site and coming back mounts this component anew. Held
 * in component state, a conversation the worker has already refused would
 * come back with an open composer, and the visitor would type into a wall
 * they have already hit. Starting a new conversation is what clears it.
 */
let conversationHalted = false;

/**
 * Refusals that end the conversation rather than inviting another attempt: the
 * history no longer verifies, the conversation reached its length, or the
 * assistant has no capacity. They arrive either as a status or, when the worker has
 * already opened the stream, as an `error` event inside it — so both paths test
 * against this list.
 */
const HALTING_ERRORS = ['INTEGRITY_VIOLATION', 'CONVERSATION_FULL', 'AGENT_UNAVAILABLE'];

/**
 * How long a question waits for the next session. Carbon gives a turn 150
 * seconds and then says that the message failed, whatever held it up, so what
 * there is to say of the session is said before that.
 */
const SESSION_WAIT_MS = 120_000;

interface AIChatAssistantProps {
  /**
   * The first message of an empty conversation, in the language of the page.
   * The page gives it: the sentence says whose site this is, and this module
   * holds no text that names a site.
   */
  greeting: string;
  /**
   * The name the conversation is stored under in the visitor's browser, the
   * same in every language of the page. The page gives it for the reason it
   * gives the greeting: the name says whose site this is, and this module
   * holds none. The history is kept in three entries that begin with it.
   */
  storageKey: string;
}

const AIChatAssistant: React.FC<AIChatAssistantProps> = ({ greeting, storageKey }) => {
  const isClient = useIsClient();
  const { locale } = useLocale();
  const { theme } = useTheme();
  const t = useLang(lang);

  const {
    readHistoryItems,
    readApiContext,
    readConversationKey,
    holdConversationKey,
    addTurn,
    clearHistory,
    isLoaded,
  } = usePersistedChatHistory(storageKey);

  // Set when the worker refuses on a state rather than a fault: the history no
  // longer verifies, the conversation is full, or the assistant has no capacity
  // left. The transcript stays readable and the composer closes.
  const [halted, setHaltedState] = useState(() => conversationHalted);
  const setHalted = useCallback((value: boolean): void => {
    conversationHalted = value;
    setHaltedState(value);
  }, []);
  const greetingRef = useRef(greeting);
  greetingRef.current = greeting;
  // Carbon's own handle on the chat, from the moment it is drawn.
  const chat = useRef<ChatInstance | null>(null);
  // The turn currently streaming, and whether this instance is still mounted.
  // A move to another page of the site takes this component down, and that
  // can happen while a turn is in flight; without these the stream would keep
  // running and write storage that the newly mounted instance had already read.
  const turnAbort = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  // The locale is not in `customSendMessage`'s dep list — a ref is what lets a
  // send read the current value instead of the one it was created with.
  const localeRef = useRef(locale);
  localeRef.current = locale;

  /** The check was passed: the keyboard goes to the question field. */
  const takeKeyboard = useCallback((): void => {
    chat.current?.requestFocus();
  }, []);

  /**
   * Carbon's own chrome in the language of the page, rebuilt whenever the
   * theme changes.
   *
   * Carbon keeps `strings` outside the config object it watches, but rebuilds
   * its derived language pack from the English default whenever anything in
   * that config does change — and `injectCarbonTheme` is in it. Its own effect
   * for `strings` only re-runs when the prop's identity changes, so a stable
   * constant would be applied once and silently dropped the first time anything
   * in that config moved. Both things this page can change are in it —
   * `injectCarbonTheme` and `isReadonly` — so a fresh object for either is what
   * puts the pack back.
   */
  const chatStrings = useMemo(
    (): CarbonStrings => ({ ...t.carbon }),
    [t.carbon, theme, halted]
  );

  const configured = isAiChatConfigured();

  // The flag is raised in the effect body, not left to the initial ref value.
  // React runs setup, cleanup, then setup again on mount in development, so a
  // ref only ever lowered would stay lowered for the rest of the component's
  // life — and every completed turn would be discarded below as one that
  // arrived after the widget went away, which is exactly what stopped
  // development builds from persisting anything at all.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      turnAbort.current?.abort();
    };
  }, []);

  /**
   * Restore the transcript Carbon should show when the chat mounts.
   *
   * The items are cloned first: Carbon freezes the message objects it hands
   * out, and hydration writes its own `history` field onto whatever it gets
   * back — handing the frozen originals over throws.
   */
  const customLoadHistory = useCallback(
    async (): Promise<HistoryItem[]> => plainCopy(readHistoryItems()),
    [readHistoryItems]
  );

  /**
   * "New conversation" has to clear our copies too, otherwise the widget
   * starts empty while the worker still sees the old chain — and the first
   * message of the "new" conversation would fail to anchor. The greeting
   * comes back on its own: an empty conversation triggers a fresh welcome
   * request, which `customSendMessage` answers.
   */
  const onBeforeRender = useCallback(
    (instance: ChatInstance): void => {
      chat.current = instance;
      instance.on({
        type: BusEventType.PRE_RESTART_CONVERSATION,
        handler: () => {
          clearHistory();
          // A full conversation is fixed by starting another one; if capacity
          // is what ran out, the next message simply halts again.
          setHalted(false);
        },
      });
    },
    [clearHistory]
  );

  /**
   * One turn: POST the conversation, stream deltas into the transcript, and
   * persist exactly what was streamed.
   */
  const customSendMessage = useCallback(
    async (request: MessageRequest, options: CustomSendMessageOptions, instance: ChatInstance): Promise<void> => {
      const userText = request.input?.text ?? '';

      // An empty conversation makes Carbon send a silent welcome request
      // (`input.text: ""`, `history.is_welcome_request`). It waits for an
      // answer like any other message, so returning early here is what left
      // the loading indicator running with nothing in flight. Answering it is
      // also how the greeting reappears after a reset — and it never touches
      // the worker, so it stays out of the integrity chain.
      if (!userText) {
        await instance.messaging.addMessageChunk({
          final_response: {
            output: { generic: [{ response_type: MessageResponseTypes.TEXT, text: greetingRef.current }] },
          },
        });
        return;
      }

      const messages: ApiMessage[] = [...readApiContext(), { role: 'user', content: userText }];
      // Two ids, both minted here and used from the first chunk to the stored
      // transcript. `responseId` names the answer as a whole: Carbon ignores
      // any chunk it cannot attribute to a response, so without it the deltas
      // are dropped and the answer only appears once the stream ends.
      // `itemId` names the one text item inside it, which is what lets the
      // partial chunks merge in place instead of remounting.
      const responseId = crypto.randomUUID();
      const itemId = crypto.randomUUID();
      let streamed = '';

      // One controller for this turn, aborted either by Carbon's stop button or
      // by this component going away.
      const turn = new AbortController();
      turnAbort.current = turn;
      if (options.signal.aborted) turn.abort();
      else options.signal.addEventListener('abort', () => turn.abort(), { once: true });

      /**
       * One request of the turn, with the session on it. Where the session ran
       * out, it waits for the next. One the worker no longer takes, whatever
       * the clock here says, is given up, and the request goes out once more
       * with the one that follows. Null when no session came in time.
       */
      const ask = async (route: string, body?: object): Promise<Response | null> => {
        for (let again = false; ; again = true) {
          const token = await sessionToken(turn.signal, SESSION_WAIT_MS);
          if (token === null) return null;
          // The locale rides on the query string as well as in the body. The
          // worker refuses an over-length conversation before it reads the
          // body, and that refusal is shown to the visitor, so it needs a
          // locale it can read first.
          const response = await fetch(`${AI_WORKER_ENDPOINT}${route}?locale=${localeRef.current}`, {
            method: 'POST',
            headers: { ...(body && { 'Content-Type': 'application/json' }), Authorization: `Bearer ${token}` },
            body: body && JSON.stringify({ ...body, locale: localeRef.current }),
            signal: turn.signal,
          });
          if (response.status !== 401) return response;
          endSession(token);
          if (again) return response;
        }
      };

      /**
       * End the turn with a message instead of an answer. It closes the
       * in-flight response rather than adding a second one, so a stream that
       * failed halfway does not leave a half-written answer above the error.
       */
      const fail = async (message: string): Promise<void> => {
        await instance.messaging.addMessageChunk({
          final_response: {
            id: responseId,
            request_id: request.id,
            thread_id: request.thread_id,
            output: {
              generic: [
                {
                  response_type: MessageResponseTypes.TEXT,
                  text: message,
                  streaming_metadata: { id: itemId },
                },
              ],
            },
          },
        });
      };

      // A session that runs out from here on is not ended under the visitor:
      // the check comes up when the turn is over. What the turn leaves on
      // screen, a whole answer, one cut short or one that was stopped, stays.
      const letGo = holdSession();
      try {
        // The conversation's key, asked for before its first message. The
        // worker starts the conversation's chain from it and refuses a message
        // that does not carry it, so every message of the conversation sends
        // the same key. "New conversation" clears it, and the next message asks
        // for another.
        let conversation = readConversationKey();
        if (conversation === null) {
          const issued = await ask(AI_WORKER_ROUTES.conversation);
          if (issued === null) {
            await fail(`${t.expired.title}. ${t.expired.text}`);
            return;
          }
          if (!issued.ok) {
            const body = (await issued.json().catch(() => ({}))) as WorkerErrorBody;
            await fail(body.error?.message ?? t.errors.generic);
            return;
          }
          const { key } = (await issued.json()) as { key?: unknown };
          if (typeof key !== 'string' || key === '') {
            await fail(t.errors.generic);
            return;
          }
          conversation = key;
          holdConversationKey(key);
        }

        const response = await ask(AI_WORKER_ROUTES.chat, { conversation, messages });
        if (response === null) {
          await fail(`${t.expired.title}. ${t.expired.text}`);
          return;
        }

        if (!response.ok || !response.body) {
          const body = (await response.json().catch(() => ({}))) as WorkerErrorBody;
          // Three refusals are states, not faults: this conversation cannot be
          // continued (its history no longer verifies, or it reached its
          // length), or the assistant has no capacity left. None of them is
          // worth retrying, so the composer closes and the message says why.
          // Nothing is erased here — clearing a conversation is the visitor's
          // to do, through "New conversation" in the header.
          if (body.error?.type !== undefined && HALTING_ERRORS.includes(body.error.type)) {
            await fail(body.error.message ?? t.errors.generic);
            setHalted(true);
            return;
          }
          // A validation refusal names its reason per field and leaves the
          // envelope's message pointing at that list — no use to a visitor.
          // Show the reason itself when there is exactly one.
          const details = body.error?.details;
          await fail(
            details?.length === 1 ? details[0].message : (body.error?.message ?? t.errors.generic)
          );
          return;
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let streamError: string | null = null;
        let streamHalts = false;
        // The worker emits `done` only after the turn has been written to its
        // integrity chain. Transport EOF proves nothing on its own, so this is
        // what separates a finished turn from a connection that simply ended.
        let completed = false;
        // Sent in place of `done` when the model stopped short of a whole
        // answer: its length, a refusal, or another stop. The worker did not
        // record the turn, and the event carries the sentence for the visitor.
        let stopped: { reason: string; message: string } | null = null;

        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          // SSE frames are separated by a blank line.
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';

          for (const frame of frames) {
            const eventLine = frame.split('\n').find((line) => line.startsWith('event: '));
            const dataLine = frame.split('\n').find((line) => line.startsWith('data: '));
            if (!eventLine || !dataLine) continue;

            const event = eventLine.slice(7).trim();
            const data: unknown = JSON.parse(dataLine.slice(6));

            if (event === 'delta') {
              const { text } = data as { text: string };
              streamed += text;
              // Carbon joins partial chunks, so each chunk carries the delta.
              await instance.messaging.addMessageChunk({
                streaming_metadata: { response_id: responseId },
                partial_item: {
                  response_type: MessageResponseTypes.TEXT,
                  text,
                  // `cancellable` is what puts the stop button on screen. The
                  // worker treats the disconnect correctly — the turn never
                  // enters the chain, and what it cost is recorded by the
                  // gateway either way — so there is nothing to undo on this
                  // side either.
                  streaming_metadata: { id: itemId, cancellable: true },
                },
              });
            } else if (event === 'done') {
              completed = true;
            } else if (event === 'incomplete') {
              stopped = data as { reason: string; message: string };
            } else if (event === 'error') {
              // A refusal can arrive here rather than as a status: the worker
              // opens the SSE response before it calls the model, so anything
              // the model or the gateway in front of it refuses is reported
              // inside the stream. The type is read for the same reason it is
              // read from a status response — it is what separates a refusal
              // worth retrying from one that ends the conversation.
              const body = data as WorkerErrorBody;
              streamError = body.error?.message ?? t.errors.generic;
              streamHalts = body.error?.type !== undefined && HALTING_ERRORS.includes(body.error.type);
            }
          }
        }

        if (streamError !== null) {
          await fail(streamError);
          if (streamHalts) setHalted(true);
          return;
        }

        if (stopped !== null) {
          // What streamed stays on screen, marked as stopped, with the
          // worker's sentence under it, and the composer stays open. The turn
          // is not stored: the worker did not write it to the chain, so the
          // next message goes on from the last turn on record, and a history
          // that carried this one would be refused as a forgery. A reload
          // takes it off the screen, as it does an answer the visitor stopped.
          const shown =
            streamed.length > 0
              ? [
                  {
                    response_type: MessageResponseTypes.TEXT,
                    text: streamed,
                    streaming_metadata: { id: itemId, stream_stopped: true },
                  },
                ]
              : [];
          for (const item of shown) {
            await instance.messaging.addMessageChunk({
              streaming_metadata: { response_id: responseId },
              complete_item: item,
            });
          }
          await instance.messaging.addMessageChunk({
            final_response: {
              id: responseId,
              request_id: request.id,
              thread_id: request.thread_id,
              output: {
                generic: [
                  ...shown,
                  { response_type: MessageResponseTypes.INLINE_ERROR, text: stopped.message },
                ],
              },
            },
          });
          return;
        }

        if (!completed) {
          // The stream stopped without the worker confirming the turn. Storing
          // it anyway would leave a transcript the worker's chain does not
          // recognise, and every later message in this conversation would be
          // rejected as a forgery.
          await fail(t.errors.incomplete);
          return;
        }

        // Close the item first, then the response: without the complete_item
        // the widget keeps showing its streaming indicator after the last
        // delta, because nothing told it that item was finished.
        await instance.messaging.addMessageChunk({
          streaming_metadata: { response_id: responseId },
          complete_item: {
            response_type: MessageResponseTypes.TEXT,
            text: streamed,
            streaming_metadata: { id: itemId },
          },
        });

        await instance.messaging.addMessageChunk({
          final_response: {
            id: responseId,
            request_id: request.id,
            thread_id: request.thread_id,
            output: {
              generic: [
                {
                  response_type: MessageResponseTypes.TEXT,
                  text: streamed,
                  streaming_metadata: { id: itemId },
                },
              ],
            },
          },
        });

        // Persist only after a complete answer, and exactly as streamed — and
        // only while this instance is still the one on screen. A turn that
        // finishes after the component went away would write over what its
        // replacement has already read. The abort check covers the narrower
        // case of "New conversation" landing while these last chunks are being
        // drawn: Carbon clears the stored copies from its restart handler and
        // then cancels this turn, so writing here would put the turn the
        // visitor just discarded back into storage they believe is empty.
        if (!mounted.current || turn.signal.aborted) return;

        addTurn(
          [
            // `request` is one of Carbon's frozen objects — persist a copy.
            { message: plainCopy(request), time: new Date().toISOString() },
            {
              // Stored under the same id it was displayed with. The id is what
              // Carbon keys the restored transcript by: without one, every
              // stored answer shares the same empty key, they collapse into a
              // single slot, and the whole transcript is re-rendered inside it
              // under duplicate React keys. `request_id` keeps the pair
              // together.
              message: {
                id: responseId,
                request_id: request.id,
                thread_id: request.thread_id,
                output: {
                  generic: [{ response_type: MessageResponseTypes.TEXT, text: streamed }],
                },
              },
              time: new Date().toISOString(),
            },
          ],
          [
            { role: 'user', content: userText },
            { role: 'assistant', content: streamed },
          ]
        );
      } catch (error) {
        // Abort — the stop button, or leaving the page. The turn is not stored:
        // the worker never wrote it to the chain either, so storing it here
        // would leave a transcript the next message cannot anchor to. What was
        // already streamed stays on screen until the page is reloaded, marked
        // as stopped so the widget settles instead of streaming forever.
        if (turn.signal.aborted || (error instanceof DOMException && error.name === 'AbortError')) {
          // Nothing more to draw once the widget is gone.
          if (streamed.length > 0 && mounted.current) {
            await instance.messaging.addMessageChunk({
              streaming_metadata: { response_id: responseId },
              complete_item: {
                response_type: MessageResponseTypes.TEXT,
                text: streamed,
                streaming_metadata: { id: itemId, stream_stopped: true },
              },
            });
          }
          return;
        }
        await fail(t.errors.network);
      } finally {
        if (turnAbort.current === turn) turnAbort.current = null;
        letGo();
      }
    },
    [
      addTurn,
      holdConversationKey,
      readApiContext,
      readConversationKey,
      t.errors.generic,
      t.errors.incomplete,
      t.errors.network,
      t.expired.text,
      t.expired.title,
    ]
  );

  if (!configured) {
    return (
      <div className="ai-chat">
        <InlineNotification kind="info" lowContrast hideCloseButton title={t.unavailable} subtitle={t.unavailableHint} />
      </div>
    );
  }

  // Prerender and first paint: the frame of the chat with a spinner in it, the
  // same size as the chat, so the page does not jump when the widget mounts.
  if (!isClient || !isLoaded) {
    return (
      <div className="ai-chat">
        <div className="ai-chat__loading">
          <LoadingSpinner />
        </div>
      </div>
    );
  }

  return (
    <SessionGate onReturn={takeKeyboard}>
      <ChatCustomElement
        className="ai-chat__element"
        messaging={{ customSendMessage, customLoadHistory }}
        locale={carbonLocale(locale)}
        // The chat lives in a shadow root: most of it picks up the host's
        // Carbon tokens, but the code-block styles inside it do not, so the
        // theme is passed explicitly instead of inherited.
        injectCarbonTheme={CARBON_THEME[theme]}
        // On mobile Carbon otherwise switches the widget into its own
        // full-viewport treatment, which fights an element embedded in the
        // page and pushes the layout wider than the screen.
        disableCustomElementMobileEnhancements
        // Answers are model output rendered as markdown; without this Carbon
        // passes any HTML in them straight through.
        shouldSanitizeHTML
        // A numbered item is shown with the number it was written with.
        markdown={MESSAGE_TEXT}
        isReadonly={halted}
        strings={chatStrings}
        assistantName={t.assistantName}
        header={{
          title: t.header.title,
          showRestartButton: true,
          // The chat is embedded in the page with no launcher, so minimizing
          // it would leave an empty box and no way back.
          hideMinimizeButton: true,
          // Carbon's AI slug opens an "IBM watsonx" explainer, which is not
          // what is running here.
          showAiLabel: false,
        }}
        launcher={{ isOn: false }}
        openChatByDefault
        onBeforeRender={onBeforeRender}
      />
    </SessionGate>
  );
};

export default AIChatAssistant;
