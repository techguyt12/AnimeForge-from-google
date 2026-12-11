# Google AI Studio donor audit

**Audit date:** 2026-12-10  
**Repository:** `techguyt12/AnimeForge-from-google`  
**Default branch inspected:** `main`  
**Intended destination:** `techguyt12/AnimeForge`  
**Status:** Source review only. No donor code has been copied into the destination repository.

## Executive summary

This repository is a separate TypeScript/Vite/Express Studio prototype. It contains substantial drawing, timeline, audio, rigging, camera, AI Director, export and collaboration work. It is not a drop-in replacement for the main AnimeForge repository, which currently packages its browser Studio inside a Python project and exposes it through the `stickmotion` CLI.

The right integration strategy is to preserve the main repository's Python engine, CLI, project workflow and existing Studio, then port compatible donor capabilities through a defined shared document model and tested browser modules. Replacing the main project wholesale with the donor's Vite/Express app would discard or bypass working Python functionality and existing reliability guardrails.

## Actual donor layout

- `index.html` is the actual Studio entry point and contains most of the UI and application wiring.
- `src/studio/logic.ts`, `rigRenderer.ts`, `modals.ts`, `gifEncoder.ts`, `mp4Exporter.ts` and `storage.ts` provide supporting modules.
- `server.ts` hosts the Express API, Gemini AI Director route and WebSocket collaboration server.
- `src/App.tsx` currently returns an empty `<div>`; `src/main.tsx` mounts that empty React component. The React scaffold is not the actual Studio entry path.
- `package.json` is still named `react-example`.
- The donor README is byte-for-byte identical to the main repository README and therefore describes the Python project rather than this donor's actual Node/Vite/Express architecture.

## Useful donor capabilities found in source

- Expanded drawing tools, fill and magic-wand operations.
- Camera keyframes and a two-bone IK rig model/renderer.
- Multi-track audio timeline UI, waveform peaks, trim/offset/volume/mute controls, microphone recording and basic viseme analysis.
- Gemini AI Director that returns an editable storyboard plan and previews it before applying it to the project.
- GIF, WebM, SVG sequence, sprite-sheet and intended MP4 export paths.
- WebSocket room presence, remote cursors and whole-project snapshot synchronization.
- Browser IndexedDB library for project JSON.

These are source-level findings, not proof that each end-to-end feature works or is production-ready.

## Blocking defects and risks

### 1. MP4 build/export path is inconsistent

- `src/studio/mp4Exporter.ts` imports `mp4-muxer`, but that dependency is absent from both `package.json` and `bun.lock`.
- `mp4-muxer` is now deprecated; its npm maintainers direct users to Mediabunny.
- The caller in `index.html` passes a `project` object, but the exporter expects flattened `width`, `height`, `fps` and `frames` fields.
- The caller supplies audio objects shaped as `{ track, buffer }`, while the exporter expects `buffer`, `offsetFrames`, `trimStartSec`, `trimEndSec` and `volume`.
- The exporter returns an object containing a `blob`, while the caller treats the return value itself as a Blob.

MP4 must be repaired against a maintained muxing library and verified with actual video/audio output, not merely by making the import resolve.

### 2. Audio media is not portable

- Decoded audio is kept in an in-memory `Map<string, AudioBuffer>`.
- The project stores audio metadata (name, duration, sample rate, waveform peaks, visemes, offsets, trims and volume), but not the original audio bytes or a durable asset reference.
- IndexedDB `storage.ts` stores the project JSON and frames, not source audio media.

As a result, reopening a project or loading it in another browser/device cannot reliably restore the original audio for playback or export. The project asset model needs durable media storage, explicit size limits and a missing-media/relink path before audio can be called portable.

### 3. Collaboration server is unsafe for network exposure

- The server binds to `0.0.0.0`.
- WebSocket rooms have no authentication or room authorization.
- The handshake does not validate trusted origins.
- Room snapshots and room state have no proper TTL/size lifecycle; rooms can remain in memory after all clients leave.
- Whole-project snapshots use last-write-wins replacement; there is no conflict-aware merge.
- Incoming payload and room limits are not fully enforced at the server boundary.

WebSocket security guidance recommends explicit Origin validation and authentication/authorization. Collaboration should be local-only by default until secure opt-in access is implemented.

