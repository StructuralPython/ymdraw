import { describe, expect, it } from "vitest";
import { closestOnSegment, findSnap, intersect, linePoints, SNAP_KINDS, type SnapElement, type SnapKind } from "../src/snap";

const all = new Set<SnapKind>(SNAP_KINDS.map((k) => k.kind));
const line = (id: string, x: number, y: number, pts: [number, number][], angle = 0): SnapElement => ({ id, type: "line", x, y, width: 0, height: 0, angle, points: pts });
const rect = (id: string, x: number, y: number, w: number, h: number, angle = 0): SnapElement => ({ id, type: "rectangle", x, y, width: w, height: h, angle });
const q = (extra = {}) => ({ zoom: 1, kinds: all, ...extra });

describe("snaps", () => {
  it("finds endpoints, midpoints and a rectangle's centre", () => {
    const els = [line("l", 0, 0, [[0, 0], [100, 0]]), rect("r", 200, 0, 100, 50)];
    expect(findSnap({ x: 3, y: 4 }, els, q())).toMatchObject({ kind: "end", point: { x: 0, y: 0 }, ref: { elementId: "l", index: 0 } });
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
