/**
 * Leaders and callouts as ordinary Excalidraw elements, in one group: the
 * line (tip or arrowhead base, elbow, end of the shoulder), a solid arrowhead
 * (a closed, filled line), the text and, for a callout, its frame (a box or a
 * circle). Each carries the leader's definition in customData.ymdraw and its
 * part in customData.ymdrawPart, so plain Excalidraw still shows them.
 *
 * followLeaders keeps them up to date on every change: the tip follows what
 * it points at; dragging the leader (or just its note) moves the note, and
 * it keeps pointing at the same thing; dragging the line's first point
 * re-points it; a copy (Alt-drag, Ctrl D, Array) anchors its tip to what is
 * where it lands; editing the text refits the shoulder and frame.
 */
import { CaptureUpdateAction, convertToExcalidrawElements, FONT_FAMILY, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import { STROKE } from "./dimensionElements";
import { sized } from "./sized";
import { changeOf, LEADER, leaderGeometry, leaderOf, type Box, type LeaderData } from "./leader";
import { anchorsAt, type NodeIndex } from "./nodes";
import { closestOnSegment, geometryOf, linePoints, resolveAnchor, type Anchor, type Point, type SnapElement } from "./snap";
import { ordered } from "./ordered";

export type LeaderPart = "line" | "arrow" | "text" | "frame";
const EPS = 1e-6;

const partOf = (el: { customData?: any }): LeaderPart | null => el.customData?.ymdrawPart ?? null;

/**
 * A leader's elements. With 'old' (its present elements, by part) they keep
 * their ids, group and colour, and the text keeps its words and font;
 * otherwise 'text' is the note.
 */
export function buildLeader(data: LeaderData, old?: Map<LeaderPart, ExcalidrawElement>, text = ""): ExcalidrawElement[] {
  const first = old?.values().next().value as ExcalidrawElement | undefined;
  const groupId = first?.groupIds[0] ?? crypto.randomUUID();
  const stroke = (old?.get("line") as any)?.strokeColor ?? STROKE;
  const oldText = old?.get("text") as any;
  // The text first: the shoulder and frame fit it.
  let t: any = oldText
    ? { ...oldText }
    : (convertToExcalidrawElements(
        [{ type: "text", x: 0, y: 0, text, fontSize: LEADER.fontSize, fontFamily: FONT_FAMILY["Liberation Sans"], strokeColor: stroke } as any],
        { regenerateIds: true },
      )[0] as any);
  const g = leaderGeometry(data.tip, data.elbow, t.width, t.height, data.frame);
  const built = {
    line: g.line,
    text: { x: g.text.x, y: g.text.y, w: t.width, h: t.height },
    frame: g.frame ? { x: g.frame.x, y: g.frame.y } : undefined,
  };
  const d: LeaderData = { ...data, built, reanchor: undefined };
  delete d.reanchor;
  const common = (part: LeaderPart) => ({ strokeColor: stroke, strokeWidth: 1, roughness: 0, groupIds: [groupId], customData: { ymdraw: d, ymdrawPart: part }, locked: false });
  const rel = (pts: Point[]) => pts.map((p) => [p.x - pts[0].x, p.y - pts[0].y] as [number, number]);
  const skeletons: any[] = [{ type: "line", x: g.line[0].x, y: g.line[0].y, points: rel(g.line), ...common("line") }];
  if (g.arrow)
    skeletons.push({
      type: "line",
      x: g.arrow[0].x,
      y: g.arrow[0].y,
      points: [...rel(g.arrow), [0, 0]],
      polygon: true,
      backgroundColor: stroke,
      fillStyle: "solid",
      ...common("arrow"),
    });
  if (g.frame)
    skeletons.push({
      type: data.frame === "circle" ? "ellipse" : "rectangle",
      x: g.frame.x,
      y: g.frame.y,
      width: g.frame.w,
      height: g.frame.h,
      backgroundColor: "transparent",
      ...common("frame"),
    });
  const els = sized(convertToExcalidrawElements(skeletons, { regenerateIds: true }) as any[]);
  const align = data.frame !== "none" ? "center" : g.side === 1 ? "left" : "right";
  t = { ...t, x: g.text.x, y: g.text.y, textAlign: align, verticalAlign: "middle", angle: 0, groupIds: [groupId], customData: { ymdraw: d, ymdrawPart: "text" }, locked: false };
  els.push(t);
  if (!old) return els;
  return els.map((fresh) => {
    const prev = old.get(fresh.customData.ymdrawPart) as any;
    if (!prev) return fresh;
    if (fresh === t) return newElementWith(prev, { x: t.x, y: t.y, textAlign: t.textAlign, verticalAlign: t.verticalAlign, angle: t.angle, customData: t.customData }) as ExcalidrawElement;
    const { id, groupIds, seed, index, frameId, boundElements, opacity, link, version } = prev;
    return newElementWith({ ...fresh, id, groupIds, seed, index, frameId, boundElements, opacity, link, version } as any, {}) as ExcalidrawElement;
  });
}

interface Group {
  data: LeaderData;
  parts: Map<LeaderPart, ExcalidrawElement>;
}

export function leaderGroups(all: readonly ExcalidrawElement[]): Map<string, Group> {
  const groups = new Map<string, Group>();
  for (const el of all) {
    if (el.isDeleted || !el.groupIds[0]) continue;
    const data = leaderOf(el as any);
    if (!data) continue;
    let g = groups.get(el.groupIds[0]);
    if (!g) groups.set(el.groupIds[0], (g = { data, parts: new Map() }));
    const part = partOf(el);
    if (part) g.parts.set(part, el);
  }
  return groups;
}

/**
 * What a point is on, for a tip that was moved or copied: a joint's end or
 * corner first, then a point along a segment, else nowhere (free).
 */
export function anchorAt(p: Point, index: NodeIndex | null, all: readonly SnapElement[]): Anchor {
  const byId = (id: string) => all.find((e) => e.id === id);
  if (index) {
    const c = anchorsAt(index, p, byId);
    const best = c.find((a) => a.kind !== "on") ?? c[0];
    if (best) return best;
  }
  for (const el of all) {
    if (el.isDeleted || el.customData?.ymdraw) continue;
    const segs = geometryOf(el).segs;
    for (let i = 0; i < segs.length; i++) {
      const c = closestOnSegment(p, segs[i][0], segs[i][1]);
      if (Math.hypot(c.point.x - p.x, c.point.y - p.y) < 1e-3) return { kind: "on", el: el.id, seg: i, t: Math.max(0, Math.min(1, c.t)) };
    }
  }
  return { kind: "free", point: p };
}

/**
 * Brings every leader up to date (see the module comment). Changes nothing
 * when nothing moved, so it is cheap on every change and can't loop. Leaders
 * with a part in 'holding' (being dragged) wait until they are let go; one
 * whose text was deleted goes. Returns how many changed.
 */
export function followLeaders(
  api: ExcalidrawImperativeAPI,
  index: NodeIndex | null,
  {
    holding = new Set<string>() as ReadonlySet<string>,
    capture = CaptureUpdateAction.NEVER as any,
    seen,
  }: { holding?: ReadonlySet<string>; capture?: any; seen?: Set<string> } = {},
): number {
  const all = api.getSceneElementsIncludingDeleted();
  const live = all.filter((e) => !e.isDeleted) as unknown as SnapElement[];
  const byId = new Map(live.map((e) => [e.id, e]));
  const replaced = new Map<string, ExcalidrawElement>();
  const removed = new Set<string>();
  for (const [gid, g] of leaderGroups(all)) {
    if ([...g.parts.values()].some((el) => holding.has(el.id))) continue;
    // One not seen before that has moved bodily is a copy; one seen before was dragged.
    const copy = seen ? !seen.has(gid) : true;
    seen?.add(gid);
    const text = g.parts.get("text") as any;
    if (!text) {
      for (const el of g.parts.values()) removed.add(el.id); // a leader without its note
      continue;
    }
    let d = g.data;
    const line = g.parts.get("line");
    const frame = g.parts.get("frame");
    const box: Box = { x: text.x, y: text.y, w: text.width, h: text.height };
    const change = line ? changeOf(d, linePoints(line as any), box, frame ? { x: frame.x, y: frame.y } : undefined) : { kind: "none" as const };
    let anchor = d.anchor;
    let tip = d.tip, elbow = d.elbow;
    if (change.kind === "all" && !copy) {
      // Dragged: the note goes where it was put; the tip stays on what it points at.
      elbow = { x: elbow.x + change.by.x, y: elbow.y + change.by.y };
      const p = resolveAnchor(anchor, (id) => byId.get(id));
      tip = p ? (index ? index.canonical(p) : p) : tip;
    } else if (change.kind === "all") {
      tip = { x: tip.x + change.by.x, y: tip.y + change.by.y };
      elbow = { x: elbow.x + change.by.x, y: elbow.y + change.by.y };
      anchor = anchorAt(tip, index, live);
    } else if (change.kind === "tip") {
      tip = index ? index.canonical(change.to) : change.to;
      anchor = anchorAt(tip, index, live);
    } else {
      if (change.kind === "elbow") elbow = change.to;
      if (d.reanchor) anchor = anchorAt(tip, index, live);
      const p = resolveAnchor(anchor, (id) => byId.get(id));
      if (p) tip = index ? index.canonical(p) : p; // its element gone: the tip stays put
    }
    const b = d.built;
    const stale =
      !b ||
      d.reanchor ||
      !line ||
      (!g.parts.get("arrow") && Math.hypot(tip.x - elbow.x, tip.y - elbow.y) > LEADER.arrowLength * 1.5) ||
      (d.frame !== "none" && !frame) ||
      Math.abs(b.text.w - box.w) > EPS ||
      Math.abs(b.text.h - box.h) > EPS ||
      Math.abs(b.text.x - box.x) > EPS ||
      Math.abs(b.text.y - box.y) > EPS;
    const movedTip = Math.hypot(tip.x - d.tip.x, tip.y - d.tip.y) > EPS || Math.hypot(elbow.x - d.elbow.x, elbow.y - d.elbow.y) > EPS;
    if (!stale && !movedTip && change.kind === "none") continue;
    d = { ...d, tip, elbow, anchor };
    const els = buildLeader(d, g.parts);
    // A part no longer drawn (the arrowhead of a leg grown too short) goes.
    const kept = new Set(els.map((e) => e.id));
    for (const el of g.parts.values()) if (!kept.has(el.id)) removed.add(el.id);
    for (const el of els) replaced.set(el.id, el);
  }
  if (!replaced.size && !removed.size) return 0;
  const elements = all.map((el) => (removed.has(el.id) ? newElementWith(el, { isDeleted: true }) : replaced.get(el.id) ?? el));
  const known = new Set(all.map((el) => el.id));
  for (const el of replaced.values()) if (!known.has(el.id)) elements.push(el);
  api.updateScene({ elements: ordered(elements), captureUpdate: capture });
  return replaced.size + removed.size;
}
