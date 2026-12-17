import { describe, expect, it } from "vitest";
import { dashPx, LINETYPES, linetypeOf, resolveDash, withLinetype } from "../src/linetypes";
import { MM_PER_PX } from "../src/scale";

const line = (strokeStyle: string, customData: any = undefined, type = "line") => ({ type, strokeStyle, customData });

describe("linetypes", () => {
  it("patterns are paper millimetres, drawn in scene px", () => {
    const center = LINETYPES.find((l) => l.id === "center")!;
    expect(dashPx(center).map((v) => +(v * MM_PER_PX).toFixed(6))).toEqual([12, 2, 2, 2]);
    expect(resolveDash(line("solid"), "hidden")).toBeUndefined();
    expect(resolveDash(line("dashed", { ymdrawLinetype: "center" }), "hidden")).toEqual(dashPx(center));
  });
  it("Excalidraw's dashed without a name draws as the fallback; dotted as Dot", () => {
    expect(linetypeOf(line("dashed"), "phantom").id).toBe("phantom");
    expect(linetypeOf(line("dotted"), "phantom").id).toBe("dot");
    expect(linetypeOf(line("solid", { ymdrawLinetype: "center" }), "hidden").id).toBe("continuous"); // solid wins
  });
  it("leaves text, freehand and dimension parts to Excalidraw", () => {
    expect(resolveDash(line("dashed", undefined, "text"), "hidden")).toBeUndefined();
    expect(resolveDash(line("dashed", { ymdraw: { kind: "dimension" } }), "hidden")).toBeUndefined();
  });
  it("setting a linetype keeps other custom data; continuous takes the name off", () => {
    const set = withLinetype(line("solid", { keep: 1 }), "center");
    expect(set).toEqual({ strokeStyle: "dashed", customData: { keep: 1, ymdrawLinetype: "center" } });
    expect(withLinetype(line("dashed", { keep: 1, ymdrawLinetype: "center" }), "continuous")).toEqual({ strokeStyle: "solid", customData: { keep: 1 } });
  });
});
