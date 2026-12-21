/**
 * Object snaps over Excalidraw elements: endpoint, midpoint, centre, quadrant,
 * intersection, perpendicular and nearest, as in CAD. Pure: it reads the fields
 * every element has (x, y, width, height, angle, points), so it is tested
 * without the editor.
 */

export type Point = { x: number; y: number };
export type SnapKind = "end" | "mid" | "cen" | "quad" | "int" | "per" | "nea";

export const SNAP_KINDS: { kind: SnapKind; label: string }[] = [
  { kind: "end", label: "Endpoint" },
  { kind: "mid", label: "Midpoint" },
  { kind: "cen", label: "Centre" },
  { kind: "quad", label: "Quadrant" },
  { kind: "int", label: "Intersection" },
  { kind: "per", label: "Perpendicular" },
  { kind: "nea", label: "Nearest" },
];

/** Lower wins when two candidates are about as close. */
const PRIORITY: Record<SnapKind, number> = { end: 0, int: 1, mid: 2, cen: 3, quad: 3, per: 4, nea: 8 };

/** What a snap engine needs of an element. */
export interface SnapElement {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  points?: readonly (readonly [number, number])[];
  isDeleted?: boolean;
  customData?: Record<string, any>;
}

/** Which segment of an element: a line's points `seg` and `seg + 1`, or a box's or diamond's edge `seg`. */
export type SegRef = { el: string; seg: number };

/**
 * Where a point is, by what it is on: saved with a dimension, so it follows
 * the element when it moves or changes. A "free" point stays where it is.
 */
export type Anchor =
  | { kind: "free"; point: Point }
  | { kind: "vertex"; el: string; index: number } // a line's point
  | { kind: "corner"; el: string; index: number } // a box's or diamond's corner
  | { kind: "mid"; el: string; seg: number }
  | { kind: "cen"; el: string }
  | { kind: "quad"; el: string; index: number }
  | { kind: "on"; el: string; seg: number; t: number } // along a segment, 0 to 1
  | { kind: "int"; a: SegRef; b: SegRef }; // where two segments' lines cross

export interface Snap {
  point: Point;
  kind: SnapKind;
  /** What the point is on, so a dimension can follow it. */
  anchor?: Anchor;
}

export interface SnapQuery {
  /** Screen pixels to scene: the search radius is `radius / zoom`. */
  zoom: number;
  radius?: number;
  kinds: ReadonlySet<SnapKind>;
  /** Points that are moving: a whole element (index null), or some of a line's points. */
  exclude?: { elementId: string; indices: readonly number[] | null }[];
  /** The point drawn from, for a perpendicular. */
  from?: Point | null;
  /** Snap to the extra lines too (setExtraSnaps): yes unless false. */
  extra?: boolean;
}

type Segment = [Point, Point, SegRef];

const rotate = (p: Point, c: Point, a: number): Point => {
  if (!a) return p;
  const cos = Math.cos(a), sin = Math.sin(a);
  return { x: c.x + (p.x - c.x) * cos - (p.y - c.y) * sin, y: c.y + (p.x - c.x) * sin + (p.y - c.y) * cos };
};
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const lerp = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** The scene coordinates of a line's or arrow's points, rotated as drawn. */
export function linePoints(el: SnapElement): Point[] {
  const pts = (el.points ?? []).map(([px, py]) => ({ x: el.x + px, y: el.y + py }));
  if (!el.angle || !pts.length) return pts;
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const c = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
  return pts.map((p) => rotate(p, c, el.angle));
}

export const LINEAR = new Set(["line", "arrow"]);
const BOXES = new Set(["rectangle", "image", "frame", "embeddable", "iframe"]);

/** Ymdraw's own annotations (dimensions) aren't snapped to, and aren't nodes. */
export const isAnnotation = (el: SnapElement) => Boolean(el.customData?.ymdraw);

