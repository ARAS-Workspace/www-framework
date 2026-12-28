import type { MarkdownItPlugin } from '@carbon/ai-chat';

/**
 * How the words of the two sides are drawn.
 *
 * Carbon reads every message as Markdown, the visitor's own as well, and loses
 * two things on the way. A question is not Markdown: "6. bölge" became the first
 * item of a list, "> 50" a quotation, and "10*5*3" lost its stars. An answer is,
 * but the list element Carbon draws it with counts from one whatever number the
 * answer holds, and with letters inside another list. The number of a region or
 * of an article of a law was shown as another one.
 */

/** What is used here of markdown-it, whose types the site does not install. */
interface Rules {
  enableOnly: (names: string[]) => void;
}
interface Token {
  type: string;
  /** Of a numbered item: its number, as written. */
  info: string;
  /** Of a numbered item: what stands after the number, a full stop or a parenthesis. */
  markup: string;
  attrSet: (name: string, value: string) => void;
}
interface Parser {
  options: { html?: boolean };
  /** What an address in a text is shown as. */
  normalizeLinkText: (address: string) => string;
  core: { ruler: Rules & { after: (rule: string, name: string, run: (state: { tokens: Token[] }) => void) => void } };
  block: { ruler: Rules };
  inline: { ruler: Rules };
}

/**
 * Paragraphs, line breaks and addresses are all that is read of the text. An
 * address is a link, shown as it was written.
 */
function asWritten(parser: Parser): void {
  parser.core.ruler.enableOnly(['normalize', 'block', 'inline', 'linkify']);
  parser.normalizeLinkText = (address) => address;
  parser.block.ruler.enableOnly(['paragraph']);
  parser.inline.ruler.enableOnly(['text', 'newline']);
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

/**
 * Carbon builds one parser for the answers and one for the texts it lets no HTML
 * into: what the visitor wrote, and the worker's sentence under an answer that
 * stopped short, which holds no Markdown. The option is what tells them apart.
 */
const messageText = (parser: Parser): void => (parser.options.html ? writtenNumbers : asWritten)(parser);

/** One list for the life of the page: Carbon builds its parsers anew for another one. */
export const MESSAGE_TEXT = { markdownItPlugins: [messageText as MarkdownItPlugin] };
