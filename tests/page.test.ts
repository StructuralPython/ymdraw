import { describe, expect, it } from "vitest";
import { clipFor, pageAttribute, pageFromAttribute, pageFromPoints, pageRects, SHEETS, turned, within } from "../src/page";
import { MM_PER_PX } from "../src/scale";

const px = (mm: number) => mm / MM_PER_PX;

describe("the page", () => {
  it("from ymprint's points: A4 at 72 pt margins, named", () => {
    const p = pageFromPoints({ size: [595.2756, 841.8898], margins: { top: 72, right: 72, bottom: 72, left: 72 }, content: { width: 451.2756, height: 697.8898 } });
    expect(p.label).toBe("A4");
    expect([p.width, p.height, p.margins.left, p.content.width]).toEqual([210, 297, 25.4, 159.2]);
    const other = pageFromPoints({ size: [500, 700], margins: { top: 10, right: 10, bottom: 10, left: 10 }, content: { width: 480, height: 680 } });
    expect(other.label).toBe("Document");
  });
  it("its boxes in the scene, from the content box's corner", () => {
    const r = pageRects(SHEETS[0], { x: 100, y: 50 });
    expect(r.page.x).toBeCloseTo(100 - px(25.4));
    expect(r.page.w).toBeCloseTo(px(210));
    expect(r.content).toEqual({ x: 100, y: 50, w: px(159.2), h: px(246.2) });
  });
  it("landscape, as ymprint's: the sheet turns, the margins stay as written", () => {
    const p = { ...SHEETS[1], margins: { top: 10, right: 20, bottom: 30, left: 40 }, content: { width: 155.9, height: 239.4 } };
    const t = turned(p);
    expect([t.width, t.height]).toEqual([p.height, p.width]);
    expect(t.margins).toEqual(p.margins);
    expect(t.content).toEqual({ width: 219.4, height: 175.9 });
    expect(turned(t)).toEqual(p);
  });
  it("is kept in the SVG", () => {
    const p = turned(SHEETS[3]);
    expect(pageFromAttribute(pageAttribute(p))).toEqual(p);
    expect(pageFromAttribute("A4 1 2")).toBeNull();
  });
});

describe("the clip", () => {
  const box = { x: 0, y: 0, w: 100, h: 200 };
  it("none when the picture fits", () => {
    expect(clipFor({ x: 10, y: 10, w: 50, h: 50 }, box)).toBeNull();
    expect(within({ x: 0, y: 0, w: 100, h: 200 }, box)).toBe(true);
  });
  it("the part inside, when it doesn't", () => {
    expect(clipFor({ x: -20, y: 150, w: 300, h: 100 }, box)).toEqual({ x: 0, y: 150, w: 100, h: 50 });
  });
  it("the box itself, when the drawing is all outside it", () => {
    expect(clipFor({ x: 500, y: 500, w: 10, h: 10 }, box)).toEqual(box);
  });
});
