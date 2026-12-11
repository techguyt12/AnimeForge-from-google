export type WorkspacePresetId =
  | "animation"
  | "drawing"
  | "storyboarding"
  | "audio"
  | "rigging"
  | "focus";

export type SceneSectionId = "frame" | "camera" | "rig" | "audio" | "reference";

export interface WorkspaceLayoutConfig {
  id: WorkspacePresetId;
  label: string;
  description: string;
  inspectorOpen: boolean;
  inspectorTab: "draw" | "layers" | "scene";
  inspectorStacked: boolean;
  timelineCompact: boolean;
  xsheetOpen: boolean;
  audioStripOpen: boolean;
  focusMode: boolean;
  preferredTool?: string;
  expandedSceneSections: SceneSectionId[];
}

export const WORKSPACE_STORAGE_KEY = "animeforge.workspacePreset";

export const WORKSPACE_PRESETS: readonly WorkspaceLayoutConfig[] = [
  {
    id: "animation",
    label: "Animation (Default)",
    description: "Balanced timeline strip, brush/layers inspector, and full scene controls.",
    inspectorOpen: true,
    inspectorTab: "draw",
    inspectorStacked: false,
    timelineCompact: false,
    xsheetOpen: false,
    audioStripOpen: false,
    focusMode: false,
    expandedSceneSections: ["frame", "camera", "rig", "audio", "reference"],
  },
  {
    id: "drawing",
    label: "Drawing Focus",
    description: "Compact timeline with Brush & HSV inspector open for maximum canvas breathing room.",
    inspectorOpen: true,
    inspectorTab: "draw",
    inspectorStacked: false,
    timelineCompact: true,
    xsheetOpen: false,
    audioStripOpen: false,
    focusMode: false,
    preferredTool: "pencil",
    expandedSceneSections: ["frame"],
  },
  {
    id: "storyboarding",
    label: "Storyboarding & X-Sheet",
    description: "Multi-track X-Sheet dope grid with camera keyframes and reference guides expanded.",
    inspectorOpen: true,
    inspectorTab: "scene",
    inspectorStacked: false,
    timelineCompact: false,
    xsheetOpen: true,
    audioStripOpen: false,
    focusMode: false,
    expandedSceneSections: ["frame", "camera", "reference"],
  },
  {
    id: "audio",
    label: "Audio & Lip-Sync",
    description: "Expanded timeline audio track strip, waveform scrubbing, and mouth viseme controls.",
    inspectorOpen: true,
    inspectorTab: "scene",
    inspectorStacked: false,
    timelineCompact: false,
    xsheetOpen: false,
    audioStripOpen: true,
    focusMode: false,
    expandedSceneSections: ["audio", "frame"],
  },
  {
    id: "rigging",
    label: "2D IK Rigging",
    description: "Activates the IK Rig tool with X-Sheet rig track and character rig controls open.",
    inspectorOpen: true,
    inspectorTab: "scene",
    inspectorStacked: false,
    timelineCompact: false,
    xsheetOpen: true,
    audioStripOpen: false,
    focusMode: false,
    preferredTool: "rig",
    expandedSceneSections: ["rig", "frame", "camera"],
  },
  {
    id: "focus",
    label: "Minimal Focus",
    description: "Distraction-free full-viewport canvas mode (press Tab to return).",
    inspectorOpen: false,
    inspectorTab: "draw",
    inspectorStacked: false,
    timelineCompact: true,
    xsheetOpen: false,
    audioStripOpen: false,
    focusMode: true,
    expandedSceneSections: ["frame"],
  },
];

export function resolveWorkspacePreset(rawId?: string | null): WorkspaceLayoutConfig {
  const clean = (rawId || "").trim().toLowerCase();
  if (!clean || clean === "default") return WORKSPACE_PRESETS[0];
  return WORKSPACE_PRESETS.find((p) => p.id === clean) || WORKSPACE_PRESETS[0];
}

export interface ContextualInspectorInput {
  activeTool: string;
  selectedStrokeCount: number;
  hasRigOnFrame: boolean;
  hasCameraKeyOnFrame: boolean;
  audioTrackCount: number;
  referenceCount: number;
  frameNumber: number;
  frameCount: number;
  activeLayerName: string;
  tolerance?: number;
}

export interface ContextualInspectorAction {
  id: string;
  label: string;
}

export interface ContextualInspectorSummary {
  badge: string;
  detail: string;
  actions: ContextualInspectorAction[];
}

const TOOL_LABELS: Record<string, string> = {
  pencil: "Brush",
  eraser: "Eraser",
  bucket: "Paint Bucket",
  select: "Select",
  lasso: "Lasso",
  wand: "Magic Wand",
  eyedropper: "Eyedropper",
  pan: "Pan",
  line: "Line",
  rectangle: "Rectangle",
  ellipse: "Ellipse",
  text: "Text",
  reference: "Reference",
  rig: "2D IK Rig",
};

export function buildContextualInspectorSummary(
  input: ContextualInspectorInput
): ContextualInspectorSummary {
  const layerName = input.activeLayerName || "Layer 1";
  const frameTag = `Frame ${Math.max(1, input.frameNumber)}/${Math.max(1, input.frameCount)}`;

  if ((input.activeTool === "select" || input.activeTool === "lasso") && input.selectedStrokeCount > 0) {
    return {
      badge: `${input.selectedStrokeCount} selected`,
      detail: `Layer: ${layerName} · ${frameTag}`,
      actions: [
        { id: "duplicate-selection", label: "Duplicate" },
        { id: "tab-layers", label: "Layers" },
      ],
    };
  }

  if (input.activeTool === "rig") {
    return {
      badge: "2D IK Rig",
      detail: `${frameTag} · ${input.hasRigOnFrame ? "Rig active" : "Rig off"}`,
      actions: [
        { id: "toggle-rig", label: input.hasRigOnFrame ? "Disable Rig" : "Enable Rig" },
        { id: "tab-scene", label: "Scene" },
      ],
    };
  }

  if (input.activeTool === "reference") {
    const cnt = Math.max(0, input.referenceCount);
    return {
      badge: "Reference",
      detail: `${cnt} guide${cnt === 1 ? "" : "s"} · Behind art`,
      actions: [
        { id: "import-reference", label: "+ Import" },
        { id: "tab-scene", label: "Guides" },
      ],
    };
  }

  if (input.activeTool === "bucket" || input.activeTool === "wand") {
    const tol = Math.round(input.tolerance ?? 28);
    return {
      badge: TOOL_LABELS[input.activeTool] || input.activeTool,
      detail: `Tolerance ${tol} · ${layerName}`,
      actions: [
        { id: "tab-draw", label: "Options" },
        { id: "tab-layers", label: "Layers" },
      ],
    };
  }

  const extras: string[] = [layerName];
  if (input.hasCameraKeyOnFrame) extras.push("Cam Key");
  else extras.push(frameTag);
  if (input.audioTrackCount > 0) extras.push(`${input.audioTrackCount} audio`);

  return {
    badge: TOOL_LABELS[input.activeTool] || input.activeTool,
    detail: extras.join(" · "),
    actions: [
      { id: "tab-layers", label: "Layers" },
      { id: "tab-scene", label: input.audioTrackCount > 0 ? "Audio & Cam" : "Scene" },
    ],
  };
}
