import { createDialogShell } from "./dialogShell";

export function createShortcutsModal() {
  const shortcutsDialog = createDialogShell("shortcutsModal", "Keyboard Shortcuts & Touch Gestures");
  const scGrid = document.createElement("div");
  scGrid.className = "af-shortcut-grid";
  const groups: Array<{ title: string; items: Array<[string, string]> }> = [
    {
      title: "Drawing & Selection",
      items: [
        ["Brush / Instant Eraser", "B / E"],
        ["Command Palette", "Ctrl/⌘ + K"],
        ["Krita Radial Palette", "Q / Right-Click"],
        ["Paint Bucket Fill", "G"],
        ["Select / Lasso / Wand", "V / L / W"],
        ["Inline Text Tool", "T"],
        ["Snapping Ruler", "U"],
        ["2D IK Rigging", "K"],
        ["Brush Size − / +", "[ / ]"],
      ],
    },
    {
      title: "Canvas & Playback",
      items: [
        ["Play / Pause", "Space"],
        ["Temporary Pan", "Space + Drag / H"],
        ["Rotate Canvas", "Shift+Alt+Drag"],
        ["Flip View (Mirror)", "F"],
        ["Focus Canvas (Hide UI)", "Tab"],
        ["Toggle Top Bar", "Ctrl/⌘ + Shift + M"],
        ["Toggle Timeline Collapse", "Ctrl/⌘ + Shift + T"],
        ["Toggle Inspector / Expand Stage", "\\ / Alt+I"],
        ["Zoom In / Out", "Ctrl/⌘ + Wheel"],
        ["Undo / Redo", "Ctrl/⌘+Z / Y"],
      ],
    },
    {
      title: "Timeline & Frames",
      items: [
        ["Step Prev / Next Frame", "← / → or , / ."],
        ["Reorder Frame", "Alt + ← / →"],
        ["Duplicate Selection", "Ctrl/⌘ + D"],
        ["Copy / Paste Strokes", "Ctrl/⌘ + C / V"],
      ],
    },
    {
      title: "Touch & Tablet",
      items: [
        ["Undo Gesture", "2-Finger Tap"],
        ["Redo Gesture", "3-Finger Tap"],
        ["Pinch Zoom & Twist Rotate", "2-Finger Pinch/Twist"],
        ["Close Any Modal", "Esc"],
      ],
    },
  ];
  for (const g of groups) {
    const card = document.createElement("div");
    card.className = "af-shortcut-group";
    const h3 = document.createElement("h3");
    h3.textContent = g.title;
    card.append(h3);
    for (const [label, key] of g.items) {
      const row = document.createElement("div");
      row.className = "af-shortcut-row";
      const lbl = document.createElement("span");
      lbl.textContent = label;
      const kbd = document.createElement("span");
      kbd.className = "kbd";
      kbd.textContent = key;
      row.append(lbl, kbd);
      card.append(row);
    }
    scGrid.append(card);
  }
  shortcutsDialog.body.append(scGrid);

  return {
    open: () => shortcutsDialog.open(),
  };
}
