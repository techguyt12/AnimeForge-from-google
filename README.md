# AnimeForge Google Studio prototype

A separate TypeScript/Vite/Express prototype created in Google AI Studio. This repository is currently a **donor project and repair workspace**, not the primary AnimeForge application.

The actual Studio UI is served from the root `index.html`. Its drawing/timeline logic and supporting features live under `src/studio/`. `server.ts` provides the optional server-side Gemini AI Director endpoint and local WebSocket collaboration.

## Current architecture

- Browser Studio: root `index.html` with TypeScript modules in `src/studio/`.
- Dev server: Express + Vite middleware, started by `bun run dev`.
- Production server: Express serves the Vite `dist/` build, started by `bun run start`.
- AI Director: server-side `@google/genai`; the browser never receives the Gemini API key.
- Project recovery and library: project documents in browser storage / IndexedDB; original audio files are held as separate IndexedDB Blob assets and referenced by asset ID.

The React entry files are currently unused scaffold code. They do not render the main Studio.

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

- Drawing tools, layers, frame timeline and X-sheet workflows.
- Camera keyframe helpers and a 2D inverse-kinematics rig model.
- Audio track UI, waveform analysis, clip timing controls and microphone capture.
- AI Director storyboard generation with an editable preview before applying a plan.
- GIF, WebM, SVG sequence, sprite-sheet and MP4 export paths.
- WebSocket room presence, cursors and project snapshot synchronization.
- Browser IndexedDB project library helpers.
- Durable audio media assets with SHA-256 integrity checks, portable `.animeforge` project packages, package import/export and missing-media relinking for legacy JSON projects.

This list describes code present in the repository. It does **not** claim each workflow has passed end-to-end acceptance testing.

## Known limitations and safety boundaries

- Audio imported or recorded on the parity branch is stored as a Blob in a separate IndexedDB asset store, linked from the project by `assetId` and protected by SHA-256 verification. New `.animeforge` downloads contain a manifest, the project JSON and any available `assets/audio/<asset-id>.<extension>` files. Legacy `.animeforge.json` files remain importable, but because the old format never contained source bytes, those tracks are marked missing and must be relinked. Audio files are limited to 64 MiB each, decoded buffers to 96 MiB per track, and portable packages to 256 MiB. Failed IndexedDB writes abort the full asset batch and are surfaced to the user; safe automatic garbage collection is not implemented, so old asset records are deliberately retained. Remote collaboration does not currently transfer audio media.
- Remote collaboration is intentionally disabled when the server binds to a non-loopback host. Local collaboration connections must pass same-origin checks. Secure authenticated remote rooms are not implemented yet.
- The Studio scripting console runs trusted code in the page context. It is not a sandbox. Only run scripts you have written or reviewed and trust.
- AI Director is rate-limited per server-side client address and its returned storyboard is validated before the browser receives it. For a public deployment, still use an authenticated platform boundary and monitor provider usage.
- The project format is labelled `animeforge.drawing-project` version 1 but contains donor-only audio, rig and camera extensions not yet defined by the main repository's version-1 project contract. Do not assume lossless interchange with the primary AnimeForge app until the shared schema and migrations are agreed.
- MP4 export is being repaired against Mediabunny. Browser codec support varies; unsupported devices must receive a clear error/fallback.
- CI runs a frozen-lockfile install, TypeScript typecheck, utility and ZIP-package unit tests, a production build, and Playwright browser/server integration tests. The current verified run (commit `7788058055237c1debc3f09776d45b4da2cf65c0`) passed 25 unit tests and all 14 browser/server tests. Coverage includes project round-trip, portable audio package save/import in a fresh browser profile, Project Library audio restore, legacy JSON relinking, audio Undo/Redo, imports during track/project switches, out-of-order microphone permission responses, microphone cleanup when recorder setup fails, and a simulated IndexedDB quota failure that preserves the existing track. The latest follow-up still needs the user's Windows run. CI does not yet certify every audio codec, multi-hour sync, collaboration media transfer or real MP4 playback on every target device.

## Relationship to the main AnimeForge repository

The primary project is [techguyt12/AnimeForge](https://github.com/techguyt12/AnimeForge). It is a Python-packaged application with its own engine, CLI and browser Studio. This repository must not replace that application wholesale.

The intended path is to repair and verify donor features in isolation, then port compatible capabilities into the primary Studio through a shared project schema, explicit migrations, and regression tests. Preserve the main project's existing renderer, CLI, project import/export, offline recovery and timeline behavior.

See [the donor audit and integration gates](docs/GOOGLE_STUDIO_AUDIT.md) for the current source review.