### 4. AI endpoint needs production guardrails

The server-side Gemini key is not hard-coded into browser source, which is good. However, the public route currently lacks user/session authentication, rate limiting and strict validation of the entire generated plan. If hosted beyond localhost, quota abuse and oversized/malformed model output are risks. Keep the model key server-side and validate every returned frame, stroke, point and optional rig/camera field before the plan can reach the editor.

### 5. Script console is not actually sandboxed

The Studio script runner uses `new Function("animeforge", code)` in the page context. That is trusted page code execution, not an isolated sandbox. Settings text must not claim that a sandbox is enabled unless execution is moved into a genuinely isolated context. Until then, the UI must warn users to run trusted scripts only.

### 6. Project format has drifted while retaining version 1

The donor keeps `animeforge.drawing-project` version 1 while adding audio tracks, rig poses, camera state, visemes and additional layer/group properties. The main repository's version-1 project documentation does not define these fields. A deliberate schema/migration contract is required before donor projects are shared with the main Studio; unknown extra fields must not silently disappear on save/export.

### 7. Test and documentation coverage is insufficient

- There are 21 utility-level Node tests in `src/studio/logic.test.ts`.
- No `test` script is declared in `package.json`.
- No donor GitHub Actions workflow or browser end-to-end suite was found.
- Tests do not verify the server routes, AI request validation, collaboration security, audio reload/persistence, MP4 output, or complete UI workflows.
- The README describes the Python-based main project and lists the donor's new capabilities as not implemented.

A repair release needs reproducible install/build, typecheck, unit tests, browser smoke/E2E tests, server tests and updated documentation that distinguishes tested behavior from prototype-only behavior.

## Follow-up: portable audio assets on the parity branch

**Updated:** 2026-12-11  
**Branch under test:** `parity/main-studio-foundation`  
**Status:** Implemented in source and validated by GitHub Actions and a local Windows run on 2026-12-11.

The original in-memory-only audio finding above describes the source inspected for the 2026-12-10 audit. A follow-up change on the isolated parity branch now adds:

- IndexedDB database version 2 with a separate `audioAssets` object store; the existing `projects` store is preserved.
- Stable per-track `assetId` references and source metadata (name, MIME type, byte size, SHA-256).
- Persistence of imported audio files and microphone recordings as Blob assets, with decoded AudioBuffers kept in memory only as a runtime cache.
- Portable `.animeforge` packages containing `animeforge-manifest.json`, `project.json` and available `assets/audio/<asset-id>.<extension>` files.
- Package validation for entry paths, duplicate files, unsupported ZIP compression, file count/size ceilings and CRC; each audio asset is checked against SHA-256 before import and when restored.
- Import of legacy JSON projects, with old audio tracks explicitly reported as missing until the user relinks the source file.
- A safeguard that refuses to overwrite an existing asset ID with different audio bytes.

The acceptance suite adds ZIP-package unit tests and Playwright coverage for portable audio package import in a fresh browser profile, legacy JSON relinking and audio replacement Undo/Redo. CI completed successfully for commit `ecfd916f359fe0912a889891dff311857d97b48f`: 25 unit tests passed, the production build passed, and all 8 Playwright browser/server tests passed. The user also ran that version on Windows: TypeScript, 25 unit tests, production build and 8 browser tests passed, with a clean working tree. This verifies the tested donor paths, not every codec or target device.

### Follow-up: asynchronous import and storage failure safeguards

**Updated:** 2026-12-11  
**Branch:** `parity/main-studio-foundation`

A second reliability pass addresses asynchronous operations that can finish after the user changes projects or tracks:

- Audio import captures its destination project and track before decoding. It checks that identity before and after persistence, and cancels the operation if the destination no longer exists or a newer file import supersedes it.
- If an audio Blob was persisted but the project/track check subsequently fails, the just-created asset is rolled back instead of being left as a newly orphaned record.
- Microphone capture applies the same project/track identity checks. Project switches stop active capture, invalidate pending microphone permission requests, and prevent a late permission response from resetting the controls of a newer recording.
- IndexedDB connections close on version changes. A connection request that fires `blocked` and later succeeds closes that late connection rather than leaking it.
- Synchronous IndexedDB write failures (including quota or structured-clone exceptions) abort the complete multi-asset transaction and are surfaced to the audio import UI.
- Added Playwright regression tests for track-switch races, project-switch races, out-of-order microphone permission responses and quota failures preserving the existing audio track.

