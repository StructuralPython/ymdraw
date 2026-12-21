import { describe, expect, it } from "vitest";
import { lockedAxis, SnapMemory, trackedOrtho, trackedResize } from "../src/snapMemory";

describe("snap tracking: points found on the way are remembered for the drag", () => {
  it("remembers each point once, and finds the one level with the pointer", () => {
    const m = new SnapMemory();
    m.remember({ x: 500, y: 300 });
    m.remember({ x: 500, y: 300 });
    m.remember({ x: 800, y: 306 });
    expect(m.size).toBe(2);
    expect(m.along("y", 304, 12)).toEqual({ x: 800, y: 306, kind: undefined });
    expect(m.along("y", 330, 12)).toBeNull();
    m.clear();
    expect(m.along("y", 300, 12)).toBeNull();
  });

  it("a rectangle's bottom edge goes level with a point far to the side, while the pointer is level with it", () => {
    // Box 100..200 × 0..100, dragged by its bottom handle from (150, 108).
    const m = new SnapMemory();
    const origin = { x: 150, y: 108 }, edge = { x: 200, y: 100 };
    expect(trackedResize(origin, { x: 150, y: 150 }, edge, "s", m, 12)).toBeNull();
    m.remember({ x: 900, y: 240 }); // the pointer went over there and snapped
    // Back near the box, level with it (within 12): the edge is at 240.
    const t = trackedResize(origin, { x: 160, y: 236 }, edge, "s", m, 12)!;
    expect(t.pointer).toEqual({ x: 160, y: 108 + 140 });
    expect(t.used).toEqual([{ x: 900, y: 240 }]);
    // Out of level: the drag is free again; back in: it holds again.
    expect(trackedResize(origin, { x: 160, y: 270 }, edge, "s", m, 12)).toBeNull();
    expect(trackedResize(origin, { x: 400, y: 245 }, edge, "s", m, 12)?.pointer.y).toBe(248);
  });

  it("the nearest of several wins; a corner takes each axis from its own point", () => {
    const m = new SnapMemory();
    m.remember({ x: 900, y: 240 });
    m.remember({ x: 50, y: 250 });
    m.remember({ x: 330, y: 700 });
    expect(trackedResize({ x: 150, y: 108 }, { x: 150, y: 248 }, { x: 200, y: 100 }, "s", m, 12)?.used).toEqual([{ x: 50, y: 250 }]);
    const c = trackedResize({ x: 200, y: 100 }, { x: 325, y: 243 }, { x: 200, y: 100 }, "se", m, 12)!;
    expect(c.pointer).toEqual({ x: 330, y: 240 });
    // An edge handle ignores the other axis.
    expect(trackedResize({ x: 207, y: 50 }, { x: 328, y: 50 }, { x: 200, y: 100 }, "e", m, 12)?.pointer).toEqual({ x: 337, y: 50 });
  });

  it("a Shift line's point goes level with a remembered point, staying on its axis", () => {
    const m = new SnapMemory();
    const from = { x: 0, y: 0 };
    m.remember({ x: 300, y: -500 });
    // Horizontal, the pointer level with x 300 (within 12): the end is at x 300.
    expect(trackedOrtho({ x: 295, y: 20 }, { x: 295, y: 20 }, from, "x", m, 12)).toEqual({ point: { x: 300, y: 0 }, used: { x: 300, y: -500 } });
    expect(trackedOrtho({ x: 250, y: 20 }, { x: 250, y: 20 }, from, "x", m, 12)).toEqual({ point: { x: 250, y: 0 }, used: null });
  });

  it("a Shift drag keeps its direction once away from its start, so the pointer can go off to the side", () => {
    let d = lockedAxis({ x: 10, y: 2 }, { x: 0, y: 0 }, null, 36);
    expect(d).toEqual({ axis: "x", locked: null }); // near the start: not yet decided
    d = lockedAxis({ x: 60, y: 5 }, { x: 0, y: 0 }, d.locked, 36);
    expect(d).toEqual({ axis: "x", locked: "x" });
    // Far up and to the side, to find a point: still horizontal.
    expect(lockedAxis({ x: 300, y: -500 }, { x: 0, y: 0 }, d.locked, 36).axis).toBe("x");
    // Back near the start: free to turn.
    expect(lockedAxis({ x: 3, y: 20 }, { x: 0, y: 0 }, "x", 36)).toEqual({ axis: "y", locked: null });
  });
});
