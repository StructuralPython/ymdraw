import { describe, expect, it } from "vitest";
import { alignSnap, handleAt, moveSnap, ortho, ownBase, ownPoints, resizeSnap, shapeFromSize } from "../src/precise";
import { sceneLength, type DrawingScale } from "../src/scale";
import { SNAP_KINDS } from "../src/snap";

const ALL_KINDS = new Set(SNAP_KINDS.map((k) => k.kind));

const m50: DrawingScale = { paper: 1, world: 50, unit: "m", precision: 2 };
const ftin: DrawingScale = { paper: 1, world: 96, unit: "ft-in", precision: 4 };
const px = (mm: number, s = m50) => sceneLength(mm, s);

describe("Shift: orthogonal", () => {
  it("goes straight across or straight up, whichever is nearer", () => {
    expect(ortho({ x: 110, y: 13 }, { x: 0, y: 0 })).toEqual({ x: 110, y: 0 });
    expect(ortho({ x: -9, y: -80 }, { x: 0, y: 0 })).toEqual({ x: 0, y: -80 });
  });
});

describe("moving by a base point", () => {
  const base = { angle: 0, isDeleted: false } as any;
  const beam = { ...base, id: "beam", type: "line", x: 0, y: 100, width: 400, height: 0, points: [[0, 0], [400, 0]] };
  const joist = { ...base, id: "joist", type: "line", x: 50, y: 0, width: 0, height: 60, points: [[0, 0], [0, 60]] };
  it("the grabbed end lands exactly on the beam", () => {
    // Grabbed 3 px from the joist's bottom end; dropped 4 px from the beam's end.
    const m = moveSnap({ x: 52, y: 57 }, { x: 396, y: 103 }, [beam, joist], new Set(["joist"]), { zoom: 1, kinds: ALL_KINDS });
    expect(m!.base).toEqual({ x: 50, y: 60 });
    expect(m!.target.point).toEqual({ x: 400, y: 100 });
    // The pointer that puts the joist's end there: origin + (target − base).
    expect(m!.pointer).toEqual({ x: 52 + 350, y: 57 + 40 });
  });
  it("nothing to snap to: no change", () => {
    expect(moveSnap({ x: 52, y: 57 }, { x: 700, y: 700 }, [beam, joist], new Set(["joist"]), { zoom: 1, kinds: ALL_KINDS })).toBeNull();
  });
  it("never snaps to what is moving", () => {
    const m = moveSnap({ x: 50, y: 30 }, { x: 52, y: 31 }, [beam, joist], new Set(["joist"]), { zoom: 1, kinds: ALL_KINDS });
    expect(m).toBeNull();
  });
});

