import { describe, expect, it } from "vitest";
import { changeOf, LEADER, leaderGeometry, newLeader, placeNote, type Frame, type LeaderData } from "../src/leader";

const tip = { x: 0, y: 0 };

describe("leader geometry", () => {
  it("a note right of the tip: leg, shoulder to the right, text after a gap, arrowhead at the tip", () => {
    const g = leaderGeometry(tip, { x: 100, y: -60 }, 50, 16, "none");
    expect(g.side).toBe(1);
    expect(g.line[1]).toEqual({ x: 100, y: -60 });
    expect(g.line[2]).toEqual({ x: 100 + LEADER.shoulder, y: -60 });
    expect(g.text).toEqual({ x: 100 + LEADER.shoulder + LEADER.gap, y: -68 });
    // The leg runs to the tip: it is the shaft of an open arrowhead, whose barbs reach back along it.
    expect(g.line[0]).toEqual(tip);
    const [at, b1, b2] = g.arrow!;
    expect(at).toEqual(tip);
    const mid = { x: (b1.x + b2.x) / 2, y: (b1.y + b2.y) / 2 };
    expect(Math.hypot(mid.x, mid.y)).toBeCloseTo(LEADER.arrowLength);
    expect(mid.y / mid.x).toBeCloseTo(-0.6);
    expect(Math.hypot(b1.x - b2.x, b1.y - b2.y)).toBeCloseTo(LEADER.arrowWidth);
  });
  it("a note left of the tip ends at the shoulder", () => {
    const g = leaderGeometry(tip, { x: -100, y: 40 }, 50, 16, "none");
    expect(g.side).toBe(-1);
    expect(g.text.x + 50).toBeCloseTo(-100 - LEADER.shoulder - LEADER.gap);
  });
  it("a callout's box starts at the shoulder; a tag's circle fits its text", () => {
    const b = leaderGeometry(tip, { x: 100, y: 0 }, 50, 16, "box");
    expect(b.frame).toEqual({ x: 100 + LEADER.shoulder, y: -8 - LEADER.pad, w: 50 + 2 * LEADER.pad, h: 16 + 2 * LEADER.pad });
    expect(b.text.x).toBeCloseTo(b.frame!.x + LEADER.pad);
    const c = leaderGeometry(tip, { x: 100, y: 0 }, 14, 16, "circle");
    expect(c.frame!.w).toBe(LEADER.minCircle); // a short mark: the smallest circle
    expect(c.frame!.x).toBeCloseTo(100 + LEADER.shoulder);
    expect(c.text.x + 7).toBeCloseTo(c.frame!.x + c.frame!.w / 2); // centred
    const wide = leaderGeometry(tip, { x: 100, y: 0 }, 60, 16, "circle");
    expect(wide.frame!.w).toBeGreaterThan(Math.hypot(60, 16));
  });
  it("no arrowhead on a leg shorter than one and a half arrowheads", () => {
    expect(leaderGeometry(tip, { x: LEADER.arrowLength, y: 0 }, 10, 10, "none").arrow).toBeNull();
  });
});

