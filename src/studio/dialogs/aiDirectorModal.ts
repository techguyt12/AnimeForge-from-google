import { createDialogShell, DirectorPlan, StudioModalBridge } from "./dialogShell";

function renderPlanThumb(
  frame: DirectorPlan["frames"][number],
  projW: number,
  projH: number,
  bg: string
): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = 176;
  c.height = 100;
  const ctx = c.getContext("2d");
  if (!ctx) return c;
  ctx.fillStyle = bg || "#ffffff";
  ctx.fillRect(0, 0, c.width, c.height);
  const sx = c.width / Math.max(1, projW);
  const sy = c.height / Math.max(1, projH);
  ctx.save();
  ctx.scale(sx, sy);
  for (const st of frame.strokes || []) {
    const pts = st.points || [];
    if (!pts.length) continue;
    ctx.strokeStyle = st.color || "#202832";
    ctx.lineWidth = Math.max(2, st.size || 4);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    if (st.tool === "ellipse" && pts.length >= 2) {
      const a = pts[0];
      const b = pts[pts.length - 1];
      ctx.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2, 0, 0, Math.PI * 2);
    } else if (st.tool === "rectangle" && pts.length >= 2) {
      const a = pts[0];
      const b = pts[pts.length - 1];
      ctx.rect(a.x, a.y, b.x - a.x, b.y - a.y);
    } else {
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    }
    if (st.filled) {
      ctx.fillStyle = st.fillColor || st.color || "#63d7bd";
      ctx.fill();
    }
    ctx.stroke();
  }
  if (frame.rigPose && frame.rigPose.enabled !== false) {
    const hx = frame.rigPose.hipX ?? projW / 2;
    const hy = frame.rigPose.hipY ?? projH * 0.58;
    ctx.strokeStyle = "#202832";
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(hx, hy - 70);
    ctx.lineTo(hx, hy);
    ctx.moveTo(hx, hy - 48);
    ctx.lineTo(frame.rigPose.lHandX ?? hx - 50, frame.rigPose.lHandY ?? hy - 20);
    ctx.moveTo(hx, hy - 48);
    ctx.lineTo(frame.rigPose.rHandX ?? hx + 50, frame.rigPose.rHandY ?? hy - 20);
    ctx.moveTo(hx, hy);
    ctx.lineTo(frame.rigPose.lFootX ?? hx - 30, frame.rigPose.lFootY ?? hy + 110);
    ctx.moveTo(hx, hy);
    ctx.lineTo(frame.rigPose.rFootX ?? hx + 30, frame.rigPose.rFootY ?? hy + 110);
    ctx.stroke();
  }
  ctx.restore();
  return c;
}

