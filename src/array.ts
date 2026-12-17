/**
 * Array: copies of a selection along x or y at a spacing, as CAD's ARRAY
 * (rectangular, one row or column). Each copy is made by Excalidraw's own
 * duplicateElements, so bound text, arrow bindings and nested groups copy as
 * Excalidraw copies them; a copied dimension measures the copied elements.
 */
import { duplicateElements } from "@excalidraw/element";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import { migrate } from "./dimensionData";
import { geometryOf, type Anchor, type Point, type SnapElement } from "./snap";
import { anchorsAt, NodeIndex } from "./nodes";

export interface ArraySpec {
  axis: "x" | "y";
  /** Scene px between copies; for y, positive is up (as in CAD), the scene's -y. */
  spacing: number;
  /** Copies to make, besides the original. */
  count: number;
}

export const MAX_COPIES = 500;

/** The scene offset of copy k (1-based). */
export function offsetOf(spec: ArraySpec, k: number): Point {
  return spec.axis === "x" ? { x: spec.spacing * k, y: 0 } : { x: 0, y: -spec.spacing * k };
}

/**
 * What an array copies: the selected elements, with the text bound to them and
 * every part of a dimension any of whose parts is selected.
 */
export function arraySelection(all: readonly ExcalidrawElement[], selected: ReadonlySet<string>): ExcalidrawElement[] {
  const live = all.filter((e) => !e.isDeleted);
  const ids = new Set([...selected].filter((id) => live.some((e) => e.id === id)));
  for (const e of live) if ((e as any).containerId && ids.has((e as any).containerId)) ids.add(e.id);
  const dimGroups = new Set(live.filter((e) => ids.has(e.id) && (e.customData as any)?.ymdraw?.kind === "dimension").map((e) => e.groupIds[0]));
  for (const e of live) if (dimGroups.has(e.groupIds[0]) && (e.customData as any)?.ymdraw?.kind === "dimension") ids.add(e.id);
  return live.filter((e) => ids.has(e.id)); // in stacking order
}

/** A copied dimension's anchor: on the copied element, or (when that wasn't copied) fixed where the copy's point is. */
function moveAnchor(a: Anchor, at: Point, map: Map<string, string>): Anchor {
  switch (a.kind) {
    case "free":
      return { kind: "free", point: at };
    case "int": {
      const ea = map.get(a.a.el), eb = map.get(a.b.el);
      return ea && eb ? { kind: "int", a: { ...a.a, el: ea }, b: { ...a.b, el: eb } } : { kind: "free", point: at };
    }
    default: {
      const el = map.get(a.el);
      return el ? ({ ...a, el } as Anchor) : { kind: "free", point: at };
    }
  }
}

/** The new elements for an array of 'selection' (all copies), in order. */
export function arrayCopies(selection: readonly ExcalidrawElement[], spec: ArraySpec): ExcalidrawElement[] {
  const out: ExcalidrawElement[] = [];
  const count = Math.min(Math.max(0, Math.floor(spec.count)), MAX_COPIES);
  for (let k = 1; k <= count; k++) {
    const d = offsetOf(spec, k);
    const { duplicatedElements, origIdToDuplicateId } = duplicateElements({
      type: "everything",
      elements: selection,
      overrides: ({ duplicateElement }) => ({ x: duplicateElement.x + d.x, y: duplicateElement.y + d.y }),
    }) as any;
    const map = origIdToDuplicateId as Map<string, string>;
    for (const el of duplicatedElements as ExcalidrawElement[]) {
      const data = migrate((el.customData as any)?.ymdraw);
      if (!data) {
        out.push(el);
        continue;
      }
      const a = { x: data.a.x + d.x, y: data.a.y + d.y }, b = { x: data.b.x + d.x, y: data.b.y + d.y };
      const moved = { ...data, a, b, anchors: { a: moveAnchor(data.anchors.a, a, map), b: moveAnchor(data.anchors.b, b, map) } };
      out.push({ ...el, customData: { ...el.customData, ymdraw: moved } } as ExcalidrawElement);
    }
  }
  return out;
}

/** The selection's bounds (scene), for the preview. */
export function boundsOf(els: readonly SnapElement[]): { x: number; y: number; w: number; h: number } | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const el of els) {
    const g = geometryOf(el);
    const pts = g.vertices.length ? g.vertices : [{ x: el.x, y: el.y }, { x: el.x + el.width, y: el.y + el.height }];
    for (const p of pts) (x0 = Math.min(x0, p.x)), (y0 = Math.min(y0, p.y)), (x1 = Math.max(x1, p.x)), (y1 = Math.max(y1, p.y));
  }
  return x0 === Infinity ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/**
 * A copied dimension's free end that lands on a joint (the previous joist, the
 * next column) is attached there, so a chain of copied dimensions follows the
 * elements on both sides. 'scene' is the drawing before the copies are added.
 */
export function attachCopies(copies: readonly ExcalidrawElement[], scene: readonly ExcalidrawElement[]): ExcalidrawElement[] {
  const all = [...scene.filter((e) => !e.isDeleted), ...copies];
  const index = new NodeIndex();
  index.sync(all as unknown as SnapElement[]);
  const byId = new Map(all.map((e) => [e.id, e as unknown as SnapElement]));
  const attach = (a: Anchor): Anchor => {
    if (a.kind !== "free") return a;
    const c = anchorsAt(index, a.point, (id) => byId.get(id));
    return c.find((x) => x.kind !== "on") ?? c[0] ?? a;
  };
  return copies.map((el) => {
    const data = migrate((el.customData as any)?.ymdraw);
    if (!data) return el;
    const anchors = { a: attach(data.anchors.a), b: attach(data.anchors.b) };
    return { ...el, customData: { ...el.customData, ymdraw: { ...data, anchors } } } as ExcalidrawElement;
  });
}
