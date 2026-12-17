/**
 * A trim, as Excalidraw elements: the trimmed element becomes its kept pieces
 * (the first keeps its id), and dimensions that measured it move to the piece
 * their point is now on, or stay where they are when their point was cut away.
 */
import { CaptureUpdateAction, convertToExcalidrawElements, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import { migrate } from "./dimensionData";
import { LINEAR, resolveAnchor, type Anchor, type Point, type SnapElement } from "./snap";
import { cumulative, cutsOf, extract, paramAt, planTrim, polyOf, type Poly, type TrimPlan } from "./trim";
import { ordered } from "./ordered";

export interface TrimTarget {
  el: ExcalidrawElement;
  poly: Poly;
  plan: TrimPlan;
}

/** What clicking 'q' on 'el' with 'cutter' would trim, or null (it doesn't cross the cutter there). */
export function trimAt(el: ExcalidrawElement, cutter: ExcalidrawElement, q: Point): TrimTarget | null {
  if (el.id === cutter.id) return null;
  const poly = polyOf(el as unknown as SnapElement);
  if (!poly) return null;
  const plan = planTrim(poly, cutsOf(poly, cutter as unknown as SnapElement), paramAt(poly, q));
  return plan ? { el, poly, plan } : null;
}

const rid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

function bboxOf(rel: [number, number][]) {
  const xs = rel.map((p) => p[0]), ys = rel.map((p) => p[1]);
  return { width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
}

/** Applies a trim, as one undo step. */
export function applyTrim(api: ExcalidrawImperativeAPI, t: TrimTarget) {
  const { el, poly, plan } = t;
  const all = api.getSceneElementsIncludingDeleted();
  const total = cumulative(poly).at(-1)!;
  const pieces = plan.keep.map(([s0, s1]) => ({ s0, s1, ...extract(poly, s0, s1) }));
  const linear = LINEAR.has(el.type);
  const out: ExcalidrawElement[] = [];
  const ids: string[] = [];
  pieces.forEach((piece, k) => {
    const [o] = piece.pts;
    const rel = piece.pts.map((p) => [p.x - o.x, p.y - o.y] as [number, number]);
    let made: ExcalidrawElement;
    if (linear) {
      const fromStart = !poly.closed && piece.s0 < 1e-6;
      const toEnd = !poly.closed && Math.abs(piece.s1 - total) < 1e-6;
      const e = el as any;
      const props: any = {
        x: o.x,
        y: o.y,
        points: rel,
        ...bboxOf(rel),
        angle: 0,
        polygon: false,
        startArrowhead: fromStart ? e.startArrowhead : null,
        endArrowhead: toEnd ? e.endArrowhead : null,
        startBinding: fromStart ? e.startBinding : null,
        endBinding: toEnd ? e.endBinding : null,
      };
      if (k === 0) made = newElementWith(el as any, props) as ExcalidrawElement;
      else made = newElementWith({ ...e, id: rid(), seed: Math.floor(Math.random() * 2 ** 31), boundElements: null, index: null, version: 0 } as any, props) as ExcalidrawElement;
    } else {
      // A box or diamond becomes an open line, in its style.
      const s = el as any;
      const [line] = convertToExcalidrawElements(
        [{ type: "line", x: o.x, y: o.y, points: rel, strokeColor: s.strokeColor, strokeWidth: s.strokeWidth, strokeStyle: s.strokeStyle, roughness: s.roughness, opacity: s.opacity, groupIds: s.groupIds, frameId: s.frameId, roundness: null } as any],
        { regenerateIds: true },
      );
      made = line as ExcalidrawElement;
    }
    out.push(made);
    ids.push(made.id);
  });
  const replacesItself = linear && pieces.length > 0;
  // Shapes a cut-off arrow end was bound to forget the original arrow when it no longer binds them.
  const arrow = el as any;
  const stillBound = new Set(out.flatMap((e: any) => [e.startBinding?.elementId, e.endBinding?.elementId]).filter(Boolean));
  const shapes = new Map<string, ExcalidrawElement>();
  for (const b of [arrow.startBinding, arrow.endBinding]) {
    const shape = b && all.find((x) => x.id === b.elementId);
    if (shape && !stillBound.has(shape.id))
      shapes.set(shape.id, newElementWith(shape as any, { boundElements: (shape.boundElements ?? []).filter((x: any) => x.id !== el.id) }) as ExcalidrawElement);
  }
  // Dimensions that measured the trimmed element.
  const byId = (id: string) => all.find((x) => x.id === id && !x.isDeleted) as unknown as SnapElement | undefined;
  const moveAnchor = (a: Anchor): Anchor => {
    const refers = a.kind === "int" ? a.a.el === el.id || a.b.el === el.id : a.kind !== "free" && a.el === el.id;
    if (!refers) return a;
    if ((a.kind === "vertex" || a.kind === "corner") && a.el === el.id) {
      for (let k = 0; k < pieces.length; k++) {
        const i = pieces[k].vertices.get(a.index);
        if (i !== undefined) return { kind: "vertex", el: ids[k], index: i };
      }
    }
    const at = resolveAnchor(a, byId);
    return at ? { kind: "free", point: at } : a;
  };
  const dims = new Map<string, ExcalidrawElement>();
  for (const d of all) {
    const data = !d.isDeleted && migrate((d.customData as any)?.ymdraw);
    if (!data) continue;
    const anchors = { a: moveAnchor(data.anchors.a), b: moveAnchor(data.anchors.b) };
    if (anchors.a === data.anchors.a && anchors.b === data.anchors.b) continue;
    dims.set(d.id, newElementWith(d as any, { customData: { ...d.customData, ymdraw: { ...data, anchors } } }) as ExcalidrawElement);
  }
  const elements = all.map((x) => {
    if (x.id === el.id) return replacesItself ? out[0] : (newElementWith(x as any, { isDeleted: true }) as ExcalidrawElement);
    return shapes.get(x.id) ?? dims.get(x.id) ?? x;
  });
  // New pieces go just above the original in the stacking order.
  const at = elements.findIndex((x) => x.id === el.id);
  const added = replacesItself ? out.slice(1) : out;
  elements.splice(at + 1, 0, ...added);
  api.updateScene({ elements: ordered(elements), captureUpdate: CaptureUpdateAction.IMMEDIATELY });
}
