import { expect, test, type Page } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import WebSocket from "ws";

function readStoredZipEntries(bytes: Buffer): Map<string, Buffer> {
  let endOffset = -1;
  for (let offset = bytes.length - 22; offset >= Math.max(0, bytes.length - 22 - 0xffff); offset--) {
    if (bytes.readUInt32LE(offset) === 0x06054b50) {
      endOffset = offset;
      break;
    }
  }
  if (endOffset < 0) throw new Error("ZIP end-of-central-directory record not found.");
  const count = bytes.readUInt16LE(endOffset + 10);
  let cursor = bytes.readUInt32LE(endOffset + 16);
  const entries = new Map<string, Buffer>();
  for (let index = 0; index < count; index++) {
    if (bytes.readUInt32LE(cursor) !== 0x02014b50) throw new Error("Invalid ZIP central directory.");
    const method = bytes.readUInt16LE(cursor + 10);
    const compressedSize = bytes.readUInt32LE(cursor + 20);
    const size = bytes.readUInt32LE(cursor + 24);
    const nameLength = bytes.readUInt16LE(cursor + 28);
    const extraLength = bytes.readUInt16LE(cursor + 30);
    const commentLength = bytes.readUInt16LE(cursor + 32);
    const localOffset = bytes.readUInt32LE(cursor + 42);
    const name = bytes.toString("utf8", cursor + 46, cursor + 46 + nameLength);
    if (method !== 0 || compressedSize !== size) throw new Error("Test helper only reads stored ZIP entries.");
    const localNameLength = bytes.readUInt16LE(localOffset + 26);
    const localExtraLength = bytes.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    entries.set(name, bytes.subarray(dataStart, dataStart + size));
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function createTestWav(frequency = 440, durationSec = 0.3, sampleRate = 22_050): Buffer {
  const sampleCount = Math.max(1, Math.floor(sampleRate * durationSec));
  const pcmBytes = sampleCount * 2;
  const wav = Buffer.alloc(44 + pcmBytes);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + pcmBytes, 4);
  wav.write("WAVE", 8);
  wav.write("fmt ", 12);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(pcmBytes, 40);
  for (let i = 0; i < sampleCount; i++) {
    const sample = Math.round(Math.sin((2 * Math.PI * frequency * i) / sampleRate) * 12_000);
    wav.writeInt16LE(sample, 44 + i * 2);
  }
  return wav;
}

async function supportsTimestampedWebM(page: Page): Promise<boolean> {
  return page.evaluate(async () => {
    if (typeof VideoEncoder === "undefined" || typeof AudioEncoder === "undefined") return false;

    let videoSupported = false;
    for (const codec of ["vp09.00.10.08", "vp8"]) {
      try {
        const result = await VideoEncoder.isConfigSupported({
          codec,
          width: 960,
          height: 540,
          bitrate: 5_000_000,
          framerate: 12,
          latencyMode: "quality",
        });
        if (result.supported) {
          videoSupported = true;
          break;
        }
      } catch {
        // Try the next video codec supported by the timestamped exporter.
      }
    }
    if (!videoSupported) return false;

    try {
      const audio = await AudioEncoder.isConfigSupported({
        codec: "opus",
        sampleRate: 48_000,
        numberOfChannels: 2,
        bitrate: 128_000,
      });
      return audio.supported === true;
    } catch {
      return false;
    }
  });
}

async function deferNextAudioDecode(page: Page) {
  await page.evaluate(() => {
    const gate = { started: false, resume: null as (() => void) | null };
    const original = AudioContext.prototype.decodeAudioData;
    (window as unknown as { __audioDecodeGate: typeof gate }).__audioDecodeGate = gate;
    Object.defineProperty(AudioContext.prototype, "decodeAudioData", {
      configurable: true,
      value: function(this: AudioContext, data: ArrayBuffer) {
        gate.started = true;
        return new Promise<AudioBuffer>((resolve, reject) => {
          gate.resume = () => {
            try {
              Promise.resolve(original.call(this, data)).then(resolve, reject);
            } catch (error) {
              reject(error);
            }
          };
        });
      },
    });
  });
}

async function resumeDeferredAudioDecode(page: Page) {
  await page.evaluate(() => {
    const gate = (window as unknown as { __audioDecodeGate: { resume: (() => void) | null } }).__audioDecodeGate;
    gate.resume?.();
    gate.resume = null;
  });
}

async function installFakeAudioMemoryDecoder(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as { __audioDecodedBytesQueue: number[] }).__audioDecodedBytesQueue = [];
    const original = AudioContext.prototype.decodeAudioData;
    Object.defineProperty(AudioContext.prototype, "decodeAudioData", {
      configurable: true,
      value: function(this: AudioContext, data: ArrayBuffer) {
        const queue = (window as unknown as { __audioDecodedBytesQueue: number[] }).__audioDecodedBytesQueue;
        const bytes = queue.shift();
        if (bytes === undefined) return original.call(this, data);
        const length = bytes / (2 * Float32Array.BYTES_PER_ELEMENT);
        return Promise.resolve({
          length,
          numberOfChannels: 2,
          sampleRate: 44_100,
          duration: 1,
          getChannelData: () => new Float32Array([0.1, 0.1]),
        } as unknown as AudioBuffer);
      },
    });
  });
}


test("Project Library saves and reopens the complete project record", async ({ page }) => {
  await page.goto("/?autostart=1");
  await expect(page.locator("#stageCanvas")).toBeVisible();

  await page.locator("#projectName").fill("Library boundary round trip");
  await page.locator("#fileMenuBtn").click();
  await page.locator("#libraryBtn").click();

  const libraryDialog = page.locator("#libraryModal");
  await expect(libraryDialog).toBeVisible();
  await libraryDialog.getByRole("button", { name: "Save Current Project" }).click();
  await expect(libraryDialog.locator("strong", { hasText: "Library boundary round trip" })).toBeVisible();

  await page.locator("#projectName").fill("Temporary unsaved name");
  const openSavedProject = libraryDialog.getByRole("button", { name: "Open" });
  await openSavedProject.click();
  await expect(page.locator("#confirmModal")).toHaveClass(/open/);
  await expect(page.locator("#modalText")).toContainText("unsaved edits");
  await page.locator("#modalCancel").click();
  await expect(page.locator("#projectName")).toHaveValue("Temporary unsaved name");
  await expect(libraryDialog).toHaveClass(/open/);

  await openSavedProject.click();
  await expect(page.locator("#confirmModal")).toHaveClass(/open/);
  await page.locator("#modalConfirm").click();
  await expect(page.locator("#projectName")).toHaveValue("Library boundary round trip");
  await expect(libraryDialog).not.toHaveClass(/open/);
});

test("unreadable local recovery backups are kept unless the user deletes them", async ({ page }) => {
  const invalidBackup = "{not-json";
  await page.addInitScript((raw) => {
    localStorage.setItem("animeforge.drawing-project.recovery.v1", raw);
  }, invalidBackup);

  await page.goto("/");
  await expect(page.locator("#confirmModal")).toHaveClass(/open/);
  await expect(page.locator("#modalTitle")).toHaveText("Local recovery backup could not be opened");
  await expect(page.locator("#modalText")).toContainText("has NOT been deleted");
  await expect(page.locator("#modalCancel")).toHaveText("Keep backup");
  await page.locator("#modalCancel").click();

  const retained = await page.evaluate(() =>
    localStorage.getItem("animeforge.drawing-project.recovery.v1")
  );
  expect(retained).toBe(invalidBackup);

  await page.reload();
  await expect(page.locator("#confirmModal")).toHaveClass(/open/);
  await page.locator("#modalConfirm").click();
  const removed = await page.evaluate(() =>
    localStorage.getItem("animeforge.drawing-project.recovery.v1")
  );
  expect(removed).toBeNull();
});


test("Studio presents a labelled primary rail and compact Stage controls", async ({ page }) => {
  await page.goto("/?autostart=1");

  await expect(page.locator('.toolbar [data-tool="pencil"] .tool-label')).toHaveText("Brush");
  await expect(page.locator('.toolbar [data-tool="pencil"] svg.ico-solid')).toBeVisible();
  await expect(page.locator('.toolbar [data-tool="eraser"] .tool-label')).toHaveText("Eraser");
  await expect(page.locator('#shapeToolGroup summary .tool-label')).toHaveText("Shapes");
  await expect(page.locator("#contextBar")).toBeHidden();
  await expect(page.locator("#inspector")).toBeVisible();
  await expect(page.locator("#settingsHubMenuBtn")).toBeVisible();
  await expect(page.locator("#afStudioHomeBtn")).toBeVisible();

  await page.locator("#stageViewBtn").click();
  await expect(page.locator("#stageViewGroup #toggleXSheetBtn")).toBeVisible();
  await expect(page.locator("#stageViewGroup .onion-split")).toBeVisible();
  await expect(page.locator("#stageViewGroup #rotateAngleBtn")).toBeVisible();
});


test("Pan tool moves the document view camera without changing artwork and Fit Page recentres it", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?autostart=1");

  await page.locator('.toolbar [data-tool="pan"]').click();

  // Tool selection can change contextual Inspector content; take the camera baseline afterwards.
  const before = await page.locator("#canvasWrap").boundingBox();
  expect(before).not.toBeNull();
  const projectBefore = await page.evaluate(() => {
    const api = (window as unknown as { animeforge: { getProject: () => { canvas: unknown; frames: Array<{ duration: number; layers: Array<{ id: string; strokes: unknown[] }> }> } } }).animeforge;
    const project = api.getProject();
    return JSON.stringify({
      canvas: project.canvas,
      frames: project.frames.map(frame => ({
        duration: frame.duration,
        layers: frame.layers.map(layer => ({ id: layer.id, strokes: layer.strokes })),
      })),
    });
  });

  const startX = before!.x + before!.width / 2;
  const startY = before!.y + before!.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 72, startY + 46, { steps: 5 });
  await page.mouse.up();

  const moved = await page.locator("#canvasWrap").boundingBox();
  expect(moved).not.toBeNull();
  expect(moved!.x).toBeGreaterThan(before!.x + 66);
  expect(moved!.x).toBeLessThan(before!.x + 78);
  expect(moved!.y).toBeGreaterThan(before!.y + 40);
  expect(moved!.y).toBeLessThan(before!.y + 52);

  const projectAfterPan = await page.evaluate(() => {
    const api = (window as unknown as { animeforge: { getProject: () => { canvas: unknown; frames: Array<{ duration: number; layers: Array<{ id: string; strokes: unknown[] }> }> } } }).animeforge;
    const project = api.getProject();
    return JSON.stringify({
      canvas: project.canvas,
      frames: project.frames.map(frame => ({
        duration: frame.duration,
        layers: frame.layers.map(layer => ({ id: layer.id, strokes: layer.strokes })),
      })),
    });
  });
  expect(projectAfterPan).toBe(projectBefore);

  await page.locator("#zoomFitBtn").click();
  const fitted = await page.locator("#canvasWrap").boundingBox();
  expect(fitted).not.toBeNull();
  expect(Math.abs(fitted!.x - before!.x)).toBeLessThanOrEqual(6);
  expect(Math.abs(fitted!.y - before!.y)).toBeLessThanOrEqual(6);
});

