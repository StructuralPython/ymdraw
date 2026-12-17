# ymdraw

A drawing editor for YmStudio: Excalidraw with a drawing scale, object snaps
and dimensions. Drawings are SVG files with the Excalidraw scene embedded, so
they open again for editing, and print at their true size when a scale is set.

It runs on its own (`pnpm dev`, then http://localhost:5180) or inside YmStudio
in an `<iframe>`; `src/host.ts` describes the messages between them.

It needs the Excalidraw fork, [StructuralPython/excalidraw](https://github.com/StructuralPython/excalidraw)
(branch `ym/drafting`), checked out beside it as `../excalidraw-ym`. The fork adds
one prop, `snapPointer`, so the host can move the pointer to a snap point, and
writes each element's id into exported SVG. It also lets ymdraw supply the dash
patterns for its AEC linetypes and the values of the three stroke width buttons
(lineweight presets). Rebuild the fork's packages after changing it.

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
| `pnpm build` | Builds into `dist/`, which YmStudio can load |