The expanded GitHub Actions run completed successfully for code commit `7788058055237c1debc3f09776d45b4da2cf65c0`: TypeScript passed, all 25 unit tests passed, the production build passed, and all 14 Playwright browser/server tests passed. The added coverage verifies: microphone stream cleanup if MediaRecorder construction fails; stale microphone permission responses cannot reset a newer recording; IndexedDB write failure leaves the previous track intact; a file import remains attached to its captured track; a project switch cancels a pending import; audio restores from Project Library; portable package save/import works in a fresh browser profile; legacy JSON audio can be relinked; and audio replacement Undo/Redo restores the correct assets. The user then pulled the complete branch through docs commit `35c6f13` and independently passed `bun install --frozen-lockfile`, `bun run check` (TypeScript, 25/25 unit tests and production build), and `bun run test:e2e` (14/14 browser tests) on Windows. The working tree was clean. The local build emitted a non-blocking Vite native-config warning about `__dirname`; it did not affect build or test results.

Remaining gaps: browser codec coverage is limited to the tested WAV fixture; asset garbage collection/reference counting is not implemented, so old blobs are retained intentionally; collaborative room snapshots do not transfer audio blobs; the quota regression simulates a synchronous IndexedDB write failure and does not reproduce all browser/storage pressure scenarios; multiple-track offset/trim/mute/volume round-trip and longer audio/video sync still need dedicated acceptance tests. A follow-up now caps the retained decoded-audio cache for the entire project at 128 MiB. This is a cache ceiling, not a strict physical peak-memory guarantee: decoding a new track can temporarily allocate its AudioBuffer before the app knows whether it fits. Android device profiling and lower-memory stress tests remain required. This follow-up is donor-only and does not change the primary AnimeForge repository.


### Follow-up: project-wide decoded-audio memory budget

**Updated:** 2026-12-11  
**Branch:** `parity/main-studio-foundation`  
**Code/test commit:** `7095641ccad859cff55340bad65fbc74dd1d9d7a`

The previous per-track limit allowed four tracks to retain up to roughly 384 MiB of decoded samples. The donor now applies a 128 MiB project-wide decoded-audio cache limit:

- New audio imports and microphone recordings are refused before their media Blob is persisted when adding the decoded buffer would exceed the project's cache budget. Existing audio is not replaced by a rejected import.
- When opening an older project whose tracks exceed the budget, the app loads tracks in order until the budget is used and marks remaining tracks as deferred, not missing. Their original Blobs stay in IndexedDB.
- Clicking a deferred track prioritizes it during rehydration; another track may then become deferred. Removing a track triggers a rehydration attempt so a previously deferred track may load.
- The UI distinguishes missing media from media deferred by the memory budget.

GitHub Actions passed for the memory-budget follow-up: TypeScript, 25/25 unit tests, production build, and 16/16 Playwright browser/server tests. The two new browser tests verify import rejection without replacing existing media and deferred-track prioritization when restoring an older project.

**Validation still required:** the user's Windows run covers the previous 14-test commit, not this newer memory-budget commit. Run the updated 16-test branch on Windows, then test on the lowest supported Android device. The 128 MiB value bounds retained AudioBuffers, but a single decode may temporarily allocate up to the 96 MiB per-track limit on top of the existing cache; it is not a hard browser-process memory ceiling.

### Follow-up: shared multi-track timing and playback/export consistency

**Updated:** 2026-12-11  
**Branch:** `parity/main-studio-foundation`  
**Code/test commit:** `f0f329505809a3f655e19bb203d9596bca33ae65`

A multi-track correctness pass now uses one pure scheduling helper, `buildAudioPlaybackSchedule`, to intersect each clip with the requested timeline range and translate the resulting segment into a source-buffer offset. The helper is used by live playback and both WebM and MP4 audio export paths.

Verified behavior added in this pass:

- Positive and negative track offsets are resolved against trim start/end boundaries, including playback that begins partway through a clip.
- Muted and zero-volume tracks are excluded from the mix; each audible track retains its own volume. Master volume is applied consistently to live playback, WebM and MP4.
- Scrub preview no longer starts a sample at the exact trim end or plays past the track's trim end.
- Loop playback reschedules the audible track slices when the animation wraps, rather than allowing audio to continue along the unlooped project timeline.
- WebM audio sources are started after MediaRecorder begins capture to avoid dropping initial samples as recorder pre-roll.
- MP4 offline mixing avoids allocating an OfflineAudioContext when no audio segments will be mixed.

A new browser regression imports three audio tracks, stores independent offset, trim, volume and mute settings, saves and reopens the portable project, and checks that both audible tracks receive the expected source offsets, durations and gains. It also verifies that the muted third track is excluded and audio scheduling restarts after a loop boundary.

GitHub Actions passed for commit `f0f329505809a3f655e19bb203d9596bca33ae65`: TypeScript passed, all 27 unit tests passed, the production build passed, and all 17 Playwright browser/server tests passed.

A follow-up browser acceptance test now validates actual WebM audio output rather than only its schedule: it exports a three-track project with separate positive/negative offsets, trims, two different track volumes, a muted third track and a 50% master volume; decodes the downloaded WebM audio with Web Audio; and measures RMS windows to confirm the earlier clip is audible, the later louder clip has the expected higher level, and audio is silent after the clips end. GitHub Actions passed for test commit `36ca20f6950af9ee8ddb4cb3d68a3baef320af16`: TypeScript passed, all 27 unit tests passed, the production build passed, and all 18 Playwright browser/server tests passed.

**Still not verified:** this environment does not expose the AAC WebCodecs encoder, so the corresponding multi-track MP4 audio decode test is skipped; only the existing MP4 container smoke test runs here. Multi-track WebM has decoded-output coverage, but MP4 mixed-audio output still needs validation on an AAC-capable browser/device. Long-duration audio/video drift has not been measured; browser/device codec behavior and low-memory Android performance remain unverified. The previously documented 128 MiB retained decoded-audio cache limit is not a strict peak-memory ceiling.

## Integration constraints

1. Do not replace the main repository's Python project, CLI, renderer or server with the donor's Express application.
2. Establish one shared project schema and explicit migrations. Current donor v1 extensions are not yet a reliable interchange contract with the main Studio.
3. Port and verify selected modules/features into the main Studio in controlled slices.
4. Preserve existing main-repository tests, sample projects, import/export, local recovery and timeline workflows.
5. Keep AI optional, manual editing usable without API keys, and all generated edits reviewable/undoable.
6. Do not claim audio portability, secure collaboration, MP4 export or sandboxed scripting until their acceptance tests pass.

## Required repair acceptance gates

- Clean dependency install and production build on CI.
- TypeScript typecheck and all utility tests pass.
- Browser smoke tests cover studio boot, project create/save/import/export, drawing, timeline, playback and recovery.
- MP4 export produces a valid decodable MP4; audio timing/trim/offset and no-audio fallback are covered.
- Audio survives save, close/reload, library reopen and export; missing media is detected and can be relinked.
- Local server binds to loopback by default. Remote collaboration is disabled unless explicitly configured and authenticated. Invalid origins/tokens, oversized messages and expired rooms are rejected.
- AI output is strictly validated before preview/application; rate limits and cost/network state are visible.
- Script-console warning truthfully describes same-page trusted code execution, or a real sandbox is implemented.
- Main repository can import the donor's agreed schema version without loss of its own existing project data.

## Source references

- `index.html`: Studio UI, project model, audio runtime, project validation, MP4 caller and script console.
- `server.ts`: Gemini API and WebSocket server.
- `src/studio/mp4Exporter.ts`: intended MP4 muxing implementation.
- `src/studio/logic.ts` and `logic.test.ts`: pure helpers and current unit coverage.
- `src/studio/storage.ts`: IndexedDB project library.
- `package.json`, `bun.lock`, `README.md`: build/dependency/documentation metadata.


## Follow-up WebM duration acceptance (2026-12-11)

The long-export regression exposed a WebM container-duration gap: when the final audible clip ended before the project video, the MediaStreamDestination audio track stopped at the clip's end. The decoded audio stream therefore ended early even though the video continued. The WebM exporter now connects a zero-gain oscillator to the destination and schedules it from recorder start through the full project duration. This pads the audio track with silence; it does not extend, repeat or alter audible source clips.

