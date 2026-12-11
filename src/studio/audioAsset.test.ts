import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_AUDIO_ASSET_BYTES,
  parseAudioAssetRecord,
  type AudioAssetRecord,
} from "./domain/audioAsset";

function validAsset(overrides: Partial<AudioAssetRecord> = {}): AudioAssetRecord {
  const blob = new Blob(["audio-data"], { type: "audio/wav" });
  return {
    assetId: "audio_asset_1",
    name: "intro.wav",
    mimeType: "audio/wav",
    size: blob.size,
    sha256: "a".repeat(64),
    createdAt: "2026-12-11T12:00:00.000Z",
    updatedAt: "2026-12-11T12:00:00.000Z",
    blob,
    ...overrides,
  };
}

test("audio asset parser returns the known record shape for valid stored data", () => {
  const asset = validAsset();
  const parsed = parseAudioAssetRecord({
    ...asset,
    unexpected: "must not escape the storage boundary",
  });

  assert.deepEqual(parsed, asset);
  assert.equal(Object.prototype.hasOwnProperty.call(parsed ?? {}, "unexpected"), false);
});

test("audio asset parser rejects non-record values", () => {
  assert.equal(parseAudioAssetRecord(null), null);
  assert.equal(parseAudioAssetRecord(undefined), null);
  assert.equal(parseAudioAssetRecord([]), null);
  assert.equal(parseAudioAssetRecord("audio"), null);
});

test("audio asset parser rejects invalid IDs and names", () => {
  const asset = validAsset();

  assert.equal(parseAudioAssetRecord({ ...asset, assetId: "../audio" }), null);
  assert.equal(parseAudioAssetRecord({ ...asset, assetId: "x".repeat(81) }), null);
  assert.equal(parseAudioAssetRecord({ ...asset, name: "" })?.name, "audio");
  assert.equal(parseAudioAssetRecord({ ...asset, name: "   " })?.name, "audio");
  assert.equal(parseAudioAssetRecord({ ...asset, name: "x".repeat(181) }), null);
});

test("audio asset parser rejects empty, mismatched, and oversized blobs", () => {
  const asset = validAsset();
  const emptyBlob = new Blob([], { type: "audio/wav" });
  assert.equal(parseAudioAssetRecord({
    ...asset,
    blob: emptyBlob,
    size: emptyBlob.size,
  }), null);

  assert.equal(parseAudioAssetRecord({ ...asset, size: asset.size + 1 }), null);

  const oversizedBlob = new Proxy(new Blob(["x"]), {
    get(target, property) {
      if (property === "size") return MAX_AUDIO_ASSET_BYTES + 1;
      return Reflect.get(target, property, target);
    },
  });
  assert.equal(parseAudioAssetRecord({
    ...asset,
    blob: oversizedBlob,
    size: MAX_AUDIO_ASSET_BYTES + 1,
  }), null);
});

test("audio asset parser rejects malformed MIME types and checksums", () => {
  const asset = validAsset();

  assert.equal(parseAudioAssetRecord({ ...asset, mimeType: "" }), null);
  assert.equal(parseAudioAssetRecord({ ...asset, mimeType: "not-a-mime-type" }), null);
  assert.equal(parseAudioAssetRecord({ ...asset, mimeType: "audio/webm;codecs" }), null);
  assert.equal(
    parseAudioAssetRecord({ ...asset, mimeType: "audio/webm;codecs=opus" })?.mimeType,
    "audio/webm;codecs=opus"
  );
  assert.equal(
    parseAudioAssetRecord({ ...asset, mimeType: "video/webm; codecs=vp9,opus" })?.mimeType,
    "video/webm; codecs=vp9,opus"
  );
  assert.equal(parseAudioAssetRecord({ ...asset, sha256: "abc123" }), null);
});

test("audio asset parser rejects missing and unparsable timestamps", () => {
  const asset = validAsset();

  assert.equal(parseAudioAssetRecord({ ...asset, createdAt: "" }), null);
  assert.equal(parseAudioAssetRecord({ ...asset, updatedAt: "not-a-date" }), null);
  assert.equal(parseAudioAssetRecord({ ...asset, createdAt: "x".repeat(65) }), null);
});
