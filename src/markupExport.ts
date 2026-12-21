/**
 * The drawing as markup, written into the SVG for ymprint: `_drawing` with an
 * `export` file name makes, in `ym build`, a PDF page whose shapes, notes and
 * dimensions are PDF annotations over the sheet (the PDF page under the
 * drawing) or a blank page. This is everything that is drawn, in the order
 * it is drawn, where it is in the SVG.
 *
 * Coordinates are the SVG's own (its viewBox's units, y down); lengths that
 * print the same at any scale (line weights, dashes) are paper millimetres.
 * 'origin' is where the SVG's (0, 0) is in the drawing (scene px), so the
 * items can be placed on the drawing's page (data-ymdraw-page-at is where its
 * content box is).
 *
 *   {"version": 1, "origin": [x, y], "items": [
 *     {"type": "line", "points": [[x, y], ...], "closed": false, "arrows": [false, true], ...stroke},
 *     {"type": "rect", "x", "y", "w", "h", "angle": 0, ...stroke},       angle: degrees, clockwise (y down)
 *     {"type": "polygon", "points": [[x, y], ...], ...stroke},            a diamond
 *     {"type": "ellipse", "cx", "cy", "rx", "ry", "angle": 0, ...stroke},
 *     {"type": "ink", "points": [[x, y], ...], ...stroke},                freehand
 *     {"type": "text", ...note},
 *     {"type": "leader", "frame": "none" | "box" | "circle", "line": [[x, y], ...], "arrow": [[x, y] × 3] | null,
 *        "box": [x, y, w, h] | null, "note": {...note}, ...stroke},
 *     {"type": "dimension", "measured": [[x, y], [x, y]] | null, "ext": [[[x, y], [x, y]], ...], "line": [[x, y], [x, y]],
 *        "ends": [[[x, y] × 2 (a tick) or × 3 (an arrowhead: tip, barbs)] | null, ...], "note": {...note}, ...stroke}
 *   ]}
 *
 *   stroke: "id", "color": "#1e1e1e", "fill": "#ffffff" | null, "width": mm, "dash": [mm, ...] | null, "opacity": 0 to 1
 *   note: "text", "x", "y", "w", "h" (the text's box), "size" (the font size, SVG units), "align": "left" | "center" | "right",
 *         "angle" (degrees, clockwise), "color", "opacity"
 *
 * A leader's line runs from its tip to the end of its shoulder (drawn before
 * 0.7: from its arrowhead's base); an arrowhead is its tip, then the ends of
 * its barbs, drawn open;
 * a dimension's line between its arrowheads' tips. Pictures are left out.
 */
import { linetypeOf } from "./linetypes";
import { mmOf } from "./lineweights";
import { linePoints, type Point } from "./snap";

export const MARKUP_ID = "ymdraw-markup";

type El = {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  isDeleted?: boolean;
  groupIds: readonly string[];
  points?: readonly (readonly [number, number])[];
  strokeColor?: string;
  backgroundColor?: string;
  strokeWidth?: number;
  strokeStyle?: string;
  opacity?: number;
  roundness?: unknown;
  polygon?: boolean;
  text?: string;
  originalText?: string;
  fontSize?: number;
  textAlign?: string;
  startArrowhead?: string | null;
  endArrowhead?: string | null;
  customData?: Record<string, any> | null;
};

type XY = [number, number];
const r = (v: number) => Math.round(v * 1000) / 1000 + 0;
const isNone = (c: string | undefined) => !c || c === "transparent" || /^#[0-9a-f]{6}00$/i.test(c);

