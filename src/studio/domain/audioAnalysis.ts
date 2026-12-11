import { VisemeShape } from "./constants";

export interface AudioClipTiming {
  durationSec: number;
  offsetFrames?: number;
  trimStartSec?: number;
  trimEndSec?: number;
}

export function clampAudioClip(
  clip: AudioClipTiming,
  maxOffsetFrames = 2000
): { durationSec: number; offsetFrames: number; trimStartSec: number; trimEndSec: number; playableSec: number } {
  const dur = Math.max(0, Number(clip.durationSec) || 0);
  const offsetFrames = Math.max(-maxOffsetFrames, Math.min(maxOffsetFrames, Math.round(clip.offsetFrames || 0)));
  const trimStartSec = Math.max(0, Math.min(Math.max(0, dur - 0.05), Number(clip.trimStartSec) || 0));
  const rawEnd = clip.trimEndSec !== undefined && Number.isFinite(clip.trimEndSec) ? Number(clip.trimEndSec) : dur;
  const trimEndSec = Math.max(Math.min(dur, trimStartSec + 0.05), Math.min(dur, rawEnd));
  return {
    durationSec: dur,
    offsetFrames,
    trimStartSec,
    trimEndSec,
    playableSec: Math.max(0, trimEndSec - trimStartSec),
  };
}

export function audioSampleTimeForFrame(
  frameIndex: number,
  frames: Array<{ duration?: number }>,
  fps: number,
  clip: AudioClipTiming
): number | null {
  if (!frames.length || fps <= 0 || clip.durationSec <= 0) return null;
  const norm = clampAudioClip(clip);
  let timelineFrames = 0;
  const maxIdx = Math.max(0, Math.min(frames.length - 1, frameIndex));
  for (let i = 0; i < maxIdx; i++) {
    timelineFrames += frames[i]?.duration || 1;
  }
  const timelineSec = (timelineFrames - norm.offsetFrames) / fps;
  const bufSec = norm.trimStartSec + timelineSec;
  if (bufSec < norm.trimStartSec || bufSec >= norm.trimEndSec) return null;
  return bufSec;
}

export interface AudioPlaybackTrack extends AudioClipTiming {
  id: string;
  volume?: number;
  muted?: boolean;
}

export interface AudioPlaybackScheduleEntry {
  trackId: string;
  timelineStartSec: number;
  bufferStartSec: number;
  durationSec: number;
  volume: number;
}

export function buildAudioPlaybackSchedule(
  tracks: readonly AudioPlaybackTrack[],
  fps: number,
  rangeStartSec: number,
  rangeEndSec: number
): AudioPlaybackScheduleEntry[] {
  if (
    !Number.isFinite(fps) || fps <= 0 ||
    !Number.isFinite(rangeStartSec) || !Number.isFinite(rangeEndSec) ||
    rangeEndSec <= rangeStartSec
  ) return [];

  const rangeStart = Math.max(0, rangeStartSec);
  const rangeEnd = Math.max(rangeStart, rangeEndSec);
  if (rangeEnd <= rangeStart) return [];

  const schedule: AudioPlaybackScheduleEntry[] = [];
  for (const track of tracks) {
    if (!track || track.muted || !track.id) continue;
    const volume = Number.isFinite(track.volume) ? Math.max(0, Math.min(1, Number(track.volume))) : 1;
    if (volume <= 0) continue;

    const clip = clampAudioClip(track);
    if (clip.durationSec <= 0 || clip.playableSec <= 0) continue;

    const clipStartSec = clip.offsetFrames / fps;
    const clipEndSec = clipStartSec + clip.playableSec;
    const segmentStartSec = Math.max(rangeStart, clipStartSec);
    const segmentEndSec = Math.min(rangeEnd, clipEndSec);
    const durationSec = segmentEndSec - segmentStartSec;
    if (!Number.isFinite(durationSec) || durationSec <= 0.005) continue;

    const bufferStartSec = clip.trimStartSec + (segmentStartSec - clipStartSec);
    if (
      !Number.isFinite(bufferStartSec) ||
      bufferStartSec < clip.trimStartSec ||
      bufferStartSec >= clip.trimEndSec
    ) continue;

    schedule.push({
      trackId: track.id,
      timelineStartSec: segmentStartSec - rangeStart,
      bufferStartSec,
      durationSec,
      volume,
    });
  }
  return schedule;
}

