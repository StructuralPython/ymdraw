import { describe, expect, it } from "vitest";
import { closestOnSegment, findSnap, intersect, linePoints, resolveAnchor, SNAP_KINDS, type SnapElement, type SnapKind } from "../src/snap";

const all = new Set<SnapKind>(SNAP_KINDS.map((k) => k.kind));
const line = (id: string, x: number, y: number, pts: [number, number][], angle = 0): SnapElement => ({ id, type: "line", x, y, width: 0, height: 0, angle, points: pts });
const rect = (id: string, x: number, y: number, w: number, h: number, angle = 0): SnapElement => ({ id, type: "rectangle", x, y, width: w, height: h, angle });
const q = (extra = {}) => ({ zoom: 1, kinds: all, ...extra });

describe("snaps", () => {
  it("finds endpoints, midpoints and a rectangle's centre", () => {
    const els = [line("l", 0, 0, [[0, 0], [100, 0]]), rect("r", 200, 0, 100, 50)];
    expect(findSnap({ x: 3, y: 4 }, els, q())).toMatchObject({ kind: "end", point: { x: 0, y: 0 }, anchor: { kind: "vertex", el: "l", index: 0 } });
    expect(findSnap({ x: 52, y: 3 }, els, q())).toMatchObject({ kind: "mid", point: { x: 50, y: 0 } });
    expect(findSnap({ x: 251, y: 26 }, els, q())).toMatchObject({ kind: "cen", point: { x: 250, y: 25 } });
    expect(findSnap({ x: 150, y: 150 }, els, q())).toBeNull();
  });
  it("prefers an endpoint over a slightly nearer midpoint", () => {
    const els = [line("a", 0, 0, [[0, 0], [16, 0]])];
    // 7 px from the midpoint (8,0), 9 px from the end (16,0): within the radius, the end wins.
    expect(findSnap({ x: 15, y: 7 }, els, q())?.kind).toBe("end");
  });
  it("finds where two lines cross", () => {
    const els = [line("a", 0, 0, [[0, 0], [100, 100]]), line("b", 0, 100, [[0, 0], [100, -100]])];
    expect(findSnap({ x: 53, y: 48 }, els, q())).toMatchObject({ kind: "int", point: { x: 50, y: 50 } });
  });
  it("finds the foot of a perpendicular from the point drawn from", () => {
    const els = [line("a", 0, 0, [[0, 0], [100, 0]])];
    const s = findSnap({ x: 31, y: 5 }, els, q({ from: { x: 30, y: 80 }, kinds: new Set<SnapKind>(["per", "nea"]) }));
    expect(s).toMatchObject({ kind: "per", point: { x: 30, y: 0 } });
  });
  it("leaves out the points that are moving", () => {
    const els = [line("a", 0, 0, [[0, 0], [100, 0], [100, 100]])];
    // The point being dragged (index 2) and its segment don't attract.
    expect(findSnap({ x: 99, y: 97 }, els, q({ exclude: [{ elementId: "a", indices: [2] }] }))).toBeNull();
    expect(findSnap({ x: 99, y: 3 }, els, q({ exclude: [{ elementId: "a", indices: [2] }] }))?.kind).toBe("end");
    expect(findSnap({ x: 99, y: 3 }, els, q({ exclude: [{ elementId: "a", indices: null }] }))).toBeNull();
  });
  it("uses the element's rotation, and the zoom for the radius", () => {
    const r = rect("r", 0, 0, 100, 0, Math.PI / 2); // a vertical 100 px edge about (50, 0)
    expect(findSnap({ x: 51, y: -49 }, [r], q())).toMatchObject({ kind: "end" });
    expect(findSnap({ x: 3, y: 0 }, [line("l", 0, 0, [[0, 0], [100, 0]])], q({ zoom: 0.1, kinds: new Set<SnapKind>(["end"]) }))?.kind).toBe("end");
    expect(findSnap({ x: 30, y: 0 }, [line("l", 0, 0, [[0, 0], [100, 0]])], q({ zoom: 1, kinds: new Set<SnapKind>(["end"]) }))).toBeNull();
    expect(linePoints(line("l", 10, 10, [[0, 0], [20, 0]], Math.PI)).map((p) => [Math.round(p.x), Math.round(p.y)])).toEqual([[30, 10], [10, 10]]);
  });
  it("ignores ymdraw's own dimensions", () => {
    const dim = { ...line("d", 0, 0, [[0, 0], [100, 0]]), customData: { ymdraw: { kind: "dimension" } } };
    expect(findSnap({ x: 1, y: 1 }, [dim], q())).toBeNull();
  });
  it("has the geometry right", () => {
    expect(intersect({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: -5 }, { x: 5, y: 5 })).toEqual({ x: 5, y: 0 });
    expect(intersect({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 1 }, { x: 10, y: 1 })).toBeNull();
    expect(closestOnSegment({ x: 20, y: 5 }, { x: 0, y: 0 }, { x: 10, y: 0 }).point).toEqual({ x: 10, y: 0 });
  });
});

