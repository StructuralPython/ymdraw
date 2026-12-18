import { describe, expect, it } from "vitest";
import { exportGeometry, unitsPerPx } from "../src/geometryExport";
import { MM_PER_PX, type DrawingScale } from "../src/scale";

const base = { angle: 0, isDeleted: false, roundness: null } as any;
const m50: DrawingScale = { paper: 1, world: 50, unit: "m", precision: 2 };
const px = (metres: number) => metres / unitsPerPx(m50); // scene px for a length in metres at 1:50

describe("geometry for the namespace", () => {
  it("is in the drawing's units, y up, from the lower left of the bounds", () => {
    expect(unitsPerPx(m50)).toBeCloseTo((MM_PER_PX * 50) / 1000);
    const els = [
      { ...base, id: "box", type: "rectangle", x: 100, y: 100, width: px(4), height: px(2) },
      { ...base, id: "beam", type: "line", x: 100, y: 100, width: 0, height: 0, points: [[0, 0], [px(4), 0]] },
    ];
    const g = exportGeometry(els, m50);
    expect(g.units).toBe("m");
    const [box, beam] = g.shapes as any[];
    expect(box.type).toBe("polygon");
    // The box's top edge is 2 m up; its corners go top left, top right, bottom right, bottom left.
    expect(box.points).toEqual([[0, 2], [4, 2], [4, 0], [0, 0]]);
    expect(beam).toMatchObject({ type: "line", points: [[0, 2], [4, 2]], closed: false, curved: false });
  });
  it("carries each shape's style: colours, lineweight, linetype, opacity and label", () => {
    const els = [
      { ...base, id: "col", type: "rectangle", x: 0, y: 0, width: 40, height: 40, strokeColor: "#e03131", backgroundColor: "#a5d8ff",
        fillStyle: "hachure", strokeWidth: 2, strokeStyle: "dashed", opacity: 60, customData: { ymdrawLinetype: "center" } },
      { ...base, id: "lbl", type: "text", x: 5, y: 5, width: 10, height: 10, containerId: "col", text: "C1", originalText: "C1" },
      { ...base, id: "wall", type: "line", x: 0, y: 0, width: 0, height: 0, points: [[0, 0], [80, 0]], strokeColor: "#1e1e1e",
        backgroundColor: "transparent", strokeWidth: 1, strokeStyle: "dashed", opacity: 100 },
    ];
    const [col, wall] = exportGeometry(els, m50, "phantom").shapes as any[];
    expect(col).toMatchObject({ id: "col", kind: "rectangle", text: "C1", line_color: "#e03131", fill_color: "#a5d8ff",
      fill_style: "hachure", line_type: "center", opacity: 0.6 });
    expect(col.line_weight).toBeCloseTo(2 * MM_PER_PX, 3);
    // Dashed without a name: the linetype dashes draw as. No fill: null.
    expect(wall).toMatchObject({ kind: "line", text: "", fill_color: null, line_type: "phantom", opacity: 1 });
  });
  it("leaves out text, arrows and annotations", () => {
    const g = exportGeometry(
      [
        { ...base, id: "t", type: "text", x: 0, y: 0, width: 10, height: 10 },
        { ...base, id: "a", type: "arrow", x: 0, y: 0, width: 0, height: 0, points: [[0, 0], [10, 0]] },
        { ...base, id: "d", type: "line", x: 0, y: 0, width: 0, height: 0, points: [[0, 0], [10, 0]], customData: { ymdraw: { kind: "dimension" } } },
        { ...base, id: "gone", type: "rectangle", x: 0, y: 0, width: 10, height: 10, isDeleted: true },
      ],
      m50,
    );
    expect(g.shapes).toEqual([]);
  });
  it("ellipses keep their centre, radii and a counter-clockwise angle", () => {
    const g = exportGeometry([{ ...base, id: "e", type: "ellipse", x: 0, y: 0, width: px(2), height: px(1), angle: -Math.PI / 6 }], m50);
    const e = g.shapes[0] as any;
    expect(e.type).toBe("ellipse");
    expect(e.radii.map((v: number) => +v.toFixed(6))).toEqual([1, 0.5]);
    expect(e.angle).toBeCloseTo(30);
  });
  it("a rounded box says its corner radius; a closed or curved line says so", () => {
    const g = exportGeometry(
      [
        { ...base, id: "r", type: "rectangle", x: 0, y: 0, width: 100, height: 40, roundness: { type: 3 } },
        { ...base, id: "loop", type: "line", x: 0, y: 0, width: 0, height: 0, points: [[0, 0], [10, 0], [10, 10], [0, 0]] },
        { ...base, id: "c", type: "line", x: 0, y: 0, width: 0, height: 0, points: [[0, 0], [10, 5], [20, 0]], roundness: { type: 2 } },
      ],
      { paper: 1, world: 1, unit: "mm", precision: 0 },
    );
    const [r, loop, c] = g.shapes as any[];
    expect(r.corner_radius).toBeCloseTo(10 * MM_PER_PX); // Excalidraw: a quarter of the short side, under 32 px
    expect(loop.closed).toBe(true);
    expect(loop.points.length).toBe(3);
    expect(c.curved).toBe(true);
  });
  it("feet and inches drawings are in inches", () => {
    expect(exportGeometry([], { paper: 1, world: 48, unit: "ft-in", precision: 4 }).units).toBe("in");
  });
});
