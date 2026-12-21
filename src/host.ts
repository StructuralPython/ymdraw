/**
 * Talking to the page that holds ymdraw in an <iframe> (YmStudio). Without one,
 * ymdraw runs on its own, with Open and Download instead.
 *
 * From the host:  {type: "ymdraw:open", name, svg, page, features}  svg: the file's text, or null for a new drawing;
 *                                                          page: the document's page (points, as ymprint reports it), or null;
 *                                                          features: what the host can do beyond these messages
 *                                                          ("underlay": it answers the requests below), or absent
 *                 {type: "ymdraw:page", page}               the document's page changed
 *                 {type: "ymdraw:reply", id, ok, result | error}   the answer to a request
 * To the host:    {type: "ymdraw:ready"}                    listening; send ymdraw:open
 *                 {type: "ymdraw:save", name, svg}          the drawing to write (Ctrl S, Save)
 *                 {type: "ymdraw:dirty", dirty}             unsaved changes appeared or went away
 *                 {type: "ymdraw:close"}                    the user asked to close (after saving or not)
 *                 {type: "ymdraw:request", id, what, ...}   asks the host (with the "underlay" feature):
 *                   what "pdfs":     the PDFs near the document → {files: [{pdf, label}]}
 *                                    (pdf: the path as the drawing names it, relative to the drawing's folder)
 *                   what "pages", pdf, thumbs?: a PDF's pages → ymprint's `pdf` reply ({pages: [...]})
 *                   what "underlay", pdf, page, clip?, image_px?, lines?: a page to draw over → ymprint's `underlay` reply
 */

import type { PageBox } from "./page";

export type FromHost =
  | { type: "ymdraw:open"; name: string; svg: string | null; page: PageBox | null; features: string[] }
  | { type: "ymdraw:page"; page: PageBox | null };
export type ToHost =
  | { type: "ymdraw:ready" }
  | { type: "ymdraw:save"; name: string; svg: string }
  | { type: "ymdraw:dirty"; dirty: boolean }
  | { type: "ymdraw:close" }
  | { type: "ymdraw:request"; id: number; what: string; [k: string]: unknown };

export const hosted = typeof window !== "undefined" && window.parent !== window;

export function send(message: ToHost) {
  if (hosted) window.parent.postMessage(message, "*");
}

/** Messages from the host only (not from other frames). Returns a function that stops listening. */
export function onHostMessage(handle: (m: FromHost) => void): () => void {
  const listener = (e: MessageEvent) => {
    if (e.source !== window.parent) return;
    const m = e.data;
    if (m && m.type === "ymdraw:reply" && typeof m.id === "number") {
      const p = pending.get(m.id);
      pending.delete(m.id);
      if (p) m.ok ? p.resolve(m.result) : p.reject(new Error(typeof m.error === "string" ? m.error : "The request failed"));
    } else if (m && m.type === "ymdraw:open" && typeof m.name === "string")
      handle({ type: m.type, name: m.name, svg: typeof m.svg === "string" ? m.svg : null, page: pageBox(m.page), features: Array.isArray(m.features) ? m.features.filter((f: any) => typeof f === "string") : [] });
    else if (m && m.type === "ymdraw:page") handle({ type: m.type, page: pageBox(m.page) });
  };
  window.addEventListener("message", listener);
  return () => window.removeEventListener("message", listener);
}

const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
let nextId = 1;

/** Asks the host (see the requests above); rejects with the host's message when it can't. */
export function request<T = any>(what: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!hosted) return Promise.reject(new Error("Only in YmStudio"));
  const id = nextId++;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    send({ type: "ymdraw:request", id, what, ...args });
  });
}

/** A page from the host, checked (null when it isn't one). */
function pageBox(p: any): PageBox | null {
  const n = (v: any) => typeof v === "number" && Number.isFinite(v) && v >= 0;
  if (!p || !Array.isArray(p.size) || p.size.length !== 2 || !p.size.every((v: any) => n(v) && v > 0)) return null;
  const m = p.margins, c = p.content;
  if (!m || !["top", "right", "bottom", "left"].every((k) => n(m[k])) || !c || !n(c.width) || !n(c.height)) return null;
  return { size: [p.size[0], p.size[1]], margins: { top: m.top, right: m.right, bottom: m.bottom, left: m.left }, content: { width: c.width, height: c.height } };
}
