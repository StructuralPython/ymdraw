/**
 * A dimension's definition, as saved in its elements' customData: pure, so it
 * is tested without the editor. dimensionElements.ts turns it into elements.
 */
import { dimensionDirection, linearDirection, type DimensionMode } from "./dimension";
import type { Anchor, Point } from "./snap";

export interface DimensionData {
  kind: "dimension";
  v: 2;
  mode: DimensionMode;
  /** A linear dimension's direction. */
  axis?: "x" | "y";
  /** What the measured points are on. */
  anchors: { a: Anchor; b: Anchor };
  /** Where the points were when last built: used while an anchor's element is gone. */
  a: Point;
  b: Point;
  /** How far the dimension line is from A, across the direction measured (scene px, signed). */
  offset: number;
}

const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
export const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
export const normal = (u: Point): Point => ({ x: -u.y, y: u.x });
export { sub };

/** A new dimension from its two points (and their anchors) and the point it was placed through. */
export function newDimension(mode: DimensionMode, a: Point, b: Point, c: Point, anchors?: { a?: Anchor; b?: Anchor }): DimensionData | null {
  const axis = mode === "linear" ? (linearDirection(a, b, c).x === 1 ? "x" : "y") : undefined;
  const u = dimensionDirection(a, b, mode, axis);
  if (!u) return null;
  return {
    kind: "dimension",
    v: 2,
    mode,
    axis,
    anchors: { a: anchors?.a ?? { kind: "free", point: a }, b: anchors?.b ?? { kind: "free", point: b } },
    a,
    b,
    offset: dot(sub(c, a), normal(u)),
  };
}

/** A point on the dimension line. */
export function placing(d: DimensionData): Point | null {
  const u = dimensionDirection(d.a, d.b, d.mode, d.axis);
  if (!u) return null;
  const n = normal(u);
  return { x: d.a.x + n.x * d.offset, y: d.a.y + n.y * d.offset };
}

/** A dimension saved by the first prototype (fixed point c, refs): as version 2, or null. */
export function migrate(d: any): DimensionData | null {
  if (d?.kind !== "dimension") return null;
  if (d.v === 2) return d;
  const anchor = (r: any, p: Point): Anchor => (r?.elementId ? { kind: "vertex", el: r.elementId, index: r.index } : { kind: "free", point: p });
  return newDimension(d.mode ?? "aligned", d.a, d.b, d.c, { a: anchor(d.refs?.a, d.a), b: anchor(d.refs?.b, d.b) });
}