test("Studio boots without page errors and exposes its primary workspace", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.goto("/?autostart=1");
  await expect(page.locator("#stageCanvas")).toBeVisible();
  await expect(page.locator("#projectName")).toBeVisible();
  await expect(page.locator("#saveProjectBtn")).toBeVisible();
  await expect(page.locator("#exportMenuBtn")).toBeVisible();
  const studioLogo = page.locator(".brand-logo");
  await expect(studioLogo).toBeHidden();
  await expect(page.locator("#afStudioHomeBtn")).toBeVisible();

  await page.locator("#afStudioHomeBtn").click();
  const homeLogo = page.locator(".af-nav-brand img");
  await expect(homeLogo).toBeVisible();
  expect(await homeLogo.evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await expect(page.locator(".af-nav-brand-title")).toContainText("AnimeForge");
  await expect(page.locator(".af-nav-brand-sub")).toContainText("2D Animation Studio");

  await page.locator(".af-nav-open-studio").click();
  await expect(page.locator("#stageCanvas")).toBeVisible();
  await expect(studioLogo).toBeHidden();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator("#stageCanvas")).toBeVisible();
  await expect(studioLogo).toBeHidden();

  expect(pageErrors).toEqual([]);
});

test("sample project can be saved and imported without losing its frames", async ({ page }) => {
  await page.goto("/?autostart=1");

  await page.locator("#fileMenuBtn").click();
  await page.locator("#sampleProjectBtn").click();
  await expect(page.locator("#currentFrameLabel")).toHaveText("1 / 8");

  const downloadPromise = page.waitForEvent("download");
  await page.locator("#saveProjectBtn").click();
  const download = await downloadPromise;

  expect(download.suggestedFilename()).toMatch(/\.animeforge$/);
  const filePath = await download.path();
  expect(filePath).not.toBeNull();

  const raw = await readFile(filePath!);
  const entries = readStoredZipEntries(raw);
  const manifest = JSON.parse(entries.get("animeforge-manifest.json")!.toString("utf8"));
  const project = JSON.parse(entries.get("project.json")!.toString("utf8"));
  expect(manifest.format).toBe("animeforge.project-package");
  expect(manifest.version).toBe(2);
  expect(manifest.artworkAssets).toEqual([]);
  expect(project.schema).toBe("animeforge.drawing-project");
  expect(project.schema_version).toBe(2);
  expect(project.rasterAssets).toEqual([]);
  expect(project.rasterCels).toEqual([]);
  expect(project.frames).toHaveLength(8);

  await page.locator("#fileMenuBtn").click();
  await page.locator("#openProjectBtn").click();
  await page.locator("#openProjectInput").setInputFiles(filePath!);
  await expect(page.locator("#currentFrameLabel")).toHaveText("1 / 8");
});

test("legacy Milo Morning Sprint project imports, plays, saves and reopens with all artwork intact", async ({ page }) => {
  const compatibilityProjectPath = process.env.ANIMEFORGE_COMPAT_PROJECT;
  test.skip(!compatibilityProjectPath, "Set ANIMEFORGE_COMPAT_PROJECT to the exact Milo-Morning-Sprint.animeforge file to run this compatibility gate.");

  await page.goto("/?autostart=1");
  const input = page.locator("#openProjectInput");
  await input.setInputFiles(compatibilityProjectPath!);

  await expect(page.locator("#currentFrameLabel")).toHaveText("1 / 8");
  const originalState = await page.evaluate(() => {
    const project = (window as any).animeforge.getProject();
    return {
      schemaVersion: project.schema_version,
      frames: project.frames.length,
      layerIds: project.frames[0].layers.map((layer: any) => layer.id),
      strokeCounts: project.frames.map((frame: any) => frame.layers.map((layer: any) => layer.strokes.length)),
      strokePointCounts: project.frames.map((frame: any) => frame.layers.map((layer: any) => layer.strokes.reduce((sum: number, stroke: any) => sum + (stroke.points?.length || 0), 0))),
    };
  });
  expect(originalState.schemaVersion).toBe(2);
  expect(originalState.frames).toBe(8);
  expect(originalState.layerIds).toHaveLength(7);

  await page.locator("#playBtn").click();
  await expect.poll(async () => page.locator("#currentFrameLabel").innerText(), { timeout: 5_000 }).not.toBe("1 / 8");
  await page.locator("#playBtn").click();
  await expect(page.locator("#playBtn")).toContainText("Play");

  const downloadPromise = page.waitForEvent("download");
  await page.locator("#saveProjectBtn").click();
  const download = await downloadPromise;
  expect(download.suggestedFilename().endsWith(".animeforge")).toBe(true);
  const savedPath = await download.path();
  expect(savedPath).not.toBeNull();

  const savedEntries = readStoredZipEntries(await readFile(savedPath!));
  const manifest = JSON.parse(savedEntries.get("animeforge-manifest.json")!.toString("utf8"));
  const savedProject = JSON.parse(savedEntries.get("project.json")!.toString("utf8"));
  expect(manifest.version).toBe(2);
  expect(manifest.artworkAssets).toEqual([]);
  expect(savedProject.schema_version).toBe(2);
  expect(savedProject.frames).toHaveLength(8);
  expect(savedProject.frames.map((frame: any) => frame.layers.map((layer: any) => layer.strokes.length))).toEqual(originalState.strokeCounts);
  expect(savedProject.frames.map((frame: any) => frame.layers.map((layer: any) => layer.strokes.reduce((sum: number, stroke: any) => sum + (stroke.points?.length || 0), 0)))).toEqual(originalState.strokePointCounts);

  await page.locator("#fileMenuBtn").click();
  await page.locator("#openProjectBtn").click();
  await input.setInputFiles(savedPath!);
  await expect(page.locator("#currentFrameLabel")).toHaveText("1 / 8");
  const reopenedState = await page.evaluate(() => {
    const project = (window as any).animeforge.getProject();
    return {
      schemaVersion: project.schema_version,
      frames: project.frames.length,
      layerIds: project.frames[0].layers.map((layer: any) => layer.id),
      strokeCounts: project.frames.map((frame: any) => frame.layers.map((layer: any) => layer.strokes.length)),
    };
  });
  expect(reopenedState.schemaVersion).toBe(2);
  expect(reopenedState.frames).toBe(8);
  expect(reopenedState.layerIds).toEqual(originalState.layerIds);
  expect(reopenedState.strokeCounts).toEqual(originalState.strokeCounts);
});

test("transparent PNG artwork is shared, held, saved and restored from a portable project", async ({ page }, testInfo) => {
  await page.goto("/?autostart=1");
  await page.locator("#addFrameBtn").click();
  await page.locator("#addFrameBtn").click();
  await expect(page.locator("#currentFrameLabel")).toHaveText("3 / 3");

  const pngBase64 = "iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAAFUlEQVR42mO8o6HxnwEJMDGgAcICAI8gAjNpijgmAAAAAElFTkSuQmCC";
  const pngPath = testInfo.outputPath("tiny-raster-artwork.png");
  await writeFile(pngPath, Buffer.from(pngBase64, "base64"));

  await page.locator("#fileMenuBtn").click();
  await page.locator("#importArtworkBtn").click();
  await page.locator("#importArtworkInput").setInputFiles(pngPath);

  await expect.poll(async () => page.evaluate(() => (window as any).animeforge.getProject().rasterAssets?.length || 0)).toBe(1);
  await page.locator("#addFrameBtn").click();
  await expect(page.locator("#currentFrameLabel")).toHaveText("4 / 4");
  const beforeSave = await page.evaluate(() => {
    const project = (window as any).animeforge.getProject();
    const layers = project.frames.map((frame: any) => frame.layers.find((layer: any) => layer.name === "Imported Artwork"));
    return {
      frameCount: project.frames.length,
      assetCount: project.rasterAssets.length,
      celCount: project.rasterCels.length,
      allFramesShareOneCel: layers.every((layer: any) => layer?.rasterCelId === layers[0]?.rasterCelId),
      layerHeldOnNewFrames: layers[0]?.holdOnBlankFrame,
      assetSize: project.rasterAssets[0]?.size,
      assetWidth: project.rasterAssets[0]?.width,
      assetHeight: project.rasterAssets[0]?.height,
    };
  });
  expect(beforeSave).toEqual({
    frameCount: 4,
    assetCount: 1,
    celCount: 1,
    allFramesShareOneCel: true,
    layerHeldOnNewFrames: true,
    assetSize: 78,
    assetWidth: 4,
    assetHeight: 4,
  });

  const downloadPromise = page.waitForEvent("download");
  await page.locator("#saveProjectBtn").click();
  const download = await downloadPromise;
  const savedPath = await download.path();
  expect(savedPath).not.toBeNull();

  const entries = readStoredZipEntries(await readFile(savedPath!));
  const manifest = JSON.parse(entries.get("animeforge-manifest.json")!.toString("utf8"));
  const savedProject = JSON.parse(entries.get("project.json")!.toString("utf8"));
  expect(manifest.version).toBe(2);
  expect(manifest.artworkAssets).toHaveLength(1);
  expect(savedProject.rasterAssets).toHaveLength(1);
  expect(savedProject.rasterCels).toHaveLength(1);
  const artworkPath = manifest.artworkAssets[0].path;
  expect(artworkPath).toBe("assets/artwork/" + savedProject.rasterAssets[0].id + ".png");
  expect(entries.get(artworkPath)).toEqual(Buffer.from(pngBase64, "base64"));

  await page.locator("#fileMenuBtn").click();
  await page.locator("#openProjectBtn").click();
  await page.locator("#openProjectInput").setInputFiles(savedPath!);
  await expect(page.locator("#currentFrameLabel")).toHaveText("1 / 4");
  const afterOpen = await page.evaluate(() => {
    const project = (window as any).animeforge.getProject();
    const layers = project.frames.map((frame: any) => frame.layers.find((layer: any) => layer.name === "Imported Artwork"));
    return {
      frames: project.frames.length,
      assets: project.rasterAssets.length,
      cels: project.rasterCels.length,
      sharedCel: layers.every((layer: any) => layer?.rasterCelId === layers[0]?.rasterCelId),
      hold: layers[0]?.holdOnBlankFrame,
    };
  });
  expect(afterOpen).toEqual({
    frames: 4,
    assets: 1,
    cels: 1,
    sharedCel: true,
    hold: true,
  });
});

test("opening a project file confirms before replacing unsaved edits", async ({ page }, testInfo) => {
  await page.goto("/?autostart=1");
  await page.locator("#projectName").fill("Unsaved current animation");

  const incomingProject = await page.evaluate(() => {
    const project = structuredClone((window as any).animeforge.getProject());
    project.project_id = "file-import-replacement";
    project.name = "Imported replacement animation";
    project.updated_at = new Date().toISOString();
    return JSON.stringify(project);
  });
  const projectPath = testInfo.outputPath("replacement-project.json");
  await writeFile(projectPath, incomingProject);

  const input = page.locator("#openProjectInput");
  await input.setInputFiles(projectPath);
  await expect(page.locator("#confirmModal")).toHaveClass(/open/);
  await expect(page.locator("#modalText")).toContainText("Unsaved current animation");
  await expect(page.locator("#modalText")).toContainText("replace the browser recovery draft");
  await page.locator("#modalCancel").click();
  await expect(page.locator("#projectName")).toHaveValue("Unsaved current animation");

  await input.setInputFiles(projectPath);
  await expect(page.locator("#confirmModal")).toHaveClass(/open/);
  await page.locator("#modalConfirm").click();
  await expect(page.locator("#projectName")).toHaveValue("Imported replacement animation");
});