describe("anchors", () => {
  const byId = (els: SnapElement[]) => (id: string) => els.find((e) => e.id === id);
  it("each snap says what it is on, and finds it again after the element moves", () => {
    const l = line("l", 0, 0, [[0, 0], [100, 0]]);
    const r = rect("r", 200, 0, 100, 50);
    const els = [l, r];
    const picks = [
      [{ x: 99, y: 1 }, "vertex"],
      [{ x: 51, y: 2 }, "mid"],
      [{ x: 301, y: 49 }, "corner"],
      [{ x: 250, y: 26 }, "cen"],
    ] as const;
    const moved = [{ ...l, x: 10, y: 20 }, { ...r, x: 210, y: 20, width: 120 }];
    for (const [p, kind] of picks) {
      const s = findSnap(p, els, q())!;
      expect(s.anchor?.kind).toBe(kind);
      // Where it is once both elements moved (and the box got wider).
      const at = resolveAnchor(s.anchor!, byId(moved))!;
      const again = findSnap({ x: s.point.x + 10 + (kind === "corner" ? 20 : kind === "cen" ? 10 : 0), y: s.point.y + 20 }, moved, q());
      expect(at.x).toBeCloseTo(again!.point.x);
      expect(at.y).toBeCloseTo(again!.point.y);
    }
  });
  it("an intersection follows both lines, past their ends; a point along a line keeps its fraction", () => {
    const a = line("a", 0, 0, [[0, 0], [100, 100]]), b = line("b", 0, 100, [[0, 0], [100, -100]]);
    const s = findSnap({ x: 52, y: 49 }, [a, b], q())!;
    expect(s.anchor).toEqual({ kind: "int", a: { el: "a", seg: 0 }, b: { el: "b", seg: 0 } });
    // b slides right by 60: the lines' crossing moves to (80, 80), now past b's segment? No: still on it.
    const p = resolveAnchor(s.anchor!, byId([a, { ...b, x: 60 }]))!;
    expect([p.x, p.y]).toEqual([80, 80]);
    const on = findSnap({ x: 25, y: 5 }, [line("l", 0, 0, [[0, 0], [100, 0]])], q({ kinds: new Set<SnapKind>(["nea"]) }))!;
    expect(on.anchor).toMatchObject({ kind: "on", el: "l", seg: 0, t: 0.25 });
    expect(resolveAnchor(on.anchor!, byId([line("l", 0, 0, [[0, 0], [200, 0]])]))).toEqual({ x: 50, y: 0 });
  });
  it("a deleted element, or a line that lost the point, has no anchor point", () => {
    expect(resolveAnchor({ kind: "vertex", el: "l", index: 2 }, byId([line("l", 0, 0, [[0, 0], [1, 0]])]))).toBeNull();
    expect(resolveAnchor({ kind: "cen", el: "gone" }, byId([]))).toBeNull();
    expect(resolveAnchor({ kind: "free", point: { x: 1, y: 2 } }, byId([]))).toEqual({ x: 1, y: 2 });
  });
});
