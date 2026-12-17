import { Excalidraw, hashElementsVersion } from "@excalidraw/excalidraw";
import type { SnapPointerContext } from "@excalidraw/excalidraw";
import type { AppState, ExcalidrawImperativeAPI, PointerDownState } from "@excalidraw/excalidraw/types";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import { addElements, buildDimension, followDimensions, newDimension } from "./dimensionElements";
import { chooseAnchors, NodeIndex } from "./nodes";
import { arrayCopies, arraySelection, attachCopies, boundsOf, offsetOf, type ArraySpec } from "./array";
import { ArrayDialog } from "./ArrayDialog";
import { dimensionGroups } from "./dimensionElements";
import { pickElement, polyOf, wastePoints } from "./trim";
import { applyTrim, trimAt } from "./trimElements";
import { hosted, onHostMessage, send } from "./host";
import { Overlay, type Box, type DimensionDraft, type NodeMark, type TrimView, type View } from "./Overlay";
import { ratioText, type DrawingScale } from "./scale";
import { ScaleDialog } from "./ScaleDialog";
import { findSnap, linePoints, SNAP_KINDS, type Point, type Snap, type SnapKind } from "./snap";
import { createStore } from "./store";
import { readDrawing, writeDrawing, type Drawing } from "./svgFile";
import "./ymdraw.css";

const DIMENSION = "dimension";
const TRIM = "trim";
/** ymdraw's own tools (Excalidraw custom tools, kept on until another is chosen). */
const CUSTOM = new Set([DIMENSION, TRIM]);
/** Excalidraw's tools that draw points ymdraw snaps. */
const DRAWING_TOOLS = new Set(["line", "arrow", "rectangle", "diamond", "ellipse"]);
const ALL_KINDS = new Set<SnapKind>(SNAP_KINDS.map((k) => k.kind));

export function DrawingApp() {
  const [doc, setDoc] = useState<{ name: string; drawing: Drawing; key: number } | null>(null);
  const open = useCallback(async (name: string, svg: string | null) => {
    const drawing = await readDrawing(svg);
    setDoc((d) => ({ name, drawing, key: (d?.key ?? 0) + 1 }));
  }, []);
  useEffect(() => {
    if (!hosted) {
      void open("drawing", null);
      return;
    }
    const stop = onHostMessage((m) => void open(m.name, m.svg));
    send({ type: "ymdraw:ready" });
    return stop;
  }, [open]);
  if (!doc) return <div className="ymd-loading">Opening the drawing…</div>;
  return <Editor key={doc.key} name={doc.name} drawing={doc.drawing} onOpen={open} />;
}

type Exclude = { elementId: string; indices: readonly number[] | null };