test("WebM export falls back to MediaRecorder when WebCodecs encoders are unavailable", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "VideoEncoder", { configurable: true, value: undefined });
    Object.defineProperty(window, "AudioEncoder", { configurable: true, value: undefined });
  });
  await page.goto("/?autostart=1");

  const recorderSupported = await page.evaluate(() => {
    if (typeof MediaRecorder === "undefined" || !HTMLCanvasElement.prototype.captureStream) return false;
    return MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
      || MediaRecorder.isTypeSupported("video/webm");
  });
  test.skip(!recorderSupported, "This browser does not expose the MediaRecorder WebM fallback.");

  await page.locator("#fileMenuBtn").click();
  await page.locator("#sampleProjectBtn").click();

  await page.locator("#exportMenuBtn").click();
  const downloadPromise = page.waitForEvent("download", { timeout: 35_000 });
  await page.locator("#exportVideoBtn").click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.webm$/);

  const filePath = await download.path();
  expect(filePath).not.toBeNull();
  const bytes = await readFile(filePath!);
  expect(bytes.byteLength).toBeGreaterThan(1_000);
  expect(bytes.subarray(0, 4)).toEqual(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
});

test("MP4 export creates an MP4 container when H.264 WebCodecs is available", async ({ page }) => {
  await page.goto("/?autostart=1");

  const supported = await page.evaluate(async () => {
    if (typeof VideoEncoder === "undefined") return false;
    for (const codec of ["avc1.42001f", "avc1.4d002a"]) {
      try {
        const result = await VideoEncoder.isConfigSupported({
          codec,
          width: 960,
          height: 540,
          bitrate: 800_000,
          framerate: 12,
        });
        if (result.supported) return true;
      } catch {
        // Try the next H.264 profile.
      }
    }
    return false;
  });

  test.skip(!supported, "This CI browser does not expose an H.264 WebCodecs encoder.");

  await page.locator("#exportMenuBtn").click();
  const downloadPromise = page.waitForEvent("download", { timeout: 35_000 });
  await page.locator("#exportMp4Btn").click();

  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.mp4$/);

  const filePath = await download.path();
  expect(filePath).not.toBeNull();
  const bytes = await readFile(filePath!);

  expect(bytes.byteLength).toBeGreaterThan(1_000);
  expect(bytes.toString("ascii", 4, 8)).toBe("ftyp");
});

test("local server allows same-origin collaboration and rejects a hostile origin", async ({ request }) => {
  const health = await request.get("/api/health");
  expect(health.ok()).toBeTruthy();
  const healthBody = await health.json();
  expect(healthBody).toMatchObject({
    ok: true,
    collaborationAvailable: true,
    listeningHost: "127.0.0.1",
  });

  const hostileStatus = await new Promise<number>((resolve, reject) => {
    const socket = new WebSocket("ws://127.0.0.1:4179/ws?room=origin-test", {
      headers: { Origin: "https://untrusted.example" },
    });

    socket.once("unexpected-response", (_request, response) => {
      const status = response.statusCode || 0;
      response.resume();
      resolve(status);
    });
    socket.once("open", () => {
      socket.terminate();
      reject(new Error("A WebSocket connection from an untrusted origin was accepted."));
    });
    socket.once("error", (error) => {
      if (!socket.listenerCount("unexpected-response")) reject(error);
    });
  });

  expect(hostileStatus).toBe(403);

  const trustedRoomInit = new Promise<Record<string, unknown>>((resolve, reject) => {
    const socket = new WebSocket("ws://127.0.0.1:4179/ws?room=origin-test", {
      headers: { Origin: "http://127.0.0.1:4179" },
    });

    socket.once("message", (raw) => {
      try {
        resolve(JSON.parse(raw.toString("utf8")) as Record<string, unknown>);
      } catch (error) {
        reject(error);
      } finally {
        socket.close();
      }
    });
    socket.once("error", reject);
  });

  await expect(trustedRoomInit).resolves.toMatchObject({ type: "room:init", roomId: "origin-test" });
});

test("integrated timeline exposes every layer and keeps the advanced X-Sheet tracks", async ({ page }) => {
  await page.goto("/?autostart=1");
  await page.locator("#fileMenuBtn").click();
  await page.locator("#sampleProjectBtn").click();
  await expect(page.locator("#currentFrameLabel")).toHaveText("1 / 8");

  const rows = page.locator("#framesStrip .timeline-track-row");
  expect(await rows.count()).toBeGreaterThan(1);
  const firstRow = rows.first();
  await expect(firstRow.locator(".timeline-cel")).toHaveCount(8);

  await firstRow.locator(".timeline-cel").nth(1).click();
  await expect(page.locator("#currentFrameLabel")).toHaveText("2 / 8");
  await expect(firstRow).toHaveClass(/active-layer/);

  await firstRow.locator(".timeline-cel").nth(1).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#currentFrameLabel")).toHaveText("3 / 8");

  await page.locator("#stageViewBtn").click();
  await page.locator("#toggleXSheetBtn").click();
  await expect(page.locator("#xsheetPanel")).toBeVisible();
  await expect(page.locator("#xsheetPanel")).toContainText("2.5D Camera");
  await expect(page.locator("#xsheetPanel")).toContainText("IK Rig / Mouth");
});


test("microphone stream is released when MediaRecorder setup fails", async ({ page }) => {
  await page.addInitScript(() => {
    let stoppedTracks = 0;
    (window as any).__micStoppedTracks = () => stoppedTracks;
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: async () => ({
          getTracks: () => [{ stop: () => { stoppedTracks++; } }],
        }),
      },
    });
    class BrokenMediaRecorder {
      constructor() {
        throw new Error("simulated recorder setup failure");
      }
    }
    Object.defineProperty(window, "MediaRecorder", {
      configurable: true,
      value: BrokenMediaRecorder,
    });
  });

  await page.goto("/?autostart=1");
  await page.locator("#toggleAudioStripBtn").click();
  await page.locator("#recordAudioBtn").click();
  await expect(page.locator("#toastMsg")).toContainText("simulated recorder setup failure", { timeout: 10_000 });
  await expect.poll(() => page.evaluate(() => (window as any).__micStoppedTracks())).toBe(1);
  await expect(page.locator("#recordAudioBtn")).toHaveText("● Mic");
  await expect(page.locator("#recordAudioBtn")).toBeEnabled();
});

test("late microphone permission from a replaced project cannot reset a newer recording", async ({ page }) => {
  await page.addInitScript(() => {
    const state = {
      pending: [] as Array<(stream: MediaStream) => void>,
    };
    (window as unknown as { __fakeMicRequests: typeof state.pending }).__fakeMicRequests = state.pending;
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: () => new Promise<MediaStream>((resolve) => state.pending.push(resolve)),
      },
    });
    class StubMediaRecorder {
      state: RecordingState = "inactive";
      ondataavailable: ((event: BlobEvent) => void) | null = null;
      onstop: ((event: Event) => void) | null = null;
      constructor(_stream: MediaStream) {}
      start() { this.state = "recording"; }
      stop() {
        this.state = "inactive";
        this.onstop?.(new Event("stop"));
      }
    }
    Object.defineProperty(window, "MediaRecorder", {
      configurable: true,
      value: StubMediaRecorder,
    });
  });

  await page.goto("/?autostart=1");
  await page.locator("#toggleAudioStripBtn").click();
  const recordButton = page.locator("#recordAudioBtn");
  await recordButton.click();
  await page.waitForFunction(() => (window as any).__fakeMicRequests?.length === 1);

  // Replacing the project invalidates the first, still-pending permission request.
  await page.locator("#fileMenuBtn").click();
  await page.locator("#sampleProjectBtn").click();
  await recordButton.click();
  await page.waitForFunction(() => (window as any).__fakeMicRequests?.length === 2);

  const resolveMicRequest = async (index: number) => {
    await page.evaluate((requestIndex) => {
      const requests = (window as any).__fakeMicRequests as Array<(stream: MediaStream) => void>;
      const stream = { getTracks: () => [{ stop: () => {} }] } as unknown as MediaStream;
      requests[requestIndex](stream);
    }, index);
  };

  // Resolve the new request first, then the stale request from the old project.
  await resolveMicRequest(1);
  await expect(recordButton).toHaveText("■ Stop");
  await resolveMicRequest(0);
  await expect(recordButton).toHaveText("■ Stop");
});


test("Opening Audio controls does not move or resize the canvas and timeline", async ({ page }) => {
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 344, height: 882 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto("/?autostart=1");

    const geometry = async () => page.evaluate(() => {
      const rect = (selector: string) => {
        const element = document.querySelector(selector);
        if (!element) throw new Error(`Missing ${selector}`);
        const box = element.getBoundingClientRect();
        return {
          x: box.x, y: box.y, width: box.width, height: box.height,
          right: box.right, bottom: box.bottom,
        };
      };
      return {
        stage: rect("#stageArea"),
        canvas: rect("#canvasWrap"),
        timeline: rect(".timeline"),
        timelineHead: rect(".timeline-head"),
        audioButton: rect("#toggleAudioStripBtn"),
        frames: rect("#framesStrip"),
      };
    });

    const before = await geometry();
    const audioButton = page.locator("#toggleAudioStripBtn");
    expect(before.audioButton.y).toBeGreaterThanOrEqual(before.timelineHead.y - 1);
    expect(before.audioButton.bottom).toBeLessThanOrEqual(before.timelineHead.bottom + 1);
    expect(before.timelineHead.bottom).toBeLessThanOrEqual(before.frames.y + 1);
    await audioButton.click();

    await expect(page.locator("#audioTrackStrip")).toBeVisible();
    await expect(audioButton).toHaveAttribute("aria-expanded", "true");
    const after = await geometry();

    for (const key of ["stage", "canvas", "timeline", "timelineHead", "frames"] as const) {
      expect(after[key].x).toBeCloseTo(before[key].x, 0);
      expect(after[key].y).toBeCloseTo(before[key].y, 0);
      expect(after[key].width).toBeCloseTo(before[key].width, 0);
      expect(after[key].height).toBeCloseTo(before[key].height, 0);
    }

    const panel = await page.locator("#audioTrackStrip").boundingBox();
    expect(panel).not.toBeNull();
    expect(panel!.x).toBeGreaterThanOrEqual(0);
    expect(panel!.x + panel!.width).toBeLessThanOrEqual(viewport.width + 1);
    expect(panel!.y).toBeGreaterThanOrEqual(0);
    expect(panel!.y + panel!.height).toBeLessThanOrEqual(viewport.height + 1);

    await audioButton.click();
    await expect(page.locator("#audioTrackStrip")).toBeHidden();
    await expect(audioButton).toHaveAttribute("aria-expanded", "false");
  }
});


test("Imported audio appears on the main timeline and can be placed and dragged", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?autostart=1");

  await page.locator("#audioFileInput").setInputFiles({
    name: "timeline-placement.wav",
    mimeType: "audio/wav",
    buffer: createTestWav(520, 0.6),
  });

  const lane = page.locator('#framesStrip .timeline-audio-row');
  await expect(lane).toHaveCount(1);
  const clip = lane.locator(".timeline-audio-clip");
  await expect(clip).toBeVisible();
  await expect(clip).toContainText("timeline-placement.wav");
  await expect(page.locator("#stripPlaceAtPlayheadBtn")).toBeEnabled();

  // Put the playhead on the third frame, then place the clip there.
  await page.locator("#addFrameBtn").click();
  await page.locator("#addFrameBtn").click();
  await page.locator("#stripPlaceAtPlayheadBtn").click();
  await expect(clip).toHaveAttribute("data-offset-frames", "2");
  await expect(page.locator("#audioOffsetInput")).toHaveValue("2");

  // Drag the visible waveform clip one frame farther along the timeline.
  const box = await clip.boundingBox();
  expect(box).not.toBeNull();
  const startX = box!.x + box!.width / 2;
  const startY = box!.y + box!.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 88, startY, { steps: 4 });
  await page.mouse.up();

  const placedOffset = Number(await clip.getAttribute("data-offset-frames"));
  expect(placedOffset).toBeGreaterThan(2);
  const projectOffset = await page.evaluate(() => {
    const api = (window as unknown as { animeforge: { getProject: () => { audioTracks: Array<{ offsetFrames: number }> } } }).animeforge;
    return api.getProject().audioTracks[0]?.offsetFrames;
  });
  expect(projectOffset).toBe(placedOffset);
});