The browser acceptance test uses a 10-second project with an audio clip offset by one second and trimmed to eight seconds. It decodes the exported WebM and verifies that audio duration exceeds 9.5 seconds, audio and video playback-end durations differ by less than 0.35 seconds, the pre-offset section is silent, the clip is audible, and the post-trim section is silent. Since Chromium can expose an infinite metadata duration for MediaRecorder WebM, the test measures the video's actual playback end instead of trusting video.duration.

GitHub Actions passed for commit 1bc92babbd6c50125a94d9829893836df5267701: TypeScript passed, all 27 unit tests passed, the production build passed, and 19 Playwright browser/server tests passed with one AAC-capability test skipped. The skip is expected on this CI runner because AAC WebCodecs encoding is unavailable.

This verifies a short 10-second WebM A/V alignment case. It does not establish long-duration drift bounds, AAC MP4 audio output, Android behavior or low-memory device performance.

This audit is a source review, not an executed test report. No feature is marked verified end-to-end until CI and browser tests pass.


### Windows verification — user-run acceptance

The user ran the final donor branch head `f2328c464be0ed10ec10135a725144e1beb74f01` locally on Windows using Bun and Playwright. Dependency installation, TypeScript, all 27 unit tests, production build, and all 20 browser/server tests passed. Unlike the Linux CI runner, this Windows browser exposed AAC WebCodecs support: the AAC-capable multi-track MP4 export-and-decode test executed and passed rather than being skipped. The long WebM timeline alignment test and the multi-track WebM decode test also passed. This is direct Windows browser evidence for AAC MP4 and WebM output, not yet Android/device evidence.


## Sustained WebM A/V synchronization gate (2026-12-11)

For exports with audio, WebM video-frame pacing now follows `AudioContext.currentTime` as the master clock rather than relying on a separate `performance.now()` schedule. The ten-minute Windows run measured 26 ms of video-short endpoint drift with a 25 ms final-frame lead (improved from 32 ms with a 50 ms lead). WebM export prefers zero-rate canvas capture with explicit `requestFrame()` calls. For audio-backed exports, each target AudioContext time is mapped to the browser performance clock using `AudioContext.getOutputTimestamp()` when it returns a finite, nonzero timestamp pair; an uninitialized zero pair and older engines fall back to polling `currentTime`. This keeps capture requests in the same clock domain used by canvas video timestamps and refreshes the mapping for every frame. The final audio-backed frame is requested 25 ms before the project endpoint to leave time for the browser to deliver the capture request. The short Chromium regression previously failed twice at 31.98 ms and 34.02 ms endpoint drift, and the Windows ten-minute run measured 26 ms before this clock-mapping change. The new scheduler must pass both the normal CI regression and the ten-minute Windows acceptance test before the 20 ms gate can be claimed. The previous duplicate end-frame plus two-frame wait was removed because it extended the video tail beyond the project timeline. The decoded 10-second acceptance test requires audio/video playback-end drift below 20 ms. GitHub Actions passed this strict test on commit `00195fc99dbdb6ab0a5ae217eeba96ecddc8fd88`.

An opt-in, real-time ten-minute browser acceptance test is available with `ANIMEFORGE_LONG_SYNC=1`. It captures a 600-second project at 12 fps, decodes the exported WebM audio, plays the video through to its actual endpoint at accelerated playback, and requires less than 20 ms difference between the decoded audio and video endpoints. The fixture uses a 190-second mono source at 0 seconds and a 404-second mono source at the maximum supported 2,000-frame offset (166.667 seconds at 12 fps). This keeps each decoded source below the 96 MiB per-track ceiling and the pair below the 128 MiB project budget, while providing audible signal through 570.667 seconds. A zero-gain oscillator keeps the encoded audio track present for the full 600 seconds. The test checks audible signal at 2, 200, 400 and 568 seconds, then verifies silence after 580 seconds while the audio track continues to project end.

The ten-minute test is deliberately opt-in and is not executed by normal CI because it records for ten real minutes and uses materially more browser memory than the short regression. It has not yet been run on the user's Windows device. The passing short test establishes endpoint alignment over 10 seconds; it does not substitute for the ten-minute device result.
