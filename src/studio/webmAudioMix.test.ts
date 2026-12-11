import test from "node:test";
import assert from "node:assert/strict";
import { mixAudioChunk } from "./webmAudioMix";

function assertSamples(actual: Float32Array, expected: number[]) {
  assert.equal(actual.length, expected.length);
  for (let index = 0; index < expected.length; index++) {
    assert.ok(
      Math.abs(actual[index] - expected[index]) < 1e-6,
      `Sample ${index}: expected ${expected[index]}, received ${actual[index]}.`
    );
  }
}

function makeBuffer(
  sampleRate: number,
  channels: Float32Array[]
) {
  return {
    sampleRate,
    length: channels[0]?.length ?? 0,
    numberOfChannels: channels.length,
    getChannelData(channel: number) {
      const data = channels[channel];
      if (!data) throw new RangeError("Channel does not exist.");
      return data;
    },
  };
}

test("mixAudioChunk writes timestamped mono audio into planar stereo output", () => {
  const buffer = makeBuffer(4, [
    new Float32Array([0.25, 0.5, 0.75, 1]),
  ]);
  const mixed = mixAudioChunk(
    [{
      trackId: "mono",
      timelineStartSec: 0.25,
      bufferStartSec: 0,
      durationSec: 0.5,
      volume: 0.5,
    }],
    new Map([["mono", buffer]]),
    0,
    4,
    4,
    0.5
  );

  assertSamples(mixed, [
    0, 0.0625, 0.125, 0,
    0, 0.0625, 0.125, 0,
  ]);
});

test("mixAudioChunk resamples source buffers and clips segments at chunk boundaries", () => {
  const buffer = makeBuffer(2, [
    new Float32Array([0, 0.5, 1, 0.5]),
    new Float32Array([0.2, 0.4, 0.6, 0.8]),
  ]);
  const mixed = mixAudioChunk(
    [{
      trackId: "stereo",
      timelineStartSec: 0.25,
      bufferStartSec: 0,
      durationSec: 1,
      volume: 1,
    }],
    new Map([["stereo", buffer]]),
    1,
    4,
    4,
    1
  );

  assert.deepEqual(Array.from(mixed), [
    0, 0.25, 0.5, 0.75,
    0.2, 0.3, 0.4, 0.5,
  ]);
});

test("mixAudioChunk sums overlapping tracks and clamps the final output", () => {
  const buffer = makeBuffer(4, [
    new Float32Array([0.8, 0.8, 0.8, 0.8]),
  ]);
  const segment = {
    trackId: "tone",
    timelineStartSec: 0,
    bufferStartSec: 0,
    durationSec: 1,
    volume: 1,
  };
  const mixed = mixAudioChunk(
    [segment, { ...segment }],
    new Map([["tone", buffer]]),
    0,
    4,
    4,
    1
  );

  assert.deepEqual(Array.from(mixed), [
    1, 1, 1, 1,
    1, 1, 1, 1,
  ]);
});
