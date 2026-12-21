/**
 * A drawing is one SVG: the picture, sized in paper millimetres so it prints to
 * scale, with the Excalidraw scene in its <metadata> (to edit it again) and the
 * drawing's scale in data attributes on the root.
 */
import { exportScene, getCommonBounds, loadFromBlob } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI, ExcalidrawInitialDataState } from "@excalidraw/excalidraw/types";
import { exportGeometry, GEOMETRY_ID } from "./geometryExport";
import { exportMarkup, MARKUP_ID } from "./markupExport";
import { inlineImages, printableFiles } from "./printable";
import { EXCALIDRAW_WEIGHTS, ISO_WEIGHTS, WEIGHTS_ATTRIBUTE, weightsAttribute, weightsFromAttribute, type Weights } from "./lineweights";
import { atAttribute, atFromAttribute, clipFor, PAGE_AT_ATTRIBUTE, PAGE_ATTRIBUTE, pageAttribute, pageFromAttribute, pageRects, type Page, type Point } from "./page";
import { DEFAULT_SCALE, MM_PER_PX, scaleAttributes, scaleFromAttributes, type DrawingScale } from "./scale";
import { UNDERLAY_ATTRIBUTE, UNDERLAY_IMAGE_ATTRIBUTE, underlayAttribute, underlayFromAttribute, type Underlay } from "./underlay";

/** A drafting look for new elements: no hand-drawn wobble, sharp corners, thin lines, Liberation Sans. */
export const DRAFTING_STATE = {
  currentItemRoughness: 0,
  currentItemStrokeWidthKey: "thin", // new lines at the Thin preset
  currentItemFontFamily: 9, // Liberation Sans
  currentItemRoundness: "sharp",
  currentItemArrowType: "sharp",
  objectsSnapModeEnabled: false, // ymdraw snaps instead
  gridModeEnabled: false,
  viewBackgroundColor: "transparent", // the page shows through (PageLayer)
} as const;

export interface Drawing {
  initialData: ExcalidrawInitialDataState;
  scale: DrawingScale;
  /** Whether the file said its scale (a drawing to scale: width_ratio can't resize it). */
  scaled: boolean;
  /** The lineweight presets (paper mm): Excalidraw's three stroke width buttons. */
  weights: Weights;
  /** The page it was last saved for, and where the page sat (null: not yet placed). */
  page: Page | null;
  pageAt: Point | null;
  /** The PDF page under the drawing (underlay.ts), and the picture of its view saved with it last time. */
  underlay: Underlay | null;
  underlayPicture: string | null;
}

export async function readDrawing(svg: string | null): Promise<Drawing> {
  if (!svg?.trim()) return { initialData: { elements: [], appState: { ...DRAFTING_STATE } as any }, scale: DEFAULT_SCALE, scaled: false, weights: ISO_WEIGHTS, page: null, pageAt: null, underlay: null, underlayPicture: null };
  const root = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;
  const found = scaleFromAttributes((n) => root.getAttribute(n));
  const scene = await loadFromBlob(new Blob([svg], { type: "image/svg+xml" }), null, null);
  return {
    initialData: { elements: scene.elements, appState: { ...scene.appState, ...DRAFTING_STATE } as any, files: scene.files },
    scale: found ?? DEFAULT_SCALE,
    scaled: Boolean(found),
    // Saved before lineweights: Excalidraw's own widths, so its buttons still match.
    weights: weightsFromAttribute(root.getAttribute(WEIGHTS_ATTRIBUTE)) ?? EXCALIDRAW_WEIGHTS,
    page: pageFromAttribute(root.getAttribute(PAGE_ATTRIBUTE)),
    pageAt: atFromAttribute(root.getAttribute(PAGE_AT_ATTRIBUTE)),
    underlay: underlayFromAttribute(root.getAttribute(UNDERLAY_ATTRIBUTE)),
    underlayPicture: root.querySelector(`[${UNDERLAY_IMAGE_ATTRIBUTE}]`)?.getAttribute("href") ?? null,
  };
}

const mm = (px: number) => `${Math.round(px * MM_PER_PX * 1000) / 1000}mm`;

const PADDING = 8;
const CLIP_ID = "ymdraw-content-box";

/**
 * The drawing as SVG text: width and height in mm, the scene embedded, the scale
 * as attributes. With a page: never bigger than its content box (see page.ts).
 * Over a PDF page (an underlay): always just the view (the content box), with a
 * picture of the sheet's view behind the drawing for viewers (YmStudio's card);
 * ymprint leaves the picture out and prints the PDF page itself.
 */
