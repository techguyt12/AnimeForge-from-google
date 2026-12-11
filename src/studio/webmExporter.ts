import {
  AudioSample,
  AudioSampleSource,
  BufferTarget,
  CanvasSource,
  Output,
  Quality,
  WebMOutputFormat,
  canEncodeAudio,
  canEncodeVideo,
} from "mediabunny";
import { buildAudioPlaybackSchedule } from "./logic";
import { mixAudioChunk } from "./webmAudioMix";

export interface WebMAudioInput {
  id: string;
  buffer: AudioBuffer;
  offsetFrames: number;
  trimStartSec: number;
  trimEndSec: number;
  volume: number;
  muted: boolean;
}

export interface WebMExportOptions {
  width: number;
  height: number;
  fps: number;
  frames: Array<{ duration?: number }>;
  renderFrame: (
    frameIndex: number,
    context: CanvasRenderingContext2D,
    width: number,
    height: number
  ) => void;
  audioInputs: WebMAudioInput[];
  masterVolume: number;
  audioMuted?: boolean;
  onProgress?: (label: string) => void;
}

const OUTPUT_SAMPLE_RATE = 48_000;
const OUTPUT_CHANNELS = 2;
const AUDIO_CHUNK_FRAMES = OUTPUT_SAMPLE_RATE * 2;
const VIDEO_BITRATE = 5_000_000;
const AUDIO_BITRATE = 128_000;

