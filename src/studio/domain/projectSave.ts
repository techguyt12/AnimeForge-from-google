import type { StudioProjectDocument } from "./project";

export interface ProjectSaveSnapshot {
  project: StudioProjectDocument;
  projectId: string;
  projectName: string;
  editGeneration: number;
  sessionGeneration: number;
}

/**
 * Freeze the project data and identity at the start of an asynchronous export.
 * The live Studio document remains mutable while media assets are packaged.
 */
export function createProjectSaveSnapshot(
  project: StudioProjectDocument,
  editGeneration: number,
  sessionGeneration: number
): ProjectSaveSnapshot {
  const savedProject = JSON.parse(JSON.stringify(project)) as StudioProjectDocument;
  return {
    project: savedProject,
    projectId: savedProject.project_id,
    projectName: savedProject.name || "Untitled animation",
    editGeneration,
    sessionGeneration,
  };
}

/** A save may clear the dirty state only for the exact unchanged project session. */
export function isProjectSaveCurrent(
  snapshot: ProjectSaveSnapshot,
  currentProjectId: string | undefined,
  currentEditGeneration: number,
  currentSessionGeneration: number
): boolean {
  return snapshot.projectId === currentProjectId &&
    snapshot.editGeneration === currentEditGeneration &&
    snapshot.sessionGeneration === currentSessionGeneration;
}

/** True when the same project session is still open, even if it was edited. */
export function isProjectSaveSessionCurrent(
  snapshot: ProjectSaveSnapshot,
  currentProjectId: string | undefined,
  currentSessionGeneration: number
): boolean {
  return snapshot.projectId === currentProjectId &&
    snapshot.sessionGeneration === currentSessionGeneration;
}
