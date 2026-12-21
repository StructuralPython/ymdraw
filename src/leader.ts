/**
 * Leaders and callouts, as data and geometry: pure, so they are tested
 * without the editor. leaderElements.ts turns them into elements.
 *
 * A leader is a note with a line to what it is about: an arrowhead at the
 * tip, a straight leg to the elbow, then a short horizontal shoulder into the
 * text, on whichever side the elbow is. A callout is a leader whose text is
 * framed: a box (a note, a keynote), or a circle (a tag: a detail, a mark).
 * A note that is above or below the tip (the tip within its width) has no
 * shoulder: the leg meets the middle of its bottom or top edge.
 *
 * The note stays where it is put: placeNote works out where the leg meets it
 * from where it is, so a note dragged across the tip goes from one side to
 * the middle to the other side without jumping.
 *
 * The tip is anchored like a dimension's points (an end, a corner, a point
 * along a line), so it follows what it points at; the note stays where it was
 * put. Sizes are on paper (scene px), so a note prints the same at any scale.
 */
import { DIM } from "./dimension";
import { MM_PER_PX } from "./scale";
import type { Anchor, Point } from "./snap";

export type Frame = "none" | "box" | "circle";
/** Where the leg meets a note above or below the tip. */
export type Attach = "top" | "bottom";

export const LEADER = {
  shoulder: 4 / MM_PER_PX, // the horizontal bit into the text
  gap: 1 / MM_PER_PX, // shoulder to unframed text
  pad: 1.2 / MM_PER_PX, // text to its box
  minCircle: 7 / MM_PER_PX, // a tag's smallest circle
  arrowLength: DIM.arrowLength,
  arrowWidth: DIM.arrowWidth,
  fontSize: DIM.fontSize,
};

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Where the parts were when last built: what was dragged is told from what wasn't. */
export interface Built {
  line: Point[];
  text: Box;
  frame?: Point;
}

export interface LeaderData {
  kind: "leader";
  v: 1;
  frame: Frame;
  /** What the tip is on. */
  anchor: Anchor;
  /** Where the tip was last built: used while the anchor's element is gone. */
  tip: Point;
  /** Where the leg meets the shoulder (or, with 'attach', the note's edge). */
  elbow: Point;
  /** The leg meets the middle of the note's top or bottom edge: the tip is below or above it. */
  attach?: Attach;
  built?: Built;
  /** Find what the tip is on again (it was moved apart from what it pointed at). */
  reanchor?: boolean;
}

export interface LeaderGeometry {
  /** Tip (or the arrowhead's base), elbow, end of the shoulder (the elbow again with no shoulder). */
  line: [Point, Point, Point];
  /** The arrowhead: tip, then the two corners of its base. None when the leg is too short. */
  arrow: [Point, Point, Point] | null;
  /** The text's top-left corner. */
  text: Point;
  /** A callout's frame (the circle's bounding square). */
  frame: Box | null;
  /** 1: the note is right of the elbow; -1: left; 0: above or below it (no shoulder). */
  side: 1 | -1 | 0;
}

/** The size of the note's outline around text w × h: a box, a tag's circle, or the text and its gap. */
function outline(w: number, h: number, frame: Frame): { w: number; h: number } {
  if (frame === "box") return { w: w + 2 * LEADER.pad, h: h + 2 * LEADER.pad };
  if (frame === "circle") {
    const d = Math.max(LEADER.minCircle, Math.hypot(w, h) + LEADER.pad);
    return { w: d, h: d };
  }
  return { w: w + 2 * LEADER.gap, h: h + 2 * LEADER.gap };
}

/** The geometry of a leader whose text is w × h. */
export function leaderGeometry(tip: Point, elbow: Point, w: number, h: number, frame: Frame, attach?: Attach): LeaderGeometry {
  const side: 1 | -1 | 0 = attach ? 0 : elbow.x >= tip.x ? 1 : -1;
  const end = side === 0 ? elbow : { x: elbow.x + side * LEADER.shoulder, y: elbow.y };
  // The note's outline, from the end of the shoulder (or the edge the leg meets).
  const o = outline(w, h, frame);
  const ox = side === 1 ? end.x : side === -1 ? end.x - o.w : end.x - o.w / 2;
  const oy = side !== 0 ? end.y - o.h / 2 : attach === "bottom" ? end.y - o.h : end.y;
  const box: Box | null = frame === "none" ? null : { x: ox, y: oy, w: o.w, h: o.h };
  const text = { x: ox + (o.w - w) / 2, y: oy + (o.h - h) / 2 };
  const leg = { x: tip.x - elbow.x, y: tip.y - elbow.y };
  const len = Math.hypot(leg.x, leg.y);
  let arrow: LeaderGeometry["arrow"] = null;
  let start = tip;
  if (len > LEADER.arrowLength * 1.5) {
    const u = { x: leg.x / len, y: leg.y / len };
    const n = { x: -u.y, y: u.x };
    const base = { x: tip.x - u.x * LEADER.arrowLength, y: tip.y - u.y * LEADER.arrowLength };
    const half = LEADER.arrowWidth / 2;
    arrow = [tip, { x: base.x + n.x * half, y: base.y + n.y * half }, { x: base.x - n.x * half, y: base.y - n.y * half }];
    start = base; // the leg stops at the arrowhead, so its stroke doesn't poke past the tip
  }
  return { line: [start, elbow, end], arrow, text, frame: box, side };
}

