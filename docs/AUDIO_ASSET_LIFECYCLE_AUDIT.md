# Audio asset lifecycle audit

## Purpose

This change adds a **read-only** inventory for audio stored in the browser's
IndexedDB database. It does not delete, rewrite, compact, or migrate audio
records.

Audio records are keyed globally by `assetId`; projects store references to
those IDs. A track removed from the active timeline can still be required by
undo/redo, another saved project, or the local recovery draft. Deleting an
asset when a track is removed would therefore be unsafe.

## Roots inspected

The diagnostic reads:

- The active Studio project and its legacy single-audio field.
- The active tab's undo and redo snapshots.
- Every complete project record in the IndexedDB project library.
- The current local recovery envelope, including older raw-project backups.
- Any explicit pending-import IDs supplied to the pure inventory helper.

It reports valid stored audio records referenced by those roots, records not
referenced by the roots that were scanned, invalid stored records, references
whose stored media is missing, and sources that could not be inspected.

## Run the diagnostic

Open the Studio in the browser, open Developer Tools → Console, and run:

```js
await window.__ANIMEFORGE_AUDIO_ASSET_AUDIT__()
```

The returned object is also printed in the console. The operation opens
IndexedDB read-only and closes its connection after the scan.

## Why cleanup remains disabled

A single tab cannot establish that an asset is globally unreferenced. Another
open Studio tab can hold an unsaved project or undo/redo state, and an import
can briefly persist media before attaching it to its target project. Browser
storage failures or damaged recovery/history data can also make the inventory
incomplete.

For those reasons, `cleanupSafe` is always `false`. The
`notReferencedByScannedRoots` list is a diagnostic lead only; it is **not** a
deletion list.

## Requirements before automatic cleanup

A future cleanup implementation must first coordinate all tabs (for example,
through a reliable cross-tab lease/heartbeat with expiry), protect active and
pending imports, account for recovery and project-library changes atomically,
and use a delayed two-phase process. The first phase should only mark
candidates; a later scan should revalidate every root and asset checksum before
any deletion. The app should keep backups and expose a recovery path. Until
those controls and dedicated browser-storage tests exist, retaining stale
audio is safer than risking project data loss.
