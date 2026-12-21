/**
 * Single-key commands, AutoCAD style: L line, C circle, T trim, M move…
 *
 * Excalidraw's own tool letters stay where they agree (L, R, O, E, V, H);
 * those it used for things drafting rarely needs are rebound in the fork
 * (setToolLetterKeys): Text moves to W, Diamond and Arrow keep only their
 * digits (3 and 5), Q (tool lock) becomes the leader, and P pans (the Hand
 * tool, with H) while the pen keeps X.
 */
import { setHostShortcuts, setToolLetterKeys } from "@excalidraw/excalidraw";

/** ymdraw's own commands, by key (lower case; "F3" as named). */
export type Command = "circle" | "dimension" | "leader" | "trim" | "move" | "array" | "snaps";

export const COMMAND_KEYS: Record<string, Command> = {
  c: "circle",
  d: "dimension",
  q: "leader",
  t: "trim",
  m: "move",
  a: "array",
  F3: "snaps",
};

/** The key shown for a command (in its button, tooltip and the help). */
export const KEY_OF: Record<Command, string> = Object.fromEntries(
  Object.entries(COMMAND_KEYS).map(([k, c]) => [c, k.toUpperCase()]),
) as Record<Command, string>;

/** "Trim (T)": a tooltip with its key. */
export const withKey = (text: string, key: string) => `${text} (${key})`;

type Row = { label: string; keys: string[]; isOr?: boolean };

/** The whole list, in the help dialog (? key): the commands… */
const COMMANDS: Row[] = [
  { label: "Line", keys: ["L"] },
  { label: "Rectangle", keys: ["R"] },
  { label: "Circle (the Ellipse tool; a typed size is a diameter)", keys: ["C"] },
  { label: "Ellipse", keys: ["O"] },
  { label: "Text", keys: ["W"] },
  { label: "Dimension", keys: ["D"] },
  { label: "Leader; again for Callout, then Tag", keys: ["Q"] },
  { label: "Trim", keys: ["T"] },
  { label: "Move, rotate, mirror, align (Transform)", keys: ["M"] },
  { label: "Array", keys: ["A"] },
  { label: "Eraser", keys: ["E"] },
  { label: "Pan (the Hand tool)", keys: ["P", "H"] },
  { label: "Pen (freehand)", keys: ["X"] },
  { label: "Snaps on or off", keys: ["F3"] },
];

/** …and the keys held with the mouse. */
const MODIFIERS: Row[] = [
  { label: "Type a size: Ctrl click with a drawing tool", keys: ["Ctrl", "Click"], isOr: false },
  { label: "Copy while dragging", keys: ["Ctrl", "Drag"], isOr: false },
  { label: "No snaps while held", keys: ["Alt"] },
  { label: "Straight across or straight up", keys: ["Shift", "Drag"], isOr: false },
  { label: "Pick from overlapping shapes: Shift with the pointer over them", keys: ["Shift"] },
  { label: "Select what's wholly inside (blue): drag left to right", keys: ["Drag →"] },
  { label: "Select what the box touches (green): drag right to left", keys: ["Drag ←"] },
];

/** Tell the editor (once, before it mounts). */
export function installShortcuts() {
  setToolLetterKeys({ text: "w", diamond: null, arrow: null, hand: ["p", "h"], freedraw: "x" }, null);
  setHostShortcuts({
    caption: "Drafting",
    islands: [
      { caption: "Commands (one key)", items: COMMANDS },
      { caption: "With the mouse", items: MODIFIERS },
    ],
  });
}
