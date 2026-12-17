import { describe, expect, it } from "vitest";
import { NODE_TOL, NodeIndex, NodeRegistry } from "../src/nodes";
import type { SnapElement } from "../src/snap";

type El = SnapElement & { version: number };
const line = (id: string, pts: [number, number][], version = 1): El => ({ id, type: "line", x: 0, y: 0, width: 0, height: 0, angle: 0, points: pts, version });
const rect = (id: string, x: number, y: number, w: number, h: number, version = 1): El => ({ id, type: "rectangle", x, y, width: w, height: h, angle: 0, version });

// A small frame: two columns, a beam on them, a brace crossing the beam's middle, a post landing on the beam (T).
const frame = (): El[] => [
  line("colL", [[0, 300], [0, 0]]),
  line("colR", [[400, 300], [400, 0]]),
  line("beam", [[0, 0], [400, 0]]),
  line("brace", [[100, -50], [300, 50]]),
  line("post", [[250, 0], [250, -120]]),
];

const build = (els: El[]) => {
  const idx = new NodeIndex();
  idx.sync(els);
  return idx;
};

describe("node registry", () => {
  it("snaps within tolerance to the nearest node, across cell edges", () => {
    const r = new NodeRegistry(1);
    const a = r.getOrCreate({ x: 0.99, y: 0.99 }); // near a cell corner
    expect(r.getOrCreate({ x: 1.01, y: 1.01 })).toBe(a); // the cell diagonally next to it
    const b = r.getOrCreate({ x: 3, y: 0 });
    expect(r.getOrCreate({ x: 2.2, y: 0 })).toBe(b); // nearest of the two
    expect(r.getOrCreate({ x: 1.5, y: 1.5 })).toBe(a); // 0.71 from a, 1.58 from b
    expect(r.coord.get(a)).toEqual({ x: 0.99, y: 0.99 }); // first point wins
    expect(r.size).toBe(2);
    r.remove(a);
    expect(r.find({ x: 1, y: 1 })).toBeNull();
  });
});

