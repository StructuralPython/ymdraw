/**
 * The drawing's scale: one per drawing. The scene is laid out on paper, at
 * 96 CSS pixels to the inch, so a scene length becomes a paper length, and the
 * scale turns that into a length in the world.
 *
 *   1:50 in metres: 1 mm on paper is 50 mm in the world; 1 m is 20 mm on paper.
 */

export const MM_PER_PX = 25.4 / 96;

export type Unit = "mm" | "m" | "in" | "ft-in";

export interface DrawingScale {
  /** Paper length : world length, in the same units (1:50 is {paper: 1, world: 50}). */
  paper: number;
  world: number;
  /** The units lengths are written in. */
  unit: Unit;
  /** Decimal places (mm, m, in), or the smallest fraction of an inch as a power of two (ft-in: 4 is 1/16"). */
  precision: number;
}

export const DEFAULT_SCALE: DrawingScale = { paper: 1, world: 1, unit: "mm", precision: 0 };

const MM_PER_UNIT: Record<Exclude<Unit, "ft-in">, number> = { mm: 1, m: 1000, in: 25.4 };

/** Metric and imperial presets, as paper : world. */
export const PRESETS: { label: string; paper: number; world: number; unit: Unit; precision: number }[] = [
  ...[1, 2, 5, 10, 20, 25, 50, 100, 200, 500].map((w) => ({ label: `1:${w}`, paper: 1, world: w, unit: (w >= 50 ? "m" : "mm") as Unit, precision: w >= 50 ? 2 : 0 })),
  // Architectural: 1/4" = 1'-0" is 1:48.
  ...[
    ["1\" = 1'-0\"", 12],
    ["1/2\" = 1'-0\"", 24],
    ["1/4\" = 1'-0\"", 48],
    ["1/8\" = 1'-0\"", 96],
    ["1/16\" = 1'-0\"", 192],
  ].map(([label, w]) => ({ label: label as string, paper: 1, world: w as number, unit: "ft-in" as Unit, precision: 4 })),
];

/** The world length of a scene length (px), in millimetres. */
export function worldMm(px: number, scale: DrawingScale): number {
  return px * MM_PER_PX * (scale.world / scale.paper);
}

/** Scene pixels for a world length in millimetres (the inverse of worldMm). */
export function sceneLength(mm: number, scale: DrawingScale): number {
  return (mm * scale.paper) / scale.world / MM_PER_PX;
}

/** A world length in millimetres, written in the scale's units: "4.20 m", "1250", "12'-3 1/2\"". */
export function formatLength(mm: number, scale: DrawingScale): string {
  if (scale.unit === "ft-in") return feetInches(mm / 25.4, scale.precision);
  const value = mm / MM_PER_UNIT[scale.unit];
  const text = value.toFixed(Math.max(0, Math.min(6, scale.precision)));
  return scale.unit === "mm" ? text : `${text} ${scale.unit}`;
}

function gcd(a: number, b: number): number {
  return b ? gcd(b, a % b) : a;
}

/** Inches as feet and inches, to the nearest 1/2^p inch: 147.5 → 12'-3 1/2". */
export function feetInches(inches: number, p: number): string {
  const den = 2 ** Math.max(0, Math.min(8, Math.round(p)));
  const sign = inches < 0 ? "-" : "";
  let units = Math.round(Math.abs(inches) * den); // in 1/den inch
  const feet = Math.floor(units / (12 * den));
  units -= feet * 12 * den;
  const whole = Math.floor(units / den);
  let num = units - whole * den;
  let frac = "";
  if (num) {
    const g = gcd(num, den);
    frac = ` ${num / g}/${den / g}`;
    num = 0;
  }
  return `${sign}${feet}'-${whole}${frac}"`;
}

/** "1:50" or "1/50" → {paper: 1, world: 50}; null if it doesn't read. */
export function parseRatio(text: string): { paper: number; world: number } | null {
  const m = /^\s*(\d+(?:\.\d+)?)\s*[:/]\s*(\d+(?:\.\d+)?)\s*$/.exec(text);
  if (!m) return null;
  const paper = Number(m[1]), world = Number(m[2]);
  return paper > 0 && world > 0 ? { paper, world } : null;
}

export function ratioText(scale: DrawingScale): string {
  return `${scale.paper}:${scale.world}`;
}

/** The scale as the SVG's data attributes, and back. */
export function scaleAttributes(scale: DrawingScale): Record<string, string> {
  return {
    "data-ymdraw-scale": ratioText(scale),
    "data-ymdraw-unit": scale.unit,
    "data-ymdraw-precision": String(scale.precision),
  };
}

export function scaleFromAttributes(get: (name: string) => string | null): DrawingScale | null {
  const ratio = parseRatio(get("data-ymdraw-scale") ?? "");
  const unit = get("data-ymdraw-unit") as Unit | null;
  if (!ratio || !unit || !["mm", "m", "in", "ft-in"].includes(unit)) return null;
  const precision = Number(get("data-ymdraw-precision") ?? "0");
  return { ...ratio, unit, precision: Number.isFinite(precision) ? precision : 0 };
}

/**
 * A typed length, as world millimetres, or null. A bare number is in the
 * drawing's units (inches for feet and inches, as in CAD); a unit can be
 * written: 4200 mm, 420 cm, 4.2 m, 13 in, 13", 12', 12 ft, 12'-6 1/2", 12' 6.5".
 */
export function parseLength(text: string, scale: DrawingScale): number | null {
  const t = text.trim().toLowerCase().replace(/\s+/g, " ");
  if (!t) return null;
  const num = String.raw`(\d+(?:\.\d*)?|\.\d+)`;
  const frac = String.raw`(?:(\d+)\s*/\s*(\d+))`;
  // Inches part: 6, 6.5, 6 1/2, 1/2
  const inches = (whole?: string, n?: string, d?: string) => (whole ? parseFloat(whole) : 0) + (n && d && +d ? +n / +d : 0);
  const ftIn = new RegExp(String.raw`^(-)?${num}\s*(?:'|ft)\s*(?:-?\s*(?:${num})?\s*${frac}?\s*(?:"|in)?)?$`).exec(t);
  if (ftIn && /'|ft/.test(t)) {
    const v = parseFloat(ftIn[2]) * 12 + inches(ftIn[3], ftIn[4], ftIn[5]);
    return (ftIn[1] ? -v : v) * 25.4;
  }
  const inOnly = new RegExp(String.raw`^(-)?(?:${num})?\s*${frac}?\s*(?:"|in)$`).exec(t);
  if (inOnly && (inOnly[2] || inOnly[3])) {
    const v = inches(inOnly[2], inOnly[3], inOnly[4]);
    return (inOnly[1] ? -v : v) * 25.4;
  }
  const m = new RegExp(String.raw`^(-)?${num}\s*(mm|cm|m)?$`).exec(t);
  if (m) {
    const v = parseFloat(m[2]) * (m[1] ? -1 : 1);
    if (m[3]) return v * { mm: 1, cm: 10, m: 1000 }[m[3] as "mm" | "cm" | "m"];
    return scale.unit === "ft-in" ? v * 25.4 : v * MM_PER_UNIT[scale.unit];
  }
  // A bare fraction of an inch in a feet-and-inches drawing: 6 1/2
  const bare = new RegExp(String.raw`^(-)?(?:${num}\s+)?${frac}$`).exec(t);
  if (bare && scale.unit === "ft-in") return (bare[1] ? -1 : 1) * inches(bare[2], bare[3], bare[4]) * 25.4;
  return null;
}
