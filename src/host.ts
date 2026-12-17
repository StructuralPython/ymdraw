/**
 * Talking to the page that holds ymdraw in an <iframe> (YmStudio). Without one,
 * ymdraw runs on its own, with Open and Download instead.
 *
 * From the host:  {type: "ymdraw:open", name, svg, page}  svg: the file's text, or null for a new drawing;
 *                                                          page: the document's page (points, as ymprint reports it), or null
 *                 {type: "ymdraw:page", page}               the document's page changed
 * To the host:    {type: "ymdraw:ready"}                    listening; send ymdraw:open
 *                 {type: "ymdraw:save", name, svg}          the drawing to write (Ctrl S, Save)
 *                 {type: "ymdraw:dirty", dirty}             unsaved changes appeared or went away
 *                 {type: "ymdraw:close"}                    the user asked to close (after saving or not)
 */

import type { PageBox } from "./page";

export type FromHost =
  | { type: "ymdraw:open"; name: string; svg: string | null; page: PageBox | null }
  | { type: "ymdraw:page"; page: PageBox | null };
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
    if (m && m.type === "ymdraw:open" && typeof m.name === "string") handle({ type: m.type, name: m.name, svg: typeof m.svg === "string" ? m.svg : null, page: pageBox(m.page) });
    else if (m && m.type === "ymdraw:page") handle({ type: m.type, page: pageBox(m.page) });
  };
  window.addEventListener("message", listener);
  return () => window.removeEventListener("message", listener);
}

/** A page from the host, checked (null when it isn't one). */
function pageBox(p: any): PageBox | null {
  const n = (v: any) => typeof v === "number" && Number.isFinite(v) && v >= 0;
  if (!p || !Array.isArray(p.size) || p.size.length !== 2 || !p.size.every((v: any) => n(v) && v > 0)) return null;
  const m = p.margins, c = p.content;
  if (!m || !["top", "right", "bottom", "left"].every((k) => n(m[k])) || !c || !n(c.width) || !n(c.height)) return null;
  return { size: [p.size[0], p.size[1]], margins: { top: m.top, right: m.right, bottom: m.bottom, left: m.left }, content: { width: c.width, height: c.height } };
}