describe("node index", () => {
  it("finds joints, crossings and T-junctions, with each element's role there", () => {
    const idx = build(frame());
    const at = (x: number, y: number) => idx.incident(idx.nodeAt({ x, y })!).map((i) => `${i.el}:${i.role}`).sort();
    expect(at(0, 0)).toEqual(["beam:end", "colL:end"]);
    expect(at(400, 0)).toEqual(["beam:end", "colR:end"]);
    expect(at(200, 0)).toEqual(["beam:on", "brace:on"]); // a crossing: neither ends there
    expect(at(250, 0)).toEqual(["beam:on", "post:end"]); // a T: the post ends on the beam
    expect(idx.joints().length).toBe(4);
    expect([...idx.connected("beam")].sort()).toEqual(["brace", "colL", "colR", "post"]);
  });
  it("box corners are nodes, and a line ending on a corner shares it", () => {
    const idx = build([rect("r", 0, 0, 100, 50), line("l", [[100, 50], [200, 50]])]);
    expect(idx.incident(idx.nodeAt({ x: 100, y: 50 })!).map((i) => i.role).sort()).toEqual(["corner", "end"]);
  });
  it("updated step by step, it ends where a fresh build of the same drawing would", () => {
    const els = frame();
    const idx = build(els);
    // Move the post along the beam, delete the brace, add a second beam, then move a column's foot.
    const edits: El[][] = [
      els.map((e) => (e.id === "post" ? line("post", [[150, 0], [150, -120]], 2) : e)),
      els.map((e) => (e.id === "post" ? line("post", [[150, 0], [150, -120]], 2) : e)).filter((e) => e.id !== "brace"),
      [...els.filter((e) => e.id !== "brace").map((e) => (e.id === "post" ? line("post", [[150, 0], [150, -120]], 2) : e)), line("beam2", [[0, -120], [400, -120]])],
      [
        ...els.filter((e) => e.id !== "brace" && e.id !== "colL").map((e) => (e.id === "post" ? line("post", [[150, 0], [150, -120]], 2) : e)),
        line("beam2", [[0, -120], [400, -120]]),
        line("colL", [[10, 300], [0, 0]], 2),
      ],
    ];
    for (const step of edits) {
      idx.sync(step);
      expect(idx.signature()).toEqual(build(step).signature());
    }
    // The brace's crossing with the beam is gone, and nodes nothing meets at aren't kept.
    expect(idx.nodeAt({ x: 200, y: 0 })).toBeNull();
    expect(idx.nodeAt({ x: 100, y: -50 })).toBeNull();
    expect(idx.incident(idx.nodeAt({ x: 150, y: -120 })!).map((i) => i.el).sort()).toEqual(["beam2", "post"]);
  });
  it("a deleted element leaves, with the crossings it made", () => {
    const els = frame();
    const idx = build(els);
    idx.sync(els.map((e) => (e.id === "beam" ? { ...e, isDeleted: true, version: 2 } : e)));
    expect(idx.nodeAt({ x: 250, y: 0 })).not.toBeNull(); // the post's own end is still a node
    expect(idx.incident(idx.nodeAt({ x: 250, y: 0 })!).map((i) => i.el)).toEqual(["post"]);
    expect(idx.nodeAt({ x: 200, y: 0 })).toBeNull();
  });
  it("has the same topology when every coordinate is nudged far below the tolerance (jitter)", () => {
    const base = build(frame()).signature();
    for (let run = 1; run <= 25; run++) {
    let seed = run * 7919;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
    for (const mag of [1e-6, 1e-9, NODE_TOL / 10]) {
      const nudged = frame().map((e) => ({ ...e, points: e.points!.map(([x, y]) => [x + rnd() * mag, y + rnd() * mag] as [number, number]) }));
      expect(build(nudged).signature()).toEqual(base);
    }
    }
  });
  it("builds the same twice, and an unchanged drawing changes nothing", () => {
    const els = frame();
    const idx = build(els);
    expect(idx.signature()).toEqual(build(els).signature());
    expect(idx.sync(els).size).toBe(0);
    expect(idx.canonical({ x: 1e-4, y: 0 })).toEqual({ x: 0, y: 0 });
  });
});

describe("choosing a dimension's anchors", () => {
  it("measures the element both points are on, not the ones meeting it there", async () => {
    const { chooseAnchors } = await import("../src/nodes");
    const els = frame();
    const idx = build(els);
    const byId = (id: string) => els.find((e) => e.id === id);
    // Snaps picked the columns' tops; both ends are also the beam's.
    const a = { point: { x: 0, y: 0 }, anchor: { kind: "vertex" as const, el: "colL", index: 1 } };
    const b = { point: { x: 400, y: 0 }, anchor: { kind: "vertex" as const, el: "colR", index: 1 } };
    expect(chooseAnchors(idx, a, b, byId)).toEqual({ a: { kind: "vertex", el: "beam", index: 0 }, b: { kind: "vertex", el: "beam", index: 1 } });
    // From the left column's foot to its top: the column.
    expect(chooseAnchors(idx, { point: { x: 0, y: 300 } }, a, byId)).toEqual({ a: { kind: "vertex", el: "colL", index: 0 }, b: { kind: "vertex", el: "colL", index: 1 } });
    // From the post's foot (a T on the beam) to the beam's right end: the post's end beats a point along
    // the beam, so the dimension follows the post (as a joist on a rim); the other end keeps its snap.
    expect(chooseAnchors(idx, { point: { x: 250, y: 0 } }, b, byId)).toEqual({ a: { kind: "vertex", el: "post", index: 0 }, b: { kind: "vertex", el: "colR", index: 1 } });
    // Nothing in common: each keeps its own.
    const top = { point: { x: 250, y: -120 }, anchor: { kind: "vertex" as const, el: "post", index: 1 } };
    expect(chooseAnchors(idx, top, { point: { x: 400, y: 300 }, anchor: { kind: "vertex" as const, el: "colR", index: 0 } }, byId).a).toEqual(top.anchor);
  });
});
