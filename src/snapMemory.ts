/**
 * Snap tracking for drags that move along an axis: resizing by a handle, and
 * a line's point with Shift (orthogonal). The pointer is free to wander off
 * the axis, so it can go and find a point further away: any point it snaps
 * to on the way is remembered for the rest of the drag. While the pointer is
 * within the snap radius of a remembered point along the axis the drag moves
 * on (level with it, for an up-and-down drag), the drag takes that point's
 * coordinate, however far to the side the point is. Several are remembered;
 * the nearest wins. Letting go forgets them. Pure: tested without the editor.
 */
import type { Point } from "./snap";

export type Axis = "x" | "y";

export class SnapMemory {
  private points: Point[] = [];

  get size() {
    return this.points.length;
  }

  get all(): readonly Point[] {
    return this.points;
  }

  clear() {
    this.points = [];
  }

  /** Remembers a point (and what kind of snap it was, for its marker). */
  remember(p: Point, kind?: string) {
    if (!this.points.some((q) => Math.abs(q.x - p.x) < 1e-9 && Math.abs(q.y - p.y) < 1e-9)) this.points.push({ x: p.x, y: p.y, kind } as Point);
  }

  /** The remembered point level with 'value' on 'axis' (within 'tol'), nearest first; or null. */
  along(axis: Axis, value: number, tol: number): Point | null {
    let best: Point | null = null, bestD = tol;
    for (const p of this.points) {
      const d = Math.abs(p[axis] - value);
      if (d <= bestD) (bestD = d), (best = p);
    }
    return best;
  }
}

/**
 * A resize by 'handle' with tracking: for each axis the handle moves, the
 * remembered point level with the pointer, if any. Returns the pointer that
 * puts the dragged edge (or corner) on it, and the points used; null when
 * none is level.
 */
export function trackedResize(
  origin: Point,
  pointer: Point,
  edge: { x: number; y: number },
  handle: string,
  memory: SnapMemory,
  tol: number,
): { pointer: Point; used: Point[] } | null {
  const movesX = /[ew]/.test(handle), movesY = /[ns]/.test(handle);
  const tx = movesX ? memory.along("x", pointer.x, tol) : null;
  const ty = movesY ? memory.along("y", pointer.y, tol) : null;
  if (!tx && !ty) return null;
  return {
    pointer: { x: tx ? origin.x + tx.x - edge.x : pointer.x, y: ty ? origin.y + ty.y - edge.y : pointer.y },
    used: [tx, ty].filter((p): p is Point => p !== null && p !== undefined),
  };
}

/** Straight across ("x": the point moves along x) or straight up ("y"), from 'from', whichever is nearer to 'p'. */
export const orthoAxis = (p: Point, from: Point): Axis => (Math.abs(p.x - from.x) >= Math.abs(p.y - from.y) ? "x" : "y");

/**
 * A line's point with Shift, with tracking: it stays on the axis through
 * 'from' and takes a remembered point's coordinate along it when the pointer
 * is level with that point. 'at' is where it goes otherwise (the pointer, or
 * the snap under it). Returns the point and the remembered one used.
 */
export function trackedOrtho(pointer: Point, at: Point, from: Point, axis: Axis, memory: SnapMemory, tol: number): { point: Point; used: Point | null } {
  const t = memory.along(axis, pointer[axis], tol);
  const v = t ? t[axis] : at[axis];
  return { point: axis === "x" ? { x: v, y: from.y } : { x: from.x, y: v }, used: t };
}

/**
 * Which way a Shift drag goes: decided by the pointer near 'from', then kept
 * once the pointer is more than 'lock' from it, so it can go off to the side
 * to find a point without turning the line. Back within 'lock': decided again.
 */
export function lockedAxis(pointer: Point, from: Point, locked: Axis | null, lock: number): { axis: Axis; locked: Axis | null } {
  const far = Math.hypot(pointer.x - from.x, pointer.y - from.y) > lock;
  const axis = locked && far ? locked : orthoAxis(pointer, from);
  return { axis, locked: far ? axis : null };
}
