/**
 * Dimensions as ordinary Excalidraw elements: two extension lines, the
 * dimension line, two ticks (architectural, 45° to the line, through its ends)
 * and the text,
 * in one group. Each element carries the dimension's definition in
 * customData.ymdraw, and its part in customData.ymdrawPart, so plain
 * Excalidraw still shows the drawing and ymdraw can rebuild it.
 *
 * A dimension is associative: it saves what its points are on (anchors), not
 * only where they were, and follows them when the elements move or change
 * (followDimensions, on every change). Its points go through the node index,
 * so a dimension and the line it measures agree to the last digit. Dragging a
 * dimension sideways moves its line nearer or further (the offset); its
 * points stay on what they measure.
 */
import { CaptureUpdateAction, convertToExcalidrawElements, FONT_FAMILY, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import { DIM, dimensionDirection, dimensionGeometry, isTick } from "./dimension";
import { dot, migrate, normal, placing, sub, type DimensionData } from "./dimensionData";
import { chooseAnchors, type NodeIndex } from "./nodes";
import { formatLength, worldMm, type DrawingScale } from "./scale";
import { anchorElements, resolveAnchor, type Anchor, type Point, type SnapElement } from "./snap";
import { ordered } from "./ordered";
import { sized } from "./sized";

export { migrate, newDimension, placing, type DimensionData } from "./dimensionData";

/** "line" and "line1": the dimension line either side of the value, which sits in a break in it. */
export type Part = "ext0" | "ext1" | "line" | "line1" | "arrow0" | "arrow1" | "text";
const PARTS: Part[] = ["ext0", "ext1", "line", "line1", "arrow0", "arrow1", "text"];
/** Room either side of the value in the break in the dimension line, for its font size. */
export const VALUE_PAD = 0.25;

export const STROKE = "#1e1e1e";
const EPS = 1e-6;

export const dimensionOf = (el: { customData?: any }): DimensionData | null => {
  const d = el.customData?.ymdraw;
  return d?.kind === "dimension" ? migrate(d) : null;
};
const partOf = (el: { customData?: any }): Part | null => el.customData?.ymdrawPart ?? null;

/**
 * A dimension's elements. With 'old' (its present elements, by part) they keep
 * their ids, group, order and colour, as new versions; otherwise they are new.
 */
export function buildDimension(data: DimensionData, scale: DrawingScale, old?: Map<Part, ExcalidrawElement>): ExcalidrawElement[] {
  const c = placing(data);
  const g = c && dimensionGeometry(data.a, data.b, c, data.mode, data.axis);
  if (!g) return [];
  const first = old?.values().next().value as ExcalidrawElement | undefined;
  const groupId = first?.groupIds[0] ?? crypto.randomUUID();
  const stroke = (old?.get("line") as any)?.strokeColor ?? STROKE;
  const common = (part: Part) => ({ strokeColor: stroke, strokeWidth: 1, roughness: 0, groupIds: [groupId], customData: { ymdraw: data, ymdrawPart: part }, locked: false });
  const seg = (p: Point, q: Point) => ({ x: p.x, y: p.y, points: [[0, 0], [q.x - p.x, q.y - p.y]] as [number, number][] });
  // The value first: the break in the dimension line fits it.
  const value = formatLength(worldMm(g.length, scale), scale);
  const [pa, pb] = g.line;
  const middle = { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 };
  const textWidth = (convertToExcalidrawElements([{ type: "text", x: 0, y: 0, text: value, fontSize: DIM.fontSize, fontFamily: FONT_FAMILY["Liberation Sans"] } as any])[0] as any).width as number;
  const half = textWidth / 2 + VALUE_PAD * DIM.fontSize;
  // The value sits in a break in the line, on it; where the line is too short for that (it
  // must show past the ticks), above it, with the line whole (in two halves).
  const inline = g.length / 2 > half + DIM.tick / 2;
  const u = { x: (pb.x - pa.x) / g.length, y: (pb.y - pa.y) / g.length };
  const gap = inline ? half : 0;
  const at = inline ? middle : g.text.at;
  const skeletons: any[] = [
    { type: "line", ...seg(...g.ext[0]), ...common("ext0") },
    { type: "line", ...seg(...g.ext[1]), ...common("ext1") },
    { type: "line", ...seg(pa, { x: middle.x - u.x * gap, y: middle.y - u.y * gap }), ...common("line") },
    { type: "line", ...seg({ x: middle.x + u.x * gap, y: middle.y + u.y * gap }, pb), ...common("line1") },
    // The ticks keep the arrowheads' part names ("arrow0", "arrow1"), so older drawings rebuild in place.
    ...g.ticks.map(([p, q], i) => ({ type: "line", ...seg(p, q), backgroundColor: "transparent", ...common(i ? "arrow1" : "arrow0") })),
    {
      type: "text",
      x: at.x,
      y: at.y,
      text: value,
      fontSize: DIM.fontSize,
      fontFamily: FONT_FAMILY["Liberation Sans"],
      textAlign: "center",
      verticalAlign: "middle",
      angle: g.text.angle,
      ...common("text"),
    },
  ];
  const els = sized(convertToExcalidrawElements(skeletons, { regenerateIds: true }) as any[]);
  // Centre the text on its point (it was placed by its corner).
  const t = els.find((e) => e.type === "text");
  if (t) Object.assign(t, { x: at.x - t.width / 2, y: at.y - t.height / 2 });
  if (!old) return els;
  return els.map((fresh) => {
    const prev = old.get(fresh.customData.ymdrawPart) as any;
    if (!prev) return fresh;
    const { id, groupIds, seed, index, frameId, boundElements, opacity, link, version } = prev;
    // newElementWith bumps the version past the old one's, so the change wins everywhere.
    return newElementWith({ ...fresh, id, groupIds, seed, index, frameId, boundElements, opacity, link, version } as any, {}, true) as ExcalidrawElement;
  });
}

interface Group {
  data: DimensionData;
  parts: Map<Part, ExcalidrawElement>;
  /** Its parts, made by this version (else it is rebuilt as a new group); "line1" may be missing (added when it is rebuilt). */
  complete: boolean;
}

export function dimensionGroups(all: readonly ExcalidrawElement[]): Map<string, Group> {
  const groups = new Map<string, Group>();
  for (const el of all) {
    if (el.isDeleted || !el.groupIds[0]) continue;
    const raw = (el.customData as any)?.ymdraw;
    if (raw?.kind !== "dimension") continue;
    let g = groups.get(el.groupIds[0]);
    if (!g) {
      const data = migrate(raw);
      if (!data) continue;
      groups.set(el.groupIds[0], (g = { data, parts: new Map(), complete: raw.v === 2 }));
    }
    const part = partOf(el);
    if (part) g.parts.set(part, el);
    else g.complete = false;
  }
  for (const g of groups.values()) if (PARTS.some((p) => p !== "line1" && !g.parts.has(p))) g.complete = false;
  return groups;
}

/** For each element, the dimensions (group ids) that follow it. */
export function dependents(all: readonly ExcalidrawElement[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [gid, g] of dimensionGroups(all))
    for (const id of [...anchorElements(g.data.anchors.a), ...anchorElements(g.data.anchors.b)]) out.set(id, [...(out.get(id) ?? []), gid]);
  return out;
}

/**
 * Brings every dimension up to date: its points to where their anchors are now
 * (through the node index), its offset to where the user dragged its line, and
 * (with 'force', after a new scale) its text. Changes nothing when nothing
 * moved, so it is cheap to call on every change and can't loop. Dimensions
 * with a part in 'holding' (being dragged) wait until they are let go.
 * Returns how many were rebuilt.
 */
export function followDimensions(
  api: ExcalidrawImperativeAPI,
  scale: DrawingScale,
  index: NodeIndex | null,
  {
    force = false,
    holding = new Set<string>() as ReadonlySet<string>,
    capture = CaptureUpdateAction.NEVER as any,
    seen,
  }: { force?: boolean; holding?: ReadonlySet<string>; capture?: any; seen?: Set<string> } = {},
): number {
  const all = api.getSceneElementsIncludingDeleted();
  const byId = new Map<string, SnapElement>();
  for (const el of all) if (!el.isDeleted) byId.set(el.id, el as unknown as SnapElement);
  const replaced = new Map<string, ExcalidrawElement>();
  const removed = new Set<string>();
  let count = 0;
  for (const [gid, g] of dimensionGroups(all)) {
    if ([...g.parts.values()].some((el) => holding.has(el.id))) continue;
    let d = g.data;
    // A dimension first seen away from where its data puts it is a copy (Alt-drag, Ctrl D, paste):
    // its points move with it and attach to what is there now, not to what the original measured.
    if (seen && !seen.has(gid)) {
      seen.add(gid);
      const line = g.complete ? (g.parts.get("line") as any) : null;
      const c0 = placing(d);
      const expected = line && c0 && dimensionGeometry(d.a, d.b, c0, d.mode, d.axis)?.line[0];
      if (expected && Math.hypot(line.x - expected.x, line.y - expected.y) > EPS) {
        const t = { x: line.x - expected.x, y: line.y - expected.y };
        const a = { x: d.a.x + t.x, y: d.a.y + t.y }, b = { x: d.b.x + t.x, y: d.b.y + t.y };
        const found = index ? chooseAnchors(index, { point: a }, { point: b }, (id) => byId.get(id)) : {};
        d = { ...d, a, b, anchors: { a: found.a ?? { kind: "free", point: a }, b: found.b ?? { kind: "free", point: b } } };
        const els = buildDimension(d, scale, g.parts);
        if (els.length) {
          count++;
          for (const el of els) replaced.set(el.id, el);
        }
        continue;
      }
    }
    const at = (anchor: Anchor, was: Point) => {
      const p = resolveAnchor(anchor, (id) => byId.get(id));
      return p ? (index ? index.canonical(p) : p) : was; // its element gone: the point stays put
    };
    const a = at(d.anchors.a, d.a), b = at(d.anchors.b, d.b);
    // Where the dimension line is now: the user may have dragged the dimension.
    let offset = d.offset;
    const line = g.complete ? (g.parts.get("line") as any) : null;
    const u = dimensionDirection(a, b, d.mode, d.axis);
    if (line && u) {
      const c0 = placing(d);
      const expected = c0 && dimensionGeometry(d.a, d.b, c0, d.mode, d.axis)?.line[0];
      if (expected && Math.hypot(line.x - expected.x, line.y - expected.y) > EPS) {
        // The line moved. Only the part of that move that A didn't make changes the
        // offset: moving the dimension with what it measures (a group, a selection)
        // keeps its offset.
        const uWas = dimensionDirection(d.a, d.b, d.mode, d.axis)!;
        const lineMove = sub({ x: line.x, y: line.y }, expected);
        offset = d.offset + dot(sub(lineMove, sub(a, d.a)), normal(uWas));
      }
    }
    const moved = Math.hypot(a.x - d.a.x, a.y - d.a.y) > EPS || Math.hypot(b.x - d.b.x, b.y - d.b.y) > EPS || Math.abs(offset - d.offset) > EPS;
    // A dimension with arrowheads, or its value above a whole line (from before 0.7), is redrawn.
    const solid = g.complete && (!g.parts.has("line1") || ["arrow0", "arrow1"].some((p) => !isTick(g.parts.get(p as Part)! as any)));
    if (!moved && !force && !solid && g.complete) continue;
    const els = buildDimension({ ...d, a, b, offset }, scale, g.complete ? g.parts : undefined);
    if (!els.length) continue; // its points met: keep the old drawing until they part
    count++;
    if (!g.complete) for (const el of all) if (!el.isDeleted && el.groupIds[0] === gid) removed.add(el.id); // an old or broken one: replaced
    for (const el of els) replaced.set(el.id, el);
  }
  if (!count) return 0;
  const elements = all.map((el) => (removed.has(el.id) ? newElementWith(el, { isDeleted: true }) : replaced.get(el.id) ?? el));
  const known = new Set(all.map((el) => el.id));
  for (const el of replaced.values()) if (!known.has(el.id)) elements.push(el);
  api.updateScene({ elements: ordered(elements), captureUpdate: capture });
  return count;
}

export function addElements(api: ExcalidrawImperativeAPI, els: ExcalidrawElement[]) {
  if (!els.length) return;
  api.updateScene({ elements: ordered([...api.getSceneElementsIncludingDeleted(), ...els]), captureUpdate: CaptureUpdateAction.IMMEDIATELY });
}