function Editor({ name, drawing, onOpen }: { name: string; drawing: Drawing; onOpen: (name: string, svg: string | null) => void }) {
  const api = useRef<ExcalidrawImperativeAPI | null>(null);
  const [scale, setScale] = useState<DrawingScale>(drawing.scale);
  const [scaled, setScaled] = useState(drawing.scaled);
  const [askScale, setAskScale] = useState(false);
  const [arrayOf, setArrayOf] = useState<string[] | null>(null);
  /** The trim tool's cutter (an element id), once picked. */
  const cutter = useRef<string | null>(null);
  /** Dimension groups already seen: one that turns up shifted is a copy, re-anchored where it is. */
  const seenDimensions = useRef(new Set<string>());
  const [snapOn, setSnapOn] = useState(true);
  const [kinds, setKinds] = useState<Set<SnapKind>>(ALL_KINDS);
  const [tool, setTool] = useState<string>("selection");
  const [dirty, setDirty] = useState(false);
  const live = useRef({ scale, snapOn, kinds, tool });
  live.current = { ...live.current, scale, snapOn, kinds };

  const stores = useMemo(
    () => ({
      view: createStore<View>({ scrollX: 0, scrollY: 0, zoom: 1 }),
      snap: createStore<Snap | null>(null),
      draft: createStore<DimensionDraft>(null),
      trim: createStore<TrimView>({ cutter: null, waste: null }),
      arrayPreview: createStore<Box[]>([]),
      nodes: createStore<NodeMark[]>([]),
    }),
    [],
  );
  const shift = useRef(false);
  /** Where elements meet: derived from the drawing, kept up to date on every change (never saved). */
  const nodeIndex = useRef(new NodeIndex());
  const [showNodes, setShowNodes] = useState(false);
  const showNodesRef = useRef(false);
  showNodesRef.current = showNodes;
  /** Excalidraw's tool lock before the dimension tool turned it on. */
  const lockWas = useRef(false);
  const lockBefore = useRef(false);
  const saved = useRef<number | null>(null);

  /** The nodes, for the overlay: joints (two or more elements meet) drawn larger. */
  const publishNodes = () => {
    const idx = nodeIndex.current;
    stores.nodes.set(
      [...idx.incidence.keys()].map((n) => ({ point: idx.nodes.coord.get(n)!, joint: new Set(idx.incident(n).map((i) => i.el)).size >= 2 })),
    );
  };

  const elementsNow = () => api.current?.getSceneElements() ?? [];

  /** The snap at 'p', or null; also shown as the marker. */
  const snapAt = useCallback(
    (p: Point, zoom: number, exclude: Exclude[], from: Point | null) => {
      const { snapOn, kinds } = live.current;
      const s = snapOn ? findSnap(p, elementsNow() as any, { zoom, kinds, exclude, from }) : null;
      stores.snap.set(s);
      return s;
    },
    [stores],
  );

  // Excalidraw asks here where its own tools (and the dimension tool's clicks) put a point.
  const snapPointer = useCallback(
    (point: Point, ctx: SnapPointerContext) => {
      const draft = stores.draft.get();
      const dimension = ctx.tool === "custom" && live.current.tool === DIMENSION;
      const applies = dimension
        ? draft?.stage !== 2
        : DRAWING_TOOLS.has(ctx.tool) || (ctx.tool === "selection" && ctx.linearEditing !== null && ctx.phase === "drag");
      if (!applies) {
        stores.snap.set(null);
        return null;
      }
      const exclude: Exclude[] = [];
      let from: Point | null = null;
      if (ctx.newElement) {
        const { id, pointIndex } = ctx.newElement;
        exclude.push({ elementId: id, indices: pointIndex === null ? null : [pointIndex] });
        const el = elementsNow().find((e) => e.id === id);
        if (el && pointIndex !== null && pointIndex >= 1) from = linePoints(el as any)[pointIndex - 1] ?? null;
      }
      if (ctx.linearEditing) exclude.push({ elementId: ctx.linearEditing.id, indices: ctx.linearEditing.pointIndices });
      if (dimension && draft?.stage === 1 && draft.a) from = draft.a.point;
      return snapAt(point, ctx.zoom, exclude, from)?.point ?? null;
    },
    [snapAt, stores],
  );

  const markDirty = useCallback((d: boolean) => {
    setDirty((was) => {
      if (was !== d) send({ type: "ymdraw:dirty", dirty: d });
      return d;
    });
  }, []);

  const save = useCallback(async () => {
    if (!api.current) return;
    const svg = await writeDrawing(api.current, scaled ? live.current.scale : null);
    saved.current = hashElementsVersion(api.current.getSceneElementsIncludingDeleted());
    markDirty(false);
    if (hosted) send({ type: "ymdraw:save", name, svg });
    else {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
      a.download = `${name}.svg`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }
  }, [name, scaled, markDirty]);

  const chooseTool = useCallback((t: string) => {
    if (!api.current) return;
    if (CUSTOM.has(t)) api.current.setActiveTool({ type: "custom", customType: t, locked: true });
    else api.current.setActiveTool({ type: t as any });
  }, []);

  // Keys: Ctrl S saves; Esc steps back out of a dimension; Shift makes it horizontal or vertical.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === "Shift") shift.current = true;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        e.stopPropagation();
        void save();
      }
      if (e.key === "Escape" && live.current.tool === DIMENSION && (stores.draft.get()?.stage ?? 0) > 0) {
        e.preventDefault();
        e.stopPropagation();
        stores.draft.set({ stage: 0, linear: false });
      }
      if (e.key === "Escape" && live.current.tool === TRIM && cutter.current) {
        // Esc: pick another cutter (a second Esc leaves the tool, as Excalidraw does).
        e.preventDefault();
        e.stopPropagation();
        cutter.current = null;
        stores.trim.set({ cutter: null, waste: null });
      }
      // Ctrl Shift G would take a dimension's own group apart: its parts stay together.
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "g" && api.current) {
        const sel = api.current.getAppState().selectedGroupIds ?? {};
        const dims = dimensionGroups(api.current.getSceneElements());
        if (Object.keys(sel).some((g) => sel[g] && dims.has(g))) {
          e.preventDefault();
          e.stopPropagation();
          api.current.setToast({ message: "A dimension stays in one piece: ungroup what it's grouped with instead.", duration: 3000 });
        }
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === "Shift") shift.current = false;
    };
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up, true);
    };
  }, [save, stores]);

  const onChange = useCallback(
    (elements: readonly any[], appState: AppState) => {
      const v = stores.view.get();
      if (v.scrollX !== appState.scrollX || v.scrollY !== appState.scrollY || v.zoom !== appState.zoom.value)
        stores.view.set({ scrollX: appState.scrollX, scrollY: appState.scrollY, zoom: appState.zoom.value });
      const t = appState.activeTool.type === "custom" ? appState.activeTool.customType ?? "custom" : appState.activeTool.type;
      if (t !== live.current.tool) {
        // ymdraw's tools lock Excalidraw's tool (so they stay on); leaving one, put the lock back as it was.
        if (CUSTOM.has(live.current.tool) && appState.activeTool.locked && !lockBefore.current && !CUSTOM.has(t))
          queueMicrotask(() => api.current?.setActiveTool({ type: appState.activeTool.type as any, locked: false } as any));
        if (CUSTOM.has(t) && !CUSTOM.has(live.current.tool)) lockBefore.current = lockWas.current;
        if (live.current.tool === TRIM) {
          cutter.current = null;
          stores.trim.set({ cutter: null, waste: null });
        }
        live.current.tool = t;
        setTool(t);
        stores.draft.set(t === DIMENSION ? { stage: 0, linear: false } : null);
        if (CUSTOM.has(t)) api.current?.setCursor("crosshair");
        if (!DRAWING_TOOLS.has(t) && t !== DIMENSION) stores.snap.set(null);
      }
      if (!CUSTOM.has(t)) lockWas.current = appState.activeTool.locked;
      // The cutter may have changed (undo, a drag): redraw its highlight.
      if (cutter.current) {
        const c = elementsNow().find((e) => e.id === cutter.current);
        const poly = c && polyOf(c as any);
        if (!c) {
          cutter.current = null;
          stores.trim.set({ cutter: null, waste: null });
        } else if (poly) stores.trim.set({ ...stores.trim.get(), cutter: poly.closed ? [...poly.pts, poly.pts[0]] : poly.pts });
      }
      if (api.current) {
        const all = api.current.getSceneElementsIncludingDeleted();
        const changed = nodeIndex.current.sync(all as any);
        // Dimensions follow what they measure; one being dragged waits until it is let go.
        const holding = appState.cursorButton === "down" ? new Set(Object.keys(appState.selectedElementIds)) : new Set<string>();
        followDimensions(api.current, live.current.scale, nodeIndex.current, { holding, seen: seenDimensions.current });
        if (changed.size && showNodesRef.current) publishNodes();
      }
      const hash = hashElementsVersion(api.current?.getSceneElementsIncludingDeleted() ?? elements);
      if (saved.current === null) saved.current = hash;
      else if (hash !== saved.current) markDirty(true);
    },
    [markDirty, stores],
  );

  /** Trim: the element under 'p' to cut (not the cutter, not a dimension). */
  const trimCandidate = (p: Point) => {
    const c = elementsNow().find((e) => e.id === cutter.current);
    if (!c) return null;
    const r = 8 / stores.view.get().zoom;
    const el = pickElement(p, elementsNow() as any[], r, (e: any) => e.id === c.id || Boolean(e.customData?.ymdraw) || e.locked);
    return el ? trimAt(el as any, c, p) : null;
  };

  // The dimension tool: point A, point B, then where the dimension line goes.
  // The trim tool: the cutter, then each piece to remove.
  const onPointerDown = useCallback(
    (activeTool: AppState["activeTool"], state: PointerDownState) => {
      if (activeTool.type === "custom" && activeTool.customType === TRIM && api.current) {
        const p = { x: state.origin.x, y: state.origin.y };
        if (!cutter.current) {
          const r = 8 / stores.view.get().zoom;
          const c = pickElement(p, elementsNow() as any[], r, (e: any) => Boolean(e.customData?.ymdraw) || e.type === "text" || e.type === "freedraw");
          if (!c) {
            api.current.setToast({ message: "Click a line, box or ellipse to cut with.", duration: 2000 });
            return;
          }
          cutter.current = c.id;
          const poly = polyOf(c as any);
          stores.trim.set({ cutter: poly ? (poly.closed ? [...poly.pts, poly.pts[0]] : poly.pts) : null, waste: null, ellipse: c.type === "ellipse" ? (c as any) : undefined });
          return;
        }
        const t = trimCandidate(p);
        if (!t) {
          api.current.setToast({ message: "Nothing here crosses the cutter. Esc picks another cutter.", duration: 2000 });
          return;
        }
        applyTrim(api.current, t);
        stores.trim.set({ ...stores.trim.get(), waste: null });
        return;
      }
      if (activeTool.type !== "custom" || activeTool.customType !== DIMENSION || !api.current) return;
      const d = stores.draft.get() ?? { stage: 0 as const, linear: false };
      const s = stores.snap.get();
      const o = state.origin;
      const hit: Snap = s && Math.hypot(s.point.x - o.x, s.point.y - o.y) < 1e-6 ? s : { point: { x: o.x, y: o.y }, kind: "nea" };
      if (d.stage === 0) stores.draft.set({ stage: 1, a: hit, cursor: hit.point, linear: shift.current });
      else if (d.stage === 1) stores.draft.set({ ...d, stage: 2, b: hit, cursor: hit.point });
      else if (d.a && d.b) {
        const byId = (id: string) => elementsNow().find((e) => e.id === id) as any;
        const anchors = chooseAnchors(nodeIndex.current, d.a, d.b, byId);
        const data = newDimension(shift.current ? "linear" : "aligned", d.a.point, d.b.point, { x: o.x, y: o.y }, anchors);
        if (data) addElements(api.current, buildDimension(data, live.current.scale));
        stores.draft.set({ stage: 0, linear: false });
      }
    },
    [stores],
  );

  const onPointerUpdate = useCallback(
    (payload: { pointer: { x: number; y: number } }) => {
      if (live.current.tool === TRIM) {
        if (!cutter.current) return;
        const t = trimCandidate({ x: payload.pointer.x, y: payload.pointer.y });
        const waste = t ? wastePoints(t.poly, t.plan) : null;
        stores.trim.set({ ...stores.trim.get(), waste });
        return;
      }
      const d = stores.draft.get();
      if (live.current.tool !== DIMENSION || !d) return;
      const p = { x: payload.pointer.x, y: payload.pointer.y };
      if (d.stage === 2) {
        stores.snap.set(null);
        stores.draft.set({ ...d, cursor: p, linear: shift.current });
        return;
      }
      const s = snapAt(p, stores.view.get().zoom, [], d.stage === 1 ? d.a?.point ?? null : null);
      stores.draft.set({ ...d, cursor: s?.point ?? p });
    },
    [snapAt, stores],
  );

  const setDrawingScale = (s: DrawingScale) => {
    setScale(s);
    setScaled(true);
    setAskScale(false);
    live.current.scale = s;
    if (api.current) followDimensions(api.current, s, nodeIndex.current, { force: true, capture: CaptureUpdateAction.IMMEDIATELY });
    markDirty(true);
  };

  const openArray = () => {
    if (!api.current) return;
    const sel = Object.keys(api.current.getAppState().selectedElementIds).filter((id) => api.current!.getAppState().selectedElementIds[id]);
    const els = arraySelection(api.current.getSceneElements(), new Set(sel));
    if (!els.length) {
      api.current.setToast({ message: "Select what to copy first.", duration: 2000 });
      return;
    }
    setArrayOf(els.map((e) => e.id));
  };

  const arrayElements = () => {
    const ids = new Set(arrayOf ?? []);
    return elementsNow().filter((e) => ids.has(e.id));
  };

  const previewArray = (spec: ArraySpec | null) => {
    const b = spec && boundsOf(arrayElements() as any[]);
    if (!spec || !b) return stores.arrayPreview.set([]);
    const boxes: Box[] = [];
    for (let k = 1; k <= Math.min(spec.count, 200); k++) {
      const d = offsetOf(spec, k);
      boxes.push({ x: b.x + d.x, y: b.y + d.y, w: b.w, h: b.h });
    }
    stores.arrayPreview.set(boxes);
  };

  const applyArray = (spec: ArraySpec) => {
    if (!api.current) return;
    const copies = attachCopies(arrayCopies(arrayElements(), spec), api.current.getSceneElements());
    addElements(api.current, copies);
    // The copies are selected, with the original, so the array can be moved as one.
    const selectedElementIds: Record<string, true> = {};
    for (const id of [...(arrayOf ?? []), ...copies.map((c) => c.id)]) selectedElementIds[id] = true;
    api.current.updateScene({ appState: { selectedElementIds } as any });
    stores.arrayPreview.set([]);
    setArrayOf(null);
  };

  const openFile = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".svg,image/svg+xml";
    input.onchange = async () => {
      const f = input.files?.[0];
      if (f) onOpen(f.name.replace(/\.svg$/i, ""), await f.text());
    };
    input.click();
  };

  const renderTopRightUI = () => (
    <div className="ymd-bar">
      <button
        className={tool === DIMENSION ? "active" : ""}
        aria-pressed={tool === DIMENSION}
        title="Dimension: pick two points, then place the line. Shift: horizontal or vertical."
        onClick={() => chooseTool(tool === DIMENSION ? "selection" : DIMENSION)}
      >
        ↔ Dimension
      </button>
      <button
        className={tool === TRIM ? "active" : ""}
        aria-pressed={tool === TRIM}
        title="Trim: click the cutter, then each piece to remove. Esc: another cutter."
        onClick={() => chooseTool(tool === TRIM ? "selection" : TRIM)}
      >
        ✂ Trim
      </button>
      <button title="Array: copies of the selection along x or y" onClick={openArray}>
        ⋯ Array
      </button>
      <details className="ymd-snaps">
        <summary className={snapOn ? "active" : ""} title="Object snaps">
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
            <rect x="4" y="4" width="6" height="6" />
            <path d="M7 0v3M7 11v3M0 7h3M11 7h3" />
          </svg>
          Snap
        </summary>
        <div className="ymd-menu">
          <label>
            <input type="checkbox" checked={snapOn} onChange={(e) => setSnapOn(e.target.checked)} /> Snap to objects
          </label>
          <label title="Where elements meet (joints), found from the drawing">
            <input
              type="checkbox"
              checked={showNodes}
              onChange={(e) => {
                setShowNodes(e.target.checked);
                showNodesRef.current = e.target.checked;
                if (e.target.checked) publishNodes();
                else stores.nodes.set([]);
              }}
            />{" "}
            Show nodes
          </label>
          <hr />
          {SNAP_KINDS.map((k) => (
            <label key={k.kind}>
              <input
                type="checkbox"
                checked={kinds.has(k.kind)}
                disabled={!snapOn}
                onChange={(e) => {
                  const next = new Set(kinds);
                  if (e.target.checked) next.add(k.kind);
                  else next.delete(k.kind);
                  setKinds(next);
                }}
              />{" "}
              {k.label}
            </label>
          ))}
        </div>
      </details>
      <button onClick={() => setAskScale(true)} title="The drawing's scale">
        {scaled ? `Scale ${ratioText(scale)} · ${scale.unit}` : "Set scale…"}
      </button>
      {!hosted && <button onClick={openFile}>Open…</button>}
      <button className="primary" onClick={() => void save()} title="Ctrl S">
        {hosted ? (dirty ? "Save" : "Saved") : "Download"}
      </button>
    </div>
  );

  return (
    <div className="ymd-editor">
      <Excalidraw
        onExcalidrawAPI={(a) => {
          api.current = a;
          if (import.meta.env.DEV) (window as any).ymdrawAPI = a; // for the browser tests
          if (!a) return;
          const st = a.getAppState();
          stores.view.set({ scrollX: st.scrollX, scrollY: st.scrollY, zoom: st.zoom.value });
        }}
        initialData={drawing.initialData}
        onChange={onChange}
        onPointerDown={onPointerDown}
        onPointerUpdate={onPointerUpdate}
        snapPointer={snapPointer}
        onScrollChange={(scrollX, scrollY, zoom) => stores.view.set({ scrollX, scrollY, zoom: zoom.value })}
        renderTopRightUI={renderTopRightUI}
        UIOptions={{ canvasActions: { loadScene: false, saveToActiveFile: false, export: false, saveAsImage: false } }}
        autoFocus
      />
      <Overlay view={stores.view} snap={stores.snap} draft={stores.draft} nodes={stores.nodes} trim={stores.trim} array={stores.arrayPreview} scale={scale} />
      {arrayOf && (
        <ArrayDialog
          scale={scale}
          count={arrayOf.length}
          onPreview={previewArray}
          onApply={applyArray}
          onCancel={() => {
            stores.arrayPreview.set([]);
            setArrayOf(null);
          }}
        />
      )}
      {askScale && <ScaleDialog scale={scale} onSet={setDrawingScale} onCancel={() => setAskScale(false)} />}
    </div>
  );
}
