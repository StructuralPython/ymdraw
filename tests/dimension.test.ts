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
