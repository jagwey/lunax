import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { Outlet, createFileRoute, redirect, useMatches } from "@tanstack/react-router";

import { ThreadRouteView } from "../components/ThreadRouteView";
import { GlobalVoiceInputIndicator } from "../components/chat/GlobalVoiceInputIndicator";
import { retainThreadFindForRoute } from "../components/chat/threadFindStore";
import { isAmbientHudLocation, LunaxAmbientHud } from "../components/lunax/LunaxAmbientHud";
import { LunaxVoiceHud } from "../components/lunax/LunaxVoiceHud";
import { useLunaxHomeMode } from "../components/lunax/lunaxModePreference";
import { ThreadLinkPrompt } from "../components/promptLinks/ThreadLinkPrompt";
import { sortScopedProjectsForSidebar } from "../components/Sidebar.logic";
import { isAppModalPage } from "../components/sidebar/mainAppLocation";
import { SidebarInset } from "../components/ui/sidebar";
import { useNewThreadHandler } from "../hooks/useHandleNewThread";
import { useScratchProject } from "../hooks/useScratchProject";
import { useShownThreadRouteTarget } from "../hooks/useShownThreadRouteTarget";
import { useProjects, useVisibleThreadShells } from "../state/entities";
import { usePrimaryEnvironmentId } from "../state/environments";
import { resolveThreadRouteTarget } from "../threadRoutes";

function ChatRouteLayout() {
  const ambientHudMode = isAmbientHudLocation();
  // Render both routes here so draft promotion keeps the same ChatView mounted.
  const { shownTarget, modalOpen } = useShownThreadRouteTarget();
  const [homeMode] = useLunaxHomeMode();
  const projects = useProjects();
  const threads = useVisibleThreadShells();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const handleNewThread = useNewThreadHandler();
  const { scratchEnvironmentId, openScratchProject } = useScratchProject();
  const onLunaxHome = useMatches({
    select: (matches) =>
      matches.some(
        (match) => match.pathname === "/lunax" || (homeMode === "lunax" && match.pathname === "/"),
      ),
  });

  if (ambientHudMode) {
    return <LunaxAmbientHud />;
  }

  const handleVoiceTranscript = async (transcript: string) => {
    const trimmed = transcript.trim();
    if (trimmed.length === 0) return;

    const nonArchivedProjects = sortScopedProjectsForSidebar(
      projects.filter((project) => project.archivedAt == null),
      threads,
      "updated_at",
    );
    const preferredProject =
      nonArchivedProjects.find((project) => project.isScratch !== true) ??
      nonArchivedProjects[0] ??
      null;

    if (preferredProject !== null) {
      await handleNewThread(scopeProjectRef(preferredProject.environmentId, preferredProject.id), {
        prompt: trimmed,
      });
      return;
    }

    const scratchEnvId = scratchEnvironmentId(primaryEnvironmentId);
    if (scratchEnvId !== null) {
      const scratch = await openScratchProject(scratchEnvId);
      if (scratch) {
        await handleNewThread(scopeProjectRef(scratch.environmentId, scratch.id), {
          prompt: trimmed,
        });
      }
    }
  };

  return (
    <>
      {shownTarget?.kind === "server" && !modalOpen ? (
        <ThreadLinkPrompt threadRef={shownTarget.threadRef} />
      ) : null}
      {shownTarget ? (
        <ThreadRouteView target={shownTarget} background={modalOpen} />
      ) : modalOpen ? (
        <SidebarInset className="h-dvh" />
      ) : (
        <Outlet />
      )}
      {modalOpen ? <Outlet /> : null}
      <GlobalVoiceInputIndicator hidden={modalOpen} />
      <LunaxVoiceHud
        variant="floating"
        hidden={modalOpen || onLunaxHome}
        onTranscriptCommitted={(transcript) => void handleVoiceTranscript(transcript)}
      />
    </>
  );
}

export const Route = createFileRoute("/_chat")({
  beforeLoad: async ({ context, location }) => {
    if (
      context.authGateState.status !== "authenticated" &&
      context.authGateState.status !== "hosted-static"
    ) {
      throw redirect({ to: "/pair", replace: true });
    }
    return { appModalPage: isAppModalPage(location.pathname) };
  },
  component: ChatRouteLayout,
  // Every match carries the whole location's params, so this layout sees the thread route's too.
  onEnter: ({ context, params }) => retainThreadFindForRouteMatch(context.appModalPage, params),
  onStay: ({ context, params }) => retainThreadFindForRouteMatch(context.appModalPage, params),
  onLeave: () => retainThreadFindForRoute({ modalPage: false, threadRef: null }),
});

function retainThreadFindForRouteMatch(
  modalPage: boolean,
  params: Partial<Record<"environmentId" | "threadId", string>>,
) {
  const target = resolveThreadRouteTarget(params);
  retainThreadFindForRoute({
    modalPage,
    threadRef: target?.kind === "server" ? target.threadRef : null,
  });
}
