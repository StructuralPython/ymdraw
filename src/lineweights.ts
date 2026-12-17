/**
 * Lineweights in millimetres on paper, any value. Excalidraw's three stroke
 * width buttons are the drawing's presets (Thin, Medium, Bold), which the
 * drawing saves and the user can change; a selection can also take any weight.
 * Freehand keeps Excalidraw's own widths.
 */
import { MM_PER_PX } from "./scale";

export type WeightKey = "thin" | "medium" | "bold";
export type Weights = Record<WeightKey, number>;

export const WEIGHT_KEYS: { key: WeightKey; label: string }[] = [
  { key: "thin", label: "Thin" },
  { key: "medium", label: "Medium" },
  { key: "bold", label: "Bold" },
];

/** New drawings: ISO pens, 1 : 2 : 4 as Excalidraw's buttons. */
export const ISO_WEIGHTS: Weights = { thin: 0.18, medium: 0.35, bold: 0.7 };
/** Drawings saved before lineweights: Excalidraw's own 1, 2 and 4 px, so their buttons still match. */
export const EXCALIDRAW_WEIGHTS: Weights = { thin: 1 * MM_PER_PX, medium: 2 * MM_PER_PX, bold: 4 * MM_PER_PX };
/** ISO 128 pen sizes, offered as suggestions. */
export const PENS = [0.13, 0.18, 0.25, 0.35, 0.5, 0.7, 1, 1.4, 2];

export const pxOf = (mm: number) => mm / MM_PER_PX;
export const mmOf = (px: number) => Math.round(px * MM_PER_PX * 1000) / 1000;
export const weightsPx = (w: Weights): Weights => ({ thin: pxOf(w.thin), medium: pxOf(w.medium), bold: pxOf(w.bold) });

export const WEIGHTS_ATTRIBUTE = "data-ymdraw-lineweights";
export const weightsAttribute = (w: Weights) => `${mmOf(pxOf(w.thin))} ${mmOf(pxOf(w.medium))} ${mmOf(pxOf(w.bold))}`;

export function weightsFromAttribute(text: string | null): Weights | null {
  const v = (text ?? "").trim().split(/\s+/).map(Number);
  if (v.length !== 3 || v.some((x) => !Number.isFinite(x) || x <= 0)) return null;
  return { thin: v[0], medium: v[1], bold: v[2] };
}

/** A typed lineweight in mm, or null. */
export function parseWeight(text: string): number | null {
  const v = Number(text.trim().replace(/\s*mm$/i, ""));
  return Number.isFinite(v) && v > 0 && v <= 10 ? v : null;
}

type Weighted = { type: string; strokeWidth: number; customData?: Record<string, any> | null };

/** Elements a lineweight applies to (not text, freehand, images or dimension parts). */
export const takesWeight = (el: Weighted) =>
  ["rectangle", "diamond", "ellipse", "line", "arrow"].includes(el.type) && !el.customData?.ymdraw;

const same = (a: number, b: number) => Math.abs(a - b) < 1e-6;

/**
 * A preset changed: the elements drawn at the old value take the new one, as
 * CAD's "by layer" weights do. Returns id → new width (px).
 */
export function reweigh(elements: readonly (Weighted & { id: string })[], key: WeightKey, from: Weights, to: Weights): Map<string, number> {
  const out = new Map<string, number>();
  const was = pxOf(from[key]), now = pxOf(to[key]);
  for (const el of elements) if (takesWeight(el) && same(el.strokeWidth, was)) out.set(el.id, now);
  return out;
}
