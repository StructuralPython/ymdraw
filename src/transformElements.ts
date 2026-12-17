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
import { leaderOf, type LeaderData } from "./leader";
import { buildLeader, type LeaderPart } from "./leaderElements";
import { anchorElements, type Anchor, type Point } from "./snap";
import { apply, outlineOf, transformElement, type Op } from "./transform";
import { ordered } from "./ordered";

const isDimension = (el: ExcalidrawElement) => (el.customData as any)?.ymdraw?.kind === "dimension";
const isLeader = (el: ExcalidrawElement) => Boolean(leaderOf(el as any));

/** A leader's tip and elbow go with the operation; its note stays upright. */
function moveLeader(d: LeaderData, op: Op, moving: ReadonlySet<string>): LeaderData {
  const tip = apply(op, d.tip);
  // Pointing at something that moves too: it still does. Otherwise, at whatever is where it lands.
  const along = d.anchor.kind !== "free" && anchorElements(d.anchor).every((id) => moving.has(id));
  return { ...d, tip, elbow: apply(op, d.elbow), anchor: along ? d.anchor : { kind: "free", point: tip }, reanchor: !along || undefined };
}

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
  const leaders = new Map<string, Map<LeaderPart, ExcalidrawElement>>();
  const moving = new Set(selection.map((e) => e.id));
  for (const el of selection) {
    if (isLeader(el)) {
      const g = el.groupIds[0];
      if (!leaders.has(g)) leaders.set(g, new Map());
      leaders.get(g)!.set((el.customData as any).ymdrawPart, el);
      continue;
    }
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
  for (const parts of leaders.values()) {
    const data = leaderOf(parts.values().next().value as any);
    if (data && parts.has("text")) out.push(...buildLeader(moveLeader(data, op, moving), parts));
  }
  return out;
}

/** The outlines of the selection after the operation, for the preview. */
export function ghostOf(selection: readonly ExcalidrawElement[], op: Op): Point[][] {
  return selection.filter((el) => !isDimension(el) && !isLeader(el)).map((el) => outlineOf(el as any).pts.map((p) => apply(op, p)));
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
    elements: ordered([...all.map((e) => (copy ? e : byId.get(e.id) ?? e)), ...added]),
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  return (copy ? added : subjects).map((e) => e.id);
}
