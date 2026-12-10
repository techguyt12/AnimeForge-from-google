import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import WebSocket from "ws";

test("Studio boots without page errors and exposes its primary workspace", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.goto("/");
  await expect(page.locator("#stageCanvas")).toBeVisible();
  await expect(page.locator("#projectName")).toBeVisible();
  await expect(page.locator("#saveProjectBtn")).toBeVisible();
  await expect(page.locator("#exportMenuBtn")).toBeVisible();
  const brandLogo = page.locator(".brand-logo");
  await expect(brandLogo).toBeVisible();
  expect(await brandLogo.evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await expect(page.locator(".brand-wordmark")).toContainText("AnimeForge");
  await expect(page.locator(".brand-copy")).toContainText("2D Animation Studio");

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(brandLogo).toBeVisible();
  expect(await brandLogo.evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await expect(page.locator(".brand-copy")).toBeHidden();

  expect(pageErrors).toEqual([]);
});

test("sample project can be saved and imported without losing its frames", async ({ page }) => {
  await page.goto("/");

  await page.locator("#fileMenuBtn").click();
  await page.locator("#sampleProjectBtn").click();
  await expect(page.locator("#currentFrameLabel")).toHaveText("1 / 8");

  const downloadPromise = page.waitForEvent("download");
  await page.locator("#saveProjectBtn").click();
  const download = await downloadPromise;

  expect(download.suggestedFilename()).toMatch(/\.animeforge\.json$/);
  const filePath = await download.path();
  expect(filePath).not.toBeNull();

  const raw = await readFile(filePath!);
  const project = JSON.parse(raw.toString("utf8"));
  expect(project.schema).toBe("animeforge.drawing-project");
  expect(project.frames).toHaveLength(8);

  await page.locator("#fileMenuBtn").click();
  await page.locator("#openProjectBtn").click();
  await page.locator("#openProjectInput").setInputFiles(filePath!);
  await expect(page.locator("#currentFrameLabel")).toHaveText("1 / 8");
});

test("MP4 export creates an MP4 container when H.264 WebCodecs is available", async ({ page }) => {
  await page.goto("/");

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
  await page.goto("/");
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

  await page.locator("#toggleXSheetBtn").click();
  await expect(page.locator("#xsheetPanel")).toBeVisible();
  await expect(page.locator("#xsheetPanel")).toContainText("2.5D Camera");
  await expect(page.locator("#xsheetPanel")).toContainText("IK Rig / Mouth");
});
