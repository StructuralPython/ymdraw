/**
 * Picking from a stack: Shift, pressed with the Pointer tool over shapes that
 * overlap, opens a menu of what is under the pointer, topmost first, so one
 * that is hidden under another can be added to the selection.
 *
 * What a click would select is one entry: a shape, or the group it is in (a
 * dimension, a leader, a group made with Ctrl G), or, inside a group being
 * edited, the shape or the group within it. Pure, so it is tested without the
 * editor: 'hit' says whether a shape is under the pointer.
 */
import { parseProperties, propertiesText } from "./properties";

export interface StackElement {
  id: string;
  type: string;
  isDeleted?: boolean;
  locked?: boolean;
  groupIds: readonly string[];
  containerId?: string | null;
  text?: string;
  points?: readonly (readonly [number, number])[];
  width?: number;
  height?: number;
  boundElements?: readonly { id: string; type: string }[] | null;
  customData?: Record<string, any> | null;
}

export interface StackEntry {
  /** The group (when the entry is one), else the shape's id. */
  key: string;
  group: string | null;
  /** The shapes it selects. */
  ids: string[];
  label: string;
}

const NAMES: Record<string, string> = {
  rectangle: "Rectangle",
  diamond: "Diamond",
  ellipse: "Ellipse",
  arrow: "Arrow",
  text: "Text",
  freedraw: "Freehand",
  image: "Image",
  frame: "Frame",
  embeddable: "Embed",
  iframe: "Embed",
};

const short = (s: string, n = 28) => {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > n ? `${one.slice(0, n - 1)}…` : one;
};

/** What a shape is called in the menu: its kind, then its mark or label, if it has one. */
export function shapeLabel(el: StackElement, all: ReadonlyMap<string, StackElement>): string {
  let name = NAMES[el.type] ?? el.type;
  if (el.type === "ellipse" && el.width && el.height && Math.abs(el.width - el.height) < 1e-6) name = "Circle";
  if (el.type === "line") {
    const pts = el.points ?? [];
    const closed = pts.length > 3 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1];
    name = closed ? "Polygon" : pts.length > 2 ? "Polyline" : "Line";
  }
  const props = parseProperties(propertiesText(el));
  const mark = props.mark ?? props.Mark;
  if (mark) return `${name} ${short(mark, 16)}`;
  if (el.type === "text" && el.text) return `${name}: ${short(el.text)}`;
  const bound = el.boundElements?.find((b) => b.type === "text");
  const label = bound ? all.get(bound.id)?.text : undefined;
  return label ? `${name}: ${short(label)}` : name;
}

/** What a group is called: a dimension or leader by its text, else by how many shapes it has. */
function groupLabel(members: StackElement[]): string {
  const kind = members.find((m) => m.customData?.ymdraw)?.customData?.ymdraw?.kind;
  const text = members.find((m) => m.type === "text" && m.customData?.ymdrawPart === "text")?.text ?? "";
  if (kind === "dimension") return text ? `Dimension ${short(text, 20)}` : "Dimension";
  if (kind === "leader") {
    const frame = members.find((m) => m.customData?.ymdraw)?.customData?.ymdraw?.frame;
    const name = frame === "box" ? "Callout" : frame === "circle" ? "Tag" : "Leader";
    return text ? `${name}: ${short(text)}` : name;
  }
  return `Group of ${members.length}`;
}

/**
 * What is under the pointer, topmost first: one entry per thing a click would
 * select. 'elements' are in drawing order (bottom first). Locked shapes and
 * deleted ones are left out; a container's text counts as its container.
 */
export function stackAt(elements: readonly StackElement[], hit: (el: StackElement) => boolean, editingGroupId: string | null = null): StackEntry[] {
  const byId = new Map(elements.map((e) => [e.id, e]));
  const live = elements.filter((e) => !e.isDeleted);
  const entries: StackEntry[] = [];
  const seen = new Set<string>();
  for (let i = live.length - 1; i >= 0; i--) {
    let el = live[i];
    if (el.locked || !hit(el)) continue;
    if (el.containerId) {
      const c = byId.get(el.containerId);
      if (!c || c.isDeleted || c.locked) continue;
      el = c;
    }
    // The group a click selects: the outermost, or inside the group being edited, the one just within it.
    const at = editingGroupId ? el.groupIds.indexOf(editingGroupId) : -1;
    const group = editingGroupId && at >= 0 ? el.groupIds[at - 1] ?? null : el.groupIds[el.groupIds.length - 1] ?? null;
    const key = group ?? el.id;
    if (seen.has(key)) continue;
    seen.add(key);
    if (group) {
      const members = live.filter((m) => m.groupIds.includes(group));
      entries.push({ key, group, ids: members.map((m) => m.id), label: groupLabel(members) });
    } else {
      const text = el.boundElements?.filter((b) => b.type === "text").map((b) => b.id) ?? [];
      entries.push({ key, group: null, ids: [el.id, ...text], label: shapeLabel(el, byId) });
    }
  }
  return entries;
}
