import { describe, expect, it } from "vitest";
import { alignOffset, apply, centerOffset, centroidOf, extentsOf, outlineOf, transformElement, pivotMarks, worldToScene } from "../src/transform";

const base = { angle: 0, isDeleted: false } as any;
const rect = (id: string, x: number, y: number, w: number, h: number) => ({ ...base, id, type: "rectangle", x, y, width: w, height: h });
const line = (id: string, pts: [number, number][]) => ({ ...base, id, type: "line", x: 0, y: 0, width: 0, height: 0, points: pts });
const r = (p: { x: number; y: number }) => ({ x: Math.round(p.x * 1e6) / 1e6 + 0, y: Math.round(p.y * 1e6) / 1e6 + 0 });

describe("transforms (sectionproperties' conventions, y up)", () => {
  it("shift_section: y up is the scene's -y", () => {
    expect(apply(worldToScene({ kind: "shift", x: 10, y: 5 }), { x: 0, y: 0 })).toEqual({ x: 10, y: -5 });
  });
  it("rotate_section: a positive angle is counter-clockwise on paper", () => {
    // (1, 0) on paper, turned 90° CCW about the origin, is (0, 1) on paper: the scene's (0, -1).
    const op = worldToScene({ kind: "rotate", degrees: 90, about: { x: 0, y: 0 } });
    expect(r(apply(op, { x: 1, y: 0 }))).toEqual({ x: 0, y: -1 });
  });
  it("mirror_section: axis 'x' mirrors across the x axis (up becomes down)", () => {
    expect(apply({ kind: "mirror", axis: "x", about: { x: 0, y: 10 } }, { x: 3, y: 4 })).toEqual({ x: 3, y: 16 });
    expect(apply({ kind: "mirror", axis: "y", about: { x: 10, y: 0 } }, { x: 3, y: 4 })).toEqual({ x: 17, y: 4 });
  });
  it("a shape turns about the point; a mirrored line has its points mirrored", () => {
    const sq = rect("s", 0, 0, 10, 10);
    const turned = transformElement(sq, worldToScene({ kind: "rotate", degrees: 90, about: { x: 0, y: 0 } }));
    expect(r({ x: turned.x as number, y: turned.y as number })).toEqual({ x: 0, y: -10 }); // centre (5,5) -> (5,-5)
    expect(turned.angle).toBeCloseTo((3 * Math.PI) / 2);
    const l = line("l", [[0, 0], [10, 0], [10, 5]]);
    const m = transformElement(l, { kind: "mirror", axis: "y", about: { x: 0, y: 0 } });
    expect(m.points).toEqual([[0, 0], [-10, 0], [-10, 5]]);
    // Text and shapes stay readable: mirrored, a turned box takes the opposite angle.
    expect(transformElement({ ...sq, angle: 0.3 }, { kind: "mirror", axis: "x", about: { x: 0, y: 0 } }).angle).toBeCloseTo(2 * Math.PI - 0.3);
  });
  it("align_to: against the other's side, or inside it with inner", () => {
    const self = extentsOf([rect("a", 0, 0, 10, 20)])!; // paper: x 0..10, y -20..0
    const other = extentsOf([rect("b", 100, 100, 50, 50)])!; // paper: x 100..150, y -150..-100
    expect(alignOffset(self, other, "left")).toEqual({ x: 90, y: 0 }); // self's right edge to other's left
    expect(alignOffset(self, other, "right")).toEqual({ x: 150, y: 0 });
    expect(alignOffset(self, other, "left", true)).toEqual({ x: 100, y: 0 });
    // top: self's bottom (paper -20) to other's top (paper -100): down 80 on paper, +80 in the scene
    expect(alignOffset(self, other, "top")).toEqual({ x: 0, y: 80 });
    expect(alignOffset(self, other, "bottom")).toEqual({ x: 0, y: 150 }); // self's top (0) to other's bottom (-150)
    expect(alignOffset(self, { x: 5, y: -30 }, "top")).toEqual({ x: 0, y: -50 }); // to a point 30 up the page: self's bottom (-20) rises 50
  });
  it("align_center: centroid onto centroid; areas count before lines", () => {
    const L = [rect("a", 0, 0, 10, 10), rect("b", 10, 0, 30, 10)]; // areas 100 at 5, 300 at 25
    expect(r(centroidOf(L)!)).toEqual({ x: 20, y: 5 });
    expect(centroidOf([line("l", [[0, 0], [10, 0], [10, 30]])])).toEqual({ x: 8.75, y: 11.25 });
    expect(r(centroidOf([...L, line("l", [[0, 0], [1000, 0]])])!)).toEqual({ x: 20, y: 5 }); // the line doesn't count
    expect(centerOffset({ x: 20, y: 5 }, { x: 0, y: 0 })).toEqual({ x: -20, y: -5 });
  });
  it("an ellipse's extents are its own, not its box's when turned", () => {
    const e = { ...base, id: "e", type: "ellipse", x: 0, y: 0, width: 40, height: 10, angle: Math.PI / 2 };
    const x = extentsOf([e])!;
    expect([x.minX, x.maxX, x.minY, x.maxY].map((v) => Math.round(v * 100) / 100)).toEqual([15, 25, -15, 25]);
    expect(outlineOf(e).closed).toBe(true);
  });
});

describe("pivotMarks: where a rotation or mirror turns", () => {
  it("a cross at the point, and for a mirror the line across", () => {
    const m = pivotMarks({ kind: "mirror", axis: "y", about: { x: 10, y: 20 } }, 2);
    expect(m).toHaveLength(3);
    expect(m[0]).toEqual([{ x: 6, y: 20 }, { x: 14, y: 20 }]);
    // Across the y axis (left ↔ right): a vertical line through the point.
    expect(m[2].every((p) => p.x === 10)).toBe(true);
    expect(pivotMarks({ kind: "mirror", axis: "x", about: { x: 10, y: 20 } }, 1)[2].every((p) => p.y === 20)).toBe(true);
  });
  it("a rotation has only the cross; a shift none", () => {
    expect(pivotMarks({ kind: "rotate", angle: 1, about: { x: 0, y: 0 } }, 1)).toHaveLength(2);
    expect(pivotMarks({ kind: "shift", dx: 1, dy: 2 }, 1)).toEqual([]);
  });
});
