/**
 * Dimensions as ordinary Excalidraw elements: two extension lines, the
 * dimension line, two solid arrowheads (closed lines, filled) and the text,
 * in one group. Each element
 * carries the dimension's definition in customData.ymdraw, so the group can be
 * rebuilt (a new scale, a moved point) and plain Excalidraw still shows it.
 */
import { CaptureUpdateAction, convertToExcalidrawElements, FONT_FAMILY, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import { DIM, dimensionGeometry, type DimensionMode } from "./dimension";
import { formatLength, worldMm, type DrawingScale } from "./scale";
import type { Point, Snap } from "./snap";

export interface DimensionData {
  kind: "dimension";
  mode: DimensionMode;
  a: Point;
  b: Point;
  c: Point;
  /** The vertices measured, when the points were snapped to a line's ends. */
  refs?: { a?: Snap["ref"]; b?: Snap["ref"] };
}

export const STROKE = "#1e1e1e";

/** The elements of a dimension, new ids and group. */
export function buildDimension(data: DimensionData, scale: DrawingScale): ExcalidrawElement[] {
  const g = dimensionGeometry(data.a, data.b, data.c, data.mode);
  if (!g) return [];
  const groupId = crypto.randomUUID();
  const common = { strokeColor: STROKE, strokeWidth: 1, roughness: 0, groupIds: [groupId], customData: { ymdraw: data }, locked: false };
  const seg = (p: Point, q: Point) => ({ x: p.x, y: p.y, points: [[0, 0], [q.x - p.x, q.y - p.y]] as [number, number][] });
  const skeletons: any[] = [
    { type: "line", ...seg(...g.ext[0]), ...common },
    { type: "line", ...seg(...g.ext[1]), ...common },
    { type: "line", ...seg(...g.line), ...common },
    ...g.arrows.map(([tip, b1, b2]) => ({
      type: "line",
      x: tip.x,
      y: tip.y,
      points: [[0, 0], [b1.x - tip.x, b1.y - tip.y], [b2.x - tip.x, b2.y - tip.y], [0, 0]],
      polygon: true,
      backgroundColor: STROKE,
      fillStyle: "solid",
      ...common,
    })),
    {
      type: "text",
      x: g.text.at.x,
      y: g.text.at.y,
      text: formatLength(worldMm(g.length, scale), scale),
      fontSize: DIM.fontSize,
      fontFamily: FONT_FAMILY["Liberation Sans"],
      textAlign: "center",
      verticalAlign: "middle",
      angle: g.text.angle,
      ...common,
    },
  ];
  const els = convertToExcalidrawElements(skeletons, { regenerateIds: true }) as any[];
  // Centre the text on its point (it was placed by its corner).
  const t = els.find((e) => e.type === "text");
  if (t) Object.assign(t, { x: g.text.at.x - t.width / 2, y: g.text.at.y - t.height / 2 });
  return els as ExcalidrawElement[];
}

const dimensionOf = (el: ExcalidrawElement): DimensionData | null => {
  const d = (el.customData as any)?.ymdraw;
  return d?.kind === "dimension" ? d : null;
};

/**
 * Rebuild every dimension (after the scale changed): each group is replaced by
 * a new one from its definition, in one undo step.
 */
export function rebuildDimensions(api: ExcalidrawImperativeAPI, scale: DrawingScale) {
  const all = api.getSceneElementsIncludingDeleted();
  const groups = new Map<string, DimensionData>();
  for (const el of all) {
    const d = !el.isDeleted && dimensionOf(el);
    if (d && el.groupIds[0]) groups.set(el.groupIds[0], d);
  }
  if (!groups.size) return;
  const kept = all.map((el) => (!el.isDeleted && el.groupIds[0] && groups.has(el.groupIds[0]) ? newElementWith(el, { isDeleted: true }) : el));
  const fresh = [...groups.values()].flatMap((d) => buildDimension(d, scale));
  api.updateScene({ elements: [...kept, ...fresh], captureUpdate: CaptureUpdateAction.IMMEDIATELY });
}

export function addElements(api: ExcalidrawImperativeAPI, els: ExcalidrawElement[]) {
  if (!els.length) return;
  api.updateScene({ elements: [...api.getSceneElementsIncludingDeleted(), ...els], captureUpdate: CaptureUpdateAction.IMMEDIATELY });
}
