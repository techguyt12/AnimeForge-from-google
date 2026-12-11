import { listLibraryProjects, loadLibraryProject } from "./storage";
import {
  STORY_SCENE_STARTERS,
  computeAspectPreviewBox,
  formatProjectSummary,
} from "./uiHelpers";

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
    .af-studio-home-btn { flex: 0 0 auto; font-size: 11px; padding: 6px 10px; font-weight: 700; min-height: 32px; white-space: nowrap; }
    #animeforgeNavigation {
      position: fixed; inset: 0; z-index: 40; overflow: auto;
      color: var(--text); background:
        radial-gradient(ellipse at 14% 0%, rgba(82, 226, 190, .09), transparent 40%),
        radial-gradient(ellipse at 88% 10%, rgba(59, 154, 225, .07), transparent 36%),
        var(--bg);
      font-family: inherit; overscroll-behavior: contain;
    }
    body.theme-light #animeforgeNavigation {
      background:
        radial-gradient(ellipse at 14% 0%, rgba(14, 159, 139, .08), transparent 42%),
        radial-gradient(ellipse at 88% 10%, rgba(37, 99, 235, .05), transparent 36%),
        var(--bg);
    }
    #animeforgeNavigation * { box-sizing: border-box; }
    .af-nav-shell { min-height: 100%; display: flex; flex-direction: column; }
    .af-nav-header {
      min-height: 64px; display: flex; align-items: center; gap: 20px;
      padding: 10px clamp(14px, 4vw, 48px); border-bottom: 1px solid var(--line);
      background: var(--topbar-bg); backdrop-filter: blur(14px);
      position: sticky; top: 0; z-index: 4;
    }
    .af-nav-brand { display: flex; align-items: center; gap: 10px; min-width: 0; flex-shrink: 0; }
    .af-nav-brand img { width: 40px; height: 32px; object-fit: contain; flex-shrink: 0; }
    .af-nav-brand-copy { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .af-nav-brand-title { font-size: 18px; font-weight: 800; letter-spacing: -.5px; line-height: 1.1; white-space: nowrap; }
    .af-nav-brand-title span { color: var(--accent); }
    .af-nav-brand-sub { color: var(--muted); font-size: 10px; letter-spacing: .5px; font-weight: 600; white-space: nowrap; }
    .af-nav-links { display: flex; gap: 4px; align-items: center; min-width: 0; }
    .af-nav-links button {
      padding: 8px 12px; border: 1px solid transparent; border-radius: 8px;
      background: transparent; color: var(--muted); font-size: 12px; font-weight: 600;
      white-space: nowrap; flex-shrink: 0; min-height: 36px; position: relative;
    }
    .af-nav-links button:hover { color: var(--text); background: var(--panel2); }
    .af-nav-links button[aria-current="page"] {
      background: var(--accent-soft); color: var(--accent2);
      border-color: rgba(82, 226, 190, .28);
    }
    .af-nav-header-spacer { flex: 1; min-width: 8px; }
    .af-nav-open-studio { white-space: nowrap; flex-shrink: 0; min-height: 38px; padding: 8px 15px; }
    .af-nav-main { width: min(1140px, calc(100% - 36px)); margin: 0 auto; padding: clamp(24px, 4vw, 44px) 0 48px; flex: 1; }
    .af-nav-view { display: none; }
    .af-nav-view.active { display: block; animation: af-nav-enter .16s cubic-bezier(.16, 1, .3, 1); }
    @keyframes af-nav-enter { from { opacity: .65; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }
    .af-nav-eyebrow { color: var(--accent2); font-size: 11px; letter-spacing: .8px; font-weight: 700; text-transform: uppercase; }
    .af-nav-hero { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(270px, .72fr); gap: 28px; align-items: stretch; margin-bottom: 34px; }
    .af-nav-hero-copy { display: flex; flex-direction: column; justify-content: center; }
    .af-nav-hero h1 { margin: 10px 0 12px; max-width: 680px; font-size: clamp(30px, 4.4vw, 52px); letter-spacing: -1.6px; line-height: 1.07; text-wrap: balance; }
    .af-nav-hero p { color: var(--muted); font-size: 14px; line-height: 1.65; max-width: 620px; margin: 0; }
    .af-nav-hero-actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 22px; }
    .af-nav-hero-actions button { min-height: 42px; padding: 9px 18px; font-size: 13px; white-space: nowrap; }
    .af-nav-continue-card {
      border: 1px solid rgba(82, 226, 190, .28); border-radius: 16px; padding: 20px;
      background: linear-gradient(155deg, rgba(82, 226, 190, .09), var(--panel) 58%);
      box-shadow: var(--shadow); display: flex; flex-direction: column; justify-content: space-between; gap: 14px;
    }
    body.theme-light .af-nav-continue-card { background: linear-gradient(155deg, rgba(14, 159, 139, .08), #ffffff 65%); }
    .af-nav-continue-kicker { display: block; color: var(--accent2); font-size: 11px; font-weight: 700; letter-spacing: .6px; text-transform: uppercase; }
    .af-nav-continue-card strong { display: block; margin: 6px 0 5px; font-size: 18px; line-height: 1.3; overflow-wrap: anywhere; }
    .af-nav-continue-card p { font-size: 12px; color: var(--muted); margin: 0; font-variant-numeric: tabular-nums; }
    .af-nav-continue-card button { width: 100%; min-height: 42px; font-size: 13px; }
    .af-nav-section-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 14px; margin: 28px 0 14px; }
    .af-nav-section-head h2 { margin: 0; font-size: 17px; letter-spacing: -.3px; }
    .af-nav-section-head p { margin: 4px 0 0; color: var(--muted); font-size: 12px; }
    .af-nav-section-actions { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
    .af-nav-section-actions button { font-size: 12px; min-height: 36px; padding: 6px 12px; white-space: nowrap; }
    .af-nav-recent-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
    .af-nav-recent-card {
      display: flex; align-items: center; gap: 14px; min-width: 0; padding: 14px;
      border: 1px solid var(--line); border-radius: 12px; background: var(--panel);
      transition: border-color .15s, background .15s;
    }
    .af-nav-recent-card:hover { border-color: var(--muted); background: var(--panel2); }
    .af-nav-project-icon {
      flex: 0 0 46px; width: 46px; height: 46px; display: grid; place-items: center;
      border: 1px solid var(--line); border-radius: 10px; background: var(--panel2); color: var(--accent2);
    }
    .af-nav-aspect-preview {
      border: 1.8px solid var(--accent); border-radius: 3px;
      background: var(--accent-soft);
    }
    .af-nav-recent-meta { flex: 1; min-width: 0; }
    .af-nav-recent-meta strong { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 650; }
    .af-nav-recent-meta span { display: block; margin-top: 4px; color: var(--muted); font-size: 11px; font-variant-numeric: tabular-nums; }
    .af-nav-recent-card button { flex: 0 0 auto; font-size: 12px; min-height: 38px; padding: 6px 14px; white-space: nowrap; }
    .af-nav-empty {
      grid-column: 1 / -1; border: 1px dashed var(--line); background: var(--panel); border-radius: 12px;
      padding: 20px; color: var(--muted); font-size: 12px; line-height: 1.6;
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px;
    }
    .af-nav-shortcuts {
      display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px;
      margin-top: 32px; padding-top: 24px; border-top: 1px solid var(--line);
    }
    .af-nav-shortcut { padding: 4px 2px; }
    .af-nav-shortcut b { display: block; margin-bottom: 6px; font-size: 13px; color: var(--text); font-weight: 700; }
    .af-nav-shortcut p { margin: 0; color: var(--muted); font-size: 12px; line-height: 1.6; }
    .af-nav-page-head { margin-bottom: 24px; }
    .af-nav-page-head h1 { font-size: clamp(28px, 4vw, 40px); letter-spacing: -1.1px; margin: 8px 0; text-wrap: balance; }
    .af-nav-page-head p { color: var(--muted); font-size: 13px; line-height: 1.6; max-width: 700px; margin: 0; }
    .af-nav-choice-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
    .af-nav-choice {
      display: flex; flex-direction: column; align-items: flex-start; text-align: left; gap: 10px;
      min-height: 168px; padding: 20px; border-radius: 14px; background: var(--panel); border: 1px solid var(--line);
      color: var(--text); transition: border-color .15s, transform .15s, background .15s;
    }
    .af-nav-choice.af-choice-primary {
      border-color: rgba(82, 226, 190, .35);
      background: linear-gradient(155deg, rgba(82, 226, 190, .09), var(--panel) 60%);
    }
    body.theme-light .af-nav-choice.af-choice-primary {
      background: linear-gradient(155deg, rgba(14, 159, 139, .08), #ffffff 65%);
    }
    .af-nav-choice:hover { border-color: var(--accent); background: var(--panel2); transform: translateY(-2px); }
    .af-nav-choice-icon {
      width: 38px; height: 38px; border-radius: 10px; display: grid; place-items: center;
      background: var(--panel2); border: 1px solid var(--line); color: var(--accent2);
    }
    .af-nav-choice.af-choice-primary .af-nav-choice-icon {
      background: var(--accent-soft); border-color: rgba(82, 226, 190, .35);
    }
    .af-nav-choice-icon svg { width: 18px; height: 18px; stroke: currentColor; fill: none; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }
    .af-nav-choice strong { font-size: 15px; font-weight: 700; }
    .af-nav-choice-desc { color: var(--muted); font-size: 12px; line-height: 1.55; }
    .af-nav-story-layout { display: grid; grid-template-columns: minmax(0, 1.45fr) minmax(240px, .75fr); gap: 18px; align-items: start; }
    .af-nav-story-card { padding: clamp(16px, 3vw, 24px); border: 1px solid var(--line); border-radius: 16px; background: var(--panel); }
    .af-nav-story-label-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 8px; }
    .af-nav-story-label-row label { font-size: 11px; font-weight: 700; color: var(--text); margin: 0; letter-spacing: .3px; }
    .af-nav-story-hint { font-size: 11px; color: var(--muted); }
    .af-nav-story-starters { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
    .af-nav-starter-btn {
      font-size: 11px; padding: 6px 11px; border-radius: 8px;
      background: var(--panel2); border: 1px solid var(--line); color: var(--text); min-height: 32px;
    }
    .af-nav-starter-btn:hover { border-color: var(--accent); color: var(--accent2); }
    .af-nav-story-card textarea {
      display: block; width: 100%; min-height: 168px; resize: vertical; padding: 13px;
      border: 1px solid var(--line); border-radius: 10px; background: var(--bg); color: var(--text);
      font: inherit; font-size: 13px; line-height: 1.6;
    }
    .af-nav-story-card textarea:focus { outline: 2px solid var(--accent); outline-offset: 1px; }
    .af-nav-story-actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 14px; }
    .af-nav-story-actions button { min-height: 42px; padding: 9px 16px; font-size: 13px; }
    .af-nav-story-guide { padding: 18px; border: 1px solid var(--line); border-radius: 16px; background: var(--panel); display: flex; flex-direction: column; gap: 12px; }
    .af-nav-story-guide h2 { margin: 0; font-size: 14px; }
    .af-nav-guide-step { display: flex; flex-direction: column; gap: 3px; padding-top: 10px; border-top: 1px solid var(--line); }
    .af-nav-guide-step:first-of-type { border-top: 0; padding-top: 0; }
    .af-nav-guide-step strong { font-size: 12px; color: var(--text); }
    .af-nav-guide-step span { font-size: 11px; color: var(--muted); line-height: 1.5; }
    .af-nav-note { margin-top: 14px; color: var(--muted); font-size: 11px; line-height: 1.55; }
    .af-nav-footer { padding: 16px 20px; border-top: 1px solid var(--line); color: var(--muted); font-size: 11px; text-align: center; }

    @media (max-width: 920px) {
      .af-nav-hero { grid-template-columns: 1fr; gap: 20px; }
      .af-nav-continue-card { max-width: 560px; }
      .af-nav-story-layout { grid-template-columns: 1fr; }
    }
    @media (max-width: 680px) {
      .af-nav-header { min-height: 56px; gap: 8px; padding: 10px 12px; flex-wrap: wrap; }
      .af-nav-brand { min-width: 0; flex: 1; gap: 8px; }
      .af-nav-brand img { width: 34px; height: 28px; }
      .af-nav-brand-title { font-size: 16px; }
      .af-nav-brand-sub { font-size: 9px; }
      .af-nav-header-spacer { display: none; }
      .af-nav-links { order: 3; width: 100%; display: grid; grid-template-columns: auto auto 1fr; gap: 4px; padding-top: 4px; border-top: 1px solid var(--line); }
      .af-nav-links button { padding: 8px 10px; font-size: 11px; min-height: 40px; }
      .af-nav-open-studio { margin-left: auto; font-size: 11px; padding: 7px 12px; min-height: 38px; }
      .af-nav-main { width: calc(100% - 24px); padding: 20px 0 32px; }
      .af-nav-hero { gap: 16px; margin-bottom: 24px; }
      .af-nav-hero h1 { font-size: clamp(28px, 8.5vw, 38px); letter-spacing: -1.1px; }
      .af-nav-hero p { font-size: 13px; }
      .af-nav-hero-actions button { flex: 1 1 auto; min-height: 44px; justify-content: center; }
      .af-nav-continue-card { padding: 16px; max-width: none; }
      .af-nav-continue-card button { min-height: 44px; }
      .af-nav-section-head { flex-wrap: wrap; align-items: center; gap: 10px; }
      .af-nav-section-actions { width: 100%; justify-content: flex-start; }
      .af-nav-section-actions button { min-height: 40px; flex: 1; }
      .af-nav-recent-list, .af-nav-choice-grid { grid-template-columns: 1fr; }
      .af-nav-recent-card { padding: 12px; gap: 10px; }
      .af-nav-recent-card button { min-height: 40px; }
      .af-nav-shortcuts { grid-template-columns: 1fr; gap: 12px; margin-top: 22px; padding-top: 18px; }
      .af-nav-choice { min-height: 136px; padding: 16px; }
      .af-nav-story-card textarea { min-height: 136px; }
      .af-nav-story-actions button { flex: 1 1 160px; min-height: 44px; }
    }
    @media (max-width: 380px) {
      .af-nav-links { grid-template-columns: repeat(3, minmax(0, 1fr)); }
      .af-nav-links button { padding: 8px 4px; font-size: 10.5px; letter-spacing: -.15px; }
      .af-nav-brand-sub { display: none; }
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