test("audio import reports IndexedDB quota failure without replacing existing media", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto("/?autostart=1");
  await page.locator("#audioFileInput").setInputFiles({
    name: "kept.wav",
    mimeType: "audio/wav",
    buffer: createTestWav(440),
  });
  await expect(page.locator("#audioStatus")).toContainText("kept.wav", { timeout: 10_000 });

  await page.evaluate(() => {
    const proto = IDBObjectStore.prototype;
    const original = proto.put;
    let failed = false;
    Object.defineProperty(proto, "put", {
      configurable: true,
      writable: true,
      value: function(this: IDBObjectStore, ...args: Parameters<IDBObjectStore["put"]>) {
        if (this.name === "audioAssets" && !failed) {
          failed = true;
          Object.defineProperty(proto, "put", {
            configurable: true,
            writable: true,
            value: original,
          });
          throw new DOMException("Storage quota reached", "QuotaExceededError");
        }
        return original.apply(this, args);
      },
    });
  });

  await page.locator("#audioFileInput").setInputFiles({
    name: "must-not-replace.wav",
    mimeType: "audio/wav",
    buffer: createTestWav(880),
  });
  await expect(page.locator("#toastMsg")).toContainText("Could not import audio file: Storage quota reached", { timeout: 10_000 });
  await expect(page.locator("#audioStatus")).toContainText("kept.wav");
  await expect(page.locator("#audioStatus")).not.toContainText("must-not-replace.wav");
  expect(pageErrors).toEqual([]);
});

test("an in-flight audio import stays attached to the track selected when import began", async ({ page }) => {
  await page.goto("/?autostart=1");
  await page.locator("#audioFileInput").setInputFiles({
    name: "first.wav",
    mimeType: "audio/wav",
    buffer: createTestWav(440),
  });
  await expect(page.locator("#audioStatus")).toContainText("first.wav", { timeout: 10_000 });

  await page.locator("#audioTrackTabs .add-tab").click();
  const tabs = page.locator("#audioTrackTabs .audio-track-tab");
  await expect(tabs).toHaveCount(3); // two tracks plus the add-track control
  await tabs.nth(0).click();

  await deferNextAudioDecode(page);
  await page.locator("#audioFileInput").setInputFiles({
    name: "replacement.wav",
    mimeType: "audio/wav",
    buffer: createTestWav(880),
  });
  await page.waitForFunction(() => (window as any).__audioDecodeGate?.started === true);

  // Change selection while decoding is paused. The import must still target track 1.
  await tabs.nth(1).click();
  await resumeDeferredAudioDecode(page);

  await expect(tabs.nth(0)).toContainText("replacement.wav", { timeout: 10_000 });
  await tabs.nth(0).click();
  await expect(page.locator("#audioStatus")).toContainText("replacement.wav");
  await tabs.nth(1).click();
  await expect(page.locator("#audioStatus")).toContainText("No audio loaded on this track.");
});

test("an audio import finishing after a project switch is discarded", async ({ page }) => {
  await page.goto("/?autostart=1");
  await deferNextAudioDecode(page);
  await page.locator("#audioFileInput").setInputFiles({
    name: "stale.wav",
    mimeType: "audio/wav",
    buffer: createTestWav(660),
  });
  await page.waitForFunction(() => (window as any).__audioDecodeGate?.started === true);

  await page.locator("#fileMenuBtn").click();
  await page.locator("#sampleProjectBtn").click();
  await expect(page.locator("#currentFrameLabel")).toHaveText("1 / 8");
  await resumeDeferredAudioDecode(page);

  await expect(page.locator("#audioStatus")).toContainText("No audio loaded on this track.");
  const storedAudioCount = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("animeforge-studio-db");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      if (!db.objectStoreNames.contains("audioAssets")) return 0;
      const tx = db.transaction("audioAssets", "readonly");
      const request = tx.objectStore("audioAssets").count();
      return await new Promise<number>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    } finally {
      db.close();
    }
  });
  expect(storedAudioCount).toBe(0);
});

test("audio media survives portable save and import in a fresh browser profile", async ({ page, browser }) => {
  await page.goto("/?autostart=1");
  await page.locator("#audioFileInput").setInputFiles({
    name: "tone.wav",
    mimeType: "audio/wav",
    buffer: createTestWav(),
  });
  await expect(page.locator("#audioStatus")).toContainText("tone.wav", { timeout: 10_000 });
  await expect(page.locator("#audioStatus")).not.toContainText("Media missing");

  const downloadPromise = page.waitForEvent("download");
  await page.locator("#saveProjectBtn").click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.animeforge$/);
  const filePath = await download.path();
  expect(filePath).not.toBeNull();

  const entries = readStoredZipEntries(await readFile(filePath!));
  const manifest = JSON.parse(entries.get("animeforge-manifest.json")!.toString("utf8"));
  const project = JSON.parse(entries.get("project.json")!.toString("utf8"));
  expect(manifest.audioAssets).toHaveLength(1);
  const assetInfo = manifest.audioAssets[0];
  expect(assetInfo.path).toMatch(/^assets\/audio\//);
  expect(entries.get(assetInfo.path)).toHaveLength(assetInfo.size);
  expect(project.audioTracks[0].assetId).toBe(assetInfo.assetId);

  const isolatedContext = await browser.newContext();
  try {
    const importedPage = await isolatedContext.newPage();
    await importedPage.goto("/?autostart=1");
    await importedPage.locator("#fileMenuBtn").click();
    await importedPage.locator("#openProjectBtn").click();
    await importedPage.locator("#openProjectInput").setInputFiles(filePath!);
    await expect(importedPage.locator("#audioStatus")).toContainText("tone.wav", { timeout: 10_000 });
    await expect(importedPage.locator("#audioStatus")).not.toContainText("Media missing");
  } finally {
    await isolatedContext.close();
  }
});

test("Project Library reopens the audio asset linked from its stored project", async ({ page }) => {
  await page.goto("/?autostart=1");
  await page.locator("#audioFileInput").setInputFiles({
    name: "library-voice.wav",
    mimeType: "audio/wav",
    buffer: createTestWav(550),
  });
  await expect(page.locator("#audioStatus")).toContainText("library-voice.wav", { timeout: 10_000 });

  await page.locator("#fileMenuBtn").click();
  await page.locator("#libraryBtn").click();
  const library = page.locator("#libraryModal");
  const saveButton = library.getByRole("button", { name: "Save Current Project" });
  await expect(saveButton).toBeVisible();
  await saveButton.click();
  await expect(library.locator(".af-list-row")).toHaveCount(1, { timeout: 10_000 });

  // Opening the Library copy resets the in-memory AudioBuffer cache and must
  // hydrate the original Blob by its stable assetId from IndexedDB.
  await library.locator(".af-list-row").getByRole("button", { name: "Open" }).click();
  await expect(page.locator("#confirmModal")).toHaveClass(/open/);
  await expect(page.locator("#modalText")).toContainText("unsaved edits");
  await page.locator("#modalConfirm").click();
  await expect(page.locator("#audioStatus")).toContainText("library-voice.wav", { timeout: 10_000 });
  await expect(page.locator("#audioStatus")).not.toContainText("Media missing");
});

test("legacy JSON audio tracks can be relinked instead of silently appearing available", async ({ page }, testInfo) => {
  await page.goto("/?autostart=1");
  await page.locator("#fileMenuBtn").click();
  await page.locator("#sampleProjectBtn").click();
  const legacyProject = await page.evaluate(() => {
    const project = (window as unknown as { animeforge: { getProject: () => Record<string, unknown> } }).animeforge.getProject();
    const audioTrack = {
      id: "legacy-track-1",
      name: "old-voice.wav",
      durationSec: 1,
      sampleRate: 22050,
      peaks: [],
      visemes: [],
      volume: 1,
      muted: false,
      offsetFrames: 0,
      trimStartSec: 0,
      trimEndSec: 1,
    };
    return { ...project, audioTracks: [audioTrack], audio: audioTrack };
  });
  const legacyPath = testInfo.outputPath("legacy-audio-project.animeforge.json");
  await writeFile(legacyPath, JSON.stringify(legacyProject));

  await page.locator("#fileMenuBtn").click();
  await page.locator("#openProjectBtn").click();
  await page.locator("#openProjectInput").setInputFiles(legacyPath);
  await expect(page.locator("#audioStatus")).toContainText("Media missing", { timeout: 10_000 });

  await page.locator("#audioFileInput").setInputFiles({
    name: "replacement.wav",
    mimeType: "audio/wav",
    buffer: createTestWav(),
  });
  await expect(page.locator("#audioStatus")).toContainText("replacement.wav", { timeout: 10_000 });
  await expect(page.locator("#audioStatus")).not.toContainText("Media missing");
});


test("undo and redo restore the correct audio asset after replacing a track", async ({ page }) => {
  await page.goto("/?autostart=1");
  await page.locator("#audioFileInput").setInputFiles({
    name: "original.wav",
    mimeType: "audio/wav",
    buffer: createTestWav(440),
  });
  await expect(page.locator("#audioStatus")).toContainText("original.wav", { timeout: 10_000 });
  await expect(page.locator("#audioStatus")).not.toContainText("Media missing");

  await page.locator("#audioFileInput").setInputFiles({
    name: "replacement.wav",
    mimeType: "audio/wav",
    buffer: createTestWav(880),
  });
  await expect(page.locator("#audioStatus")).toContainText("replacement.wav", { timeout: 10_000 });

  await page.locator("#undoBtn").click();
  await expect(page.locator("#audioStatus")).toContainText("original.wav", { timeout: 10_000 });
  await expect(page.locator("#audioStatus")).not.toContainText("Media missing");

  await page.locator("#redoBtn").click();
  await expect(page.locator("#audioStatus")).toContainText("replacement.wav", { timeout: 10_000 });
  await expect(page.locator("#audioStatus")).not.toContainText("Media missing");
});

test("project-wide audio memory budget rejects an import without replacing existing media", async ({ page }) => {
  await installFakeAudioMemoryDecoder(page);
  await page.goto("/?autostart=1");
  await page.evaluate(() => {
    const queue = (window as unknown as { __audioDecodedBytesQueue: number[] }).__audioDecodedBytesQueue;
    queue.push(80 * 1024 * 1024, 80 * 1024 * 1024);
  });

  await page.locator("#audioFileInput").setInputFiles({
    name: "first-memory-track.wav",
    mimeType: "audio/wav",
    buffer: createTestWav(440),
  });
  await expect(page.locator("#audioStatus")).toContainText("first-memory-track.wav", { timeout: 10_000 });

  await page.locator("#audioTrackTabs .add-tab").click();
  const tabs = page.locator("#audioTrackTabs .audio-track-tab:not(.add-tab)");
  await expect(tabs).toHaveCount(2);
  await page.locator("#audioFileInput").setInputFiles({
    name: "over-budget-track.wav",
    mimeType: "audio/wav",
    buffer: createTestWav(880),
  });

  await expect(page.locator("#toastMsg")).toContainText("128 MiB decoded-audio memory limit", { timeout: 10_000 });
  await expect(page.locator("#audioStatus")).toContainText("No audio loaded on this track.");
  await expect(tabs.nth(0)).toContainText("first-memory-track.wav");
  const storedCount = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("animeforge-studio-db");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const tx = db.transaction("audioAssets", "readonly");
      const request = tx.objectStore("audioAssets").count();
      return await new Promise<number>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    } finally {
      db.close();
    }
  });
  expect(storedCount).toBe(1);
});

