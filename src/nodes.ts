/**
 * Nodes: where elements meet, with one identity each, as papermodels'
 * NodeRegistry does it (docs/node_canonicalization_design.md there).
 *
 * The index is derived, never saved: built from the elements when a drawing
 * opens, and kept up to date as they change (by element version), so it can't
 * disagree with the drawing after undo, paste or an edit in plain Excalidraw.
 * Elements stay the one source of truth; node ids last for the session only,
 * so anything saved (a dimension's anchors) points at elements, not nodes.
 *
 * - A node is a point under an absolute tolerance (NODE_TOL, paper units): a
 *   new point within it of an existing node is that node (the nearest one).
 *   Points are found in a grid of tolerance-sized cells, probing the 9 cells
 *   around, so two points within tolerance always meet across a cell edge.
 *   The node's coordinate is its first point's ("first point wins").
 * - Incidence: which elements meet at a node, and how. The role decides
 *   editing: an "end" moves with its node; an "on" (a line passing through,
 *   a T-junction) doesn't.
 * - Each crossing of two segments is computed once, from both sides together.
 */
import { MM_PER_PX } from "./scale";
import { closestOnSegment, geometryOf, intersect, isAnnotation, type Anchor, type Point, type SnapElement } from "./snap";

/** Points closer than 0.01 mm on paper are one node. Snaps land exactly, so this only absorbs rounding. */
export const NODE_TOL = 0.01 / MM_PER_PX;

export type NodeId = number;

/**
 * How an element meets a node:
 *  end     a line's first or last point
 *  vertex  a line's other points
 *  corner  a box's or diamond's corner
 *  on      inside one of its segments (seg); `with` is the element that made the node there
 */
export type Role = "end" | "vertex" | "corner" | "on";
export interface Incidence {
  el: string;
  role: Role;
  index?: number;
  seg?: number;
  with?: string;
}

/** Canonical points under an absolute tolerance (a port of papermodels' NodeRegistry, with removal for editing). */
export class NodeRegistry {
  readonly coord = new Map<NodeId, Point>();
  private buckets = new Map<string, NodeId[]>();
  private next = 0;
  constructor(readonly tol = NODE_TOL) {
    if (!(tol > 0)) throw new Error(`The node tolerance must be > 0, not ${tol}`);
  }
  private cell(p: Point): [number, number] {
    return [Math.floor(p.x / this.tol), Math.floor(p.y / this.tol)];
  }
  /** The node within tolerance of p (the nearest), or null. */
  find(p: Point): NodeId | null {
    const [cx, cy] = this.cell(p);
    let best: NodeId | null = null, bestD = Infinity;
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (const id of this.buckets.get(`${cx + dx},${cy + dy}`) ?? []) {
          const q = this.coord.get(id)!;
          const d = Math.hypot(q.x - p.x, q.y - p.y);
          if (d <= this.tol && d < bestD) (best = id), (bestD = d);
        }
    return best;
  }
  getOrCreate(p: Point): NodeId {
    const found = this.find(p);
    if (found !== null) return found;
    const id = this.next++;
    this.coord.set(id, { x: p.x, y: p.y });
    const key = this.cell(p).join(",");
    const list = this.buckets.get(key);
    if (list) list.push(id);
    else this.buckets.set(key, [id]);
    return id;
  }
  remove(id: NodeId) {
    const p = this.coord.get(id);
    if (!p) return;
    this.coord.delete(id);
    const key = this.cell(p).join(",");
    const list = (this.buckets.get(key) ?? []).filter((n) => n !== id);
    if (list.length) this.buckets.set(key, list);
    else this.buckets.delete(key);
  }
  get size() {
    return this.coord.size;
  }
}

type Geo = ReturnType<typeof geometryOf> & { box: { x0: number; y0: number; x1: number; y1: number } };

/** Elements that make nodes: lines and arrows, boxes and diamonds; not text, freehand or ymdraw's dimensions. */
export function isNodeElement(el: SnapElement): boolean {
  if (el.isDeleted || isAnnotation(el)) return false;
  const k = geometryOf(el).kind;
  return k === "line" || k === "polygon";
}

export class NodeIndex {
  readonly nodes: NodeRegistry;
  readonly incidence = new Map<NodeId, Incidence[]>();
  private byElement = new Map<string, Set<NodeId>>();
  private versions = new Map<string, number>();
  private geo = new Map<string, Geo>();

  constructor(tol = NODE_TOL) {
    this.nodes = new NodeRegistry(tol);
  }

