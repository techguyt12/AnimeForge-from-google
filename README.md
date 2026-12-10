# AnimeForge Studio — Google AI Studio source project

**Version:** 0.9.1  
**Repository:** [techguyt12/AnimeForge-from-google](https://github.com/techguyt12/AnimeForge-from-google)

This repository is a separate TypeScript/Vite implementation created in Google AI Studio. It is being stabilised and tested before selected features are integrated into the main Python-based AnimeForge repository.

It is not the main AnimeForge application. Do not copy this repository over the main project or treat its additional project fields as already supported by the main Studio.

## Current implementation

The actual Studio UI lives in the root `index.html` and its TypeScript modules under `src/studio/`. `src/App.tsx` is currently an unused starter component.

The source currently contains:

- Vector drawing, selection, fill and magic-wand helpers, multi-frame editing and timeline controls.
- Layer and frame editing, onion skinning, camera keyframes and a 2D inverse-kinematics rig.
- Audio-track metadata, waveform display, microphone recording, audio import, trimming, offsets and basic viseme detection.
- WebM, GIF, PNG sequence, SVG sequence, sprite-sheet and MP4 export paths.
- An AI Director that requests a structured storyboard plan, previews it, and applies it through an undoable editor operation.
- A browser IndexedDB project library and WebSocket-based live collaboration prototype.

These are source-code capabilities, not a claim that every end-to-end workflow has passed production testing. In particular, imported/recorded audio is currently held in browser memory while the saved project stores track metadata and waveform summaries only. Audio therefore does not reliably survive project export/reopen yet. This is a pre-integration blocker.

## Requirements

- Bun (used for dependency installation and the lockfile).
- Node.js 20.19 or later for Vite 8 and the TypeScript server runner.
- A current Chromium-based browser is recommended.
- A Gemini API key is needed only for AI Director requests.

## Setup

From the repository root:

```powershell
bun install
bun run dev
```

Open the local URL printed by the server.

Available checks:

```powershell
bun run lint
bun run test
bun run build
bun run check
```

The current unit-test file covers deterministic helper logic. It does not yet constitute browser, audio round-trip, server-security, or full exporter integration coverage. Those tests are part of the pre-integration stabilisation work.

For a production-style server start after dependencies have been installed:

```powershell
bun run start
```

## Environment

Copy `.env.example` to `.env` for local configuration and provide `GEMINI_API_KEY` only when testing AI Director. Never commit real API keys or put them in project files.

## Important security warning

The current Express AI endpoint and WebSocket collaboration rooms do not implement application-level authentication or room access control. The server now binds to `127.0.0.1` (loopback) so the development server is reachable only from the same computer by default. Do not change this to `0.0.0.0`, expose it through a reverse proxy, or use it for LAN/public/private collaborative production projects until authentication, room authorization and the server access model are implemented and verified. A room ID is not authentication.

## Project-format compatibility

The project envelope is currently `animeforge.drawing-project`, schema version `1`. This source adds optional fields for audio tracks, camera keyframes, rig poses and additional drawing tools. The main AnimeForge Studio does not yet support all of these fields, despite sharing the same schema identifier and version.

A versioned compatibility and migration plan is required before files are exchanged between the two applications. Existing main-project files must remain readable and must not lose data during migration.

## License

MIT. See [LICENSE](LICENSE).
