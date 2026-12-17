/**
 * Talking to the page that holds ymdraw in an <iframe> (YmStudio). Without one,
 * ymdraw runs on its own, with Open and Download instead.
 *
 * From the host:  {type: "ymdraw:open", name, svg}        svg: the file's text, or null for a new drawing
 * To the host:    {type: "ymdraw:ready"}                    listening; send ymdraw:open
 *                 {type: "ymdraw:save", name, svg}          the drawing to write (Ctrl S, Save)
 *                 {type: "ymdraw:dirty", dirty}             unsaved changes appeared or went away
 *                 {type: "ymdraw:close"}                    the user asked to close (after saving or not)
 */

export type FromHost = { type: "ymdraw:open"; name: string; svg: string | null };
export type ToHost =
  | { type: "ymdraw:ready" }
  | { type: "ymdraw:save"; name: string; svg: string }
  | { type: "ymdraw:dirty"; dirty: boolean }
  | { type: "ymdraw:close" };

export const hosted = typeof window !== "undefined" && window.parent !== window;

export function send(message: ToHost) {
  if (hosted) window.parent.postMessage(message, "*");
}

/** Messages from the host only (not from other frames). Returns a function that stops listening. */
export function onHostMessage(handle: (m: FromHost) => void): () => void {
  const listener = (e: MessageEvent) => {
    if (e.source !== window.parent) return;
    const m = e.data;
    if (m && m.type === "ymdraw:open" && typeof m.name === "string") handle({ type: m.type, name: m.name, svg: typeof m.svg === "string" ? m.svg : null });
  };
  window.addEventListener("message", listener);
  return () => window.removeEventListener("message", listener);
}
