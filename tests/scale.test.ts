import { describe, expect, it } from "vitest";
import { feetInches, formatLength, MM_PER_PX, parseRatio, sceneLength, scaleAttributes, scaleFromAttributes, worldMm, type DrawingScale } from "../src/scale";

const m50: DrawingScale = { paper: 1, world: 50, unit: "m", precision: 2 };

describe("scale", () => {
  it("turns scene pixels into world lengths and back", () => {
    // 20 mm on paper at 1:50 is 1 m.
    expect(worldMm(20 / MM_PER_PX, m50)).toBeCloseTo(1000, 6);
    expect(sceneLength(1000, m50)).toBeCloseTo(20 / MM_PER_PX, 6);
  });
  it("writes lengths in the scale's units", () => {
    expect(formatLength(4200, m50)).toBe("4.20 m");
    expect(formatLength(1250.4, { paper: 1, world: 10, unit: "mm", precision: 0 })).toBe("1250");
    expect(formatLength(147.5 * 25.4, { paper: 1, world: 48, unit: "ft-in", precision: 4 })).toBe("12'-3 1/2\"");
  });
  it("writes feet and inches to the nearest fraction", () => {
    expect(feetInches(12, 4)).toBe("1'-0\"");
    expect(feetInches(3.0625, 4)).toBe("0'-3 1/16\"");
    expect(feetInches(3.05, 3)).toBe("0'-3\""); // to the nearest 1/8: down
    expect(feetInches(-6.5, 1)).toBe("-0'-6 1/2\"");
  });
  it("reads ratios", () => {
    expect(parseRatio("1:50")).toEqual({ paper: 1, world: 50 });
    expect(parseRatio(" 1 / 2.5 ")).toEqual({ paper: 1, world: 2.5 });
    expect(parseRatio("1:0")).toBeNull();
    expect(parseRatio("fifty")).toBeNull();
  });
  it("goes to the SVG's attributes and back", () => {
    const attrs = scaleAttributes(m50);
    expect(scaleFromAttributes((n) => attrs[n] ?? null)).toEqual(m50);
    expect(scaleFromAttributes(() => null)).toBeNull();
  });
});

describe("typed lengths", () => {
  const mm: DrawingScale = { paper: 1, world: 50, unit: "m", precision: 2 };
  const ft: DrawingScale = { paper: 1, world: 48, unit: "ft-in", precision: 4 };
  it("reads a bare number in the drawing's units, or any unit written", async () => {
    const { parseLength } = await import("../src/scale");
    expect(parseLength("4.2", mm)).toBeCloseTo(4200);
    expect(parseLength("4200 mm", mm)).toBeCloseTo(4200);
    expect(parseLength("420cm", mm)).toBeCloseTo(4200);
    expect(parseLength("-1.5 m", mm)).toBeCloseTo(-1500);
    expect(parseLength("12", ft)).toBeCloseTo(12 * 25.4); // inches, as in CAD
    expect(parseLength("12'", ft)).toBeCloseTo(144 * 25.4);
    expect(parseLength("12'-6 1/2\"", ft)).toBeCloseTo(150.5 * 25.4);
    expect(parseLength("12' 6.5", ft)).toBeCloseTo(150.5 * 25.4);
    expect(parseLength("3 ft", ft)).toBeCloseTo(36 * 25.4);
    expect(parseLength("6 1/2\"", ft)).toBeCloseTo(6.5 * 25.4);
    expect(parseLength("6 1/2", ft)).toBeCloseTo(6.5 * 25.4);
    expect(parseLength("1/2 in", mm)).toBeCloseTo(12.7);
    expect(parseLength("", mm)).toBeNull();
    expect(parseLength("four", mm)).toBeNull();
    expect(parseLength("12'-", ft)).toBeCloseTo(144 * 25.4);
  });
});
