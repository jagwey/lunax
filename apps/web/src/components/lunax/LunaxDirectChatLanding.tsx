import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { RefreshIcon } from "~/components/ui/refresh-icon";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { NetworkIcon } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { isElectron } from "../../env";
import { useNewThreadHandler } from "../../hooks/useHandleNewThread";
import { useScratchProject } from "../../hooks/useScratchProject";
import {
  readProject,
  useAllEnvironmentShellsBootstrapped,
  useProjects,
  useVisibleThreadShells,
} from "../../state/entities";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { NoProjectsHero } from "../NoProjectsHero";
import { sortScopedProjectsForSidebar } from "../Sidebar.logic";
import { Button } from "../ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";
import { SidebarInset } from "../ui/sidebar";
import { WorkspacePageHeader } from "../WorkspacePageHeader";

export function LunaxDirectChatLanding({
  expectedPathname,
}: {
  readonly expectedPathname: "/" | "/chat";
}) {
  const projects = useProjects();
  const threads = useVisibleThreadShells();
  const bootstrapped = useAllEnvironmentShellsBootstrapped();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const handleNewThread = useNewThreadHandler();
  const { scratchEnvironmentId, openScratchProject } = useScratchProject();
  const router = useRouter();
  // Read at effect time; this page can stay mounted while the router is already navigating away.
  const isStillOnLanding = useEffectEvent(
    () => router.state.location.pathname === expectedPathname,
  );
  const startedAttemptRef = useRef<number | null>(null);
  const [startState, setStartState] = useState({ failed: false, retryRequest: 0 });

  const mostRecentProject =
    sortScopedProjectsForSidebar(
      projects.filter((project) => project.archivedAt == null && project.isScratch !== true),
      threads,
      "updated_at",
    )[0] ?? null;
  const scratchTargetEnvironmentId = scratchEnvironmentId(primaryEnvironmentId);
  const attempt = startState.retryRequest;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- opens a chat draft in the most recent project or falls back to a scratch draft while still on the chat landing route
  useEffect(() => {
    // Starting a draft after the user has left would replace the page they picked.
    if (startedAttemptRef.current === attempt || !isStillOnLanding()) {
      return;
    }
    if (mostRecentProject !== null) {
      const projectRef = scopeProjectRef(mostRecentProject.environmentId, mostRecentProject.id);
      if (readProject(projectRef) === null) {
        return;
      }
      startedAttemptRef.current = attempt;
      void handleNewThread(projectRef, { replace: true })
        .then((opened) => {
          if (opened === null && isStillOnLanding()) {
            setStartState((state) => ({ ...state, retryRequest: state.retryRequest + 1 }));
          }
        })
        .catch(() => {
          if (isStillOnLanding()) {
            setStartState((state) => ({ ...state, failed: true }));
          }
        });
      return;
    }

    if (!bootstrapped || scratchTargetEnvironmentId === null) {
      return;
    }
    startedAttemptRef.current = attempt;
    void openScratchProject(scratchTargetEnvironmentId)
      .then((project) => {
        if (!isStillOnLanding()) return null;
        if (project === null) {
          setStartState((state) => ({ ...state, failed: true }));
          return null;
        }
        return handleNewThread(scopeProjectRef(project.environmentId, project.id), {
          replace: true,
        });
      })
      .then((opened) => {
        if (opened === null && isStillOnLanding()) {
          setStartState((state) => ({ ...state, failed: true }));
        }
      })
      .catch(() => {
        if (isStillOnLanding()) {
          setStartState((state) => ({ ...state, failed: true }));
        }
      });
  }, [
    attempt,
    bootstrapped,
    handleNewThread,
    mostRecentProject,
    openScratchProject,
    scratchTargetEnvironmentId,
  ]);

  if (startState.failed) {
    return (
      <DraftStartError
        onRetry={() => {
          setStartState((state) => ({
            failed: false,
            retryRequest: state.retryRequest + 1,
          }));
        }}
      />
    );
  }

  if (mostRecentProject !== null || !bootstrapped || scratchTargetEnvironmentId !== null) {
    return null;
  }

  return <NoProjectsHero />;
}

function DraftStartError({ onRetry }: { readonly onRetry: () => void }) {
  const gt = useGT();
  const navigate = useNavigate();
  const contentArea = workspaceAreaProps("home", 1, gt("Home", { $context: "the home screen" }));
  return (
    <SidebarInset
      {...contentArea}
      role="main"
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      {isElectron ? <WorkspacePageHeader electron /> : null}
      <Empty className="flex-1">
        <EmptyHeader className="max-w-md">
          <EmptyTitle>
            <T>Couldn’t start a new thread</T>
          </EmptyTitle>
          <EmptyDescription>
            <T>The project is still available. Try opening the draft again.</T>
          </EmptyDescription>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Button size="sm" onClick={onRetry}>
              <RefreshIcon size="md" />
              <T>Try again</T>
            </Button>
            <Button size="sm" variant="outline" onClick={() => void navigate({ to: "/lunax" })}>
              <NetworkIcon />
              <T>Lunax Paneli</T>
            </Button>
          </div>
        </EmptyHeader>
      </Empty>
    </SidebarInset>
  );
}
