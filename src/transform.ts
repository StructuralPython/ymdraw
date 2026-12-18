/**
 * Moving, rotating, mirroring and aligning a selection, as sectionproperties'
 * shapely geometry does it (Geometry.shift_section, rotate_section,
 * mirror_section, align_to and align_center), on Excalidraw elements.
 *
 * The user's terms are the drawing's: x across, y up, angles counter-clockwise
 * in degrees. Excalidraw's scene has y down, so this module turns them into
 * scene terms once (worldToScene) and works in the scene from there.
 *
 *   shift   (x, y)                          shift_section(x_offset, y_offset)
 *   rotate  angle, about "center" | point   rotate_section(angle, rot_point)
 *   mirror  axis "x" | "y", about "center" | point
 *                                           mirror_section(axis, mirror_point):
 *                                           axis "x" mirrors across the x axis
 *                                           (up becomes down)
 *   alignTo other | point, on, inner        align_to(other, on, inner)
 *   alignCenter other | point               align_center(align_to)
 *
 * "center" is the centre of the selection's bounding box, as there.
 */
import { geometryOf, linePoints, LINEAR, type Point, type SnapElement } from "./snap";

export type Op =
  | { kind: "shift"; dx: number; dy: number }
  | { kind: "rotate"; angle: number; about: Point }
  | { kind: "mirror"; axis: "x" | "y"; about: Point };

/** Scene bounds: x left to right, y top to bottom. */
export interface Extents {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export type Side = "left" | "right" | "bottom" | "top";

type El = SnapElement & { points?: readonly (readonly [number, number])[]; containerId?: string | null };

const TAU = Math.PI * 2;
const norm = (a: number) => ((a % TAU) + TAU) % TAU;

/** A point under an operation (scene). */
export function apply(op: Op, p: Point): Point {
  switch (op.kind) {
    case "shift":
      return { x: p.x + op.dx, y: p.y + op.dy };
    case "rotate": {
      const c = Math.cos(op.angle), s = Math.sin(op.angle);
      const x = p.x - op.about.x, y = p.y - op.about.y;
      return { x: op.about.x + x * c - y * s, y: op.about.y + x * s + y * c };
    }
    case "mirror":
      return op.axis === "x" ? { x: p.x, y: 2 * op.about.y - p.y } : { x: 2 * op.about.x - p.x, y: p.y };
  }
}

/**
 * An operation in the drawing's terms, for the scene: a shift with y up, a
 * counter-clockwise angle in degrees. ('scenePerUnit' converts a typed length.)
 */
export function worldToScene(
  op: { kind: "shift"; x: number; y: number } | { kind: "rotate"; degrees: number; about: Point } | { kind: "mirror"; axis: "x" | "y"; about: Point },
): Op {
  if (op.kind === "shift") return { kind: "shift", dx: op.x, dy: -op.y };
  // Counter-clockwise on paper (y up) is clockwise in the scene (y down): a negative scene angle.
  if (op.kind === "rotate") return { kind: "rotate", angle: (-op.degrees * Math.PI) / 180, about: op.about };
  return op;
}

/** An element's outline in the scene, for extents, centroids and previews: closed rings repeat their first point. */
export function outlineOf(el: El): { pts: Point[]; closed: boolean } {
  if (LINEAR.has(el.type) || (el.type === "freedraw" && el.points)) {
    const pts = el.type === "freedraw" ? linePoints({ ...el, type: "line" } as El) : linePoints(el);
    const closed = pts.length > 3 && Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) < 1e-6;
    return { pts, closed: closed || Boolean((el as any).polygon) };
  }
  if (el.type === "ellipse") {
    const c = { x: el.x + el.width / 2, y: el.y + el.height / 2 };
    const cos = Math.cos(el.angle), sin = Math.sin(el.angle);
    const pts = Array.from({ length: 65 }, (_, i) => {
      const t = (i / 64) * TAU;
      const x = (el.width / 2) * Math.cos(t), y = (el.height / 2) * Math.sin(t);
      return { x: c.x + x * cos - y * sin, y: c.y + x * sin + y * cos };
    });
    return { pts, closed: true };
  }
  const g = geometryOf(el);
  if (g.kind === "polygon") return { pts: [...g.vertices, g.vertices[0]], closed: true };
  // Text, images: the (rotated) box.
  const c = { x: el.x + el.width / 2, y: el.y + el.height / 2 };
  const corners = [
    { x: el.x, y: el.y },
    { x: el.x + el.width, y: el.y },
    { x: el.x + el.width, y: el.y + el.height },
    { x: el.x, y: el.y + el.height },
  ].map((p) => apply({ kind: "rotate", angle: el.angle, about: c }, p));
  return { pts: [...corners, corners[0]], closed: true };
}

export function extentsOf(els: readonly El[]): Extents | null {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const el of els)
    for (const p of outlineOf(el).pts) (minX = Math.min(minX, p.x)), (maxX = Math.max(maxX, p.x)), (minY = Math.min(minY, p.y)), (maxY = Math.max(maxY, p.y));
  return minX === Infinity ? null : { minX, maxX, minY, maxY };
}

/** The centre of the bounding box: sectionproperties' "center". */
export const boxCenter = (e: Extents): Point => ({ x: (e.minX + e.maxX) / 2, y: (e.minY + e.maxY) / 2 });

/**
 * The centroid, as shapely gives it for a collection: of the areas if there are
 * any (closed shapes, by area), else of the lines (by length), else the box's centre.
 */
