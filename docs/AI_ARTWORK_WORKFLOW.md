# AI artwork workflow in AnimeForge

This document describes the current, provider-neutral workflow for bringing AI-generated artwork into AnimeForge.

## What the Studio supports

- Transparent PNG and WebP still artwork.
- Naturally sorted image sequences, for example `run-0001.png`, `run-0002.png`, and `run-0010.png`.
- Evenly divided PNG/WebP sprite sheets, with an explicit row/column/frame-count grid.
- Shared raster cels: a frame points to a cel, and a cel points to an artwork asset stored once.
- Held layers when adding blank frames, timeline exposure extension, onion skin, character group transforms, and contact-sheet exports.
- Portable `.animeforge` packages that include artwork bytes and verify them with SHA-256 when saving and opening.

The maximum supported single raster asset is 16 MiB. A project can contain up to 128 MiB of raster files and 80 million total decoded image pixels. Those limits are intended to prevent an otherwise valid project from exhausting memory on smaller computers.

## Recommended AI production sequence

### 1. Lock the character design first

Generate a character model sheet before requesting movement. Include:
- front, side, and three-quarter views;
- neutral standing pose and readable silhouette;
- face, hands, shoes, clothing details, and colour palette;
- consistent proportions and line weight.

Use one approved model sheet as the visual reference for all subsequent poses. Avoid asking an image model to redesign the character independently for every frame.

### 2. Design the environment separately

Create background artwork independently from the character. Split the environment into separate assets or layers where useful:
- background sky, buildings, distant landscape;
- middle-ground trees, walls, vehicles, and props;
- foreground objects and ground shadows.

Import a still background as one PNG/WebP image. It is placed on its own layer and is held across the project's existing frames. The **Hold on new frames** timeline action also keeps it present when you add new blank frames. Lock the layer to avoid accidentally drawing on it.

### 3. Generate poses and animation frames

For a walk or run, establish the important poses first: contact, down/compression, passing, lift, and the opposite contact. Check the character's head height, torso angle, hand positions, foot contact, and silhouette across the cycle.

For a smooth result, use a consistent animation reference and generate an ordered sequence or a sprite sheet with equal-sized cells. Example filenames:

```text
runner-0001.png
runner-0002.png
runner-0003.png
...
runner-0012.png
```

Prefer a consistent source image, character reference, camera angle, canvas size, and lighting across the sequence. Generating every frame from an unrelated prompt is likely to produce character drift.

### 4. Import into the Studio

- For a still background or character design, choose **File → Import Artwork Sequence**, select one PNG/WebP, and the Studio creates one shared cel held across all current frames.
- For animation, choose **File → Import Artwork Sequence**, select the numbered images, and the Studio sorts them naturally and inserts one frame per image.
- For a sprite sheet, choose **File → Import Sprite Sheet**, then enter rows, columns, and optionally the number of frames, for example `4,4,12`.
- Use the X-sheet to inspect exposures. Double-click an empty layer cell to hold the previous drawing on that frame.
- Use the onion-skin controls to compare previous and next drawings. The previous and next exposures use different tints.
- Organise character parts in layer groups. The diamond motion-key control records position, scale, and rotation keys for the selected group; transforms interpolate between keys.
- Use **Export → Frame Contact Sheets** to create PNG inspection pages in a ZIP file.

## Important limitations

The current workflow imports artwork produced by an external image or animation generator. AnimeForge does **not** yet make AI images or in-between frames itself, does not automatically keep an AI character perfectly on-model, and does not have a complete editable bone-based character rig. The walk/run buttons insert IK pose guides, not finished illustrated characters.

Raster cels are shared by reference, while vector strokes remain editable in their existing per-layer format. Character group transforms can move grouped vector/raster layers together, but a full shared-vector-cel editing system and a visual drag-based root-motion path editor remain future work.

Use generated artwork as source material, then inspect every frame, correct inconsistencies, and export a contact sheet before treating the result as finished.

## Run the exact-project compatibility regression

The dedicated browser test is not run automatically unless the exact prior project file is supplied. From PowerShell in the repository, set the path to your copy of `Milo-Morning-Sprint.animeforge`:

```powershell
$env:ANIMEFORGE_COMPAT_PROJECT = "C:\path\to\Milo-Morning-Sprint.animeforge"
bun run test:compat
```

The test imports the old package, verifies its eight frames and original vector stroke counts, plays and pauses it, saves a version-2 package, then reopens the saved file and compares the artwork structure. It deliberately uses the actual project file rather than a reconstructed fixture.
