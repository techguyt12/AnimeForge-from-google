export const CANVAS_WIDTH = 960;
export const CANVAS_HEIGHT = 540;
export const PROJECT_SCHEMA = "animeforge.drawing-project";
export const PROJECT_VERSION = 1;
export const MAX_FRAMES = 2000;
export const MAX_PROJECT_FILE_BYTES = 32 * 1024 * 1024;
export const MAX_LAYERS_PER_FRAME = 200;
export const MAX_FRAME_LAYER_CELLS = 40000;
export const MAX_TOTAL_STROKES = 25000;
export const MAX_TOTAL_POINTS = 400000;

export const RESOLUTION_PRESETS = [
  { id: "qhd", label: "960 × 540 (16:9 Studio)", width: 960, height: 540 },
  { id: "hd", label: "1280 × 720 (16:9 HD)", width: 1280, height: 720 },
  { id: "fhd", label: "1920 × 1080 (16:9 Full HD)", width: 1920, height: 1080 },
  { id: "reels", label: "720 × 1280 (9:16 Reels / Shorts)", width: 720, height: 1280 },
  { id: "square", label: "1080 × 1080 (1:1 Square)", width: 1080, height: 1080 },
  { id: "classic", label: "960 × 720 (4:3 Classic)", width: 960, height: 720 },
  { id: "uhd", label: "3840 × 2160 (4K UHD)", width: 3840, height: 2160 },
] as const;

export interface StrokePoint {
  x: number;
  y: number;
  pressure?: number;
}

export interface StrokeBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type StudioStrokeTool =
  | "pencil"
  | "eraser"
  | "line"
  | "rectangle"
  | "ellipse"
  | "fill"
  | "text"
  | "wand";

export type StrokeBrushStyle =
  | "pencil"
  | "ink"
  | "marker"
  | "charcoal"
  | "airbrush"
  | "calligraphy"
  | "smudge";

export type StrokeFillType = "solid" | "gradient";
export type StrokeGradientDirection = "horizontal" | "vertical" | "diagonal";

export interface StudioStroke {
  tool: StudioStrokeTool;
  color?: string;
  size?: number;
  opacity?: number;
  softness?: number;
  rotationDeg?: number;
  text?: string;
  fontSize?: number;
  fontFamily?: "sans" | "serif" | "mono" | "display";
  fontWeight?: "400" | "700";
  brushStyle?: StrokeBrushStyle;
  stabilizer?: number;
  filled?: boolean;
  fillColor?: string;
  fillType?: StrokeFillType;
  fillEndColor?: string;
  gradientDirection?: StrokeGradientDirection;
  fillImageDataUrl?: string;
  fillBounds?: StrokeBounds;
  respectAlphaLock?: boolean;
  points: StrokePoint[];
}

export type EasingMode = "linear" | "ease-in" | "ease-out" | "ease-in-out" | "bounce";

export interface CameraState {
  keyframe?: boolean;
  x: number;
  y: number;
  zoom: number;
  rotationDeg: number;
  easing?: EasingMode;
}

export interface RigPose {
  enabled: boolean;
  hipX: number;
  hipY: number;
  leanDeg: number;
  headTiltDeg: number;
  lHandX: number;
  lHandY: number;
  rHandX: number;
  rHandY: number;
  lFootX: number;
  lFootY: number;
  rFootX: number;
  rFootY: number;
  color?: string;
  springEnabled?: boolean;
}

export type VisemeShape = "rest" | "A" | "E" | "I" | "O" | "U";
