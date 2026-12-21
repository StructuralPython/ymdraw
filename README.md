# ymdraw

A drawing editor for YmStudio: Excalidraw with a drawing scale, object snaps
and dimensions. Drawings are SVG files with the Excalidraw scene embedded, so
they open again for editing, and print at their true size when a scale is set.

It runs on its own (`pnpm dev`, then http://localhost:5180) or inside YmStudio
in an `<iframe>`; `src/host.ts` describes the messages between them.

It needs the Excalidraw fork, [StructuralPython/excalidraw](https://github.com/StructuralPython/excalidraw)
(branch `ym/drafting`), checked out beside it as `../excalidraw-ym`. `fork.ref` names
the fork commit a release is built from. Rebuild the fork's packages after changing it.

## Why the fork exists

Excalidraw is a whiteboard: its pointer goes where the mouse goes, its keys and
modifiers suit sketching, and its exported SVG doesn't say which shape is which.
ymdraw needs drafting behaviour (object snaps, exact sizes, AEC linetypes and
lineweights, AutoCAD-style keys) and SVGs it can read back as geometry. Most of
that lives in ymdraw itself, on Excalidraw's public API. The fork exists only
for what that API can't reach: points inside Excalidraw's own pointer handling,
its rendering constants and its keyboard handling.

The fork stays small, so it can follow upstream: each change is an opt-in hook
that does nothing unless a host calls it, so Excalidraw without ymdraw behaves as
upstream does. The fork's licence is upstream's (MIT); ymdraw's is Apache-2.0.

## Changes in the fork

Upstream base: [`0d012180`](https://github.com/excalidraw/excalidraw/commit/0d0121807d4ba7ec50b87f70f2cfcb9dc8817a91)
(2026-12-15). Newest last. With each change to the fork, add an entry: the change, what it allows in ymdraw, and links to the changed lines at that commit (so the line numbers stay right as the fork moves on).

### 2026-12-17: `snapPointer` prop

Fork commit [`b317d96e`](https://github.com/StructuralPython/excalidraw/commit/b317d96e288b02a41e2e9f676040ac2077e3dd99).

- **Change in Excalidraw:** Called wherever the pointer becomes a scene position for drawing: hovering while a line is drawn, pointer down, adding a line point, dragging. The host gets the phase, tool, zoom and the element and points that are moving, and returns a point to use or `null`.
- **What it allows in ymdraw:** Object snaps: endpoint, midpoint, centre, quadrant, intersection, perpendicular and nearest. A snapped point lands exactly on the geometry, not just near it. Moves and copies use it too: grabbed at one of its points, that point lands on the snap (a base point); grabbed anywhere else, a shape's corners, ends, midpoints and centre snap to the points of the rest as it comes near them.
- **Code:**
  - [`types.ts` 905–916](https://github.com/StructuralPython/excalidraw/blob/b317d96e288b02a41e2e9f676040ac2077e3dd99/packages/excalidraw/types.ts#L905-L916): `SnapPointerContext`, what the host is told
  - [`types.ts` 1135–1144](https://github.com/StructuralPython/excalidraw/blob/b317d96e288b02a41e2e9f676040ac2077e3dd99/packages/excalidraw/types.ts#L1135-L1144): the `snapPointer` prop
  - [`App.tsx` 8205–8239](https://github.com/StructuralPython/excalidraw/blob/b317d96e288b02a41e2e9f676040ac2077e3dd99/packages/excalidraw/components/App.tsx#L8205-L8239): `snappedScenePointer`, which asks the host
  - [`App.tsx` 6938](https://github.com/StructuralPython/excalidraw/blob/b317d96e288b02a41e2e9f676040ac2077e3dd99/packages/excalidraw/components/App.tsx#L6938): used while hovering
  - [`App.tsx` 8619](https://github.com/StructuralPython/excalidraw/blob/b317d96e288b02a41e2e9f676040ac2077e3dd99/packages/excalidraw/components/App.tsx#L8619): on pointer down
  - [`App.tsx` 9099](https://github.com/StructuralPython/excalidraw/blob/b317d96e288b02a41e2e9f676040ac2077e3dd99/packages/excalidraw/components/App.tsx#L9099): while dragging
  - [`index.tsx` 109](https://github.com/StructuralPython/excalidraw/blob/b317d96e288b02a41e2e9f676040ac2077e3dd99/packages/excalidraw/index.tsx#L109): the prop passed through
  - [`index.tsx` 257](https://github.com/StructuralPython/excalidraw/blob/b317d96e288b02a41e2e9f676040ac2077e3dd99/packages/excalidraw/index.tsx#L257): to the app
  - [`index.tsx` 541](https://github.com/StructuralPython/excalidraw/blob/b317d96e288b02a41e2e9f676040ac2077e3dd99/packages/excalidraw/index.tsx#L541): the type exported

### 2026-12-17: `snapPointer` reports a line's dragged points outside the line editor

Fork commit [`3c25b8b7`](https://github.com/StructuralPython/excalidraw/commit/3c25b8b75534a9860b209838db628a5f28a091e8).

- **Change in Excalidraw:** The context's moving points include a line's selected points when the line is dragged straight from the canvas, not only from the line editor.
- **What it allows in ymdraw:** Snaps while dragging a line's end straight from the canvas.
- **Code:**
  - [`App.tsx` 8228](https://github.com/StructuralPython/excalidraw/blob/3c25b8b75534a9860b209838db628a5f28a091e8/packages/excalidraw/components/App.tsx#L8228): the selected points, from either place
  - [`types.ts` 912](https://github.com/StructuralPython/excalidraw/blob/3c25b8b75534a9860b209838db628a5f28a091e8/packages/excalidraw/types.ts#L912): the context's doc comment: selected points being edited or dragged

### 2026-12-17: SVG export always writes `data-id`

Fork commit [`04e0fefc`](https://github.com/StructuralPython/excalidraw/commit/04e0fefc8954ee92b56baebb710fb22ad10c8334).

- **Change in Excalidraw:** Each exported element's SVG node carries its element id. Upstream wrote it only in its test environment.
- **What it allows in ymdraw:** Saved SVGs keep the drawing's groups: ymdraw finds each exported shape by its id and nests it in `<g>` elements as grouped in the drawing, so groups survive in the file and in other SVG tools.
- **Code:**
  - [`staticSvgScene.ts` 146–148](https://github.com/StructuralPython/excalidraw/blob/04e0fefc8954ee92b56baebb710fb22ad10c8334/packages/excalidraw/renderer/staticSvgScene.ts#L146-L148): `data-id` on every element, not only in tests

### 2026-12-17: `setLineDashResolver` and `setStrokeWidthPresets`

Fork commit [`b2459fb1`](https://github.com/StructuralPython/excalidraw/commit/b2459fb1fbbf6cb16c299f809611b71a585b810b).

- **Change in Excalidraw:** A host's own dash patterns for non-solid strokes, which keep their exact width (no +0.5 px); and the host's values for the three stroke-width buttons (freehand keeps Excalidraw's).
- **What it allows in ymdraw:** AEC linetypes (hidden, centre, phantom…) that scale with the drawing, and lineweights in mm at the drawing's scale.
- **Code:**
  - [`constants.ts` 634–651](https://github.com/StructuralPython/excalidraw/blob/b2459fb1fbbf6cb16c299f809611b71a585b810b/packages/common/src/constants.ts#L634-L651): `setStrokeWidthPresets` and the widths the buttons use
  - [`shape.ts` 258–271](https://github.com/StructuralPython/excalidraw/blob/b2459fb1fbbf6cb16c299f809611b71a585b810b/packages/element/src/shape.ts#L258-L271): `setLineDashResolver`
  - [`shape.ts` 302–320](https://github.com/StructuralPython/excalidraw/blob/b2459fb1fbbf6cb16c299f809611b71a585b810b/packages/element/src/shape.ts#L302-L320): the host's dashes, at the stroke's exact width

### 2026-12-17: `setDragCopyKey("alt" | "ctrlOrCmd")`

Fork commit [`3decac9f`](https://github.com/StructuralPython/excalidraw/commit/3decac9feff7ab1cafc91215d2b3afc50fd2d8bd).

- **Change in Excalidraw:** With Ctrl as the copy key, Ctrl-drag duplicates; Ctrl-click no longer drills into groups (double-click still does) or stops the drag; Ctrl no longer toggles Excalidraw's own snapping.
- **What it allows in ymdraw:** CAD modifiers: Ctrl-drag copies, Alt held turns snaps off, Shift keeps things orthogonal, and Ctrl-click with a drawing tool opens the size box (exact length, angle, width, height, diameter).
- **Code:**
  - [`keys.ts` 157–173](https://github.com/StructuralPython/excalidraw/blob/3decac9feff7ab1cafc91215d2b3afc50fd2d8bd/packages/common/src/keys.ts#L157-L173): `setDragCopyKey`, `ctrlCopiesOnDrag`, `isDragCopyEvent`
  - [`App.selectionTool.ts` 380–381](https://github.com/StructuralPython/excalidraw/blob/3decac9feff7ab1cafc91215d2b3afc50fd2d8bd/packages/excalidraw/components/App.selectionTool.ts#L380-L381): Ctrl-click doesn't drill into groups
  - [`App.selectionTool.ts` 858](https://github.com/StructuralPython/excalidraw/blob/3decac9feff7ab1cafc91215d2b3afc50fd2d8bd/packages/excalidraw/components/App.selectionTool.ts#L858): nor stop the drag
  - [`App.selectionTool.ts` 1028–1029](https://github.com/StructuralPython/excalidraw/blob/3decac9feff7ab1cafc91215d2b3afc50fd2d8bd/packages/excalidraw/components/App.selectionTool.ts#L1028-L1029): the copy key duplicates on drag
  - [`App.selectionTool.ts` 1069](https://github.com/StructuralPython/excalidraw/blob/3decac9feff7ab1cafc91215d2b3afc50fd2d8bd/packages/excalidraw/components/App.selectionTool.ts#L1069): box selection keeps Excalidraw's Ctrl behaviour only when Ctrl isn't the copy key
  - [`snapping.ts` 180–185](https://github.com/StructuralPython/excalidraw/blob/3decac9feff7ab1cafc91215d2b3afc50fd2d8bd/packages/excalidraw/snapping.ts#L180-L185): Ctrl no longer toggles Excalidraw's snapping

### 2026-12-17: `setToolLetterKeys` and `setHostShortcuts`

Fork commit [`54759976`](https://github.com/StructuralPython/excalidraw/commit/54759976cac9307ba3deaf6dc65df1f66bcc9108).

- **Change in Excalidraw:** `setToolLetterKeys(overrides, lockKey)` rebinds the tools' letter keys and the tool lock's key; badges, tooltips, key lookup and the help's tool list follow. `setHostShortcuts` adds the host's section at the top of the help dialog. Deep select reads "double-click" when Ctrl copies.
- **What it allows in ymdraw:** AutoCAD-style one-key commands (L line, R rectangle, C circle, O ellipse, W text, T trim, D dimension…), shown on the toolbar, in tooltips and in the `?` help.
- **Code:**
  - [`Tools.tsx` 174–199](https://github.com/StructuralPython/excalidraw/blob/54759976cac9307ba3deaf6dc65df1f66bcc9108/packages/excalidraw/components/Tools.tsx#L174-L199): `setToolLetterKeys`, `toolLetterKey`, `getLockKey`
  - [`Tools.tsx` 229–230](https://github.com/StructuralPython/excalidraw/blob/54759976cac9307ba3deaf6dc65df1f66bcc9108/packages/excalidraw/components/Tools.tsx#L229-L230): badges and tooltips use the host's letters
  - [`App.tsx` 5415](https://github.com/StructuralPython/excalidraw/blob/54759976cac9307ba3deaf6dc65df1f66bcc9108/packages/excalidraw/components/App.tsx#L5415): the tool lock's key
  - [`LockButton.tsx` 23](https://github.com/StructuralPython/excalidraw/blob/54759976cac9307ba3deaf6dc65df1f66bcc9108/packages/excalidraw/components/LockButton.tsx#L23): the lock button's tooltip
  - [`HelpDialog.tsx` 129–148](https://github.com/StructuralPython/excalidraw/blob/54759976cac9307ba3deaf6dc65df1f66bcc9108/packages/excalidraw/components/HelpDialog.tsx#L129-L148): the help's tool keys
  - [`HelpDialog.tsx` 165–227](https://github.com/StructuralPython/excalidraw/blob/54759976cac9307ba3deaf6dc65df1f66bcc9108/packages/excalidraw/components/HelpDialog.tsx#L165-L227): the host's section, `setHostShortcuts`
  - [`HelpDialog.tsx` 284–289](https://github.com/StructuralPython/excalidraw/blob/54759976cac9307ba3deaf6dc65df1f66bcc9108/packages/excalidraw/components/HelpDialog.tsx#L284-L289): the lock key in the help
  - [`HelpDialog.tsx` 434–439](https://github.com/StructuralPython/excalidraw/blob/54759976cac9307ba3deaf6dc65df1f66bcc9108/packages/excalidraw/components/HelpDialog.tsx#L434-L439): deep select's wording
  - [`index.tsx` 653–656](https://github.com/StructuralPython/excalidraw/blob/54759976cac9307ba3deaf6dc65df1f66bcc9108/packages/excalidraw/index.tsx#L653-L656): both exported

### 2026-12-18: `setDirectionalBoxSelection`

Fork commit [`1277fc0d`](https://github.com/StructuralPython/excalidraw/commit/1277fc0dd09f042a39b31d7cb2236db5eacf332c).

- **Change in Excalidraw:** with `setDirectionalBoxSelection({ right, left })`, the selection box's mode follows the drag direction: left to right selects what's wholly inside ("contain"), right to left what the box touches ("overlap"). The box is filled with that direction's colour. Without it, the box uses `appState.boxSelectionMode` as upstream does.
- **What it allows in ymdraw:** window and crossing selection as in CAD: drag left to right (blue) to select only what's wholly inside the box, right to left (green) to select everything it touches.
- **Code:**
  - [`constants.ts` 654–674](https://github.com/StructuralPython/excalidraw/blob/1277fc0dd09f042a39b31d7cb2236db5eacf332c/packages/common/src/constants.ts#L654-L674): `setDirectionalBoxSelection`, the direction, the mode and the fill
  - [`App.selectionTool.ts` 1089–1098](https://github.com/StructuralPython/excalidraw/blob/1277fc0dd09f042a39b31d7cb2236db5eacf332c/packages/excalidraw/components/App.selectionTool.ts#L1089-L1098): the direction from the box, and the mode it selects with
  - [`renderElement.ts` 1004](https://github.com/StructuralPython/excalidraw/blob/1277fc0dd09f042a39b31d7cb2236db5eacf332c/packages/element/src/renderElement.ts#L1004): the box's fill

```sh
git clone -b ym/drafting https://github.com/StructuralPython/excalidraw.git excalidraw-ym
(cd excalidraw-ym && pnpm install && pnpm build:packages)   # builds the type declarations ymdraw checks against
git clone https://github.com/StructuralPython/ymdraw.git
cd ymdraw && pnpm install && pnpm dev
```

| Command | What it does |
|---|---|
| `pnpm dev` | Runs ymdraw at http://localhost:5180 |
| `pnpm test` | The unit tests (scale, snaps, nodes, dimensions, Array, Trim) |
| `pnpm typecheck` | Checks the types |
| `pnpm build` | Builds into `dist/`, with `THIRD_PARTY_NOTICES.txt` |
| `pnpm payload` | Builds and packs `payload/ymdraw-<version>.tar.gz` (and its `.sha256`) for YmStudio |

### 2026-12-18: `snapPointer` says which transform handle is dragged

Fork commit [`1bd8257d`](https://github.com/StructuralPython/excalidraw/commit/1bd8257d237588482464501e22207b3a00b084a6).

- **Change in Excalidraw:** While a resize or rotation handle is dragged, the context has `transformHandle` (`"n"`, `"se"`, `"rotation"`, ...); otherwise it is null.
- **What it allows in ymdraw:** Snaps while resizing. The dragged edge's corners and midpoint (or the dragged corner) snap to the points of the other shapes, so a rectangle can be made exactly as tall as its neighbour. Telling a resize from a move needs the handle: a rectangle's outline, grabbed to move it, is right beside its edge handle.
- **Code:**
  - [`types.ts` 914–918](https://github.com/StructuralPython/excalidraw/blob/1bd8257d237588482464501e22207b3a00b084a6/packages/excalidraw/types.ts#L914-L918): `transformHandle` in `SnapPointerContext`
  - [`App.tsx` 8209](https://github.com/StructuralPython/excalidraw/blob/1bd8257d237588482464501e22207b3a00b084a6/packages/excalidraw/components/App.tsx#L8209): `snappedScenePointer` takes it
  - [`App.tsx` 8232](https://github.com/StructuralPython/excalidraw/blob/1bd8257d237588482464501e22207b3a00b084a6/packages/excalidraw/components/App.tsx#L8232): and passes it to the host
  - [`App.tsx` 9101–9105](https://github.com/StructuralPython/excalidraw/blob/1bd8257d237588482464501e22207b3a00b084a6/packages/excalidraw/components/App.tsx#L9101-L9105): the drag handler gives the pointer-down state's handle

### 2026-12-21: a host's dash pattern change redraws the element

Fork commit [`4ce0b6c7`](https://github.com/StructuralPython/excalidraw/commit/4ce0b6c7a5f9afc8266db21dacd2b57b06fa0776).

- **Change in Excalidraw:** `isDrawnTheSame` ignores `customData`, so an element changed only there kept its cached shape. With a `setLineDashResolver` set, it also compares the patterns the resolver gives, and an element whose pattern changed is drawn again.
- **What it allows in ymdraw:** Changing a line from one linetype to another (Hidden to Hidden (half)) shows at once. ymdraw names the linetype in `customData`, and both are Excalidraw's "dashed", so before this the line kept its old dashes until it went back to Continuous.
- **Code:**
  - [`shape.ts` 141–148](https://github.com/StructuralPython/excalidraw/blob/4ce0b6c7a5f9afc8266db21dacd2b57b06fa0776/packages/element/src/shape.ts#L141-L148): the patterns compared in `isDrawnTheSame`
  - [`lineDashResolver.test.ts`](https://github.com/StructuralPython/excalidraw/blob/4ce0b6c7a5f9afc8266db21dacd2b57b06fa0776/packages/element/tests/lineDashResolver.test.ts): the test

## Drawing over a PDF page

In YmStudio, Page › Draw over a PDF… puts a page of a PDF (an architect's sheet, say)
under the drawing, at its own size, as the drawing's page. You then drag a box round the
view the drawing is for: that's what prints, with the PDF page under it (ymprint places
the page itself, as vectors). The view's scale is read from its title on the sheet and
offered in the scale dialog.

Your lines snap to the PDF's lines (endpoints, midpoints, intersections, perpendicular,
nearest; a curve's ends), but they never become shapes in the drawing: YmStudio sends the
page's lines, cleaned up by ymprint, and `SheetSnaps` (`src/underlay.ts`) hands them to the
snap engine through `setExtraSnaps`. Zoomed in, a sharper image of the part in view is asked
for. The drawing's SVG names the PDF (relative to the drawing's folder), the page and the view
in `data-ymdraw-underlay`, and carries a picture of the view for YmStudio's card.

The PDF work is the host's: YmStudio answers `ymdraw:request` messages (`src/host.ts`) when
it lists `"underlay"` in the `features` of `ymdraw:open`. No change to the fork was needed.

## In YmStudio

YmStudio bundles ymdraw as a payload: a `.tar.gz` of the built app with a
`ymapp.json` at its root (name, version, entry page, and `protocol`, the
version of the messages in `src/host.ts`), plus `LICENSE`, `NOTICE` and
`THIRD_PARTY_NOTICES.txt`. `scripts/pack.mjs` describes it.

To release: set `version` in `package.json`, merge, and push the tag `v<version>`.
The [payload workflow](.github/workflows/payload.yml) builds against the fork commit in
`fork.ref`, tests, packs, and attaches the payload and its `.sha256` to the GitHub
release. Then point YmStudio's `bundled-apps.json` at it (version, url, sha256).
Bump `PROTOCOL` in `scripts/pack.mjs` (and YmStudio's) when a message changes in a
way an older YmStudio can't read.

To try a payload in YmStudio before releasing it:
`YMAPP_YMDRAW_SOURCE=../ymdraw/payload/ymdraw-<version>.tar.gz npm run apps` there.
