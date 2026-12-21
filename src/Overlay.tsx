/**
 * Drawn over Excalidraw's canvas, in screen pixels: the snap marker and its
 * label, and the dimension being placed.
 */
import { dimensionGeometry } from "./dimension";
import { formatLength, worldMm, type DrawingScale } from "./scale";
import { leaderGeometry, type Frame } from "./leader";
import type { Point, Snap, SnapKind } from "./snap";
import { useStore, type Store } from "./store";

export type View = { scrollX: number; scrollY: number; zoom: number };
export type NodeMark = { point: Point; joint: boolean };
export type Box = { x: number; y: number; w: number; h: number };
/** The trim tool: the cutter's outline (or the ellipse), and the piece under the pointer that would go. */
export type TrimView = { cutter: Point[] | null; waste: Point[] | null; ellipse?: { x: number; y: number; width: number; height: number; angle: number } };
/** A leader being placed: its tip, and the pointer (where the elbow would go). */
export type LeaderDraft = { tip: Snap; cursor: Point; frame: Frame } | null;

export type DimensionDraft = { stage: 0 | 1 | 2; a?: Snap; b?: Snap; cursor?: Point; linear: boolean } | null;

const LABEL: Record<SnapKind, string> = { end: "Endpoint", mid: "Midpoint", cen: "Centre", quad: "Quadrant", int: "Intersection", per: "Perpendicular", nea: "Nearest" };

function Marker({ kind, x, y }: { kind: SnapKind; x: number; y: number }) {
  const s = 6;
  const shape = {
    end: <rect x={x - s} y={y - s} width={2 * s} height={2 * s} />,
    mid: <polygon points={`${x},${y - s - 1} ${x + s + 1},${y + s} ${x - s - 1},${y + s}`} />,
    cen: <circle cx={x} cy={y} r={s} />,
    quad: <polygon points={`${x},${y - s - 1} ${x + s + 1},${y} ${x},${y + s + 1} ${x - s - 1},${y}`} />,
    int: <path d={`M${x - s} ${y - s}L${x + s} ${y + s}M${x + s} ${y - s}L${x - s} ${y + s}`} />,
    per: <path d={`M${x - s} ${y + s}H${x + s}M${x - s} ${y + s}V${y - s}M${x - s} ${y}H${x}V${y + s}`} />,
    nea: <path d={`M${x - s} ${y - s}H${x + s}L${x - s} ${y + s}H${x + s}Z`} />,
  }[kind];
  return (
    <g className="ymd-marker">
      {shape}
      <text x={x + 12} y={y - 10}>{LABEL[kind]}</text>
    </g>
  );
}