test("over-budget restored audio is clearly deferred and can be prioritized without relinking", async ({ page }, testInfo) => {
  await installFakeAudioMemoryDecoder(page);
  await page.goto("/?autostart=1");
  const project = await page.evaluate(async () => {
    const assetIds = ["memory-audio-one", "memory-audio-two"];
    const records: Array<{ assetId: string; name: string; mimeType: string; size: number; sha256: string; createdAt: string; updatedAt: string; blob: Blob }> = [];
    for (const assetId of assetIds) {
      const blob = new Blob([new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0])], { type: "audio/wav" });
      const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
      const sha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
      const now = new Date().toISOString();
      records.push({ assetId, name: `${assetId}.wav`, mimeType: "audio/wav", size: blob.size, sha256, createdAt: now, updatedAt: now, blob });
    }
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("animeforge-studio-db");
      request.onupgradeneeded = () => {
        const upgradeDb = request.result;
        if (!upgradeDb.objectStoreNames.contains("projects")) upgradeDb.createObjectStore("projects", { keyPath: "project_id" });
        if (!upgradeDb.objectStoreNames.contains("audioAssets")) upgradeDb.createObjectStore("audioAssets", { keyPath: "assetId" });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("audioAssets", "readwrite");
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
      for (const record of records) tx.objectStore("audioAssets").put(record);
    });
    db.close();
    const base = structuredClone((window as unknown as { animeforge: { getProject: () => Record<string, unknown> } }).animeforge.getProject());
    const makeTrack = (id: string, name: string, assetId: string) => ({
      id, name, durationSec: 1, sampleRate: 44_100, peaks: Array(96).fill(0.2), visemes: [],
      volume: 1, muted: false, offsetFrames: 0, trimStartSec: 0, trimEndSec: 1, assetId,
    });
    base.audioTracks = [
      makeTrack("memory-track-one", "Memory Track One", assetIds[0]),
      makeTrack("memory-track-two", "Memory Track Two", assetIds[1]),
    ];
    return base;
  });
  await page.evaluate(() => {
    const queue = (window as unknown as { __audioDecodedBytesQueue: number[] }).__audioDecodedBytesQueue;
    queue.push(80 * 1024 * 1024, 80 * 1024 * 1024, 80 * 1024 * 1024, 80 * 1024 * 1024);
  });
  const projectPath = testInfo.outputPath("over-budget-audio-project.animeforge.json");
  await writeFile(projectPath, JSON.stringify(project));
  await page.locator("#fileMenuBtn").click();
  await page.locator("#openProjectBtn").click();
  await page.locator("#openProjectInput").setInputFiles(projectPath);
  await page.locator("#toggleAudioStripBtn").click();

  const tabs = page.locator("#audioTrackTabs .audio-track-tab:not(.add-tab)");
  await expect(tabs).toHaveCount(2);
  await expect(page.locator("#toastMsg")).toContainText("128 MiB audio memory limit", { timeout: 10_000 });
  await expect(page.locator("#audioStatus")).toContainText("Memory Track One");
  await expect(page.locator("#audioStatus")).not.toContainText("Media missing");
  await expect(tabs.nth(1)).toHaveAttribute("title", /project memory budget is full/);
  await expect(tabs.nth(1)).not.toContainText("⚠");

  await tabs.nth(1).click();
  await expect(page.locator("#audioStatus")).toContainText("Memory Track Two", { timeout: 10_000 });
  await expect(page.locator("#audioStatus")).not.toContainText("Not loaded");
  await expect(tabs.nth(0)).toHaveAttribute("title", /project memory budget is full/);
  await expect(tabs.nth(0)).not.toContainText("⚠");
});

test("multi-track timing, mute and volume settings round-trip and loop playback reschedules clips", async ({ page }) => {
  await page.addInitScript(() => {
    const calls: Array<[number, number, number]> = [];
    const gains: GainNode[] = [];
    (window as any).__audioStartCalls = calls;
    (window as any).__audioGainNodes = gains;
    const originalStart = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function(when?: number, offset?: number, duration?: number) {
      calls.push([when ?? 0, offset ?? 0, duration ?? -1]);
      return originalStart.call(this, when, offset, duration);
    };
    const originalCreateGain = AudioContext.prototype.createGain;
    AudioContext.prototype.createGain = function() {
      const node = originalCreateGain.call(this);
      gains.push(node);
      return node;
    };
  });

  await page.goto("/?autostart=1");
  await page.locator("#fileMenuBtn").click();
  await page.locator("#sampleProjectBtn").click();
  await page.locator("#toggleAudioStripBtn").click();

  const importTrack = async (name: string, frequency: number) => {
    await page.locator("#audioFileInput").setInputFiles({
      name,
      mimeType: "audio/wav",
      buffer: createTestWav(frequency),
    });
    await expect(page.locator("#audioStatus")).toContainText(name, { timeout: 10_000 });
  };

  await importTrack("voice.wav", 440);
  await page.locator("#audioTrackTabs .add-tab").click();
  await importTrack("music.wav", 660);
  await page.locator("#audioTrackTabs .add-tab").click();
  await importTrack("muted-effects.wav", 880);

  const expectedSettings = [
    { name: "voice.wav", offsetFrames: 6, trimStartSec: 0.05, trimEndSec: 0.25, volume: 0.25, muted: false },
    { name: "music.wav", offsetFrames: -1, trimStartSec: 0.05, trimEndSec: 0.25, volume: 0.8, muted: false },
    { name: "muted-effects.wav", offsetFrames: 0, trimStartSec: 0, trimEndSec: 0.3, volume: 0.55, muted: true },
  ];

  await page.evaluate((settings) => {
    const project = (window as any).animeforge.getProject();
    project.audioTracks = project.audioTracks.map((track: Record<string, unknown>, index: number) => ({
      ...track,
      ...settings[index],
    }));
    (window as any).animeforge.render();
  }, expectedSettings);

  const downloadPromise = page.waitForEvent("download");
  await page.locator("#saveProjectBtn").click();
  const download = await downloadPromise;
  const filePath = await download.path();
  expect(filePath).not.toBeNull();

  const entries = readStoredZipEntries(await readFile(filePath!));
  const savedProject = JSON.parse(entries.get("project.json")!.toString("utf8"));
  expect(savedProject.audioTracks.map((track: Record<string, unknown>) => ({
    name: track.name,
    offsetFrames: track.offsetFrames,
    trimStartSec: track.trimStartSec,
    trimEndSec: track.trimEndSec,
    volume: track.volume,
    muted: track.muted,
  }))).toEqual(expectedSettings);

  await page.locator("#fileMenuBtn").click();
  await page.locator("#openProjectBtn").click();
  await page.locator("#openProjectInput").setInputFiles(filePath!);
  await expect(page.locator("#audioStatus")).toContainText("voice.wav", { timeout: 10_000 });
  await expect.poll(() => page.evaluate(() => (window as any).animeforge.getProject().audioTracks.length)).toBe(3);
  const restoredSettings = await page.evaluate(() => (window as any).animeforge.getProject().audioTracks.map((track: Record<string, unknown>) => ({
    name: track.name,
    offsetFrames: track.offsetFrames,
    trimStartSec: track.trimStartSec,
    trimEndSec: track.trimEndSec,
    volume: track.volume,
    muted: track.muted,
  })));
  expect(restoredSettings).toEqual(expectedSettings);

  // Loop playback is enabled by default; do not toggle it off before testing a wrap.
  await page.locator("#playBtn").click();
  await expect.poll(() => page.evaluate(() => (window as any).__audioStartCalls.length), { timeout: 4_000 }).toBeGreaterThanOrEqual(4);

  const initialStarts = await page.evaluate(() => (window as any).__audioStartCalls.slice(0, 2) as Array<[number, number, number]>);
  const orderedStarts = [...initialStarts].sort((a, b) => a[0] - b[0]);
  expect(orderedStarts).toHaveLength(2);
  expect(orderedStarts[0][1]).toBeCloseTo(0.133, 2);
  expect(orderedStarts[0][2]).toBeCloseTo(0.117, 2);
  expect(orderedStarts[1][1]).toBeCloseTo(0.05, 2);
  expect(orderedStarts[1][2]).toBeCloseTo(0.167, 2);
  expect(orderedStarts[1][0] - orderedStarts[0][0]).toBeCloseTo(0.5, 1);

  const expectedGainValues = await page.evaluate(() => {
    const master = Number((document.querySelector("#audioVolume") as HTMLInputElement)?.value ?? 85) / 100;
    return [0.25 * master, 0.8 * master].sort((a, b) => a - b);
  });
  const actualGainValues = await page.evaluate(() => (window as any).__audioGainNodes.slice(0, 2).map((node: GainNode) => node.gain.value).sort((a: number, b: number) => a - b));
  expect(actualGainValues[0]).toBeCloseTo(expectedGainValues[0], 3);
  expect(actualGainValues[1]).toBeCloseTo(expectedGainValues[1], 3);

  await page.locator("#playBtn").click();
});



