import { RESOLUTION_PRESETS } from "../logic";
import { matchesSettingQuery } from "../uiHelpers";
import { createDialogShell, StudioModalBridge, StudioPreferencesSnapshot } from "./dialogShell";

export function createSettingsHubModal(
  bridge: StudioModalBridge,
  deps: { openShortcuts: () => void; openScriptConsole: () => void }
) {
  const settingsDialog = createDialogShell("settingsHubModal", "Unified Settings Hub");
  const sSearch = document.createElement("input");
  sSearch.type = "text";
  sSearch.placeholder = "Search settings (theme, fps, resolution, stylus, onion, workspace, shortcuts)...";
  sSearch.setAttribute("aria-label", "Search settings");

  const sTabsRow = document.createElement("div");
  sTabsRow.className = "af-chip-row";
  const sCats = ["All", "Canvas & Defaults", "Touch & Stylus", "Theme & Display", "Audio & Export"];
  let activeSCat = "Canvas & Defaults";
  const sContent = document.createElement("div");
  sContent.style.cssText = "display:flex;flex-direction:column;gap:10px;margin-top:4px";

  interface HubItem {
    category: string;
    label: string;
    description: string;
    keywords: string;
    renderControl: (prefs: StudioPreferencesSnapshot) => HTMLElement;
  }

  function makeToggleControl(checked: boolean, ariaLabel: string, onChange: (val: boolean) => void): HTMLElement {
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = checked;
    input.setAttribute("aria-label", ariaLabel);
    input.onchange = () => onChange(input.checked);
    return input;
  }

  const hubItems: HubItem[] = [
    {
      category: "Canvas & Defaults",
      label: "Stage Resolution",
      description: "Change the active project canvas dimensions.",
      keywords: "width height size aspect 16:9 9:16 1:1 4:3",
      renderControl: (prefs) => {
        const sel = document.createElement("select");
        sel.setAttribute("aria-label", "Stage Resolution");
        for (const p of RESOLUTION_PRESETS) {
          const opt = document.createElement("option");
          opt.value = `${p.width}x${p.height}`;
          opt.textContent = p.label;
          if (opt.value === prefs.resolution) opt.selected = true;
          sel.append(opt);
        }
        sel.onchange = () => bridge.updatePreference?.("resolution", sel.value);
        return sel;
      },
    },
    {
      category: "Canvas & Defaults",
      label: "Frame Rate (FPS)",
      description: "Controls playback speed and exported video timing.",
      keywords: "fps playback timing speed 6 12 15 24 30",
      renderControl: (prefs) => {
        const sel = document.createElement("select");
        sel.setAttribute("aria-label", "Frame Rate");
        for (const fps of [6, 12, 15, 24, 30]) {
          const opt = document.createElement("option");
          opt.value = String(fps);
          opt.textContent = `${fps} FPS`;
          if (fps === prefs.fps) opt.selected = true;
          sel.append(opt);
        }
        sel.onchange = () => bridge.updatePreference?.("fps", Number(sel.value));
        return sel;
      },
    },
    {
      category: "Canvas & Defaults",
      label: "Onion Skin Overlay",
      description: "Show ghosted previous and next frames on stage.",
      keywords: "onion skin trace animation frame ghost",
      renderControl: (prefs) =>
        makeToggleControl(prefs.onion, "Toggle onion skin", (val) => bridge.updatePreference?.("onion", val)),
    },
    {
      category: "Canvas & Defaults",
      label: "2.5D Camera Preview",
      description: "Preview pan, zoom, and rotation keyframes live on stage.",
      keywords: "camera preview pan zoom rotation keyframe",
      renderControl: (prefs) =>
        makeToggleControl(prefs.cameraPreview, "Toggle 2.5D camera preview", (val) => bridge.updatePreference?.("cameraPreview", val)),
    },
    {
      category: "Canvas & Defaults",
      label: "Loop Playback",
      description: "Repeat playback continuously across the timeline or In/Out range.",
      keywords: "loop play repeat playback",
      renderControl: (prefs) =>
        makeToggleControl(prefs.loopPlayback, "Toggle loop playback", (val) => bridge.updatePreference?.("loopPlayback", val)),
    },
    {
      category: "Touch & Stylus",
      label: "Stylus Pressure Sensitivity",
      description: "Vary stroke width dynamically using Android / tablet pen pressure.",
      keywords: "stylus pen pressure sensitivity android tablet",
      renderControl: (prefs) =>
        makeToggleControl(prefs.stylusPressure, "Toggle stylus pressure", (val) => bridge.updatePreference?.("stylusPressure", val)),
    },
    {
      category: "Touch & Stylus",
      label: "Velocity Taper",
      description: "Taper fast strokes smoothly when drawing with touch or mouse.",
      keywords: "velocity taper stroke smooth touch mouse",
      renderControl: (prefs) =>
        makeToggleControl(prefs.velocityTaper, "Toggle velocity taper", (val) => bridge.updatePreference?.("velocityTaper", val)),
    },
    {
      category: "Touch & Stylus",
      label: "Shortcuts & Touch Gestures",
      description: "2-finger tap undo, 3-finger redo, pinch zoom, and keyboard shortcuts.",
      keywords: "shortcuts gestures keyboard keys help ?",
      renderControl: () => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = "View Guide";
        btn.onclick = () => {
          settingsDialog.close();
          deps.openShortcuts();
        };
        return btn;
      },
    },
    {
      category: "Theme & Display",
      label: "Workspace Arrangement",
      description: "Switch between Animation, Drawing, Storyboarding, Audio & Lip-Sync, Rigging, or Focus layouts.",
      keywords: "workspace layout preset drawing animation rigging focus restore default",
      renderControl: (prefs) => {
        const wrap = document.createElement("div");
        wrap.style.cssText = "display:flex;gap:6px;align-items:center;flex-wrap:wrap";
        const sel = document.createElement("select");
        sel.setAttribute("aria-label", "Workspace layout preset");
        const opts: Array<[string, string]> = [
          ["animation", "Animation"],
          ["drawing", "Drawing"],
          ["storyboarding", "Storyboarding"],
          ["audio", "Audio & Lip-Sync"],
          ["rigging", "Rigging"],
          ["focus", "Minimal Focus"],
        ];
        for (const [val, lbl] of opts) {
          const opt = document.createElement("option");
          opt.value = val;
          opt.textContent = lbl;
          if ((prefs.workspace || "animation") === val) opt.selected = true;
          sel.append(opt);
        }
        sel.onchange = () => {
          bridge.updatePreference?.("workspace", sel.value);
          renderSettingsCat();
        };
        const resetBtn = document.createElement("button");
        resetBtn.type = "button";
        resetBtn.textContent = "Reset";
        resetBtn.onclick = () => {
          bridge.updatePreference?.("workspace", "default");
          renderSettingsCat();
        };
        wrap.append(sel, resetBtn);
        return wrap;
      },
    },
    {
      category: "Theme & Display",
      label: "Studio Appearance",
      description: "Switch between Dark Obsidian and Light Cel studio themes.",
      keywords: "theme dark light appearance mode",
      renderControl: (prefs) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = prefs.theme === "light" ? "Light Theme" : "Dark Theme";
        btn.onclick = () => {
          const next = prefs.theme === "light" ? "dark" : "light";
          bridge.updatePreference?.("theme", next);
          renderSettingsCat();
        };
        return btn;
      },
    },
    {
      category: "Theme & Display",
      label: "Pure White Canvas Backdrop",
      description: "Inspect linework on clean #FFFFFF paper without transparency grid.",
      keywords: "pure white canvas paper inspection clean",
      renderControl: (prefs) =>
        makeToggleControl(prefs.pureWhite, "Toggle pure white canvas", (val) => bridge.updatePreference?.("pureWhite", val)),
    },
    {
      category: "Theme & Display",
      label: "Stacked Inspector Sections",
      description: "Display Draw, Layers, and Scene panels together instead of tabs.",
      keywords: "inspector stacked tabs panel dock layout",
      renderControl: (prefs) =>
        makeToggleControl(prefs.inspectorStacked, "Toggle stacked inspector", (val) => bridge.updatePreference?.("inspectorStacked", val)),
    },
    {
      category: "Theme & Display",
      label: "Full-Screen Screening Player",
      description: "Watch the current animation on an unobstructed theater stage.",
      keywords: "screening player theater preview playback",
      renderControl: () => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = "Launch";
        btn.onclick = () => {
          settingsDialog.close();
          bridge.openScreeningPlayer?.();
        };
        return btn;
      },
    },
    {
      category: "Audio & Export",
      label: "Movie & Image Formats",
      description: "Timestamped WebM (Opus + VP9/VP8), MP4 (WebCodecs), GIF, PNG & SVG sequences.",
      keywords: "webm mp4 gif png svg export video codec",
      renderControl: () => {
        const span = document.createElement("span");
        span.className = "af-muted";
        span.textContent = "Use Export ▾";
        return span;
      },
    },
    {
      category: "Audio & Export",
      label: "Audio Persistence & Scripting",
      description: "Audio blobs save in IndexedDB v2. Script Console runs same-page automation (trusted code only).",
      keywords: "audio indexeddb storage script console",
      renderControl: () => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = "Script Console";
        btn.onclick = () => {
          settingsDialog.close();
          deps.openScriptConsole();
        };
        return btn;
      },
    },
  ];

  function renderSettingsCat() {
    sContent.innerHTML = "";
    const query = sSearch.value.trim();
    const prefs: StudioPreferencesSnapshot = bridge.getPreferences?.() || {
      theme: document.body.classList.contains("theme-light") ? "light" : "dark",
      pureWhite: document.body.classList.contains("pure-white-canvas"),
      inspectorStacked: document.body.classList.contains("inspector-stacked"),
      onion: false,
      cameraPreview: true,
      loopPlayback: true,
      stylusPressure: true,
      velocityTaper: true,
      fps: bridge.getProject().fps || 12,
      resolution: `${bridge.getProject().canvas.width}x${bridge.getProject().canvas.height}`,
      workspace: "animation",
    };

    const visibleItems = hubItems.filter((item) => {
      if (query) return matchesSettingQuery(item, query);
      return activeSCat === "All" || item.category === activeSCat;
    });

    const card = document.createElement("div");
    card.className = "af-plan-card";
    if (!visibleItems.length) {
      const empty = document.createElement("div");
      empty.className = "af-muted";
      empty.textContent = `No settings matched "${query}". Try "theme", "fps", "stylus", or "white".`;
      card.append(empty);
      sContent.append(card);
      return;
    }

    for (const item of visibleItems) {
      const row = document.createElement("div");
      row.className = "af-setting-row";
      const meta = document.createElement("div");
      meta.className = "af-setting-meta";
      const title = document.createElement("strong");
      title.textContent = item.label;
      const desc = document.createElement("span");
      desc.textContent = query ? `${item.category} · ${item.description}` : item.description;
      meta.append(title, desc);

      const ctrl = document.createElement("div");
      ctrl.className = "af-setting-ctrl";
      ctrl.append(item.renderControl(prefs));
      row.append(meta, ctrl);
      card.append(row);
    }
    sContent.append(card);
  }

  sSearch.oninput = () => renderSettingsCat();
  sCats.forEach((cat) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "af-chip-btn" + (cat === activeSCat ? " active" : "");
    btn.textContent = cat;
    btn.onclick = () => {
      activeSCat = cat;
      sSearch.value = "";
      renderSettingsCat();
      sTabsRow.querySelectorAll("button").forEach((b) => b.classList.toggle("active", b === btn));
    };
    sTabsRow.append(btn);
  });
  renderSettingsCat();
  settingsDialog.body.append(sSearch, sTabsRow, sContent);

  return {
    open: () => {
      renderSettingsCat();
      settingsDialog.open();
    },
  };
}
