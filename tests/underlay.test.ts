import { afterEach, describe, expect, it } from "vitest";
import { findSnap, setExtraSnaps, SNAP_KINDS, type SnapElement, type SnapKind } from "../src/snap";
import { pageRects } from "../src/page";
import {
  atForView,
  noteForView,
  PX_PER_PT,
  scaleFromNote,
  sheetOrigin,
  SheetSnaps,
  toScene,
  underlayAttribute,
  underlayFromAttribute,
  underlayPage,
  type Underlay,
} from "../src/underlay";

const all = new Set<SnapKind>(SNAP_KINDS.map((k) => k.kind));
const q = (extra = {}) => ({ zoom: 1, kinds: all, ...extra });
const sheet: Underlay = { pdf: "../arch/A-set.pdf", page: 2, size: [3024, 2160], view: [880, 1020, 1560, 1560] };

afterEach(() => setExtraSnaps(null));

describe("the sheet as the drawing's page", () => {
  it("is the sheet's size, with the view as its content box", () => {
    const p = underlayPage(sheet);
    expect(p.width).toBeCloseTo(1066.8, 1); // 42 in
    expect(p.height).toBeCloseTo(762, 1); // 30 in
    expect(p.content.width).toBeCloseTo(239.89, 1);
    expect(p.margins.left).toBeCloseTo(310.44, 1);
    // The page's own rectangles put the sheet's corner where sheetOrigin says.
    const at = { x: 100, y: 50 };
    const r = pageRects(p, at);
    const o = sheetOrigin(sheet, at);
    expect(r.page.x).toBeCloseTo(o.x, 1);
    expect(r.page.y).toBeCloseTo(o.y, 1);
    expect(r.content.w).toBeCloseTo(680 * PX_PER_PT, 1);
  });
  it("keeps the sheet where it is when the view changes", () => {
    const at = { x: 100, y: 50 };
    const view: Underlay["view"] = [0, 0, 3024, 2160];
    const at2 = atForView(sheet, at, view);
    expect(sheetOrigin({ ...sheet, view }, at2)).toEqual(sheetOrigin(sheet, at));
  });
  it("is saved on the SVG and read back; anything else isn't an underlay", () => {
    expect(underlayFromAttribute(underlayAttribute(sheet))).toEqual(sheet);
    expect(underlayFromAttribute(null)).toBeNull();
    expect(underlayFromAttribute("{")).toBeNull();
    expect(underlayFromAttribute(JSON.stringify({ ...sheet, view: [10, 10, 5, 20] }))).toBeNull();
    expect(underlayFromAttribute(JSON.stringify({ ...sheet, page: 0 }))).toBeNull();
  });
});

describe("the scale from the sheet's text", () => {
  it("reads architectural and metric notes", () => {
    expect(scaleFromNote('1/4" = 1\'-0"')).toEqual({ paper: 1, world: 48, unit: "ft-in", precision: 4 });
    expect(scaleFromNote('1/2"=1\'-0"')?.world).toBe(24);
    expect(scaleFromNote('1 1/2" = 1\'-0"')?.world).toBe(8);
    expect(scaleFromNote('3" = 1\'-0"')?.world).toBe(4);
    expect(scaleFromNote("1:50")).toEqual({ paper: 1, world: 50, unit: "m", precision: 2 });
    expect(scaleFromNote("1:20")?.unit).toBe("mm");
    expect(scaleFromNote("SCALE")).toBeNull();
  });
  it("picks the view's own title, below it", () => {
    const notes = [
      { text: '1/4" = 1\'-0"', box: [220, 882, 269, 892] }, // another view's, far above
      { text: '1/2" = 1\'-0"', box: [893, 1690, 942, 1700] }, // under the kitchen
      { text: "1:100", box: [2500, 2000, 2550, 2010] }, // off to the side
    ];
    expect(noteForView(notes, [880, 1020, 1560, 1560])?.text).toBe('1/2" = 1\'-0"');
    expect(noteForView(notes, [2000, 100, 2400, 400])).toBeNull();
  });
});

