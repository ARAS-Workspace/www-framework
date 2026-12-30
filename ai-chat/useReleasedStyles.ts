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

import { useLayoutEffect, type RefObject } from 'react';

/** Every shadow root under an element or a shadow root, however deep. */
function shadowRootsIn(node: Element | ShadowRoot): ShadowRoot[] {
  return [...node.querySelectorAll('*')].flatMap(({ shadowRoot }) => (shadowRoot === null ? [] : [shadowRoot, ...shadowRootsIn(shadowRoot)]));
}

/**
 * Lets go of the style sheets of the chat once the chat is off the page.
 *
 * Carbon's chat has a few style sheets that last as long as the document, and
 * writes them anew whenever a chat is drawn. A shadow root that took one on
 * stays among its users after it has left the page. WebKit goes through the
 * users on every write, and comes upon one whose element is no longer there:
 * the page of a visitor who left the chat and came back crashes. So the roots
 * let go of their sheets as they leave.
 *
 * They are gathered while they still hang together, and let go right after. A
 * root that is still on the page then has not left it: React runs the end of
 * an effect in place, too.
 *
 * @param frame What the chat is drawn in.
 */
export function useReleasedStyles(frame: RefObject<Element | null>): void {
  useLayoutEffect(
    () => () => {
      const roots = frame.current === null ? [] : shadowRootsIn(frame.current);
      queueMicrotask(() => {
        for (const root of roots) if (!root.isConnected) root.adoptedStyleSheets = [];
      });
    },
    [frame]
  );
}