  /**
   * Brings the index up to date with the elements (all of them, deleted ones
   * included or not): elements whose version changed are taken out and put
   * back. Returns the ids that changed (added, moved or removed).
   */
  sync(elements: readonly (SnapElement & { version?: number })[]): Set<string> {
    const changed = new Set<string>();
    const live = new Map<string, SnapElement & { version?: number }>();
    for (const el of elements) if (isNodeElement(el)) live.set(el.id, el);
    for (const id of [...this.versions.keys()]) if (!live.has(id)) changed.add(id);
    for (const [id, el] of live) if (this.versions.get(id) !== (el.version ?? 0) || !this.geo.has(id)) changed.add(id);
    if (!changed.size) return changed;
    for (const id of changed) this.removeElement(id);
    const added: string[] = [];
    for (const id of changed) {
      const el = live.get(id);
      if (!el) continue;
      this.versions.set(id, el.version ?? 0);
      const g = geometryOf(el);
      const xs = g.vertices.map((p) => p.x), ys = g.vertices.map((p) => p.y);
      this.geo.set(id, { ...g, box: { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) } });
      this.addVertices(id);
      added.push(id);
    }
    // Crossings of each changed element with every other (each pair once).
    const done = new Set<string>();
    for (const id of added) {
      for (const other of this.geo.keys()) {
        if (other === id) continue;
        const pair = id < other ? `${id} ${other}` : `${other} ${id}`;
        if (done.has(pair)) continue;
        done.add(pair);
        this.addCrossings(id, other);
      }
    }
    return changed;
  }

  private add(node: NodeId, inc: Incidence) {
    const list = this.incidence.get(node) ?? [];
    if (list.some((i) => i.el === inc.el && i.role !== "on")) return; // already there by a vertex
    if (inc.role === "on" && list.some((i) => i.el === inc.el)) return;
    if (inc.role !== "on") {
      // A vertex outranks an "on" of the same element.
      const k = list.findIndex((i) => i.el === inc.el);
      if (k >= 0) list.splice(k, 1);
    }
    list.push(inc);
    this.incidence.set(node, list);
    let set = this.byElement.get(inc.el);
    if (!set) this.byElement.set(inc.el, (set = new Set()));
    set.add(node);
  }

  private addVertices(id: string) {
    const g = this.geo.get(id)!;
    g.vertices.forEach((p, i) => {
      const role: Role = g.kind === "polygon" ? "corner" : i === 0 || i === g.vertices.length - 1 ? "end" : "vertex";
      this.add(this.nodes.getOrCreate(p), { el: id, role, index: i });
    });
  }

  /**
   * Where two elements' segments cross or touch: one node for both sides,
   * computed once. Touching is decided by distance, within the tolerance, not
   * by an exact crossing test: a line's end a hair off another line (rounding,
   * a nudge) is still a T-junction. (papermodels learnt this one the hard way.)
   */
  private addCrossings(a: string, b: string) {
    const ga = this.geo.get(a)!, gb = this.geo.get(b)!;
    const t = this.nodes.tol;
    if (ga.box.x1 < gb.box.x0 - t || gb.box.x1 < ga.box.x0 - t || ga.box.y1 < gb.box.y0 - t || gb.box.y1 < ga.box.y0 - t) return;
    // A vertex of one on a segment of the other: the vertex's node.
    const touches = (id: string, g: Geo, otherId: string, other: Geo) =>
      g.vertices.forEach((p) =>
        other.segs.forEach(([r, s], j) => {
          if (Math.hypot(closestOnSegment(p, r, s).point.x - p.x, closestOnSegment(p, r, s).point.y - p.y) > t) return;
          const node = this.nodes.getOrCreate(p);
          const at = this.nodes.coord.get(node)!;
          this.add(node, this.vertexAt(otherId, other, at) ?? { el: otherId, role: "on", seg: j, with: id });
        }),
      );
    touches(a, ga, b, gb);
    touches(b, gb, a, ga);
    // Segments crossing inside both.
    ga.segs.forEach(([p, q], i) =>
      gb.segs.forEach(([r, s], j) => {
        const x = intersect(p, q, r, s);
        if (!x) return;
        const nearVertex = (g: Geo) => g.vertices.some((v) => Math.hypot(v.x - x.x, v.y - x.y) <= t);
        if (nearVertex(ga) || nearVertex(gb)) return; // a touch, handled above
        const node = this.nodes.getOrCreate(x);
        const at = this.nodes.coord.get(node)!;
        this.add(node, this.vertexAt(a, ga, at) ?? { el: a, role: "on", seg: i, with: b });
        this.add(node, this.vertexAt(b, gb, at) ?? { el: b, role: "on", seg: j, with: a });
      }),
    );
  }

  private vertexAt(id: string, g: Geo, p: Point): Incidence | null {
    const t = this.nodes.tol;
    const i = g.vertices.findIndex((v) => Math.hypot(v.x - p.x, v.y - p.y) <= t);
    if (i < 0) return null;
    return { el: id, role: g.kind === "polygon" ? "corner" : i === 0 || i === g.vertices.length - 1 ? "end" : "vertex", index: i };
  }

  /** Takes an element out, with the crossings it made on others; nodes nothing meets at any more go. */
  private removeElement(id: string) {
    const touched = new Set(this.byElement.get(id) ?? []);
    for (const [node, list] of this.incidence) if (list.some((i) => i.with === id)) touched.add(node);
    for (const node of touched) {
      const list = (this.incidence.get(node) ?? []).filter((i) => i.el !== id && i.with !== id);
      for (const i of this.incidence.get(node) ?? []) if (!list.includes(i)) this.byElement.get(i.el)?.delete(node);
      if (list.length) this.incidence.set(node, list);
      else {
        this.incidence.delete(node);
        this.nodes.remove(node);
      }
    }
    this.byElement.delete(id);
    this.versions.delete(id);
    this.geo.delete(id);
  }

  /** The node at p (within tolerance), or null. */
  nodeAt(p: Point): NodeId | null {
    return this.nodes.find(p);
  }
  /** p moved onto its node's canonical point, when it is one. */
  canonical(p: Point): Point {
    const n = this.nodes.find(p);
    return n === null ? p : this.nodes.coord.get(n)!;
  }
  incident(node: NodeId): readonly Incidence[] {
    return this.incidence.get(node) ?? [];
  }
  nodesOf(el: string): NodeId[] {
    return [...(this.byElement.get(el) ?? [])];
  }
  /** Nodes where two or more elements meet. */
  joints(): NodeId[] {
    return [...this.incidence].filter(([, l]) => new Set(l.map((i) => i.el)).size >= 2).map(([n]) => n);
  }
  /** Elements connected to 'el' through shared nodes (not including itself). */
  connected(el: string): Set<string> {
    const out = new Set<string>();
    for (const n of this.byElement.get(el) ?? []) for (const i of this.incident(n)) if (i.el !== el) out.add(i.el);
    return out;
  }
  /**
   * The topology, without node ids or coordinates: for each node, who meets
   * there and how. Two builds of the same drawing must agree on it.
   */
  signature(): string[] {
    return [...this.incidence.values()]
      .map((l) => l.map((i) => `${i.el}:${i.role}${i.index ?? ""}${i.role === "on" ? `s${i.seg}` : ""}`).sort().join("|"))
      .sort();
  }
}

