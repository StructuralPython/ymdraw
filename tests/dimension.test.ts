import { describe, expect, it } from "vitest";
import { DIM, dimensionGeometry, linearDirection } from "../src/dimension";

const r = (p: { x: number; y: number }) => [Math.round(p.x * 100) / 100, Math.round(p.y * 100) / 100];

describe("dimension geometry", () => {
  it("places an aligned dimension through the placing point", () => {
    const g = dimensionGeometry({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 40, y: -30 }, "aligned")!;
    expect(g.length).toBe(100);
    expect(g.line.map(r)).toEqual([[0, -30], [100, -30]]);
    // Extension lines start a gap from the object and run past the dimension line.
    expect(r(g.ext[0][0])).toEqual([0, -DIM.gap].map((v) => Math.round(v * 100) / 100));
    expect(g.ext[0][1].y).toBeCloseTo(-30 - DIM.beyond);
    expect(g.text.angle).toBe(0);
    expect(g.text.at.y).toBeLessThan(-30); // text above the line
  });
  it("keeps text upright on a line drawn right to left", () => {
    const g = dimensionGeometry({ x: 100, y: 0 }, { x: 0, y: 0 }, { x: 50, y: -20 }, "aligned")!;
    expect(g.text.angle).toBeCloseTo(0);
    expect(g.length).toBe(100);
  });
  it("measures horizontally or vertically by where it is placed", () => {
    const a = { x: 0, y: 0 }, b = { x: 100, y: 40 };
    expect(linearDirection(a, b, { x: 50, y: -30 })).toEqual({ x: 1, y: 0 });
    expect(linearDirection(a, b, { x: 140, y: 20 })).toEqual({ x: 0, y: 1 });
    expect(dimensionGeometry(a, b, { x: 50, y: -30 }, "linear")!.length).toBe(100);
    expect(dimensionGeometry(a, b, { x: 140, y: 20 }, "linear")!.length).toBe(40);
  });
  it("ends in ticks: '/' as the value reads, 45° to the line, DIM.tick long, through the line's ends", () => {
    const g = dimensionGeometry({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 50, y: -20 }, "aligned")!;
    const [[p, q], [p2, q2]] = g.ticks;
    expect(Math.hypot(q.x - p.x, q.y - p.y)).toBeCloseTo(DIM.tick);
    // Bottom left to top right on screen (y down).
    expect(q.x - p.x).toBeGreaterThan(0);
    expect(q.y - p.y).toBeCloseTo(-(q.x - p.x));
    expect({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }).toEqual(expect.objectContaining({ x: expect.closeTo(g.line[0].x), y: expect.closeTo(g.line[0].y) }));
    expect((p2.x + q2.x) / 2).toBeCloseTo(g.line[1].x);
    // A vertical dimension reads up the page: its ticks lean the same way to the line.
    const v = dimensionGeometry({ x: 0, y: 0 }, { x: 0, y: 100 }, { x: -20, y: 50 }, "aligned")!;
    const [[vp, vq]] = v.ticks;
    expect(Math.abs(vq.x - vp.x)).toBeCloseTo(Math.abs(vq.y - vp.y));
  });
  it("a tick is this version's dimension end; an arrowhead isn't", async () => {
    const { isTick } = await import("../src/dimension");
    expect(isTick({ backgroundColor: "transparent", points: [[0, 0], [DIM.tick * Math.SQRT1_2, -DIM.tick * Math.SQRT1_2]] })).toBe(true);
    expect(isTick({ backgroundColor: "transparent", points: [[0, 0], [-9, 2], [0, 4]] })).toBe(false);
    expect(isTick({ backgroundColor: "#1e1e1e", polygon: true, points: [[0, 0], [9, -2], [9, 2], [0, 0]] })).toBe(false);
  });
  it("refuses a zero length", () => {
    expect(dimensionGeometry({ x: 5, y: 5 }, { x: 5, y: 5 }, { x: 9, y: 9 }, "aligned")).toBeNull();
  });
});

describe("dimension and leader elements", () => {
  it("a line's width and height are its points' extent", async () => {
    const { sized } = await import("../src/sized");
    const [v, h] = sized([{ type: "line", points: [[0, 0], [0, 80]], width: 100, height: 0 } as any, { type: "line", points: [[0, 0], [-30, 5], [10, -5]], width: 100, height: 0 } as any]);
    expect([v.width, v.height]).toEqual([0, 80]);
    expect([h.width, h.height]).toEqual([40, 10]);
  });
});
