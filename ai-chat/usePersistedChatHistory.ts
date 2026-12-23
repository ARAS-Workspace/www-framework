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

import { useCallback, useEffect, useRef, useState } from 'react';

import type { HistoryItem } from '@carbon/ai-chat';

/**
 * Chat history in two shapes, because the two consumers need different ones:
 * Carbon AI Chat restores its transcript from `HistoryItem[]`, while the
 * worker needs the plain `{role, content}` array it hashes into the integrity
 * chain. Keeping both avoids lossy round-trips between them.
 *
 * The API copy is the one that must stay byte-exact: the worker anchors each
 * turn on a hash of the whole conversation, so an assistant message stored
 * here has to equal the concatenation of the streamed deltas exactly.
 *
 * Both copies live in refs rather than state. Nothing here is rendered — the
 * widget owns the visible transcript and reads this once, while it hydrates —
 * so state bought nothing but a re-render on every completed turn, and a
 * write-during-render to keep a ref in step with it. The callbacks below are
 * registered once and read whatever is current when they run.
 *
 * Beside the two copies sits the conversation's key: the worker issues it
 * before the first message, starts the conversation's chain from it, and
 * refuses a message that does not carry it. There is one slot, and each
 * conversation fills it with its own key. It is held in memory once issued and
 * stored with the first turn that completes, so the three entries are always
 * written together.
 */

/** The names of the three entries the conversation is stored in (see `storageNames`). */
interface StorageNames {
  historyKey: string;
  apiKey: string;
  conversationKey: string;
}

/**
 * The three entries, named from what the page gives the chat as `storageKey`:
 * `<storageKey>-history-items` holds the transcript,
 * `<storageKey>-api-context` the conversation as the worker sees it and
 * `<storageKey>-conversation` the key the worker issued for it. This
 * module holds no name of its own, because the name says whose site the
 * conversation belongs to. A site that changes it leaves every stored
 * conversation behind under the old one.
 *
 * An empty name throws. The chat is called from MDX, which the type check
 * does not read, and a page that gave no name would otherwise store under
 * "undefined-history-items" without a word.
 */
function storageNames(storageKey: string): StorageNames {
  if (!storageKey) {
    throw new Error(
      'AIChatAssistant: storageKey is empty. The page that draws the chat names its stored history.'
    );
  }
  return {
    historyKey: `${storageKey}-history-items`,
    apiKey: `${storageKey}-api-context`,
    conversationKey: `${storageKey}-conversation`,
  };
}

/** Worker-side message shape. */
export interface ApiMessage {
  role: 'user' | 'assistant';
  content: string;
}

interface UsePersistedChatHistoryReturn {
  /** Transcript for Carbon AI Chat's history restore — always current. */
  readHistoryItems: () => HistoryItem[];
  /** Conversation as the worker sees it — always current, never stale. */
  readApiContext: () => ApiMessage[];
  /** The key the worker issued for this conversation, or null before its first message. */
  readConversationKey: () => string | null;
  /** Hold a key the worker just issued. It is stored with the first turn that completes. */
  holdConversationKey: (key: string) => void;
  /** Append one turn to both copies, and store the key beside them. */
  addTurn: (items: HistoryItem[], messages: ApiMessage[]) => void;
  /** Wipe both copies and the key. Only the visitor triggers this, via "New conversation". */
  clearHistory: () => void;
  /** True once localStorage has been read (Carbon needs history up front). */
  isLoaded: boolean;
}

/**
 * Read a stored array, treating anything that fails `isValid` as corruption.
 * Shape matters here: a half-written or hand-edited API context would desync
 * from the worker's chain and reject every later message, so it is safer to
 * start clean than to restore something that only looks like an array.
 */
function readJson<T>(key: string, isValid: (item: unknown) => boolean): T[] | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || !parsed.every(isValid)) return null;
    return parsed as T[];
  } catch {
    return null;
  }
}

/** Read the stored key: any text the worker issued, or null when there is none. */
function readKey(key: string): string | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? raw : null;
  } catch {
    return null;
  }
}

const isApiMessage = (item: unknown): boolean => {
  if (typeof item !== 'object' || item === null) return false;
  const { role, content } = item as Partial<ApiMessage>;
  return (role === 'user' || role === 'assistant') && typeof content === 'string' && content.length > 0;
};

const isHistoryItem = (item: unknown): boolean => {
  if (typeof item !== 'object' || item === null) return false;
  const { message } = item as { message?: unknown };
  if (typeof message !== 'object' || message === null) return false;
  // Carbon rebuilds the restored transcript keyed by message id. Two stored
  // messages without one share a single key: they collapse into one slot, and
  // every turn is then rendered again in each of those slots under duplicate
  // React keys. A transcript written before ids were stored is dropped rather
  // than patched — it would restore in the wrong order anyway.
  return typeof (message as { id?: unknown }).id === 'string';
};

