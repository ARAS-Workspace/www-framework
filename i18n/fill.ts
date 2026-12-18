/**
 * A text with its named places filled in: 'Page {page} of {total}' with
 * { page: 2, total: 5 } reads 'Page 2 of 5'.
 *
 * A place is written as ICU writes its simple argument, a name in braces. A
 * name the values do not carry is left as it stands.
 */
export const fill = (text: string, values: Record<string, string | number>): string =>
  text.replace(/\{(\w+)\}/g, (place, name: string) => (Object.hasOwn(values, name) ? String(values[name]) : place));
