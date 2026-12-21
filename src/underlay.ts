/**
 * A PDF page under the drawing (an architect's sheet, say): shown behind it,
 * snapped to, never part of the drawing. YmStudio reads the PDF (ymprint's
 * daemon) and sends the page's image and its lines, cleaned up for snapping.
 *
 * The sheet is the drawing's page, at its own size: one PDF point is 96/72
 * scene pixels, as paper. The view (the part of the sheet the drawing is for)
 * is the page's content box, so the saved drawing is that view, and ymprint
 * prints the sheet, cropped to it, under the drawing. The drawing's scale is
 * the view's.
 *
 * Sheet coordinates are the PDF page's as shown, in points from its top-left.
 */
import type { Page, Point } from "./page";
import type { DrawingScale, Unit } from "./scale";

/** Scene pixels per PDF point. */
export const PX_PER_PT = 96 / 72;
const MM_PER_PT = 25.4 / 72;

/** What the drawing says of its underlay (saved on the SVG). */
export interface Underlay {
  /** The PDF, relative to the drawing's folder, with / between folders. */
  pdf: string;
  /** 1-based. */
  page: number;
  /** The page's size as shown, in points. */
  size: [number, number];
  /** The part of the page the drawing is for: [x0, y0, x1, y1] in points. */
  view: [number, number, number, number];
}

/** What YmStudio sends of a page (ymprint's `underlay` reply). */
export interface UnderlayData {
  size: [number, number];
  image: { url: string; box: [number, number, number, number]; dpi: number };
  lines?: number[][];
  curves?: number[][];
  scales?: { text: string; box: [number, number, number, number] }[];
}

export const UNDERLAY_ATTRIBUTE = "data-ymdraw-underlay";
export const UNDERLAY_IMAGE_ATTRIBUTE = "data-ymdraw-underlay-image";

const round = (v: number) => Math.round(v * 100) / 100;

/** The underlay as the drawing's page: the sheet, with the view as its content box. */
export function underlayPage(u: Underlay): Page {
  const [w, h] = u.size;
  const [x0, y0, x1, y1] = u.view;
  const mm = (pt: number) => round(pt * MM_PER_PT);
  return {
    label: "Sheet",
    width: mm(w),
    height: mm(h),
    margins: { top: mm(y0), right: mm(w - x1), bottom: mm(h - y1), left: mm(x0) },
    content: { width: mm(x1 - x0), height: mm(y1 - y0) },
  };
}

/** The sheet's top-left corner in the scene, given where the view's (the content box's) top-left is. */
export function sheetOrigin(u: Underlay, at: Point): Point {
  return { x: at.x - u.view[0] * PX_PER_PT, y: at.y - u.view[1] * PX_PER_PT };
}

/** A point on the sheet (points) in the scene, with the sheet's corner at 'origin'. */
export const toScene = (origin: Point, x: number, y: number): Point => ({ x: origin.x + x * PX_PER_PT, y: origin.y + y * PX_PER_PT });
/** A scene point on the sheet, in points. */
export const toSheet = (origin: Point, p: Point): Point => ({ x: (p.x - origin.x) / PX_PER_PT, y: (p.y - origin.y) / PX_PER_PT });

/** A new view: where the content box's corner goes so the sheet stays where it is. */
export function atForView(u: Underlay, at: Point, view: Underlay["view"]): Point {
  const o = sheetOrigin(u, at);
  return toScene(o, view[0], view[1]);
}

// ---- On the SVG ---------------------------------------------------------------------

export function underlayAttribute(u: Underlay): string {
  return JSON.stringify({ pdf: u.pdf, page: u.page, size: u.size.map(round), view: u.view.map(round) });
}

