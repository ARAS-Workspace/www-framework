// Stands in for the chat library in the server render (base/vite.server.config.ts).
// Its web components exist in a browser only: the server render writes the
// placeholder of the chat and never calls into the library.
const names = new Proxy({}, { get: (_target, key) => key });

export const BusEventType = names;
export const CarbonTheme = names;
export const MessageResponseTypes = names;
export const ChatCustomElement = () => null;
