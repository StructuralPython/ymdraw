/**
 * Elements in drawing order, each with a valid fractional index. Excalidraw
 * keeps elements ordered by `index`. ymdraw appends new elements (copies,
 * rebuilt dimensions and leaders) whose index is missing or copied from
 * another element. Excalidraw repairs that in production, but in development
 * it throws InvalidFractionalIndexError (Array failing at random, once a
 * minute). So every update that adds elements goes through here.
 */
import { syncInvalidIndicesImmutable } from "@excalidraw/element";
import type { ExcalidrawElement } from "@excalidraw/element/types";

export function ordered(elements: readonly ExcalidrawElement[]): ExcalidrawElement[] {
  const synced = syncInvalidIndicesImmutable(elements);
  return synced ? elements.map((e) => synced.get(e.id) ?? e) : [...elements];
}
