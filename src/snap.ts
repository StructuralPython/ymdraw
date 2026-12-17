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

export interface Snap {
  point: Point;
  kind: SnapKind;
  /** The vertex snapped to, for a dimension that follows it. */
  ref?: { elementId: string; index: number };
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
}

type Segment = [Point, Point, { elementId: string; i: number; j: number } | null];

const rotate = (p: Point, c: Point, a: number): Point => {
  if (!a) return p;
  const cos = Math.cos(a), sin = Math.sin(a);
  return { x: c.x + (p.x - c.x) * cos - (p.y - c.y) * sin, y: c.y + (p.x - c.x) * sin + (p.y - c.y) * cos };
};
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** The scene coordinates of a line's or arrow's points, rotated as drawn. */
export function linePoints(el: SnapElement): Point[] {
  const pts = (el.points ?? []).map(([px, py]) => ({ x: el.x + px, y: el.y + py }));
  if (!el.angle || !pts.length) return pts;
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const c = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
  return pts.map((p) => rotate(p, c, el.angle));
}

const LINEAR = new Set(["line", "arrow"]);
const BOXES = new Set(["rectangle", "image", "frame", "embeddable", "iframe"]);

/** Ymdraw's own annotations (dimensions) aren't snapped to. */
const isAnnotation = (el: SnapElement) => Boolean(el.customData?.ymdraw);

/** An element's snap points and segments, without the points that are moving. */
function featuresOf(el: SnapElement, skip: readonly number[] | null) {
  const pts: { point: Point; kind: SnapKind; ref?: Snap["ref"] }[] = [];
  const segs: Segment[] = [];
  if (LINEAR.has(el.type)) {
    const p = linePoints(el);
    const moving = new Set(skip ?? []);
    p.forEach((q, i) => {
      if (!moving.has(i)) pts.push({ point: q, kind: "end", ref: { elementId: el.id, index: i } });
    });
    for (let i = 0; i + 1 < p.length; i++) {
      if (moving.has(i) || moving.has(i + 1)) continue;
      segs.push([p[i], p[i + 1], { elementId: el.id, i, j: i + 1 }]);
      pts.push({ point: mid(p[i], p[i + 1]), kind: "mid" });
    }
    return { pts, segs };
  }
  const c = { x: el.x + el.width / 2, y: el.y + el.height / 2 };
  const at = (x: number, y: number) => rotate({ x, y }, c, el.angle);
  const { x, y, width: w, height: h } = el;
  if (BOXES.has(el.type)) {
    const corners = [at(x, y), at(x + w, y), at(x + w, y + h), at(x, y + h)];
    corners.forEach((q) => pts.push({ point: q, kind: "end" }));
    corners.forEach((q, i) => {
      const r = corners[(i + 1) % 4];
      segs.push([q, r, null]);
      pts.push({ point: mid(q, r), kind: "mid" });
    });
    pts.push({ point: c, kind: "cen" });
  } else if (el.type === "diamond") {
    const v = [at(x + w / 2, y), at(x + w, y + h / 2), at(x + w / 2, y + h), at(x, y + h / 2)];
    v.forEach((q) => pts.push({ point: q, kind: "end" }));
    v.forEach((q, i) => {
      const r = v[(i + 1) % 4];
      segs.push([q, r, null]);
      pts.push({ point: mid(q, r), kind: "mid" });
    });
    pts.push({ point: c, kind: "cen" });
  } else if (el.type === "ellipse") {
    pts.push({ point: c, kind: "cen" });
    [at(x + w / 2, y), at(x + w, y + h / 2), at(x + w / 2, y + h), at(x, y + h / 2)].forEach((q) => pts.push({ point: q, kind: "quad" }));
  }
  return { pts, segs };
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

/** The best snap within the radius of 'p', or null. */
export function findSnap(p: Point, elements: readonly SnapElement[], q: SnapQuery): Snap | null {
  const r = (q.radius ?? 12) / q.zoom;
  const cands: Snap[] = [];
  const segs: Segment[] = [];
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
        const x = intersect(segs[i][0], segs[i][1], segs[j][0], segs[j][1]);
        if (x && dist(x, p) <= r) cands.push({ point: x, kind: "int" });
      }
  }
  if (q.kinds.has("per") && q.from) {
    for (const s of segs) {
      const foot = closestOnSegment(q.from, s[0], s[1]);
      if (foot.t > 0 && foot.t < 1 && dist(foot.point, p) <= r && dist(foot.point, q.from) > 1e-6) cands.push({ point: foot.point, kind: "per" });
    }
  }
  if (q.kinds.has("nea")) {
    for (const s of segs) cands.push({ point: closestOnSegment(p, s[0], s[1]).point, kind: "nea" });
  }
  let best: Snap | null = null, bestScore = Infinity;
  for (const c of cands) {
    const score = dist(c.point, p) / r + PRIORITY[c.kind] * 0.25;
    if (score < bestScore) (best = c), (bestScore = score);
  }
  return best;
}
