/**
 * AEC linetypes. Patterns are in millimetres on paper (dash, gap, dash, gap…),
 * so they print the same size whatever the drawing's scale, like CAD's
 * paper-space linetypes. A short dash (0.3 mm) draws as a dot.
 *
 * An element with a linetype keeps Excalidraw's own "dashed" stroke style (so
 * Excalidraw itself still draws it dashed) and names its linetype in
 * customData.ymdrawLinetype. Excalidraw's "dashed" without a name draws as the
 * linetype chosen for new lines; "dotted" draws as Dot.
 */
import { MM_PER_PX } from "./scale";

export interface Linetype {
  id: string;
  label: string;
  /** What it's for, on AEC drawings. */
  use: string;
  /** Paper mm; empty for continuous. */
  mm: number[];
}

export const LINETYPES: Linetype[] = [
  { id: "continuous", label: "Continuous", use: "Visible edges", mm: [] },
  { id: "hidden", label: "Hidden", use: "Hidden edges, below or beyond", mm: [3, 1.5] },
  { id: "hidden2", label: "Hidden (half)", use: "Hidden edges, small parts", mm: [1.5, 0.75] },
  { id: "dashed", label: "Dashed", use: "Overhead, to be removed", mm: [8, 2.5] },
  { id: "center", label: "Center", use: "Centrelines, grid lines", mm: [12, 2, 2, 2] },
  { id: "center2", label: "Center (half)", use: "Centrelines, small parts", mm: [6, 1, 1, 1] },
  { id: "phantom", label: "Phantom", use: "Property lines, alternate positions", mm: [12, 2, 2, 2, 2, 2] },
  { id: "dashdot", label: "Dash dot", use: "Boundaries, section lines", mm: [6, 2, 0.3, 2] },
  { id: "dot", label: "Dot", use: "Limits, existing to remain", mm: [0.3, 1.5] },
];

const BY_ID = new Map(LINETYPES.map((l) => [l.id, l]));

export const linetypeById = (id: string | undefined) => (id ? BY_ID.get(id) : undefined);

/** A linetype's dash pattern in scene px. */
export const dashPx = (l: Linetype) => l.mm.map((mm) => mm / MM_PER_PX);

type Stroked = { type: string; strokeStyle: string; customData?: Record<string, any> | null };

/** Elements a linetype can apply to (not text, freehand, images or dimension parts). */
export const takesLinetype = (el: Stroked) =>
  ["rectangle", "diamond", "ellipse", "line", "arrow"].includes(el.type) && !el.customData?.ymdraw;

/** The linetype an element draws with. */
export function linetypeOf(el: Stroked, fallback: string): Linetype {
  if (el.strokeStyle === "solid" || !takesLinetype(el)) return BY_ID.get("continuous")!;
  if (el.strokeStyle === "dotted") return BY_ID.get("dot")!;
  return linetypeById(el.customData?.ymdrawLinetype) ?? linetypeById(fallback) ?? BY_ID.get("hidden")!;
}

/** The dash pattern for Excalidraw's renderer: px, or undefined for Excalidraw's own. */
export function resolveDash(el: Stroked, fallback: string): number[] | undefined {
  if (!takesLinetype(el)) return undefined;
  const l = linetypeOf(el, fallback);
  return l.mm.length ? dashPx(l) : undefined;
}

/** The element's properties for a linetype. */
export function withLinetype<T extends Stroked>(el: T, id: string): Partial<T> {
  const customData = { ...(el.customData ?? {}) };
  if (id === "continuous") {
    delete customData.ymdrawLinetype;
    return { strokeStyle: "solid", customData } as unknown as Partial<T>;
  }
  return { strokeStyle: "dashed", customData: { ...customData, ymdrawLinetype: id } } as unknown as Partial<T>;
}
