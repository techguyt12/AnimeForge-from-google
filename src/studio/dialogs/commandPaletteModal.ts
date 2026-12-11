import { matchesSettingQuery } from "../uiHelpers";
import { createDialogShell, StudioCommandItem, StudioModalBridge } from "./dialogShell";

export function createCommandPaletteModal(bridge: StudioModalBridge) {
  const paletteDialog = createDialogShell("commandPaletteModal", "Command Palette (Ctrl/⌘ + K)");
  const searchInput = document.createElement("input");
  searchInput.type = "text";
  searchInput.placeholder = "Type a tool, frame action, workspace, audio or export command...";
  searchInput.setAttribute("aria-label", "Search studio commands");

  const listWrap = document.createElement("div");
  listWrap.className = "af-cmd-list";
  listWrap.setAttribute("role", "listbox");
  listWrap.setAttribute("aria-label", "Matching commands");

  const hintBar = document.createElement("div");
  hintBar.className = "af-muted";
  hintBar.textContent = "Use ↑ / ↓ and Enter to run, or tap any command.";

  paletteDialog.body.append(searchInput, listWrap, hintBar);

  let filtered: StudioCommandItem[] = [];
  let activeIndex = 0;

  function renderCommands() {
    const allCommands = bridge.getCommands?.() || [];
    const q = searchInput.value.trim();
    filtered = allCommands.filter((cmd) =>
      !q ||
      matchesSettingQuery(
        {
          label: cmd.title,
          category: cmd.category,
          keywords: `${cmd.shortcut || ""} ${cmd.keywords || ""}`.trim(),
        },
        q
      )
    );
    if (activeIndex >= filtered.length) activeIndex = Math.max(0, filtered.length - 1);
    listWrap.innerHTML = "";
    if (!filtered.length) {
      const empty = document.createElement("div");
      empty.className = "af-muted";
      empty.textContent = `No commands matching "${q}".`;
      listWrap.append(empty);
      return;
    }
    filtered.slice(0, 32).forEach((cmd, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "af-cmd-row" + (idx === activeIndex ? " active" : "");
      btn.setAttribute("role", "option");
      btn.setAttribute("aria-selected", String(idx === activeIndex));

      const left = document.createElement("div");
      left.className = "af-cmd-meta";
      const cat = document.createElement("span");
      cat.className = "af-cmd-cat";
      cat.textContent = cmd.category;
      const title = document.createElement("strong");
      title.textContent = cmd.title;
      left.append(cat, title);

      btn.append(left);
      if (cmd.shortcut) {
        const kbd = document.createElement("span");
        kbd.className = "kbd";
        kbd.textContent = cmd.shortcut;
        btn.append(kbd);
      }

      btn.onclick = () => {
        paletteDialog.close();
        cmd.run();
      };
      listWrap.append(btn);
    });
  }

  searchInput.oninput = () => {
    activeIndex = 0;
    renderCommands();
  };

  searchInput.addEventListener("keydown", (e) => {
    if (!filtered.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      activeIndex = (activeIndex + 1) % Math.min(32, filtered.length);
      renderCommands();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const len = Math.min(32, filtered.length);
      activeIndex = (activeIndex - 1 + len) % len;
      renderCommands();
    } else if (e.key === "Enter") {
      e.preventDefault();
      const chosen = filtered[activeIndex];
      if (chosen) {
        paletteDialog.close();
        chosen.run();
      }
    }
  });

  return {
    open: () => {
      searchInput.value = "";
      activeIndex = 0;
      paletteDialog.open();
      renderCommands();
      setTimeout(() => searchInput.focus(), 0);
    },
  };
}
