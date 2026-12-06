import { createFileRoute } from "@tanstack/react-router";

import { HostedEmptyState } from "../components/HostedEmptyState";
import { LunaxDirectChatLanding } from "../components/lunax/LunaxDirectChatLanding";
import { useEnvironments } from "../state/environments";

function ChatHomeRouteView() {
  const { authGateState } = Route.useRouteContext();
  const { environments, isReady } = useEnvironments();

  if (authGateState.status === "hosted-static") {
    if (!isReady) return null;
    if (environments.length === 0) return <HostedEmptyState />;
  }

  return <LunaxDirectChatLanding expectedPathname="/chat" />;
}

export const Route = createFileRoute("/_chat/chat")({
  component: ChatHomeRouteView,
});