export function centroidOf(els: readonly El[]): Point | null {
  let a = 0, ax = 0, ay = 0, l = 0, lx = 0, ly = 0;
  for (const el of els) {
    const { pts, closed } = outlineOf(el);
    if (closed && el.type !== "text") {
      // Each ring counts as positive area, whichever way round it goes.
      let ra = 0, rx = 0, ry = 0;
      const ring = pts[0].x === pts[pts.length - 1].x && pts[0].y === pts[pts.length - 1].y ? pts : [...pts, pts[0]];
      for (let i = 0; i + 1 < ring.length; i++) {
        const p = ring[i], q = ring[i + 1];
        const cross = p.x * q.y - q.x * p.y;
        ra += cross / 2;
        rx += ((p.x + q.x) * cross) / 6;
        ry += ((p.y + q.y) * cross) / 6;
      }
      const sign = ra < 0 ? -1 : 1;
      a += sign * ra;
      ax += sign * rx;
      ay += sign * ry;
    } else if (el.type !== "text") {
      for (let i = 0; i + 1 < pts.length; i++) {
        const p = pts[i], q = pts[i + 1], len = Math.hypot(q.x - p.x, q.y - p.y);
        l += len;
        lx += ((p.x + q.x) / 2) * len;
        ly += ((p.y + q.y) / 2) * len;
      }
    }
  }
  if (Math.abs(a) > 1e-9) return { x: ax / a, y: ay / a };
  if (l > 1e-9) return { x: lx / l, y: ly / l };
  const e = extentsOf(els);
  return e && boxCenter(e);
}

/**
 * How far 'self' moves for align_to: so it sits against 'other' on that side
 * (or, with 'inner', inside it, flush with that side). 'other' is extents, or
 * a point. Sides are the drawing's: "top" is up the page.
 */
export function alignOffset(self: Extents, other: Extents | Point, on: Side, inner = false): Point {
  // In the drawing's terms (y up): the extents as min x, max x, min y, max y.
  const s = { minX: self.minX, maxX: self.maxX, minY: -self.maxY, maxY: -self.minY };
  const isPoint = "x" in other;
  const o = isPoint ? null : { minX: other.minX, maxX: other.maxX, minY: -other.maxY, maxY: -other.minY };
  let target: number, mine: number;
  if (on === "left") (target = isPoint ? other.x : o!.minX), (mine = inner ? s.minX : s.maxX);
  else if (on === "right") (target = isPoint ? other.x : o!.maxX), (mine = inner ? s.maxX : s.minX);
  else if (on === "bottom") (target = isPoint ? -other.y : o!.minY), (mine = inner ? s.minY : s.maxY);
  else (target = isPoint ? -other.y : o!.maxY), (mine = inner ? s.maxY : s.minY);
  const d = target - mine;
  return on === "left" || on === "right" ? { x: d, y: 0 } : { x: 0, y: -d }; // back to the scene's y
}

/** How far 'self' moves for align_center: its centroid onto the other's (or onto a point). */
export function centerOffset(self: Point, other: Point): Point {
  return { x: other.x - self.x, y: other.y - self.y };
}

/** Where an element's own centre is: Excalidraw rotates each element about it. */
function centerOf(el: El): Point {
  if (el.points?.length) {
    const xs = el.points.map((p) => p[0]), ys = el.points.map((p) => p[1]);
    return { x: el.x + (Math.min(...xs) + Math.max(...xs)) / 2, y: el.y + (Math.min(...ys) + Math.max(...ys)) / 2 };
  }
  return { x: el.x + el.width / 2, y: el.y + el.height / 2 };
}

/**
 * An element's new properties under an operation. Shapes and text keep their
 * own form: they move, and turn by the angle (or, mirrored, by the opposite of
 * their angle: text stays readable, as CAD's MIRRTEXT 0). Lines and freehand
 * have their points mirrored.
 */
export function transformElement(el: El, op: Op): Record<string, unknown> {
  if (op.kind === "shift") return { x: el.x + op.dx, y: el.y + op.dy };
  const c = centerOf(el);
  if (op.kind === "rotate") {
    const c2 = apply(op, c);
    return { x: el.x + c2.x - c.x, y: el.y + c2.y - c.y, angle: norm(el.angle + op.angle) };
  }
  if (el.points?.length && (LINEAR.has(el.type) || el.type === "freedraw")) {
    const abs = linePoints({ ...el, type: "line" } as El).map((p) => apply(op, p));
    const o = abs[0];
    const points = abs.map((p) => [p.x - o.x, p.y - o.y] as [number, number]);
    const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
    return { x: o.x, y: o.y, points, angle: 0, width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
  }
  const c2 = apply(op, c);
  return { x: el.x + c2.x - c.x, y: el.y + c2.y - c.y, angle: norm(-el.angle) };
}

/**
 * Where a rotation or mirror turns: a cross at its point, and for a mirror the
 * line it mirrors across (in scene units, sized for the zoom).
 */
export function pivotMarks(op: Op, zoom: number): Point[][] {
  if (op.kind !== "rotate" && op.kind !== "mirror") return [];
  const { x, y } = op.about;
  const r = 8 / zoom;
  const marks = [
    [{ x: x - r, y }, { x: x + r, y }],
    [{ x, y: y - r }, { x, y: y + r }],
  ];
  if (op.kind === "mirror") {
    const l = 4000 / zoom;
    marks.push(op.axis === "y" ? [{ x, y: y - l }, { x, y: y + l }] : [{ x: x - l, y }, { x: x + l, y }]);
  }
  return marks;
}