/**
 * Write both copies and the key, or none of them.
 *
 * They are written together because they describe the same turns, and the
 * transcript is much the larger of the two: quota runs out on that one first.
 * Leaving the smaller one behind would persist a conversation whose visible
 * half is a turn shorter than the half the worker is shown, and the gap would
 * widen with every later turn. Dropping all three is the safe outcome — the
 * session itself carries on from the refs, it simply will not survive a
 * reload.
 *
 * The loader does not catch a half-write on its own: it checks each key's shape
 * independently and starts clean when either is unreadable, but two well-formed
 * arrays of different lengths look valid to it. Keeping the pair honest is this
 * function's job, not the loader's.
 *
 * The key goes with them. Copies stored without it could not be continued: the
 * worker hashes a conversation from its key, and a new key starts another one.
 *
 * Both copies are rewritten in full from this tab's refs, so a second tab is
 * outside what this can hold together: starting a new conversation in one tab
 * is undone by the next turn completing in the other. The widget is built for
 * one tab at a time.
 */
function writeConversation(names: StorageNames, key: string, context: ApiMessage[], items: HistoryItem[]): void {
  try {
    localStorage.setItem(names.conversationKey, key);
    localStorage.setItem(names.apiKey, JSON.stringify(context));
    localStorage.setItem(names.historyKey, JSON.stringify(items));
  } catch {
    try {
      localStorage.removeItem(names.conversationKey);
      localStorage.removeItem(names.apiKey);
      localStorage.removeItem(names.historyKey);
    } catch {
      // Storage is unavailable altogether; nothing was persisted to undo.
    }
  }
}

/**
 * @param storageKey - The name the page gives the chat for its history (see
 *   `storageNames`).
 * @example const { readHistoryItems, readApiContext, addTurn } = usePersistedChatHistory('my-site-agent');
 */
export const usePersistedChatHistory = (storageKey: string): UsePersistedChatHistoryReturn => {
  // Two plain texts, so that the effect and the callbacks below can name what
  // they depend on and are still registered once.
  const { historyKey, apiKey, conversationKey } = storageNames(storageKey);
  // Only `isLoaded` is state: it gates the first render, everything else is
  // read through a callback that must see the newest value, not a rendered one.
  const [isLoaded, setIsLoaded] = useState(false);
  const historyItems = useRef<HistoryItem[]>([]);
  const apiContext = useRef<ApiMessage[]>([]);
  const conversation = useRef<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const storedHistory = readJson<HistoryItem>(historyKey, isHistoryItem);
    const storedContext = readJson<ApiMessage>(apiKey, isApiMessage);
    const storedKey = readKey(conversationKey);

    // A conversation stored without its key is dropped like a corrupt one: it
    // was written before the worker issued keys, and the worker would refuse
    // every message that continued it.
    if (storedHistory === null || storedContext === null || storedKey === null) {
      // Corrupt or partially written — start clean rather than half-restored,
      // which would desync the transcript from the worker's chain. Guarded
      // because reading storage can succeed where writing throws: a browser
      // with storage blocked would otherwise take the whole page down from
      // inside a mount effect.
      try {
        localStorage.removeItem(historyKey);
        localStorage.removeItem(apiKey);
        localStorage.removeItem(conversationKey);
      } catch {
        // Nothing to clean up; the refs already start empty.
      }
    } else {
      historyItems.current = storedHistory;
      apiContext.current = storedContext;
      conversation.current = storedKey;
    }

    setIsLoaded(true);
  }, [historyKey, apiKey, conversationKey]);

  const readHistoryItems = useCallback((): HistoryItem[] => historyItems.current, []);

  const readApiContext = useCallback((): ApiMessage[] => apiContext.current, []);

  const readConversationKey = useCallback((): string | null => conversation.current, []);

  const holdConversationKey = useCallback((key: string): void => {
    conversation.current = key;
  }, []);

  const addTurn = useCallback((items: HistoryItem[], messages: ApiMessage[]): void => {
    // Neither copy needs a cap of its own: the worker refuses a conversation
    // once the replayed context passes the size it accepts, and that refusal is
    // what ends it.
    // A turn completes only after a message that carried the key, so the key
    // is held by the time one arrives here. A turn without one would join a
    // conversation the worker cannot continue: it is left out of both copies.
    if (conversation.current === null) return;
    apiContext.current = [...apiContext.current, ...messages];
    historyItems.current = [...historyItems.current, ...items];
    writeConversation(
      { historyKey, apiKey, conversationKey },
      conversation.current,
      apiContext.current,
      historyItems.current
    );
  }, [historyKey, apiKey, conversationKey]);

  const clearHistory = useCallback((): void => {
    apiContext.current = [];
    historyItems.current = [];
    conversation.current = null;
    try {
      localStorage.removeItem(historyKey);
      localStorage.removeItem(apiKey);
      localStorage.removeItem(conversationKey);
    } catch {
      // Nothing to clean up.
    }
  }, [historyKey, apiKey, conversationKey]);

  return {
    readHistoryItems,
    readApiContext,
    readConversationKey,
    holdConversationKey,
    addTurn,
    clearHistory,
    isLoaded,
  };
};
