import { Excalidraw, getCommonBounds, hashElementsVersion } from "@excalidraw/excalidraw";
import type { SnapPointerContext } from "@excalidraw/excalidraw";
import type { AppState, ExcalidrawImperativeAPI, PointerDownState } from "@excalidraw/excalidraw/types";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CaptureUpdateAction, newElementWith } from "@excalidraw/excalidraw";
import { addElements, buildDimension, followDimensions, newDimension } from "./dimensionElements";
import { chooseAnchors, NodeIndex } from "./nodes";
import { arrayCopies, arraySelection, attachCopies, boundsOf, offsetOf, type ArraySpec } from "./array";
import { ArrayDialog } from "./ArrayDialog";
import { TransformDialog, type Target } from "./TransformDialog";
import { applyTransform, ghostOf } from "./transformElements";
import { boxCenter, centroidOf, extentsOf, outlineOf, pivotMarks, type Op } from "./transform";
import { dimensionGroups } from "./dimensionElements";
import { newLeader, type Frame } from "./leader";
import { anchorAt, buildLeader, followLeaders, leaderGroups, selectedLeaderTip, setLeaderTip } from "./leaderElements";
import { LeaderHandle, type TipHandle } from "./LeaderHandle";
import { pickElement, polyOf, wastePoints } from "./trim";
import { applyTrim, trimAt } from "./trimElements";
import { hosted, onHostMessage, send } from "./host";
import { DEFAULT_PAGE, pageFromPoints, pageRects, SHEETS, turned, landscape, pageText, within, type Page, type PageBox } from "./page";
import { PageHandle, PageLayer } from "./PageLayer";
import { Overlay, type Box, type DimensionDraft, type LeaderDraft, type NodeMark, type TrimView, type View } from "./Overlay";
import { ratioText, type DrawingScale } from "./scale";
import { ScaleDialog } from "./ScaleDialog";
import { findSnap, linePoints, SNAP_KINDS, type Point, type Snap, type SnapKind } from "./snap";
import { lockedAxis, SnapMemory, trackedOrtho, trackedResize, type Axis } from "./snapMemory";
import { createStore } from "./store";
import { readDrawing, writeDrawing, type Drawing } from "./svgFile";
import { hitElementBoundText, hitElementItself, setLineDashResolver } from "@excalidraw/element";
import { pointFrom } from "@excalidraw/math";
import { stackAt, type StackEntry } from "./pickStack";
import { PickMenu, type PickState } from "./PickMenu";
import { ROUNDNESS, setDirectionalBoxSelection, setDragCopyKey, setStrokeWidthPresets } from "@excalidraw/common";
import { convertToExcalidrawElements } from "@excalidraw/excalidraw";
import { alignSnap, moveSnap, ownBase, ownPoints, resizeSnap, shapeFromSize, SIZE_FIELDS, type Handle, type Shape, type SizeTool } from "./precise";
import { sized } from "./sized";
import { COMMAND_KEYS, installShortcuts, KEY_OF, withKey, type Command } from "./shortcuts";
import { mmOf, parseWeight, PENS, pxOf, reweigh, takesWeight, WEIGHT_KEYS, weightsPx, type WeightKey, type Weights } from "./lineweights";
import { dashPx, LINETYPES, linetypeOf, resolveDash, takesLinetype, withLinetype } from "./linetypes";
import { propertiesText, withProperties } from "./properties";
import { isGeometry } from "./geometryExport";
import { atForView, noteForView, PX_PER_PT, sheetOrigin, SheetSnaps, underlayPage, type Underlay, type UnderlayData } from "./underlay";
import { pictureOf, UnderlayDialog, ViewPicker } from "./UnderlayUI";
import { request } from "./host";
import { setExtraSnaps } from "./snap";

/** The snaps remembered for tracking: points, not the nearest point on a line. */
const TRACKED: ReadonlySet<SnapKind> = new Set<SnapKind>(["end", "mid", "cen", "quad", "int"]);
const same = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 0.01);
const fileName = (path: string) => path.replace(/^.*[\\/]/, "");
/** A length in points as inches on the sheet: 9.4 in. */
const inchesText = (pt: number) => `${Math.round((pt / 72) * 10) / 10}`;
import "./ymdraw.css";

/** The linetype for new lines; Excalidraw's own "dashed" draws as this one (Hidden while new lines are continuous). */
const newLinetype = { id: "continuous" };
const dashedAs = () => (newLinetype.id === "continuous" ? "hidden" : newLinetype.id);
// Excalidraw draws non-solid strokes with ymdraw's AEC patterns. Set before the first render: shapes are cached.
setLineDashResolver((el) => resolveDash(el as any, dashedAs()));
// Alt held means snaps off (Alternate points), so copying a drag is Ctrl (more Control).
setDragCopyKey("ctrlOrCmd");
// Box selection as in CAD: left to right selects what's wholly inside the box
// (a window, blue); right to left, what the box touches (crossing, green).
export const WINDOW_FILL = "rgba(37, 99, 235, 0.14)";
export const CROSSING_FILL = "rgba(22, 163, 74, 0.16)";
setDirectionalBoxSelection({ right: WINDOW_FILL, left: CROSSING_FILL });
// Single-key commands, AutoCAD style (shortcuts.ts).
installShortcuts();

const DIMENSION = "dimension";
const LEADER_TOOL = "leader";
const TRIM = "trim";
/** Picking a point or elements for the Transform dialog. */
const PICK = "pick";
/** ymdraw's own tools (Excalidraw custom tools, kept on until another is chosen). */
const CUSTOM = new Set([DIMENSION, LEADER_TOOL, TRIM, PICK]);
/** Excalidraw's tools that draw points ymdraw snaps. */
const DRAWING_TOOLS = new Set(["line", "arrow", "rectangle", "diamond", "ellipse"]);
const ALL_KINDS = new Set<SnapKind>(SNAP_KINDS.map((k) => k.kind));

export function DrawingApp() {
  const [doc, setDoc] = useState<{ name: string; drawing: Drawing; key: number } | null>(null);
  // The document's page, from YmStudio (it can change while the drawing is open).
  const [hostPage, setHostPage] = useState<PageBox | null>(null);
  // What YmStudio can do for the drawing editor ("underlay": read PDFs for it).
  const [features, setFeatures] = useState<string[]>([]);
  const open = useCallback(async (name: string, svg: string | null) => {
    const drawing = await readDrawing(svg);
    // Excalidraw's three width buttons are the drawing's presets: set before it renders.
    setStrokeWidthPresets(weightsPx(drawing.weights));
    setDoc((d) => ({ name, drawing, key: (d?.key ?? 0) + 1 }));
  }, []);
  useEffect(() => {
    if (!hosted) {
      void open("drawing", null);
      return;
    }
    const stop = onHostMessage((m) => {
      if (m.type === "ymdraw:open") {
        setHostPage(m.page);
        setFeatures(m.features);
        void open(m.name, m.svg);
      } else setHostPage(m.page);
    });
    send({ type: "ymdraw:ready" });
    return stop;
  }, [open]);
  if (!doc) return <div className="ymd-loading">Opening the drawing…</div>;
  return <Editor key={doc.key} name={doc.name} drawing={doc.drawing} onOpen={open} hostPage={hostPage} canUnderlay={features.includes("underlay")} />;
}

type Exclude = { elementId: string; indices: readonly number[] | null };

/** Where a page goes when the drawing has none yet: its content box at the drawing's top-left, or (empty) in view. */
function firstPageAt(elements: readonly any[] | undefined, page: Page) {
  const live = (elements ?? []).filter((e) => !e.isDeleted);
  if (live.length) {
    const [x, y] = getCommonBounds(live);
    return { x, y };
  }
  // At zoom 1, right of Excalidraw's style panel and below the toolbar.
  const r = pageRects(page, { x: 0, y: 0 });
  return { x: 250 - r.page.x, y: 110 - r.page.y };
}

