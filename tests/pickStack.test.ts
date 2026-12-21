import { describe, expect, it } from "vitest";
import { shapeLabel, stackAt, type StackElement } from "../src/pickStack";

const el = (id: string, type: string, more: Partial<StackElement> = {}): StackElement => ({ id, type, groupIds: [], ...more });

describe("what is under the pointer, for the Shift menu", () => {
  const all = [
    el("big", "rectangle", { width: 400, height: 300 }),
    el("beam", "line", { points: [[0, 0], [300, 0]], customData: { ymdrawProperties: "mark: B1\ngrade: 350W" } }),
    el("d1", "line", { groupIds: ["dim"], customData: { ymdraw: { kind: "dimension" }, ymdrawPart: "line" } }),
    el("d2", "text", { groupIds: ["dim"], text: "3.20", customData: { ymdraw: { kind: "dimension" }, ymdrawPart: "text" } }),
    el("box", "rectangle", { width: 50, height: 20, boundElements: [{ id: "label", type: "text" }] }),
    el("label", "text", { text: "Pump room", containerId: "box" }),
    el("locked", "ellipse", { locked: true, width: 10, height: 10 }),
    el("gone", "ellipse", { isDeleted: true }),
  ];
  const everything = () => true;

  it("lists each thing a click would select, topmost first", () => {
    const s = stackAt(all, everything);
    expect(s.map((e) => e.key)).toEqual(["box", "dim", "beam", "big"]);
    expect(s.map((e) => e.label)).toEqual(["Rectangle: Pump room", "Dimension 3.20", "Line B1", "Rectangle"]);
  });
  it("a group is one entry with all its shapes; a container brings its text", () => {
    const s = stackAt(all, (e) => e.id === "d2" || e.id === "label");
    expect(s).toEqual([
      { key: "box", group: null, ids: ["box", "label"], label: "Rectangle: Pump room" },
      { key: "dim", group: "dim", ids: ["d1", "d2"], label: "Dimension 3.20" },
    ]);
  });
  it("leaves out what isn't hit, locked or deleted", () => {
    expect(stackAt(all, (e) => ["locked", "gone", "big"].includes(e.id)).map((e) => e.key)).toEqual(["big"]);
  });
  it("inside a group being edited: the shapes (or groups) within it", () => {
    const nested = [el("a", "rectangle", { groupIds: ["inner", "outer"] }), el("b", "ellipse", { groupIds: ["outer"], width: 4, height: 4 }), el("c", "diamond", { groupIds: ["inner", "outer"] })];
    expect(stackAt(nested, everything).map((e) => e.key)).toEqual(["outer"]);
    expect(stackAt(nested, everything, "outer").map((e) => [e.key, e.label])).toEqual([["inner", "Group of 2"], ["b", "Circle"]]);
  });
  it("names leaders, callouts and lines by their kind", () => {
    const m = new Map<string, StackElement>();
    expect(shapeLabel(el("p", "line", { points: [[0, 0], [1, 0], [1, 1], [0, 0]] }), m)).toBe("Polygon");
    expect(shapeLabel(el("p", "line", { points: [[0, 0], [1, 0], [1, 1]] }), m)).toBe("Polyline");
    expect(shapeLabel(el("t", "text", { text: "A long note that goes on and on past the edge" }), m)).toBe("Text: A long note that goes on an…");
    const callout = [el("l", "line", { groupIds: ["g"], customData: { ymdraw: { kind: "leader", frame: "box" } } }), el("t", "text", { groupIds: ["g"], text: "SEE DETAIL 4", customData: { ymdraw: { kind: "leader", frame: "box" }, ymdrawPart: "text" } })];
    expect(stackAt(callout, everything)[0].label).toBe("Callout: SEE DETAIL 4");
  });
});
