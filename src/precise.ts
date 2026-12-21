/**
 * Drafting with precision: pure, so it is tested without the editor.
 *
 *   Shift while dragging: orthogonal (straight across or straight up).
 *   Moving the selection: grabbed at one of its own points (a base point),
 *     that point lands on what the pointer snaps to, so a joist's end goes
 *     exactly onto a beam. Grabbed anywhere else, each of its own points
 *     (corners, ends, midpoints, centre, quadrants) looks for a point of the
 *     other geometry near it, and the nearest pair snaps together (alignSnap):
 *     a rectangle's corner onto another's corner, or onto its centre.
 *   Resizing by a handle: the dragged edge's corners and midpoint (or the
 *     dragged corner) move as the pointer does, along the handle's axes only,
 *     and the nearest of them snaps to a point of the other geometry
 *     (resizeSnap): a rectangle's bottom edge onto its neighbour's corner,
 *     for exactly the same height. With Intersection or Nearest on, the
 *     dragged edge also lines up with a line parallel to it that it
 *     overlaps (a guide line), when no point is in reach.
 *   Ctrl click with a drawing tool: a box asks for the size (shapeFromSize).
 *
 * (Alt, held: no snapping. Ctrl drag: a copy. See DrawingApp.)
 */
import { findSnap, keyPoints, segmentsAlong, type Point, type Snap, type SnapElement, type SnapKind } from "./snap";
import { parseLength, sceneLength, type DrawingScale } from "./scale";

/** The point straight across or straight up from 'from', whichever is nearer to 'p'. */
export function ortho(p: Point, from: Point): Point {
  return Math.abs(p.x - from.x) >= Math.abs(p.y - from.y) ? { x: p.x, y: from.y } : { x: from.x, y: p.y };
}

// A base point is one of the selection's points; grabbed elsewhere (on an outline, say), its points align instead.
const OWN: ReadonlySet<SnapKind> = new Set<SnapKind>(["end", "mid", "cen", "quad"]);

/**
 * Where the pointer should be for a move to land exactly: the base point
 * (the grabbed point, snapped to the moving elements' own points) goes onto
 * the target (the pointer, snapped to everything else). Null: no snap, the
 * pointer as it is.
 */
export function moveSnap(
  origin: Point,
  pointer: Point,
  elements: readonly SnapElement[],
  moving: ReadonlySet<string>,
  q: { zoom: number; kinds: ReadonlySet<SnapKind> },
  /** The base found already (the elements have moved since): kept. */
  knownBase: Point | null = null,
): { pointer: Point; target: Snap; base: Point } | null {
  const others = elements.filter((e) => !moving.has(e.id));
  const target = findSnap(pointer, others, { zoom: q.zoom, kinds: q.kinds });
  if (!target) return null;
  const base = knownBase ?? baseOf(origin, elements, moving, q.zoom);
  return { pointer: { x: origin.x + target.point.x - base.x, y: origin.y + target.point.y - base.y }, target, base };
}

/** The moving elements' own point nearest the grab (else the grab itself). Ask before they move. */
export function baseOf(origin: Point, elements: readonly SnapElement[], moving: ReadonlySet<string>, zoom: number): Point {
  return ownBase(origin, elements, moving, zoom) ?? origin;
}

/** The moving elements' own point at the grab, or null when the grab isn't at one of them. */
export function ownBase(origin: Point, elements: readonly SnapElement[], moving: ReadonlySet<string>, zoom: number): Point | null {
  const own = elements.filter((e) => moving.has(e.id));
  return findSnap(origin, own, { zoom, kinds: OWN, extra: false })?.point ?? null;
}

/** Point-to-point snaps for a moving selection's own points ('per' needs a 'from'; 'nea' would catch any edge). */
const ALIGN: readonly SnapKind[] = ["end", "mid", "cen", "quad", "int"];
/** More own points than this (a big selection): only its first ones are tried, so a drag stays quick. */
export const MAX_OWN_POINTS = 400;

