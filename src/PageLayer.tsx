/**
 * The page behind the drawing: grey all round, the sheet in white, the margins
 * dashed and the content box (what prints) outlined. Excalidraw's canvas is
 * transparent over it. Above the drawing, a label on the page's corner moves the
 * page when dragged, and a notice says when part of the drawing won't print.
 */
import { useRef } from "react";
import type { View } from "./Overlay";
import { pageRects, pageText, type Page, type Point, type Rect } from "./page";
import { useStore, type Store } from "./store";

export function PageLayer({ view, page, at, images, sheet }: {
  view: Store<View>;
  page: Page;
  at: Point;
  /** Pictures on the page (a PDF sheet under the drawing, and a sharper piece of it), in scene rectangles. */
  images?: { url: string; rect: Rect }[];
  /** The page is a PDF sheet: what's outside the view (the content box) is shaded, as it doesn't print. */
  sheet?: boolean;
}) {
  const v = useStore(view);
  const r = pageRects(page, at);
  const box = (b: { x: number; y: number; w: number; h: number }) => ({ x: (b.x + v.scrollX) * v.zoom, y: (b.y + v.scrollY) * v.zoom, width: b.w * v.zoom, height: b.h * v.zoom });
  const sameBox = Math.abs(r.margins.w - r.content.w) < 0.5 && Math.abs(r.margins.h - r.content.h) < 0.5;
  const ring = (o: ReturnType<typeof box>, i: ReturnType<typeof box>) =>
    `M${o.x},${o.y}h${o.width}v${o.height}h${-o.width}z M${i.x},${i.y}v${i.height}h${i.width}v${-i.height}z`;
  return (
    <svg className="ymd-page-layer" aria-hidden="true">
      <rect className="ymd-page-sheet" {...box(r.page)} />
      {images?.map((im, i) => <image key={i} href={im.url} {...box(im.rect)} preserveAspectRatio="none" />)}
      {sheet ? (
        <>
          <path className="ymd-sheet-veil" d={ring(box(r.page), box(r.content))} fillRule="evenodd" />
          <rect className="ymd-sheet-view" {...box(r.content)} />
        </>
      ) : (
        <>
          <rect className="ymd-page-margins" {...box(r.margins)} />
          {!sameBox && <rect className="ymd-page-content" {...box(r.content)} />}
        </>
      )}
    </svg>
  );
}

/** The page's label, on its top-right corner: drag it to move the page. */
export function PageHandle({ view, page, at, onMove, outside, label }: {
  view: Store<View>;
  page: Page;
  at: Point;
  /** The page dragged: its new place ('done': the drag ended). Without it, the page stays put. */
  onMove?: (at: Point, done: boolean) => void;
  outside: Store<boolean>;
  /** What the label says, instead of the page's size. */
  label?: string;
}) {
  const v = useStore(view);
  const out = useStore(outside);
  const drag = useRef<{ x: number; y: number; at: Point } | null>(null);
  const r = pageRects(page, at).page;
  const right = (r.x + r.w + v.scrollX) * v.zoom, top = (r.y + v.scrollY) * v.zoom;
  return (
    <>
      <div
        className={onMove ? "ymd-page-handle" : "ymd-page-handle fixed"}
        style={{ left: right, top, transform: "translate(-100%, calc(-100% - 4px))" }}
        title={onMove ? "The page this drawing prints on. Drag to move the page" : "The PDF page under the drawing"}
        onPointerDown={(e) => {
          if (!onMove) return;
          e.preventDefault();
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, at };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (d) onMove?.({ x: d.at.x + (e.clientX - d.x) / v.zoom, y: d.at.y + (e.clientY - d.y) / v.zoom }, false);
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          drag.current = null;
          if (d) onMove?.({ x: d.at.x + (e.clientX - d.x) / v.zoom, y: d.at.y + (e.clientY - d.y) / v.zoom }, true);
        }}
      >
        {onMove && <span aria-hidden="true">⠿</span>} {label ?? pageText(page)}
      </div>
      {out && (
        <div className="ymd-page-notice" role="status">
          {label
            ? "Part of the drawing is outside the view. It stays in the drawing, but won't print."
            : "Part of the drawing is outside the page's content box. It stays in the drawing, but won't print."}
        </div>
      )}
    </>
  );
}
