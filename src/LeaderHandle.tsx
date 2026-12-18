/**
 * The tip handle of the selected leader: a dot at its arrow's tip that moves
 * only the tip, so the arrow can be re-pointed without moving the note. It
 * snaps as drawing does (Alt: no snap); letting go anchors the tip to what is
 * there, as one undo step.
 */
import { useRef } from "react";
import type { View } from "./Overlay";
import type { Point } from "./snap";
import { useStore, type Store } from "./store";

/** The selected leader (its group) and where its tip is. */
export type TipHandle = { gid: string; tip: Point } | null;

export function LeaderHandle({ view, handle, onDrag, onDrop }: {
  view: Store<View>;
  handle: Store<TipHandle>;
  /** The pointer's scene position while dragging (Alt held: no snap). */
  onDrag: (gid: string, p: Point, alt: boolean) => void;
  onDrop: (gid: string, p: Point, alt: boolean) => void;
}) {
  const v = useStore(view), h = useStore(handle);
  const svg = useRef<SVGSVGElement>(null);
  const dragging = useRef<string | null>(null);
  if (!h) return null;
  const scene = (e: React.PointerEvent): Point => {
    const r = svg.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / v.zoom - v.scrollX, y: (e.clientY - r.top) / v.zoom - v.scrollY };
  };
  const x = (h.tip.x + v.scrollX) * v.zoom, y = (h.tip.y + v.scrollY) * v.zoom;
  return (
    <svg ref={svg} className="ymd-handles">
      <circle
        className="ymd-tip-handle"
        cx={x}
        cy={y}
        r={6}
        role="button"
        aria-label="The arrow's tip: drag to move it"
        onPointerDown={(e) => {
          e.stopPropagation();
          e.preventDefault();
          (e.target as Element).setPointerCapture(e.pointerId);
          dragging.current = h.gid;
        }}
        onPointerMove={(e) => {
          if (dragging.current) onDrag(dragging.current, scene(e), e.altKey);
        }}
        onPointerUp={(e) => {
          const gid = dragging.current;
          dragging.current = null;
          if (gid) onDrop(gid, scene(e), e.altKey);
        }}
      >
        <title>The arrow's tip: drag to move it (snaps; Alt: no snap)</title>
      </circle>
    </svg>
  );
}
