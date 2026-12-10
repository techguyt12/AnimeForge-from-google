import { ArrayBufferTarget, Muxer } from "mp4-muxer";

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
  renderFrame: (frameIndex: number, ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  audioInputs: Mp4AudioInput[];
  onProgress?: (label: string) => void;
}

export async function mixAudioTracksOffline(
  audioInputs: Mp4AudioInput[],
  fps: number,
  totalDurationSec: number,
  sampleRate = 48000
): Promise<AudioBuffer | null> {
  if (!audioInputs.length || totalDurationSec <= 0 || typeof OfflineAudioContext === "undefined") {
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
    const maxAvail = Math.max(0, input.trimEndSec - trimStart);
    const playDur = Math.min(maxAvail, Math.max(0, totalDurationSec - Math.max(0, offsetSec)));
    if (playDur <= 0.02) continue;

    const src = offline.createBufferSource();
    src.buffer = input.buffer;
    const gain = offline.createGain();
    gain.gain.value = Math.max(0, Math.min(1, input.volume));
    src.connect(gain);
    gain.connect(offline.destination);
    src.start(Math.max(0, offsetSec), trimStart, playDur);
    scheduled++;
  }

  if (!scheduled) return null;
  return await offline.startRendering();
}

export async function exportProjectMp4(
  options: Mp4ExportOptions
): Promise<{ blob: Blob; codecLabel: string; hasAudio: boolean }> {
  if (typeof VideoEncoder === "undefined" || typeof VideoFrame === "undefined") {
    throw new Error("WEBCODECS_UNAVAILABLE");
  }

  const evenW = Math.max(32, options.width & ~1);
  const evenH = Math.max(32, options.height & ~1);
  const fps = Math.max(1, options.fps);

  const videoCandidates: Array<{ muxerCodec: "avc" | "vp9" | "av1"; webCodec: string; label: string }> = [
    { muxerCodec: "avc", webCodec: "avc1.4d002a", label: "H.264" },
    { muxerCodec: "avc", webCodec: "avc1.42001f", label: "H.264" },
    { muxerCodec: "vp9", webCodec: "vp09.00.10.08", label: "VP9" },
    { muxerCodec: "av1", webCodec: "av01.0.04M.08", label: "AV1" },
  ];

  let selectedVideo: { muxerCodec: "avc" | "vp9" | "av1"; webCodec: string; label: string } | null = null;
  for (const cand of videoCandidates) {
    try {
      const sup = await VideoEncoder.isConfigSupported({
        codec: cand.webCodec,
        width: evenW,
        height: evenH,
        bitrate: 5_000_000,
        framerate: fps,
      });
      if (sup.supported) {
        selectedVideo = cand;
        break;
      }
    } catch {
      // try next candidate
    }
  }

  if (!selectedVideo) {
    throw new Error("WEBCODECS_UNAVAILABLE");
  }

  const totalSteps = options.frames.reduce((n, f) => n + Math.max(1, f.duration || 1), 0);
  const totalDurationSec = totalSteps / fps;
  const mixedAudio = await mixAudioTracksOffline(options.audioInputs, fps, totalDurationSec, 48000);

  let selectedAudio: { muxerCodec: "aac" | "opus"; webCodec: string } | null = null;
  if (mixedAudio && typeof AudioEncoder !== "undefined" && typeof AudioData !== "undefined") {
    const audioCandidates: Array<{ muxerCodec: "aac" | "opus"; webCodec: string }> =
      selectedVideo.muxerCodec === "avc"
        ? [
            { muxerCodec: "aac", webCodec: "mp4a.40.2" },
            { muxerCodec: "opus", webCodec: "opus" },
          ]
        : [
            { muxerCodec: "opus", webCodec: "opus" },
            { muxerCodec: "aac", webCodec: "mp4a.40.2" },
          ];
    for (const ac of audioCandidates) {
      try {
        const sup = await AudioEncoder.isConfigSupported({
          codec: ac.webCodec,
          numberOfChannels: 2,
          sampleRate: 48000,
          bitrate: 128_000,
        });
        if (sup.supported) {
          selectedAudio = ac;
          break;
        }
      } catch {
        // try next
      }
    }
  }

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: selectedVideo.muxerCodec,
      width: evenW,
      height: evenH,
      frameRate: fps,
    },
    ...(selectedAudio
      ? {
          audio: {
            codec: selectedAudio.muxerCodec,
            numberOfChannels: 2,
            sampleRate: 48000,
          },
        }
      : {}),
    fastStart: "in-memory",
  });

  let encodeError: Error | null = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (err) => {
      encodeError = err instanceof Error ? err : new Error(String(err));
    },
  });

  videoEncoder.configure({
    codec: selectedVideo.webCodec,
    width: evenW,
    height: evenH,
    bitrate: 5_000_000,
    framerate: fps,
  });

  let audioEncoder: AudioEncoder | null = null;
  if (selectedAudio && mixedAudio) {
    audioEncoder = new AudioEncoder({
      output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
      error: (err) => {
        encodeError = err instanceof Error ? err : new Error(String(err));
      },
    });
    audioEncoder.configure({
      codec: selectedAudio.webCodec,
      numberOfChannels: 2,
      sampleRate: 48000,
      bitrate: 128_000,
    });
  }

  const canvas = document.createElement("canvas");
  canvas.width = evenW;
  canvas.height = evenH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not create MP4 render canvas.");

  try {
    const frameDurUs = Math.round(1_000_000 / fps);
    let step = 0;

    for (let i = 0; i < options.frames.length; i++) {
      if (encodeError) throw encodeError;
      options.onProgress?.(`MP4 ${i + 1}/${options.frames.length}`);
      options.renderFrame(i, ctx, evenW, evenH);
      const holdCount = Math.max(1, options.frames[i]?.duration || 1);
      for (let h = 0; h < holdCount; h++) {
        const tsUs = step * frameDurUs;
        const vf = new VideoFrame(canvas, { timestamp: tsUs, duration: frameDurUs });
        videoEncoder.encode(vf, { keyFrame: step % Math.max(12, fps) === 0 });
        vf.close();
        step++;
      }
      if (i % 4 === 3) await new Promise((r) => setTimeout(r, 0));
    }

    if (audioEncoder && mixedAudio) {
      options.onProgress?.("Muxing audio…");
      const left = mixedAudio.getChannelData(0);
      const right = mixedAudio.numberOfChannels > 1 ? mixedAudio.getChannelData(1) : left;
      const chunkSamples = 1024;
      for (let offset = 0; offset < mixedAudio.length; offset += chunkSamples) {
        if (encodeError) throw encodeError;
        const len = Math.min(chunkSamples, mixedAudio.length - offset);
        const planar = new Float32Array(len * 2);
        planar.set(left.subarray(offset, offset + len), 0);
        planar.set(right.subarray(offset, offset + len), len);
        const audioData = new AudioData({
          format: "f32-planar",
          sampleRate: 48000,
          numberOfFrames: len,
          numberOfChannels: 2,
          timestamp: Math.round((offset / 48000) * 1_000_000),
          data: planar,
        });
        audioEncoder.encode(audioData);
        audioData.close();
      }
      await audioEncoder.flush();
      audioEncoder.close();
    }

    await videoEncoder.flush();
    videoEncoder.close();
    if (encodeError) throw encodeError;
    muxer.finalize();

    return {
      blob: new Blob([target.buffer], { type: "video/mp4" }),
      codecLabel: selectedVideo.label,
      hasAudio: Boolean(audioEncoder && mixedAudio),
    };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    try {
      if (videoEncoder.state !== "closed") videoEncoder.close();
    } catch {}
    try {
      if (audioEncoder && audioEncoder.state !== "closed") audioEncoder.close();
    } catch {}
  }
}
