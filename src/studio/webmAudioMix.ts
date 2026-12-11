export interface ScheduledAudioSegment {
  trackId: string;
  timelineStartSec: number;
  bufferStartSec: number;
  durationSec: number;
  volume: number;
}

export interface AudioBufferView {
  sampleRate: number;
  length: number;
  numberOfChannels: number;
  getChannelData(channel: number): Float32Array;
}

/**
 * Mixes one bounded output-audio slice into planar stereo float samples.
 * The returned array stores all left samples followed by all right samples.
 * Source buffers are read in place; no project-length PCM buffer is allocated.
 */
export function mixAudioChunk(
  schedule: readonly ScheduledAudioSegment[],
  buffers: ReadonlyMap<string, AudioBufferView>,
  startSample: number,
  frameCount: number,
  outputSampleRate = 48_000,
  masterVolume = 1
): Float32Array {
  if (
    !Number.isSafeInteger(startSample) || startSample < 0 ||
    !Number.isSafeInteger(frameCount) || frameCount < 0 ||
    !Number.isFinite(outputSampleRate) || outputSampleRate <= 0
  ) {
    throw new RangeError("Audio chunk dimensions or sample rate are invalid.");
  }

  const output = new Float32Array(frameCount * 2);
  if (frameCount === 0 || schedule.length === 0) return output;

  const left = output.subarray(0, frameCount);
  const right = output.subarray(frameCount);
  const volumeScale = Number.isFinite(masterVolume)
    ? Math.max(0, Math.min(1, masterVolume))
    : 0;
  if (volumeScale <= 0) return output;

  const chunkEndSample = startSample + frameCount;
  const epsilon = 1e-9;

  for (const segment of schedule) {
    const buffer = buffers.get(segment.trackId);
    if (
      !buffer ||
      !Number.isFinite(buffer.sampleRate) || buffer.sampleRate <= 0 ||
      !Number.isSafeInteger(buffer.length) || buffer.length <= 0 ||
      !Number.isInteger(buffer.numberOfChannels) || buffer.numberOfChannels <= 0 ||
      !Number.isFinite(segment.timelineStartSec) ||
      !Number.isFinite(segment.bufferStartSec) ||
      !Number.isFinite(segment.durationSec) || segment.durationSec <= 0 ||
      !Number.isFinite(segment.volume) || segment.volume <= 0
    ) {
      continue;
    }

    const segmentEndSec = segment.timelineStartSec + segment.durationSec;
    const firstSample = Math.max(
      startSample,
      Math.ceil(segment.timelineStartSec * outputSampleRate - epsilon)
    );
    const endSample = Math.min(
      chunkEndSample,
      Math.ceil(segmentEndSec * outputSampleRate - epsilon)
    );
    if (endSample <= firstSample) continue;

    const channel0 = buffer.getChannelData(0);
    const channel1 = buffer.numberOfChannels > 1
      ? buffer.getChannelData(1)
      : channel0;
    const gain = Math.max(0, Math.min(1, segment.volume)) * volumeScale;
    if (gain <= 0) continue;

    for (let globalSample = firstSample; globalSample < endSample; globalSample++) {
      const timelineSec = globalSample / outputSampleRate;
      const sourcePosition =
        (segment.bufferStartSec + timelineSec - segment.timelineStartSec) *
        buffer.sampleRate;
      if (!Number.isFinite(sourcePosition) || sourcePosition < 0 || sourcePosition >= buffer.length) {
        continue;
      }

      const sourceIndex = Math.floor(sourcePosition);
      const nextIndex = Math.min(sourceIndex + 1, buffer.length - 1);
      const fraction = sourcePosition - sourceIndex;
      const sampleLeft = channel0[sourceIndex] +
        (channel0[nextIndex] - channel0[sourceIndex]) * fraction;
      const sampleRight = channel1[sourceIndex] +
        (channel1[nextIndex] - channel1[sourceIndex]) * fraction;
      const localSample = globalSample - startSample;
      left[localSample] += sampleLeft * gain;
      right[localSample] += sampleRight * gain;
    }
  }

  // Clamp only after all sources have been summed, preserving the relative
  // contribution of overlapping tracks until the final output sample.
  for (let index = 0; index < frameCount; index++) {
    left[index] = Math.max(-1, Math.min(1, left[index]));
    right[index] = Math.max(-1, Math.min(1, right[index]));
  }
  return output;
}
