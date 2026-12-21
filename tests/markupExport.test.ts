import { describe, expect, it } from "vitest";
import { exportMarkup } from "../src/markupExport";
import { MM_PER_PX } from "../src/scale";

const base = { angle: 0, groupIds: [] as string[], strokeColor: "#1e1e1e", backgroundColor: "transparent", strokeWidth: 1 / MM_PER_PX * 0.35, strokeStyle: "solid", opacity: 100 };
const origin = { x: 100, y: 50 };

describe("markup for ymprint's PDF of annotations", () => {
  it("shapes where they are in the SVG, with their stroke in paper mm", () => {
    const m = exportMarkup(
      [
        { ...base, id: "r", type: "rectangle", x: 110, y: 60, width: 40, height: 20, backgroundColor: "#ffc9c9" },
        { ...base, id: "e", type: "ellipse", x: 200, y: 60, width: 30, height: 30, angle: Math.PI / 6 },
        { ...base, id: "l", type: "line", x: 100, y: 200, width: 50, height: 0, points: [[0, 0], [50, 0]], strokeStyle: "dashed", customData: { ymdrawLinetype: "center" } },
        { ...base, id: "a", type: "arrow", x: 0, y: 0, width: 10, height: 10, points: [[100, 100], [110, 110]], startArrowhead: null, endArrowhead: "triangle" },
        { ...base, id: "gone", type: "rectangle", x: 0, y: 0, width: 1, height: 1, isDeleted: true },
        { ...base, id: "img", type: "image", x: 0, y: 0, width: 1, height: 1 },
      ],
      origin,
    );
    expect(m.version).toBe(1);
    expect(m.items.map((i: any) => i.type)).toEqual(["rect", "ellipse", "line", "line"]);
    const [rect, ell, line, arrow] = m.items as any[];
    expect(rect).toMatchObject({ x: 10, y: 10, w: 40, h: 20, angle: 0, fill: "#ffc9c9", width: 0.35, dash: null, opacity: 1 });
    expect(ell).toMatchObject({ cx: 115, cy: 25, rx: 15, ry: 15, angle: 30, fill: null });
    expect(line).toMatchObject({ points: [[0, 150], [50, 150]], closed: false, dash: [12, 2, 2, 2], arrows: [false, false] });
    expect(arrow.arrows).toEqual([false, true]);
  });

  it("a leader is one item: its line, arrowhead, frame and note (a solid arrowhead, from before 0.7)", () => {
    const leader = { kind: "leader", v: 1, frame: "box" };
    const part = (p: string) => ({ groupIds: ["g"], customData: { ymdraw: leader, ymdrawPart: p } });
    const m = exportMarkup(
      [
        { ...base, ...part("line"), id: "l", type: "line", x: 120, y: 90, width: 0, height: 0, points: [[0, 0], [40, -30], [55, -30]] },
        { ...base, ...part("arrow"), id: "a", type: "line", x: 110, y: 100, width: 0, height: 0, points: [[0, 0], [8, -3], [4, -9], [0, 0]], polygon: true },
        { ...base, ...part("frame"), id: "f", type: "rectangle", x: 175, y: 50, width: 60, height: 20, backgroundColor: "#ffffff" },
        { ...base, ...part("text"), id: "t", type: "text", x: 180, y: 52, width: 50, height: 16, text: "SEE 4", fontSize: 14, textAlign: "center" },
      ],
      origin,
    );
    expect(m.items).toHaveLength(1);
    expect(m.items[0]).toMatchObject({
      type: "leader",
      frame: "box",
      fill: "#ffffff",
      line: [[20, 40], [60, 10], [75, 10]],
      arrow: [[10, 50], [18, 47], [14, 41]],
      box: [75, 0, 60, 20],
      note: { text: "SEE 4", x: 80, y: 2, w: 50, h: 16, size: 14, align: "center", angle: 0 },
    });
  });

  it("a dimension is one item: extension lines, its line, its ends (ticks), the value", () => {
    const dim = { kind: "dimension", a: { x: 100, y: 110 }, b: { x: 300, y: 110 } };
    const part = (p: string) => ({ groupIds: ["d"], customData: { ymdraw: dim, ymdrawPart: p } });
    const seg = (id: string, p: string, x: number, y: number, dx: number, dy: number) => ({ ...base, ...part(p), id, type: "line", x, y, width: 0, height: 0, points: [[0, 0], [dx, dy]] as [number, number][] });
    const m = exportMarkup(
      [
        seg("e0", "ext0", 100, 100, 0, -40),
        seg("e1", "ext1", 300, 100, 0, -40),
        // The line either side of the value.
        seg("ln", "line", 100, 70, 80, 0),
        seg("ln1", "line1", 220, 70, 80, 0),
        // Ticks: two points each.
        seg("a0", "arrow0", 96, 74, 8, -8),
        // An arrowhead (barb, tip, barb), as a drawing from before 0.7 has.
        { ...base, ...part("arrow1"), id: "a1", type: "line", x: 291, y: 68, width: 0, height: 0, points: [[0, 0], [9, 2], [0, 4]] },
        { ...base, ...part("text"), id: "t", type: "text", x: 180, y: 50, width: 40, height: 16, text: "5.00", fontSize: 14 },
      ],
      origin,
    );
    expect(m.items).toHaveLength(1);
    expect(m.items[0]).toMatchObject({
      type: "dimension",
      ext: [[[0, 50], [0, 10]], [[200, 50], [200, 10]]],
      line: [[0, 20], [200, 20]],
      measured: [[0, 60], [200, 60]],
      note: { text: "5.00" },
    });
    // A tick's two ends; an arrowhead's tip, then its barbs' ends.
    expect((m.items[0] as any).ends[0]).toEqual([[-4, 24], [4, 16]]);
    expect((m.items[0] as any).ends[1]).toEqual([[200, 20], [191, 18], [191, 22]]);
  });
});

import { DIM, isFilled } from "../src/dimension";

describe("arrowheads", () => {
  it("are open, 30° between the barbs", () => {
    expect(2 * Math.atan(DIM.arrowWidth / 2 / DIM.arrowLength) * 180 / Math.PI).toBeCloseTo(30);
  });
  it("a solid, filled or narrower head is drawn again", () => {
    const head = (w: number, more = {}) => ({ backgroundColor: "transparent", points: [[0, 0], [-DIM.arrowLength, w / 2], [0, w]], ...more }) as any;
    expect(isFilled(head(DIM.arrowWidth))).toBe(false);
    expect(isFilled(head(1 / MM_PER_PX))).toBe(true); // 0.7's first, narrower head
    expect(isFilled(head(DIM.arrowWidth, { backgroundColor: "#1e1e1e" }))).toBe(true);
    expect(isFilled({ backgroundColor: "#1e1e1e", polygon: true, points: [[0, 0], [9, -2], [9, 2], [0, 0]] } as any)).toBe(true);
  });
});