function Editor({ name, drawing, onOpen, hostPage, canUnderlay }: {
  name: string;
  drawing: Drawing;
  onOpen: (name: string, svg: string | null) => void;
  /** The document's page (in YmStudio): it overrides the one the file was saved for. */
  hostPage: PageBox | null;
  /** YmStudio reads PDFs for the drawing editor: a PDF page can go under the drawing. */
  canUnderlay: boolean;
}) {
  const api = useRef<ExcalidrawImperativeAPI | null>(null);
  // A PDF page under the drawing (underlay.ts): it is then the page, with the view as the content box.
  const [underlay, setUnderlay] = useState<Underlay | null>(drawing.underlay);
  const underlayRef = useRef(underlay);
  underlayRef.current = underlay;
  /** The page's image and lines, from YmStudio (null until they come, or when they can't). */
  const [sheetData, setSheetData] = useState<UnderlayData | null>(null);
  const sheetDataRef = useRef(sheetData);
  sheetDataRef.current = sheetData;
  /** A sharper image of the part of the sheet in view, when zoomed in past the whole image's detail. */
  const [sheetTile, setSheetTile] = useState<{ url: string; box: [number, number, number, number]; dpi: number } | null>(null);
  const [sheetStatus, setSheetStatus] = useState<{ text: string; error?: boolean } | null>(null);
  const [chooseUnderlay, setChooseUnderlay] = useState(false);
  /** Choosing the view: "first" for a new underlay. */
  const [pickingView, setPickingView] = useState<false | "first" | "again">(false);
  const [sheetSnapOn, setSheetSnapOn] = useState(true);
  /** The scale read from the view's title, offered in the scale dialog. */
  const [scaleNote, setScaleNote] = useState<{ text: string; scale: DrawingScale } | null>(null);
  // The page: the PDF sheet; else the document's in YmStudio; on its own, the one the file says, or A4.
  const [sheet, setSheet] = useState<Page>(drawing.page ?? DEFAULT_PAGE);
  const page = underlay ? underlayPage(underlay) : hostPage ? pageFromPoints(hostPage) : sheet;
  const [pageAt, setPageAt] = useState(() => drawing.pageAt ?? firstPageAt(drawing.initialData.elements as any, page));
  const pageRef = useRef({ page, at: pageAt });
  pageRef.current = { page, at: pageAt };
  const [scale, setScale] = useState<DrawingScale>(drawing.scale);
  const [scaled, setScaled] = useState(drawing.scaled);
  const [askScale, setAskScale] = useState(false);
  const [arrayOf, setArrayOf] = useState<string[] | null>(null);
  const [transformOf, setTransformOf] = useState<string[] | null>(null);
  /** What the pick tool is picking, and where to send it. */
  const picking = useRef<{ what: "point" | "elements"; then: (t: Target) => void } | null>(null);
  /** The trim tool's cutter (an element id), once picked. */
  const cutter = useRef<string | null>(null);
  const linetypeMenu = useRef<HTMLDetailsElement>(null);
  const modifyMenu = useRef<HTMLDetailsElement>(null);
  const annotateMenu = useRef<HTMLDetailsElement>(null);
  /** Dimension groups already seen: one that turns up shifted is a copy, re-anchored where it is. */
  const seenDimensions = useRef(new Set<string>());
  const [snapOn, setSnapOn] = useState(true);
  /** The linetype the menu shows: the selection's (or "mixed"), else the one for new lines. */
  const [shownLinetype, setShownLinetype] = useState("continuous");
  // The selected shapes' properties: their ids (none: nothing that takes them), and the text if they share it.
  const [selProps, setSelProps] = useState<{ ids: string; text: string; mixed: boolean }>({ ids: "", text: "", mixed: false });
  const [weights, setWeights] = useState<Weights>(drawing.weights);
  const weightsRef = useRef(weights);
  /** The selection's lineweight (mm): a value, "mixed", or null with nothing that takes one selected. */
  const [selWeight, setSelWeight] = useState<number | "mixed" | null>(null);
  const [kinds, setKinds] = useState<Set<SnapKind>>(ALL_KINDS);
  const [tool, setTool] = useState<string>("selection");
  const [dirty, setDirty] = useState(false);
  const live = useRef({ scale, snapOn, kinds, tool });
  live.current = { ...live.current, scale, snapOn, kinds };

  const stores = useMemo(
    () => ({
      view: createStore<View>({ scrollX: 0, scrollY: 0, zoom: 1 }),
      /** Part of the drawing is outside the page's content box. */
      outside: createStore<boolean>(false),
      snap: createStore<Snap | null>(null),
      draft: createStore<DimensionDraft>(null),
      leader: createStore<LeaderDraft>(null),
      trim: createStore<TrimView>({ cutter: null, waste: null }),
      arrayPreview: createStore<Box[]>([]),
      ghost: createStore<Point[][]>([]),
      pickOutline: createStore<Point[][]>([]),
      track: createStore<Point[][]>([]),
      nodes: createStore<NodeMark[]>([]),
      /** The selected leader's tip, for its handle. */
      tipHandle: createStore<TipHandle>(null),
    }),
    [],
  );
  const shift = useRef(false);
  /** The single-key commands' actions, as of the last render (shortcuts.ts). */
  const commands = useRef<{ run: (c: Command) => void; busy: () => boolean }>({ run: () => {}, busy: () => true });
  /** Alt held: no snapping, for as long as it is held. */
  const altHeld = useRef(false);
  /** Where a move of the selection started (its base point is found from here). */
  const moveOrigin = useRef<Point | null>(null);
  /** The moving selection's own point at the grab (null: grabbed elsewhere; undefined: not found yet), found before anything moves. */
  const moveBase = useRef<Point | null | undefined>(undefined);
  /** The moving selection's own points, where they were when the move started (precise.ts alignSnap). */
  const moveOwn = useRef<Point[]>([]);
  /** The scene as it was when the move started: copied, as Excalidraw moves elements in place. */
  const moveScene = useRef<readonly unknown[]>([]);
  // Leaders and callouts: the frame new ones get, and the note being typed (tip and elbow placed).
  const [frame, setFrame] = useState<Frame>("none");
  const frameRef = useRef<Frame>("none");
  const [note, setNote] = useState<{ tip: Snap; elbow: Point; frame: Frame } | null>(null);
  // Ctrl click with a drawing tool: the box that asks for the shape's size.
  const [sizeBox, setSizeBox] = useState<{ tool: SizeTool; at: Point } | null>(null);
  const noteRef = useRef(note);
  noteRef.current = note;
  /** Where elements meet: derived from the drawing, kept up to date on every change (never saved). */
  const nodeIndex = useRef(new NodeIndex());
  /** Leaders already in the drawing: one that turns up moved is a copy (see followLeaders). */
  const seenLeaders = useRef(new Set<string>());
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
      const s = snapOn && !altHeld.current ? findSnap(p, elementsNow() as any, { zoom, kinds, exclude, from }) : null;
      stores.snap.set(s);
      return s;
    },
    [stores],
  );

  // Snap tracking (snapMemory.ts): points the pointer snapped to during a drag along an axis.
  const memory = useRef(new SnapMemory());
  const orthoKey = useRef<string | null>(null);
  const orthoLock = useRef<Axis | null>(null);
  useEffect(() => {
    const up = () => {
      memory.current.clear();
      orthoKey.current = null;
      orthoLock.current = null;
      stores.track.set([]);
    };
    window.addEventListener("pointerup", up, true);
    return () => window.removeEventListener("pointerup", up, true);
  }, [stores]);
  /** Shows a remembered point being used: its marker, and a dashed line from it to what it lines up. */
  const showTracked = (used: (Point & { kind?: string })[], to: Point[]) => {
    stores.snap.set(used.length ? { point: used[0], kind: (used[0].kind as SnapKind) ?? "end", anchor: { kind: "free", point: used[0] } } : null);
    stores.track.set(used.map((u, i) => [u, to[i]]));
  };

  // Excalidraw asks here where its own tools (and the dimension tool's clicks) put a point.
  const snapPointer = useCallback(
    (point: Point, ctx: SnapPointerContext) => {
      // Picking a point for the Transform dialog snaps, as drawing does.
      if (ctx.tool === "custom" && live.current.tool === PICK)
        return picking.current?.what === "point" ? snapAt(point, ctx.zoom, [], null)?.point ?? null : null;
      // A leader's tip snaps (it is anchored to what it points at); its elbow goes where it's put.
      if (ctx.tool === "custom" && live.current.tool === LEADER_TOOL) {
        if (stores.leader.get() || noteRef.current) {
          stores.snap.set(null);
          return null;
        }
        return snapAt(point, ctx.zoom, [], null)?.point ?? null;
      }
      if ((ctx.event as any)?.altKey !== undefined) altHeld.current = Boolean((ctx.event as any).altKey);
      const shiftKey = Boolean((ctx.event as any)?.shiftKey);
      // Moving the selection: its base point lands on what the pointer snaps to (precise.ts).
      if (ctx.tool === "selection" && !ctx.linearEditing && api.current) {
        stores.snap.set(null);
        if (ctx.phase === "down") {
          memory.current.clear();
          stores.track.set([]);
          moveOrigin.current = point;
          moveBase.current = undefined;
          moveScene.current = elementsNow().map((e) => ({ ...e }));
        }
        if (ctx.phase !== "drag" || !moveOrigin.current) return null;
        const st = api.current.getAppState() as any;
        const moving = new Set(Object.keys(st.selectedElementIds).filter((id) => st.selectedElementIds[id]));
        if (!moving.size) return null;
        // Resizing by a handle: the dragged edge or corner snaps (precise.ts resizeSnap).
        if (ctx.transformHandle) {
          if (ctx.transformHandle === "rotation" || altHeld.current || !live.current.snapOn) return null;
          const before = (moveScene.current as any[]).filter((e) => moving.has(e.id));
          // Rotated shapes resize along their own axes: not snapped.
          const box = before.length && before.every((e) => !e.angle) ? extentsOf(before as any) : null;
          if (!box) return null;
          // Tracking: a point the pointer snaps to (off to the side, say) is remembered; level with
          // one, the dragged edge goes to it.
          const h = ctx.transformHandle;
          const others = (elementsNow() as any[]).filter((e) => !moving.has(e.id));
          const found = findSnap(point, others, { zoom: ctx.zoom, kinds: new Set([...live.current.kinds].filter((k) => TRACKED.has(k))) });
          if (found) memory.current.remember(found.point, found.kind);
          const edge = { x: h.includes("w") ? box.minX : box.maxX, y: h.includes("n") ? box.minY : box.maxY };
          const t = trackedResize(moveOrigin.current, point, edge, h, memory.current, 12 / ctx.zoom);
          if (t) {
            // Where the edge (or corner) is after the move, for the tracking line.
            const dx = t.pointer.x - moveOrigin.current.x, dy = t.pointer.y - moveOrigin.current.y;
            const lo = { x: box.minX + (h.includes("w") ? dx : 0), y: box.minY + (h.includes("n") ? dy : 0) };
            const hi = { x: box.maxX + (h.includes("e") ? dx : 0), y: box.maxY + (h.includes("s") ? dy : 0) };
            const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);
            const edgeY = h.includes("n") ? lo.y : hi.y;
            showTracked(
              t.used,
              t.used.map((u) => (/[ns]/.test(h) && Math.abs(u.y - edgeY) < 1e-6 ? { x: clamp(u.x, lo.x, hi.x), y: u.y } : { x: u.x, y: clamp(u.y, lo.y, hi.y) })),
            );
            return t.pointer;
          }
          stores.track.set([]);
          const r = resizeSnap(moveOrigin.current, point, box, ctx.transformHandle as Handle, elementsNow() as any, moving, { zoom: ctx.zoom, kinds: live.current.kinds });
          stores.snap.set(r?.target ?? null);
          return r?.pointer ?? null;
        }
        // The base, on the first drag event: nothing has moved yet, and a Ctrl-drag
        // hasn't yet swapped the selection for the copies (new ids, not in the snapshot).
        if (moveBase.current === undefined) {
          moveBase.current = ownBase(moveOrigin.current, moveScene.current as any, moving, ctx.zoom);
          moveOwn.current = moveBase.current ? [] : ownPoints(moveScene.current as any, moving);
        }
        if (altHeld.current || !live.current.snapOn) return null;
        if (st.isResizing || st.isRotating || st.selectionElement || st.editingTextElement) return null;
        const q = { zoom: ctx.zoom, kinds: live.current.kinds };
        // Grabbed at one of its points: that point goes onto what the pointer snaps to.
        // Grabbed elsewhere: whichever of its points comes near a point of the rest snaps to it.
        const m = moveBase.current
          ? moveSnap(moveOrigin.current, point, elementsNow() as any, moving, q, moveBase.current)
          : alignSnap(moveOrigin.current, point, moveOwn.current, elementsNow() as any, moving, q);
        stores.snap.set(m?.target ?? null);
        return m?.pointer ?? null;
      }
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
      if (ctx.linearEditing) {
        exclude.push({ elementId: ctx.linearEditing.id, indices: ctx.linearEditing.pointIndices });
        // One point dragged: from its neighbour (for a perpendicular, and for Shift).
        const el = elementsNow().find((e) => e.id === ctx.linearEditing!.id);
        if (el && ctx.linearEditing.pointIndices.length === 1) {
          const pts = linePoints(el as any), i = ctx.linearEditing.pointIndices[0];
          from = pts[i - 1] ?? pts[i + 1] ?? null;
        }
      }
      if (dimension && draft?.stage === 1 && draft.a) from = draft.a.point;
      const hit = snapAt(point, ctx.zoom, exclude, from);
      const snapped = hit?.point ?? null;
      // Shift: a line's next point, or a dragged point, goes straight across or straight up. Points
      // snapped to on the way are remembered: level with one, the point goes to it (snapMemory.ts).
      if (shiftKey && from && !dimension && (ctx.newElement || ctx.linearEditing)) {
        const key = ctx.newElement ? `new ${ctx.newElement.id} ${ctx.newElement.pointIndex}` : `edit ${ctx.linearEditing!.id} ${ctx.linearEditing!.pointIndices.join(",")}`;
        if (key !== orthoKey.current) {
          orthoKey.current = key;
          memory.current.clear();
          orthoLock.current = null;
        }
        if (hit && TRACKED.has(hit.kind)) memory.current.remember(hit.point, hit.kind);
        const tol = 12 / ctx.zoom;
        const dir = lockedAxis(point, from, orthoLock.current, 3 * tol);
        orthoLock.current = dir.locked;
        const r = trackedOrtho(point, snapped ?? point, from, dir.axis, memory.current, tol);
        if (r.used) showTracked([r.used], [r.point]);
        else stores.track.set([]);
        return r.point;
      }
      stores.track.set([]);
      return snapped;
    },
    [snapAt, stores],
  );

  /** Whether any of the drawing is outside the content box (it then won't all print). */
  const checkOutside = useCallback(
    (elements: readonly any[]) => {
      const live = elements.filter((e) => !e.isDeleted);
      let out = false;
      if (live.length) {
        const [x1, y1, x2, y2] = getCommonBounds(live);
        const { page: p, at } = pageRef.current;
        out = !within({ x: x1, y: y1, w: x2 - x1, h: y2 - y1 }, pageRects(p, at).content, 0.5);
      }
      if (out !== stores.outside.get()) stores.outside.set(out);
    },
    [stores],
  );

  const markDirty = useCallback((d: boolean) => {
    setDirty((was) => {
      if (was !== d) send({ type: "ymdraw:dirty", dirty: d });
      return d;
    });
  }, []);

  const save = useCallback(async () => {
    if (!api.current) return;
    const u = underlayRef.current;
    let picture: string | null = null;
    if (u) {
      const data = sheetDataRef.current;
      // The sheet's view, for the card; without the PDF, the picture saved last time (if the view is the same).
      picture = data ? await pictureOf(data, u.view) : drawing.underlay && same(drawing.underlay.view, u.view) ? drawing.underlayPicture : null;
    }
    const svg = await writeDrawing(api.current, scaled ? live.current.scale : null, weightsRef.current, pageRef.current, dashedAs(), u ? { spec: u, picture } : null);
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

  // An open menu closes when you click anywhere else (another menu, the drawing).
  useEffect(() => {
    const down = (e: PointerEvent) => {
      for (const d of document.querySelectorAll<HTMLDetailsElement>(".ymd-dropdown[open]")) if (!d.contains(e.target as Node)) d.removeAttribute("open");
    };
    document.addEventListener("pointerdown", down, true);
    return () => document.removeEventListener("pointerdown", down, true);
  }, []);

  // Shift over overlapping shapes, with the Pointer tool: a menu to pick one from the stack (pickStack.ts).
  const [pick, setPick] = useState<PickState>(null);
  /** Where the pointer is (screen), whether it is over the drawing, and whether a button is down. */
  const pointer = useRef({ x: 0, y: 0, onCanvas: false, pressed: false });
  useEffect(() => {
    const move = (e: PointerEvent) => {
      pointer.current = { x: e.clientX, y: e.clientY, onCanvas: e.target instanceof HTMLCanvasElement, pressed: e.buttons !== 0 };
    };
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerdown", move, true);
    window.addEventListener("pointerup", move, true);
    return () => {
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerdown", move, true);
      window.removeEventListener("pointerup", move, true);
    };
  }, []);
  const openPick = () => {
    const ptr = pointer.current;
    if (!api.current || !ptr.onCanvas || ptr.pressed || pick) return;
    const st = api.current.getAppState() as any;
    if (st.activeTool.type !== "selection" || st.editingTextElement || st.newElement || st.multiElement || st.openDialog || st.selectedLinearElement?.isEditing) return;
    const z = st.zoom.value;
    const at = pointFrom<any>((ptr.x - st.offsetLeft) / z - st.scrollX, (ptr.y - st.offsetTop) / z - st.scrollY);
    const all = api.current.getSceneElements();
    const map = api.current.getSceneElementsMapIncludingDeleted?.() ?? new Map(all.map((e) => [e.id, e]));
    const hit = (el: any) => {
      // As Excalidraw tests a click, but for every shape, not only the topmost.
      const threshold = Math.max(el.strokeWidth / 2 + 0.1, (0.85 * 8) / z);
      return hitElementItself({ point: at, element: el, threshold, elementsMap: map as any }) || hitElementBoundText(at, el, map as any, threshold);
    };
    const entries = stackAt(all as any, hit, st.editingGroupId ?? null);
    if (entries.length < 2) return;
    stores.snap.set(null);
    setPick({ x: ptr.x, y: ptr.y, entries });
  };
  const openPickRef = useRef(openPick);
  openPickRef.current = openPick;
  const outlinePick = useCallback(
    (entry: StackEntry | null) => {
      if (!entry || !api.current) return stores.pickOutline.set([]);
      const ids = new Set(entry.ids);
      const els = api.current.getSceneElements().filter((e) => ids.has(e.id));
      if (!els.length) return stores.pickOutline.set([]);
      const [x1, y1, x2, y2] = getCommonBounds(els);
      stores.pickOutline.set([[{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }, { x: x1, y: y1 }]]);
    },
    [stores],
  );
  const closePick = useCallback(() => {
    setPick(null);
    stores.pickOutline.set([]);
  }, [stores]);
  /** The entry picked joins the selection. */
  const pickEntry = useCallback(
    (entry: StackEntry) => {
      closePick();
      if (!api.current) return;
      const st = api.current.getAppState();
      const selectedElementIds: Record<string, true> = { ...(st.selectedElementIds as any) };
      for (const id of entry.ids) selectedElementIds[id] = true;
      const selectedGroupIds = { ...(st.selectedGroupIds ?? {}) } as Record<string, boolean>;
      if (entry.group) selectedGroupIds[entry.group] = true;
      api.current.updateScene({ appState: { selectedElementIds, selectedGroupIds } as any, captureUpdate: CaptureUpdateAction.NEVER });
      focusCanvas();
    },
    [closePick],
  );

  // Keys: Ctrl S saves; Esc steps back out of a dimension; Shift makes it horizontal or vertical.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === "Shift") shift.current = true;
      if (e.key === "Shift" && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) openPickRef.current();
      if (e.key === "Alt") {
        altHeld.current = true;
        stores.snap.set(null);
      }
      // Single-key commands: not while typing, in a dialog, or mid-shape.
      const cmd = COMMAND_KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName));
      if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && !e.repeat && !typing && api.current) {
        const st = api.current.getAppState() as any;
        const free = !commands.current.busy() && !st.openDialog && !st.editingTextElement && !st.newElement && !st.multiElement;
        if (free && cmd) {
          e.preventDefault();
          e.stopPropagation();
          commands.current.run(cmd);
          return;
        }
        if (free && e.key.toLowerCase() === "o") lastRound = "ellipse"; // Excalidraw's own O: the size box asks for a and b
      }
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
      if (e.key === "Escape" && live.current.tool === LEADER_TOOL && stores.leader.get()) {
        e.preventDefault();
        e.stopPropagation();
        stores.leader.set(null);
      }
      if (e.key === "Escape" && live.current.tool === PICK) {
        e.preventDefault();
        e.stopPropagation();
        endPick();
        return;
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
        const notes = leaderGroups(api.current.getSceneElements());
        if (Object.keys(sel).some((g) => sel[g] && (dims.has(g) || notes.has(g)))) {
          e.preventDefault();
          e.stopPropagation();
          api.current.setToast({ message: "A dimension or leader stays in one piece: ungroup what it's grouped with instead.", duration: 3000 });
        }
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === "Shift") shift.current = false;
      if (e.key === "Alt") altHeld.current = false;
    };
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up, true);
    };
  }, [save, stores]);

  // Ctrl click with a drawing tool: type the size (precise.ts) instead of dragging it out.
  useEffect(() => {
    const blur = () => (altHeld.current = false);
    const down = (e: PointerEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.button !== 0 || !api.current || !(e.target instanceof HTMLCanvasElement)) return;
      const st = api.current.getAppState();
      const t = st.activeTool.type as string;
      if (!["line", "rectangle", "diamond", "ellipse"].includes(t) || (st as any).multiElement) return;
      e.preventDefault();
      e.stopPropagation(); // Excalidraw doesn't start a shape
      const z = st.zoom.value;
      const raw = { x: (e.clientX - st.offsetLeft) / z - st.scrollX, y: (e.clientY - st.offsetTop) / z - st.scrollY };
      const s = stores.snap.get(); // the snap marker shown under the pointer
      const at = s && !altHeld.current && Math.hypot(s.point.x - raw.x, s.point.y - raw.y) < 24 / z ? s.point : raw;
      setSizeBox({ tool: t as SizeTool, at });
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("blur", blur);
    };
  }, [stores]);

  const onChange = useCallback(
    (elements: readonly any[], appState: AppState) => {
      checkOutside(elements);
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
        stores.leader.set(null);
        if (t !== LEADER_TOOL) setNote(null);
        if (CUSTOM.has(t)) api.current?.setCursor("crosshair");
        if (!DRAWING_TOOLS.has(t) && t !== DIMENSION && t !== LEADER_TOOL) stores.snap.set(null);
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
        followLeaders(api.current, nodeIndex.current, { holding, seen: seenLeaders.current });
        stores.tipHandle.set(selectedLeaderTip(api.current.getSceneElements(), appState.selectedElementIds));
        if (changed.size && showNodesRef.current) publishNodes();
      }
      if (api.current) {
        // Excalidraw's own "dashed" button (or an old file) leaves a dashed line without a linetype: name it,
        // once it's drawn, so it keeps its look when the linetype for new lines changes.
        const drawing = (appState as any).newElement?.id;
        const untagged = elementsNow().filter((e: any) => e.strokeStyle === "dashed" && takesLinetype(e) && !e.customData?.ymdrawLinetype && e.id !== drawing);
        if (untagged.length) {
          const ids = new Set(untagged.map((e) => e.id));
          api.current.updateScene({
            elements: api.current.getSceneElementsIncludingDeleted().map((e: any) => (ids.has(e.id) ? newElementWith(e, withLinetype(e, dashedAs()) as any) : e)),
            captureUpdate: CaptureUpdateAction.NEVER,
          });
        }
        const sel = elementsNow().filter((e: any) => appState.selectedElementIds[e.id] && takesLinetype(e));
        const ids = new Set(sel.map((e: any) => linetypeOf(e, dashedAs()).id));
        const shown = ids.size === 0 ? newLinetype.id : ids.size === 1 ? [...ids][0] : "mixed";
        setShownLinetype((was) => (was === shown ? was : shown));
        const ws = new Set(elementsNow().filter((e: any) => appState.selectedElementIds[e.id] && takesWeight(e)).map((e) => mmOf(e.strokeWidth)));
        const w = ws.size === 0 ? null : ws.size === 1 ? [...ws][0] : "mixed";
        setSelWeight((was) => (was === w ? was : w));
        const shapes = elementsNow().filter((e: any) => appState.selectedElementIds[e.id] && isGeometry(e as any));
        const texts = new Set(shapes.map((e) => propertiesText(e as any)));
        const p = { ids: shapes.map((e) => e.id).join(" "), text: texts.size === 1 ? [...texts][0] : "", mixed: texts.size > 1 };
        setSelProps((was) => (was.ids === p.ids && was.text === p.text && was.mixed === p.mixed ? was : p));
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

  /** Back from picking: the selection tool, with the Transform dialog's selection selected again. */
  const endPick = () => {
    picking.current = null;
    setPickingWhat(null);
    stores.snap.set(null);
    api.current?.setActiveTool({ type: "selection" });
    const ids = transformIds.current;
    if (ids && api.current) api.current.updateScene({ appState: { selectedElementIds: Object.fromEntries(ids.map((id) => [id, true])) } as any });
  };
  const transformIds = useRef<string[] | null>(null);
  /** What the pick tool is picking, for the dialog to show that it waits for a click. */
  const [pickingWhat, setPickingWhat] = useState<"point" | "elements" | null>(null);

  const startPick = (what: "point" | "elements", then: (t: Target) => void) => {
    if (!api.current) return;
    picking.current = { what, then };
    setPickingWhat(what);
    api.current.setActiveTool({ type: "custom", customType: PICK, locked: true });
    api.current.setToast({ message: what === "point" ? "Click a point (snaps work). Esc: back." : "Click what to align to. Esc: back.", duration: 2500 });
  };

  /** What the pick tool picked at 'p': a point, or the outermost group of the element there. */
  const pickAt = (p: Point) => {
    const req = picking.current;
    if (!req) return;
    if (req.what === "point") {
      req.then({ kind: "point", point: stores.snap.get()?.point ?? p });
      endPick();
      return;
    }
    const self = new Set(transformIds.current ?? []);
    const pool = elementsNow().filter((e: any) => !self.has(e.id) && !e.customData?.ymdraw);
    let el: any = pickElement(p, pool as any[], 8 / stores.view.get().zoom);
    // Inside a closed shape counts too.
    if (!el)
      el = [...pool].reverse().find((e: any) => {
        const { pts, closed } = outlineOf(e);
        if (!closed) return false;
        let inside = false;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++)
          if (pts[i].y > p.y !== pts[j].y > p.y && p.x < ((pts[j].x - pts[i].x) * (p.y - pts[i].y)) / (pts[j].y - pts[i].y) + pts[i].x) inside = !inside;
        return inside;
      });
    if (!el) {
      api.current?.setToast({ message: "Nothing there: click an element, or Esc.", duration: 2000 });
      return;
    }
    // Its outermost group, as sectionproperties' CompoundGeometry.
    const outer = el.groupIds.at(-1);
    const els = outer ? pool.filter((e) => e.groupIds.includes(outer)) : [el];
    req.then({ kind: "elements", count: els.length, extents: extentsOf(els as any)!, centroid: centroidOf(els as any)! });
    endPick();
  };

  // The dimension tool: point A, point B, then where the dimension line goes.
  // The trim tool: the cutter, then each piece to remove.
  const onPointerDown = useCallback(
    (activeTool: AppState["activeTool"], state: PointerDownState) => {
      if (activeTool.type === "custom" && activeTool.customType === PICK) {
        pickAt({ x: state.origin.x, y: state.origin.y });
        return;
      }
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
      if (activeTool.type === "custom" && activeTool.customType === LEADER_TOOL && api.current) {
        const o = { x: state.origin.x, y: state.origin.y };
        if (noteRef.current) return; // the note box is open: Enter or Esc first
        const l = stores.leader.get();
        if (!l) {
          const s = stores.snap.get();
          const hit: Snap = s && Math.hypot(s.point.x - o.x, s.point.y - o.y) < 1e-6 ? s : { point: o, kind: "nea" };
          stores.leader.set({ tip: hit, cursor: o, frame: frameRef.current });
        } else {
          stores.leader.set(null);
          stores.snap.set(null);
          setNote({ tip: l.tip, elbow: o, frame: l.frame });
        }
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
      if (live.current.tool === PICK) {
        if (picking.current?.what === "point") snapAt({ x: payload.pointer.x, y: payload.pointer.y }, stores.view.get().zoom, [], null);
        return;
      }
      if (live.current.tool === TRIM) {
        if (!cutter.current) return;
        const t = trimCandidate({ x: payload.pointer.x, y: payload.pointer.y });
        const waste = t ? wastePoints(t.poly, t.plan) : null;
        stores.trim.set({ ...stores.trim.get(), waste });
        return;
      }
      if (live.current.tool === LEADER_TOOL) {
        const p = { x: payload.pointer.x, y: payload.pointer.y };
        const l = stores.leader.get();
        if (l) stores.leader.set({ ...l, cursor: p });
        else if (!noteRef.current) snapAt(p, stores.view.get().zoom, [], null);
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
    focusCanvas(); // so the tool keys work straight away
    live.current.scale = s;
    if (api.current) followDimensions(api.current, s, nodeIndex.current, { force: true, capture: CaptureUpdateAction.IMMEDIATELY });
    markDirty(true);
  };

  /** A linetype for the selection (what can take one), and for new lines. */
  const chooseLinetype = (id: string) => {
    if (!api.current) return;
    newLinetype.id = id;
    const selected = api.current.getAppState().selectedElementIds;
    const targets = new Set(elementsNow().filter((e: any) => selected[e.id] && takesLinetype(e)).map((e) => e.id));
    api.current.updateScene({
      elements: targets.size
        ? api.current.getSceneElementsIncludingDeleted().map((e: any) => (targets.has(e.id) ? newElementWith(e, withLinetype(e, id) as any) : e))
        : undefined,
      appState: { currentItemStrokeStyle: id === "continuous" ? "solid" : "dashed" } as any,
      captureUpdate: targets.size ? CaptureUpdateAction.IMMEDIATELY : CaptureUpdateAction.NEVER,
    });
    setShownLinetype(id);
    linetypeMenu.current?.removeAttribute("open");
  };

  /** A lineweight (mm) for the selected elements. */
  const weighSelection = (mm: number) => {
    if (!api.current) return;
    const selected = api.current.getAppState().selectedElementIds;
    api.current.updateScene({
      elements: api.current.getSceneElementsIncludingDeleted().map((e: any) => (selected[e.id] && !e.isDeleted && takesWeight(e) ? newElementWith(e, { strokeWidth: pxOf(mm) }) : e)),
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
  };

  /** The selected shapes take these properties (all of them: one text for every shape selected). */
  const setProperties = (text: string) => {
    if (!api.current) return;
    const selected = api.current.getAppState().selectedElementIds;
    api.current.updateScene({
      elements: api.current.getSceneElementsIncludingDeleted().map((e: any) => (selected[e.id] && isGeometry(e) ? newElementWith(e, withProperties(e, text) as any) : e)),
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
  };

  /** A preset changed: its button gives the new weight, and what was drawn at the old one takes it. */
  const changePreset = (key: WeightKey, mm: number) => {
    if (!api.current) return;
    const from = weightsRef.current, to = { ...from, [key]: mm };
    weightsRef.current = to;
    setWeights(to);
    setStrokeWidthPresets(weightsPx(to));
    const changes = reweigh(api.current.getSceneElements() as any, key, from, to);
    if (changes.size)
      api.current.updateScene({
        elements: api.current.getSceneElementsIncludingDeleted().map((e: any) => (changes.has(e.id) ? newElementWith(e, { strokeWidth: changes.get(e.id)! }) : e)),
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
    markDirty(true);
  };

  const openTransform = () => {
    if (!api.current) return;
    const selected = api.current.getAppState().selectedElementIds;
    const els = arraySelection(api.current.getSceneElements(), new Set(Object.keys(selected).filter((id) => selected[id])));
    if (!els.length) {
      api.current.setToast({ message: "Select what to transform first.", duration: 2000 });
      return;
    }
    transformIds.current = els.map((e) => e.id);
    setTransformOf(els.map((e) => e.id));
  };

  const transformElementsNow = () => {
    const ids = new Set(transformOf ?? []);
    return elementsNow().filter((e) => ids.has(e.id));
  };

  const closeTransform = () => {
    stores.ghost.set([]);
    transformIds.current = null;
    setTransformOf(null);
    if (live.current.tool === PICK) endPick();
    focusCanvas();
  };

  /** Keys go back to the drawing (Ctrl Z, tools) when a dialog closes. */
  const focusCanvas = () => queueMicrotask(() => (document.querySelector(".excalidraw-container") as HTMLElement | null)?.focus());

  /** The tip handle dragged: the tip goes where the pointer snaps (live, not an undo step yet). */
  const dragTip = (gid: string, p: Point, alt: boolean) => {
    if (!api.current) return;
    const s = alt || !live.current.snapOn ? null : snapAt(p, stores.view.get().zoom, [], null);
    if (alt) stores.snap.set(null);
    const tip = s?.point ?? p;
    // EVENTUALLY: part of the undo step made when it is let go.
    setLeaderTip(api.current, gid, tip, { kind: "free", point: tip }, CaptureUpdateAction.EVENTUALLY);
  };
  /** The tip handle let go: the tip is anchored to what is there, as one undo step. */
  const dropTip = (gid: string, p: Point, alt: boolean) => {
    if (!api.current) return;
    const s = alt || !live.current.snapOn ? null : snapAt(p, stores.view.get().zoom, [], null);
    stores.snap.set(null);
    const tip = s?.point ?? p;
    const all = elementsNow();
    const byId = (id: string) => all.find((e) => e.id === id) as any;
    const anchor = s ? chooseAnchors(nodeIndex.current, s, s, byId).a ?? s.anchor ?? { kind: "free" as const, point: tip } : anchorAt(tip, nodeIndex.current, all as any);
    setLeaderTip(api.current, gid, tip, anchor, CaptureUpdateAction.IMMEDIATELY);
  };

  /** The note typed for a leader or callout: it is made, its tip anchored to what it points at. */
  const commitNote = (text: string) => {
    const n = noteRef.current;
    setNote(null);
    focusCanvas();
    if (!n || !api.current || !text.trim()) return;
    const byId = (id: string) => elementsNow().find((e) => e.id === id) as any;
    const anchor = chooseAnchors(nodeIndex.current, n.tip, n.tip, byId).a ?? n.tip.anchor;
    addElements(api.current, buildLeader(newLeader(n.tip.point, n.elbow, n.frame, anchor), undefined, text.replace(/\s+$/, "")));
  };

  // The page moved or changed: is the drawing still inside?
  const pageKey = `${JSON.stringify(page)} ${pageAt.x} ${pageAt.y}`;
  useEffect(() => {
    if (api.current) checkOutside(api.current.getSceneElements());
  }, [pageKey, checkOutside]);

  /** The user moved the page, or chose another sheet: saved with the drawing. */
  const movePage = (at: { x: number; y: number }, done: boolean) => {
    setPageAt(at);
    if (done) markDirty(true);
  };
  const chooseSheet = (p: Page) => {
    setSheet(p);
    markDirty(true);
  };
  /** Zoom and scroll to show the whole page (and the drawing, where it's off the page); or only the content box (a sheet's view). */
  const showPage = (what: "page" | "content" = "page") => {
    const a = api.current;
    if (!a) return;
    const st = a.getAppState();
    const rects = pageRects(pageRef.current.page, pageRef.current.at);
    let b = what === "content" ? rects.content : rects.page;
    const live = a.getSceneElements();
    if (live.length && what === "page") {
      const [x1, y1, x2, y2] = getCommonBounds(live);
      const x = Math.min(b.x, x1), y = Math.min(b.y, y1);
      b = { x, y, w: Math.max(b.x + b.w, x2) - x, h: Math.max(b.y + b.h, y2) - y };
    }
    const top = 100, side = 60;
    const zoom = Math.max(0.05, Math.min(what === "content" ? 4 : 1, (st.width - 2 * side) / b.w, (st.height - top - side) / b.h));
    a.updateScene({
      appState: {
        zoom: { value: zoom },
        scrollX: st.width / 2 / zoom - (b.x + b.w / 2),
        scrollY: (top + (st.height - top - side) / 2) / zoom - (b.y + b.h / 2),
      } as any,
    });
  };
  const pageMenu = useRef<HTMLDetailsElement>(null);

  // ---- A PDF page under the drawing (underlay.ts) ---------------------------------

  /** Asks YmStudio for the page's image and its lines. */
  const loadSheet = useCallback(async (u: Underlay) => {
    setSheetStatus({ text: "Reading the PDF page…" });
    try {
      const data = await request<UnderlayData>("underlay", { pdf: u.pdf, page: u.page });
      setSheetData(data);
      setSheetTile(null);
      // Another size than when it was chosen: the PDF was replaced (a reissue, say).
      if (!same(data.size, u.size)) {
        setSheetStatus({
          text: `Page ${u.page} of ${fileName(u.pdf)} is now ${inchesText(data.size[0])} × ${inchesText(data.size[1])} in; it was ${inchesText(u.size[0])} × ${inchesText(u.size[1])} in when the drawing was made. Check that the drawing still lines up with it.`,
          error: true,
        });
        setUnderlay((was) => (was ? { ...was, size: data.size } : was));
      } else setSheetStatus(null);
    } catch (e: any) {
      setSheetData(null);
      setSheetStatus({ text: `The PDF page isn't shown: ${e?.message ?? e}`, error: true });
    }
  }, []);
  useEffect(() => {
    if (!underlay) return;
    if (canUnderlay) void loadSheet(underlay);
    else setSheetStatus({ text: "This drawing is over a PDF page, which YmStudio shows and snaps to. Here, the drawing is shown without it.", error: true });
  }, [underlay?.pdf, underlay?.page, canUnderlay]); // eslint-disable-line react-hooks/exhaustive-deps

  // A drawing opened over a sheet: its view in sight once the sheet comes (the sheet is far bigger than the screen).
  const viewShownOnOpen = useRef(!drawing.underlay);
  useEffect(() => {
    if (viewShownOnOpen.current || !sheetData) return;
    viewShownOnOpen.current = true;
    requestAnimationFrame(() => showPage("content"));
  }, [sheetData]); // eslint-disable-line react-hooks/exhaustive-deps

  // The sheet's lines, where the sheet is, for the snaps.
  useEffect(() => {
    if (!underlay || !sheetData || !sheetSnapOn) {
      setExtraSnaps(null);
      return;
    }
    setExtraSnaps(new SheetSnaps(sheetData, sheetOrigin(underlay, pageAt)));
    return () => setExtraSnaps(null);
  }, [sheetData, sheetSnapOn, underlay?.view, pageAt.x, pageAt.y]); // eslint-disable-line react-hooks/exhaustive-deps

  // Zoomed in past the whole image's detail: a sharper image of the part in view.
  const tileRef = useRef(sheetTile);
  tileRef.current = sheetTile;
  useEffect(() => {
    const u = underlayRef.current;
    if (!u || !sheetData || !canUnderlay) return;
    let timer = 0, seq = 0;
    const check = () => {
      const st = api.current?.getAppState();
      if (!st) return;
      const v = stores.view.get();
      const o = sheetOrigin(u, pageRef.current.at);
      const need = v.zoom * PX_PER_PT * (window.devicePixelRatio || 1); // screen pixels per point
      if (need <= (sheetData.image.dpi / 72) * 1.3) {
        if (tileRef.current) setSheetTile(null);
        return;
      }
      const [W, H] = sheetData.size;
      const x0 = (-v.scrollX - o.x) / PX_PER_PT, y0 = (-v.scrollY - o.y) / PX_PER_PT;
      const w = st.width / v.zoom / PX_PER_PT, h = st.height / v.zoom / PX_PER_PT;
      const seen = [Math.max(0, x0), Math.max(0, y0), Math.min(W, x0 + w), Math.min(H, y0 + h)];
      if (seen[2] <= seen[0] || seen[3] <= seen[1]) return;
      const t = tileRef.current;
      if (t && t.box[0] <= seen[0] && t.box[1] <= seen[1] && t.box[2] >= seen[2] && t.box[3] >= seen[3] && t.dpi / 72 >= need * 0.8) return;
      const box = [Math.max(0, x0 - w / 4), Math.max(0, y0 - h / 4), Math.min(W, x0 + w * 1.25), Math.min(H, y0 + h * 1.25)];
      const px = Math.min(4096, Math.ceil(Math.max(box[2] - box[0], box[3] - box[1]) * need));
      const mine = ++seq;
      request<UnderlayData>("underlay", { pdf: u.pdf, page: u.page, clip: box, image_px: px, lines: false }).then(
        (d) => mine === seq && setSheetTile({ url: d.image.url, box: d.image.box, dpi: d.image.dpi }),
        () => {},
      );
    };
    const stop = stores.view.subscribe(() => {
      clearTimeout(timer);
      timer = window.setTimeout(check, 250);
    });
    check();
    return () => {
      stop();
      clearTimeout(timer);
      seq++;
    };
  }, [sheetData, canUnderlay, stores]);

  /** A PDF page chosen: it goes under the drawing, then the view is chosen on it. */
  const startUnderlay = (pdf: string, info: { page: number; size: [number, number] }) => {
    setChooseUnderlay(false);
    const u: Underlay = { pdf, page: info.page, size: info.size, view: [0, 0, info.size[0], info.size[1]] };
    // The sheet's corner: at the origin for an empty drawing; else at the drawing's corner, near it.
    const live = elementsNow().filter((e) => !e.isDeleted);
    let at = { x: 0, y: 0 };
    if (live.length) {
      const [x, y] = getCommonBounds(live as any);
      at = { x, y };
    }
    setSheetData(null);
    setSheetTile(null);
    setUnderlay(u);
    setPageAt(at);
    markDirty(true);
    setPickingView("first");
  };
  // Choosing the view: the whole sheet in sight.
  useEffect(() => {
    if (pickingView) requestAnimationFrame(() => showPage("page"));
  }, [pickingView]); // eslint-disable-line react-hooks/exhaustive-deps
  const showViewNext = useRef(false);
  useEffect(() => {
    if (!showViewNext.current) return;
    showViewNext.current = false;
    requestAnimationFrame(() => showPage("content"));
  }, [underlay?.view]); // eslint-disable-line react-hooks/exhaustive-deps

  /** The view chosen: the content box; the sheet stays where it is, and so does the drawing. Its scale is offered. */
  const pickView = (box: Underlay["view"]) => {
    const u = underlayRef.current;
    setPickingView(false);
    if (!u) return;
    setPageAt(atForView(u, pageRef.current.at, box));
    setUnderlay({ ...u, view: box });
    showViewNext.current = true;
    markDirty(true);
    const note = sheetDataRef.current?.scales ? noteForView(sheetDataRef.current.scales, box) : null;
    setScaleNote(note);
    if (note && !(scaled && note.scale.world === scale.world && note.scale.paper === scale.paper && note.scale.unit === scale.unit)) setAskScale(true);
    else if (!scaled) setAskScale(true);
  };

  const removeUnderlay = () => {
    setUnderlay(null);
    setSheetData(null);
    setSheetTile(null);
    setSheetStatus(null);
    markDirty(true);
  };

  /** The sheet's pictures in the scene: the whole page, and the sharper piece in view; without the PDF, the picture saved with the drawing. */
  const sheetImages = (() => {
    if (!underlay) return undefined;
    const o = sheetOrigin(underlay, pageAt);
    const rect = (b: readonly number[]) => ({ x: o.x + b[0] * PX_PER_PT, y: o.y + b[1] * PX_PER_PT, w: (b[2] - b[0]) * PX_PER_PT, h: (b[3] - b[1]) * PX_PER_PT });
    if (sheetData) return [sheetData.image, ...(sheetTile ? [sheetTile] : [])].map((im) => ({ url: im.url, rect: rect(im.box) }));
    if (drawing.underlay && drawing.underlayPicture && same(drawing.underlay.view, underlay.view)) return [{ url: drawing.underlayPicture, rect: rect(underlay.view) }];
    return [];
  })();

  /** A shape of the size typed, in the current style; selected, and the tool stays on if it was locked. */
  const commitSize = (shape: Shape) => {
    setSizeBox(null);
    focusCanvas();
    if (!api.current) return;
    const st = api.current.getAppState() as any;
    const boxy = shape.type === "rectangle" || shape.type === "diamond";
    const [el] = sized(
      convertToExcalidrawElements(
        [
          {
            ...shape,
            strokeColor: st.currentItemStrokeColor,
            backgroundColor: st.currentItemBackgroundColor,
            fillStyle: st.currentItemFillStyle,
            strokeWidth: st.currentItemStrokeWidth,
            strokeStyle: st.currentItemStrokeStyle,
            roughness: st.currentItemRoughness,
            opacity: st.currentItemOpacity,
            roundness: boxy && st.currentItemRoundness === "round" ? { type: ROUNDNESS.ADAPTIVE_RADIUS } : null,
          } as any,
        ],
        { regenerateIds: true },
      ) as any[],
    );
    addElements(api.current, [el]);
    api.current.updateScene({ appState: { selectedElementIds: { [el.id]: true } } as any });
    if (!st.activeTool.locked) api.current.setActiveTool({ type: "selection" });
  };

  /** The Leader tool, with the frame its notes get. */
  const chooseLeader = (f: Frame) => {
    setFrame(f);
    frameRef.current = f;
    stores.leader.set(null);
    setNote(null);
    chooseTool(LEADER_TOOL);
  };

  const applyTransformNow = (op: Op, copy: boolean) => {
    if (!api.current) return;
    const ids = applyTransform(api.current, transformElementsNow(), op, live.current.scale, copy);
    api.current.updateScene({ appState: { selectedElementIds: Object.fromEntries(ids.map((id) => [id, true])) } as any });
    closeTransform();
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
    focusCanvas();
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

  commands.current = {
    busy: () => !!(sizeBox || note || transformOf || arrayOf || askScale),
    run: (c) => {
      for (const m of [annotateMenu, modifyMenu, pageMenu]) m.current?.removeAttribute("open");
      if (c === "circle") {
        lastRound = "circle";
        chooseTool("ellipse");
      } else if (c === "dimension") chooseTool(DIMENSION);
      else if (c === "leader") {
        // Q, again and again: Leader, Callout, Tag.
        const order: Frame[] = ["none", "box", "circle"];
        chooseLeader(tool === LEADER_TOOL ? order[(order.indexOf(frame) + 1) % 3] : "none");
      } else if (c === "trim") chooseTool(TRIM);
      else if (c === "move") openTransform();
      else if (c === "array") openArray();
      else if (c === "snaps") {
        const on = !snapOn;
        setSnapOn(on);
        if (!on) stores.snap.set(null);
        api.current?.setToast({ message: on ? "Snaps on" : "Snaps off", duration: 1200 });
      }
    },
  };

  const renderTopRightUI = () => (
    <div className="ymd-bar">
      <details className="ymd-dropdown ymd-annotate" ref={annotateMenu}>
        <summary className={tool === DIMENSION || tool === LEADER_TOOL ? "active" : ""} title="Annotate: dimensions (D), leaders, callouts and tags (Q)">
          Annotate{tool === DIMENSION ? ": Dimension" : tool === LEADER_TOOL ? `: ${FRAMES[frame].label}` : ""}
        </summary>
        <div className="ymd-menu ymd-cmd-menu">
          {[
            { label: "Dimension", key: KEY_OF.dimension, icon: "↔", hint: "Two points, then place the line. Shift: horizontal or vertical", run: () => chooseTool(tool === DIMENSION ? "selection" : DIMENSION), on: tool === DIMENSION },
            ...(["none", "box", "circle"] as Frame[]).map((f, i) => ({
              label: FRAMES[f].label,
              key: Array(i + 1).fill(KEY_OF.leader).join(" "),
              icon: FRAMES[f].icon,
              hint: FRAMES[f].hint,
              run: () => (tool === LEADER_TOOL && frame === f ? chooseTool("selection") : chooseLeader(f)),
              on: tool === LEADER_TOOL && frame === f,
            })),
          ].map((c) => (
            <button
              key={c.label}
              className={c.on ? "active" : ""}
              aria-pressed={c.on}
              onClick={() => {
                annotateMenu.current?.removeAttribute("open");
                c.run();
              }}
            >
              <span className="ymd-cmd-icon">{c.icon}</span>
              <span>
                <b>{c.label}</b>
                <small>{c.hint}</small>
              </span>
              <kbd className="ymd-kbd" title={`Shortcut: ${c.key}`}>{c.key}</kbd>
            </button>
          ))}
        </div>
      </details>
      <details className="ymd-dropdown ymd-modify" ref={modifyMenu}>
        <summary className={tool === TRIM ? "active" : ""} title="Modify: trim (T), transform (M), array (A)">
          Modify{tool === TRIM ? ": Trim" : ""}
        </summary>
        <div className="ymd-menu ymd-cmd-menu">
          {[
            { label: "Trim", key: KEY_OF.trim, icon: "✂", hint: "Click the cutter, then each piece to remove", run: () => chooseTool(tool === TRIM ? "selection" : TRIM), on: tool === TRIM },
            { label: "Transform", key: KEY_OF.move, icon: "⟲", hint: "Move, rotate, mirror or align the selection", run: openTransform, on: false },
            { label: "Array", key: KEY_OF.array, icon: "⋯", hint: "Copies of the selection along x or y", run: openArray, on: false },
          ].map((c) => (
            <button
              key={c.label}
              className={c.on ? "active" : ""}
              aria-pressed={c.on}
              onClick={() => {
                modifyMenu.current?.removeAttribute("open");
                c.run();
              }}
            >
              <span className="ymd-cmd-icon">{c.icon}</span>
              <span>
                <b>{c.label}</b>
                <small>{c.hint}</small>
              </span>
              <kbd className="ymd-kbd" title={`Shortcut: ${c.key}`}>{c.key}</kbd>
            </button>
          ))}
        </div>
      </details>
      <details className="ymd-dropdown ymd-linetypes" ref={linetypeMenu}>
        <summary title="Linetype and lineweight: for the selection, and for new lines">
          {shownLinetype === "mixed" ? (
            <span className="ymd-lt-mixed">Mixed</span>
          ) : (
            <LinetypeSample id={shownLinetype} width={34} />
          )}
          Line
        </summary>
        <div className="ymd-menu ymd-lt-menu">
          {LINETYPES.map((l) => (
            <button key={l.id} className={l.id === shownLinetype ? "active" : ""} onClick={() => chooseLinetype(l.id)} title={l.use}>
              <LinetypeSample id={l.id} width={120} />
              <span>
                <b>{l.label}</b>
                <small>{l.use}</small>
              </span>
            </button>
          ))}
          <hr />
          <div className="ymd-lw">
            <b>Lineweight</b> <small>mm on paper</small>
            <datalist id="ymd-pens">
              {PENS.map((p) => (
                <option key={p} value={p} />
              ))}
            </datalist>
            <label title={selWeight === null ? "Select lines or shapes to weigh them" : "Any weight, for the selection"}>
              <span>Selection</span>
              <WeightInput value={typeof selWeight === "number" ? selWeight : null} placeholder={selWeight === "mixed" ? "mixed" : "–"} disabled={selWeight === null} onCommit={weighSelection} />
            </label>
            <p className="ymd-hint">Presets: Excalidraw's three stroke width buttons. Lines drawn at a preset follow it.</p>
            {WEIGHT_KEYS.map(({ key, label }) => (
              <label key={key}>
                <span>
                  <svg width="26" height="10" aria-hidden="true">
                    <line x1="1" y1="5" x2="25" y2="5" stroke="currentColor" strokeWidth={Math.max(0.6, pxOf(weights[key]))} />
                  </svg>
                  {label}
                </span>
                <WeightInput value={mmOf(pxOf(weights[key]))} onCommit={(mm) => changePreset(key, mm)} />
              </label>
            ))}
          </div>
          <p className="ymd-hint">Sizes are on paper, so they print the same at any scale.</p>
        </div>
      </details>
      <details className="ymd-dropdown ymd-props">
        <summary className={selProps.text ? "active" : ""} title="Properties: named values for the selected shapes (mark, grade, load…), for calculations">
          Properties
        </summary>
        <div className="ymd-menu ymd-props-menu">
          <PropertiesEditor key={selProps.ids} ids={selProps.ids} value={selProps.text} mixed={selProps.mixed} onCommit={setProperties} />
        </div>
      </details>
      <details className="ymd-dropdown ymd-snaps">
        <summary className={snapOn ? "active" : ""} title={withKey("Object snaps: on or off", KEY_OF.snaps) + ". Hold Alt: off while dragging"}>
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
            <rect x="4" y="4" width="6" height="6" />
            <path d="M7 0v3M7 11v3M0 7h3M11 7h3" />
          </svg>
          Snap
        </summary>
        <div className="ymd-menu">
          <label>
            <input type="checkbox" checked={snapOn} onChange={(e) => setSnapOn(e.target.checked)} /> Snap to objects <kbd className="ymd-kbd">{KEY_OF.snaps}</kbd>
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
          {underlay && (
            <label title="Snap to the lines of the PDF page under the drawing">
              <input type="checkbox" checked={sheetSnapOn} disabled={!snapOn} onChange={(e) => setSheetSnapOn(e.target.checked)} /> Snap to the PDF's lines
            </label>
          )}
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
      <details className="ymd-dropdown ymd-page-menu" ref={pageMenu}>
        <summary title={`The page: ${pageText(page)}`}>Page</summary>
        <div className="ymd-menu">
          {underlay ? (
            <p className="ymd-menu-note">
              <b>{fileName(underlay.pdf)}, page {underlay.page}</b>
              <br />
              The PDF page is under the drawing, at its own size. What's in the view prints, with the page under it.
            </p>
          ) : (
            <p className="ymd-menu-note">
              <b>{pageText(page)}</b>
              <br />
              {hostPage
                ? "The document's page (its _doc setup). The drawing prints no bigger than the content box."
                : "The drawing prints no bigger than the content box."}
            </p>
          )}
          {canUnderlay && (
            <>
              {underlay && (
                <>
                  <button onClick={() => (pageMenu.current?.removeAttribute("open"), setPickingView("again"))}>Change the view…</button>
                  <button onClick={() => (pageMenu.current?.removeAttribute("open"), showPage("content"))}>Show the view</button>
                </>
              )}
              <button onClick={() => (pageMenu.current?.removeAttribute("open"), setChooseUnderlay(true))}>
                {underlay ? "Choose another PDF page…" : "Draw over a PDF…"}
              </button>
              {underlay && <button onClick={() => (pageMenu.current?.removeAttribute("open"), removeUnderlay())}>Take the PDF page away</button>}
              <hr />
            </>
          )}
          {!hostPage && !underlay && (
            <>
              {SHEETS.map((p) => (
                <button
                  key={p.label}
                  className={p.label === page.label ? "active" : ""}
                  onClick={() => chooseSheet(landscape(page) ? turned(p) : p)}
                >
                  {p.label} <small>· {Math.round(p.width)} × {Math.round(p.height)} mm</small>
                </button>
              ))}
              <label>
                <input type="checkbox" checked={landscape(page)} onChange={() => chooseSheet(turned(page))} /> Landscape
              </label>
            </>
          )}
          <button
            onClick={() => {
              pageMenu.current?.removeAttribute("open");
              showPage("page");
            }}
          >
            Show the whole page
          </button>
          {!underlay && (
            <>
              <button
                onClick={() => {
                  pageMenu.current?.removeAttribute("open");
                  const live = api.current?.getSceneElements() ?? [];
                  if (!live.length) return;
                  const [x, y] = getCommonBounds(live);
                  movePage({ x, y }, true);
                }}
              >
                Move the page to the drawing
              </button>
              <p className="ymd-menu-note">Drag the page's label to move it.</p>
            </>
          )}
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
    <div className={pickingWhat ? "ymd-editor ymd-picking" : "ymd-editor"}>
      <PageLayer view={stores.view} page={page} at={pageAt} images={sheetImages} sheet={Boolean(underlay)} />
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
      {sizeBox && (
        <SizeBox
          tool={sizeBox.tool}
          at={sizeBox.at}
          view={stores.view.get()}
          scale={scale}
          onCommit={commitSize}
          onCancel={() => {
            setSizeBox(null);
            focusCanvas();
          }}
        />
      )}
      {note && (
        <NoteBox
          at={note.elbow}
          side={note.elbow.x >= note.tip.point.x ? 1 : -1}
          view={stores.view.get()}
          frame={note.frame}
          onCommit={commitNote}
          onCancel={() => {
            setNote(null);
            focusCanvas();
          }}
        />
      )}
      <PageHandle
        view={stores.view}
        page={page}
        at={pageAt}
        onMove={underlay ? undefined : movePage}
        outside={stores.outside}
        label={underlay ? `${fileName(underlay.pdf)} · page ${underlay.page} · view ${inchesText(underlay.view[2] - underlay.view[0])} × ${inchesText(underlay.view[3] - underlay.view[1])} in` : undefined}
      />
      {sheetStatus && !pickingView && (
        <div className={sheetStatus.error ? "ymd-sheet-status error" : "ymd-sheet-status"} role="status">
          {sheetStatus.text}
        </div>
      )}
      {pickingView && underlay && (
        <ViewPicker
          view={stores.view}
          origin={sheetOrigin(underlay, pageAt)}
          size={underlay.size}
          first={pickingView === "first"}
          onPick={pickView}
          onCancel={() => {
            setPickingView(false);
            showViewNext.current = true;
            requestAnimationFrame(() => showPage("content"));
          }}
        />
      )}
      {chooseUnderlay && <UnderlayDialog onChoose={startUnderlay} onCancel={() => { setChooseUnderlay(false); focusCanvas(); }} />}
      <LeaderHandle view={stores.view} handle={stores.tipHandle} onDrag={dragTip} onDrop={dropTip} />
      <Overlay view={stores.view} snap={stores.snap} draft={stores.draft} leader={stores.leader} nodes={stores.nodes} trim={stores.trim} array={stores.arrayPreview} ghost={stores.ghost} pick={stores.pickOutline} track={stores.track} scale={scale} />
      {pick && <PickMenu pick={pick} onHover={outlinePick} onPick={pickEntry} onClose={closePick} />}
      {transformOf && (() => {
        const els = transformElementsNow();
        const ext = extentsOf(els.filter((e: any) => !e.customData?.ymdraw) as any) ?? extentsOf(els as any);
        if (!ext) return null;
        return (
          <TransformDialog
            scale={scale}
            count={els.length}
            selfExtents={ext}
            selfCentroid={centroidOf(els.filter((e: any) => !e.customData?.ymdraw) as any) ?? boxCenter(ext)}
            onPreview={(op) => stores.ghost.set(op ? [...ghostOf(els, op), ...pivotMarks(op, stores.view.get().zoom)] : [])}
            onApply={applyTransformNow}
            onPick={startPick}
            picking={pickingWhat}
            onEndPick={endPick}
            onCancel={closeTransform}
          />
        );
      })()}
      {arrayOf && (
        <ArrayDialog
          scale={scale}
          count={arrayOf.length}
          onPreview={previewArray}
          onApply={applyArray}
          onCancel={() => {
            stores.arrayPreview.set([]);
            setArrayOf(null);
            focusCanvas();
          }}
        />
      )}
      {askScale && (
        <ScaleDialog
          scale={scaleNote?.scale ?? scale}
          note={scaleNote ? `Read from the sheet, under the view: ${scaleNote.text}. Check it's this view's scale.` : underlay && !scaled ? "No scale note was found for this view. Choose the scale the sheet is drawn at." : undefined}
          onSet={(s) => {
            setScaleNote(null);
            setDrawingScale(s);
          }}
          onCancel={() => {
            setScaleNote(null);
            setAskScale(false);
            focusCanvas();
          }}
        />
      )}
    </div>
  );
}

/** A short run of a linetype, as it draws at 100%. */
function LinetypeSample({ id, width }: { id: string; width: number }) {
  const l = LINETYPES.find((x) => x.id === id)!;
  return (
    <svg width={width} height="10" aria-hidden="true" className="ymd-lt-sample">
      <line x1="2" y1="5" x2={width - 2} y2="5" stroke="currentColor" strokeWidth="1.5" strokeDasharray={l.mm.length ? dashPx(l).join(" ") : undefined} />
    </svg>
  );
}

/** A lineweight field (mm): commits on Enter or leaving it; a bad value goes back. */
function WeightInput({ value, placeholder, disabled, onCommit }: { value: number | null; placeholder?: string; disabled?: boolean; onCommit: (mm: number) => void }) {
  const [text, setText] = useState(value === null ? "" : String(value));
  useEffect(() => setText(value === null ? "" : String(value)), [value]);
  const commit = () => {
    const mm = parseWeight(text);
    if (mm === null || mm === value) setText(value === null ? "" : String(value));
    else onCommit(mm);
  };
  return (
    <input
      className="ymd-lw-input"
      inputMode="decimal"
      list="ymd-pens"
      value={text}
      placeholder={placeholder}
      disabled={disabled}
      aria-invalid={text !== "" && parseWeight(text) === null}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        e.stopPropagation(); // Excalidraw's shortcuts stay out of the field
        if (e.key === "Enter") commit();
      }}
    />
  );
}

/** The selected shapes' properties, "key: value" a line; kept when the field is left or on Ctrl+Enter. */
function PropertiesEditor({ ids, value, mixed, onCommit }: { ids: string; value: string; mixed: boolean; onCommit: (text: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const n = ids ? ids.split(" ").length : 0;
  const commit = () => {
    if (text !== value || (mixed && text)) onCommit(text);
  };
  return (
    <div className="ymd-props-body">
      <b>Properties</b>
      <small>{n === 0 ? "Select a shape or line to give it properties" : n === 1 ? "Of the selected shape" : `Of the ${n} selected shapes`}</small>
      <textarea
        className="ymd-props-input"
        rows={6}
        spellCheck={false}
        value={text}
        disabled={n === 0}
        placeholder={mixed ? "Different on each: what you type replaces them all" : "mark: B1\ngrade: 350W\nload: 12 kN/m"}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          e.stopPropagation(); // Excalidraw's shortcuts stay out of the field
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) commit();
          if (e.key === "Escape") setText(value);
        }}
      />
      <p className="ymd-hint">One a line, <code>key: value</code>. They don't show on the drawing; a calculation gets them as the shape's <code>properties</code>.</p>
    </div>
  );
}

const FRAMES: Record<Frame, { label: string; icon: string; hint: string }> = {
  none: { label: "Leader", icon: "↖", hint: "Click what it points at, then where the note goes; type the note" },
  box: { label: "Callout", icon: "▭", hint: "A leader to a boxed note: a keynote, a spec" },
  circle: { label: "Tag", icon: "◯", hint: "A leader to a circled mark: a detail, a member" },
};

/** Where a leader's note is typed: Enter makes it, Shift Enter starts a new line, Esc cancels. */
function NoteBox({ at, side, view, frame, onCommit, onCancel }: {
  at: Point;
  side: 1 | -1;
  view: View;
  frame: Frame;
  onCommit: (text: string) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  // It opens on the click's pointer down; Excalidraw focuses its canvas on the pointer up: take it back.
  useEffect(() => {
    const take = () => setTimeout(() => box.current?.focus(), 0);
    take();
    window.addEventListener("pointerup", take, { capture: true, once: true });
    return () => window.removeEventListener("pointerup", take, { capture: true });
  }, []);
  const x = (at.x + view.scrollX) * view.zoom, y = (at.y + view.scrollY) * view.zoom;
  return (
    <div className="ymd-note" style={{ left: x, top: y, transform: `translate(${side === 1 ? "12px" : "calc(-100% - 12px)"}, -50%)` }}>
      <textarea
        ref={box}
        rows={Math.max(1, text.split("\n").length)}
        value={text}
        placeholder={frame === "circle" ? "Mark, e.g. 3/S2" : frame === "box" ? "Note, e.g. 2-2x10 HEADER" : "Note, e.g. HURRICANE TIE EA. RAFTER"}
        aria-label="Note"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            onCommit(text);
          }
          if (e.key === "Escape") {
            e.preventDefault();
            onCancel();
          }
        }}
      />
      <small>Enter · Shift Enter: new line · Esc</small>
    </div>
  );
}

let lastRound: "circle" | "ellipse" = "circle";

/** Ctrl click with a drawing tool: the size of the shape, typed (world lengths, in the drawing's unit). */
function SizeBox({ tool, at, view, scale, onCommit, onCancel }: {
  tool: SizeTool;
  at: Point;
  view: View;
  scale: DrawingScale;
  onCommit: (shape: Shape) => void;
  onCancel: () => void;
}) {
  const [round, setRound] = useState<"circle" | "ellipse">(lastRound);
  const kind = tool === "ellipse" ? round : tool;
  const [values, setValues] = useState<Record<string, string>>({ angle: "0" });
  const [error, setError] = useState("");
  const first = useRef<HTMLInputElement>(null);
  // Opened on a pointer down; Excalidraw would focus its canvas on the pointer up: take it back.
  useEffect(() => {
    const take = () => setTimeout(() => first.current?.focus(), 0);
    take();
    window.addEventListener("pointerup", take, { capture: true, once: true });
    return () => window.removeEventListener("pointerup", take, { capture: true });
  }, [kind]);
  const commit = () => {
    const shape = shapeFromSize(kind, at, values, scale);
    if (typeof shape === "string") setError(shape);
    else onCommit(shape);
  };
  const x = (at.x + view.scrollX) * view.zoom, y = (at.y + view.scrollY) * view.zoom;
  const unit = scale.unit === "ft-in" ? "ft-in" : scale.unit;
  const title = { line: "Line", rectangle: "Rectangle", diamond: "Diamond", circle: "Circle", ellipse: "Ellipse" }[kind];
  return (
    <form
      className="ymd-note ymd-size"
      aria-label={`${title} size`}
      // Below-right of the point; above it when low on the screen.
      style={{ left: x, top: y, transform: y > window.innerHeight - 260 ? "translate(14px, calc(-100% - 14px))" : "translate(14px, 14px)" }}
      onSubmit={(e) => {
        e.preventDefault();
        commit();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") {
          e.preventDefault();
          onCancel();
        }
      }}
    >
      <b>
        {title} <small>· {tool === "line" || tool === "rectangle" || tool === "diamond" ? "from" : "centred on"} the point clicked · {unit}</small>
      </b>
      {tool === "ellipse" && (
        <div className="ymd-size-kind" role="group" aria-label="Shape">
          {(["circle", "ellipse"] as const).map((k) => (
            <label key={k}>
              <input
                type="radio"
                checked={round === k}
                onChange={() => {
                  setRound(k);
                  lastRound = k;
                  setError("");
                }}
              />{" "}
              {k === "circle" ? "Circle" : "Ellipse"}
            </label>
          ))}
        </div>
      )}
      {SIZE_FIELDS[kind].map((f, i) => (
        <label key={`${kind}-${f.key}`}>
          <span>{f.label}</span>
          <input
            ref={i === 0 ? first : undefined}
            value={values[f.key] ?? ""}
            onChange={(e) => {
              setValues({ ...values, [f.key]: e.target.value });
              setError("");
            }}
          />
        </label>
      ))}
      {error && <p className="ymd-error">{error}</p>}
      <small>Enter · Tab: next · Esc</small>
      <button type="submit" hidden />
    </form>
  );
}
