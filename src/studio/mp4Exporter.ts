import {
  AudioBufferSource,
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  Quality,
} from "mediabunny";

export interface Mp4AudioInput {
  buffer: AudioBuffer;
  offsetFrames: number;
  trimStartSec: number;
  trimEndSec: number;
  volume: number;
}

export interface Mp4ExportOptions {
  width: number;
  height: number;
  fps: number;
  frames: Array<{ duration?: number }>;
  renderFrame: (
    frameIndex: number,
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number
  ) => void;
  audioInputs: Mp4AudioInput[];
  onProgress?: (label: string) => void;
}

export async function mixAudioTracksOffline(
  audioInputs: Mp4AudioInput[],
  fps: number,
  totalDurationSec: number,
  sampleRate = 48000
): Promise<AudioBuffer | null> {
  if (
    !audioInputs.length ||
    totalDurationSec <= 0 ||
    typeof OfflineAudioContext === "undefined"
  ) {
    return null;
  }

  const totalSamples = Math.max(sampleRate, Math.ceil(totalDurationSec * sampleRate));
  const offline = new OfflineAudioContext(2, totalSamples, sampleRate);
  let scheduled = 0;

  for (const input of audioInputs) {
    if (!input.buffer || input.volume <= 0) continue;

    const offsetSec = (input.offsetFrames || 0) / fps;
    const trimStart =
      offsetSec < 0
        ? Math.min(input.trimEndSec, input.trimStartSec + Math.abs(offsetSec))
        : input.trimStartSec;
    const maxAvailable = Math.max(0, input.trimEndSec - trimStart);
    const playDuration = Math.min(
      maxAvailable,
      Math.max(0, totalDurationSec - Math.max(0, offsetSec))
    );

    if (playDuration <= 0.02) continue;

    const source = offline.createBufferSource();
    source.buffer = input.buffer;

    const gain = offline.createGain();
    gain.gain.value = Math.max(0, Math.min(1, input.volume));

    source.connect(gain);
    gain.connect(offline.destination);
    source.start(Math.max(0, offsetSec), trimStart, playDuration);
    scheduled++;
  }

  if (!scheduled) return null;
  return offline.startRendering();
}

export async function exportProjectMp4(
  options: Mp4ExportOptions
): Promise<{ blob: Blob; codecLabel: string; hasAudio: boolean }> {
  if (typeof VideoEncoder === "undefined") {
    throw new Error("WEBCODECS_UNAVAILABLE");
  }

  if (
    !Number.isInteger(options.width) ||
    !Number.isInteger(options.height) ||
    options.width < 2 ||
    options.height < 2 ||
    !Number.isFinite(options.fps) ||
    options.fps < 1 ||
    options.fps > 120 ||
    !Array.isArray(options.frames) ||
    options.frames.length === 0
  ) {
    throw new Error("The project has invalid dimensions, frame rate or frame data.");
  }

  const width = Math.max(2, options.width & ~1);
  const height = Math.max(2, options.height & ~1);
  const fps = options.fps;
  const totalSteps = options.frames.reduce(
    (total, frame) => total + Math.max(1, Math.min(48, Math.round(frame.duration || 1))),
    0
  );
  const totalDurationSec = totalSteps / fps;

  // BufferTarget keeps the encoded MP4 in memory. Estimate its upper-bound
  // working size from the configured video/audio bitrates, not raw RGBA frame
  // dimensions (only the current canvas frame is held by this exporter).
  const estimatedOutputBytes = (totalDurationSec * 5_128_000) / 8;
  if (estimatedOutputBytes > 256 * 1024 * 1024) {
    throw new Error("The estimated MP4 file exceeds the 256 MiB in-memory export limit. Export a shorter section or smaller canvas.");
  }

  const mixedAudio = await mixAudioTracksOffline(
    options.audioInputs,
    fps,
    totalDurationSec,
    48000
  );

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext("2d", { alpha: false });
  if (!context) {
    canvas.width = 0;
    canvas.height = 0;
    throw new Error("Could not create MP4 render canvas.");
  }

  const target = new BufferTarget();
  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: false }),
    target,
  });

  const videoSource = new CanvasSource(canvas, {
    codec: "avc",
    quality: new Quality({ bitrate: 5_000_000 }),
  });
  output.addVideoTrack(videoSource, { frameRate: fps });

  let audioSource: AudioBufferSource | null = null;
  let hasAudio = false;

  if (mixedAudio && typeof AudioEncoder !== "undefined") {
    try {
      const supported = await AudioEncoder.isConfigSupported({
        codec: "mp4a.40.2",
        numberOfChannels: 2,
        sampleRate: 48000,
        bitrate: 128_000,
      });
      if (supported.supported) {
        audioSource = new AudioBufferSource({
          codec: "aac",
          quality: new Quality({ bitrate: 128_000 }),
        });
        output.addAudioTrack(audioSource);
        hasAudio = true;
      }
    } catch {
      // Some browser/device combinations can encode H.264 but not AAC.
      // Continue with a valid video-only MP4 and report that audio was omitted.
      audioSource = null;
      hasAudio = false;
    }
  }

  let started = false;
  try {
    await output.start();
    started = true;

    if (audioSource && mixedAudio) {
      options.onProgress?.("MP4 · preparing audio…");
      await audioSource.add(mixedAudio);
      audioSource.close();
    }

    let step = 0;
    for (let frameIndex = 0; frameIndex < options.frames.length; frameIndex++) {
      options.onProgress?.(`MP4 · frame ${frameIndex + 1}/${options.frames.length}`);

      context.clearRect(0, 0, width, height);
      options.renderFrame(frameIndex, context, width, height);

      const exposure = Math.max(
        1,
        Math.min(48, Math.round(options.frames[frameIndex]?.duration || 1))
      );

      for (let heldFrame = 0; heldFrame < exposure; heldFrame++) {
        // Derive timestamps from the absolute step index to avoid cumulative rounding drift.
        const timestamp = step / fps;
        const nextTimestamp = (step + 1) / fps;
        await videoSource.add(timestamp, nextTimestamp - timestamp);
        step++;
      }

      if (frameIndex % 3 === 2) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
    }

    videoSource.close();
    await output.finalize();

    const buffer = target.buffer;
    if (!buffer || buffer.byteLength === 0) {
      throw new Error("The MP4 encoder completed without producing a file.");
    }

    return {
      blob: new Blob([buffer], { type: "video/mp4" }),
      codecLabel: "H.264",
      hasAudio,
    };
  } catch (error) {
    if (started) {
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
