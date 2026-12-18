/**
 * The drawn geometry, written into the SVG for ymprint: a `_drawing` block with a
 * `namespace` puts it in the document's variables as a list of Drawing objects,
 * each a shape's shapely geometry with how it's drawn (ymprint discretizes the
 * curves).
 *
 * What's drawn, not what annotates it: lines, boxes, diamonds, ellipses and
 * freehand; not text, arrows, images, dimensions, leaders or callouts.
 *
 * Coordinates are the drawing's world lengths in its unit (feet and inches:
 * inches), x across and y up, with the origin at the lower left of the
 * geometry's bounds.
 *
 *   {"version": 1, "units": "m", "shapes": [
 *     {"type": "line", "points": [[x, y], ...], "closed": false, "curved": false, ...style},
 *     {"type": "polygon", "points": [[x, y], ...], "corner_radius": 0, ...style},
 *     {"type": "ellipse", "center": [x, y], "radii": [rx, ry], "angle": 30, ...style}
 *   ]}
 *
 * Angles are degrees, counter-clockwise. A curved line is a Catmull-Rom curve
 * through its points, as Excalidraw draws it.
 *
 * Each shape's style (added in ymdraw 0.3; readers ignore what they don't know,
 * so it stays version 1):
 *
 *   "id": the element's id, "kind": "rectangle" | "diamond" | "ellipse" | "line" | "freedraw",
 *   "text": its label (text bound to it) or "", "line_color": "#1e1e1e",
 *   "fill_color": "#a5d8ff" or null (none), "fill_style": "solid" | "hachure" | "cross-hatch" | "zigzag",
 *   "line_weight": paper mm, "line_type": a linetype id ("continuous", "hidden", "center"…),
 *   "opacity": 0 to 1, "properties": {"mark": "B1", ...} (named values typed for it; see properties.ts)
 */
import { getCornerRadius } from "@excalidraw/element";
import { linetypeOf } from "./linetypes";
import { mmOf } from "./lineweights";
import { parseProperties, propertiesText } from "./properties";
import { MM_PER_PX, type DrawingScale } from "./scale";
import { geometryOf, linePoints, type Point, type SnapElement } from "./snap";

export const GEOMETRY_ID = "ymdraw-geometry";

export interface ShapeStyle {
  id: string;
  kind: string;
  text: string;
  line_color: string;
  fill_color: string | null;
  fill_style: string;
  line_weight: number;
  line_type: string;
  opacity: number;
  properties: Record<string, string>;
}

export type Shape = ShapeStyle & (
  | { type: "line"; points: [number, number][]; closed: boolean; curved: boolean }
  | { type: "polygon"; points: [number, number][]; corner_radius: number }
  | { type: "ellipse"; center: [number, number]; radii: [number, number]; angle: number });

export interface GeometryJson {
  version: 1;
  units: string;
  shapes: Shape[];
}

type El = SnapElement & {
  isDeleted?: boolean; roundness?: { type: number; value?: number } | null; polygon?: boolean; containerId?: string | null;
  id?: string; strokeColor?: string; backgroundColor?: string; fillStyle?: string; strokeWidth?: number; strokeStyle?: string;
  opacity?: number; text?: string; originalText?: string;
};

const isNone = (c: string | undefined) => !c || c === "transparent" || /^#[0-9a-f]{6}00$/i.test(c);

/** How an element is drawn, as ymprint's Drawing gets it. 'dashedAs' is the linetype unnamed dashes draw as. */
function styleOf(el: El, labels: Map<string, string>, dashedAs: string): ShapeStyle {
  return {
    id: el.id ?? "",
    kind: el.type,
    text: labels.get(el.id ?? "") ?? "",
    line_color: el.strokeColor ?? "#1e1e1e",
    fill_color: isNone(el.backgroundColor) ? null : el.backgroundColor!,
    fill_style: el.fillStyle ?? "solid",
    line_weight: round(mmOf(el.strokeWidth ?? 1)),
    line_type: linetypeOf({ type: el.type, strokeStyle: el.strokeStyle ?? "solid", customData: el.customData }, dashedAs).id,
    opacity: round((el.opacity ?? 100) / 100),
    properties: parseProperties(propertiesText(el)),
  };
}

