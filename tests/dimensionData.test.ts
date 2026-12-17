import { describe, expect, it } from "vitest";
import { migrate, newDimension, placing } from "../src/dimensionData";

describe("dimension data", () => {
  it("keeps the offset, and a linear dimension's axis, from where it was placed", () => {
    const d = newDimension("aligned", { x: 0, y: 0 }, { x: 100, y: 0 }, { x: 30, y: -40 })!;
    expect(d.offset).toBeCloseTo(-40);
    expect(placing(d)).toEqual({ x: 0, y: -40 });
    // The points move: the line stays 40 above them.
    expect(placing({ ...d, a: { x: 0, y: 100 }, b: { x: 100, y: 100 } })).toEqual({ x: 0, y: 60 });
    const lin = newDimension("linear", { x: 0, y: 0 }, { x: 100, y: 40 }, { x: 140, y: 20 })!;
    expect(lin.axis).toBe("y");
    expect(lin.anchors.a).toEqual({ kind: "free", point: { x: 0, y: 0 } });
  });
  it("refuses a zero length, and reads the first prototype's dimensions", () => {
    expect(newDimension("aligned", { x: 1, y: 1 }, { x: 1, y: 1 }, { x: 5, y: 5 })).toBeNull();
    const old = { kind: "dimension", mode: "aligned", a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, c: { x: 50, y: -20 }, refs: { a: { elementId: "L", index: 0 } } };
    const d = migrate(old)!;
    expect(d.v).toBe(2);
    expect(d.anchors.a).toEqual({ kind: "vertex", el: "L", index: 0 });
    expect(d.anchors.b).toEqual({ kind: "free", point: { x: 100, y: 0 } });
    expect(d.offset).toBeCloseTo(-20);
  });
});