export function underlayFromAttribute(text: string | null): Underlay | null {
  if (!text) return null;
  try {
    const v = JSON.parse(text);
    const nums = (a: any, n: number) => Array.isArray(a) && a.length === n && a.every((x: any) => typeof x === "number" && Number.isFinite(x));
    if (typeof v.pdf !== "string" || !v.pdf || !Number.isInteger(v.page) || v.page < 1 || !nums(v.size, 2) || !nums(v.view, 4)) return null;
    if (v.view[2] <= v.view[0] || v.view[3] <= v.view[1]) return null;
    return { pdf: v.pdf, page: v.page, size: [v.size[0], v.size[1]], view: [v.view[0], v.view[1], v.view[2], v.view[3]] };
  } catch {
    return null;
  }
}

// ---- Scale from the sheet's text -----------------------------------------------------

/**
 * A scale note as a drawing scale: "1/4" = 1'-0"" is 1:48 in feet and inches,
 * "1 1/2" = 1'-0"" 1:8, "1:50" 1:50 in metres (millimetres below 1:50). Null if it doesn't read.
 */
export function scaleFromNote(text: string): DrawingScale | null {
  const t = text.replace(/[”″]/g, '"').replace(/''/g, '"').replace(/[’′]/g, "'").trim();
  const imp = /^(?:(\d+)\s+)?(\d+)(?:\/(\d+))?\s*"\s*=\s*(\d+)\s*'\s*-?\s*(?:(\d+)\s*")?$/.exec(t);
  if (imp) {
    const whole = imp[1] ? Number(imp[1]) : 0;
    const paperIn = imp[3] ? whole + Number(imp[2]) / Number(imp[3]) : whole + Number(imp[2]);
    const worldIn = Number(imp[4]) * 12 + (imp[5] ? Number(imp[5]) : 0);
    if (!(paperIn > 0 && worldIn > 0)) return null;
    const world = round(worldIn / paperIn);
    return { paper: 1, world, unit: "ft-in" as Unit, precision: 4 };
  }
  const met = /^1\s*:\s*(\d{1,4})$/.exec(t);
  if (met) {
    const world = Number(met[1]);
    if (!world) return null;
    return { paper: 1, world, unit: world >= 50 ? "m" : "mm", precision: world >= 50 ? 2 : 0 };
  }
  return null;
}

/**
 * The scale note that belongs to a view: one inside it, or its title just
 * below it (titles sit under their views), nearest the view's bottom edge.
 */
export function noteForView(notes: { text: string; box: number[] }[], view: Underlay["view"]): { text: string; scale: DrawingScale } | null {
  const [x0, y0, x1, y1] = view;
  const h = y1 - y0, w = x1 - x0;
  let best: { text: string; scale: DrawingScale } | null = null, bestScore = Infinity;
  for (const n of notes) {
    const scale = scaleFromNote(n.text);
    if (!scale) continue;
    const cx = (n.box[0] + n.box[2]) / 2, cy = (n.box[1] + n.box[3]) / 2;
    // Across: within the view (a little either side). Down: inside, or below it by up to 0.4 of its height (2 in at least).
    if (cx < x0 - 0.1 * w || cx > x1 + 0.1 * w || cy < y0 || cy > y1 + Math.max(0.4 * h, 144)) continue;
    const score = Math.abs(cy - y1) + 0.2 * Math.abs(cx - (x0 + x1) / 2);
    if (score < bestScore) (best = { text: n.text, scale }), (bestScore = score);
  }
  return best;
}

// ---- Snapping to the sheet ------------------------------------------------------------

type Seg = [Point, Point];

/**
 * The sheet's lines and curves in the scene, for snapping: indexed on a grid,
 * so a pointer's neighbours are found without looking at all of them.
 * A line has its ends and midpoint to snap to; a curve (flattened) only its two ends.
 */
export class SheetSnaps {
  readonly segs: Seg[] = [];
  /** Whether segs[i] is a straight line (else a piece of a curve). */
  private readonly straight: boolean[] = [];
  /** Which line or curve segs[i] is part of: a curve's pieces don't intersect each other. */
  private readonly group: number[] = [];
  private readonly curveEnds: Point[] = [];
  private readonly grid = new Map<string, number[]>();
  private readonly endGrid = new Map<string, number[]>();

