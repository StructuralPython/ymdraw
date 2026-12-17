import { describe, expect, it } from "vitest";
import { validateFractionalIndices } from "@excalidraw/element";
import { ordered } from "../src/ordered";

const el = (id: string, index: string | null) => ({ id, index, type: "line", version: 1, versionNonce: 1, isDeleted: false }) as any;

describe("ordered", () => {
  it("gives copies (a copied index, or none) valid indices after the rest, and leaves the rest alone", () => {
    const a = el("a", "a0"), b = el("b", "a1");
    const out = ordered([a, b, el("copy1", "a1"), el("copy2", "a1"), el("new", null)]);
    expect(out.map((e) => e.id)).toEqual(["a", "b", "copy1", "copy2", "new"]);
    expect(out[0]).toBe(a);
    expect(out[1]).toBe(b);
    expect(() => validateFractionalIndices(out, { shouldThrow: true, includeBoundTextValidation: false, ignoreLogs: true })).not.toThrow();
  });
  it("changes nothing that is already in order", () => {
    const els = [el("a", "a0"), el("b", "a1")];
    expect(ordered(els)).toEqual(els);
  });
});