describe("snapping to the sheet", () => {
  // A wall corner and a door swing, on the sheet; its corner at (10, 20) in the scene.
  const origin = { x: 10, y: 20 };
  const data = {
    lines: [
      [100, 100, 400, 100],
      [100, 100, 100, 300],
      [250, 50, 250, 90], // stops short of the wall at y=100
    ],
    curves: [[400, 100, 420, 110, 430, 130, 430, 150]],
  };
  const at = (x: number, y: number) => toScene(origin, x, y);

  it("finds the sheet's endpoints, midpoints and intersections, as free points", () => {
    setExtraSnaps(new SheetSnaps(data, origin));
    const corner = at(100, 100);
    expect(findSnap({ x: corner.x + 3, y: corner.y + 4 }, [], q())).toEqual({ kind: "end", point: corner, anchor: { kind: "free", point: corner } });
    const mid = at(250, 100);
    const s = findSnap({ x: mid.x + 2, y: mid.y + 5 }, [], q());
    expect(s).toMatchObject({ kind: "mid", anchor: { kind: "free" } });
    expect(s!.point.x).toBeCloseTo(mid.x, 6);
    expect(s!.point.y).toBeCloseTo(mid.y, 6);
  });
  it("a curve snaps at its ends, not at the points it was flattened into", () => {
    setExtraSnaps(new SheetSnaps(data, origin));
    const end = at(430, 150);
    expect(findSnap({ x: end.x + 4, y: end.y }, [], q())).toMatchObject({ kind: "end", point: end });
    const inside = at(420, 110);
    expect(findSnap(inside, [], q())?.kind).toBe("nea");
  });
  it("finds where a drawn line crosses one of the sheet's, as a free point", () => {
    setExtraSnaps(new SheetSnaps(data, origin));
    const a = at(150, 50), b = at(150, 200);
    const el: SnapElement = { id: "beam", type: "line", x: a.x, y: a.y, width: 0, height: b.y - a.y, angle: 0, points: [[0, 0], [0, b.y - a.y]] };
    const x = at(150, 100);
    const s = findSnap({ x: x.x + 2, y: x.y - 3 }, [el], q());
    expect(s).toMatchObject({ kind: "int", anchor: { kind: "free" } });
    expect(s!.point.x).toBeCloseTo(x.x, 6);
    expect(s!.point.y).toBeCloseTo(x.y, 6);
  });
  it("finds the perpendicular to a wall from where the line started", () => {
    setExtraSnaps(new SheetSnaps(data, origin));
    const from = at(200, 250), foot = at(200, 100);
    const s = findSnap({ x: foot.x + 3, y: foot.y + 3 }, [], q({ from, kinds: new Set<SnapKind>(["per"]) }));
    expect(s?.point.x).toBeCloseTo(foot.x, 6);
    expect(s?.point.y).toBeCloseTo(foot.y, 6);
  });
  it("leaves the sheet out when asked (a moving selection's own base point)", () => {
    setExtraSnaps(new SheetSnaps(data, origin));
    expect(findSnap(at(100, 100), [], q({ extra: false }))).toBeNull();
  });
  it("finds a long line's middle on the grid, far from its ends", () => {
    const long = new SheetSnaps({ lines: [[0, 0, 3000, 2000]] }, { x: 0, y: 0 });
    setExtraSnaps(long);
    const p = toScene({ x: 0, y: 0 }, 1500, 1000);
    expect(findSnap({ x: p.x + 5, y: p.y - 5 }, [], q({ kinds: new Set<SnapKind>(["nea"]) }))?.kind).toBe("nea");
  });
  it("is quick with thousands of lines", () => {
    const lines: number[][] = [];
    for (let i = 0; i < 3000; i++) {
      const x = (i * 37) % 3000, y = (i * 53) % 2000;
      lines.push(i % 2 ? [x, y, x + 60, y] : [x, y, x, y + 60]);
    }
    setExtraSnaps(new SheetSnaps({ lines }, { x: 0, y: 0 }));
    const t0 = performance.now();
    for (let i = 0; i < 1000; i++) findSnap({ x: (i * 7) % 4000, y: (i * 11) % 2600 }, [], q());
    expect((performance.now() - t0) / 1000).toBeLessThan(0.5); // ms per move
  });
});
