/**
 * A transform (transform.ts) applied to the drawing: the selection with its
 * bound text and whole dimensions. Dimensions are rebuilt from their moved
 * points (a mirrored one keeps to the same side of what it measures). With
 * 'copy', the selection stays and a transformed copy is made, as
 * sectionproperties' methods return a new geometry.
 */
import { CaptureUpdateAction, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import { arrayCopies } from "./array";
import { buildDimension, type Part } from "./dimensionElements";
import { migrate, type DimensionData } from "./dimensionData";
import type { DrawingScale } from "./scale";
import type { Anchor, Point } from "./snap";
import { apply, outlineOf, transformElement, type Op } from "./transform";

const isDimension = (el: ExcalidrawElement) => (el.customData as any)?.ymdraw?.kind === "dimension";

function moveDimension(d: DimensionData, op: Op): DimensionData {
  const free = (a: Anchor): Anchor => (a.kind === "free" ? { kind: "free", point: apply(op, a.point) } : a);
  return {
    ...d,
    a: apply(op, d.a),
    b: apply(op, d.b),
    anchors: { a: free(d.anchors.a), b: free(d.anchors.b) },
    offset: op.kind === "mirror" ? -d.offset : d.offset,
  };
}

/** The elements after the operation (only those that change). */
export function transformed(selection: readonly ExcalidrawElement[], op: Op, scale: DrawingScale): ExcalidrawElement[] {
  const out: ExcalidrawElement[] = [];
  const dims = new Map<string, Map<Part, ExcalidrawElement>>();
  for (const el of selection) {
    if (isDimension(el)) {
      const g = el.groupIds[0];
      if (!dims.has(g)) dims.set(g, new Map());
      dims.get(g)!.set((el.customData as any).ymdrawPart, el);
      continue;
    }
    out.push(newElementWith(el as any, transformElement(el as any, op) as any) as ExcalidrawElement);
  }
  for (const parts of dims.values()) {
    const data = migrate((parts.values().next().value!.customData as any).ymdraw);
    if (!data) continue;
    out.push(...buildDimension(moveDimension(data, op), scale, parts));
  }
  return out;
}

/** The outlines of the selection after the operation, for the preview. */
export function ghostOf(selection: readonly ExcalidrawElement[], op: Op): Point[][] {
  return selection.filter((el) => !isDimension(el)).map((el) => outlineOf(el as any).pts.map((p) => apply(op, p)));
}

/** Applies the operation as one undo step; returns the ids of what was moved (or made). */
export function applyTransform(api: ExcalidrawImperativeAPI, selection: readonly ExcalidrawElement[], op: Op, scale: DrawingScale, copy: boolean): string[] {
  const subjects = copy ? arrayCopies(selection, { axis: "x", spacing: 0, count: 1 }) : [...selection];
  const changed = transformed(subjects, op, scale);
  const byId = new Map(changed.map((e) => [e.id, e]));
  const all = api.getSceneElementsIncludingDeleted();
  // A copy's dimension parts not rebuilt (an incomplete group) go as they were.
  const added = copy ? subjects.map((e) => byId.get(e.id) ?? e) : [];
  const ids = new Set(all.map((e) => e.id));
  for (const e of changed) if (!copy && !ids.has(e.id)) added.push(e); // a dimension rebuilt from an old one
  api.updateScene({
    elements: [...all.map((e) => (copy ? e : byId.get(e.id) ?? e)), ...added],
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  return (copy ? added : subjects).map((e) => e.id);
}
