import { useEffect, useState } from "react";
import { parseLength, sceneLength, type DrawingScale } from "./scale";
import type { Point } from "./snap";
import { alignOffset, centerOffset, worldToScene, type Extents, type Op, type Side } from "./transform";

export type Tab = "move" | "rotate" | "mirror" | "align";

/** What was picked on the drawing for Align: elements (their extents and centroid), or a point. */
export type Target = { kind: "elements"; count: number; extents: Extents; centroid: Point } | { kind: "point"; point: Point };

/**
 * Move, rotate, mirror and align the selection, as sectionproperties'
 * shift_section, rotate_section, mirror_section, align_to and align_center.
 */
export function TransformDialog({
  scale,
  count,
  selfExtents,
  selfCentroid,
  onPreview,
  onApply,
  onPick,
  picking,
  onEndPick,
  onCancel,
}: {
  scale: DrawingScale;
  /** How many elements are selected. */
  count: number;
  selfExtents: Extents;
  selfCentroid: Point;
  onPreview: (op: Op | null) => void;
  onApply: (op: Op, copy: boolean) => void;
  /** Pick on the drawing: a point (snapped), or elements (for Align). */
  onPick: (what: "point" | "elements", then: (t: Target) => void) => void;
  /** What the drawing is waiting for a click on, while a pick is on (null otherwise). */
  picking: "point" | "elements" | null;
  /** Stop picking (Esc), keeping the dialog open. */
  onEndPick: () => void;
  onCancel: () => void;
}) {
  const [tab, setTab] = useState<Tab>("move");
  const [dx, setDx] = useState("");
  const [dy, setDy] = useState("");
  const [degrees, setDegrees] = useState("90");
  const [axis, setAxis] = useState<"x" | "y">("y");
  const [about, setAbout] = useState<Point | null>(null); // null: the centre of the selection's box
  const [target, setTarget] = useState<Target | null>(null);
  const [inner, setInner] = useState(false);
  const [hover, setHover] = useState<Op | null>(null);
  const [copy, setCopy] = useState(false);
  /** Which button started the pick that is on: the pivot point, or Align's target. */
  const [waitingFor, setWaitingFor] = useState<"about" | "elements" | "point" | null>(null);
  const waiting = picking ? waitingFor : null;
  const center = { x: (selfExtents.minX + selfExtents.maxX) / 2, y: (selfExtents.minY + selfExtents.maxY) / 2 };
  const len = (t: string) => {
    if (!t.trim()) return 0;
    const mm = parseLength(t, scale);
    return mm === null ? null : sceneLength(mm, scale);
  };

  let op: Op | null = null;
  let invalid = false;
  if (tab === "move") {
    const x = len(dx), y = len(dy);
    invalid = x === null || y === null;
    if (!invalid && (x || y)) op = worldToScene({ kind: "shift", x: x!, y: y! });
  } else if (tab === "rotate") {
    const d = Number(degrees);
    invalid = !Number.isFinite(d) || degrees.trim() === "";
    if (!invalid && d % 360 !== 0) op = worldToScene({ kind: "rotate", degrees: d, about: about ?? center });
  } else if (tab === "mirror") op = { kind: "mirror", axis, about: about ?? center };
  else op = hover;

  useEffect(() => onPreview(op), [JSON.stringify(op)]); // eslint-disable-line react-hooks/exhaustive-deps

  const alignOp = (on: Side | "center"): Op | null => {
    if (!target) return null;
    const d =
      on === "center"
        ? centerOffset(selfCentroid, target.kind === "point" ? target.point : target.centroid)
        : alignOffset(selfExtents, target.kind === "point" ? target.point : target.extents, on, inner);
    return { kind: "shift", dx: d.x, dy: d.y };
  };

  const pickPoint = () => {
    setWaitingFor("about");
    onPick("point", (t) => t.kind === "point" && setAbout(t.point));
  };
  const pickTarget = (what: "point" | "elements") => {
    setWaitingFor(what);
    onPick(what, setTarget);
  };
  const CLICK = "Click on the drawing… (Esc)";
  const sideButton = (on: Side | "center", label: string, title: string) => (
    <button
      type="button"
      disabled={!target}
      title={title}
      onMouseEnter={() => setHover(alignOp(on))}
      onMouseLeave={() => setHover(null)}
      onFocus={() => setHover(alignOp(on))}
      onClick={() => {
        const o = alignOp(on);
        if (o) onApply(o, copy);
      }}
    >
      {label}
    </button>
  );
  const aboutChoice = (verb: string) => (
    <fieldset className="ymd-axis">
      <legend>{verb}</legend>
      <label>
        <input type="radio" checked={!about && waiting !== "about"} onChange={() => {
            if (waiting === "about") onEndPick();
            setAbout(null);
          }} /> the centre of the selection
      </label>
      <label>
        <input type="radio" checked={Boolean(about) || waiting === "about"} onChange={pickPoint} /> a point{" "}
        <button type="button" className={waiting === "about" ? "ymd-pick waiting" : "ymd-pick"} aria-pressed={waiting === "about"} onClick={pickPoint}>
          {waiting === "about" ? CLICK : about ? "Picked ✓ (pick again)" : "Pick…"}
        </button>
      </label>
    </fieldset>
  );

  return (
    <div className="ymd-backdrop light" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <form
        className="ymd-dialog ymd-side ymd-transform"
        role="dialog"
        aria-label="Transform"
        onSubmit={(e) => {
          e.preventDefault();
          if (op && tab !== "align") onApply(op, copy);
        }}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          // Esc while a pick is on stops the pick; the dialog stays.
          if (picking) onEndPick();
          else onCancel();
        }}
      >
        <h2>Transform</h2>
        <p className="ymd-hint">{count === 1 ? "The selected element" : `${count} selected elements`}, as sectionproperties moves geometry. y is up; angles turn counter-clockwise.</p>
        <div className="ymd-tabs" role="tablist">
          {(["move", "rotate", "mirror", "align"] as Tab[]).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? "active" : ""} onClick={() => setTab(t)}>
              {{ move: "Move", rotate: "Rotate", mirror: "Mirror", align: "Align" }[t]}
            </button>
          ))}
        </div>

        {tab === "move" && (
          <div className="ymd-pair">
            <label>
              <span>x</span>
              <input autoFocus value={dx} onChange={(e) => setDx(e.target.value)} placeholder="0" aria-invalid={len(dx) === null} />
            </label>
            <label>
              <span>y (up)</span>
              <input value={dy} onChange={(e) => setDy(e.target.value)} placeholder="0" aria-invalid={len(dy) === null} />
            </label>
          </div>
        )}

        {tab === "rotate" && (
          <>
            <label>
              <span>Angle (degrees, counter-clockwise)</span>
              <input autoFocus value={degrees} onChange={(e) => setDegrees(e.target.value)} aria-invalid={invalid} />
            </label>
            <div className="ymd-quick">
              {["90", "-90", "180", "45"].map((d) => (
                <button key={d} type="button" onClick={() => setDegrees(d)}>
                  {d}°
                </button>
              ))}
            </div>
            {aboutChoice("About")}
          </>
        )}

        {tab === "mirror" && (
          <>
            <fieldset className="ymd-axis">
              <legend>Across</legend>
              <label>
                <input type="radio" checked={axis === "y"} onChange={() => setAxis("y")} /> the y axis (left ↔ right)
              </label>
              <label>
                <input type="radio" checked={axis === "x"} onChange={() => setAxis("x")} /> the x axis (up ↔ down)
              </label>
            </fieldset>
            {aboutChoice("Through")}
          </>
        )}

        {tab === "align" && (
          <>
            <div className="ymd-quick">
              <span>To</span>
              <button type="button" className={waiting === "elements" ? "ymd-pick waiting" : "ymd-pick"} aria-pressed={waiting === "elements"} onClick={() => pickTarget("elements")}>
                {waiting === "elements" ? CLICK : target?.kind === "elements" ? `${target.count} element${target.count === 1 ? "" : "s"} ✓` : "Pick elements…"}
              </button>
              <button type="button" className={waiting === "point" ? "ymd-pick waiting" : "ymd-pick"} aria-pressed={waiting === "point"} onClick={() => pickTarget("point")}>
                {waiting === "point" ? CLICK : target?.kind === "point" ? "a point ✓" : "Pick a point…"}
              </button>
            </div>
            <p className="ymd-hint">Against a side of it (align_to), or centroid to centroid (align_center). Hover to see where.</p>
            <div className="ymd-sides">
              {sideButton("top", "Top", "On top of it")}
              <div>
                {sideButton("left", "Left", "To its left")}
                {sideButton("center", "Centroids", "Centroid onto its centroid (align_center)")}
                {sideButton("right", "Right", "To its right")}
              </div>
              {sideButton("bottom", "Bottom", "Below it")}
            </div>
            <label className="ymd-check">
              <input type="checkbox" checked={inner} onChange={(e) => setInner(e.target.checked)} /> Inside it (inner): flush with that side
            </label>
          </>
        )}

        <label className="ymd-check">
          <input type="checkbox" checked={copy} onChange={(e) => setCopy(e.target.checked)} /> Keep the original (make a copy)
        </label>
        <div className="ymd-actions">
          <button type="button" onClick={onCancel}>
            Close
          </button>
          {tab !== "align" && (
            <button type="submit" className="primary" disabled={!op}>
              {copy ? "Make a copy" : "Apply"}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
