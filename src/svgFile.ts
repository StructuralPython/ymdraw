/**
 * A drawing is one SVG: the picture, sized in paper millimetres so it prints to
 * scale, with the Excalidraw scene in its <metadata> (to edit it again) and the
 * drawing's scale in data attributes on the root.
 */
import { exportScene, loadFromBlob } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI, ExcalidrawInitialDataState } from "@excalidraw/excalidraw/types";
import { DEFAULT_SCALE, MM_PER_PX, scaleAttributes, scaleFromAttributes, type DrawingScale } from "./scale";

/** A drafting look for new elements: no hand-drawn wobble, sharp corners, thin lines, Liberation Sans. */
export const DRAFTING_STATE = {
  currentItemRoughness: 0,
  currentItemStrokeWidth: 1,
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
}

export async function readDrawing(svg: string | null): Promise<Drawing> {
  if (!svg?.trim()) return { initialData: { elements: [], appState: { ...DRAFTING_STATE } as any }, scale: DEFAULT_SCALE, scaled: false };
  const root = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;
  const found = scaleFromAttributes((n) => root.getAttribute(n));
  const scene = await loadFromBlob(new Blob([svg], { type: "image/svg+xml" }), null, null);
  return {
    initialData: { elements: scene.elements, appState: { ...scene.appState, ...DRAFTING_STATE } as any, files: scene.files },
    scale: found ?? DEFAULT_SCALE,
    scaled: Boolean(found),
  };
}

const mm = (px: number) => `${Math.round(px * MM_PER_PX * 1000) / 1000}mm`;

/** The drawing as SVG text: width and height in mm, the scene embedded, the scale as attributes. */
export async function writeDrawing(api: ExcalidrawImperativeAPI, scale: DrawingScale | null): Promise<string> {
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
  return new XMLSerializer().serializeToString(svg);
}