/** 'origin': the scene point at the SVG's (0, 0). */
export function exportMarkup(elements: readonly El[], origin: Point, dashedAs = "hidden") {
  const at = (p: Point): XY => [r(p.x - origin.x), r(p.y - origin.y)];
  const deg = (a: number) => r((a * 180) / Math.PI);
  const stroke = (el: El) => {
    const l = linetypeOf({ type: el.type, strokeStyle: el.strokeStyle ?? "solid", customData: el.customData }, dashedAs);
    return {
      id: el.id,
      color: el.strokeColor ?? "#1e1e1e",
      fill: isNone(el.backgroundColor) ? null : el.backgroundColor!,
      width: mmOf(el.strokeWidth ?? 1),
      dash: l.mm.length ? l.mm : null,
      opacity: r((el.opacity ?? 100) / 100),
    };
  };
  const note = (t: El) => ({
    text: t.originalText ?? t.text ?? "",
    x: r(t.x - origin.x),
    y: r(t.y - origin.y),
    w: r(t.width),
    h: r(t.height),
    size: r(t.fontSize ?? 20),
    align: t.textAlign ?? "left",
    angle: deg(t.angle),
    color: t.strokeColor ?? "#1e1e1e",
    opacity: r((t.opacity ?? 100) / 100),
  });
  const live = elements.filter((e) => !e.isDeleted);
  const items: any[] = [];
  const done = new Set<string>(); // leaders and dimensions: one item per group
  for (const el of live) {
    const kind = el.customData?.ymdraw?.kind;
    const gid = el.groupIds[0];
    if ((kind === "leader" || kind === "dimension") && gid) {
      if (done.has(gid)) continue;
      done.add(gid);
      const parts = new Map(live.filter((e) => e.groupIds[0] === gid && e.customData?.ymdrawPart).map((e) => [e.customData!.ymdrawPart as string, e]));
      const text = parts.get("text");
      if (!text) continue;
      const pts = (part: string) => {
        const e = parts.get(part);
        return e ? linePoints(e as any) : null;
      };
      // An arrowhead as tip, barb, barb: drawn open (barb, tip, barb), or solid before 0.7 (tip, corner, corner, tip).
      const head = (part: string) => {
        const p = pts(part);
        if (!p || p.length < 3) return null;
        return (parts.get(part) as any).polygon || p.length === 4 ? p.slice(0, 3) : [p[1], p[0], p[2]];
      };
      if (kind === "leader") {
        const line = parts.get("line"), frame = parts.get("frame"), arrow = head("arrow");
        if (!line) continue;
        items.push({
          type: "leader",
          ...stroke(line),
          fill: frame && !isNone(frame.backgroundColor) ? frame.backgroundColor : null,
          frame: el.customData!.ymdraw.frame ?? "none",
          line: pts("line")!.map(at),
          arrow: arrow ? arrow.map(at) : null,
          box: frame ? [r(frame.x - origin.x), r(frame.y - origin.y), r(frame.width), r(frame.height)] : null,
          note: note(text),
        });
      } else {
        const line = parts.get("line");
        const lp = pts("line");
        if (!line || !lp || lp.length < 2) continue;
        // Each end: a tick (its two ends), or, from before 0.7, an arrowhead (tip, barb, barb).
        const end = (part: string) => (pts(part)?.length === 2 ? pts(part)!.map(at) : head(part)?.map(at) ?? null);
        const dd = el.customData!.ymdraw;
        items.push({
          type: "dimension",
          ...stroke(line),
          // The points measured, and how the value is worked out from a length: for a PDF line dimension.
          measured: dd.a && dd.b ? [at(dd.a), at(dd.b)] : null,
          fill: null,
          ext: ["ext0", "ext1"].map(pts).filter((p): p is Point[] => !!p && p.length >= 2).map((p) => [at(p[0]), at(p[p.length - 1])]),
          // From the start of "line" to the end of "line1" (the line either side of the value; one line before 0.7).
          line: [at(lp[0]), at((pts("line1") ?? lp)[(pts("line1") ?? lp).length - 1])],
          ends: [end("arrow0"), end("arrow1")],
          note: note(text),
        });
      }
      continue;
    }
    if (el.customData?.ymdraw) continue; // another annotation's part
    if (el.type === "text") {
      items.push({ type: "text", ...note(el) });
    } else if (el.type === "rectangle") {
      items.push({ type: "rect", ...stroke(el), x: r(el.x - origin.x), y: r(el.y - origin.y), w: r(el.width), h: r(el.height), angle: deg(el.angle) });
    } else if (el.type === "ellipse") {
      items.push({ type: "ellipse", ...stroke(el), cx: r(el.x + el.width / 2 - origin.x), cy: r(el.y + el.height / 2 - origin.y), rx: r(el.width / 2), ry: r(el.height / 2), angle: deg(el.angle) });
    } else if (el.type === "diamond") {
      const c = { x: el.x + el.width / 2, y: el.y + el.height / 2 };
      const turn = (p: Point) => {
        const cos = Math.cos(el.angle), sin = Math.sin(el.angle);
        return { x: c.x + (p.x - c.x) * cos - (p.y - c.y) * sin, y: c.y + (p.x - c.x) * sin + (p.y - c.y) * cos };
      };
      const corners = [{ x: c.x, y: el.y }, { x: el.x + el.width, y: c.y }, { x: c.x, y: el.y + el.height }, { x: el.x, y: c.y }].map(turn);
      items.push({ type: "polygon", ...stroke(el), points: corners.map(at) });
    } else if (el.type === "line" || el.type === "arrow") {
      let pts = linePoints(el as any);
      if (pts.length < 2) continue;
      if (el.roundness && pts.length > 2) pts = catmullRom(pts);
      const closed = pts.length > 3 && Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) < 1e-6;
      items.push({
        type: "line",
        ...stroke(el),
        points: (closed ? pts.slice(0, -1) : pts).map(at),
        closed: closed || Boolean(el.polygon),
        arrows: [Boolean(el.type === "arrow" && el.startArrowhead), Boolean(el.type === "arrow" && el.endArrowhead)],
      });
    } else if (el.type === "freedraw") {
      const pts = linePoints(el as any);
      if (pts.length >= 2) items.push({ type: "ink", ...stroke(el), fill: null, dash: null, points: pts.map(at) });
    }
  }
  return { version: 1, origin: [r(origin.x), r(origin.y)], items };
}

/** A curved line's points: a Catmull-Rom curve through them, as Excalidraw draws it, in short pieces. */
function catmullRom(p: Point[], pieces = 8): Point[] {
  const out: Point[] = [p[0]];
  for (let i = 0; i < p.length - 1; i++) {
    const p0 = p[i - 1] ?? p[i], p1 = p[i], p2 = p[i + 1], p3 = p[i + 2] ?? p2;
    for (let k = 1; k <= pieces; k++) {
      const t = k / pieces, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: f(p0.x, p1.x, p2.x, p3.x), y: f(p0.y, p1.y, p2.y, p3.y) });
    }
  }
  return out;
}