test("AAC-capable browsers export and decode multi-track MP4 audio", async ({ page }) => {
  await page.goto("/?autostart=1");
  const codecSupport = await page.evaluate(async () => {
    if (typeof VideoEncoder === "undefined" || typeof AudioEncoder === "undefined") return false;
    let videoSupported = false;
    for (const codec of ["avc1.42001f", "avc1.4d002a"]) {
      try {
        const result = await VideoEncoder.isConfigSupported({
          codec,
          width: 960,
          height: 540,
          bitrate: 800_000,
          framerate: 12,
        });
        if (result.supported) {
          videoSupported = true;
          break;
        }
      } catch {
        // Try another supported H.264 profile.
      }
    }
    try {
      const audio = await AudioEncoder.isConfigSupported({
        codec: "mp4a.40.2",
        numberOfChannels: 2,
        sampleRate: 48_000,
        bitrate: 128_000,
      });
      return videoSupported && Boolean(audio.supported);
    } catch {
      return false;
    }
  });
  test.skip(!codecSupport, "This browser does not expose both H.264 and AAC WebCodecs encoders.");

  await page.locator("#fileMenuBtn").click();
  await page.locator("#sampleProjectBtn").click();
  await page.locator("#toggleAudioStripBtn").click();

  const importTrack = async (name: string, frequency: number) => {
    await page.locator("#audioFileInput").setInputFiles({
      name,
      mimeType: "audio/wav",
      buffer: createTestWav(frequency),
    });
    await expect(page.locator("#audioStatus")).toContainText(name, { timeout: 10_000 });
  };

  await importTrack("mp4-early.wav", 880);
  await page.locator("#audioTrackTabs .add-tab").click();
  await importTrack("mp4-late.wav", 440);
  await page.locator("#audioTrackTabs .add-tab").click();
  await importTrack("mp4-muted.wav", 1320);

  await page.evaluate(() => {
    const project = (window as any).animeforge.getProject();
    project.audioTracks[0] = {
      ...project.audioTracks[0],
      offsetFrames: -2,
      trimStartSec: 0,
      trimEndSec: 0.3,
      volume: 0.25,
      muted: false,
    };
    project.audioTracks[1] = {
      ...project.audioTracks[1],
      offsetFrames: 2,
      trimStartSec: 0,
      trimEndSec: 0.3,
      volume: 0.5,
      muted: false,
    };
    project.audioTracks[2] = {
      ...project.audioTracks[2],
      offsetFrames: 0,
      trimStartSec: 0,
      trimEndSec: 0.3,
      volume: 1,
      muted: true,
    };
    const master = document.querySelector("#audioVolume") as HTMLInputElement | null;
    if (master) master.value = "50";
    (window as any).animeforge.render();
  });

  await page.locator("#exportMenuBtn").click();
  const downloadPromise = page.waitForEvent("download", { timeout: 35_000 });
  await page.locator("#exportMp4Btn").click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.mp4$/);
  const filePath = await download.path();
  expect(filePath).not.toBeNull();
  const bytes = await readFile(filePath!);
  expect(bytes.byteLength).toBeGreaterThan(1_000);
  expect(bytes.toString("ascii", 4, 8)).toBe("ftyp");

  const decoded = await page.evaluate(async (rawBytes: number[]) => {
    const context = new AudioContext();
    try {
      const encoded = Uint8Array.from(rawBytes);
      const audio = await context.decodeAudioData(encoded.buffer);
      const channel = audio.getChannelData(0);
      const rms = (startSec: number, endSec: number) => {
        const start = Math.max(0, Math.floor(startSec * audio.sampleRate));
        const end = Math.min(channel.length, Math.floor(endSec * audio.sampleRate));
        let sum = 0;
        for (let index = start; index < end; index++) sum += channel[index] * channel[index];
        return Math.sqrt(sum / Math.max(1, end - start));
      };
      return {
        duration: audio.duration,
        early: rms(0.04, 0.10),
        late: rms(0.24, 0.31),
        afterClips: rms(0.54, 0.62),
      };
    } finally {
      await context.close();
    }
  }, Array.from(bytes));

  expect(decoded.duration).toBeGreaterThan(0.5);
  expect(decoded.early).toBeGreaterThan(0.01);
  expect(decoded.late).toBeGreaterThan(decoded.early * 1.5);
  expect(decoded.afterClips).toBeLessThan(0.015);
});



test("long WebM export keeps its audio timeline aligned with the video timeline", async ({ page }) => {
  await page.goto("/?autostart=1");
  const codecSupport = await supportsTimestampedWebM(page);
  test.skip(
    !codecSupport,
    "Timestamped WebM requires VP9 or VP8 VideoEncoder and stereo Opus AudioEncoder support."
  );

  await page.locator("#fileMenuBtn").click();
  await page.locator("#sampleProjectBtn").click();
  await page.locator("#toggleAudioStripBtn").click();
  await page.locator("#audioFileInput").setInputFiles({
    name: "long-sync-tone.wav",
    mimeType: "audio/wav",
    buffer: createTestWav(660, 10),
  });
  await expect(page.locator("#audioStatus")).toContainText("long-sync-tone.wav", { timeout: 10_000 });

  await page.evaluate(() => {
    const project = (window as any).animeforge.getProject();
    project.frames.forEach((frame: { duration: number }) => { frame.duration = 15; });
    project.audioTracks[0] = {
      ...project.audioTracks[0],
      offsetFrames: 12,
      trimStartSec: 0,
      trimEndSec: 8,
      volume: 0.8,
      muted: false,
    };
    (window as any).animeforge.render();
  });

  await page.locator("#exportMenuBtn").click();
  const downloadPromise = page.waitForEvent("download", { timeout: 35_000 });
  await page.locator("#exportVideoBtn").click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.webm$/);
  const filePath = await download.path();
  expect(filePath).not.toBeNull();
  const bytes = await readFile(filePath!);

  const timing = await page.evaluate(async (rawBytes: number[]) => {
    const blob = new Blob([Uint8Array.from(rawBytes)], { type: "video/webm" });
    const url = URL.createObjectURL(blob);
    const video = document.createElement("video");
    video.preload = "auto";
    video.muted = true;
    video.src = url;
    // Chromium may expose Infinity for a MediaRecorder WebM's metadata
    // duration. Playback reaching the ended event measures the real duration.
    const videoDuration = await new Promise<number>((resolve, reject) => {
      video.onended = () => resolve(video.currentTime);
      video.onerror = () => reject(new Error("Could not play the exported WebM video."));
      video.onloadedmetadata = () => {
        void video.play().catch(reject);
      };
    });
    const context = new AudioContext();
    try {
      const audio = await context.decodeAudioData(await blob.arrayBuffer());
      const channel = audio.getChannelData(0);
      const rms = (startSec: number, endSec: number) => {
        const start = Math.max(0, Math.floor(startSec * audio.sampleRate));
        const end = Math.min(channel.length, Math.floor(endSec * audio.sampleRate));
        let sum = 0;
        for (let index = start; index < end; index++) sum += channel[index] * channel[index];
        return Math.sqrt(sum / Math.max(1, end - start));
      };
      return {
        videoDuration,
        audioDuration: audio.duration,
        beforeOffset: rms(0.3, 0.7),
        afterStart: rms(1.2, 1.6),
        beforeClipEnd: rms(8.4, 8.8),
        afterClipEnd: rms(9.2, 9.6),
      };
    } finally {
      await context.close();
      URL.revokeObjectURL(url);
    }
  }, Array.from(bytes));

  expect(timing.videoDuration).toBeGreaterThan(9.8);
  expect(timing.audioDuration).toBeGreaterThan(9.5);
  const driftMs = Math.abs(timing.videoDuration - timing.audioDuration) * 1000;
  expect(driftMs, `WebM audio/video duration drift was ${driftMs.toFixed(2)} ms (video ${timing.videoDuration.toFixed(3)} s, audio ${timing.audioDuration.toFixed(3)} s).`).toBeLessThan(20);
  expect(timing.beforeOffset).toBeLessThan(0.008);
  expect(timing.afterStart).toBeGreaterThan(0.015);
  expect(timing.beforeClipEnd).toBeGreaterThan(0.015);
  expect(timing.afterClipEnd).toBeLessThan(0.008);
});

test("opt-in ten-minute WebM export stays within 20 ms A/V sync", async ({ page }) => {
  test.skip(
    process.env.ANIMEFORGE_LONG_SYNC !== "1",
    "Set ANIMEFORGE_LONG_SYNC=1 to run the 600-second timestamped-export timeline acceptance test; this does not replace Android device testing."
  );
  // The output timeline is 600 seconds, but the timestamped muxer encodes offline
  // rather than recording in real time. Leave room for full-length audio chunking,
  // video encoding, browser decode and endpoint measurement. Each analysis phase
  // has its own bounded timeout and diagnostic output.
  test.setTimeout(20 * 60 * 1000);

  await page.goto("/?autostart=1");
  const codecSupport = await supportsTimestampedWebM(page);
  test.skip(
    !codecSupport,
    "Timestamped WebM requires VP9 or VP8 VideoEncoder and stereo Opus AudioEncoder support."
  );

  await page.locator("#fileMenuBtn").click();
  await page.locator("#sampleProjectBtn").click();
  await page.locator("#toggleAudioStripBtn").click();
  const importLongTrack = async (name: string, frequency: number, durationSec: number) => {
    await page.locator("#audioFileInput").setInputFiles({
      name,
      mimeType: "audio/wav",
      buffer: createTestWav(frequency, durationSec, 16_000),
    });
    await expect(page.locator("#audioStatus")).toContainText(name, { timeout: 60_000 });
  };
  // Keep the acceptance signal audible through the late timeline without
  // exceeding the app's 2,000-frame clip-offset limit or decoded-audio budgets.
  await importLongTrack("ten-minute-sync-a.wav", 440, 190);
  await page.locator("#audioTrackTabs .add-tab").click();
  await importLongTrack("ten-minute-sync-b.wav", 660, 404);

  await page.evaluate(() => {
    const project = (window as any).animeforge.getProject();
    const template = structuredClone(project.frames[0]);
    project.frames = Array.from({ length: 150 }, (_, index) => {
      const frame = structuredClone(template);
      frame.duration = 48;
      if (typeof frame.id === "string") frame.id = "long-sync-frame-" + index;
      return frame;
    });
    project.fps = 12;
    if (project.audioTracks.length !== 2) {
      throw new Error(`Expected two long-sync audio tracks, received ${project.audioTracks.length}.`);
    }
    project.audioTracks = project.audioTracks.map((track: any, index: number) => ({
      ...track,
      // The app clamps track offsets to 2,000 frames. At 12 fps this is
      // 166.667 seconds; the longer second source covers the late test points.
      offsetFrames: index === 0 ? 0 : 2_000,
      trimStartSec: 0,
      trimEndSec: index === 0 ? 190 : 404,
      volume: 0.8,
      muted: false,
    }));
    (window as any).animeforge.render();
  });

  await page.locator("#exportMenuBtn").click();
  const downloadPromise = page.waitForEvent("download", { timeout: 13 * 60 * 1000 });
  await page.locator("#exportVideoBtn").click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.webm$/);

  // Keep the actual export as a test artifact even if later browser analysis fails.
  const filePath = test.info().outputPath("ten-minute-sync-acceptance.webm");
  await download.saveAs(filePath);
  console.log(`[long-sync] export downloaded and preserved: ${filePath}`);

  await page.route("**/ten-minute-sync-acceptance.webm", async (route) => {
    await route.fulfill({ path: filePath, contentType: "video/webm" });
  });

  page.on("console", (message) => {
    const text = message.text();
    if (message.type() === "log" && text.startsWith("[long-sync]")) console.log(text);
  });

  const audioTiming = await page.evaluate(async () => {
    const log = (message: string) => console.log(`[long-sync] ${message}`);
    log("audio analysis: fetching exported WebM");
    const response = await fetch("/ten-minute-sync-acceptance.webm");
    if (!response.ok) throw new Error("Could not load the exported WebM for audio analysis.");
    const blob = await response.blob();
    log(`audio analysis: fetched ${blob.size} bytes; starting Opus decode`);

    const context = new AudioContext({ sampleRate: 16_000 });
    try {
      const decodeStarted = performance.now();
      const audio = await context.decodeAudioData(await blob.arrayBuffer());
      log(`audio analysis: decode completed in ${((performance.now() - decodeStarted) / 1000).toFixed(1)} s; duration=${audio.duration.toFixed(3)} s`);
      const channel = audio.getChannelData(0);
      const rms = (startSec: number, endSec: number) => {
        const start = Math.max(0, Math.floor(startSec * audio.sampleRate));
        const end = Math.min(channel.length, Math.floor(endSec * audio.sampleRate));
        let sum = 0;
        for (let index = start; index < end; index++) sum += channel[index] * channel[index];
        return Math.sqrt(sum / Math.max(1, end - start));
      };

      return {
        audioDuration: audio.duration,
        startRms: rms(2, 3),
        middleRms: rms(200, 201),
        lateRms: rms(400, 401),
        endRms: rms(568, 569),
        afterClipRms: rms(580, 581),
      };
    } finally {
      await context.close();
    }
  });

  const videoTiming = await page.evaluate(async () => {
    const log = (message: string) => console.log(`[long-sync] video analysis: ${message}`);
    const video = document.createElement("video");
    video.preload = "auto";
    video.muted = true;
    video.playbackRate = 16;

    const videoDuration = await new Promise<number>((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        reject(new Error(
          `Video endpoint analysis timed out after 5 minutes; currentTime=${video.currentTime.toFixed(3)}, ` +
          `readyState=${video.readyState}, networkState=${video.networkState}, playbackRate=${video.playbackRate}.`
        ));
      }, 5 * 60 * 1000);

      const fail = (error: Error) => {
        window.clearTimeout(timeout);
        reject(error);
      };

      video.addEventListener("ratechange", () => {
        log(`playback rate changed to ${video.playbackRate}x`);
      });
      video.addEventListener("loadedmetadata", () => {
        log(`metadata loaded; duration metadata=${video.duration}, initial playbackRate=${video.playbackRate}`);
        // Chromium can reset playbackRate while initializing newly loaded media.
        // Apply the acceleration after metadata is available, then verify it
        // before starting the endpoint-measurement playback.
        video.playbackRate = 16;
        if (Math.abs(video.playbackRate - 16) > 0.01) {
          fail(new Error(`Could not set accelerated video analysis playback to 16x; actual playbackRate=${video.playbackRate}.`));
          return;
        }
        log(`accelerated playback configured at ${video.playbackRate}x`);
        void video.play().catch((error: unknown) => {
          fail(error instanceof Error ? error : new Error(String(error)));
        });
      }, { once: true });
      video.addEventListener("playing", () => log("playback started"), { once: true });
      video.addEventListener("waiting", () => log(`waiting for data at ${video.currentTime.toFixed(3)} s`));
      video.addEventListener("stalled", () => log(`media stalled at ${video.currentTime.toFixed(3)} s`));
      video.addEventListener("error", () => {
        fail(new Error(`Could not play exported ten-minute WebM; media error code=${video.error?.code ?? "unknown"}.`));
      }, { once: true });
      video.addEventListener("ended", () => {
        window.clearTimeout(timeout);
        log(`playback ended at ${video.currentTime.toFixed(3)} s`);
        resolve(video.currentTime);
      }, { once: true });
      video.src = "/ten-minute-sync-acceptance.webm";
      video.load();
    });

    return { videoDuration };
  });

  const timing = { ...audioTiming, ...videoTiming };
  const driftMs = Math.abs(timing.videoDuration - timing.audioDuration) * 1000;
  console.log(`[long-sync] measured endpoints: ${JSON.stringify({
    videoDuration: timing.videoDuration,
    audioDuration: timing.audioDuration,
    driftMs,
    startRms: timing.startRms,
    middleRms: timing.middleRms,
    lateRms: timing.lateRms,
    endRms: timing.endRms,
    afterClipRms: timing.afterClipRms,
  })}`);
  expect(timing.videoDuration).toBeGreaterThan(599.5);
  expect(timing.audioDuration).toBeGreaterThan(599.5);
  expect(driftMs, `Ten-minute WebM A/V drift was ${driftMs.toFixed(2)} ms.`).toBeLessThan(20);
  expect(timing.startRms).toBeGreaterThan(0.015);
  expect(timing.middleRms).toBeGreaterThan(0.015);
  expect(timing.lateRms).toBeGreaterThan(0.015);
  expect(timing.endRms).toBeGreaterThan(0.015);
  expect(timing.afterClipRms).toBeLessThan(0.008);
});

