import { Excalidraw, hashElementsVersion } from "@excalidraw/excalidraw";
import type { SnapPointerContext } from "@excalidraw/excalidraw";
import type { AppState, ExcalidrawImperativeAPI, PointerDownState } from "@excalidraw/excalidraw/types";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import { addElements, buildDimension, followDimensions, newDimension } from "./dimensionElements";
import { chooseAnchors, NodeIndex } from "./nodes";
import { hosted, onHostMessage, send } from "./host";
import { Overlay, type DimensionDraft, type NodeMark, type View } from "./Overlay";
import { ratioText, type DrawingScale } from "./scale";
import { ScaleDialog } from "./ScaleDialog";
import { findSnap, linePoints, SNAP_KINDS, type Point, type Snap, type SnapKind } from "./snap";
import { createStore } from "./store";
import { readDrawing, writeDrawing, type Drawing } from "./svgFile";
import "./ymdraw.css";

const DIMENSION = "dimension";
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
    if (t === DIMENSION) api.current.setActiveTool({ type: "custom", customType: DIMENSION, locked: true });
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
        // The dimension tool locks Excalidraw's tool (so it stays on); leaving it, put the lock back as it was.
        if (live.current.tool === DIMENSION && appState.activeTool.locked && !lockBefore.current && t !== DIMENSION)
          queueMicrotask(() => api.current?.setActiveTool({ type: appState.activeTool.type as any, locked: false } as any));
        if (t === DIMENSION) lockBefore.current = lockWas.current;
        live.current.tool = t;
        setTool(t);
        stores.draft.set(t === DIMENSION ? { stage: 0, linear: false } : null);
        if (t === DIMENSION) api.current?.setCursor("crosshair");
        if (!DRAWING_TOOLS.has(t) && t !== DIMENSION) stores.snap.set(null);
      }
      if (t !== DIMENSION) lockWas.current = appState.activeTool.locked;
      if (api.current) {
        const all = api.current.getSceneElementsIncludingDeleted();
        const changed = nodeIndex.current.sync(all as any);
        // Dimensions follow what they measure; one being dragged waits until it is let go.
        const holding = appState.cursorButton === "down" ? new Set(Object.keys(appState.selectedElementIds)) : new Set<string>();
        followDimensions(api.current, live.current.scale, nodeIndex.current, { holding });
        if (changed.size && showNodesRef.current) publishNodes();
      }
      const hash = hashElementsVersion(api.current?.getSceneElementsIncludingDeleted() ?? elements);
      if (saved.current === null) saved.current = hash;
      else if (hash !== saved.current) markDirty(true);
    },
    [markDirty, stores],
  );

  // The dimension tool: point A, point B, then where the dimension line goes.
  const onPointerDown = useCallback(
    (activeTool: AppState["activeTool"], state: PointerDownState) => {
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
      <Overlay view={stores.view} snap={stores.snap} draft={stores.draft} nodes={stores.nodes} scale={scale} />
      {askScale && <ScaleDialog scale={scale} onSet={setDrawingScale} onCancel={() => setAskScale(false)} />}
    </div>
  );
}
