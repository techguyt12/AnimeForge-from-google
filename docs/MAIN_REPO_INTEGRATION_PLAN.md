# Main AnimeForge integration plan

**Status:** Planning only; donor fixes are isolated on this branch.  
**Donor:** `techguyt12/AnimeForge-from-google`  
**Destination:** `techguyt12/AnimeForge`  
**Destination baseline to coordinate with:** the current Studio timeline/accessibility work on PR #7, not an assumed direct merge into the older default-branch snapshot.

## Decision

Do not merge the donor repository wholesale into the main repository.

The donor is a TypeScript/Vite/Express browser prototype whose main Studio is embedded in its root `index.html`. The primary AnimeForge repository is a Python-packaged drawing/animation engine with a browser Studio, CLI and existing project/test architecture. Replacing the primary app with the donor's Vite/Express stack would introduce a second backend and bypass established engine, CLI, recovery, import/export and test behavior.

Treat the donor as a **feature and algorithm source**. Port the useful capabilities into the primary app in small, independently reviewable changes. Keep the Python engine, CLI, current Studio and existing project workflows as the foundation.

## Donor status after the first reliability pass

Verified in CI on the isolated donor repair branch:

- Bun dependency install with frozen lockfile, TypeScript typecheck, utility tests and production Vite build.
- Playwright Chromium production-server smoke test.
- Sample project download/import round-trip retaining all eight sample frames.
- Browser MP4 export creates a non-empty file with an MP4 `ftyp` container signature when H.264 WebCodecs is available.
- Local collaboration WebSocket accepts the Studio's same-origin request and rejects an untrusted Origin with HTTP 403.

These checks verify the tested routes only. They do not yet certify MP4 playback on every device, MP4 audio, microphone capture, portable audio projects, AI generation, rigging/camera editing workflows, collaboration merge semantics, or 4/8/16 GB hardware performance.

## Hard blockers before moving donor audio into the main app

### 1. Portable audio assets — donor branch implementation underway

The initial donor branch kept decoded `AudioBuffer` objects in a page-memory `Map`; project JSON only stored track metadata. This donor blocker has now been addressed in source on `parity/main-studio-foundation` (not yet ported to the primary repository):

- IndexedDB v2 adds a separate Blob asset store while preserving the original project library store.
- Each audio track can reference a stable `assetId`; the asset record holds name, MIME type, byte size and SHA-256.
- Import and microphone recording persist the original bytes before attaching them to the project.
- The `.animeforge` portable ZIP package contains a manifest, project document and any available audio asset files.
- Package import validates paths, ZIP CRC and audio SHA-256; older JSON projects remain importable and show missing media with a relink path.
- The browser tests cover package save/import in a fresh profile and relinking a legacy JSON audio track.

CI completed successfully for the original portable-audio commit `ecfd916f359fe0912a889891dff311857d97b48f`: TypeScript passed, 25 unit tests passed, the production build passed, and all 8 Playwright browser/server tests passed. The user subsequently ran that baseline on Windows with 25/25 unit tests and 8/8 browser tests passing and a clean working tree. The expanded asynchronous-import follow-up also passed full GitHub Actions CI at code commit `7788058055237c1debc3f09776d45b4da2cf65c0`: 25 unit tests, production build and 14/14 Playwright browser/server tests passed. The user then pulled branch head `35c6f13` and independently passed the frozen dependency install, TypeScript check, 25/25 unit tests, production build, and 14/14 Playwright browser tests on Windows; the working tree was clean. The local Vite build showed only a non-blocking `__dirname` native-config warning. A later donor-only project audio-memory-budget change passed CI with 25 unit tests and 16/16 browser tests; that later change still needs its own Windows validation.