describe("what was moved", () => {
  const built = (d: LeaderData): LeaderData => {
    const g = leaderGeometry(d.tip, d.elbow, 50, 16, d.frame);
    return { ...d, built: { line: g.line, text: { x: g.text.x, y: g.text.y, w: 50, h: 16 }, frame: g.frame ? { x: g.frame.x, y: g.frame.y } : undefined } };
  };
  const d = built(newLeader(tip, { x: 100, y: -60 }, "box"));
  const b = d.built!;
  const shift = (p: { x: number; y: number }, dx: number, dy: number) => ({ x: p.x + dx, y: p.y + dy });
  it("nothing", () => expect(changeOf(d, b.line, b.text, b.frame)).toEqual({ kind: "none" }));
  it("the whole leader (a move or a copy)", () => {
    expect(changeOf(d, b.line.map((p) => shift(p, 5, 7)), { ...shift(b.text, 5, 7), w: 50, h: 16 }, shift(b.frame!, 5, 7))).toEqual({ kind: "all", by: { x: 5, y: 7 } });
  });
  it("the note alone moves the elbow", () => {
    const near = (c: any, x: number, y: number) => {
      expect(c.kind).toBe("elbow");
      expect(c.to.x).toBeCloseTo(x);
      expect(c.to.y).toBeCloseTo(y);
    };
    near(changeOf(d, b.line, { ...shift(b.text, 10, -4), w: 50, h: 16 }, b.frame), 110, -64);
    near(changeOf(d, b.line, b.text, shift(b.frame!, -3, 2)), 97, -58);
  });
  it("the line's first point re-points the tip; its middle point is the elbow", () => {
    expect(changeOf(d, [{ x: 20, y: 30 }, b.line[1], b.line[2]], b.text, b.frame)).toEqual({ kind: "tip", to: { x: 20, y: 30 } });
    expect(changeOf(d, [b.line[0], { x: 90, y: -50 }, b.line[2]], b.text, b.frame)).toEqual({ kind: "elbow", to: { x: 90, y: -50 } });
  });
  it("edited text (a new size) is not a move", () => {
    expect(changeOf(d, b.line, { ...b.text, w: 80 }, b.frame)).toEqual({ kind: "none" });
  });
  it("the line dragged off on its own is put back", () => {
    expect(changeOf(d, b.line.map((p) => shift(p, 5, 0)), b.text, b.frame)).toEqual({ kind: "none" });
  });
});

describe("where the leg meets the note", () => {
  const frames: Frame[] = ["none", "box", "circle"];
  it("a note above the tip, within its width: the middle of its bottom edge, no shoulder", () => {
    for (const frame of frames) {
      const p = placeNote(tip, { x: -25, y: -80 }, 50, 16, frame);
      expect(p.attach).toBe("bottom");
      expect(p.elbow.x).toBeCloseTo(0);
      const g = leaderGeometry(tip, p.elbow, 50, 16, frame, p.attach);
      expect(g.side).toBe(0);
      expect(g.line[2]).toEqual(g.line[1]);
      expect(g.text.x).toBeCloseTo(-25);
      expect(g.text.y).toBeCloseTo(-80);
      // The edge is under the text (and its frame).
      expect(p.elbow.y).toBeGreaterThan(-80 + 16 - 1e-9);
      if (g.frame) expect(g.frame.y + g.frame.h).toBeCloseTo(p.elbow.y);
    }
  });
  it("a note below the tip: the middle of its top edge", () => {
    const p = placeNote(tip, { x: -10, y: 60 }, 50, 16, "box");
    expect(p.attach).toBe("top");
    const g = leaderGeometry(tip, p.elbow, 50, 16, "box", p.attach);
    expect(g.frame!.y).toBeCloseTo(p.elbow.y);
    expect(g.text).toEqual({ x: expect.closeTo(-10), y: expect.closeTo(60) });
  });
  it("a note dragged across the tip stays where it is put: right, then the middle, then left", () => {
    for (const frame of frames) {
      const sides: number[] = [];
      for (let x = 60; x >= -120; x -= 0.5) {
        const p = placeNote(tip, { x, y: -60 }, 50, 16, frame);
        const g = leaderGeometry(tip, p.elbow, 50, 16, frame, p.attach);
        expect(g.text.x).toBeCloseTo(x);
        expect(g.text.y).toBeCloseTo(-60);
        if (sides[sides.length - 1] !== g.side) sides.push(g.side);
      }
      expect(sides).toEqual([1, 0, -1]);
    }
  });
  it("a note beside the tip keeps the shoulder it had", () => {
    const g = leaderGeometry(tip, { x: 100, y: -60 }, 50, 16, "none");
    expect(placeNote(tip, g.text, 50, 16, "none")).toEqual({ elbow: { x: expect.closeTo(100), y: expect.closeTo(-60) } });
    const l = leaderGeometry(tip, { x: -100, y: 40 }, 50, 16, "circle");
    expect(placeNote(tip, l.text, 50, 16, "circle").elbow.x).toBeCloseTo(-100);
  });
});