/** Elements that are drawn geometry, not annotation. */
export const isGeometry = (el: El) => !el.isDeleted && ["line", "rectangle", "diamond", "ellipse", "freedraw"].includes(el.type) && !el.customData?.ymdraw;

/** World length (in the drawing's unit) per scene px. */
export function unitsPerPx(scale: DrawingScale): number {
  const worldMm = MM_PER_PX * (scale.world / scale.paper);
  return worldMm / (scale.unit === "ft-in" ? 25.4 : { mm: 1, m: 1000, in: 25.4 }[scale.unit]);
}

export function exportGeometry(elements: readonly El[], scale: DrawingScale, dashedAs = "hidden"): GeometryJson {
  const k = unitsPerPx(scale);
  // A shape's label: the text bound to it.
  const labels = new Map<string, string>();
  for (const t of elements) if (t.type === "text" && !t.isDeleted && t.containerId) labels.set(t.containerId, t.originalText ?? t.text ?? "");
  const shapes: Shape[] = [];
  const all: Point[] = [];
  const raw: { el: El; pts?: Point[] }[] = [];
  for (const el of elements) {
    if (!isGeometry(el)) continue;
    if (el.type === "line" || el.type === "freedraw") {
      const pts = linePoints({ ...el, type: "line" } as El);
      if (pts.length < 2) continue;
      raw.push({ el, pts });
      all.push(...pts);
    } else if (el.type === "ellipse") {
      raw.push({ el });
      const c = { x: el.x + el.width / 2, y: el.y + el.height / 2 };
      // Its bounds, turned: for the origin's corner.
      const cos = Math.abs(Math.cos(el.angle)), sin = Math.abs(Math.sin(el.angle));
      const hw = Math.sqrt((el.width / 2) ** 2 * cos ** 2 + (el.height / 2) ** 2 * sin ** 2);
      const hh = Math.sqrt((el.width / 2) ** 2 * sin ** 2 + (el.height / 2) ** 2 * cos ** 2);
      all.push({ x: c.x - hw, y: c.y - hh }, { x: c.x + hw, y: c.y + hh });
    } else {
      const pts = geometryOf(el).vertices;
      raw.push({ el, pts });
      all.push(...pts);
    }
  }
  if (!raw.length) return { version: 1, units: scale.unit === "ft-in" ? "in" : scale.unit, shapes };
  // Origin: the lower left of the bounds (the scene's min x, max y).
  const ox = Math.min(...all.map((p) => p.x)), oy = Math.max(...all.map((p) => p.y));
  const w = (p: Point): [number, number] => [round((p.x - ox) * k), round((oy - p.y) * k)];
  for (const { el, pts } of raw) {
    const style = styleOf(el, labels, dashedAs);
    if (el.type === "ellipse") {
      const c = { x: el.x + el.width / 2, y: el.y + el.height / 2 };
      // The scene turns clockwise (y down): on paper the same turn is counter-clockwise by -angle.
      const deg = round(-(el.angle * 180) / Math.PI);
      shapes.push({ ...style, type: "ellipse", center: w(c), radii: [round((el.width / 2) * k), round((el.height / 2) * k)], angle: deg === 0 ? 0 : deg });
    } else if (el.type === "rectangle" || el.type === "diamond") {
      const radius = el.type === "rectangle" && el.roundness ? getCornerRadius(Math.min(el.width, el.height), el as any) * k : 0;
      shapes.push({ ...style, type: "polygon", points: pts!.map(w), corner_radius: round(radius) });
    } else {
      const closedLoop = pts!.length > 3 && Math.hypot(pts![0].x - pts![pts!.length - 1].x, pts![0].y - pts![pts!.length - 1].y) < 1e-6;
      const points = (closedLoop ? pts!.slice(0, -1) : pts!).map(w);
      shapes.push({ ...style, type: "line", points, closed: closedLoop || Boolean(el.polygon), curved: el.type === "line" && Boolean(el.roundness) });
    }
  }
  return { version: 1, units: scale.unit === "ft-in" ? "in" : scale.unit, shapes };
}

const round = (v: number) => Math.round(v * 1e6) / 1e6 + 0;
