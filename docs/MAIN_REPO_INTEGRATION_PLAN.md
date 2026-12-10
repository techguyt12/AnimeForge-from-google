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

### 1. Portable audio assets

The donor keeps decoded `AudioBuffer` objects in a page-memory `Map`. Project JSON currently stores audio-track metadata, waveform peaks and viseme information, but not the original audio bytes or a durable asset reference. Reopening a project can therefore restore the track strip without restoring the sound.

Before integration, audio media must have a real project asset lifecycle:

- Each audio clip refers to a stable asset ID, media type, byte size, source name and content hash.
- Project saves preserve their original media, rather than serializing only decoded waveform metadata.
- A portable project package contains a manifest/project document plus audio asset files.
- Local recovery and the Project Library preserve or reference the same media assets without duplicating large base64 strings into every undo snapshot.
- Missing or corrupt media is reported clearly and can be relinked by the user.
- Import/export enforces file count and byte limits and cleans up temporary decode/encode resources.
- Multiple audio tracks, trim, offset, volume, mute and timeline position survive save, close, reopen and package transfer.

Preferred package contract to design: a versioned `.animeforge` archive with one project manifest and an `assets/audio/<asset-id>.<extension>` directory. Keep a legacy JSON importer, but do not silently claim its audio is present when no media asset exists.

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
2. **Design and implement portable media assets.** Package, restore, relink and test audio assets in the donor. Test at least two tracks, offsets, trims, reload, export, missing-media behavior and package transfer.
3. **Agree the shared project schema.** Define versioning/migrations and preserve fixtures from both repos. This is the bridge between the prototype and the main Studio.
4. **Port camera and rigging in separate changes.** Keep the main timeline and rendering architecture; test editing, playback, undo/redo, import/export and migration.
5. **Build the main Audio workspace/timeline.** Use a single explicit timebase, audio-clock-master playback, timestamped samples, resource limits and no cumulative drift. Proposed product acceptance should include audio/video sync within 20 ms over a controlled 10-minute test, plus shorter deterministic regression tests.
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
