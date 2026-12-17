/**
 * Trim, as in CAD: one element is the cutter; clicking another element where
 * it crosses the cutter removes the piece under the pointer (the waste),
 * between the nearest cuts on either side (or the element's end).
 *
 * Pure geometry on polylines, tested without the editor: trimElements.ts turns
 * the result into Excalidraw elements. Lines, arrows, boxes and diamonds can be
 * trimmed (a box or diamond becomes an open line); any of those, or an ellipse,
 * can cut.
 */
import { closestOnSegment, geometryOf, intersect, LINEAR, linePoints, type Point, type SnapElement } from "./snap";

export interface Poly {
  pts: Point[];
  closed: boolean;
}

const EPS = 1e-6;
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** An element as a polyline, or null when it can't be trimmed (ellipse, text, freehand). */
export function polyOf(el: SnapElement & { polygon?: boolean }): Poly | null {
  if (LINEAR.has(el.type)) {
    const pts = linePoints(el);
    if (pts.length < 2) return null;
    const loop = pts.length > 3 && dist(pts[0], pts[pts.length - 1]) < EPS;
    if (loop || (el.polygon && pts.length > 2)) return { pts: loop ? pts.slice(0, -1) : pts, closed: true };
    return { pts, closed: false };
  }
  const g = geometryOf(el);
  return g.kind === "polygon" ? { pts: g.vertices, closed: true } : null;
}

function segments(p: Poly): [Point, Point][] {
  const s: [Point, Point][] = [];
  for (let i = 0; i + 1 < p.pts.length; i++) s.push([p.pts[i], p.pts[i + 1]]);
  if (p.closed) s.push([p.pts[p.pts.length - 1], p.pts[0]]);
  return s;
}

/** Distance along the polyline to each vertex; the last entry is the whole length. */
export function cumulative(p: Poly): number[] {
  const out = [0];
  for (const [a, b] of segments(p)) out.push(out[out.length - 1] + dist(a, b));
  return out;
}

/** The distance along the polyline of the point on it closest to 'q'. */
export function paramAt(p: Poly, q: Point): number {
  const cum = cumulative(p);
  let best = 0, bestD = Infinity;
  segments(p).forEach(([a, b], i) => {
    const c = closestOnSegment(q, a, b);
    const d = dist(c.point, q);
    if (d < bestD) (bestD = d), (best = cum[i] + Math.max(0, Math.min(1, c.t)) * dist(a, b));
  });
  return best;
}

export function pointAt(p: Poly, s: number): Point {
  const cum = cumulative(p);
  const segs = segments(p);
  for (let i = 0; i < segs.length; i++)
    if (s <= cum[i + 1] + EPS || i === segs.length - 1) {
      const len = cum[i + 1] - cum[i];
      const t = len ? Math.max(0, Math.min(1, (s - cum[i]) / len)) : 0;
      const [a, b] = segs[i];
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
  return p.pts[0];
}

/** Where a segment crosses an ellipse (the element's outline): 0, 1 or 2 points. */
function segmentEllipse(a: Point, b: Point, el: SnapElement): Point[] {
  const c = { x: el.x + el.width / 2, y: el.y + el.height / 2 };
  const rx = el.width / 2, ry = el.height / 2;
  if (rx < EPS || ry < EPS) return [];
  const cos = Math.cos(-el.angle), sin = Math.sin(-el.angle);
  const local = (p: Point) => ({ x: ((p.x - c.x) * cos - (p.y - c.y) * sin) / rx, y: ((p.x - c.x) * sin + (p.y - c.y) * cos) / ry });
  const p = local(a), q = local(b);
  const d = { x: q.x - p.x, y: q.y - p.y };
  const A = d.x * d.x + d.y * d.y, B = 2 * (p.x * d.x + p.y * d.y), C = p.x * p.x + p.y * p.y - 1;
  const disc = B * B - 4 * A * C;
  if (A < EPS * EPS || disc < 0) return [];
  const r = Math.sqrt(disc);
  return [(-B - r) / (2 * A), (-B + r) / (2 * A)]
    .filter((t, i, all) => t >= -1e-9 && t <= 1 + 1e-9 && (i === 0 || Math.abs(t - all[0]) > 1e-9))
    .map((t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }));
}