Remaining work before porting this into the main app:
- Add safe asset reference accounting/garbage collection across projects, library records, recovery snapshots and undo history. Current implementation retains old blobs deliberately to avoid deleting media still referenced by a saved project.
- Add device quota/full-storage failure tests and a clear storage usage/recovery UI. A synchronous IndexedDB write-failure regression test is now in the follow-up suite; broader browser quota and storage-pressure behavior remains unverified.
- Validate asynchronous import cancellation: file imports retain their captured project/track target, project changes invalidate pending imports and microphone permissions, and failed post-persistence operations attempt to remove their just-created asset. Full CI and the user's Windows regression run both pass, including tests for track/project switching, delayed microphone permissions, MediaRecorder setup cleanup, IndexedDB write failure, and Project Library audio restore.
- Multi-track timing coverage is in place: independent offsets, trim boundaries, mute and per-track volume survive portable save/reopen; a shared scheduler drives live playback and WebM/MP4 mixing; loop playback reschedules clips at the wrap; and master volume applies to both exporters. A three-track browser regression verifies settings round-trip and loop playback. A further browser test exports a three-track WebM and decodes its audio to check the timing/relative levels of two audible clips, exclusion of a muted track, master volume, and silence after the clips end. CI passes 27 unit tests and 18 browser tests. The CI browser does not expose AAC encoding, so actual multi-track MP4 audio output remains unverified; test this on an AAC-capable browser/device. Also test longer audio/video synchronization and codec/device differences.
- A project-wide 128 MiB decoded-audio cache budget is implemented and passes browser regression tests. It defers, rather than deletes, tracks that exceed the budget and lets the user prioritize one. This is not a strict peak-memory guarantee because a track must be decoded before its exact AudioBuffer size is known; profile and stress-test on lower-memory Android hardware, and consider device-specific limits after measurements.
- Define how media is backed up in the Project Library and local recovery; the current separate IndexedDB store is shared on that browser profile.
- Remote collaboration snapshots still do not carry audio blobs; collaborators must receive a portable package or relink media independently.
- Keep the existing legacy JSON importer and make missing media visible rather than faking playback.

The intended portable archive remains a versioned `.animeforge` package with one project manifest and `assets/audio/<asset-id>.<extension>` entries. This is not yet the shared schema contract with the Python-based primary AnimeForge app.

### 2. Project schema and migration

Both repositories currently use the `animeforge.drawing-project` family with version-1 identifiers, but the donor has added `audioTracks`, per-frame `rig` and `camera`, `viseme`, and extra layer/group properties that are not part of the main repository's documented version-1 contract.

Do not simply raise a version number or copy objects between apps. First define a shared versioned document model and migration rules:

- Preserve all existing main v1 projects and unknown fields that are intentionally supported.
- Introduce a declared next schema version for new audio/rig/camera/media fields.
- Write explicit v1-to-next-version migration and validation tests.
- Give media references stable IDs and define how package files map to those IDs.
- Reject malformed documents before mutating the open project.
- Round-trip representative main and donor fixtures without losing artwork, layer IDs/order, frame timing, references or metadata.

### 3. Collaboration and script execution are not integration-ready

- Donor remote collaboration is disabled by default on non-loopback hosts. Its current model still replaces a whole project snapshot and has no authenticated room invitation or conflict-aware operation merge. Do not port it as a remote collaboration feature yet.
- Donor scripting executes `new Function` in the Studio page context. A warning now tells users it is trusted code, not a sandbox. Do not market or port it as sandboxed automation. Keep it out of the initial main-repository integration until a genuinely isolated execution design is approved.

## Candidate donor capabilities

