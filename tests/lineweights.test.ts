import { describe, expect, it } from "vitest";
import { EXCALIDRAW_WEIGHTS, ISO_WEIGHTS, mmOf, parseWeight, pxOf, reweigh, weightsAttribute, weightsFromAttribute } from "../src/lineweights";

describe("lineweights", () => {
  it("round-trip through the file attribute", () => {
    expect(weightsAttribute(ISO_WEIGHTS)).toBe("0.18 0.35 0.7");
    expect(weightsFromAttribute("0.18 0.35 0.7")).toEqual(ISO_WEIGHTS);
    expect(weightsFromAttribute("0.18 0.35")).toBeNull();
    expect(weightsFromAttribute("0.18 -1 0.7")).toBeNull();
    expect(weightsFromAttribute(null)).toBeNull();
  });
  it("Excalidraw's own widths are 1, 2 and 4 px", () => {
    expect([pxOf(EXCALIDRAW_WEIGHTS.thin), pxOf(EXCALIDRAW_WEIGHTS.medium), pxOf(EXCALIDRAW_WEIGHTS.bold)].map((v) => +v.toFixed(9))).toEqual([1, 2, 4]);
    expect(mmOf(2)).toBe(0.529);
  });
  it("reads a typed weight", () => {
    expect(parseWeight("0.35")).toBe(0.35);
    expect(parseWeight(" .5 mm")).toBe(0.5);
    expect(parseWeight("0")).toBeNull();
    expect(parseWeight("thick")).toBeNull();
  });
  it("changing a preset re-weighs what was drawn at it, and nothing else", () => {
    const els = [
      { id: "a", type: "line", strokeWidth: pxOf(0.35) },
      { id: "b", type: "rectangle", strokeWidth: pxOf(0.35) },
      { id: "c", type: "line", strokeWidth: pxOf(0.25) }, // a weight of its own
      { id: "d", type: "freedraw", strokeWidth: pxOf(0.35) }, // freehand keeps Excalidraw's
      { id: "e", type: "line", strokeWidth: pxOf(0.35), customData: { ymdraw: { kind: "dimension" } } },
    ];
    const out = reweigh(els, "medium", ISO_WEIGHTS, { ...ISO_WEIGHTS, medium: 0.5 });
    expect([...out.keys()]).toEqual(["a", "b"]);
    expect(out.get("a")).toBeCloseTo(pxOf(0.5));
  });
});