export async function exportProjectWebM(
  options: WebMExportOptions
): Promise<{ blob: Blob; hasAudio: boolean; codecLabel: string }> {
  if (
    !Number.isInteger(options.width) || options.width < 2 ||
    !Number.isInteger(options.height) || options.height < 2 ||
    !Number.isFinite(options.fps) || options.fps < 1 || options.fps > 120 ||
    !Array.isArray(options.frames) || options.frames.length === 0
  ) {
    throw new Error("The project has invalid dimensions, frame rate or frame data.");
  }

  const width = Math.max(2, options.width & ~1);
  const height = Math.max(2, options.height & ~1);
  const fps = options.fps;
  const exposures = options.frames.map((frame) =>
    Math.max(1, Math.min(48, Math.round(frame.duration || 1)))
  );
  const totalFrames = exposures.reduce((total, exposure) => total + exposure, 0);
  const totalDurationSec = totalFrames / fps;
  if (!Number.isFinite(totalDurationSec) || totalDurationSec <= 0) {
    throw new Error("The project has an invalid export duration.");
  }

  const masterVolume = Number.isFinite(options.masterVolume)
    ? Math.max(0, Math.min(1, options.masterVolume))
    : 0;
  const playableInputs = options.audioMuted || masterVolume <= 0
    ? []
    : options.audioInputs.filter((input) =>
        input && input.id && input.buffer && !input.muted
      );
  const tracks = playableInputs.map((input) => ({
    id: input.id,
    durationSec: input.buffer.duration,
    offsetFrames: input.offsetFrames,
    trimStartSec: input.trimStartSec,
    trimEndSec: input.trimEndSec,
    volume: input.volume,
    muted: input.muted,
  }));
  const audioSchedule = buildAudioPlaybackSchedule(tracks, fps, 0, totalDurationSec);
  const buffers = new Map(playableInputs.map((input) => [input.id, input.buffer]));
  const hasAudio = audioSchedule.length > 0;

  const videoQuality = new Quality({ bitrate: VIDEO_BITRATE });
  const audioQuality = new Quality({ bitrate: AUDIO_BITRATE });
  const videoCodec = await canEncodeVideo("vp9", {
    width,
    height,
    frameRate: fps,
    quality: videoQuality,
    latencyMode: "quality",
  })
    ? "vp9"
    : await canEncodeVideo("vp8", {
        width,
        height,
        frameRate: fps,
        quality: videoQuality,
        latencyMode: "quality",
      })
      ? "vp8"
      : null;

  if (!videoCodec) {
    throw new Error("WEBCODECS_UNAVAILABLE");
  }
  if (
    hasAudio &&
    !(await canEncodeAudio("opus", {
      numberOfChannels: OUTPUT_CHANNELS,
      sampleRate: OUTPUT_SAMPLE_RATE,
      quality: audioQuality,
    }))
  ) {
    throw new Error("WEBCODECS_UNAVAILABLE");
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) {
    canvas.width = 0;
    canvas.height = 0;
    throw new Error("Could not create the WebM render canvas.");
  }

  const target = new BufferTarget();
  const output = new Output({
    format: new WebMOutputFormat(),
    target,
  });
  const videoSource = new CanvasSource(canvas, {
    codec: videoCodec,
    quality: videoQuality,
    latencyMode: "quality",
  });
  output.addVideoTrack(videoSource, { frameRate: fps });

  const audioSource = hasAudio
    ? new AudioSampleSource({
        codec: "opus",
        quality: audioQuality,
      })
    : null;
  if (audioSource) output.addAudioTrack(audioSource);

  let outputStarted = false;
  let videoClosed = false;
  let audioClosed = false;

  try {
    await output.start();
    outputStarted = true;

    if (audioSource) {
      const totalAudioFrames = Math.round(totalDurationSec * OUTPUT_SAMPLE_RATE);
      const chunkCount = Math.ceil(totalAudioFrames / AUDIO_CHUNK_FRAMES);
      for (let chunkIndex = 0; chunkIndex < chunkCount; chunkIndex++) {
        const startSample = chunkIndex * AUDIO_CHUNK_FRAMES;
        const frameCount = Math.min(
          AUDIO_CHUNK_FRAMES,
          totalAudioFrames - startSample
        );
        const data = mixAudioChunk(
          audioSchedule,
          buffers,
          startSample,
          frameCount,
          OUTPUT_SAMPLE_RATE,
          masterVolume
        );
        const sample = new AudioSample({
          data,
          format: "f32-planar",
          numberOfChannels: OUTPUT_CHANNELS,
          sampleRate: OUTPUT_SAMPLE_RATE,
          timestamp: startSample / OUTPUT_SAMPLE_RATE,
        });
        try {
          await audioSource.add(sample);
        } finally {
          sample.close();
        }
        options.onProgress?.(`WebM · audio ${chunkIndex + 1}/${chunkCount}`);
      }
      audioSource.close();
      audioClosed = true;
    }

    let elapsedFrames = 0;
    for (let frameIndex = 0; frameIndex < options.frames.length; frameIndex++) {
      options.onProgress?.(`WebM · frame ${frameIndex + 1}/${options.frames.length}`);
      context.clearRect(0, 0, width, height);
      options.renderFrame(frameIndex, context, width, height);

      const exposure = exposures[frameIndex];
      const timestamp = elapsedFrames / fps;
      const duration = exposure / fps;
      // WebM stores variable frame durations, so one encoded sample per
      // project frame preserves held cels without duplicating identical frames.
      await videoSource.add(timestamp, duration);
      elapsedFrames += exposure;

      if (frameIndex % 3 === 2) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
    }

    videoSource.close();
    videoClosed = true;
    await output.finalize();

    const result = target.buffer;
    if (!result || result.byteLength === 0) {
      throw new Error("The WebM encoder completed without producing a file.");
    }
    return {
      blob: new Blob([result], { type: "video/webm" }),
      hasAudio,
      codecLabel: videoCodec.toUpperCase(),
    };
  } catch (error) {
    if (!videoClosed) {
      try {
        videoSource.close();
      } catch {
        // Preserve the original export failure.
      }
    }
    if (audioSource && !audioClosed) {
      try {
        audioSource.close();
      } catch {
        // Preserve the original export failure.
      }
    }
    if (outputStarted) {
      try {
        await output.cancel();
      } catch {
        // Preserve the original export failure.
      }
    }
    throw error;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