/**
 * An element's drawn geometry: its vertices (a line's points, a box's or
 * diamond's corners), its segments, and for boxes, diamonds and ellipses the
 * centre (and an ellipse's quadrants). Snaps, anchors and nodes all read it.
 */
export function geometryOf(el: SnapElement): { kind: "line" | "polygon" | "ellipse" | "other"; vertices: Point[]; segs: [Point, Point][]; cen?: Point; quads?: Point[] } {
  if (LINEAR.has(el.type)) {
    const v = linePoints(el);
    const segs: [Point, Point][] = [];
    for (let i = 0; i + 1 < v.length; i++) segs.push([v[i], v[i + 1]]);
    return { kind: "line", vertices: v, segs };
  }
  const c = { x: el.x + el.width / 2, y: el.y + el.height / 2 };
  const at = (x: number, y: number) => rotate({ x, y }, c, el.angle);
  const { x, y, width: w, height: h } = el;
  if (BOXES.has(el.type) || el.type === "diamond") {
    const v = BOXES.has(el.type)
      ? [at(x, y), at(x + w, y), at(x + w, y + h), at(x, y + h)]
      : [at(x + w / 2, y), at(x + w, y + h / 2), at(x + w / 2, y + h), at(x, y + h / 2)];
    return { kind: "polygon", vertices: v, segs: v.map((q, i) => [q, v[(i + 1) % 4]] as [Point, Point]), cen: c };
  }
  if (el.type === "ellipse") {
    return { kind: "ellipse", vertices: [], segs: [], cen: c, quads: [at(x + w / 2, y), at(x + w, y + h / 2), at(x + w / 2, y + h), at(x, y + h / 2)] };
  }
  return { kind: "other", vertices: [], segs: [] };
}

/** An element's snap points and segments, without the points that are moving. */
function featuresOf(el: SnapElement, skip: readonly number[] | null) {
  const pts: { point: Point; kind: SnapKind; anchor: Anchor }[] = [];
  const segs: Segment[] = [];
  const g = geometryOf(el);
  const moving = new Set(g.kind === "line" ? skip ?? [] : []);
  g.vertices.forEach((q, i) => {
    if (!moving.has(i)) pts.push({ point: q, kind: "end", anchor: g.kind === "line" ? { kind: "vertex", el: el.id, index: i } : { kind: "corner", el: el.id, index: i } });
  });
  g.segs.forEach(([a, b], i) => {
    const j = g.kind === "line" ? i + 1 : (i + 1) % g.vertices.length;
    if (moving.has(i) || moving.has(j)) return;
    segs.push([a, b, { el: el.id, seg: i }]);
    pts.push({ point: mid(a, b), kind: "mid", anchor: { kind: "mid", el: el.id, seg: i } });
  });
  if (g.cen) pts.push({ point: g.cen, kind: "cen", anchor: { kind: "cen", el: el.id } });
  g.quads?.forEach((q, i) => pts.push({ point: q, kind: "quad", anchor: { kind: "quad", el: el.id, index: i } }));
  return { pts, segs };
}

/** An element's own snap points (ends and corners, midpoints, centre, quadrants), where it is now. */
export function keyPoints(el: SnapElement): { point: Point; kind: SnapKind }[] {
  if (el.isDeleted || isAnnotation(el)) return [];
  return featuresOf(el, null).pts.map(({ point, kind }) => ({ point, kind }));
}

/** Where the lines through two segments cross (not only within them), or null when parallel. */
export function lineIntersection(a: Point, b: Point, c: Point, d: Point): Point | null {
  const r = { x: b.x - a.x, y: b.y - a.y }, s = { x: d.x - c.x, y: d.y - c.y };
  const den = r.x * s.y - r.y * s.x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c.x - a.x) * s.y - (c.y - a.y) * s.x) / den;
  return { x: a.x + t * r.x, y: a.y + t * r.y };
}

