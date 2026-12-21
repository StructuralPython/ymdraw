/**
 * Drawing over a PDF page: choosing the PDF and its page, and the box round
 * the view the drawing is for. See underlay.ts.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { request } from "./host";
import type { View } from "./Overlay";
import type { Point } from "./page";
import { useStore, type Store } from "./store";
import { toSheet, type Underlay, type UnderlayData } from "./underlay";

type PdfFile = { pdf: string; label: string };
type PageInfo = { page: number; size: [number, number]; label: string; thumb?: string };

/** Choose a PDF near the document, then one of its pages. */
export function UnderlayDialog({ onChoose, onCancel }: { onChoose: (pdf: string, page: PageInfo) => void; onCancel: () => void }) {
  const [files, setFiles] = useState<PdfFile[] | null>(null);
  const [filter, setFilter] = useState("");
  const [pdf, setPdf] = useState<string | null>(null);
  const [pages, setPages] = useState<PageInfo[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    request<{ files: PdfFile[] }>("pdfs").then((r) => setFiles(r.files), (e) => setError(String(e.message ?? e)));
  }, []);
  useEffect(() => {
    if (!pdf) return;
    setPages(null);
    setError("");
    request<{ pages: PageInfo[] }>("pages", { pdf, thumbs: 220 }).then(
      (r) => {
        setPages(r.pages);
        if (r.pages.length === 1) onChoose(pdf, r.pages[0]);
      },
      (e) => setError(String(e.message ?? e)),
    );
  }, [pdf]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useMemo(() => (files ?? []).filter((f) => f.label.toLowerCase().includes(filter.trim().toLowerCase())), [files, filter]);
  return (
    <div className="ymd-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="ymd-dialog ymd-underlay-dialog" role="dialog" aria-label="Draw over a PDF" onKeyDown={(e) => e.key === "Escape" && onCancel()}>
        <h2>{pdf ? "Choose the sheet" : "Draw over a PDF"}</h2>
        {!pdf && (
          <>
            <p className="ymd-hint">
              The PDF's page goes under the drawing, at its own size. Your lines snap to its lines; the PDF itself isn't changed. When the document is printed, the page prints under the drawing.
            </p>
            <input autoFocus placeholder="Find a PDF" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Find a PDF" />
            <ul className="ymd-pdf-list">
              {files === null && !error && <li className="ymd-hint">Looking for PDFs…</li>}
              {files !== null && !shown.length && <li className="ymd-hint">{files.length ? "No PDF's name has that in it." : "No PDFs were found in this project's folders (or, outside a project, in the folder above the document's)."}</li>}
              {shown.map((f) => (
                <li key={f.pdf}>
                  <button onClick={() => setPdf(f.pdf)}>{f.label}</button>
                </li>
              ))}
            </ul>
          </>
        )}
        {pdf && (
          <>
            <p className="ymd-hint">{(files ?? []).find((f) => f.pdf === pdf)?.label ?? pdf}</p>
            <div className="ymd-sheet-grid">
              {pages === null && !error && <p className="ymd-hint">Reading the PDF…</p>}
              {pages?.map((p) => (
                <button key={p.page} onClick={() => onChoose(pdf, p)} title={`Page ${p.page}: ${inches(p.size)}`}>
                  {p.thumb ? <img src={p.thumb} alt="" /> : <span className="ymd-sheet-blank" />}
                  <span>
                    {p.label && p.label !== String(p.page) ? `${p.label} · ` : ""}page {p.page}
                    <small>{inches(p.size)}</small>
                  </span>
                </button>
              ))}
            </div>
          </>
        )}
        {error && <p className="ymd-error" role="alert">{error}</p>}
        <div className="ymd-actions">
          {pdf && <button onClick={() => (setPdf(null), setPages(null), setError(""))}>Back</button>}
          <button onClick={onCancel}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

/** A page size as it's known on a drawing: 42 × 30 in (or mm, when it isn't whole inches). */
function inches([w, h]: [number, number]): string {
  const wi = w / 72, hi = h / 72;
  const whole = (v: number) => Math.abs(v - Math.round(v)) < 0.02;
  return whole(wi) && whole(hi) ? `${Math.round(wi)} × ${Math.round(hi)} in` : `${Math.round(wi * 25.4)} × ${Math.round(hi * 25.4)} mm`;
}

/**
 * Drag a box round a view on the sheet: the part of it the drawing is for.
 * Enter takes the whole sheet; Escape keeps the view as it was.
 */
export function ViewPicker({ view, origin, size, onPick, onCancel, first }: {
  view: Store<View>;
  /** The sheet's top-left corner in the scene. */
  origin: Point;
  size: [number, number];
  onPick: (box: Underlay["view"]) => void;
  onCancel: () => void;
  /** Choosing a view for a new underlay (Escape then takes the whole sheet). */
  first: boolean;
}) {
  const v = useStore(view);
  const host = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ a: Point; b: Point } | null>(null);
  const scene = (e: { clientX: number; clientY: number }): Point => {
    const r = host.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / v.zoom - v.scrollX, y: (e.clientY - r.top) / v.zoom - v.scrollY };
  };
  const whole: Underlay["view"] = [0, 0, size[0], size[1]];
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Enter") (e.preventDefault(), onPick(whole));
      else if (e.key === "Escape") (e.preventDefault(), first ? onPick(whole) : onCancel());
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  const toBox = (a: Point, b: Point): Underlay["view"] => {
    const p = toSheet(origin, a), q = toSheet(origin, b);
    const clamp = (x: number, max: number) => Math.max(0, Math.min(max, x));
    return [clamp(Math.min(p.x, q.x), size[0]), clamp(Math.min(p.y, q.y), size[1]), clamp(Math.max(p.x, q.x), size[0]), clamp(Math.max(p.y, q.y), size[1])];
  };
  const screen = (p: Point) => ({ x: (p.x + v.scrollX) * v.zoom, y: (p.y + v.scrollY) * v.zoom });
  const a = drag && screen(drag.a), b = drag && screen(drag.b);
  return (
    <div
      ref={host}
      className="ymd-view-picker"
      onPointerDown={(e) => {
        e.preventDefault();
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        const p = scene(e);
        setDrag({ a: p, b: p });
      }}
      onPointerMove={(e) => drag && setDrag({ ...drag, b: scene(e) })}
      onPointerUp={(e) => {
        if (!drag) return;
        const box = toBox(drag.a, scene(e));
        setDrag(null);
        // A click, or a sliver: not a view.
        if (box[2] - box[0] < 20 || box[3] - box[1] < 20) return;
        onPick(box);
      }}
    >
      <div className="ymd-view-banner" role="status">
        Drag a box round the view this drawing is for: what's in it prints. <kbd className="ymd-kbd">Enter</kbd> the whole sheet
        {first ? "" : <> · <kbd className="ymd-kbd">Esc</kbd> keep the view</>}
      </div>
      {a && b && <div className="ymd-view-box" style={{ left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) }} />}
    </div>
  );
}

/** The part of the sheet's image in 'box' (points), as a JPEG data URL no bigger than 'maxPx' across. */
export async function pictureOf(data: UnderlayData, box: Underlay["view"], maxPx = 2000): Promise<string | null> {
  const img = new Image();
  img.src = data.image.url;
  try {
    await img.decode();
  } catch {
    return null;
  }
  const [ix0, iy0, ix1, iy1] = data.image.box;
  const kx = img.naturalWidth / (ix1 - ix0), ky = img.naturalHeight / (iy1 - iy0);
  const sx = (box[0] - ix0) * kx, sy = (box[1] - iy0) * ky, sw = (box[2] - box[0]) * kx, sh = (box[3] - box[1]) * ky;
  const k = Math.min(1, maxPx / Math.max(sw, sh));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(sw * k));
  canvas.height = Math.max(1, Math.round(sh * k));
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.85);
}
