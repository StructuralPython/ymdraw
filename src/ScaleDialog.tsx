import { useState } from "react";
import { parseRatio, PRESETS, ratioText, type DrawingScale, type Unit } from "./scale";

const UNITS: { unit: Unit; label: string }[] = [
  { unit: "mm", label: "Millimetres" },
  { unit: "m", label: "Metres" },
  { unit: "in", label: "Inches" },
  { unit: "ft-in", label: "Feet and inches" },
];

/** The drawing's scale: a preset or a ratio, the units dimensions are written in, and their precision. */
export function ScaleDialog({ scale, note, onSet, onCancel }: {
  scale: DrawingScale;
  /** Where the scale offered came from (a PDF sheet's view title), or a word on choosing it. */
  note?: string;
  onSet: (s: DrawingScale) => void;
  onCancel: () => void;
}) {
  const [ratio, setRatio] = useState(ratioText(scale));
  const [unit, setUnit] = useState<Unit>(scale.unit);
  const [precision, setPrecision] = useState(scale.precision);
  const parsed = parseRatio(ratio);
  const preset = PRESETS.find((p) => parsed && p.paper === parsed.paper && p.world === parsed.world && p.unit === unit);
  return (
    <div className="ymd-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <form
        className="ymd-dialog"
        role="dialog"
        aria-label="Drawing scale"
        onSubmit={(e) => {
          e.preventDefault();
          if (parsed) onSet({ ...parsed, unit, precision });
        }}
        onKeyDown={(e) => e.key === "Escape" && onCancel()}
      >
        <h2>Drawing scale</h2>
        {note && <p className="ymd-hint">{note}</p>}
        <label>
          <span>Preset</span>
          <select
            value={preset?.label ?? ""}
            onChange={(e) => {
              const p = PRESETS.find((q) => q.label === e.target.value);
              if (p) setRatio(`${p.paper}:${p.world}`), setUnit(p.unit), setPrecision(p.precision);
            }}
          >
            <option value="">Custom</option>
            {PRESETS.map((p) => (
              <option key={p.label}>{p.label}</option>
            ))}
          </select>
        </label>
        <label>
          <span>Scale (paper : world)</span>
          <input autoFocus value={ratio} onChange={(e) => setRatio(e.target.value)} aria-invalid={!parsed} />
        </label>
        <label>
          <span>Lengths in</span>
          <select value={unit} onChange={(e) => setUnit(e.target.value as Unit)}>
            {UNITS.map((u) => (
              <option key={u.unit} value={u.unit}>{u.label}</option>
            ))}
          </select>
        </label>
        <label>
          <span>{unit === "ft-in" ? "Smallest fraction" : "Decimal places"}</span>
          {unit === "ft-in" ? (
            <select value={precision} onChange={(e) => setPrecision(Number(e.target.value))}>
              {[0, 1, 2, 3, 4, 5, 6].map((p) => (
                <option key={p} value={p}>{p ? `1/${2 ** p}"` : '1"'}</option>
              ))}
            </select>
          ) : (
            <input type="number" min={0} max={6} value={precision} onChange={(e) => setPrecision(Number(e.target.value))} />
          )}
        </label>
        <p className="ymd-hint">Dimensions show world lengths at this scale. A drawing with a scale prints at its true size.</p>
        <div className="ymd-actions">
          <button type="button" onClick={onCancel}>Cancel</button>
          <button type="submit" className="primary" disabled={!parsed}>Set scale</button>
        </div>
      </form>
    </div>
  );
}
