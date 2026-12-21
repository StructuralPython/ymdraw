/**
 * A linear dimension's geometry, from the two points it measures and the point
 * it is placed through. Aligned: along A→B. Linear: horizontal or vertical,
 * whichever the placing point says, as CAD's DIMLINEAR does.
 * Lengths here are scene pixels (paper): see scale.ts.
 */
import type { Point } from "./snap";
import { MM_PER_PX } from "./scale";

export type DimensionMode = "aligned" | "linear";

/** Paper sizes, in scene pixels. */
export const DIM = {
  gap: 1 / MM_PER_PX, // between the object and an extension line
  beyond: 1.5 / MM_PER_PX, // extension line past the dimension line
  textGap: 1 / MM_PER_PX, // dimension line to text
  arrowLength: 2.5 / MM_PER_PX, // an open arrowhead: the line and two barbs
  arrowWidth: 2 * (2.5 / MM_PER_PX) * Math.tan(Math.PI / 12), // 30° between the barbs (leaders)
  tick: 2.5 / MM_PER_PX, // a dimension's end: an architectural tick, 45° to the line, this long
  fontSize: 13,
};

export interface DimensionGeometry {
  /** Extension lines, from near the object to past the dimension line. */
  ext: [[Point, Point], [Point, Point]];
  /** The dimension line, between the arrowheads. */
  line: [Point, Point];
  /** The two ticks, each through an end of the dimension line: its two ends. */
  ticks: [[Point, Point], [Point, Point]];
  /** The measured length (scene px). */
  length: number;
  /** The text's centre and its angle (radians, kept readable: between -90° and 90°). */
  text: { at: Point; angle: number };
}

const add = (p: Point, v: Point, k = 1): Point => ({ x: p.x + v.x * k, y: p.y + v.y * k });
const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;

/** The direction a linear dimension measures in: x when C is above or below the span of A and B. */
export function linearDirection(a: Point, b: Point, c: Point): Point {
  const inX = c.x >= Math.min(a.x, b.x) && c.x <= Math.max(a.x, b.x);
  const inY = c.y >= Math.min(a.y, b.y) && c.y <= Math.max(a.y, b.y);
  if (inX && !inY) return { x: 1, y: 0 };
  if (inY && !inX) return { x: 0, y: 1 };
  // Outside both spans (or inside both): by the larger extent.
  return Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) ? { x: 1, y: 0 } : { x: 0, y: 1 };
}

/** The unit direction a dimension measures along (null when its points coincide, for aligned). */
export function dimensionDirection(a: Point, b: Point, mode: DimensionMode, axis?: "x" | "y", c?: Point): Point | null {
  if (mode === "linear") return axis ? (axis === "x" ? { x: 1, y: 0 } : { x: 0, y: 1 }) : linearDirection(a, b, c ?? a);
  const d = sub(b, a);
  const len = Math.hypot(d.x, d.y);
  return len < 1e-6 ? null : { x: d.x / len, y: d.y / len };
}

/** 'axis' fixes a linear dimension's direction (otherwise the placing point chooses it). */
export function dimensionGeometry(a: Point, b: Point, c: Point, mode: DimensionMode, axis?: "x" | "y"): DimensionGeometry | null {
  let u: Point;
  if (mode === "linear" && axis) {
    u = axis === "x" ? { x: 1, y: 0 } : { x: 0, y: 1 };
  } else if (mode === "aligned") {
    const d = sub(b, a);
    const len = Math.hypot(d.x, d.y);
    if (len < 1e-6) return null;
    u = { x: d.x / len, y: d.y / len };
  } else {
    u = linearDirection(a, b, c);
  }
  const n = { x: -u.y, y: u.x };
  // The dimension line passes through C, along u.
  const offA = dot(sub(c, a), n), offB = dot(sub(c, b), n);
  const pa = add(a, n, offA), pb = add(b, n, offB);
  const length = Math.abs(dot(sub(b, a), u));
  if (length < 1e-6) return null;
  const extOf = (p: Point, off: number): [Point, Point] => {
    const s = Math.sign(off) || 1;
    return Math.abs(off) <= DIM.gap ? [add(p, n, off), add(p, n, off + s * DIM.beyond)] : [add(p, n, s * DIM.gap), add(p, n, off + s * DIM.beyond)];
  };
  // Text above the line (on the side away from the measured points), upright.
  let angle = Math.atan2(u.y, u.x);
  if (angle > Math.PI / 2 + 1e-9) angle -= Math.PI;
  if (angle <= -Math.PI / 2 + 1e-9) angle += Math.PI;
  const up = { x: Math.sin(angle), y: -Math.cos(angle) }; // screen "up" for text at this angle
  const middle = { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 };
  const at = add(middle, up, DIM.textGap + DIM.fontSize * 0.62);
  // Ticks: "/" as the value reads, 45° anticlockwise from the line's reading direction.
  const r = { x: Math.cos(angle), y: Math.sin(angle) };
  const t = { x: (r.x + r.y) * Math.SQRT1_2, y: (r.y - r.x) * Math.SQRT1_2 };
  const tick = (p: Point): [Point, Point] => [add(p, t, -DIM.tick / 2), add(p, t, DIM.tick / 2)];
  const ticks: [[Point, Point], [Point, Point]] = [tick(pa), tick(pb)];
  return { ext: [extOf(a, offA), extOf(b, offB)], line: [pa, pb], ticks, length, text: { at, angle } };
}

/**
 * An arrowhead to draw again: solid (a closed, filled line, as before 0.7), given a fill,
 * or not this version's open 30° head (barb, tip, barb, DIM.arrowWidth across).
 */
export const isFilled = (el: { backgroundColor: string; points?: readonly (readonly number[])[]; polygon?: boolean }): boolean => {
  const pts = el.points;
  if (el.polygon || (el.backgroundColor !== "transparent" && el.backgroundColor !== "") || pts?.length !== 3) return true;
  return Math.abs(Math.hypot(pts[2][0] - pts[0][0], pts[2][1] - pts[0][1]) - DIM.arrowWidth) > 1e-3;
};

/** A dimension end to draw again: not this version's tick (two points, DIM.tick long, no fill), as an arrowhead from before. */
export const isTick = (el: { backgroundColor: string; points?: readonly (readonly number[])[]; polygon?: boolean }): boolean => {
  const pts = el.points;
  if (el.polygon || (el.backgroundColor !== "transparent" && el.backgroundColor !== "") || pts?.length !== 2) return false;
  return Math.abs(Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]) - DIM.tick) <= 1e-3;
};