/**
 * Where the leg meets a note whose text (w × h) is at 'text' (its top-left
 * corner): the shoulder on the side toward the tip, or, when the tip is
 * within the note's width (and its shoulders), the middle of the edge that
 * faces it. leaderGeometry draws the text back where it was.
 */
export function placeNote(tip: Point, text: Point, w: number, h: number, frame: Frame): { elbow: Point; attach?: Attach } {
  const o = outline(w, h, frame);
  const cx = text.x + w / 2, cy = text.y + h / 2;
  const left = cx - o.w / 2, right = cx + o.w / 2;
  if (left - LEADER.shoulder >= tip.x) return { elbow: { x: left - LEADER.shoulder, y: cy } };
  if (right + LEADER.shoulder < tip.x) return { elbow: { x: right + LEADER.shoulder, y: cy } };
  return tip.y >= cy ? { elbow: { x: cx, y: cy + o.h / 2 }, attach: "bottom" } : { elbow: { x: cx, y: cy - o.h / 2 }, attach: "top" };
}

/** A new leader from its tip (and what it is on) and its elbow. */
export function newLeader(tip: Point, elbow: Point, frame: Frame, anchor?: Anchor): LeaderData {
  return { kind: "leader", v: 1, frame, anchor: anchor ?? { kind: "free", point: tip }, tip, elbow };
}

export const leaderOf = (el: { customData?: any }): LeaderData | null => {
  const d = el.customData?.ymdraw;
  return d?.kind === "leader" && d.v === 1 ? d : null;
};

const EPS = 1e-6;
const moved = (p: Point, q: Point) => ({ x: p.x - q.x, y: p.y - q.y });
const far = (v: Point) => Math.hypot(v.x, v.y) > EPS;
const same = (a: Point, b: Point) => !far(moved(a, b));

export type Change =
  | { kind: "none" }
  /** The whole leader moved (or is a copy): tip and elbow by 'by', and the tip is anchored again. */
  | { kind: "all"; by: Point }
  /** The tip was dragged (the line's first point): it goes there and is anchored again. */
  | { kind: "tip"; to: Point }
  /** The note was dragged (its text, frame or elbow): the elbow goes with it. */
  | { kind: "elbow"; to: Point };

/**
 * What the user did to a leader since it was built, from where its parts are
 * now: 'line' the line's points, 'text' the text's box, 'frame' the frame's
 * corner (if it has one). A text that changed size was edited, not moved.
 */
export function changeOf(d: LeaderData, line: Point[], text: Box, frame?: Point): Change {
  const b = d.built;
  if (!b || line.length !== b.line.length) return { kind: "none" };
  const lm = line.map((p, i) => moved(p, b.line[i]));
  const sized = Math.abs(text.w - b.text.w) > EPS || Math.abs(text.h - b.text.h) > EPS;
  const tm = moved(text, b.text);
  const fm = frame && b.frame ? moved(frame, b.frame) : null;
  const lineMoved = lm.some(far);
  if (lineMoved && lm.every((v) => same(v, lm[0]))) {
    // The line moved bodily: with its note, the leader moved; a line dragged on its own is put back.
    const withNote = sized || same(tm, lm[0]);
    return withNote && (!fm || same(fm, lm[0])) ? { kind: "all", by: lm[0] } : { kind: "none" };
  }
  if (lineMoved) {
    if (far(lm[0]) && !lm.slice(1).some(far)) return { kind: "tip", to: line[0] };
    if (far(lm[1]) && !far(lm[0])) return { kind: "elbow", to: line[1] };
    return { kind: "none" };
  }
  if (!sized && far(tm)) return { kind: "elbow", to: { x: d.elbow.x + tm.x, y: d.elbow.y + tm.y } };
  if (fm && far(fm)) return { kind: "elbow", to: { x: d.elbow.x + fm.x, y: d.elbow.y + fm.y } };
  return { kind: "none" };
}
