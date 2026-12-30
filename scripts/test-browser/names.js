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
 * What a screen reader is told and the eye does not see: the names and the
 * descriptions the parts of a page carry, and the texts that are drawn out of
 * sight. A visitor who sees the page does not notice that one of them is in
 * another language, and neither does who writes it.
 *
 * No word is known here. The same page is read in two languages: a name that
 * is the same in both was written once, and is in the wrong language in one of
 * them. A word that stands on the page for the eye as well is no part of it,
 * so a product's own name is not taken for one.
 */

/**
 * Reads a page, through every shadow root, as it stands. Runs in the page.
 * @returns {string[]}
 */
const readNames = () => {
  const NAMES = ['aria-label', 'aria-description', 'aria-roledescription', 'aria-valuetext', 'title', 'alt'];
  const SHOWN = ['placeholder', 'aria-placeholder'];
  const plain = (text) => (text ?? '').replace(/\s+/g, ' ').trim();
  /** The element something is drawn in: its slot, the element above it, or the one its shadow root hangs on. */
  const above = (element) => element.assignedSlot ?? element.parentElement ?? element.getRootNode().host ?? null;

  /** Whether the eye can meet a text: no element it is drawn in clips it away, or takes it off the page. */
  const inSight = (text, holder) => {
    const range = document.createRange();
    range.selectNodeContents(text);
    let { left, top, right, bottom } = range.getBoundingClientRect();
    if (right + window.scrollX <= 0 || bottom + window.scrollY <= 0) return false;
    for (let element = holder; element; element = above(element)) {
      const { opacity, clip, clipPath, overflowX, overflowY, position } = getComputedStyle(element);
      if (Number(opacity) === 0 || /inset\((50|100)%/.test(clipPath)) return false;
      if (['absolute', 'fixed'].includes(position) && /^rect\((\S+?),? \S+?,? \1,? /.test(clip)) return false;
      const box = element.getBoundingClientRect();
      if (['hidden', 'clip'].includes(overflowX)) [left, right] = [Math.max(left, box.left), Math.min(right, box.right)];
      if (['hidden', 'clip'].includes(overflowY)) [top, bottom] = [Math.max(top, box.top), Math.min(bottom, box.bottom)];
      if (right - left <= 1 || bottom - top <= 1) return false;
    }
    return true;
  };

  const seen = new Set();
  const told = new Set();
  const read = (element) => {
    if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'].includes(element.nodeName) || element.getAttribute('aria-hidden') === 'true') return;
    for (const name of NAMES) told.add(plain(element.getAttribute(name)));
    for (const name of SHOWN) seen.add(plain(element.getAttribute(name)).toLowerCase());
    const drawn = element.checkVisibility({ visibilityProperty: true });
    // The title of a drawing is its name, and is not drawn.
    const names = element.localName === 'title' && element.namespaceURI !== document.documentElement.namespaceURI;
    for (const child of [...(element.shadowRoot?.childNodes ?? []), ...element.childNodes]) {
      if (child.nodeType === Node.ELEMENT_NODE) read(child);
      if (child.nodeType !== Node.TEXT_NODE || !plain(child.data)) continue;
      if (names) told.add(plain(child.data));
      else if (drawn && inSight(child, child.parentElement ?? element)) seen.add(plain(child.data).toLowerCase());
      else if (drawn) told.add(plain(child.data));
    }
  };
  read(document.body);
  return [...told].filter((name) => /\p{L}{2}/u.test(name) && !seen.has(name.toLowerCase()));
};

/**
 * What a screen reader alone is told on a page, each once. A number is written
 * as #: how many pages a table has is no other name.
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<string[]>}
 */
export const namesOf = async (page) => [...new Set((await page.evaluate(readNames)).map((name) => name.replace(/\d+/g, '#')))];

/**
 * The names that stand in more than one of some readings.
 * @param {string[][]} readings  What a page says in each language.
 * @returns {string[]}
 */
export const sameNames = (readings) => [...new Set(readings.flat())].filter((name) => readings.filter((names) => names.includes(name)).length > 1);

/**
 * Writes down what a screen reader is told as it happens, from document to
 * document. It stands in the page for a moment, until the next word takes its
 * place. For context.addInitScript or page.addInitScript.
 */
export const listen = () => {
  // The empty document of a new tab has no storage.
  if (window.origin === 'null') return;
  const watch = (root) => {
    new MutationObserver((changes) => {
      const told = JSON.parse(window.sessionStorage.getItem('told') ?? '[]');
      for (const { target } of changes) {
        const region = (target.nodeType === Node.ELEMENT_NODE ? target : target.parentElement)?.closest('[aria-live]:not([aria-live="off"]), [role="alert"], [role="status"]');
        const text = region?.textContent.replace(/\s+/g, ' ').trim();
        if (text && text !== told.at(-1)) told.push(text);
      }
      window.sessionStorage.setItem('told', JSON.stringify(told));
    }).observe(root, { childList: true, characterData: true, subtree: true });
    return root;
  };
  const { attachShadow } = Element.prototype;
  Element.prototype.attachShadow = function (init) {
    return watch(attachShadow.call(this, init));
  };
  watch(document);
};

/**
 * What a screen reader was told since `listen` began, in the order it was.
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<string[]>}
 */
export const toldOf = (page) => page.evaluate(() => JSON.parse(window.sessionStorage.getItem('told') ?? '[]'));

/**
 * Every text and every name a part of the page holds, drawn or not, through
 * its shadow roots.
 * @param {import('@playwright/test').Locator} part
 * @returns {Promise<string[]>}
 */
export const textsIn = (part) =>
  part.evaluate((from) => {
    const texts = new Set();
    const add = (text) => texts.add((text ?? '').replace(/\s+/g, ' ').trim());
    const read = (element) => {
      if (['SCRIPT', 'STYLE'].includes(element.nodeName)) return;
      for (const name of ['aria-label', 'aria-description', 'title', 'alt', 'placeholder']) add(element.getAttribute(name));
      for (const child of [...(element.shadowRoot?.childNodes ?? []), ...element.childNodes]) {
        if (child.nodeType === Node.ELEMENT_NODE) read(child);
        if (child.nodeType === Node.TEXT_NODE) add(child.data);
      }
    };
    read(from);
    return [...texts].filter(Boolean);
  });