export async function writeDrawing(
  api: ExcalidrawImperativeAPI,
  scale: DrawingScale | null,
  weights: Weights,
  page: { page: Page; at: Point } | null = null,
  dashedAs = "hidden",
  underlay: { spec: Underlay; picture: string | null } | null = null,
): Promise<string> {
  const elements = api.getSceneElements().filter((e) => !e.isDeleted);
  const svg = await exportScene({
    type: "svg",
    // Images svglib can't draw (WebP, GIF, ...) as PNG, so they print (printable.ts).
    data: { elements: api.getSceneElements(), appState: api.getAppState() as any, files: await printableFiles(api.getFiles()) },
    config: { canvasBackgroundColor: false, padding: PADDING, embedScene: true },
  });
  const w = parseFloat(svg.getAttribute("width") ?? "0"), h = parseFloat(svg.getAttribute("height") ?? "0");
  if (!svg.getAttribute("viewBox")) svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
  svg.setAttribute("width", mm(w));
  svg.setAttribute("height", mm(h));
  if (scale) for (const [k, v] of Object.entries(scaleAttributes(scale))) svg.setAttribute(k, v);
  svg.setAttribute("data-ymdraw", "1");
  svg.setAttribute(WEIGHTS_ATTRIBUTE, weightsAttribute(weights));
  // Images as plain <image>s, which svglib (ymprint) prints at any size (printable.ts).
  inlineImages(svg);
  nestGroups(svg, api.getSceneElements());
  // Then the clip (round the groups too).
  if (page) {
    svg.setAttribute(PAGE_ATTRIBUTE, pageAttribute(page.page));
    svg.setAttribute(PAGE_AT_ATTRIBUTE, atAttribute(page.at));
    const box = pageRects(page.page, page.at).content;
    if (underlay) {
      // The picture's origin in the scene: the elements' bounds, less the padding (or, empty, anywhere).
      const [minX, minY] = elements.length ? getCommonBounds(elements as any) : [box.x, box.y];
      const view = { x: box.x - minX + PADDING, y: box.y - minY + PADDING, w: box.w, h: box.h };
      clipTo(svg, view);
      svg.setAttribute(UNDERLAY_ATTRIBUTE, underlayAttribute(underlay.spec));
      if (underlay.picture) {
        const img = svg.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "image");
        for (const [k, v] of Object.entries({ x: view.x, y: view.y, width: view.w, height: view.h })) img.setAttribute(k, String(v));
        img.setAttribute("preserveAspectRatio", "none");
        img.setAttribute("href", underlay.picture);
        img.setAttribute(UNDERLAY_IMAGE_ATTRIBUTE, "1");
        const g = svg.querySelector(`g[clip-path="url(#${CLIP_ID})"]`)!;
        g.insertBefore(img, g.firstChild);
      }
    } else if (elements.length) {
      // The picture's origin in the scene: the elements' bounds, less the padding.
      const [minX, minY] = getCommonBounds(elements as any);
      const clip = clipFor({ x: 0, y: 0, w, h }, { x: box.x - minX + PADDING, y: box.y - minY + PADDING, w: box.w, h: box.h });
      if (clip) clipTo(svg, clip);
    }
  }
  // The drawn geometry and its style, for ymprint (a namespace gets it as Drawing objects).
  const meta = svg.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "metadata");
  meta.setAttribute("id", GEOMETRY_ID);
  meta.textContent = JSON.stringify(exportGeometry(api.getSceneElements() as any, scale ?? DEFAULT_SCALE, dashedAs));
  svg.appendChild(meta);
  // Everything drawn, where it is in the SVG, for ymprint's markup export (a PDF of annotations).
  if (elements.length) {
    const [minX, minY] = getCommonBounds(elements as any);
    const markup = svg.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "metadata");
    markup.setAttribute("id", MARKUP_ID);
    markup.textContent = JSON.stringify(exportMarkup(api.getSceneElements() as any, { x: minX - PADDING, y: minY - PADDING }, dashedAs));
    svg.appendChild(markup);
  }
  return new XMLSerializer().serializeToString(svg);
}

/**
 * Shows only 'r' (SVG units): the viewBox and size, for viewers, and a clip-path
 * round everything painted, for svglib (ymprint), which ignores the viewBox's edge.
 */
function clipTo(svg: Element, r: { x: number; y: number; w: number; h: number }) {
  const ns = "http://www.w3.org/2000/svg";
  const doc = svg.ownerDocument;
  svg.setAttribute("viewBox", `${r.x} ${r.y} ${r.w} ${r.h}`);
  svg.setAttribute("width", mm(r.w));
  svg.setAttribute("height", mm(r.h));
  svg.setAttribute("data-ymdraw-clipped", "1");
  const clipPath = doc.createElementNS(ns, "clipPath");
  clipPath.setAttribute("id", CLIP_ID);
  const rect = doc.createElementNS(ns, "rect");
  for (const [k, v] of Object.entries({ x: r.x, y: r.y, width: r.w, height: r.h })) rect.setAttribute(k, String(v));
  clipPath.appendChild(rect);
  const defs = doc.createElementNS(ns, "defs");
  defs.appendChild(clipPath);
  const g = doc.createElementNS(ns, "g");
  g.setAttribute("clip-path", `url(#${CLIP_ID})`);
  for (const child of [...svg.children]) if (!["metadata", "defs", "style"].includes(child.localName)) g.appendChild(child);
  svg.insertBefore(defs, svg.firstChild);
  svg.appendChild(g);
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
