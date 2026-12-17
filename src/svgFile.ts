/**
 * A drawing is one SVG: the picture, sized in paper millimetres so it prints to
 * scale, with the Excalidraw scene in its <metadata> (to edit it again) and the
 * drawing's scale in data attributes on the root.
 */
import { exportScene, loadFromBlob } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI, ExcalidrawInitialDataState } from "@excalidraw/excalidraw/types";
import { exportGeometry, GEOMETRY_ID } from "./geometryExport";
import { EXCALIDRAW_WEIGHTS, ISO_WEIGHTS, WEIGHTS_ATTRIBUTE, weightsAttribute, weightsFromAttribute, type Weights } from "./lineweights";
import { DEFAULT_SCALE, MM_PER_PX, scaleAttributes, scaleFromAttributes, type DrawingScale } from "./scale";

/** A drafting look for new elements: no hand-drawn wobble, sharp corners, thin lines, Liberation Sans. */
export const DRAFTING_STATE = {
  currentItemRoughness: 0,
  currentItemStrokeWidthKey: "thin", // new lines at the Thin preset
  currentItemFontFamily: 9, // Liberation Sans
  currentItemRoundness: "sharp",
  currentItemArrowType: "sharp",
  objectsSnapModeEnabled: false, // ymdraw snaps instead
  gridModeEnabled: false,
  viewBackgroundColor: "#ffffff",
} as const;

export interface Drawing {
  initialData: ExcalidrawInitialDataState;
  scale: DrawingScale;
  /** Whether the file said its scale (a drawing to scale: width_ratio can't resize it). */
  scaled: boolean;
  /** The lineweight presets (paper mm): Excalidraw's three stroke width buttons. */
  weights: Weights;
}

export async function readDrawing(svg: string | null): Promise<Drawing> {
  if (!svg?.trim()) return { initialData: { elements: [], appState: { ...DRAFTING_STATE } as any }, scale: DEFAULT_SCALE, scaled: false, weights: ISO_WEIGHTS };
  const root = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;
  const found = scaleFromAttributes((n) => root.getAttribute(n));
  const scene = await loadFromBlob(new Blob([svg], { type: "image/svg+xml" }), null, null);
  return {
    initialData: { elements: scene.elements, appState: { ...scene.appState, ...DRAFTING_STATE } as any, files: scene.files },
    scale: found ?? DEFAULT_SCALE,
    scaled: Boolean(found),
    // Saved before lineweights: Excalidraw's own widths, so its buttons still match.
    weights: weightsFromAttribute(root.getAttribute(WEIGHTS_ATTRIBUTE)) ?? EXCALIDRAW_WEIGHTS,
  };
}

const mm = (px: number) => `${Math.round(px * MM_PER_PX * 1000) / 1000}mm`;

/** The drawing as SVG text: width and height in mm, the scene embedded, the scale as attributes. */
export async function writeDrawing(api: ExcalidrawImperativeAPI, scale: DrawingScale | null, weights: Weights): Promise<string> {
  const svg = await exportScene({
    type: "svg",
    data: { elements: api.getSceneElements(), appState: api.getAppState() as any, files: api.getFiles() },
    config: { canvasBackgroundColor: false, padding: 8, embedScene: true },
  });
  const w = parseFloat(svg.getAttribute("width") ?? "0"), h = parseFloat(svg.getAttribute("height") ?? "0");
  if (!svg.getAttribute("viewBox")) svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
  svg.setAttribute("width", mm(w));
  svg.setAttribute("height", mm(h));
  if (scale) for (const [k, v] of Object.entries(scaleAttributes(scale))) svg.setAttribute(k, v);
  svg.setAttribute("data-ymdraw", "1");
  svg.setAttribute(WEIGHTS_ATTRIBUTE, weightsAttribute(weights));
  nestGroups(svg, api.getSceneElements());
  // The drawn geometry, for ymprint (a namespace gets it as a shapely GeometryCollection).
  const meta = svg.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "metadata");
  meta.setAttribute("id", GEOMETRY_ID);
  meta.textContent = JSON.stringify(exportGeometry(api.getSceneElements() as any, scale ?? DEFAULT_SCALE));
  svg.appendChild(meta);
  return new XMLSerializer().serializeToString(svg);
}

/**
 * Excalidraw writes every element at the top of the SVG. SVG's <g> nests to any
 * depth, so ymdraw wraps elements in one <g data-ymdraw-group="id"> per group,
 * outermost outside, as the groups nest in the drawing. Other SVG editors then
 * see the groups; ymdraw itself reads them back from the embedded scene.
 *
 * Paint order is kept: elements stay in their order, so a group whose members
 * aren't next to each other in the stacking order becomes more than one <g>
 * with the same id. Elements Excalidraw put inside other wrappers (frames,
 * links) are left where they are.
 */
/** Siblings that paint nothing where they are. */
const INERT = new Set(["mask", "defs", "clipPath", "style", "metadata", "title", "desc"]);

export function nestGroups(svg: Element, elements: readonly { id: string; groupIds: readonly string[] }[]) {
  const groupsOf = new Map(elements.map((e) => [e.id, [...e.groupIds].reverse()])); // outermost first
  const ns = "http://www.w3.org/2000/svg";
  const nodes = [...svg.children].filter((n) => n.getAttribute("data-id") && groupsOf.has(n.getAttribute("data-id")!));
  if (!nodes.some((n) => groupsOf.get(n.getAttribute("data-id")!)!.length)) return;
  // Open <g>s, outermost first: [group id, element]
  let open: [string, Element][] = [];
  for (const node of nodes) {
    const chain = groupsOf.get(node.getAttribute("data-id")!)!;
    if (!chain.length) {
      open = []; // stays where it is, between the groups
      continue;
    }
    // Only consecutive top-level runs nest: anything else between closes the groups.
    // Masks and defs between elements (referenced by id, so they can stay put) don't break a group.
    let prev = node.previousElementSibling;
    while (prev && INERT.has(prev.localName)) prev = prev.previousElementSibling;
    if (open.length && prev !== open[0][1]) open = [];
    let keep = 0;
    while (keep < open.length && keep < chain.length && open[keep][0] === chain[keep]) keep++;
    open = open.slice(0, keep);
    for (let i = keep; i < chain.length; i++) {
      const g = svg.ownerDocument.createElementNS(ns, "g");
      g.setAttribute("data-ymdraw-group", chain[i]);
      if (i === 0) svg.insertBefore(g, node);
      else open[i - 1][1].appendChild(g);
      open.push([chain[i], g]);
    }
    open[chain.length - 1][1].appendChild(node);
  }
}
