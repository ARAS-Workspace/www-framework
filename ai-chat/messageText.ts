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
  attrSet: (name: string, value: string) => void;
}
interface Parser {
  core: { ruler: { after: (rule: string, name: string, run: (state: { tokens: Token[] }) => void) => void } };
}

/** Each numbered item carries the number it was written with, as its own mark. */
function writtenNumbers(parser: Parser): void {
  parser.core.ruler.after('block', 'written_numbers', ({ tokens }) => {
    for (const token of tokens) {
      if (token.type === 'list_item_open' && token.info) {
        token.attrSet('style', `list-style-type: "${token.info.trim()}${token.markup} "`);
      }
    }
  });
}

/** One list for the life of the page: Carbon builds its parsers anew for another one. */
export const MESSAGE_TEXT = { markdownItPlugins: [writtenNumbers as MarkdownItPlugin] };