/**
 * The anchors a point could have, from every element meeting at its node:
 * at a joint the point is on several elements, and a dimension must choose.
 */
export function anchorsAt(index: NodeIndex, p: Point, byId: (id: string) => SnapElement | undefined): Anchor[] {
  const node = index.nodeAt(p);
  if (node === null) return [];
  const out: Anchor[] = [];
  for (const i of index.incident(node)) {
    if (i.role === "end" || i.role === "vertex") out.push({ kind: "vertex", el: i.el, index: i.index! });
    else if (i.role === "corner") out.push({ kind: "corner", el: i.el, index: i.index! });
    else {
      const el = byId(i.el);
      const s = el && geometryOf(el).segs[i.seg!];
      if (s) out.push({ kind: "on", el: i.el, seg: i.seg!, t: Math.max(0, Math.min(1, closestOnSegment(p, s[0], s[1]).t)) });
    }
  }
  return out;
}

/**
 * Anchors for a dimension's two points. When both points are on one element
 * (a beam whose ends are also the columns' tops), the dimension measures that
 * element: it follows the beam, not the columns. But an end or corner beats a
 * point along a segment: a joist ending on a rim's edge is measured to the
 * joist, not to a spot along the rim, so it follows the joist. Failing a shared
 * element, each point takes its best anchor (the snap's, when as good).
 */
export function chooseAnchors(
  index: NodeIndex,
  a: { point: Point; anchor?: Anchor },
  b: { point: Point; anchor?: Anchor },
  byId: (id: string) => SnapElement | undefined,
): { a?: Anchor; b?: Anchor } {
  const candA = anchorsAt(index, a.point, byId), candB = anchorsAt(index, b.point, byId);
  const rank = (x: Anchor) => (x.kind === "on" ? 1 : 0);
  const bestRank = (c: Anchor[]) => Math.min(Infinity, ...c.map(rank));
  let best: { a: Anchor; b: Anchor; score: number } | null = null;
  for (const x of candA)
    for (const y of candB) {
      if (x.kind === "free" || x.kind === "int" || y.kind === "free" || y.kind === "int" || x.el !== y.el) continue;
      const score = rank(x) + rank(y);
      if (!best || score < best.score) best = { a: x, b: y, score };
    }
  if (best && best.score <= bestRank(candA) + bestRank(candB)) return { a: best.a, b: best.b };
  const pick = (c: Anchor[], snap?: Anchor) => {
    if (!c.length) return snap;
    const r = bestRank(c);
    if (snap && snap.kind !== "free" && snap.kind !== "int" && rank(snap) <= r) return snap;
    if (snap?.kind === "int") return snap;
    return c.find((x) => rank(x) === r);
  };
  return { a: pick(candA, a.anchor), b: pick(candB, b.anchor) };
}
