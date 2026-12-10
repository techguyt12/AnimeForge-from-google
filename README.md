# AnimeForge — Drawing Studio alpha (v0.9.1)

AnimeForge is an open-source 2D animation studio designed to grow from hand-drawn frame animation and stick figures into an AI-assisted, programmable production platform.

**Create by drawing. Create by describing. Create by code.**

The AI ambition is not to return only a finished video: it should produce an editable animation project that artists can open, inspect and change. AI Director and provider integrations are still planned; manual editing remains the priority.

## What works in v0.9.1

- Local browser Drawing Studio, launched using `stickmotion studio`.
- Editable eight-frame bouncing-ball starter project, with separate ground and character layers, available from the `Sample` button.
- Pencil, ink-pen and marker presets; pencil/eraser stroke stabilisation; line, rectangle and ellipse tools.
- Solid and linear-gradient fills for rectangles and ellipses, with horizontal, vertical and diagonal direction.
- Editable canvas background colour and single-frame PNG export.
- Pressure-aware freehand input where browser stylus APIs expose pressure.
- Single-stroke selection, Shift-click multi-selection and polygon lasso selection.
- Move selected strokes, resize a selection using its lower-right transform handle, duplicate, delete, copy and paste.
- Editable vector-stroke layers with visibility, lock, opacity and blend modes: Normal, Multiply, Screen, Overlay, Darken and Lighten.
- Active-layer cel strip shows which frames contain drawings on that layer and jumps to a frame when a cell is selected.
- Logical layer groups with create, rename, collapse, visibility and per-layer group assignment.
- Layer reordering and duplication across all animation frames, preserving the shared layer order.
- Merge down for compatible layers: normal blend, 100% opacity and no eraser strokes. Unsafe merges are blocked to avoid changing the artwork.
- Frame-by-frame timeline: add, duplicate, delete, select, set exposure/hold duration and reorder by drag-and-drop, `Alt+Left` / `Alt+Right` or the Frame properties Earlier / Later buttons. Shift-click selects a range; Ctrl/⌘-click toggles frames. Arrow keys, scrubber, cel strip and Previous/Next navigation select one frame and clear multi-selection. Playback follows the active frame and keeps selection on the playing frame. Hold edits apply to the active frame or all selected frames; the field label shows the selected count. Duplicate, group-reorder, delete, clear the active layer and multi-frame hold edits are one undoable edit.
- Onion skin, playback, undo/redo, local autosave/recovery and editable JSON project import/export.
- Browser WebM export, PNG-sequence ZIP export with per-frame hold/FPS manifest, responsive Properties drawer and local-only HTTP server binding.
- Non-destructive reference-image import for PNG, JPEG and WebP; references can be moved on-canvas, positioned numerically, resized, opacity-adjusted, flipped, hidden, locked and removed. Up to 8 compressed reference images are stored inside the project, with an aggregate 8-million-source-pixel cap; they render behind drawings and are not included in exports.
- Undo/redo snapshots keep reference image bytes in a shared asset store instead of duplicating the image data in every history entry.
- Browser recovery now records project identity and save time; oversized drafts retain the previous backup and warn clearly when it may be older or belong to another project.
- Bounded 24 MiB LRU raster cache for clean vector layers; unchanged layers are rasterised once and reused by canvas preview, onion skin and frame thumbnails.
- Cache invalidation on drawing edits, transforms, layer merge/delete and project replacement.
- PNG-sequence export renders a project snapshot through temporary canvases without reading, replacing or evicting the live Studio layer cache; failure cleanup restores the export control and releases the canvases.
- Live render-time indicator and a console diagnostics snapshot at `window.__ANIMEFORGE_PERF__.snapshot()` (includes layer and thumbnail cache metrics).
- `OffscreenCanvas` layer buffers where supported, with an HTML canvas fallback.
- Deterministic StickMotion procedural animation engine, SVG renderer, CLI and optional MP4 generation. Walk and run actions expose travel easing and gait-phase controls.

## Not implemented yet

- Full multi-layer timeline track grid, raster-based brushes, smudge, blur, flood-fill bucket, alpha lock, clipping masks and nested groups. (The current cel strip shows one selected layer at a time; frame selection operates on whole frames.)
- Video reference import, rotoscoping and animated reference sequences. Still-image references are now supported.
- Audio tracks, waveform editing, voice recording, sound mixing and lip-sync.
- Character rig editor, advanced IK, motion capture and editable procedural action tracks in Drawing Studio.
- AI Director, local model management, API-provider settings, ComfyUI adapter and cloud generation.
- Public REST API, Python SDK, MCP server and plugin marketplace.
- Native Android and Windows desktop packages.

