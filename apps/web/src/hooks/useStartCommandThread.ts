import { scopeProjectRef } from "@t3tools/client-runtime/environment";

import { sortScopedProjectsForSidebar } from "../components/Sidebar.logic";
import { useComposerDraftStore } from "../composerDraftStore";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { readProjects } from "../state/entities";
import { usePrimaryEnvironmentId } from "../state/environments";
import { environmentThreadShells } from "../state/threads";
import { useNewThreadHandler } from "./useHandleNewThread";
import { useScratchProject } from "./useScratchProject";

/**
 * Opens a new thread holding a spoken or HUD command, in the project used last. Resolves false
 * when there is no project and no machine to open a scratch one on; other failures show a toast.
 */
export function useStartCommandThread(): (prompt: string) => Promise<boolean> {
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const handleNewThread = useNewThreadHandler();
  const { scratchEnvironmentId, openScratchProject } = useScratchProject();

  return async (prompt) => {
    const projects = sortScopedProjectsForSidebar(
      readProjects().filter((project) => project.archivedAt == null),
      appAtomRegistry.get(environmentThreadShells.visibleThreadShellsAtom),
      "updated_at",
    );
    let project = projects.find((candidate) => candidate.isScratch !== true) ?? projects[0] ?? null;
    if (project === null) {
      const environmentId = scratchEnvironmentId(primaryEnvironmentId);
      if (environmentId === null) return false;
      project = await openScratchProject(environmentId);
      if (project === null) return true;
    }

    const opened = await handleNewThread(scopeProjectRef(project.environmentId, project.id), {
      prompt,
    });
    if (opened === null) return true;
    // A reused draft keeps the text the user already wrote, so the command goes below it.
    const { getComposerDraft, setPrompt } = useComposerDraftStore.getState();
    const text = getComposerDraft(opened.draftId)?.prompt ?? "";
    if (!text.includes(prompt)) {
      setPrompt(opened.draftId, text.trim() === "" ? prompt : `${text.trimEnd()}\n\n${prompt}`);
    }
    return true;
  };
}
