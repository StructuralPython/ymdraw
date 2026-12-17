/**
 * Drawn over Excalidraw's canvas, in screen pixels: the snap marker and its
 * label, and the dimension being placed.
 */
import { dimensionGeometry } from "./dimension";
import { formatLength, worldMm, type DrawingScale } from "./scale";
import type { Point, Snap, SnapKind } from "./snap";
import { useStore, type Store } from "./store";

export type View = { scrollX: number; scrollY: number; zoom: number };
export type NodeMark = { point: Point; joint: boolean };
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

export function Overlay({ view, snap, draft, nodes, scale }: { view: Store<View>; snap: Store<Snap | null>; draft: Store<DimensionDraft>; nodes: Store<NodeMark[]>; scale: DrawingScale }) {
  const v = useStore(view), s = useStore(snap), d = useStore(draft), ns = useStore(nodes);
  const sx = (p: Point) => (p.x + v.scrollX) * v.zoom, sy = (p: Point) => (p.y + v.scrollY) * v.zoom;
  let preview = null;
  if (d?.stage === 1 && d.a && d.cursor) {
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
      {ns.map((n, i) => (
        <circle key={i} className={n.joint ? "ymd-node joint" : "ymd-node"} cx={sx(n.point)} cy={sy(n.point)} r={n.joint ? 4.5 : 2.5} />
      ))}
      {preview}
      {s && <Marker kind={s.kind} x={sx(s.point)} y={sy(s.point)} />}
    </svg>
  );
}
