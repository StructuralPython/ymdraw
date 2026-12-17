# ymdraw

A drawing editor for YmStudio: Excalidraw with a drawing scale, object snaps
and dimensions. Drawings are SVG files with the Excalidraw scene embedded, so
they open again for editing, and print at their true size when a scale is set.

It runs on its own (`pnpm dev`, then http://localhost:5180) or inside YmStudio
in an `<iframe>`; `src/host.ts` describes the messages between them.

It needs the Excalidraw fork at `../excalidraw-ym` (branch `ym/drafting`), which
adds one prop, `snapPointer`, so the host can move the pointer to a snap point.

| Command | What it does |
|---|---|
| `pnpm dev` | Runs ymdraw at http://localhost:5180 |
| `pnpm test` | The unit tests (scale, snaps, dimension geometry) |
| `pnpm typecheck` | Checks the types |
| `pnpm build` | Builds into `dist/`, which YmStudio can load |
