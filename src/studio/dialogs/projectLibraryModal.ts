import {
  deleteLibraryProject,
  listLibraryProjects,
  loadLibraryProject,
  saveLibraryProject,
} from "../storage";
import { createDialogShell, StudioModalBridge } from "./dialogShell";

export function createProjectLibraryModal(bridge: StudioModalBridge) {
  const libraryDialog = createDialogShell("libraryModal", "Project Library (IndexedDB)");
  const libTop = document.createElement("div");
  libTop.className = "af-btn-row";
  libTop.style.justifyContent = "space-between";
  const libInfo = document.createElement("span");
  libInfo.className = "af-muted";
  libInfo.textContent = "Stores multi-megabyte projects locally beyond browser cookie/localStorage limits.";
  const saveToLibBtn = document.createElement("button");
  saveToLibBtn.type = "button";
  saveToLibBtn.className = "primary";
  saveToLibBtn.textContent = "Save Current Project";
  libTop.append(libInfo, saveToLibBtn);

  const filterRow = document.createElement("div");
  filterRow.className = "af-btn-row";
  filterRow.style.justifyContent = "space-between";
  const searchInput = document.createElement("input");
  searchInput.type = "text";
  searchInput.placeholder = "Filter saved projects by name...";
  searchInput.setAttribute("aria-label", "Filter saved projects");
  searchInput.style.flex = "1";
  const sortSelect = document.createElement("select");
  sortSelect.setAttribute("aria-label", "Sort saved projects");
  sortSelect.style.width = "auto";
  sortSelect.innerHTML = `<option value="recent">Recent first</option><option value="name">Name (A–Z)</option>`;
  filterRow.append(searchInput, sortSelect);

  const libList = document.createElement("div");
  libList.style.display = "flex";
  libList.style.flexDirection = "column";
  libList.style.gap = "8px";
  libraryDialog.body.append(libTop, filterRow, libList);

  let cachedItems: Awaited<ReturnType<typeof listLibraryProjects>> = [];

  function renderItems() {
    const query = searchInput.value.trim().toLowerCase();
    const sortBy = sortSelect.value;
    const filtered = cachedItems
      .filter((item) => !query || item.name.toLowerCase().includes(query))
      .sort((a, b) =>
        sortBy === "name"
          ? a.name.localeCompare(b.name)
          : new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
      );

    libList.innerHTML = "";
    if (!cachedItems.length) {
      const empty = document.createElement("div");
      empty.className = "af-muted";
      empty.textContent = "No projects saved in your IndexedDB library yet.";
      libList.append(empty);
      return;
    }
    if (!filtered.length) {
      const empty = document.createElement("div");
      empty.className = "af-muted";
      empty.textContent = `No saved projects matching "${searchInput.value.trim()}".`;
      libList.append(empty);
      return;
    }
    for (const item of filtered) {
      const row = document.createElement("div");
      row.className = "af-list-row";
      const meta = document.createElement("div");
      meta.className = "af-list-meta";
      const title = document.createElement("strong");
      title.textContent = item.name;
      const sub = document.createElement("span");
      sub.textContent = `${item.frameCount} frames · ${item.width}×${item.height} · ${new Date(item.updated_at).toLocaleString()}`;
      meta.append(title, sub);

      const btns = document.createElement("div");
      btns.style.display = "flex";
      btns.style.gap = "6px";
      const openBtn = document.createElement("button");
      openBtn.type = "button";
      openBtn.textContent = "Open";
      openBtn.onclick = async () => {
        openBtn.disabled = true;
        try {
          const loaded = await loadLibraryProject(item.project_id);
          if (!loaded) throw new Error("This saved project could not be found.");
          if (bridge.confirmReplaceProject && !(await bridge.confirmReplaceProject("Open saved project"))) return;
          bridge.loadProjectFromData(loaded);
          libraryDialog.close();
        } catch (error) {
          bridge.toast(error instanceof Error ? error.message : "Could not open the saved project.");
        } finally {
          openBtn.disabled = false;
        }
      };
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "danger";
      delBtn.textContent = "Delete";
      delBtn.onclick = async () => {
        delBtn.disabled = true;
        try {
          await deleteLibraryProject(item.project_id);
          await refreshLibraryList();
          bridge.toast("Removed from library");
        } catch (error) {
          bridge.toast(error instanceof Error ? error.message : "Could not remove the saved project.");
        } finally {
          delBtn.disabled = false;
        }
      };
      btns.append(openBtn, delBtn);
      row.append(meta, btns);
      libList.append(row);
    }
  }

  async function refreshLibraryList() {
    libList.innerHTML = `<div class="af-muted">Loading saved projects…</div>`;
    try {
      cachedItems = await listLibraryProjects();
      renderItems();
    } catch (err: unknown) {
      libList.innerHTML = "";
      const errBox = document.createElement("div");
      errBox.className = "af-error";
      errBox.textContent = err instanceof Error ? err.message : "Could not read IndexedDB library.";
      libList.append(errBox);
    }
  }

  searchInput.oninput = renderItems;
  sortSelect.onchange = renderItems;

  saveToLibBtn.onclick = async () => {
    const originalText = saveToLibBtn.textContent;
    saveToLibBtn.disabled = true;
    saveToLibBtn.textContent = "Saving…";
    try {
      const proj = bridge.getProject();
      await saveLibraryProject(proj);
      bridge.toast(`Saved "${proj.name || "Untitled animation"}" to IndexedDB library`);
      await refreshLibraryList();
    } catch (err: unknown) {
      bridge.toast(err instanceof Error ? err.message : "Library save failed");
    } finally {
      saveToLibBtn.disabled = false;
      saveToLibBtn.textContent = originalText;
    }
  };

  return {
    open: async () => {
      libraryDialog.open();
      await refreshLibraryList();
    },
  };
}
