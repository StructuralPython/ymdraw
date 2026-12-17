import { useEffect, useState } from "react";
import { MAX_COPIES, type ArraySpec } from "./array";
import { formatLength, parseLength, sceneLength, type DrawingScale } from "./scale";

/**
 * Array: copies of the selection along x or y. The spacing is a world length
 * in the drawing's units (any unit can be typed); the preview shows as you type.
 */
export function ArrayDialog({ scale, count: selected, onPreview, onApply, onCancel }: {
  scale: DrawingScale;
  /** How many elements are selected. */
  count: number;
  onPreview: (spec: ArraySpec | null) => void;
  onApply: (spec: ArraySpec) => void;
  onCancel: () => void;
}) {
  const [axis, setAxis] = useState<"x" | "y">("x");
  const [spacing, setSpacing] = useState("");
  const [copies, setCopies] = useState("3");
  const mm = parseLength(spacing, scale);
  const n = Number(copies);
  const okCount = Number.isInteger(n) && n >= 1 && n <= MAX_COPIES;
  const spec: ArraySpec | null = mm !== null && mm !== 0 && okCount ? { axis, spacing: sceneLength(mm, scale), count: n } : null;
  useEffect(() => onPreview(spec), [axis, spacing, copies]); // eslint-disable-line react-hooks/exhaustive-deps
  const example = scale.unit === "ft-in" ? `e.g. 16" or 4'-0"` : `e.g. ${formatLength(600, scale)}`;
  return (
    <div className="ymd-backdrop light" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <form
        className="ymd-dialog ymd-side"
        role="dialog"
        aria-label="Array"
        onSubmit={(e) => {
          e.preventDefault();
          if (spec) onApply(spec);
        }}
        onKeyDown={(e) => e.key === "Escape" && onCancel()}
      >
        <h2>Array</h2>
        <p className="ymd-hint">
          Copies of the {selected === 1 ? "selected element" : `${selected} selected elements`}, in a row or a column.
        </p>
        <fieldset className="ymd-axis">
          <legend>Along</legend>
          <label>
            <input type="radio" name="axis" checked={axis === "x"} onChange={() => setAxis("x")} /> x (across)
          </label>
          <label>
            <input type="radio" name="axis" checked={axis === "y"} onChange={() => setAxis("y")} /> y (up)
          </label>
        </fieldset>
        <label>
          <span>Spacing ({example}; negative goes {axis === "x" ? "left" : "down"})</span>
          <input autoFocus value={spacing} onChange={(e) => setSpacing(e.target.value)} aria-invalid={spacing !== "" && (mm === null || mm === 0)} placeholder={example} />
        </label>
        <label>
          <span>Copies (besides the original)</span>
          <input type="number" min={1} max={MAX_COPIES} value={copies} onChange={(e) => setCopies(e.target.value)} aria-invalid={!okCount} />
        </label>
        {mm !== null && mm !== 0 && okCount && (
          <p className="ymd-hint">
            {n} {n === 1 ? "copy" : "copies"}, {formatLength(Math.abs(mm), scale)} apart: {formatLength(Math.abs(mm) * n, scale)} from the first to the last.
          </p>
        )}
        <div className="ymd-actions">
          <button type="button" onClick={onCancel}>Cancel</button>
          <button type="submit" className="primary" disabled={!spec}>Make copies</button>
        </div>
      </form>
    </div>
  );
}
