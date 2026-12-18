import { describe, expect, it } from "vitest";
import { exportGeometry } from "../src/geometryExport";
import { parseProperties, propertiesText, withProperties } from "../src/properties";

describe("properties", () => {
  it("are key: value lines; a line without a colon is a tag", () => {
    expect(parseProperties("mark: B1\n  grade :350W \n\nexisting\nnote: a: b\n: nothing\nmark: B2")).toEqual({
      mark: "B2", grade: "350W", existing: "", note: "a: b",
    });
  });
  it("are kept on the element, tidied, and removed when emptied", () => {
    const el = { customData: { ymdrawLinetype: "center" } };
    const tagged = { ...el, ...withProperties(el, "  mark: B1 \n\n") };
    expect(propertiesText(tagged)).toBe("mark: B1");
    expect(tagged.customData).toMatchObject({ ymdrawLinetype: "center" });
    const cleared = { ...tagged, ...withProperties(tagged, " \n") };
    expect(cleared.customData).toEqual({ ymdrawLinetype: "center" });
  });
  it("go with the shape's geometry", () => {
    const base = { angle: 0, isDeleted: false, roundness: null } as any;
    const [beam, plain] = exportGeometry(
      [
        { ...base, id: "b", type: "line", x: 0, y: 0, width: 0, height: 0, points: [[0, 0], [100, 0]], customData: { ymdrawProperties: "mark: B1\nload: 12 kN/m" } },
        { ...base, id: "p", type: "rectangle", x: 0, y: 10, width: 10, height: 10 },
      ],
      { paper: 1, world: 50, unit: "m", precision: 2 },
    ).shapes;
    expect(beam.properties).toEqual({ mark: "B1", load: "12 kN/m" });
    expect(plain.properties).toEqual({});
  });
});
