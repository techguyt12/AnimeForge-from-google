# AnimeForge Google Studio prototype

A separate TypeScript/Vite/Express prototype created in Google AI Studio. This repository is currently a **donor project and repair workspace**, not the primary AnimeForge application.

The actual Studio UI is served from the root `index.html`. Its drawing/timeline logic and supporting features live under `src/studio/`. `server.ts` provides the optional server-side Gemini AI Director endpoint and local WebSocket collaboration.

## Current architecture

- Browser Studio shell: root `index.html` with modular stylesheets in `src/styles/` (`tokens.css`, `studio.css`, `navigation.css`, `modals.css`) and TypeScript modules in `src/studio/`.
- Domain & workspace modules: pure geometry, raster flood-fill/wand, animation/IK/camera math, audio peak/viseme scheduling, and SVG/GIF helpers under `src/studio/domain/`; workspace layout presets and contextual inspector logic in `src/studio/workspace.ts`.
- Dialogs & navigation: Home / Project / Story & Storyboard navigation in `src/studio/navigation.ts`; feature-split modals and Command Palette in `src/studio/dialogs/`.
- Dev server: Express + Vite middleware, started by `bun run dev`.
- Production server: Express serves the Vite `dist/` build, started by `bun run start`.
- AI Director: server-side `@google/genai`; the browser never receives the Gemini API key.
- Project recovery and library: project documents in browser storage / IndexedDB; original audio files are held as separate IndexedDB Blob assets and referenced by asset ID.

## Requirements

- Bun (recommended; the repository commits `bun.lock`).
- A modern browser with Canvas and WebCodecs support for video export.
- Optional Gemini API key for AI Director.

## Run locally

1. Copy `.env.example` to `.env`.
2. Add your Gemini API key to `GEMINI_API_KEY` only when you intend to use AI Director.
3. Install and start:

```bash
bun install
bun run dev
```

The development server binds to `127.0.0.1` by default. Open the local address printed by the server.

Production build and preview:

```bash
bun run lint
bun run test
bun run build
bun run start
```

For an intentional deployment, configure `HOST=0.0.0.0` at the platform boundary and protect the app with the platform's authentication/access controls. Do not expose this prototype as an unrestricted public service.

## Current feature inventory (source-level)

- Drawing tools, vector/raster brushes, HSV picker, radial palette, layers, frame timeline and multi-track X-sheet workflows.
- Saved workspace presets (`Animation`, `Drawing Focus`, `Storyboarding & X-Sheet`, `Audio & Lip-Sync`, `2D IK Rigging`, `Minimal Focus`) with `Restore Default`, contextual Inspector status banner, collapsible Scene sections, and searchable `Ctrl/⌘ + K` Command Palette.
- Camera keyframe helpers and a 2D inverse-kinematics rig model.
- Audio track UI, waveform analysis, clip timing controls and microphone capture.
- AI Director storyboard generation with an editable preview before applying a plan.
- GIF, WebM, SVG sequence, sprite-sheet and MP4 export paths, plus Full-Screen Screening Player and Pure White Canvas inspection mode.
- WebSocket room presence, cursors and project snapshot synchronization.
- Browser IndexedDB project library helpers with filtering and sorting.
- Durable audio media assets with SHA-256 integrity checks, portable `.animeforge` project packages, package import/export and missing-media relinking for legacy JSON projects.

## Known limitations and safety boundaries

- Audio imported or recorded on the parity branch is stored as a Blob in a separate IndexedDB asset store, linked from the project by `assetId` and protected by SHA-256 verification. New `.animeforge` downloads contain a manifest, the project JSON and any available `assets/audio/<asset-id>.<extension>` files. Legacy `.animeforge.json` files remain importable, but because the old format never contained source bytes, those tracks are marked missing and must be relinked. Audio files are limited to 64 MiB each, decoded buffers to 96 MiB per track, and portable packages to 256 MiB. Failed IndexedDB writes abort the full asset batch and are surfaced to the user; safe automatic garbage collection is not implemented, so old asset records are deliberately retained. Remote collaboration does not currently transfer audio media.
- Remote collaboration is intentionally disabled when the server binds to a non-loopback host. Local collaboration connections must pass same-origin checks. Secure authenticated remote rooms are not implemented yet.
- The Studio scripting console runs trusted code in the page context. It is not a sandbox. Only run scripts you have written or reviewed and trust.
- AI Director is rate-limited per server-side client address and its returned storyboard is validated before the browser receives it. For a public deployment, still use an authenticated platform boundary and monitor provider usage.
- The project format is labelled `animeforge.drawing-project` version 1 but contains donor-only audio, rig and camera extensions not yet defined by the main repository's version-1 project contract. Do not assume lossless interchange with the primary AnimeForge app until the shared schema and migrations are agreed.
- MP4 export uses Mediabunny / WebCodecs; browser codec support varies (e.g., AAC audio encoding may not be exposed on headless Linux Chromium).
- Automated checks verified locally: `bun install --frozen-lockfile`, `bun run lint` (`tsc --noEmit`), `bun run test` (40 unit tests across 5 files), `bun run build`, and `bun run test:e2e` (28 Playwright tests passing, 2 codec/long-run tests skipped where hardware AAC or opt-in flags are absent). Headless Linux Chromium checks do not cover physical Android S-Pen pressure/hover or real Windows/Android MediaCodec playback.

## Relationship to the main AnimeForge repository

The primary project is [techguyt12/AnimeForge](https://github.com/techguyt12/AnimeForge). It is a Python-packaged application with its own engine, CLI and browser Studio. This repository must not replace that application wholesale.

The intended path is to repair and verify donor features in isolation, then port compatible capabilities into the primary Studio through a shared project schema, explicit migrations, and regression tests. Preserve the main project's existing renderer, CLI, project import/export, offline recovery and timeline behavior.

See [the donor audit and integration gates](docs/GOOGLE_STUDIO_AUDIT.md) for the current source review.
