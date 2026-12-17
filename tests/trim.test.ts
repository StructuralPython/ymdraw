import { describe, expect, it } from "vitest";
import { cutsOf, extract, paramAt, pickElement, planTrim, polyOf, wastePoints } from "../src/trim";
import type { SnapElement } from "../src/snap";

const line = (id: string, pts: [number, number][], extra = {}): SnapElement => ({ id, type: "line", x: 0, y: 0, width: 0, height: 0, angle: 0, points: pts, ...extra });
const rect = (id: string, x: number, y: number, w: number, h: number): SnapElement => ({ id, type: "rectangle", x, y, width: w, height: h, angle: 0 });
const ellipse = (id: string, cx: number, cy: number, r: number): SnapElement => ({ id, type: "ellipse", x: cx - r, y: cy - r, width: 2 * r, height: 2 * r, angle: 0 });
const r2 = (pts: { x: number; y: number }[]) => pts.map((p) => [Math.round(p.x * 1000) / 1000, Math.round(p.y * 1000) / 1000]);

describe("trim", () => {
  const beam = line("beam", [[0, 0], [400, 0]]);
  const cutter = line("c", [[100, -50], [100, 50]]);
  it("an end beyond the cutter goes; the rest stays", () => {
    const p = polyOf(beam)!;
    const cuts = cutsOf(p, cutter);
    expect(cuts).toEqual([100]);
    const plan = planTrim(p, cuts, paramAt(p, { x: 40, y: 2 }))!;
    expect(plan).toEqual({ waste: [0, 100], keep: [[100, 400]] });
    expect(r2(extract(p, 100, 400).pts)).toEqual([[100, 0], [400, 0]]);
    // The other side instead.
    expect(planTrim(p, cuts, 250)).toEqual({ waste: [100, 400], keep: [[0, 100]] });
  });
  it("between two cutting lines, the middle goes and two pieces stay", () => {
    const box = rect("b", 100, -50, 200, 100); // its left and right edges cross the beam at 100 and 300
    const p = polyOf(beam)!;
    const cuts = cutsOf(p, box);
    expect(cuts).toEqual([100, 300]);
    expect(planTrim(p, cuts, 200)).toEqual({ waste: [100, 300], keep: [[0, 100], [300, 400]] });
    expect(r2(wastePoints(p, planTrim(p, cuts, 200)!))).toEqual([[100, 0], [300, 0]]);
  });
  it("keeps the vertices a piece still has, and says which they were", () => {
    const l = polyOf(line("l", [[0, 0], [100, 0], [100, 100], [200, 100]]))!;
    const cut = extract(l, 50, 250); // from halfway along the first segment to halfway along the last
    expect(r2(cut.pts)).toEqual([[50, 0], [100, 0], [100, 100], [150, 100]]);
    expect([...cut.vertices]).toEqual([[1, 1], [2, 2]]);
    const whole = extract(l, 0, 300);
    expect([...whole.vertices]).toEqual([[0, 0], [1, 1], [2, 2], [3, 3]]);
  });
  it("a box cut twice loses the piece clicked, and becomes one open line round the rest", () => {
    const box = polyOf(rect("b", 0, 0, 100, 100))!; // perimeter 400, from the top-left corner, clockwise
    const across = line("c", [[50, -10], [50, 110]]); // cuts the top at 50 and the bottom at 250
    const cuts = cutsOf(box, across);
    expect(cuts).toEqual([50, 250]);
    const plan = planTrim(box, cuts, paramAt(box, { x: 100, y: 50 }))!; // the right half
    expect(plan).toEqual({ waste: [50, 250], keep: [[250, 50]] });
    expect(r2(extract(box, 250, 50).pts)).toEqual([[50, 100], [0, 100], [0, 0], [50, 0]]);
    // A box cut once can't lose a piece.
    expect(planTrim(box, [50], 100)).toBeNull();
  });
  it("an ellipse cuts where the circle crosses", () => {
    const p = polyOf(beam)!;
    const cuts = cutsOf(p, ellipse("e", 200, 0, 50));
    expect(cuts.map((c) => Math.round(c * 1e6) / 1e6)).toEqual([150, 250]);
  });
  it("a line that doesn't cross the cutter, or ends on it, can't be trimmed", () => {
    const p = polyOf(beam)!;
    expect(planTrim(p, cutsOf(p, line("far", [[0, 50], [400, 50]])), 100)).toBeNull();
    expect(cutsOf(p, line("touch", [[400, -10], [400, 10]]))).toEqual([]); // at its own end
  });
  it("picks the element whose outline is nearest the pointer", () => {
    const els = [beam, cutter, ellipse("e", 300, 0, 40)];
    expect(pickElement({ x: 200, y: 3 }, els, 8)?.id).toBe("beam");
    expect(pickElement({ x: 102, y: 30 }, els, 8)?.id).toBe("c");
    expect(pickElement({ x: 300, y: 41 }, els, 8)?.id).toBe("e");
    expect(pickElement({ x: 200, y: 30 }, els, 8)).toBeNull();
  });
});