## Requirements

- Python 3.10 or newer.
- A current browser (Chrome or Edge recommended).
- No required third-party Python packages for Drawing Studio.
- Browser storage enabled for local draft recovery. Export important project files regularly.

## Windows PowerShell setup

From the project directory:

```powershell
py -3 -m venv .venv
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
.\.venv\Scripts\python.exe -m stickmotion.cli studio
```

Or run the setup script for environment creation, tests and launch:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force
.\bootstrap.ps1
```

The policy change applies only to the current PowerShell process.

## Drawing Studio controls

| Action | Control |
|---|---|
| Pencil / Eraser | `B` / `E` |
| Eyedropper / Pan | `I` (`Shift`+click for fill colour) / `H` (or middle-mouse drag) |
| Brush size | `[` / `]` |
| Zoom / Fit canvas | `Ctrl+Wheel`, zoom slider (25%–400%), or `Fit` |
| Guide grid / Symmetry / Onion skin | `Grid` (Off / Thirds / 48px) · `Symmetry` (Off / Vertical / Horizontal) · `Onion` (tinted prev/next) |
| Constrain line / shape | Hold `Shift` while drawing Line (45° snap), Rectangle (square), or Ellipse (circle) |
| Timeline scrubber & loop | Scrub slider and `Loop` / `Once` toggle in timeline header |
| Frame selection | Shift-click range; Ctrl/⌘-click toggle; ordinary frame navigation selects only its destination |
| Frame hold | Sets the active frame's exposure, or every selected frame's exposure |
| Select / Move | `V` |
| Lasso select | `L`, then drag a polygon around strokes |
| Add/remove from selection | `Shift` + click |
| Resize / transform selection | Drag the lower-right selection handle, or use Flip H/V & Apply colour/size |
| Copy / Paste | `Ctrl+C` / `Ctrl+V` |
| Duplicate / Delete | `Ctrl+D` / `Delete` |
| Clear active layer (current frame) | `Clear layer` in timeline bar |
| Undo / Redo | `Ctrl+Z` / `Ctrl+Y` |
| Playback | `Space` |
| Previous / next frame | Left / right arrows |
| Layer lock | Lock icon in layer row |
| Import reference image | Reference images → Import |
| Move / resize reference image | Select reference, press `R`, drag image to move or corner handle to resize (`Shift` for free aspect) |
| Adjust reference | Reference image position, size, opacity and flip controls |
| Layer order | Up / down buttons in layer row |
| Layer blend mode | Blend dropdown in layer row |
| Layer groups | `+ Group` |
| Merge down | `Merge down` (only safe compatible layers) |

## Project format and compatibility

The v1 envelope remains `schema: "animeforge.drawing-project"`, `schema_version: 1`. New layer properties (`locked`, `blendMode`, `groupId`), project `groups` and the top-level still-image `references` collection are optional, so older projects without references are normalised to an empty collection on import. Layers still contain editable vector strokes; the format is not yet a full raster-cel or audio format. See [docs/DRAWING_PROJECT_FORMAT.md](docs/DRAWING_PROJECT_FORMAT.md).

## Privacy and performance

Draft recovery uses browser `localStorage` in the current browser profile and is not uploaded. When a draft exceeds the local recovery limit, an older backup is retained and the recovery prompt identifies it as older or from a different project. Browser recovery is not a durable backup: download `.animeforge.json` files regularly. The server binds to `127.0.0.1` by default.

4 GB / 8 GB / 16 GB device tiers remain engineering targets, not certified minimums. The current editor is a browser-based desktop alpha; native Android RAM, latency and rendering must be benchmarked on physical devices before claiming support. The 24 MiB layer cache is capped and LRU-evicted; its render-time indicator is a measurement on your current browser/device, not a universal benchmark.

## Feedback loop

See [docs/FEEDBACK_LOOP.md](docs/FEEDBACK_LOOP.md). Each iteration should reproduce feedback, define acceptance checks, implement, run regression tests and a render smoke test, package the release and record unfinished work.

## License

MIT. See [LICENSE](LICENSE).