test("WebM export decodes a real multi-track mix with offsets, trim, mute and master volume", async ({ page }) => {
  await page.goto("/?autostart=1");
  const codecSupport = await supportsTimestampedWebM(page);
  test.skip(
    !codecSupport,
    "Timestamped WebM requires VP9 or VP8 VideoEncoder and stereo Opus AudioEncoder support."
  );

  await page.locator("#fileMenuBtn").click();
  await page.locator("#sampleProjectBtn").click();
  await page.locator("#toggleAudioStripBtn").click();

  const importTrack = async (name: string, frequency: number) => {
    await page.locator("#audioFileInput").setInputFiles({
      name,
      mimeType: "audio/wav",
      buffer: createTestWav(frequency),
    });
    await expect(page.locator("#audioStatus")).toContainText(name, { timeout: 10_000 });
  };

  await importTrack("early-track.wav", 880);
  await page.locator("#audioTrackTabs .add-tab").click();
  await importTrack("late-track.wav", 440);
  await page.locator("#audioTrackTabs .add-tab").click();
  await importTrack("muted-track.wav", 1320);

  await page.evaluate(() => {
    const project = (window as any).animeforge.getProject();
    project.audioTracks[0] = {
      ...project.audioTracks[0],
      offsetFrames: -2,
      trimStartSec: 0,
      trimEndSec: 0.3,
      volume: 0.25,
      muted: false,
    };
    project.audioTracks[1] = {
      ...project.audioTracks[1],
      offsetFrames: 2,
      trimStartSec: 0,
      trimEndSec: 0.3,
      volume: 0.5,
      muted: false,
    };
    project.audioTracks[2] = {
      ...project.audioTracks[2],
      offsetFrames: 0,
      trimStartSec: 0,
      trimEndSec: 0.3,
      volume: 1,
      muted: true,
    };
    const master = document.querySelector("#audioVolume") as HTMLInputElement | null;
    if (master) master.value = "50";
    (window as any).animeforge.render();
  });

  await page.locator("#exportMenuBtn").click();
  const downloadPromise = page.waitForEvent("download", { timeout: 35_000 });
  await page.locator("#exportVideoBtn").click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.webm$/);
  const filePath = await download.path();
  expect(filePath).not.toBeNull();
  const bytes = await readFile(filePath!);
  expect(bytes.byteLength).toBeGreaterThan(1_000);

  const decoded = await page.evaluate(async (rawBytes: number[]) => {
    const context = new AudioContext();
    try {
      const encoded = Uint8Array.from(rawBytes);
      const audio = await context.decodeAudioData(encoded.buffer);
      const channel = audio.getChannelData(0);
      const rms = (startSec: number, endSec: number) => {
        const start = Math.max(0, Math.floor(startSec * audio.sampleRate));
        const end = Math.min(channel.length, Math.floor(endSec * audio.sampleRate));
        let sum = 0;
        for (let index = start; index < end; index++) sum += channel[index] * channel[index];
        return Math.sqrt(sum / Math.max(1, end - start));
      };
      return {
        duration: audio.duration,
        early: rms(0.04, 0.10),
        late: rms(0.24, 0.31),
        afterClips: rms(0.54, 0.62),
      };
    } finally {
      await context.close();
    }
  }, Array.from(bytes));

  expect(decoded.duration).toBeGreaterThan(0.35);
  expect(decoded.early).toBeGreaterThan(0.015);
  expect(decoded.late).toBeGreaterThan(decoded.early * 1.5);
  expect(decoded.afterClips).toBeLessThan(0.01);
});

test("HSV color picker renders non-black gradients, radial Ink preset switches brush style, and Settings Hub updates live studio preferences", async ({ page }) => {
  await page.goto("/?autostart=1");

  const topRightRgb = await page.evaluate(() => {
    const cvs = document.getElementById("hsvWheelCanvas") as HTMLCanvasElement;
    const ctx = cvs.getContext("2d")!;
    const px = ctx.getImageData(cvs.width - 2, 2, 1, 1).data;
    return [px[0], px[1], px[2]];
  });
  expect(topRightRgb[0] + topRightRgb[1] + topRightRgb[2]).toBeGreaterThan(60);

  const hsvBox = await page.locator("#hsvWheelCanvas").boundingBox();
  expect(hsvBox).not.toBeNull();
  await page.mouse.click(hsvBox!.x + hsvBox!.width - 6, hsvBox!.y + 6);
  const pickedHex = await page.locator("#colorInput").inputValue();
  expect(pickedHex).not.toBe("#000000");

  await page.locator("#stageCanvas").click({ button: "right", position: { x: 240, y: 180 } });
  await expect(page.locator("#radialPalette.open")).toBeVisible();
  await page.locator('#radialPalette [data-preset="ink"]').click();
  await expect(page.locator("#brushPreset")).toHaveValue("ink");

  await page.locator("#settingsHubMenuBtn").click();
  await expect(page.locator("#settingsHubModal.open")).toBeVisible();

  await page.locator('#settingsHubModal input[aria-label="Search settings"]').fill("Pure White");
  const whiteToggle = page.locator('#settingsHubModal input[aria-label="Toggle pure white canvas"]');
  await expect(whiteToggle).toBeVisible();
  await whiteToggle.click();
  await expect(page.locator("body")).toHaveClass(/pure-white-canvas/);
});

test("Canvas-Only Focus Mode, contextual Brush Inspector, and enriched Pop-up Palette streamline animation workflow", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?autostart=1");

  // Brush settings are contextual in the Inspector; the extra context row stays hidden.
  const ctxBar = page.locator("#contextBar");
  await expect(ctxBar).toBeHidden();
  await expect(page.locator('#inspector [data-tool-scope="pencil eraser"]')).toBeVisible();
  const brushPresets = page.locator("#tabDraw details.inspector-settings-disclosure").first();
  await brushPresets.locator("summary").click();
  await expect(page.locator('#presetPills [data-preset="ink"]')).toBeVisible();
  await page.locator('#presetPills [data-preset="ink"]').click();
  await expect(page.locator("#brushPreset")).toHaveValue("ink");

  // Eraser remains one click away on the labelled primary tool rail.
  await page.locator('.toolbar [data-tool="eraser"]').click();
  await expect(page.locator('.toolbar [data-tool="eraser"]')).toHaveClass(/active/);
  await page.keyboard.press("e");
  await expect(page.locator('.toolbar [data-tool="pencil"]')).toHaveClass(/active/);

  // Right-click Pop-up Palette exposes recent swatches, size controls, and Onion toggle
  await page.locator("#stageCanvas").click({ button: "right", position: { x: 300, y: 200 } });
  await expect(page.locator("#radialPalette.open")).toBeVisible();
  await expect(page.locator("#radialSwatches .radial-swatch")).toHaveCount(8);
  await page.locator("#radialSizeUpBtn").click();
  await expect(page.locator("#radialSizeOut")).toHaveText("7 px");
  await page.locator('#radialPalette [data-action="onion"]').click();
  await expect(page.locator("#onionBtn")).toHaveClass(/toggle-on/);

  // Tab enters true Canvas-Only Focus Mode hiding top/stage/context/timeline bars and showing corner Focus HUD
  await page.locator("#addFrameBtn").click();
  await expect(page.locator("#currentFrameLabel")).toHaveText("2 / 2");
  await page.keyboard.press("Tab");
  await expect(page.locator("body")).toHaveClass(/focus-mode/);
  await expect(page.locator(".stagebar")).toBeHidden();
  await expect(page.locator("#contextBar")).toBeHidden();
  await expect(page.locator("#focusHud")).toBeVisible();
  await expect(page.locator("#focusOnionBtn")).toHaveClass(/toggle-on/);
  await expect(page.locator("#stageCanvas")).toBeVisible();
  const focusCanvasBox = await page.locator("#canvasWrap").boundingBox();
  expect(focusCanvasBox).not.toBeNull();
  expect(focusCanvasBox!.height).toBeGreaterThan(500);

  // Step frame using Krita-style ',' and '.' shortcuts inside Focus Mode
  await page.keyboard.press(",");
  await expect(page.locator("#focusFrameBadge")).toHaveText("1 / 2");
  await page.keyboard.press(".");
  await expect(page.locator("#focusFrameBadge")).toHaveText("2 / 2");

  await page.locator("#focusExitBtn").click();
  await expect(page.locator("body")).not.toHaveClass(/focus-mode/);
  await expect(page.locator(".stagebar")).toBeVisible();
});