export function Overlay({ view, snap, draft, leader, nodes, trim, array, ghost, pick, track, scale }: {
  view: Store<View>;
  snap: Store<Snap | null>;
  draft: Store<DimensionDraft>;
  leader: Store<LeaderDraft>;
  nodes: Store<NodeMark[]>;
  trim: Store<TrimView>;
  array: Store<Box[]>;
  ghost: Store<Point[][]>;
  /** The entry pointed at in the Shift menu (PickMenu), outlined. */
  pick: Store<Point[][]>;
  /** Snap tracking: from a remembered point to what it lines up (snapMemory.ts). */
  track: Store<Point[][]>;
  scale: DrawingScale;
}) {
  const v = useStore(view), s = useStore(snap), d = useStore(draft), ns = useStore(nodes), tr = useStore(trim), boxes = useStore(array), ghosts = useStore(ghost), picked = useStore(pick), tracks = useStore(track);
  const sx = (p: Point) => (p.x + v.scrollX) * v.zoom, sy = (p: Point) => (p.y + v.scrollY) * v.zoom;
  const l = useStore(leader);
  let preview = null;
  if (l) {
    // A stand-in note, so the shoulder and frame show which side the note goes.
    const g = leaderGeometry(l.tip.point, l.cursor, 46, 16, l.frame);
    preview = (
      <g>
        <polyline className="ymd-preview" points={[l.tip.point, ...g.line.slice(1)].map((p) => `${sx(p)},${sy(p)}`).join(" ")} />
        {g.arrow && <polygon className="ymd-preview-head" points={g.arrow.map((p) => `${sx(p)},${sy(p)}`).join(" ")} />}
        {g.frame && l.frame === "box" && <rect className="ymd-preview" x={sx(g.frame)} y={sy(g.frame)} width={g.frame.w * v.zoom} height={g.frame.h * v.zoom} fill="none" />}
        {g.frame && l.frame === "circle" && <circle className="ymd-preview" cx={sx(g.frame) + (g.frame.w * v.zoom) / 2} cy={sy(g.frame) + (g.frame.h * v.zoom) / 2} r={(g.frame.w * v.zoom) / 2} fill="none" />}
      </g>
    );
  } else if (d?.stage === 1 && d.a && d.cursor) {
    preview = <line className="ymd-preview" x1={sx(d.a.point)} y1={sy(d.a.point)} x2={sx(d.cursor)} y2={sy(d.cursor)} />;
  } else if (d?.stage === 2 && d.a && d.b && d.cursor) {
    const g = dimensionGeometry(d.a.point, d.b.point, d.cursor, d.linear ? "linear" : "aligned");
    if (g) {
      const seg = ([p, q]: [Point, Point], k: number) => <line key={k} className="ymd-preview" x1={sx(p)} y1={sy(p)} x2={sx(q)} y2={sy(q)} />;
      preview = (
        <g>
          {seg(g.ext[0], 0)}
          {seg(g.ext[1], 1)}
          {seg(g.line, 2)}
          <text className="ymd-preview-text" x={sx(g.text.at)} y={sy(g.text.at)} transform={`rotate(${(g.text.angle * 180) / Math.PI} ${sx(g.text.at)} ${sy(g.text.at)})`}>
            {formatLength(worldMm(g.length, scale), scale)}
          </text>
        </g>
      );
    }
  }
  return (
    <svg className="ymd-overlay" aria-hidden="true">
      {tr.cutter && <polyline className="ymd-cutter" points={tr.cutter.map((p) => `${sx(p)},${sy(p)}`).join(" ")} />}
      {tr.ellipse && (
        <ellipse
          className="ymd-cutter"
          cx={sx({ x: tr.ellipse.x + tr.ellipse.width / 2, y: 0 })}
          cy={sy({ x: 0, y: tr.ellipse.y + tr.ellipse.height / 2 })}
          rx={(tr.ellipse.width / 2) * v.zoom}
          ry={(tr.ellipse.height / 2) * v.zoom}
          transform={`rotate(${(tr.ellipse.angle * 180) / Math.PI} ${sx({ x: tr.ellipse.x + tr.ellipse.width / 2, y: 0 })} ${sy({ x: 0, y: tr.ellipse.y + tr.ellipse.height / 2 })})`}
        />
      )}
      {tr.waste && <polyline className="ymd-waste" points={tr.waste.map((p) => `${sx(p)},${sy(p)}`).join(" ")} />}
      {ghosts.map((g, i) => (
        <polyline key={`g${i}`} className="ymd-ghost" points={g.map((p) => `${sx(p)},${sy(p)}`).join(" ")} />
      ))}
      {tracks.map((g, i) => (
        <polyline key={`t${i}`} className="ymd-track" points={g.map((p) => `${sx(p)},${sy(p)}`).join(" ")} />
      ))}
      {picked.map((g, i) => (
        <polyline key={`p${i}`} className="ymd-picked" points={g.map((p) => `${sx(p)},${sy(p)}`).join(" ")} />
      ))}
      {boxes.map((b, i) => (
        <rect key={`a${i}`} className="ymd-array" x={sx(b)} y={sy(b)} width={b.w * v.zoom} height={b.h * v.zoom} />
      ))}
      {ns.map((n, i) => (
        <circle key={i} className={n.joint ? "ymd-node joint" : "ymd-node"} cx={sx(n.point)} cy={sy(n.point)} r={n.joint ? 4.5 : 2.5} />
      ))}
      {preview}
      {s && <Marker kind={s.kind} x={sx(s.point)} y={sy(s.point)} />}
    </svg>
  );
}