export function createAiDirectorModal(bridge: StudioModalBridge) {
  let lastPlan: DirectorPlan | null = null;
  let applyMode: "replace" | "append" = "replace";

  const aiDialog = createDialogShell("aiDirectorModal", "✦ AI Director — Storyboard & Rig Plan");
  const aiChips = document.createElement("div");
  aiChips.className = "af-chip-row";
  const presets: Array<[string, string]> = [
    ["Action Jump", "A stick hero crouches, leaps energetically across the stage over a crystal, and lands in a pose with camera zoom."],
    ["Walk Cycle", "An 8-frame looping side-view character walk cycle with swinging arms, footsteps, and subtle ground line."],
    ["Sakuga Impact", "A dramatic 6-frame anime dash and energy burst with speed lines and dynamic camera tilt."],
    ["Wave Hello", "A friendly mascot bounces onto stage, waves both hands happily, and winks as the camera pans closer."],
  ];
  const aiPromptInput = document.createElement("textarea");
  aiPromptInput.rows = 3;
  aiPromptInput.placeholder =
    "Describe a scene: e.g. 'A stick hero walks onto stage, jumps over a glowing crystal, and waves with a camera zoom-in.'";
  aiPromptInput.setAttribute("aria-label", "Animation prompt");

  for (const [label, text] of presets) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "af-chip-btn";
    chip.textContent = label;
    chip.onclick = () => {
      aiPromptInput.value = text;
      aiPromptInput.focus();
    };
    aiChips.append(chip);
  }

  const aiStatus = document.createElement("div");
  const aiPreview = document.createElement("div");
  const aiActions = document.createElement("div");
  aiActions.className = "af-btn-row";
  aiActions.style.justifyContent = "space-between";

  const modeSeg = document.createElement("div");
  modeSeg.className = "af-seg";
  const replaceBtn = document.createElement("button");
  replaceBtn.type = "button";
  replaceBtn.className = "active";
  replaceBtn.textContent = "Replace Scene";
  const appendBtn = document.createElement("button");
  appendBtn.type = "button";
  appendBtn.textContent = "Append After Frame";
  replaceBtn.onclick = () => {
    applyMode = "replace";
    replaceBtn.classList.add("active");
    appendBtn.classList.remove("active");
  };
  appendBtn.onclick = () => {
    applyMode = "append";
    appendBtn.classList.add("active");
    replaceBtn.classList.remove("active");
  };
  modeSeg.append(replaceBtn, appendBtn);

  const aiRightBtns = document.createElement("div");
  aiRightBtns.className = "af-btn-row";
  const generateBtn = document.createElement("button");
  generateBtn.type = "button";
  generateBtn.className = "primary";
  generateBtn.textContent = "Generate Preview Plan";
  const applyPlanBtn = document.createElement("button");
  applyPlanBtn.type = "button";
  applyPlanBtn.textContent = "Apply as 1 Undo Step";
  applyPlanBtn.disabled = true;
  aiRightBtns.append(generateBtn, applyPlanBtn);

  aiActions.append(modeSeg, aiRightBtns);
  aiDialog.body.append(aiChips, aiPromptInput, aiActions, aiStatus, aiPreview);

  generateBtn.onclick = async () => {
    const prompt = aiPromptInput.value.trim();
    if (!prompt) {
      aiStatus.innerHTML = `<div class="af-error">Enter a scene description first.</div>`;
      return;
    }
    const proj = bridge.getProject();
    generateBtn.disabled = true;
    generateBtn.textContent = "Directing…";
    aiStatus.textContent = "";
    aiPreview.innerHTML = "";
    applyPlanBtn.disabled = true;
    lastPlan = null;

    try {
      const res = await fetch("/api/ai-director", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt,
          width: proj.canvas.width,
          height: proj.canvas.height,
          fps: proj.fps,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || `Request failed (${res.status})`);
      }
      lastPlan = data.plan as DirectorPlan;
      const strokeCount = lastPlan.frames.reduce((sum, f) => sum + (f.strokes?.length || 0), 0);
      const rigFrames = lastPlan.frames.filter((f) => f.rigPose?.enabled).length;
      const camFrames = lastPlan.frames.filter((f) => f.camera).length;

      const card = document.createElement("div");
      card.className = "af-plan-card";
      const summaryEl = document.createElement("strong");
      summaryEl.textContent = lastPlan.summary || "Storyboard plan ready";
      const statsEl = document.createElement("div");
      statsEl.textContent = `${lastPlan.frames.length} frames · ${strokeCount} editable strokes · ${rigFrames} rig poses · ${camFrames} camera cues · ${lastPlan.recommendedFps || proj.fps} FPS`;
      card.append(summaryEl, statsEl);

      const strip = document.createElement("div");
      strip.className = "af-story-strip";
      lastPlan.frames.forEach((f, idx) => {
        const cell = document.createElement("div");
        cell.className = "af-story-thumb";
        const thumb = renderPlanThumb(f, proj.canvas.width, proj.canvas.height, proj.canvas.background || "#ffffff");
        const cap = document.createElement("span");
        cap.textContent = `#${idx + 1} ${f.note || `${f.strokes?.length || 0} strokes`}`;
        cell.append(thumb, cap);
        strip.append(cell);
      });
      card.append(strip);

      aiPreview.append(card);
      applyPlanBtn.disabled = false;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "AI Director request failed.";
      const errBox = document.createElement("div");
      errBox.className = "af-error";
      errBox.textContent = msg;
      aiStatus.append(errBox);
    } finally {
      generateBtn.disabled = false;
      generateBtn.textContent = "Generate Preview Plan";
    }
  };

  applyPlanBtn.onclick = () => {
    if (!lastPlan) return;
    bridge.applyDirectorPlan(lastPlan, applyMode);
    aiDialog.close();
  };

  return {
    open: (initialPrompt?: string) => {
      if (typeof initialPrompt === "string" && initialPrompt.trim()) {
        aiPromptInput.value = initialPrompt.trim();
      }
      aiDialog.open();
      if (initialPrompt?.trim()) aiPromptInput.focus();
    },
  };
}