  constructor(data: Pick<UnderlayData, "lines" | "curves">, origin: Point, private readonly cell = 48) {
    const at = (x: number, y: number) => toScene(origin, x, y);
    let g = 0;
    for (const l of data.lines ?? []) this.add([at(l[0], l[1]), at(l[2], l[3])], true, g++);
    for (const c of data.curves ?? []) {
      if (c.length < 4) continue;
      for (let i = 0; i + 3 < c.length; i += 2) this.add([at(c[i], c[i + 1]), at(c[i + 2], c[i + 3])], false, g);
      g++;
      for (const p of [at(c[0], c[1]), at(c[c.length - 2], c[c.length - 1])]) {
        this.curveEnds.push(p);
        this.put(this.endGrid, Math.floor(p.x / cell), Math.floor(p.y / cell), this.curveEnds.length - 1);
      }
    }
  }

  get size() {
    return this.segs.length;
  }

  private put(grid: Map<string, number[]>, gx: number, gy: number, i: number) {
    const k = `${gx},${gy}`;
    const list = grid.get(k);
    if (list) list.push(i);
    else grid.set(k, [i]);
  }

  private add(s: Seg, straight: boolean, group: number) {
    const i = this.segs.length;
    this.segs.push(s);
    this.straight.push(straight);
    this.group.push(group);
    const c = this.cell;
    const gx0 = Math.floor(Math.min(s[0].x, s[1].x) / c), gx1 = Math.floor(Math.max(s[0].x, s[1].x) / c);
    const gy0 = Math.floor(Math.min(s[0].y, s[1].y) / c), gy1 = Math.floor(Math.max(s[0].y, s[1].y) / c);
    // A long line crosses many cells: put it only in those it passes near.
    for (let gx = gx0; gx <= gx1; gx++)
      for (let gy = gy0; gy <= gy1; gy++) if (gx1 - gx0 < 2 || gy1 - gy0 < 2 || crossesCell(s, gx * c, gy * c, c)) this.put(this.grid, gx, gy, i);
  }

  /**
   * What is within 'r' of 'p': segments (for intersections, perpendicular,
   * nearest) with the line or curve each is part of, and points with their kind.
   */
  near(p: Point, r: number): { segs: Seg[]; groups: number[]; points: { point: Point; kind: "end" | "mid" }[] } {
    const c = this.cell;
    const seen = new Set<number>();
    const segs: Seg[] = [];
    const groups: number[] = [];
    const points: { point: Point; kind: "end" | "mid" }[] = [];
    const close = (q: Point) => Math.hypot(q.x - p.x, q.y - p.y) <= r;
    for (let gx = Math.floor((p.x - r) / c); gx <= Math.floor((p.x + r) / c); gx++)
      for (let gy = Math.floor((p.y - r) / c); gy <= Math.floor((p.y + r) / c); gy++) {
        for (const i of this.grid.get(`${gx},${gy}`) ?? []) {
          if (seen.has(i)) continue;
          seen.add(i);
          const s = this.segs[i];
          if (distToSeg(p, s[0], s[1]) > r) continue;
          segs.push(s);
          groups.push(this.group[i]);
          if (!this.straight[i]) continue;
          for (const q of s) if (close(q)) points.push({ point: q, kind: "end" });
          const m = { x: (s[0].x + s[1].x) / 2, y: (s[0].y + s[1].y) / 2 };
          if (close(m)) points.push({ point: m, kind: "mid" });
        }
        for (const i of this.endGrid.get(`${gx},${gy}`) ?? []) if (close(this.curveEnds[i])) points.push({ point: this.curveEnds[i], kind: "end" });
      }
    return { segs, groups, points };
  }
}

function distToSeg(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
  return Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y);
}

/** Whether a segment passes within a cell (grown by half a cell, so near misses are found). */
function crossesCell(s: Seg, x: number, y: number, c: number): boolean {
  const centre = { x: x + c / 2, y: y + c / 2 };
  return distToSeg(centre, s[0], s[1]) <= c;
}
