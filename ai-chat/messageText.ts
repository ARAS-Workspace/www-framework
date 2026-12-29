import type { MarkdownItPlugin } from '@carbon/ai-chat';

/**
 * The numbers of a numbered list, as they were written.
 *
 * Carbon draws every message as Markdown, the visitor's and the assistant's. Its
 * list element counts from one whatever number the text holds, and with letters
 * inside another list. "6. bölge" was shown as "1. bölge", and the number of a
 * region or of an article of a law became another one.
 */

/** What is used here of markdown-it, whose types the site does not install. */
interface Token {
  type: string;
  /** Of a numbered item: its number, as written. */
  info: string;
  /** Of a numbered item: what stands after the number, a full stop or a parenthesis. */
  markup: string;
  attrGet: (name: string) => string | null;
  attrSet: (name: string, value: string) => void;
}
interface Parser {
  core: { ruler: { push: (name: string, run: (state: { tokens: Token[] }) => void) => void } };
}

/** The class Carbon gives an item with a box to tick, once it has read the text of the item. */
const TASK = 'task-list-item';

/**
 * Each numbered item carries the number it was written with, as its own mark.
 * By its class Carbon draws an item with a box another way, with a counter of
 * its own before it: from one on, in letters inside another such list, and under
 * the box from three digits on. A numbered item loses that class, and is drawn
 * like every other with its box in it. The rule runs last, when Carbon has told
 * the two apart.
 */
function writtenNumbers(parser: Parser): void {
  parser.core.ruler.push('written_numbers', ({ tokens }) => {
    for (const token of tokens) {
      if (token.type !== 'list_item_open' || !token.info) continue;
      const classes = token.attrGet('class')?.split(' ') ?? [];
      if (classes.includes(TASK)) token.attrSet('class', classes.filter((name) => name !== TASK).join(' '));
      token.attrSet('style', `list-style-type: "${token.info.trim()}${token.markup} "`);
    }
  });
}

/** One list for the life of the page: Carbon builds its parsers anew for another one. */
export const MESSAGE_TEXT = { markdownItPlugins: [writtenNumbers as MarkdownItPlugin] };
