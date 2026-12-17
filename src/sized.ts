/**
 * A line's width and height are the extent of its points: Excalidraw's skeletons
 * leave them at a default of 100, which misleads anything that reads them.
 */
export function sized<T extends { type: string; points?: readonly (readonly [number, number])[] }>(els: T[]): T[] {
  for (const e of els as any[]) {
    if (!e.points?.length || (e.type !== "line" && e.type !== "arrow")) continue;
    const xs = e.points.map((p: number[]) => p[0]), ys = e.points.map((p: number[]) => p[1]);
    e.width = Math.max(...xs) - Math.min(...xs);
    e.height = Math.max(...ys) - Math.min(...ys);
  }
  return els;
}
