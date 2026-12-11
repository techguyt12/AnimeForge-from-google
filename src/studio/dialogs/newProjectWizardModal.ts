import { createDialogShell, StudioModalBridge } from "./dialogShell";

export function createNewProjectWizardModal(bridge: StudioModalBridge) {
  const newProjDialog = createDialogShell("newProjectWizardModal", "New Animation Scene");
  let wizWidth = 960;
  let wizHeight = 540;
  let wizFps = 12;
  let wizBg = "#ffffff";

  const wizNameInput = document.createElement("input");
  wizNameInput.type = "text";
  wizNameInput.value = "Untitled animation";
  wizNameInput.placeholder = "Scene title";
  wizNameInput.setAttribute("aria-label", "New scene name");

  const aspectPresets: Array<{ label: string; sub: string; w: number; h: number; bw: number; bh: number }> = [
    { label: "16:9 Studio", sub: "960 × 540", w: 960, h: 540, bw: 32, bh: 18 },
    { label: "16:9 Full HD", sub: "1920 × 1080", w: 1920, h: 1080, bw: 32, bh: 18 },
    { label: "9:16 Reels", sub: "720 × 1280", w: 720, h: 1280, bw: 16, bh: 28 },
    { label: "1:1 Square", sub: "1080 × 1080", w: 1080, h: 1080, bw: 24, bh: 24 },
    { label: "4:3 Classic", sub: "960 × 720", w: 960, h: 720, bw: 26, bh: 20 },
  ];
  const aspectGrid = document.createElement("div");
  aspectGrid.className = "af-aspect-grid";
  const aspectCards: HTMLButtonElement[] = [];
  aspectPresets.forEach((p, idx) => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "af-aspect-card" + (idx === 0 ? " active" : "");
    const box = document.createElement("div");
    box.className = "af-aspect-box";
    box.style.width = `${p.bw}px`;
    box.style.height = `${p.bh}px`;
    const title = document.createElement("strong");
    title.style.fontSize = "12px";
    title.textContent = p.label;
    const sub = document.createElement("span");
    sub.style.fontSize = "10px";
    sub.style.opacity = "0.75";
    sub.textContent = p.sub;
    card.append(box, title, sub);
    card.onclick = () => {
      wizWidth = p.w;
      wizHeight = p.h;
      aspectCards.forEach((c) => c.classList.remove("active"));
      card.classList.add("active");
    };
    aspectCards.push(card);
    aspectGrid.append(card);
  });

  const fpsSeg = document.createElement("div");
  fpsSeg.className = "af-seg";
  const fpsBtns: HTMLButtonElement[] = [];
  for (const fpsVal of [6, 12, 15, 24, 30]) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = `${fpsVal} FPS`;
    if (fpsVal === 12) b.classList.add("active");
    b.onclick = () => {
      wizFps = fpsVal;
      fpsBtns.forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
    };
    fpsBtns.push(b);
    fpsSeg.append(b);
  }

  const paperRow = document.createElement("div");
  paperRow.className = "af-chip-row";
  paperRow.style.alignItems = "center";
  const paperInput = document.createElement("input");
  paperInput.type = "color";
  paperInput.value = "#ffffff";
  paperInput.setAttribute("aria-label", "Paper colour");
  paperInput.style.width = "38px";
  paperInput.style.height = "28px";
  paperInput.style.border = "0";
  paperInput.style.background = "transparent";
  paperInput.oninput = () => {
    wizBg = paperInput.value;
  };
  for (const [label, hex] of [["White Paper", "#ffffff"], ["Warm Cream", "#fdf7e9"], ["Blueprint", "#edf4fb"], ["Night Dark", "#141b24"]]) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "af-chip-btn";
    chip.textContent = label;
    chip.onclick = () => {
      wizBg = hex;
      paperInput.value = hex;
    };
    paperRow.append(chip);
  }
  paperRow.append(paperInput);

  const wizFooter = document.createElement("div");
  wizFooter.className = "af-btn-row";
  const wizCancelBtn = document.createElement("button");
  wizCancelBtn.type = "button";
  wizCancelBtn.textContent = "Cancel";
  wizCancelBtn.onclick = () => newProjDialog.close();
  const wizCreateBtn = document.createElement("button");
  wizCreateBtn.type = "button";
  wizCreateBtn.className = "primary";
  wizCreateBtn.textContent = "Create Scene";
  wizCreateBtn.onclick = () => {
    bridge.createProjectWithSettings({
      name: wizNameInput.value.trim() || "Untitled animation",
      width: wizWidth,
      height: wizHeight,
      fps: wizFps,
      background: wizBg,
    });
    newProjDialog.close();
  };
  wizFooter.append(wizCancelBtn, wizCreateBtn);

  newProjDialog.body.append(
    Object.assign(document.createElement("div"), { className: "af-field-label", textContent: "Scene Title" }),
    wizNameInput,
    Object.assign(document.createElement("div"), { className: "af-field-label", textContent: "Canvas Aspect & Size" }),
    aspectGrid,
    Object.assign(document.createElement("div"), { className: "af-field-label", textContent: "Frame Rate" }),
    fpsSeg,
    Object.assign(document.createElement("div"), { className: "af-field-label", textContent: "Paper Colour" }),
    paperRow,
    wizFooter
  );

  return {
    open: () => {
      wizNameInput.value = "Untitled animation";
      newProjDialog.open();
      setTimeout(() => {
        wizNameInput.focus();
        wizNameInput.select();
      }, 0);
    },
  };
}