/** Where the cutter crosses the polyline, as distances along it, sorted, without its own ends (open) or repeats. */
export function cutsOf(p: Poly, cutter: SnapElement & { polygon?: boolean }): number[] {
  const cum = cumulative(p);
  const total = cum[cum.length - 1];
  const cp = polyOf(cutter);
  const cutterSegs = cp ? segments(cp) : [];
  const out: number[] = [];
  segments(p).forEach(([a, b], i) => {
    const hits = cutter.type === "ellipse" ? segmentEllipse(a, b, cutter) : (cutterSegs.map(([c, d]) => intersect(a, b, c, d)).filter(Boolean) as Point[]);
    for (const h of hits) out.push(cum[i] + dist(a, h));
  });
  out.sort((x, y) => x - y);
  const unique: number[] = [];
  for (const s of out) {
    if (!p.closed && (s < EPS || s > total - EPS)) continue;
    if (p.closed && s > total - EPS) continue; // the same as 0 on a loop
    if (!unique.length || s - unique[unique.length - 1] > EPS) unique.push(s);
  }
  if (p.closed && unique.length > 1 && unique[0] < EPS && total - unique[unique.length - 1] < EPS) unique.pop();
  return unique;
}

/** What a trim at 'click' does: the waste interval, and the pieces kept. Distances along the polyline; on a loop an interval may wrap (end < start). */
export interface TrimPlan {
  waste: [number, number];
  keep: [number, number][];
}

export function planTrim(p: Poly, cuts: readonly number[], click: number): TrimPlan | null {
  const cum = cumulative(p);
  const total = cum[cum.length - 1];
  if (!cuts.length) return null;
  if (!p.closed) {
    const lo = [...cuts].reverse().find((c) => c < click) ?? 0;
    const hi = cuts.find((c) => c > click) ?? total;
    const keep: [number, number][] = [];
    if (lo > EPS) keep.push([0, lo]);
    if (hi < total - EPS) keep.push([hi, total]);
    return { waste: [lo, hi], keep };
  }
  if (cuts.length < 2) return null; // a loop needs two cuts to lose a piece
  const lo = [...cuts].reverse().find((c) => c <= click) ?? cuts[cuts.length - 1];
  const hi = cuts.find((c) => c > click) ?? cuts[0];
  return { waste: [lo, hi], keep: [[hi, lo]] };
}

/**
 * The points of the polyline from distance s0 to s1 (wrapping on a loop when
 * s1 < s0), with which of its own vertices each kept vertex was: original
 * index → index in the piece.
 */
export function extract(p: Poly, s0: number, s1: number): { pts: Point[]; vertices: Map<number, number> } {
  const cum = cumulative(p);
  const total = cum[cum.length - 1];
  const n = p.pts.length;
  const pts: Point[] = [pointAt(p, s0)];
  const vertices = new Map<number, number>();
  const end = s1 < s0 ? s1 + total : s1;
  // Vertices strictly inside, in order; on a loop, a second time round.
  const marks: { s: number; i: number }[] = [];
  for (let i = 0; i < n; i++) marks.push({ s: cum[i], i });
  if (p.closed) for (let i = 0; i < n; i++) marks.push({ s: cum[i] + total, i });
  for (const m of marks) {
    if (Math.abs(m.s - s0) < EPS) vertices.set(m.i, 0); // the cut is on a vertex
    else if (m.s > s0 && m.s < end - EPS) {
      vertices.set(m.i, pts.length);
      pts.push(p.pts[m.i]);
    } else if (Math.abs(m.s - end) < EPS) vertices.set(m.i, pts.length);
  }
  const last = pointAt(p, s1 < s0 ? s1 : end);
  if (dist(last, pts[pts.length - 1]) > EPS || pts.length === 1) pts.push(last);
  return { pts, vertices };
}

/** The waste's points, for the preview. */
export function wastePoints(p: Poly, plan: TrimPlan): Point[] {
  return extract(p, plan.waste[0], plan.waste[1]).pts;
}

/** The element nearest 'q' within 'r' (scene), by its outline, or null. */
export function pickElement<T extends SnapElement>(q: Point, elements: readonly T[], r: number, skip?: (el: T) => boolean): T | null {
  let best: T | null = null, bestD = r;
  for (const el of elements) {
    if (el.isDeleted || skip?.(el)) continue;
    let d = Infinity;
    if (el.type === "ellipse") {
      const c = { x: el.x + el.width / 2, y: el.y + el.height / 2 };
      const pts = Array.from({ length: 73 }, (_, i) => {
        const t = (i / 72) * 2 * Math.PI;
        const x = (el.width / 2) * Math.cos(t), y = (el.height / 2) * Math.sin(t);
        const cos = Math.cos(el.angle), sin = Math.sin(el.angle);
        return { x: c.x + x * cos - y * sin, y: c.y + x * sin + y * cos };
      });
      for (let i = 0; i + 1 < pts.length; i++) d = Math.min(d, dist(closestOnSegment(q, pts[i], pts[i + 1]).point, q));
    } else {
      const p = polyOf(el);
      if (!p) continue;
      for (const [a, b] of segments(p)) d = Math.min(d, dist(closestOnSegment(q, a, b).point, q));
    }
    if (d <= bestD) (bestD = d), (best = el);
  }
  return best;
}