test("Top bar and timeline are minimizable and restorable for distraction-free canvas focus", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?autostart=1");

  await page.locator("#studioMenuBtn").click();
  await page.locator("#toggleTopbarBtn").click();
  await expect(page.locator("body")).toHaveClass(/topbar-collapsed/);
  await expect(page.locator("#topbarRestoreBar")).toBeVisible();
  await page.locator("#restoreTopbarBtn").click();
  await expect(page.locator("body")).not.toHaveClass(/topbar-collapsed/);

  await page.locator("#toggleTimelineCollapseBtn").click();
  await expect(page.locator("body")).toHaveClass(/timeline-collapsed/);
  await expect(page.locator("#framesStrip")).toBeHidden();
  await page.locator("#toggleTimelineCollapseBtn").click();
  await expect(page.locator("body")).not.toHaveClass(/timeline-collapsed/);
  await expect(page.locator("#framesStrip")).toBeVisible();
});

test("Animation Studio fits desktop (1440x900), folded (344x882), and unfolded (717x512) viewports without clipping primary controls", async ({ page }) => {
  for (const vp of [
    { width: 1440, height: 900 },
    { width: 344, height: 882 },
    { width: 717, height: 512 },
  ]) {
    await page.setViewportSize(vp);
    await page.goto("/?autostart=1");

    const metrics = await page.evaluate(() => {
      const vw = window.innerWidth;
      const box = (sel: string) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
      };
      const strip = document.getElementById("framesStrip");
      const firstTrackRow = document.querySelector("#framesStrip .timeline-track-row");
      const stripRect = strip?.getBoundingClientRect() ?? null;
      const trackRect = firstTrackRow?.getBoundingClientRect() ?? null;
      return {
        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        vw,
        save: box("#saveProjectBtn"),
        exportBtn: box("#exportMenuBtn"),
        fitBtn: box("#zoomFitBtn"),
        inspectorBtn: box("#toggleInspectorBtn"),
        addFrameBtn: box("#addFrameBtn"),
        playBtn: box("#playBtn"),
        trackVisibleInsideStrip: Boolean(stripRect && trackRect && trackRect.bottom <= stripRect.bottom + 2),
      };
    });

    expect(metrics.overflow).toBe(false);
    for (const key of ["save", "exportBtn", "fitBtn", "inspectorBtn", "addFrameBtn", "playBtn"] as const) {
      const b = metrics[key];
      expect(b).not.toBeNull();
      expect(b!.width).toBeGreaterThan(0);
      expect(b!.left).toBeGreaterThanOrEqual(0);
      expect(b!.right).toBeLessThanOrEqual(metrics.vw + 1);
    }
    if (vp.width === 344) {
      expect(metrics.trackVisibleInsideStrip).toBe(true);
    }
  }
});

test("Command Palette, saved workspace presets, collapsible scene panels, and contextual inspector work together", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?autostart=1");

  const ctxBanner = page.locator("#inspectorContextBanner");
  await expect(ctxBanner).toContainText("Brush");

  // Command Palette via Ctrl+K executes real Studio actions
  await page.keyboard.press("Control+k");
  await expect(page.locator("#commandPaletteModal.open")).toBeVisible();
  const cmdInput = page.locator('#commandPaletteModal input[aria-label="Search studio commands"]');
  await cmdInput.fill("Enable Onion Skin");
  await cmdInput.press("Enter");
  await expect(page.locator("#commandPaletteModal")).not.toHaveClass(/open/);
  await expect(page.locator("#onionBtn")).toHaveClass(/toggle-on/);

  // Workspace selector lives in More; it still switches the preset and persists across reload.
  await page.locator("#studioMenuBtn").click();
  await page.locator("#workspaceSelect").selectOption("rigging");
  await expect(page.locator('#inspector [data-tab="scene"]')).toHaveClass(/active/);
  await expect(page.locator("#xsheetPanel")).toBeVisible();
  await expect(ctxBanner).toContainText("2D IK Rig");
  await expect(page.locator('#tabScene [data-scene-section="rig"]')).not.toHaveClass(/collapsed/);
  await expect(page.locator('#tabScene [data-scene-section="audio"]')).toHaveClass(/collapsed/);

  // Manual collapsible section toggle in Scene tab
  await page.locator('#tabScene [data-scene-section="audio"] .section-toggle').click();
  await expect(page.locator('#tabScene [data-scene-section="audio"]')).not.toHaveClass(/collapsed/);

  // Saved workspace survives reload
  await page.reload();
  await expect(page.locator("#workspaceSelect")).toHaveValue("rigging");
  await expect(page.locator("#xsheetPanel")).toBeVisible();

  // Restore Default resets back to balanced Animation preset
  await page.locator("#studioMenuBtn").click();
  await page.locator("#workspaceSelect").selectOption("default");
  await expect(page.locator("#workspaceSelect")).toHaveValue("animation");
  await expect(page.locator("#xsheetPanel")).toBeHidden();
  await expect(page.locator('#inspector [data-tab="draw"]')).toHaveClass(/active/);
});




test("a reference image import finishing after a project switch is discarded", async ({ page }) => {
  await page.goto("/?autostart=1");
  await expect(page.locator("#stageCanvas")).toBeVisible();

  await page.evaluate(() => {
    const original = window.createImageBitmap.bind(window);
    const gate = { started: false, release: null as (() => void) | null };
    (window as unknown as { __referenceDecodeGate: typeof gate }).__referenceDecodeGate = gate;
    window.createImageBitmap = (async (...args: Parameters<typeof createImageBitmap>) => {
      gate.started = true;
      await new Promise<void>((resolve) => { gate.release = resolve; });
      return original(...args);
    }) as typeof createImageBitmap;
  });

  const pngDataUrl = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 2;
    canvas.height = 2;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas unavailable in browser test");
    context.fillStyle = "#ff0000";
    context.fillRect(0, 0, 2, 2);
    return canvas.toDataURL("image/png");
  });
  await page.locator("#referenceFileInput").setInputFiles({
    name: "late-reference.png",
    mimeType: "image/png",
    buffer: Buffer.from(pngDataUrl.split(",")[1], "base64"),
  });
  await expect.poll(() => page.evaluate(() =>
    (window as unknown as { __referenceDecodeGate: { started: boolean } }).__referenceDecodeGate.started
  )).toBe(true);

  await page.locator("#fileMenuBtn").click();
  await page.locator("#sampleProjectBtn").click();
  await expect(page.locator("#projectName")).toHaveValue("Bouncing ball · editable sample");

  await page.evaluate(() => {
    const gate = (window as unknown as { __referenceDecodeGate: { release: (() => void) | null } }).__referenceDecodeGate;
    gate.release?.();
    gate.release = null;
  });

  await expect(page.locator("#referenceList")).toContainText("No reference guides yet.");
  await expect(page.locator("#toast")).toContainText("active project changed");
  await expect(page.locator("#referenceList")).not.toContainText("late-reference");
});

test("Focused workspace groups secondary tools, contextualizes Inspector settings, and tucks away timeline extras", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?autostart=1");

  // Primary tools remain visible; specialist tools open only when needed.
  await expect(page.locator('.toolbar [data-tool="pencil"]')).toBeVisible();
  await expect(page.locator('.toolbar [data-tool="eraser"]')).toBeVisible();
  await expect(page.locator('.toolbar [data-tool="line"]')).toBeHidden();
  await page.locator("#shapeToolGroup > summary").click();
  await expect(page.locator('#shapeToolGroup [data-tool="line"]')).toBeVisible();
  await page.locator('#shapeToolGroup [data-tool="ellipse"]').click();
  await expect(page.locator('.toolbar [data-tool="ellipse"]')).toHaveClass(/active/);
  await expect(page.locator("#shapeToolGroup")).not.toHaveAttribute("open", "");

  // Shape fill settings and bucket settings are independent contextual sections.
  await expect(page.locator('#tabDraw [data-tool-scope="line rectangle ellipse"]')).toBeVisible();
  await expect(page.locator('#tabDraw [data-tool-scope="bucket"]')).toBeHidden();
  await page.locator('.toolbar [data-tool="bucket"]').click();
  await expect(page.locator('#tabDraw [data-tool-scope="bucket"]')).toBeVisible();
  await expect(page.locator('#tabDraw [data-tool-scope="line rectangle ellipse"]')).toBeHidden();
  // Magic Wand is intentionally grouped under Selection tools; open its flyout first.
  await page.locator("#selectionToolGroup > summary").click();
  await expect(page.locator('#selectionToolGroup [data-tool="wand"]')).toBeVisible();
  await page.locator('#selectionToolGroup [data-tool="wand"]').click();
  await expect(page.locator('#tabDraw [data-tool-scope="bucket"]')).toBeHidden();
  await expect(page.locator('#tabDraw [data-tool-scope="text eyedropper pan wand"]')).toBeVisible();

  // Brush presets and specialist parameters are available but collapsed.
  await page.locator('.toolbar [data-tool="pencil"]').click();
  const presetDetails = page.locator('#presetPills').locator("xpath=ancestor::details[1]");
  await expect(presetDetails).not.toHaveAttribute("open", "");
  await presetDetails.locator("summary").click();
  await expect(page.locator("#presetPills .preset-pill").first()).toBeVisible();
  const advancedBrush = page.locator("#tabDraw .inspector-settings-disclosure").nth(1);
  await expect(advancedBrush).not.toHaveAttribute("open", "");
  await advancedBrush.locator("summary").click();
  await expect(page.locator("#stabilizerInput")).toBeVisible();

  // Timeline essentials stay visible; destructive and range actions are grouped.
  await expect(page.locator("#addFrameBtn")).toBeVisible();
  await expect(page.locator("#duplicateFrameBtn")).toBeVisible();
  await expect(page.locator("#deleteFrameBtn")).toBeHidden();
  await page.locator("#timelineFrameActions > summary").click();
  await expect(page.locator("#deleteFrameBtn")).toBeVisible();
  await page.locator("#timelineRangeActions > summary").click();
  await expect(page.locator("#loopInBtn")).toBeVisible();

  // Scene settings open conservatively, exposing only frame essentials by default.
  await page.locator('#inspector [data-tab="scene"]').click();
  await expect(page.locator('#tabScene [data-scene-section="frame"]')).not.toHaveClass(/collapsed/);
  for (const section of ["camera", "rig", "audio", "reference"]) {
    await expect(page.locator(`#tabScene [data-scene-section="${section}"]`)).toHaveClass(/collapsed/);
  }

  // Audio editing actions live in the Timeline strip; Inspector stays focused on preview and mouth pose.
  await page.locator('#tabScene [data-scene-section="audio"] .section-toggle').click();
  await expect(page.locator('#tabScene [data-scene-section="audio"] #importAudioBtn')).toHaveCount(0);
  await expect(page.locator('#tabScene [data-scene-section="audio"] #audioMuteBtn')).toHaveCount(0);
  await expect(page.locator('#tabScene [data-scene-section="audio"] #autoLipSyncBtn')).toHaveCount(0);
  await expect(page.locator("#toggleAudioStripBtn")).toBeVisible();
  await page.locator('.toolbar [data-tool="pan"]').click();
  await expect(page.locator("#contextBar button").filter({ hasText: "Flip View (F)" })).toHaveCount(0);
});