/** The moving elements' own snap points, before they move. */
export function ownPoints(elements: readonly SnapElement[], moving: ReadonlySet<string>): Point[] {
  const out: Point[] = [];
  for (const e of elements) if (moving.has(e.id)) for (const k of keyPoints(e)) if (out.length < MAX_OWN_POINTS) out.push(k.point);
  return out;
}

/**
 * Snapping a selection moved by hand: each of its own points ('own', where they
 * were when the move started), moved as the pointer has moved, looks for a point
 * of the other geometry within the snap radius; the nearest pair snaps together.
 * Returns where the pointer should be for that, the target, and which own point
 * it is; null when no own point is near anything.
 */
export function alignSnap(
  origin: Point,
  pointer: Point,
  own: readonly Point[],
  elements: readonly SnapElement[],
  moving: ReadonlySet<string>,
  q: { zoom: number; kinds: ReadonlySet<SnapKind>; radius?: number },
): { pointer: Point; target: Snap; own: Point } | null {
  const kinds = new Set(ALIGN.filter((k) => q.kinds.has(k)));
  if (!kinds.size || !own.length) return null;
  const others = elements.filter((e) => !moving.has(e.id));
  const dx = pointer.x - origin.x, dy = pointer.y - origin.y;
  let best: { pointer: Point; target: Snap; own: Point } | null = null;
  let bestD = Infinity;
  for (const p of own) {
    const at = { x: p.x + dx, y: p.y + dy };
    const t = findSnap(at, others, { zoom: q.zoom, kinds, radius: q.radius });
    if (!t) continue;
    const d = Math.hypot(t.point.x - at.x, t.point.y - at.y);
    if (d < bestD - 1e-9) {
      bestD = d;
      best = { pointer: { x: origin.x + t.point.x - p.x, y: origin.y + t.point.y - p.y }, target: t, own: p };
    }
  }
  return best;
}

/** A box's resize handle: the sides it drags ("s", "se", ...). */
export type Handle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";
export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * The handle a resize that started at 'origin' drags: the box's sides within
 * 'reach' screen px of it (Excalidraw draws its handles just outside the box).
 * Null: not near a side.
 */
export function handleAt(origin: Point, box: Box, zoom: number, reach = 24): Handle | null {
  const r = reach / zoom;
  const inX = origin.x > box.minX - r && origin.x < box.maxX + r;
  const inY = origin.y > box.minY - r && origin.y < box.maxY + r;
  if (!inX || !inY) return null;
  const near = (a: number, b: number) => Math.abs(a - b) <= r;
  // A thin box has both sides in reach: the nearer one.
  const pick = (a: number, lo: number, hi: number, l: string, h: string) =>
    near(a, lo) || near(a, hi) ? (Math.abs(a - lo) <= Math.abs(a - hi) ? l : h) : "";
  const v = pick(origin.y, box.minY, box.maxY, "n", "s");
  const h = pick(origin.x, box.minX, box.maxX, "w", "e");
  return ((v + h) || null) as Handle | null;
}

/** The points a handle drags: a corner, or an edge's two corners and its midpoint. */
export function draggedPoints(box: Box, handle: Handle): Point[] {
  const y = handle.includes("n") ? box.minY : handle.includes("s") ? box.maxY : null;
  const x = handle.includes("w") ? box.minX : handle.includes("e") ? box.maxX : null;
  if (x !== null && y !== null) return [{ x, y }];
  const midX = (box.minX + box.maxX) / 2, midY = (box.minY + box.maxY) / 2;
  if (y !== null) return [{ x: box.minX, y }, { x: box.maxX, y }, { x: midX, y }];
  return [{ x: x!, y: box.minY }, { x: x!, y: box.maxY }, { x: x!, y: midY }];
}

/**
 * Snapping a resize: the dragged points (see draggedPoints), moved as the
 * pointer has moved along the handle's axes, look for a point of the other
 * geometry; the nearest pair snaps together. Returns where the pointer should
 * be for that, and the target; null: no snap. An edge handle moves along its
 * own axis only, so its edge lines up with the target (the same height, say)
 * even when the target is a little to the side.
 */
