import { createAiDirectorModal } from "./dialogs/aiDirectorModal";
import { createCollabModal } from "./dialogs/collabModal";
import { createCommandPaletteModal } from "./dialogs/commandPaletteModal";
import {
  DirectorPlan,
  NewProjectSettings,
  StudioCommandItem,
  StudioModalBridge,
  StudioPreferencesSnapshot,
} from "./dialogs/dialogShell";
import { createNewProjectWizardModal } from "./dialogs/newProjectWizardModal";
import { createProjectLibraryModal } from "./dialogs/projectLibraryModal";
import { createScriptConsoleModal } from "./dialogs/scriptConsoleModal";
import { createSettingsHubModal } from "./dialogs/settingsHubModal";
import { createShortcutsModal } from "./dialogs/shortcutsModal";

export type {
  DirectorPlan,
  NewProjectSettings,
  StudioCommandItem,
  StudioModalBridge,
  StudioPreferencesSnapshot,
};

export function createStudioModals(bridge: StudioModalBridge) {
  const aiDirector = createAiDirectorModal(bridge);
  const library = createProjectLibraryModal(bridge);
  const collab = createCollabModal(bridge);
  const scriptConsole = createScriptConsoleModal(bridge);
  const shortcuts = createShortcutsModal();
  const newProjWizard = createNewProjectWizardModal(bridge);
  const settingsHub = createSettingsHubModal(bridge, {
    openShortcuts: shortcuts.open,
    openScriptConsole: scriptConsole.open,
  });
  const commandPalette = createCommandPaletteModal(bridge);

  return {
    openAiDirector: aiDirector.open,
    openNewProjectWizard: newProjWizard.open,
    openLibrary: library.open,
    openCollab: collab.open,
    refreshCollabModal: collab.refresh,
    openScriptConsole: scriptConsole.open,
    openShortcuts: shortcuts.open,
    openSettingsHub: settingsHub.open,
    openCommandPalette: commandPalette.open,
  };
}
