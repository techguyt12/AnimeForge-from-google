import type { AudioTrackItem } from "./audioAnalysis";
import type {
  CameraState,
  RigPose,
  StudioStroke,
  VisemeShape,
  EasingMode,
} from "./constants";

export type LayerBlendMode =
  | "source-over"
  | "multiply"
  | "screen"
  | "overlay"
  | "darken"
  | "lighten";

export interface ProjectCanvas {
  width: number;
  height: number;
  background?: string;
}

export interface RasterArtworkAsset {
  id: string;
  name: string;
  mimeType: "image/png" | "image/webp";
  width: number;
  height: number;
  size: number;
  sha256: string;
}

export interface RasterCel {
  id: string;
  assetId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  opacity: number;
  flipX?: boolean;
  flipY?: boolean;
}

export interface LayerGroupTransform {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotationDeg: number;
  easing?: EasingMode;
}

export interface LayerEffects {
  blurPx: number;
  brightness: number;
}

export interface StudioLayer {
  id: string;
  name: string;
  visible?: boolean;
  locked: boolean;
  alphaLock: boolean;
  clipToBelow: boolean;
  opacity: number;
  blendMode: LayerBlendMode;
  groupId: string | null;
  fx: LayerEffects;
  strokes: StudioStroke[];
  /** References a shared project cel; multiple frames may hold the same cel. */
  rasterCelId?: string | null;
  /** Preserve this layer when inserting a new blank animation frame. */
  holdOnBlankFrame?: boolean;
}

export interface AnimationFrame {
  duration?: number;
  viseme?: VisemeShape;
  layers: StudioLayer[];
  camera?: CameraState;
  rig?: RigPose;
  /** Per-frame transform keys for character/background layer groups. */
  groupTransforms?: Record<string, LayerGroupTransform>;
}

export type StudioLayerInput = Omit<
  StudioLayer,
  | "locked"
  | "alphaLock"
  | "clipToBelow"
  | "opacity"
  | "blendMode"
  | "groupId"
  | "fx"
> &
  Partial<
    Pick<
      StudioLayer,
      | "locked"
      | "alphaLock"
      | "clipToBelow"
      | "opacity"
      | "blendMode"
      | "groupId"
      | "fx"
    >
  >;

export type AnimationFrameInput = Omit<AnimationFrame, "layers"> & {
  layers: StudioLayerInput[];
};

export interface LayerGroup {
  id: string;
  name: string;
  visible: boolean;
  collapsed: boolean;
  parentId: string | null;
  transform?: LayerGroupTransform;
}

export interface ReferenceImage {
  id: string;
  name: string;
  dataUrl: string;
  assetWidth: number;
  assetHeight: number;
  x: number;
  y: number;
  width: number;
  height: number;
  opacity: number;
  visible: boolean;
  locked: boolean;
  flipX: boolean;
}

export type ReferenceImageMetadata = Omit<ReferenceImage, "dataUrl">;

export interface StudioProjectDocument {
  schema: "animeforge.drawing-project";
  schema_version: 2;
  project_id: string;
  name?: string;
  canvas: ProjectCanvas;
  fps: number;
  groups: LayerGroup[];
  references: ReferenceImage[];
  rasterAssets?: RasterArtworkAsset[];
  rasterCels?: RasterCel[];
  audio: AudioTrackItem | null;
  audioTracks: AudioTrackItem[];
  frames: AnimationFrame[];
  created_at?: string;
  updated_at?: string;
}

export type LayerGroupInput = Pick<LayerGroup, "id"> &
  Partial<Omit<LayerGroup, "id">>;

export type ReferenceImageInput = Pick<
  ReferenceImage,
  "id" | "name" | "dataUrl"
> &
  Partial<Omit<ReferenceImage, "id" | "name" | "dataUrl">>;

/**
 * Shape accepted by the legacy project normalizer. Older saved projects may
 * omit IDs/default arrays and can still contain the former single-audio field.
 */
export type StudioProjectInput = Omit<
  StudioProjectDocument,
  | "schema_version"
  | "project_id"
  | "groups"
  | "references"
  | "audio"
  | "audioTracks"
  | "frames"
> & {
  schema_version?: 1 | 2;
  project_id?: string;
  rasterAssets?: RasterArtworkAsset[];
  rasterCels?: RasterCel[];
  groups?: LayerGroupInput[];
  references?: ReferenceImageInput[];
  audio?: Partial<AudioTrackItem> | null;
  audioTracks?: Array<Partial<AudioTrackItem>> | null;
  frames: AnimationFrameInput[];
};
