import { listLibraryProjects, loadLibraryProject } from "./storage";

export interface StudioNavigationProject {
  project_id: string;
  name: string;
  updated_at?: string;
  fps: number;
  canvas: { width: number; height: number };
  frames: unknown[];
}

export interface StudioNavigationBridge {
  getProject: () => StudioNavigationProject;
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

const STYLE_ID = "animeforge-navigation-styles";

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
    body.af-nav-pending .app, body:not(.af-nav-studio) .app { display: none !important; }
    body.af-nav-studio .app { display: grid; }
    body:not(.af-nav-studio) #animeforgeNavigation { display: block; }
    body.af-nav-studio #animeforgeNavigation { display: none; }
    body.af-nav-studio .quickstart-card,
    body.af-nav-studio #aiDirectorBtn { display: none !important; }
    body.af-nav-studio .topbar .brand,
    body.af-nav-studio .topbar .brand + .divider-v { display: none !important; }
    .af-studio-home-btn { flex: 0 0 auto; font-size: 11px; padding: 6px 9px; font-weight: 700; }
    #animeforgeNavigation {
      position: fixed; inset: 0; z-index: 40; overflow: auto;
      color: var(--text); background:
        radial-gradient(ellipse at 12% 0%, rgba(43, 149, 179, .13), transparent 38%),
        radial-gradient(ellipse at 92% 8%, rgba(82, 226, 190, .08), transparent 34%),
        var(--bg);
      font-family: inherit; overscroll-behavior: contain;
    }
    #animeforgeNavigation * { box-sizing: border-box; }
    .af-nav-shell { min-height: 100%; display: flex; flex-direction: column; }
    .af-nav-header {
      min-height: 72px; display: flex; align-items: center; gap: 24px;
      padding: 12px clamp(16px, 4vw, 56px); border-bottom: 1px solid var(--line);
      background: rgba(12, 17, 25, .82); backdrop-filter: blur(16px);
      position: sticky; top: 0; z-index: 4;
    }
    body.theme-light .af-nav-header { background: rgba(255,255,255,.86); }
    .af-nav-brand { display: flex; align-items: center; gap: 11px; min-width: 220px; }
    .af-nav-brand img { width: 48px; height: 38px; object-fit: contain; }
    .af-nav-brand-copy { display: flex; flex-direction: column; gap: 3px; }
    .af-nav-brand-title { font-size: 20px; font-weight: 850; letter-spacing: -.7px; }
    .af-nav-brand-title span { color: #55d9dc; }
    .af-nav-brand-sub { color: var(--muted); font-size: 10px; letter-spacing: 1.1px; text-transform: uppercase; font-weight: 700; }
    .af-nav-links { display: flex; gap: 6px; align-items: center; }
    .af-nav-links button { padding: 8px 12px; border-color: transparent; background: transparent; color: var(--muted); font-size: 12px; font-weight: 650; }
    .af-nav-links button[aria-current="page"] { background: var(--accent-soft); color: var(--accent2); border-color: rgba(82,226,190,.25); }
    .af-nav-header-spacer { flex: 1; }
    .af-nav-open-studio { white-space: nowrap; }
    .af-nav-main { width: min(1160px, calc(100% - 40px)); margin: 0 auto; padding: clamp(24px, 4vw, 48px) 0 48px; flex: 1; }
    .af-nav-view { display: none; }
    .af-nav-view.active { display: block; animation: af-nav-enter .18s ease-out; }
    @keyframes af-nav-enter { from { opacity: .55; transform: translateY(5px); } to { opacity: 1; transform: translateY(0); } }
    .af-nav-eyebrow { color: var(--accent2); font-size: 10px; letter-spacing: 1.5px; font-weight: 800; text-transform: uppercase; }
    .af-nav-hero { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(250px, .75fr); gap: 28px; align-items: center; margin-bottom: 34px; }
    .af-nav-hero h1 { margin: 10px 0 12px; max-width: 720px; font-size: clamp(32px, 5vw, 56px); letter-spacing: -2px; line-height: 1.06; }
    .af-nav-hero p { color: var(--muted); font-size: 14px; line-height: 1.7; max-width: 680px; margin: 0; }
    .af-nav-hero-actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 22px; }
    .af-nav-hero-actions button { min-height: 42px; padding: 10px 16px; }
    .af-nav-continue-card {
      border: 1px solid rgba(82,226,190,.25); border-radius: 16px; padding: 20px;
      background: linear-gradient(145deg, rgba(82,226,190,.11), rgba(24,32,44,.88) 62%);
      box-shadow: 0 18px 54px rgba(0,0,0,.18);
    }
    body.theme-light .af-nav-continue-card { background: linear-gradient(145deg, rgba(14,159,139,.1), #fff 70%); }
    .af-nav-continue-card small { display: block; color: var(--accent2); font-size: 10px; font-weight: 800; letter-spacing: 1px; text-transform: uppercase; }
    .af-nav-continue-card strong { display: block; margin: 9px 0 5px; font-size: 18px; overflow-wrap: anywhere; }
    .af-nav-continue-card p { font-size: 11px; margin: 0 0 14px; }
    .af-nav-continue-card button { width: 100%; min-height: 40px; }
    .af-nav-section-head { display: flex; align-items: end; justify-content: space-between; gap: 16px; margin: 28px 0 14px; }
    .af-nav-section-head h2 { margin: 0; font-size: 17px; letter-spacing: -.3px; }
    .af-nav-section-head p { margin: 4px 0 0; color: var(--muted); font-size: 11px; }
    .af-nav-section-head button { font-size: 11px; }
    .af-nav-recent-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
    .af-nav-recent-card {
      display: flex; align-items: center; gap: 14px; min-width: 0; padding: 14px;
      border: 1px solid var(--line); border-radius: 12px; background: var(--panel);
    }
    .af-nav-project-icon { flex: 0 0 42px; width: 42px; height: 42px; display: grid; place-items: center;
      border: 1px solid var(--line); border-radius: 10px; background: var(--panel2); color: var(--accent2); font-size: 18px; }
    .af-nav-recent-meta { flex: 1; min-width: 0; }
    .af-nav-recent-meta strong { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
    .af-nav-recent-meta span { display: block; margin-top: 4px; color: var(--muted); font-size: 10px; }
    .af-nav-recent-card button { flex: 0 0 auto; font-size: 11px; }
    .af-nav-empty { grid-column: 1 / -1; border: 1px dashed var(--line); background: var(--panel); border-radius: 12px; padding: 20px; color: var(--muted); font-size: 12px; line-height: 1.6; }
    .af-nav-shortcuts { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-top: 28px; }
    .af-nav-shortcut { padding: 16px; border: 1px solid var(--line); border-radius: 12px; background: var(--panel); }
    .af-nav-shortcut b { display: block; margin-bottom: 6px; font-size: 12px; }
    .af-nav-shortcut p { margin: 0; color: var(--muted); font-size: 11px; line-height: 1.55; }
    .af-nav-page-head { margin-bottom: 24px; }
    .af-nav-page-head h1 { font-size: clamp(28px, 4vw, 42px); letter-spacing: -1.2px; margin: 8px 0; }
    .af-nav-page-head p { color: var(--muted); font-size: 13px; line-height: 1.6; max-width: 720px; margin: 0; }
    .af-nav-choice-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
    .af-nav-choice {
      display: flex; flex-direction: column; align-items: flex-start; text-align: left; gap: 10px;
      min-height: 180px; padding: 20px; border-radius: 14px; background: var(--panel); border: 1px solid var(--line);
      color: var(--text); transition: border-color .15s, transform .15s, background .15s;
    }
    .af-nav-choice:hover { border-color: var(--accent); background: var(--panel2); transform: translateY(-2px); }
    .af-nav-choice .icon { font-size: 24px; color: var(--accent2); }
    .af-nav-choice strong { font-size: 15px; }
    .af-nav-choice span:last-child { color: var(--muted); font-size: 12px; line-height: 1.55; }
    .af-nav-story-card { max-width: 820px; padding: clamp(16px, 3vw, 26px); border: 1px solid var(--line); border-radius: 16px; background: var(--panel); }
    .af-nav-story-card label { display: block; font-size: 11px; font-weight: 750; color: var(--muted); margin: 0 0 8px; }
    .af-nav-story-card textarea {
      display: block; width: 100%; min-height: 160px; resize: vertical; padding: 13px;
      border: 1px solid var(--line); border-radius: 10px; background: var(--bg); color: var(--text);
      font: inherit; font-size: 13px; line-height: 1.6;
    }
    .af-nav-story-card textarea:focus { outline: 2px solid var(--accent); outline-offset: 1px; }
    .af-nav-story-actions { display: flex; flex-wrap: wrap; gap: 9px; margin-top: 14px; }
    .af-nav-note { margin-top: 14px; color: var(--muted); font-size: 11px; line-height: 1.55; }
    .af-nav-footer { padding: 18px 24px; border-top: 1px solid var(--line); color: var(--muted); font-size: 10px; text-align: center; }
    @media (max-width: 760px) {
      .af-nav-header { min-height: 60px; gap: 10px; padding: 10px 14px; flex-wrap: wrap; }
      .af-nav-brand { min-width: 0; flex: 1; gap: 8px; }
      .af-nav-brand img { width: 38px; height: 31px; }
      .af-nav-brand-title { font-size: 17px; }
      .af-nav-brand-sub { font-size: 8px; }
      .af-nav-header-spacer { display: none; }
      .af-nav-links { order: 3; width: 100%; justify-content: space-between; }
      .af-nav-links button { flex: 1; padding: 8px 5px; font-size: 11px; }
      .af-nav-open-studio { margin-left: auto; font-size: 10px; padding: 7px 9px; }
      .af-nav-main { width: calc(100% - 28px); padding: 24px 0 32px; }
      .af-nav-hero { grid-template-columns: 1fr; gap: 18px; margin-bottom: 24px; }
      .af-nav-hero h1 { font-size: clamp(31px, 9vw, 42px); letter-spacing: -1.4px; }
      .af-nav-hero p { font-size: 12px; }
      .af-nav-continue-card { padding: 16px; }
      .af-nav-recent-list, .af-nav-choice-grid { grid-template-columns: 1fr; }
      .af-nav-recent-card { padding: 11px; gap: 9px; }
      .af-nav-project-icon { width: 36px; height: 36px; flex-basis: 36px; font-size: 16px; }
      .af-nav-recent-meta strong { font-size: 11px; }
      .af-nav-recent-card button { padding: 7px 9px; }
      .af-nav-shortcuts { grid-template-columns: 1fr; gap: 8px; margin-top: 20px; }
      .af-nav-choice { min-height: 145px; padding: 16px; }
      .af-nav-page-head h1 { font-size: 31px; }
      .af-nav-story-card textarea { min-height: 130px; }
    }
    @media (min-width: 761px) and (max-width: 980px) {
      .af-nav-hero { grid-template-columns: 1fr; }
      .af-nav-continue-card { max-width: 560px; }
    }
  `;
  document.head.appendChild(style);
}

ensureStyles();

function button(label: string, className = ""): HTMLButtonElement {
  const element = document.createElement("button");
  element.type = "button";
  if (className) element.className = className;
  element.textContent = label;
  return element;
}

export function createStudioNavigation(bridge: StudioNavigationBridge) {
  ensureStyles();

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
            <div>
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
              <small>Current workspace</small>
              <strong id="afCurrentProjectName">Untitled animation</strong>
              <p id="afCurrentProjectMeta">Continue your current session.</p>
              <button type="button" class="primary" data-action="continue">Continue Working</button>
            </aside>
          </div>

          <div class="af-nav-section-head">
            <div>
              <h2>Recent Projects</h2>
              <p>Your saved projects on this device.</p>
            </div>
            <div>
              <button type="button" data-action="refresh-projects">Refresh</button>
              <button type="button" data-action="open-library">Project Library</button>
            </div>
          </div>
          <div id="afRecentProjects" class="af-nav-recent-list" aria-live="polite">
            <div class="af-nav-empty">Loading saved projects…</div>
          </div>

          <div class="af-nav-shortcuts">
            <div class="af-nav-shortcut"><b>Make</b><p>Choose a canvas size and frame rate, then enter the drawing studio.</p></div>
            <div class="af-nav-shortcut"><b>Plan</b><p>Describe a scene and use AI Director to turn the idea into editable storyboard frames.</p></div>
            <div class="af-nav-shortcut"><b>Animate</b><p>Draw, arrange layers, work in the X-Sheet, add audio and export your movie.</p></div>
          </div>
        </section>

        <section class="af-nav-view" data-view="project" aria-labelledby="afProjectTitle">
          <div class="af-nav-page-head">
            <div class="af-nav-eyebrow">Start something new</div>
            <h1 id="afProjectTitle">Create a project</h1>
            <p>Choose how you want to begin. The canvas size, orientation, frame rate and paper colour are configured in the project setup wizard.</p>
          </div>
          <div class="af-nav-choice-grid">
            <button type="button" class="af-nav-choice" data-action="new-wizard">
              <span class="icon">＋</span><strong>Blank animation</strong>
              <span>Choose your project name, video format, canvas size, frame rate and background colour.</span>
            </button>
            <button type="button" class="af-nav-choice" data-action="sample">
              <span class="icon">▶</span><strong>Try the sample animation</strong>
              <span>Open the editable bouncing-ball project to explore drawing, layers and playback.</span>
            </button>
            <button type="button" class="af-nav-choice" data-action="open-file">
              <span class="icon">↗</span><strong>Open an existing project file</strong>
              <span>Continue from an .animeforge project package or a compatible project JSON file.</span>
            </button>
            <button type="button" class="af-nav-choice" data-action="open-library">
              <span class="icon">▤</span><strong>Open your Project Library</strong>
              <span>Browse projects saved locally in this browser, or save your current project there.</span>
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
          <div class="af-nav-story-card">
            <label for="afStoryPrompt">SCENE IDEA</label>
            <textarea id="afStoryPrompt" maxlength="6000" placeholder="Example: A young hero notices a glowing seed in the forest. The seed floats into the air, bursts into light, and reveals a tiny friendly creature. Describe the action, mood and camera movement you imagine."></textarea>
            <div class="af-nav-story-actions">
              <button type="button" class="primary" data-action="open-ai-director">Open AI Director</button>
              <button type="button" data-action="continue">Open Animation Studio</button>
            </div>
            <p class="af-nav-note">AI-generated work is previewed before it is applied. Applying a plan adds editable frames to the current project; you can still change the drawings and timing in the Studio.</p>
          </div>
        </section>
      </main>
      <footer class="af-nav-footer">AnimeForge · Projects, planning and animation in separate workspaces</footer>
    </div>
  `;

  document.body.insertBefore(shell, document.body.firstChild);

  const topbar = document.querySelector<HTMLElement>(".app .topbar");
  const brand = topbar?.querySelector<HTMLElement>(".brand");
  if (topbar && brand && !document.getElementById("afStudioHomeBtn")) {
    const homeButton = button("← Home", "af-studio-home-btn");
    homeButton.id = "afStudioHomeBtn";
    homeButton.title = "Return to AnimeForge Home";
    homeButton.addEventListener("click", () => showHome());
    topbar.insertBefore(homeButton, brand);
  }

  let refreshGeneration = 0;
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
      currentMeta.textContent = `${current.frames.length} frames · ${current.canvas.width}×${current.canvas.height} · ${current.fps} FPS`;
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
        empty.textContent = "No saved projects yet. Use Project Library to save a project here. Your current working session can still be continued above.";
        list.append(empty);
        return;
      }

      for (const item of items.slice(0, 6)) {
        const card = document.createElement("article");
        card.className = "af-nav-recent-card";
        const icon = document.createElement("div");
        icon.className = "af-nav-project-icon";
        icon.setAttribute("aria-hidden", "true");
        icon.textContent = "▶";
        const meta = document.createElement("div");
        meta.className = "af-nav-recent-meta";
        const title = document.createElement("strong");
        title.textContent = item.name || "Untitled animation";
        const details = document.createElement("span");
        const updated = item.updated_at ? new Date(item.updated_at).toLocaleDateString() : "Date unavailable";
        details.textContent = `${item.frameCount} frames · ${item.width}×${item.height} · ${updated}`;
        meta.append(title, details);

        const open = button("Open");
        open.setAttribute("aria-label", `Open ${item.name || "saved project"}`);
        open.addEventListener("click", async () => {
          open.disabled = true;
          try {
            if (!(await bridge.confirmReplaceProject())) return;
            const data = await loadLibraryProject(item.project_id);
            if (!data) throw new Error("This saved project could not be found.");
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
        bridge.openNewProjectWizard();
        break;
      case "sample":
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
