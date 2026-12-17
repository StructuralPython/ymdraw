/**
 * The page a drawing goes on: shown behind the drawing (white, on grey), with
 * its margins and the content box, where a block may print. The saved SVG never
 * prints beyond the content box: when the drawing is bigger, the SVG is clipped
 * to it (svglib needs a clip-path: it ignores a viewBox for that). Nothing is
 * cut from the drawing itself; the rest is all still in the file.
 *
 * In YmStudio the page is the document's (ymprint reports it on each render);
 * on its own, ymdraw offers ymprint's sizes, A4 with 25.4 mm margins first.
 * Lengths are paper millimetres; scene coordinates are Excalidraw's pixels.
 */
import { MM_PER_PX } from "./scale";

export interface Page {
  /** The paper. */
  width: number;
  height: number;
  /** The first page template's margins. */
  margins: { top: number; right: number; bottom: number; left: number };
  /** Where a block may print: the smallest box across the document's page templates. */
  content: { width: number; height: number };
  /** "A4", "Letter"… or "Document" (the document's page). */
  label: string;
}

/** ymprint's page, in points (its render event's `page`). */
export interface PageBox {
  size: [number, number];
  margins: { top: number; right: number; bottom: number; left: number };
  content: { width: number; height: number };
}

const PT = 25.4 / 72;
const round = (v: number) => Math.round(v * 100) / 100;

export function pageFromPoints(b: PageBox): Page {
  const m = b.margins;
  const w = b.size[0] * PT, h = b.size[1] * PT;
  // Named when it's a size we know (either way up); else "Document".
  const known = SHEETS.find((p) => (Math.abs(p.width - w) < 1 && Math.abs(p.height - h) < 1) || (Math.abs(p.width - h) < 1 && Math.abs(p.height - w) < 1));
  const label = known?.label ?? "Document";
  return {
    width: round(b.size[0] * PT),
    height: round(b.size[1] * PT),
    margins: { top: round(m.top * PT), right: round(m.right * PT), bottom: round(m.bottom * PT), left: round(m.left * PT) },
    content: { width: round(b.content.width * PT), height: round(b.content.height * PT) },
    label,
  };
}

/** A sheet with even margins. */
export function sheet(label: string, width: number, height: number, margin = 25.4): Page {
  return {
    width,
    height,
    margins: { top: margin, right: margin, bottom: margin, left: margin },
    content: { width: round(width - 2 * margin), height: round(height - 2 * margin) },
    label,
  };
}

/** For a drawing outside YmStudio: ymprint's default (A4, 72 pt margins) first. */
export const SHEETS: Page[] = [
  sheet("A4", 210, 297),
  sheet("Letter", 215.9, 279.4),
  sheet("A3", 297, 420),
  sheet("Tabloid", 279.4, 431.8),
  sheet("Legal", 215.9, 355.6),
];
export const DEFAULT_PAGE = SHEETS[0];

/** The same sheet on its side. As ymprint's `landscape`: the margins stay as written, top is top. */
export function turned(p: Page): Page {
  const m = p.margins;
  return {
    ...p,
    width: p.height,
    height: p.width,
    content: { width: round(p.height - m.left - m.right), height: round(p.width - m.top - m.bottom) },
  };
}

export const landscape = (p: Page) => p.width > p.height;

export type Rect = { x: number; y: number; w: number; h: number };
export type Point = { x: number; y: number };
const px = (mm: number) => mm / MM_PER_PX;

/**
 * The page's rectangles in the scene, placed by 'at': the content box's
 * top-left corner. The content box starts at the margins' corner; when it is
 * smaller than the space inside the margins (another page template has wider
 * margins), it is the smaller box.
 */
export function pageRects(p: Page, at: Point): { page: Rect; margins: Rect; content: Rect } {
  const page = { x: at.x - px(p.margins.left), y: at.y - px(p.margins.top), w: px(p.width), h: px(p.height) };
  const margins = { x: at.x, y: at.y, w: px(p.width - p.margins.left - p.margins.right), h: px(p.height - p.margins.top - p.margins.bottom) };
  return { page, margins, content: { x: at.x, y: at.y, w: px(p.content.width), h: px(p.content.height) } };
}

export function intersect(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  const r = Math.min(a.x + a.w, b.x + b.w), btm = Math.min(a.y + a.h, b.y + b.h);
  return r > x && btm > y ? { x, y, w: r - x, h: btm - y } : null;
}

/** Whether 'inner' lies inside 'outer' (to a hair). */
export function within(inner: Rect, outer: Rect, eps = 1e-6): boolean {
  return inner.x >= outer.x - eps && inner.y >= outer.y - eps && inner.x + inner.w <= outer.x + outer.w + eps && inner.y + inner.h <= outer.y + outer.h + eps;
}

/**
 * What the saved picture shows of a drawing whose picture covers 'picture':
 * all of it when it fits the content box (null: no clip); else the part in the
 * content box (or the content box, when the drawing is all outside it).
 */
export function clipFor(picture: Rect, content: Rect): Rect | null {
  if (within(picture, content)) return null;
  return intersect(picture, content) ?? content;
}

// ---- In the SVG file --------------------------------------------------------------

export const PAGE_ATTRIBUTE = "data-ymdraw-page";
export const PAGE_AT_ATTRIBUTE = "data-ymdraw-page-at";

/** "A4 210 297 25.4 25.4 25.4 25.4 159.2 246.2": label, size, margins (top right bottom left), content. */
export function pageAttribute(p: Page): string {
  const m = p.margins;
  return [p.label.replace(/\s+/g, "_"), p.width, p.height, m.top, m.right, m.bottom, m.left, p.content.width, p.content.height].join(" ");
}

export function pageFromAttribute(text: string | null): Page | null {
  const parts = text?.trim().split(/\s+/) ?? [];
  if (parts.length !== 9) return null;
  const [label, ...rest] = parts;
  const n = rest.map(Number);
  if (n.some((v) => !Number.isFinite(v) || v < 0) || n[0] <= 0 || n[1] <= 0) return null;
  return {
    label: label.replace(/_/g, " "),
    width: n[0],
    height: n[1],
    margins: { top: n[2], right: n[3], bottom: n[4], left: n[5] },
    content: { width: n[6], height: n[7] },
  };
}

export const atAttribute = (at: Point) => `${round(at.x)} ${round(at.y)}`;

export function atFromAttribute(text: string | null): Point | null {
  const n = text?.trim().split(/\s+/).map(Number) ?? [];
  return n.length === 2 && n.every(Number.isFinite) ? { x: n[0], y: n[1] } : null;
}

/** "A4 · content 159 × 246 mm" */
export function pageText(p: Page): string {
  return `${p.label}${landscape(p) && p.label !== "Document" ? " landscape" : ""} · content ${Math.round(p.content.width)} × ${Math.round(p.content.height)} mm`;
}