/** Where an anchor is now, given the elements by id; null when its element is gone or has changed shape. */
export function resolveAnchor(anchor: Anchor, byId: (id: string) => SnapElement | undefined): Point | null {
  if (anchor.kind === "free") return anchor.point;
  const segOf = (r: SegRef): [Point, Point] | null => {
    const el = byId(r.el);
    if (!el || el.isDeleted) return null;
    return geometryOf(el).segs[r.seg] ?? null;
  };
  if (anchor.kind === "int") {
    const s = segOf(anchor.a), t = segOf(anchor.b);
    return s && t ? lineIntersection(s[0], s[1], t[0], t[1]) : null;
  }
  const el = byId(anchor.el);
  if (!el || el.isDeleted) return null;
  const g = geometryOf(el);
  switch (anchor.kind) {
    case "vertex":
    case "corner":
      return g.vertices[anchor.index] ?? null;
    case "mid": {
      const s = g.segs[anchor.seg];
      return s ? mid(s[0], s[1]) : null;
    }
    case "cen":
      return g.cen ?? null;
    case "quad":
      return g.quads?.[anchor.index] ?? null;
    case "on": {
      const s = g.segs[anchor.seg];
      return s ? lerp(s[0], s[1], anchor.t) : null;
    }
  }
}

/** The elements an anchor depends on. */
export function anchorElements(anchor: Anchor): string[] {
  if (anchor.kind === "free") return [];
  if (anchor.kind === "int") return [anchor.a.el, anchor.b.el];
  return [anchor.el];
}

/** Where two segments cross, or null. */
export function intersect(a: Point, b: Point, c: Point, d: Point): Point | null {
  const r = { x: b.x - a.x, y: b.y - a.y }, s = { x: d.x - c.x, y: d.y - c.y };
  const den = r.x * s.y - r.y * s.x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c.x - a.x) * s.y - (c.y - a.y) * s.x) / den;
  const u = ((c.x - a.x) * r.y - (c.y - a.y) * r.x) / den;
  const eps = 1e-9;
  return t >= -eps && t <= 1 + eps && u >= -eps && u <= 1 + eps ? { x: a.x + t * r.x, y: a.y + t * r.y } : null;
}

/** The closest point on a segment, and where along it (0 to 1, unclamped as `t`). */
export function closestOnSegment(p: Point, a: Point, b: Point): { point: Point; t: number } {
  const d = { x: b.x - a.x, y: b.y - a.y };
  const len2 = d.x * d.x + d.y * d.y;
  const t = len2 ? ((p.x - a.x) * d.x + (p.y - a.y) * d.y) / len2 : 0;
  const k = Math.max(0, Math.min(1, t));
  return { point: { x: a.x + k * d.x, y: a.y + k * d.y }, t };
}

const near = (el: SnapElement, p: Point, r: number) => {
  // A cheap reject on the element's box, grown by its rotation and the radius.
  const span = Math.hypot(el.width, el.height) / 2 + r;
  const pts = LINEAR.has(el.type) ? linePoints(el) : null;
  if (pts && pts.length) {
    const xs = pts.map((q) => q.x), ys = pts.map((q) => q.y);
    return p.x >= Math.min(...xs) - r && p.x <= Math.max(...xs) + r && p.y >= Math.min(...ys) - r && p.y <= Math.max(...ys) + r;
  }
  return dist(p, { x: el.x + el.width / 2, y: el.y + el.height / 2 }) <= span;
};

/**
 * Lines that aren't elements but are snapped to: a PDF sheet under the drawing
 * (underlay.ts SheetSnaps). Its points are fixed, so snaps to them are "free"
 * anchors. One at a time, set by the editor.
 */
export interface ExtraSnaps {
  /** 'groups[i]': which line segs[i] is part of (pieces of one curve don't intersect each other). */
  near(p: Point, r: number): { segs: [Point, Point][]; groups: number[]; points: { point: Point; kind: SnapKind }[] };
}
let extra: ExtraSnaps | null = null;
export function setExtraSnaps(source: ExtraSnaps | null) {
  extra = source;
}
/** Marks a segment that isn't an element's. */
const EXTRA = "\u0000extra";