export function resizeSnap(
  origin: Point,
  pointer: Point,
  box: Box,
  handle: Handle,
  elements: readonly SnapElement[],
  resizing: ReadonlySet<string>,
  q: { zoom: number; kinds: ReadonlySet<SnapKind> },
): { pointer: Point; target: Snap } | null {
  const kinds = new Set(ALIGN.filter((k) => q.kinds.has(k)));
  if (!kinds.size) return null;
  const movesX = /[ew]/.test(handle), movesY = /[ns]/.test(handle);
  const dx = movesX ? pointer.x - origin.x : 0, dy = movesY ? pointer.y - origin.y : 0;
  const others = elements.filter((e) => !resizing.has(e.id));
  let best: { pointer: Point; target: Snap } | null = null;
  let bestD = Infinity;
  for (const p of draggedPoints(box, handle)) {
    const at = { x: p.x + dx, y: p.y + dy };
    const t = findSnap(at, others, { zoom: q.zoom, kinds });
    if (!t) continue;
    const d = Math.hypot(t.point.x - at.x, t.point.y - at.y);
    if (d < bestD - 1e-9) {
      bestD = d;
      best = {
        pointer: { x: movesX ? origin.x + t.point.x - p.x : pointer.x, y: movesY ? origin.y + t.point.y - p.y : pointer.y },
        target: t,
      };
    }
  }
  if (best || !(q.kinds.has("nea") || q.kinds.has("int"))) return best;
  return parallelSnap(origin, pointer, box, handle, dx, dy, others, q.zoom);
}

/** How far from square a line may be and still count as parallel to an edge (a slope). */
const PARALLEL = 1e-3;

/**
 * The dragged edge (or a corner's two edges) lined up with a line parallel to
 * it, within the snap radius, that overlaps it: each axis the handle moves
 * goes onto the nearest such line. Null: none in reach.
 */
function parallelSnap(
  origin: Point,
  pointer: Point,
  box: Box,
  handle: Handle,
  dx: number,
  dy: number,
  others: readonly SnapElement[],
  zoom: number,
): { pointer: Point; target: Snap } | null {
  const r = 12 / zoom;
  // The box as dragged so far.
  const moved = {
    minX: box.minX + (handle.includes("w") ? dx : 0),
    maxX: box.maxX + (handle.includes("e") ? dx : 0),
    minY: box.minY + (handle.includes("n") ? dy : 0),
    maxY: box.maxY + (handle.includes("s") ? dy : 0),
  };
  /** The nearest line along 'axis' at 'at' (the edge's x or y), over lo..hi: its x or y, and a point on it over the edge. */
  const along = (axis: "x" | "y", at: number, lo: number, hi: number) => {
    const other = axis === "y" ? "x" : "y";
    const a = { [other]: lo, [axis]: at } as unknown as Point, b = { [other]: hi, [axis]: at } as unknown as Point;
    let found: { at: number; point: Point } | null = null, bestD = r;
    for (const [p, q] of segmentsAlong(a, b, r, others)) {
      const run = Math.abs(q[other] - p[other]), rise = Math.abs(q[axis] - p[axis]);
      if (run < 1e-9 || rise > run * PARALLEL) continue;
      const v = (p[axis] + q[axis]) / 2, d = Math.abs(v - at);
      const oLo = Math.max(Math.min(p[other], q[other]), lo), oHi = Math.min(Math.max(p[other], q[other]), hi);
      if (d > bestD || oLo > oHi) continue;
      bestD = d;
      found = { at: v, point: { [other]: (oLo + oHi) / 2, [axis]: v } as unknown as Point };
    }
    return found;
  };
  const y = handle.includes("n") ? along("y", moved.minY, moved.minX, moved.maxX) : handle.includes("s") ? along("y", moved.maxY, moved.minX, moved.maxX) : null;
  const x = handle.includes("w") ? along("x", moved.minX, moved.minY, moved.maxY) : handle.includes("e") ? along("x", moved.maxX, moved.minY, moved.maxY) : null;
  if (!x && !y) return null;
  const edgeY = handle.includes("n") ? box.minY : box.maxY, edgeX = handle.includes("w") ? box.minX : box.maxX;
  const to = {
    x: x ? origin.x + x.at - edgeX : pointer.x,
    y: y ? origin.y + y.at - edgeY : pointer.y,
  };
  // The marker: on the line, over the edge (a corner: where the two lines would meet).
  const point = x && y ? { x: x.at, y: y.at } : (y ?? x)!.point;
  return { pointer: to, target: { point, kind: "nea", anchor: { kind: "free", point } } };
}

