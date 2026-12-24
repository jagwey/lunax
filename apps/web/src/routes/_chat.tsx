import { Outlet, createFileRoute, redirect, useMatches } from "@tanstack/react-router";
import { useGT } from "gt-react";

import { ThreadRouteView } from "../components/ThreadRouteView";
import { GlobalVoiceInputIndicator } from "../components/chat/GlobalVoiceInputIndicator";
import { retainThreadFindForRoute } from "../components/chat/threadFindStore";
import { isAmbientHudLocation } from "../components/lunax/ambientHudLocation";
import { LunaxAmbientHud } from "../components/lunax/LunaxAmbientHud";
import { LunaxVoiceHud } from "../components/lunax/LunaxVoiceHud";
import { useLunaxHomeMode } from "../components/lunax/lunaxModePreference";
import { ThreadLinkPrompt } from "../components/promptLinks/ThreadLinkPrompt";
import { isAppModalPage } from "../components/sidebar/mainAppLocation";
import { SidebarInset } from "../components/ui/sidebar";
import { toastManager } from "../components/ui/toast";
import { useShownThreadRouteTarget } from "../hooks/useShownThreadRouteTarget";
import { useStartCommandThread } from "../hooks/useStartCommandThread";
import { resolveThreadRouteTarget } from "../threadRoutes";

function ChatRouteLayout() {
  const gt = useGT();
  const ambientHudMode = isAmbientHudLocation();
  // Render both routes here so draft promotion keeps the same ChatView mounted.
  const { shownTarget, modalOpen } = useShownThreadRouteTarget();
  const [homeMode] = useLunaxHomeMode();
  const startCommandThread = useStartCommandThread();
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

    if (!(await startCommandThread(trimmed))) {
      toastManager.add({
        type: "error",
        title: gt("Komutu çalıştırmak için önce ana pencerede bir ortam bağlayın."),
      });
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