| Capability | Current donor evidence | Integration decision |
|---|---|---|
| Drawing helpers / magic wand / fills | Pure functions and existing UI code | Port only where the main renderer benefits; add parity tests |
| Camera keyframes | Project/UI code present | Candidate after shared schema migration and frame playback tests |
| 2D IK rig | `logic.ts`, `rigRenderer.ts`, utility tests | Candidate after model and browser interaction tests |
| Audio timeline and waveform | UI and timing helpers present | Hold until media assets are portable and clock/sync tests exist |
| GIF / MP4 / SVG / sprite exports | Export implementations present; browser MP4 smoke passed | Port one exporter at a time through main export architecture; test real decoded output |
| AI Director | Server-side Gemini endpoint and editable preview | Port as optional provider-backed service with strict schema validation, cost/rate limits and reviewable edits |
| WebSocket collaboration | Local presence/cursor/project snapshots | Hold until authenticated rooms and conflict-safe synchronization are designed |
| Script console | Same-page dynamic execution | Do not port as a sandbox |

## Recommended implementation order

1. **Finish donor repair baseline.** Keep frozen-lockfile CI, utility tests, production browser smoke, project round-trip, MP4 output, and local WebSocket origin tests green. Add focused tests for server AI response validation and other donor UI workflows before claiming those features complete.

   The donor baseline now also has a decoded-output WebM alignment test for a 10-second project whose final audible clip ends before the video: a zero-gain timeline source keeps the audio track present through project end, and the test verifies playback-end alignment plus silence outside the clip. This is short-duration coverage, not proof of 10-minute drift behavior.
2. **Design and implement portable media assets.** Package, restore, relink and test audio assets in the donor. Test at least two tracks, offsets, trims, reload, export, missing-media behavior and package transfer.
3. **Agree the shared project schema.** Define versioning/migrations and preserve fixtures from both repos. This is the bridge between the prototype and the main Studio.
4. **Port camera and rigging in separate changes.** Keep the main timeline and rendering architecture; test editing, playback, undo/redo, import/export and migration.
5. **Build the main Audio workspace/timeline.** Use a single explicit timebase, audio-clock-master playback, timestamped samples, resource limits and no cumulative drift. Acceptance requires audio/video endpoint drift below 20 ms over a controlled 10-minute run, plus short deterministic regression tests. The donor WebM exporter now uses Mediabunny to mux video frames and chunked Opus audio with explicit timestamps on the same project timebase; MediaRecorder remains a compatibility fallback when the browser lacks the required WebCodecs encoders. Its normal-CI 10-second decoded-output test has a 20 ms endpoint threshold, and an opt-in 600-second WebM timeline test is available with `ANIMEFORGE_LONG_SYNC=1`; the test schedules a 190-second clip at 0 seconds and a 404-second clip at the supported 2,000-frame offset (166.667 seconds at 12 fps), checks audible signal through 568 seconds, then checks the silent tail after 580 seconds. The donor's opt-in 600-second timestamped WebM acceptance test passed on Windows on 2026-12-11: audio 600.013 s, video 600.020 s, endpoint drift 7.0 ms, with sampled late audio and silent-tail assertions passing. This verifies endpoint alignment on the tested Windows/Chromium environment, not frame-by-frame drift or Android clock behavior.
6. **Port AI Director as optional assistance.** Keep manual workflows complete without API keys. Generated plans must be validated, previewed, accepted per operation and undoable.
7. **Revisit collaboration only after the core animation and media workflows are reliable.**

## Merge and release controls

- No donor files have been copied into the main repository by this plan.
- Do not merge or force-push the main repository's PRs or branches as part of donor repair.
- Each port should be a focused PR against the agreed current main Studio branch, with file-level notes explaining what was adapted rather than copied.
- Run the main Python and Playwright/browser suites, then manually smoke-test online/offline/local recovery and actual rendering on the target Windows machine.
- Keep the donor branch as a reference until the corresponding capability is accepted in the main app.
- A green donor CI run does not automatically authorize a main-repository merge.

## Current recommendation

The donor has useful capabilities and an actual MP4 path that now passes a browser smoke test. It is worth integrating selectively. **Do not move the entire donor codebase yet.** Portable audio media and the shared schema are the two primary architecture blockers; collaboration and same-page scripting remain deliberately excluded from the first integration wave.
