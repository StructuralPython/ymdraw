/**
 * Leaders and callouts, as data and geometry: pure, so they are tested
 * without the editor. leaderElements.ts turns them into elements.
 *
 * A leader is a note with a line to what it is about: an arrowhead at the
 * tip, a straight leg to the elbow, then a short horizontal shoulder into the
 * text, on whichever side the elbow is. A callout is a leader whose text is
 * framed: a box (a note, a keynote), or a circle (a tag: a detail, a mark).
 *
 * The tip is anchored like a dimension's points (an end, a corner, a point
 * along a line), so it follows what it points at; the note stays where it was
 * put. Sizes are on paper (scene px), so a note prints the same at any scale.
 */
import { DIM } from "./dimension";
import { MM_PER_PX } from "./scale";
import type { Anchor, Point } from "./snap";

export type Frame = "none" | "box" | "circle";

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
  /** Where the leg meets the shoulder. */
  elbow: Point;
  built?: Built;
  /** Find what the tip is on again (it was moved apart from what it pointed at). */
  reanchor?: boolean;
}

export interface LeaderGeometry {
  /** Tip (or the arrowhead's base), elbow, end of the shoulder. */
  line: [Point, Point, Point];
  /** The arrowhead: tip, then the two corners of its base. None when the leg is too short. */
  arrow: [Point, Point, Point] | null;
  /** The text's top-left corner. */
  text: Point;
  /** A callout's frame (the circle's bounding square). */
  frame: Box | null;
  /** 1: the note is right of the elbow; -1: left. */
  side: 1 | -1;
}

/** The geometry of a leader whose text is w × h. */
export function leaderGeometry(tip: Point, elbow: Point, w: number, h: number, frame: Frame): LeaderGeometry {
  const side: 1 | -1 = elbow.x >= tip.x ? 1 : -1;
  const end = { x: elbow.x + side * LEADER.shoulder, y: elbow.y };
  let box: Box | null = null;
  let text: Point;
  if (frame === "box") {
    const bw = w + 2 * LEADER.pad, bh = h + 2 * LEADER.pad;
    const bx = side === 1 ? end.x : end.x - bw;
    box = { x: bx, y: elbow.y - bh / 2, w: bw, h: bh };
    text = { x: bx + LEADER.pad, y: elbow.y - h / 2 };
  } else if (frame === "circle") {
    const d = Math.max(LEADER.minCircle, Math.hypot(w, h) + LEADER.pad);
    const cx = end.x + (side * d) / 2;
    box = { x: cx - d / 2, y: elbow.y - d / 2, w: d, h: d };
    text = { x: cx - w / 2, y: elbow.y - h / 2 };
  } else {
    text = { x: side === 1 ? end.x + LEADER.gap : end.x - LEADER.gap - w, y: elbow.y - h / 2 };
  }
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
