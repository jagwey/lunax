import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { deriveThreadTitleSeed } from "@t3tools/client-runtime/operations";
import { findProjectByPath } from "@t3tools/client-runtime/state/projects";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, ModelSelection, ScopedThreadRef } from "@t3tools/contracts";
import { msg, useGT } from "gt-react";
import { useState } from "react";

import { useEnvironmentSettings } from "../../hooks/useSettings";
import { m } from "../../i18n/messages";
import { newMessageId, newProjectId, newThreadId } from "../../lib/utils";
import {
  readProjects,
  useProjects,
  useThreadShellsForProjectRefs,
  waitForProject,
  waitForThreadShell,
} from "../../state/entities";
import { projectEnvironment } from "../../state/projects";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { DEFAULT_INTERACTION_MODE } from "../../types";

interface NewArduinoChat {
  readonly text: string;
  readonly title: string;
  readonly modelSelection: ModelSelection;
}

/** The chats of the workshop folder, and the way to start one that is already at work. */
export function useArduinoChat(input: {
  readonly environmentId: EnvironmentId;
  readonly workspaceRoot: string | null;
  /** Writes the folder and its guide, so an agent never starts in an empty one. */
  readonly prepareWorkspace: () => Promise<unknown>;
}) {
  const { environmentId, workspaceRoot } = input;
  const gt = useGT();
  const { defaultRuntimeMode: runtimeMode } = useEnvironmentSettings(environmentId);
  const createProject = useAtomCommand(projectEnvironment.create, { reportFailure: false });
  const updateProject = useOrchestrationCommand(projectEnvironment.update, {
    label: "arduino workshop project",
  });
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const projects = useProjects();
  const project =
    workspaceRoot === null
      ? undefined
      : findProjectByPath(
          projects.filter((candidate) => candidate.environmentId === environmentId),
          workspaceRoot,
        );
  const projectId = project?.id;
  const refs = projectId === undefined ? [] : [scopeProjectRef(environmentId, projectId)];
  const shells = useThreadShellsForProjectRefs(refs);
  const threads = shells
    .filter((shell) => shell.archivedAt === null)
    .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  const ensureProject = async (root: string) => {
    await input.prepareWorkspace();
    const existing = findProjectByPath(
      readProjects().filter((candidate) => candidate.environmentId === environmentId),
      root,
    );
    if (existing !== undefined) {
      if (existing.archivedAt != null) {
        await updateProject({
          environmentId,
          input: { projectId: existing.id, archived: false },
        });
      }
      return existing.id;
    }
    const created = newProjectId();
    const result = await createProject({
      environmentId,
      input: {
        projectId: created,
        // oxlint-disable-next-line t3code/no-untranslated-copy -- stored on the server as the project's name, shared by every viewer
        title: "Arduino",
        workspaceRoot: root,
        createWorkspaceRootIfMissing: true,
        defaultModelSelection: null,
      },
    });
    if (result._tag === "Failure") throw squashAtomCommandFailure(result);
    await waitForProject(scopeProjectRef(environmentId, created));
    return created;
  };

  const send = async (root: string, message: NewArduinoChat): Promise<ScopedThreadRef | null> => {
    const target = await ensureProject(root);
    const threadId = newThreadId();
    const createdAt = new Date().toISOString();
    const titleSeed = deriveThreadTitleSeed({ text: message.title, attachments: [] });
    const { modelSelection } = message;
    const interactionMode = DEFAULT_INTERACTION_MODE;
    const result = await startTurn({
      environmentId,
      input: {
        threadId,
        message: { messageId: newMessageId(), role: "user", text: message.text, attachments: [] },
        modelSelection,
        titleSeed,
        runtimeMode,
        interactionMode,
        bootstrap: {
          createThread: {
            projectId: target,
            title: titleSeed,
            modelSelection,
            runtimeMode,
            interactionMode,
            branch: null,
            worktreePath: null,
            createdAt,
          },
        },
        createdAt,
      },
    });
    if (result._tag === "Failure") {
      if (isAtomCommandInterrupted(result)) return null;
      throw squashAtomCommandFailure(result);
    }
    const ref = scopeThreadRef(environmentId, threadId);
    await waitForThreadShell(ref);
    return ref;
  };

  /** Starts a chat with `text` already sent. Gives back null, with the reason shown, when it could not. */
  const start = async (message: NewArduinoChat): Promise<ScopedThreadRef | null> => {
    if (workspaceRoot === null || starting) return null;
    setStarting(true);
    setError(null);
    const ref = await send(workspaceRoot, message).catch((cause: unknown) => {
      setError(thrownErrorMessage(cause, m) ?? m(msg("Could not start the chat.")));
      return null;
    });
    setStarting(false);
    return ref;
  };

  return {
    threads,
    starting,
    error,
    dismissError: () => setError(null),
    start,
    noModelMessage: gt("No agent is ready. Add or sign in to one under Settings → Providers."),
  };
}

export type ArduinoChat = ReturnType<typeof useArduinoChat>;
