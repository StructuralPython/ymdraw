/**
 * A shape's properties: named values the drawing doesn't show, such as a
 * member's mark, grade or load, for the calculations that use the drawing
 * (ymprint's Drawing.properties). Typed one per line, "key: value"; a line
 * without a colon is a tag, with an empty value. Kept as typed in
 * customData.ymdrawProperties, so copies, undo and grouping carry them.
 */
export const PROPERTIES_KEY = "ymdrawProperties";

type WithCustom = { customData?: Record<string, any> | null };

/** The text a shape's properties were typed as, or "". */
export const propertiesText = (el: WithCustom): string =>
  typeof el.customData?.[PROPERTIES_KEY] === "string" ? el.customData[PROPERTIES_KEY] : "";

/** "key: value" lines as a mapping, in their order; a key given twice keeps its last value. */
export function parseProperties(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const at = line.indexOf(":");
    const key = (at < 0 ? line : line.slice(0, at)).trim();
    if (!key) continue;
    out[key] = at < 0 ? "" : line.slice(at + 1).trim();
  }
  return out;
}

/** The change that gives an element these properties (none: removed). */
export function withProperties<T extends WithCustom>(el: T, text: string): Partial<T> {
  const customData = { ...(el.customData ?? {}) };
  const tidy = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).join("\n");
  if (tidy) customData[PROPERTIES_KEY] = tidy;
  else delete customData[PROPERTIES_KEY];
  return { customData } as Partial<T>;
}
