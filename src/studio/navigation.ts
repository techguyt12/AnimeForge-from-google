import type { StudioProjectDocument } from "./domain/project";
import { listLibraryProjects, loadLibraryProject } from "./storage";
import {
  STORY_SCENE_STARTERS,
  computeAspectPreviewBox,
  formatProjectSummary,
} from "./uiHelpers";

export type StudioNavigationProject = Pick<
  StudioProjectDocument,
  "project_id" | "name" | "updated_at" | "fps" | "canvas" | "frames"
>;

export interface StudioNavigationBridge {
  getProject: () => StudioNavigationProject;
  setWorkspacePreset: (preset: "drawing" | "animation" | "storyboarding" | "rigging") => void;
  openNewProjectWizard: () => void;
  openSampleProject: () => void;
  openProjectFile: () => void;
  openProjectLibrary: () => void;
  openAiDirector: (initialPrompt?: string) => void;
  confirmReplaceProject: () => Promise<boolean>;
  loadProjectFromData: (data: unknown) => void;
  toast: (message: string) => void;
  onLeaveStudio?: () => void;
}

function button(label: string, className = ""): HTMLButtonElement {
  const element = document.createElement("button");
  element.type = "button";
  if (className) element.className = className;
  element.textContent = label;
  return element;
}

export function createStudioNavigation(bridge: StudioNavigationBridge) {

  const starterChipsMarkup = STORY_SCENE_STARTERS.map(
    (s) =>
      `<button type="button" class="af-nav-starter-btn" data-starter="${s.id}" title="${s.summary}">${s.label}</button>`
  ).join("");

  const shell = document.createElement("div");
  shell.id = "animeforgeNavigation";
  shell.innerHTML = `
    <div class="af-nav-shell">
      <header class="af-nav-header">
        <div class="af-nav-brand" aria-label="AnimeForge 2D Animation Studio">
          <img src="/animeforge-mark.svg" alt="">
          <div class="af-nav-brand-copy">
            <div class="af-nav-brand-title">Anime<span>Forge</span></div>
            <div class="af-nav-brand-sub">2D Animation Studio</div>
          </div>
        </div>
        <nav class="af-nav-links" aria-label="Main navigation">
          <button type="button" data-route="home" aria-current="page">Home</button>
          <button type="button" data-route="project">New Project</button>
          <button type="button" data-route="story">Story &amp; Storyboard</button>
        </nav>
        <div class="af-nav-header-spacer"></div>
        <button type="button" class="primary af-nav-open-studio" data-action="continue">Open Studio</button>
      </header>
      <main class="af-nav-main">
        <section class="af-nav-view active" data-view="home" aria-labelledby="afHomeTitle">
          <div class="af-nav-hero">
            <div class="af-nav-hero-copy">
              <div class="af-nav-eyebrow">Your animation workspace</div>
              <h1 id="afHomeTitle">Bring your ideas to life.</h1>
              <p>Start with a blank canvas, pick up where you left off, or plan a scene before you draw. Your animation tools stay in their own focused workspace.</p>
              <div class="af-nav-hero-actions">
                <button type="button" class="primary" data-route="project">＋ New Project</button>
                <button type="button" data-action="open-file">Open Project File</button>
                <button type="button" data-route="story">Plan a Story</button>
              </div>
            </div>
            <aside class="af-nav-continue-card">
              <div>
                <span class="af-nav-continue-kicker">Current workspace</span>
                <strong id="afCurrentProjectName">Untitled animation</strong>
                <p id="afCurrentProjectMeta">Continue your current session.</p>
              </div>
              <button type="button" class="primary" data-action="continue">Continue Working</button>
            </aside>
          </div>

          <div class="af-nav-section-head">
            <div>
              <h2>Recent Projects</h2>
              <p>Your saved projects on this device.</p>
            </div>
            <div class="af-nav-section-actions">
              <button type="button" data-action="refresh-projects">Refresh</button>
              <button type="button" data-action="open-library">Project Library</button>
            </div>
          </div>
          <div id="afRecentProjects" class="af-nav-recent-list" aria-live="polite">
            <div class="af-nav-empty">Loading saved projects…</div>
          </div>

          <div class="af-nav-shortcuts">
            <div class="af-nav-shortcut"><b>01. Make</b><p>Choose a canvas size and frame rate, then enter the drawing studio.</p></div>
            <div class="af-nav-shortcut"><b>02. Plan</b><p>Describe a scene and use AI Director to turn the idea into editable storyboard frames.</p></div>
            <div class="af-nav-shortcut"><b>03. Animate</b><p>Draw, arrange layers, work in the X-Sheet, add audio and export your movie.</p></div>
          </div>
        </section>

        <section class="af-nav-view" data-view="project" aria-labelledby="afProjectTitle">
          <div class="af-nav-page-head">
            <div class="af-nav-eyebrow">Start something new</div>
            <h1 id="afProjectTitle">Create a project</h1>
            <p>Choose how you want to begin. The canvas size, orientation, frame rate and paper colour are configured in the project setup wizard.</p>
          </div>
          <section class="af-nav-mode-section" aria-labelledby="afWorkspaceModeTitle">
            <div class="af-nav-mode-heading">
              <div>
                <h2 id="afWorkspaceModeTitle">Choose your workspace</h2>
                <p>Pick the kind of work you want to start with. You can change it later.</p>
              </div>
            </div>
            <div class="af-nav-mode-grid" role="group" aria-label="Starting workspace">
              <button type="button" class="af-nav-mode-card" data-workspace-choice="drawing" aria-pressed="false">
                <span class="af-nav-mode-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 17.5 16.8 4.7a2.2 2.2 0 0 1 3.1 3.1L7.1 20.6 3 21Z"/><path d="m14.8 6.7 3.1 3.1"/></svg></span>
                <strong>Drawing</strong><span>Focus on the canvas, brushes and artwork.</span>
              </button>
              <button type="button" class="af-nav-mode-card is-selected" data-workspace-choice="animation" aria-pressed="true">
                <span class="af-nav-mode-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="m10 8 6 4-6 4Z"/></svg></span>
                <strong>Animation</strong><span>Work with frames, timing and playback.</span>
              </button>
              <button type="button" class="af-nav-mode-card" data-workspace-choice="storyboarding" aria-pressed="false">
                <span class="af-nav-mode-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3" y="3" width="8" height="8" rx="1"/><rect x="13" y="3" width="8" height="8" rx="1"/><rect x="3" y="13" width="8" height="8" rx="1"/><rect x="13" y="13" width="8" height="8" rx="1"/></svg></span>
                <strong>Storyboarding</strong><span>Plan shots, scene beats and camera ideas.</span>
              </button>
              <button type="button" class="af-nav-mode-card" data-workspace-choice="rigging" aria-pressed="false">
                <span class="af-nav-mode-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="2.5"/><circle cx="5" cy="18" r="2.5"/><circle cx="19" cy="18" r="2.5"/><path d="m10.8 7.2-4.2 8.4m6.6-8.4 4.2 8.4M7.5 18h9"/></svg></span>
                <strong>Rigging</strong><span>Start with character joints and pose controls.</span>
              </button>
            </div>
          </section>
          <div class="af-nav-choice-grid">
            <button type="button" class="af-nav-choice af-choice-primary" data-action="new-wizard">
              <span class="af-nav-choice-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></span>
              <strong>Blank animation</strong>
              <span class="af-nav-choice-desc">Choose your project name, video format, canvas size, frame rate and background colour.</span>
            </button>
            <button type="button" class="af-nav-choice" data-action="sample">
              <span class="af-nav-choice-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><polygon points="6 4 20 12 6 20 6 4"/></svg></span>
              <strong>Try the sample animation</strong>
              <span class="af-nav-choice-desc">Open the editable bouncing-ball project to explore drawing, layers and playback.</span>
            </button>
            <button type="button" class="af-nav-choice" data-action="open-file">
              <span class="af-nav-choice-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg></span>
              <strong>Open an existing project file</strong>
              <span class="af-nav-choice-desc">Continue from an .animeforge project package or a compatible project JSON file.</span>
            </button>
            <button type="button" class="af-nav-choice" data-action="open-library">
              <span class="af-nav-choice-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg></span>
              <strong>Open your Project Library</strong>
              <span class="af-nav-choice-desc">Browse projects saved locally in this browser, or save your current project there.</span>
            </button>
          </div>
          <p class="af-nav-note">Your existing projects are not changed just by opening this page. Creating a new scene uses the app's existing unsaved-work confirmation.</p>
        </section>

        <section class="af-nav-view" data-view="story" aria-labelledby="afStoryTitle">
          <div class="af-nav-page-head">
            <div class="af-nav-eyebrow">Think before you draw</div>
            <h1 id="afStoryTitle">Story &amp; Storyboard</h1>
            <p>Describe the moment you want to animate. AI Director can turn the brief into a sequence of editable frames, with suggested camera moves and character poses.</p>
          </div>
          <div class="af-nav-story-layout">
            <div class="af-nav-story-card">
              <div class="af-nav-story-label-row">
                <label for="afStoryPrompt">Scene Brief</label>
                <span class="af-nav-story-hint">Action · Mood · Camera</span>
              </div>
              <div class="af-nav-story-starters" aria-label="Example scene starters">${starterChipsMarkup}</div>
              <textarea id="afStoryPrompt" maxlength="6000" placeholder="Example: A young hero notices a glowing seed in the forest. The seed floats into the air, bursts into light, and reveals a tiny friendly creature. Describe the action, mood and camera movement you imagine."></textarea>
              <div class="af-nav-story-actions">
                <button type="button" class="primary" data-action="open-ai-director">Open AI Director</button>
                <button type="button" data-action="continue">Open Animation Studio</button>
              </div>
              <p class="af-nav-note">AI-generated work is previewed before it is applied. Applying a plan adds editable frames to the current project; you can still change the drawings and timing in the Studio.</p>
            </div>
            <aside class="af-nav-story-guide" aria-label="Storyboard workflow guide">
              <h2>From Brief to Editable Frames</h2>
              <div class="af-nav-guide-step">
                <strong>1. Write or pick a scene starter</strong>
                <span>Include who is moving, the emotional beat, and any camera pan or zoom.</span>
              </div>
              <div class="af-nav-guide-step">
                <strong>2. Preview in AI Director</strong>
                <span>Inspect thumbnails, frame count, and suggested FPS before anything touches your project.</span>
              </div>
              <div class="af-nav-guide-step">
                <strong>3. Refine in the Studio</strong>
                <span>Every generated stroke, IK rig pose, and camera keyframe remains fully editable and undoable.</span>
              </div>
            </aside>
          </div>
        </section>
      </main>
      <footer class="af-nav-footer">AnimeForge · Projects, planning and animation in separate workspaces</footer>
    </div>
  `;

  document.body.insertBefore(shell, document.body.firstChild);

  const topbar = document.querySelector<HTMLElement>(".app .topbar");
  const projectTitle = topbar?.querySelector<HTMLElement>(".project-title");
  if (topbar && projectTitle && !document.getElementById("afStudioHomeBtn")) {
    const homeButton = button("", "af-studio-home-btn");
    homeButton.id = "afStudioHomeBtn";
    homeButton.title = "Return to AnimeForge Home";
    homeButton.setAttribute("aria-label", "Home");
    homeButton.innerHTML = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z" fill="currentColor" stroke="none"/></svg>';
    homeButton.addEventListener("click", () => showHome());
    topbar.insertBefore(homeButton, projectTitle);
  }

  let refreshGeneration = 0;
  let selectedWorkspacePreset: "drawing" | "animation" | "storyboarding" | "rigging" = "animation";
  let activeView: "home" | "project" | "story" | "studio" = "home";

  function setView(view: "home" | "project" | "story" | "studio") {
    if (activeView === "studio" && view !== "studio") bridge.onLeaveStudio?.();
    activeView = view;
    document.body.classList.remove("af-nav-pending", "af-nav-home", "af-nav-project", "af-nav-story", "af-nav-studio");
    document.body.classList.add(`af-nav-${view}`);

    shell.querySelectorAll<HTMLElement>("[data-view]").forEach((section) => {
      section.classList.toggle("active", section.dataset.view === view);
    });
    shell.querySelectorAll<HTMLButtonElement>("[data-route]").forEach((navButton) => {
      const current = navButton.dataset.route === view;
      if (current) navButton.setAttribute("aria-current", "page");
      else navButton.removeAttribute("aria-current");
    });

    if (view === "studio") {
      requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
    } else if (view === "home") {
      void refreshRecentProjects();
    }
  }

  function showHome() { setView("home"); }
  function showProjectSetup() { setView("project"); }
  function showStory() { setView("story"); }
  function showStudio() { setView("studio"); }

  async function refreshRecentProjects() {
    const generation = ++refreshGeneration;
    const list = shell.querySelector<HTMLElement>("#afRecentProjects");
    const currentName = shell.querySelector<HTMLElement>("#afCurrentProjectName");
    const currentMeta = shell.querySelector<HTMLElement>("#afCurrentProjectMeta");
    if (!list || activeView !== "home") return;

    const current = bridge.getProject();
    if (currentName) currentName.textContent = current.name || "Untitled animation";
    if (currentMeta) {
      currentMeta.textContent = formatProjectSummary(
        current.frames.length,
        current.canvas.width,
        current.canvas.height,
        current.fps
      );
    }
    list.replaceChildren(Object.assign(document.createElement("div"), {
      className: "af-nav-empty",
      textContent: "Loading saved projects…",
    }));

    try {
      const items = await listLibraryProjects();
      if (generation !== refreshGeneration || activeView !== "home") return;
      list.replaceChildren();
      if (!items.length) {
        const empty = document.createElement("div");
        empty.className = "af-nav-empty";
        const msg = document.createElement("span");
        msg.textContent = "No saved projects yet. Use Project Library to save a project here, or try the editable sample scene.";
        const tryBtn = button("Try Sample Scene");
        tryBtn.dataset.action = "sample";
        empty.append(msg, tryBtn);
        list.append(empty);
        return;
      }

      for (const item of items.slice(0, 6)) {
        const card = document.createElement("article");
        card.className = "af-nav-recent-card";
        const icon = document.createElement("div");
        icon.className = "af-nav-project-icon";
        icon.setAttribute("aria-hidden", "true");
        const boxDims = computeAspectPreviewBox(item.width, item.height, 26);
        const box = document.createElement("div");
        box.className = "af-nav-aspect-preview";
        box.style.width = `${boxDims.width}px`;
        box.style.height = `${boxDims.height}px`;
        icon.append(box);

        const meta = document.createElement("div");
        meta.className = "af-nav-recent-meta";
        const title = document.createElement("strong");
        title.textContent = item.name || "Untitled animation";
        const details = document.createElement("span");
        const updated = item.updated_at ? new Date(item.updated_at).toLocaleDateString() : "Date unavailable";
        details.textContent = `${formatProjectSummary(item.frameCount, item.width, item.height)} · ${updated}`;
        meta.append(title, details);

        const open = button("Open");
        open.setAttribute("aria-label", `Open ${item.name || "saved project"}`);
        open.addEventListener("click", async () => {
          open.disabled = true;
          try {
            const data = await loadLibraryProject(item.project_id);
            if (!data) throw new Error("This saved project could not be found.");
            // Confirm after the async read so edits made while IndexedDB is loading
            // are included in the replacement warning.
            if (!(await bridge.confirmReplaceProject())) return;
            bridge.loadProjectFromData(data);
            showStudio();
          } catch (error) {
            bridge.toast(error instanceof Error ? error.message : "Could not open the saved project.");
          } finally {
            open.disabled = false;
          }
        });

        card.append(icon, meta, open);
        list.append(card);
      }
    } catch (error) {
      if (generation !== refreshGeneration || activeView !== "home") return;
      const message = error instanceof Error ? error.message : "Could not read your saved projects.";
      list.replaceChildren(Object.assign(document.createElement("div"), {
        className: "af-nav-empty",
        textContent: message,
      }));
    }
  }

  shell.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const starterBtn = target.closest<HTMLButtonElement>("[data-starter]");
    if (starterBtn) {
      const starter = STORY_SCENE_STARTERS.find((item) => item.id === starterBtn.dataset.starter);
      const input = shell.querySelector<HTMLTextAreaElement>("#afStoryPrompt");
      if (starter && input) {
        input.value = starter.prompt;
        input.focus();
      }
      return;
    }

    const workspaceChoice = target.closest<HTMLButtonElement>("[data-workspace-choice]");
    if (workspaceChoice) {
      const choice = workspaceChoice.dataset.workspaceChoice;
      if (choice === "drawing" || choice === "animation" || choice === "storyboarding" || choice === "rigging") {
        selectedWorkspacePreset = choice;
        shell.querySelectorAll<HTMLButtonElement>("[data-workspace-choice]").forEach((candidate) => {
          const selected = candidate.dataset.workspaceChoice === choice;
          candidate.classList.toggle("is-selected", selected);
          candidate.setAttribute("aria-pressed", String(selected));
        });
      }
      return;
    }

    const routeButton = target.closest<HTMLButtonElement>("[data-route]");
    if (routeButton) {
      const route = routeButton.dataset.route;
      if (route === "home") showHome();
      else if (route === "project") showProjectSetup();
      else if (route === "story") showStory();
      return;
    }

    const actionButton = target.closest<HTMLButtonElement>("[data-action]");
    if (!actionButton) return;
    switch (actionButton.dataset.action) {
      case "continue":
        showStudio();
        break;
      case "new-wizard":
        bridge.setWorkspacePreset(selectedWorkspacePreset);
        bridge.openNewProjectWizard();
        break;
      case "sample":
        bridge.setWorkspacePreset(selectedWorkspacePreset);
        bridge.openSampleProject();
        break;
      case "open-file":
        bridge.openProjectFile();
        break;
      case "open-library":
        bridge.openProjectLibrary();
        break;
      case "refresh-projects":
        void refreshRecentProjects();
        break;
      case "open-ai-director": {
        const prompt = shell.querySelector<HTMLTextAreaElement>("#afStoryPrompt")?.value.trim() || "";
        if (!prompt) {
          bridge.toast("Write a scene idea before opening AI Director.");
          shell.querySelector<HTMLTextAreaElement>("#afStoryPrompt")?.focus();
          break;
        }
        bridge.openAiDirector(prompt);
        break;
      }
    }
  });

  return {
    showHome,
    showProjectSetup,
    showStory,
    showStudio,
    refreshRecentProjects,
    get activeView() { return activeView; },
  };
}