export type SizeTool = "line" | "rectangle" | "diamond" | "ellipse";

/** What the size box asks for, by tool. */
export const SIZE_FIELDS: Record<SizeTool | "circle", { key: string; label: string }[]> = {
  line: [
    { key: "length", label: "Length" },
    { key: "angle", label: "Angle (° counter-clockwise from →)" },
  ],
  rectangle: [
    { key: "width", label: "Width (negative: to the left)" },
    { key: "height", label: "Height (negative: down)" },
  ],
  diamond: [
    { key: "width", label: "Width (negative: to the left)" },
    { key: "height", label: "Height (negative: down)" },
  ],
  circle: [{ key: "diameter", label: "Diameter" }],
  ellipse: [
    { key: "a", label: "a (half the width)" },
    { key: "b", label: "b (half the height)" },
  ],
};

export type Shape =
  | { type: "line"; x: number; y: number; points: [number, number][] }
  | { type: "rectangle" | "diamond" | "ellipse"; x: number; y: number; width: number; height: number };

/**
 * The shape for the sizes typed, from the point clicked: a line or box starts
 * there; a circle or ellipse is centred there. Lengths are world lengths in
 * the drawing's units; y is up. A message says what is wrong instead.
 */
export function shapeFromSize(kind: SizeTool | "circle", at: Point, values: Record<string, string>, scale: DrawingScale): Shape | string {
  const len = (key: string, label: string, positive = false): number | string => {
    const mm = parseLength(values[key] ?? "", scale);
    if (mm === null) return `${label}: type a length, e.g. ${scale.unit === "ft-in" ? "12'-6\"" : scale.unit === "m" ? "4.2" : "450"}.`;
    if (positive ? mm <= 0 : mm === 0) return `${label} can't be ${positive ? "zero or less" : "zero"}.`;
    return sceneLength(mm, scale);
  };
  if (kind === "line") {
    const l = len("length", "Length", true);
    if (typeof l === "string") return l;
    const deg = Number((values.angle ?? "").trim() || "0");
    if (!Number.isFinite(deg)) return "Angle: type degrees, e.g. 30.";
    const a = (deg * Math.PI) / 180;
    const dx = l * Math.cos(a), dy = -l * Math.sin(a); // y up on paper, down in the scene
    return { type: "line", x: at.x, y: at.y, points: [[0, 0], [clean(dx), clean(dy)]] };
  }
  if (kind === "rectangle" || kind === "diamond") {
    const w = len("width", "Width"), h = len("height", "Height");
    if (typeof w === "string") return w;
    if (typeof h === "string") return h;
    return { type: kind, x: Math.min(at.x, at.x + w), y: Math.min(at.y, at.y - h), width: Math.abs(w), height: Math.abs(h) };
  }
  if (kind === "circle") {
    const d = len("diameter", "Diameter", true);
    if (typeof d === "string") return d;
    return { type: "ellipse", x: at.x - d / 2, y: at.y - d / 2, width: d, height: d };
  }
  const a = len("a", "a", true), b = len("b", "b", true);
  if (typeof a === "string") return a;
  if (typeof b === "string") return b;
  return { type: "ellipse", x: at.x - a, y: at.y - b, width: 2 * a, height: 2 * b };
}

/** Rounding noise (cos 90° is 6e-17) made 0. */
const clean = (v: number) => (Math.abs(v) < 1e-9 ? 0 : v);