describe("sizes typed", () => {
  const at = { x: 100, y: 200 };
  it("a line: length and angle, counter-clockwise from →, y up", () => {
    const l = shapeFromSize("line", at, { length: "5", angle: "90" }, m50) as any;
    expect(l.points[1][0]).toBe(0);
    expect(l.points[1][1]).toBeCloseTo(-px(5000));
    const flat = shapeFromSize("line", at, { length: "12'", angle: "" }, ftin) as any;
    expect(flat.points[1]).toEqual([px(12 * 304.8, ftin), 0]);
  });
  it("a rectangle from its corner: width right, height up; negative goes the other way", () => {
    const r = shapeFromSize("rectangle", at, { width: "4", height: "2" }, m50) as any;
    expect(r).toMatchObject({ type: "rectangle", x: 100, width: px(4000), height: px(2000) });
    expect(r.y).toBeCloseTo(200 - px(2000));
    const neg = shapeFromSize("rectangle", at, { width: "-4", height: "-2" }, m50) as any;
    expect(neg.x).toBeCloseTo(100 - px(4000));
    expect(neg.y).toBe(200);
  });
  it("a circle by its diameter, an ellipse by a and b, centred on the point", () => {
    const c = shapeFromSize("circle", at, { diameter: "600mm" }, m50) as any;
    expect(c.width).toBeCloseTo(px(600));
    expect(c.x + c.width / 2).toBeCloseTo(100);
    const e = shapeFromSize("ellipse", at, { a: "2", b: "1" }, m50) as any;
    expect([e.width, e.height].map((v: number) => +v.toFixed(6))).toEqual([+(2 * px(2000)).toFixed(6), +(2 * px(1000)).toFixed(6)]);
    expect(e.y + e.height / 2).toBeCloseTo(200);
  });
  it("says what's wrong", () => {
    expect(shapeFromSize("line", at, { length: "" }, ftin)).toMatch(/Length: type a length, e.g. 12'-6"/);
    expect(shapeFromSize("circle", at, { diameter: "0" }, m50)).toMatch(/can't be zero/);
    expect(shapeFromSize("rectangle", at, { width: "3", height: "0" }, m50)).toMatch(/Height can't be zero/);
    expect(shapeFromSize("line", at, { length: "3", angle: "north" }, m50)).toMatch(/Angle/);
  });
});

describe("moving by hand: own points snap to the rest", () => {
  const base = { angle: 0, isDeleted: false } as any;
  const box = (id: string, x: number, y: number, w = 100, h = 60) => ({ ...base, id, type: "rectangle", x, y, width: w, height: h });
  const fixed = box("A", 0, 0);
  const grab = { x: 330, y: 230 }; // B's middle: not one of its points

  it("a corner snaps onto the other rectangle's corner", () => {
    const B = box("B", 300, 200);
    const own = ownPoints([fixed, B], new Set(["B"]));
    expect(ownBase(grab, [fixed, B], new Set(["B"]), 1)).toBeNull();
    // Moved so B's top-left lands 5 px off A's bottom-right (100, 60).
    const pointer = { x: grab.x + (105 - 300), y: grab.y + (63 - 200) };
    const m = alignSnap(grab, pointer, own, [fixed, B], new Set(["B"]), { zoom: 1, kinds: ALL_KINDS })!;
    expect(m.target.point).toEqual({ x: 100, y: 60 });
    expect(m.own).toEqual({ x: 300, y: 200 });
    expect(m.pointer).toEqual({ x: grab.x - 200, y: grab.y - 140 });
  });

  it("a corner snaps onto the other's centre", () => {
    const B = box("B", 300, 200, 40, 40);
    const own = ownPoints([fixed, B], new Set(["B"]));
    const pointer = { x: grab.x + (52 - 300), y: grab.y + (27 - 200) }; // top-left near A's centre (50, 30)
    const m = alignSnap(grab, pointer, own, [fixed, B], new Set(["B"]), { zoom: 1, kinds: ALL_KINDS })!;
    expect(m.target.kind).toBe("cen");
    expect(m.pointer).toEqual({ x: grab.x - 250, y: grab.y - 170 });
  });

  it("nothing near: no snap; and only the snaps turned on", () => {
    const B = box("B", 300, 200);
    const own = ownPoints([fixed, B], new Set(["B"]));
    expect(alignSnap(grab, { x: grab.x + 10, y: grab.y }, own, [fixed, B], new Set(["B"]), { zoom: 1, kinds: ALL_KINDS })).toBeNull();
    const pointer = { x: grab.x + (105 - 300), y: grab.y + (63 - 200) };
    expect(alignSnap(grab, pointer, own, [fixed, B], new Set(["B"]), { zoom: 1, kinds: new Set(["nea" as const]) })).toBeNull();
  });

  it("grabbed at one of its own points, that point is the base", () => {
    const B = box("B", 300, 200);
    expect(ownBase({ x: 302, y: 201 }, [fixed, B], new Set(["B"]), 1)).toEqual({ x: 300, y: 200 });
  });
});

describe("resizeSnap: a dragged edge or corner snaps to the other geometry", () => {
  const base = { angle: 0, isDeleted: false, groupIds: [], customData: undefined } as any;
  const rect = (id: string, x: number, y: number, w: number, h: number) => ({ ...base, id, type: "rectangle", x, y, width: w, height: h });
  const box = { minX: 100, minY: 0, maxX: 200, maxY: 100 };
  const q = { zoom: 1, kinds: new Set(["end", "mid", "cen", "quad", "int"] as const) as any };

  it("finds the handle from where the drag started", () => {
    expect(handleAt({ x: 150, y: 108 }, box, 1)).toBe("s");
    expect(handleAt({ x: 207, y: 106 }, box, 1)).toBe("se");
    expect(handleAt({ x: 93, y: 50 }, box, 1)).toBe("w");
    expect(handleAt({ x: 150, y: 50 }, box, 1)).toBeNull();
    expect(handleAt({ x: 400, y: 50 }, box, 1)).toBeNull();
  });

  it("the bottom edge onto the neighbour's bottom corner: the same height", () => {
    // The neighbour, left of it and sharing its side, already made 160 tall.
    const els = [rect("a", 0, 0, 100, 160), rect("b", 100, 0, 100, 100)];
    // Dragged from the bottom handle at (150, 108) to near y 163.
    const m = resizeSnap({ x: 150, y: 108 }, { x: 152, y: 163 }, box, "s", els, new Set(["b"]), q);
    expect(m?.target.point).toEqual({ x: 100, y: 160 });
    // The edge moves by 60: the pointer goes to 108 + 60; x stays where it is.
    expect(m?.pointer).toEqual({ x: 152, y: 168 });
  });

  it("a corner snaps in both directions", () => {
    const els = [rect("a", 260, 150, 40, 40), rect("b", 100, 0, 100, 100)];
    const m = resizeSnap({ x: 200, y: 100 }, { x: 255, y: 146 }, box, "se", els, new Set(["b"]), q);
    expect(m?.pointer).toEqual({ x: 260, y: 150 });
  });

  it("nothing near: no snap", () => {
    const els = [rect("a", 0, 0, 100, 400), rect("b", 100, 0, 100, 100)];
    expect(resizeSnap({ x: 150, y: 108 }, { x: 150, y: 300 }, box, "s", els, new Set(["b"]), q)).toBeNull();
  });
  describe("a line parallel to the dragged edge (a guide line)", () => {
    const line = (id: string, x: number, y: number, dx: number, dy: number) => ({ ...base, id, type: "line", x, y, width: Math.abs(dx), height: Math.abs(dy), points: [[0, 0], [dx, dy]] });
    const pointsOnly = { zoom: 1, kinds: new Set(["end", "mid", "cen", "quad"] as const) as any };
    const withNea = { zoom: 1, kinds: new Set(["end", "mid", "cen", "quad", "int", "nea"] as const) as any };
    const intOnly = { zoom: 1, kinds: new Set(["int"] as const) as any };
    // A short guide line under the edge: none of its points (ends, middle) is near the edge's corners or middle.
    const guide = line("g", 115, 170, 20, 0);
    const b = rect("b", 100, 0, 100, 100);

    it("the bottom edge lines up with a horizontal line it overlaps", () => {
      const m = resizeSnap({ x: 150, y: 108 }, { x: 140, y: 175 }, box, "s", [guide, b], new Set(["b"]), withNea);
      expect(m?.pointer).toEqual({ x: 140, y: 178 });
      expect(m?.target.point).toEqual({ x: 125, y: 170 });
      expect(m?.target.kind).toBe("nea");
      // With Intersection on, too.
      expect(resizeSnap({ x: 150, y: 108 }, { x: 140, y: 166 }, box, "s", [guide, b], new Set(["b"]), intOnly)?.pointer).toEqual({ x: 140, y: 178 });
    });
    it("a right edge lines up with a vertical line; a line at an angle doesn't count", () => {
      const v = line("v", 250, 20, 0, 60);
      expect(resizeSnap({ x: 207, y: 50 }, { x: 245, y: 50 }, box, "e", [v, b], new Set(["b"]), withNea)?.pointer).toEqual({ x: 257, y: 50 });
      const slanted = line("s", 115, 170, 20, 3);
      expect(resizeSnap({ x: 150, y: 108 }, { x: 150, y: 175 }, box, "s", [slanted, b], new Set(["b"]), withNea)).toBeNull();
    });
    it("a line beside the edge, not over it, doesn't count; nor without Intersection or Nearest", () => {
      const aside = line("a", 300, 170, 50, 0);
      expect(resizeSnap({ x: 150, y: 108 }, { x: 150, y: 175 }, box, "s", [aside, b], new Set(["b"]), withNea)).toBeNull();
      expect(resizeSnap({ x: 150, y: 108 }, { x: 150, y: 175 }, box, "s", [guide, b], new Set(["b"]), pointsOnly)).toBeNull();
    });
    it("a corner lines up with a line on each side", () => {
      const h = line("h", 120, 170, 110, 0), v = line("v", 250, 20, 0, 180);
      const m = resizeSnap({ x: 200, y: 100 }, { x: 245, y: 165 }, box, "se", [h, v, b], new Set(["b"]), withNea);
      expect(m?.pointer).toEqual({ x: 250, y: 170 });
    });
    it("a point in reach wins over the line", () => {
      const a = rect("a", 0, 0, 100, 172);
      expect(resizeSnap({ x: 150, y: 108 }, { x: 150, y: 175 }, box, "s", [guide, a, b], new Set(["b"]), withNea)?.target.point).toEqual({ x: 100, y: 172 });
    });
  });
});