/**
 * The segments of the other geometry (and of the sheet under the drawing)
 * that come within 'r' of the segment a–b: what a whole edge, dragged, may
 * line up with.
 */
export function segmentsAlong(a: Point, b: Point, r: number, elements: readonly SnapElement[]): [Point, Point][] {
  const c = mid(a, b), reach = dist(a, b) / 2 + r;
  const out: [Point, Point][] = [];
  if (extra) out.push(...extra.near(c, reach).segs);
  for (const el of elements) {
    if (el.isDeleted || isAnnotation(el) || !near(el, c, reach)) continue;
    for (const s of geometryOf(el).segs) out.push([s[0], s[1]]);
  }
  return out;
}

/** The best snap within the radius of 'p', or null. */
export function findSnap(p: Point, elements: readonly SnapElement[], q: SnapQuery): Snap | null {
  const r = (q.radius ?? 12) / q.zoom;
  const cands: Snap[] = [];
  const segs: Segment[] = [];
  if (extra && q.extra !== false) {
    const near = extra.near(p, r);
    for (const c of near.points) if (q.kinds.has(c.kind)) cands.push({ point: c.point, kind: c.kind, anchor: { kind: "free", point: c.point } });
    near.segs.forEach((s, i) => segs.push([s[0], s[1], { el: EXTRA, seg: near.groups[i] }]));
  }
  const free = (s: Segment, point: Point): Anchor | null => (s[2].el === EXTRA ? { kind: "free", point } : null);
  for (const el of elements) {
    if (el.isDeleted || isAnnotation(el) || !near(el, p, r)) continue;
    const ex = q.exclude?.find((e) => e.elementId === el.id);
    if (ex && ex.indices === null) continue;
    const f = featuresOf(el, ex?.indices ?? null);
    for (const c of f.pts) if (q.kinds.has(c.kind) && dist(c.point, p) <= r) cands.push(c);
    for (const s of f.segs) if (dist(closestOnSegment(p, s[0], s[1]).point, p) <= r) segs.push(s);
  }
  if (q.kinds.has("int")) {
    for (let i = 0; i < segs.length; i++)
      for (let j = i + 1; j < segs.length; j++) {
        const a = segs[i][2], b = segs[j][2];
        if (a.el === b.el && (a.el === EXTRA ? a.seg === b.seg : Math.abs(a.seg - b.seg) <= 1)) continue; // a line's own corner
        const x = intersect(segs[i][0], segs[i][1], segs[j][0], segs[j][1]);
        if (x && dist(x, p) <= r) cands.push({ point: x, kind: "int", anchor: free(segs[i], x) ?? free(segs[j], x) ?? { kind: "int", a: segs[i][2], b: segs[j][2] } });
      }
  }
  if (q.kinds.has("per") && q.from) {
    for (const s of segs) {
      const foot = closestOnSegment(q.from, s[0], s[1]);
      if (foot.t > 0 && foot.t < 1 && dist(foot.point, p) <= r && dist(foot.point, q.from) > 1e-6)
        cands.push({ point: foot.point, kind: "per", anchor: free(s, foot.point) ?? { kind: "on", ...s[2], t: foot.t } });
    }
  }
  if (q.kinds.has("nea")) {
    for (const s of segs) {
      const c = closestOnSegment(p, s[0], s[1]);
      cands.push({ point: c.point, kind: "nea", anchor: free(s, c.point) ?? { kind: "on", ...s[2], t: Math.max(0, Math.min(1, c.t)) } });
    }
  }
  let best: Snap | null = null, bestScore = Infinity;
  for (const c of cands) {
    const score = dist(c.point, p) / r + PRIORITY[c.kind] * 0.25;
    if (score < bestScore) (best = c), (bestScore = score);
  }
  return best;
}
