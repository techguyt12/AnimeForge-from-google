import test from "node:test";
import assert from "node:assert/strict";
import { createStoredZip, readStoredZip } from "./projectPackage";

test("stored ZIP archives round-trip UTF-8 names and binary payloads", async () => {
  const text = new TextEncoder().encode("AnimeForge portable project");
  const audio = Uint8Array.from([0, 1, 2, 3, 127, 128, 254, 255]);
  const archive = await createStoredZip([
    { name: "project.json", blob: new Blob([text]) },
    { name: "assets/audio/audio-a1.wav", blob: new Blob([audio]) },
    { name: "notes/scene-α.txt", blob: new Blob(["Frame notes"]) },
  ]);
  const entries = await readStoredZip(archive);
  assert.equal(new TextDecoder().decode(entries.get("project.json")), "AnimeForge portable project");
  assert.deepEqual([...entries.get("assets/audio/audio-a1.wav")!], [...audio]);
  assert.equal(new TextDecoder().decode(entries.get("notes/scene-α.txt")), "Frame notes");
});

test("stored ZIP reader rejects a corrupted payload checksum", async () => {
  const archive = await createStoredZip([{ name: "project.json", blob: new Blob(["{}"]) }]);
  const bytes = new Uint8Array(await archive.arrayBuffer());
  bytes[42] ^= 0xff;
  await assert.rejects(() => readStoredZip(new Blob([bytes])), /CRC check/);
});

test("stored ZIP builder rejects unsafe and duplicate paths", async () => {
  await assert.rejects(
    () => createStoredZip([{ name: "../project.json", blob: new Blob(["{}"]) }]),
    /unsafe file path/
  );
  await assert.rejects(
    () => createStoredZip([
      { name: "project.json", blob: new Blob(["{}"]) },
      { name: "project.json", blob: new Blob(["{}"]) },
    ]),
    /duplicate file paths/
  );
});

test("stored ZIP reader rejects compressed entries it does not support", async () => {
  const archive = await createStoredZip([{ name: "project.json", blob: new Blob(["{}"]) }]);
  const bytes = new Uint8Array(await archive.arrayBuffer());
  const view = new DataView(bytes.buffer);
  // The compression method appears in both the local and central headers.
  view.setUint16(8, 8, true);
  const central = bytes.findIndex((value, index) =>
    value === 0x50 && bytes[index + 1] === 0x4b && bytes[index + 2] === 0x01 && bytes[index + 3] === 0x02
  );
  assert.ok(central > 0);
  view.setUint16(central + 10, 8, true);
  await assert.rejects(() => readStoredZip(new Blob([bytes])), /unsupported or invalid ZIP entry/);
});


test("portable package preserves transparent raster artwork bytes", async () => {
  const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 1, 2, 3, 4, 5]);
  const archive = await createStoredZip([
    { name: "project.json", blob: new Blob([JSON.stringify({ schema_version: 2, rasterAssets: [{ id: "art-1" }] })]) },
    { name: "assets/artwork/art-1.png", blob: new Blob([png], { type: "image/png" }) },
  ]);
  const entries = await readStoredZip(archive);
  assert.deepEqual([...entries.get("assets/artwork/art-1.png")!], [...png]);
  assert.equal(entries.has("project.json"), true);
});
