import { describe, expect, it } from "vitest";
import { arrayCopies, arraySelection, attachCopies, offsetOf } from "../src/array";

const base = { angle: 0, strokeColor: "#000", backgroundColor: "transparent", fillStyle: "solid", strokeWidth: 1, strokeStyle: "solid", roughness: 0, opacity: 100, roundness: null, seed: 1, version: 1, versionNonce: 1, isDeleted: false, boundElements: null, updated: 1, link: null, locked: false, frameId: null, index: null, customData: undefined } as any;
const el = (id: string, x: number, y: number, extra: any = {}) => ({ ...base, id, type: "rectangle", x, y, width: 10, height: 10, groupIds: [], ...extra });

describe("array", () => {
  it("y is up, as in CAD", () => {
    expect(offsetOf({ axis: "x", spacing: 50, count: 3 }, 2)).toEqual({ x: 100, y: 0 });
    expect(offsetOf({ axis: "y", spacing: 50, count: 3 }, 1)).toEqual({ x: 0, y: -50 });
  });
  it("makes n copies at the spacing, each a nested group of its own", () => {
    // Two boxes grouped (inner g1), inside an outer group g2.
    const sel = [el("a", 0, 0, { groupIds: ["g1", "g2"] }), el("b", 20, 0, { groupIds: ["g1", "g2"] })];
    const copies = arrayCopies(sel, { axis: "x", spacing: 100, count: 3 });
    expect(copies.length).toBe(6);
    expect(copies.map((c) => c.x)).toEqual([100, 120, 200, 220, 300, 320]);
    // New group ids per copy, both levels, and nested the same way.
    const groups = copies.map((c) => c.groupIds.join(">"));
    expect(new Set(groups).size).toBe(3);
    expect(copies.every((c) => c.groupIds.length === 2 && !c.groupIds.includes("g1") && !c.groupIds.includes("g2"))).toBe(true);
    expect(new Set(copies.map((c) => c.id)).size).toBe(6);
  });
  it("a copied dimension measures the copied element, or stays fixed where it wasn't copied", () => {
    const dim = (id: string) => ({
      ...base, id, type: "line", x: 0, y: 0, width: 0, height: 0, points: [[0, 0], [1, 0]], groupIds: ["d"],
      customData: { ymdraw: { kind: "dimension", v: 2, mode: "aligned", a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, offset: -5, anchors: { a: { kind: "corner", el: "a", index: 0 }, b: { kind: "vertex", el: "other", index: 1 } } }, ymdrawPart: "line" },
    });
    const all = [el("a", 0, 0), dim("p1"), { ...dim("p2"), customData: { ...dim("p2").customData, ymdrawPart: "text" } }];
    const sel = arraySelection(all as any, new Set(["a", "p1"]));
    expect(sel.map((e) => e.id)).toEqual(["a", "p1", "p2"]); // the whole dimension
    const copies = arrayCopies(sel, { axis: "y", spacing: 30, count: 1 });
    const box = copies.find((c) => c.type === "rectangle")!;
    const d = (copies.find((c) => c.type === "line")!.customData as any).ymdraw;
    expect(d.anchors.a).toEqual({ kind: "corner", el: box.id, index: 0 });
    expect(d.anchors.b).toEqual({ kind: "free", point: { x: 10, y: -30 } });
    expect(d.a).toEqual({ x: 0, y: -30 });
  });

  it("a chain of copied dimensions attaches each free end to the joint it lands on", () => {
    const rim = el("rim", 0, 0, { width: 200, height: 100 });
    const joist = { ...base, id: "j", type: "line", x: 20, y: 0, width: 0, height: 100, points: [[0, 0], [0, 100]], groupIds: [] };
    const dim = { ...base, id: "d", type: "line", x: 0, y: 0, width: 0, height: 0, points: [[0, 0], [1, 0]], groupIds: ["dg"],
      customData: { ymdraw: { kind: "dimension", v: 2, mode: "aligned", a: { x: 0, y: 0 }, b: { x: 20, y: 0 }, offset: -10, anchors: { a: { kind: "corner", el: "rim", index: 0 }, b: { kind: "vertex", el: "j", index: 0 } } }, ymdrawPart: "line" } };
    const copies = attachCopies(arrayCopies([joist, dim] as any, { axis: "x", spacing: 20, count: 2 }), [rim, joist, dim] as any);
    const dims = copies.filter((c) => c.customData).map((c) => (c.customData as any).ymdraw.anchors);
    const joists = copies.filter((c) => !c.customData).map((c) => c.id);
    expect(dims[0].a).toEqual({ kind: "vertex", el: "j", index: 0 }); // the original joist
    expect(dims[1].a).toEqual({ kind: "vertex", el: joists[0], index: 0 }); // the first copy
    expect(dims[1].b).toEqual({ kind: "vertex", el: joists[1], index: 0 });
  });
});