export interface AudioTrackItem extends AudioClipTiming {
  id: string;
  name: string;
  sampleRate?: number;
  peaks?: number[];
  visemes?: VisemeShape[];
  volume: number;
  muted: boolean;
  assetId?: string;
}

export function normalizeAudioTracks(
  rawTracks: Array<Partial<AudioTrackItem>> | null | undefined,
  legacyAudio: Partial<AudioTrackItem> | null | undefined
): AudioTrackItem[] {
  const source: Array<Partial<AudioTrackItem>> =
    Array.isArray(rawTracks) && rawTracks.length
      ? rawTracks
      : legacyAudio && (legacyAudio.durationSec || 0) > 0
      ? [legacyAudio]
      : [];
  return source
    .filter((t) => t && Number.isFinite(t.durationSec) && (t.durationSec || 0) > 0)
    .slice(0, 4)
    .map((t, idx) => {
      const clamped = clampAudioClip({
        durationSec: Number(t.durationSec) || 0,
        offsetFrames: t.offsetFrames,
        trimStartSec: t.trimStartSec,
        trimEndSec: t.trimEndSec,
      });
      return {
        id: typeof t.id === "string" && t.id ? t.id : `track-${idx + 1}`,
        name: typeof t.name === "string" && t.name ? t.name : `Track ${idx + 1}`,
        sampleRate: Number.isFinite(t.sampleRate) ? Number(t.sampleRate) : 44100,
        peaks: Array.isArray(t.peaks) ? t.peaks : [],
        visemes: Array.isArray(t.visemes) ? t.visemes : [],
        volume: Number.isFinite(t.volume) ? Math.max(0, Math.min(1, Number(t.volume))) : 0.85,
        muted: Boolean(t.muted),
        ...(typeof t.assetId === "string" && t.assetId ? { assetId: t.assetId } : {}),
        ...clamped,
      };
    });
}

export function extractWaveformPeaks(samples: ArrayLike<number>, bucketCount: number): number[] {
  if (!samples.length || bucketCount <= 0) return [];
  const peaks: number[] = [];
  const step = Math.max(1, Math.floor(samples.length / bucketCount));
  for (let i = 0; i < bucketCount; i++) {
    const start = i * step;
    const end = Math.min(samples.length, start + step);
    let maxVal = 0;
    for (let j = start; j < end; j++) {
      const abs = Math.abs(samples[j]);
      if (abs > maxVal) maxVal = abs;
    }
    peaks.push(Math.min(1, maxVal));
  }
  return peaks;
}

export function detectVisemesFromSamples(
  samples: ArrayLike<number>,
  sampleRate: number,
  fps: number,
  frameCount: number
): VisemeShape[] {
  if (!samples.length || sampleRate <= 0 || fps <= 0 || frameCount <= 0) {
    return Array.from({ length: Math.max(0, frameCount) }, () => "rest" as VisemeShape);
  }
  const samplesPerFrame = Math.max(1, Math.floor(sampleRate / fps));
  const visemes: VisemeShape[] = [];
  for (let f = 0; f < frameCount; f++) {
    const start = f * samplesPerFrame;
    const end = Math.min(samples.length, start + samplesPerFrame);
    if (start >= samples.length) {
      visemes.push("rest");
      continue;
    }
    let sumSq = 0;
    let zeroCrossings = 0;
    let prev = samples[start];
    for (let i = start; i < end; i++) {
      const v = samples[i];
      sumSq += v * v;
      if ((v >= 0 && prev < 0) || (v < 0 && prev >= 0)) zeroCrossings++;
      prev = v;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, end - start));
    const zcr = zeroCrossings / Math.max(1, end - start);
    if (rms < 0.03) visemes.push("rest");
    else if (rms > 0.24) visemes.push("A");
    else if (zcr > 0.16) visemes.push("I");
    else if (rms > 0.14) visemes.push("O");
    else if (zcr > 0.09) visemes.push("E");
    else visemes.push("U");
  }
  return visemes;
}
