import { createDialogShell, StudioModalBridge } from "./dialogShell";

export function createScriptConsoleModal(bridge: StudioModalBridge) {
  const scriptDialog = createDialogShell("scriptConsoleModal", "Studio Scripting Console (window.animeforge)");
  const scriptWarning = document.createElement("div");
  scriptWarning.setAttribute("role", "note");
  scriptWarning.className = "af-warning-note";
  scriptWarning.textContent =
    "Trusted code only: scripts run in the Studio page, not in an isolated sandbox. They can access the page and browser capabilities available to the app. Do not paste scripts from sources you do not trust.";

  const scriptPresets = document.createElement("div");
  scriptPresets.className = "af-btn-row";
  scriptPresets.style.justifyContent = "flex-start";
  const scriptEditor = document.createElement("textarea");
  scriptEditor.className = "code";
  scriptEditor.setAttribute("aria-label", "Studio automation script");
  scriptEditor.value = `// Add 6 procedural starry sparkles across frames\nfor (let i = 0; i < 6; i++) {\n  const x = 140 + i * 130;\n  const y = 140 + Math.sin(i) * 55;\n  animeforge.addStroke({\n    tool: "ellipse",\n    color: "#52e2be",\n    size: 3,\n    filled: true,\n    fillColor: "#8ef0d8",\n    points: [{ x: x - 14, y: y - 14 }, { x: x + 14, y: y + 14 }]\n  });\n}\nreturn "Added 6 procedural starbursts";`;

  const scriptOutput = document.createElement("div");
  scriptOutput.style.fontSize = "11px";
  scriptOutput.style.color = "var(--accent2)";

  const preset1 = document.createElement("button");
  preset1.type = "button";
  preset1.textContent = "Preset: Starbursts";
  preset1.onclick = () => {
    scriptEditor.value = `for (let i = 0; i < 6; i++) {\n  const x = 140 + i * 130;\n  const y = 140 + Math.sin(i) * 55;\n  animeforge.addStroke({\n    tool: "ellipse",\n    color: "#52e2be",\n    size: 3,\n    filled: true,\n    fillColor: "#8ef0d8",\n    points: [{ x: x - 14, y: y - 14 }, { x: x + 14, y: y + 14 }]\n  });\n}\nreturn "Added 6 starbursts";`;
  };

  const preset2 = document.createElement("button");
  preset2.type = "button";
  preset2.textContent = "Preset: Sine Wave";
  preset2.onclick = () => {
    scriptEditor.value = `const pts = [];\nfor (let x = 80; x <= 880; x += 20) {\n  pts.push({ x, y: 380 + Math.sin(x * 0.025) * 42, pressure: 0.6 });\n}\nanimeforge.addStroke({ tool: "pencil", brushStyle: "ink", color: "#3b9ae1", size: 6, points: pts });\nreturn "Drew procedural wave";`;
  };

  const runScriptBtn = document.createElement("button");
  runScriptBtn.type = "button";
  runScriptBtn.className = "primary";
  runScriptBtn.textContent = "Run Script (1 Undo Step)";
  runScriptBtn.onclick = () => {
    try {
      const out = bridge.runStudioScript(scriptEditor.value);
      scriptOutput.style.color = "var(--accent2)";
      scriptOutput.textContent = out;
    } catch (err: unknown) {
      scriptOutput.style.color = "var(--red)";
      scriptOutput.textContent = err instanceof Error ? err.message : "Script error";
    }
  };

  scriptPresets.append(preset1, preset2);
  const scriptFooter = document.createElement("div");
  scriptFooter.className = "af-btn-row";
  scriptFooter.append(runScriptBtn);
  scriptDialog.body.append(scriptWarning, scriptPresets, scriptEditor, scriptFooter, scriptOutput);

  return {
    open: () => scriptDialog.open(),
  };
}
