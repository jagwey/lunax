import { workspaceAreaProps } from "../lib/workspaceFocus";
import { createFileRoute } from "@tanstack/react-router";
import { useGT } from "gt-react";

import { LunaxCoreHome } from "../components/lunax/LunaxCoreHome";
import { LunaxDirectChatLanding } from "../components/lunax/LunaxDirectChatLanding";
import { useLunaxHomeMode } from "../components/lunax/lunaxModePreference";
import { HostedEmptyState } from "../components/HostedEmptyState";
import { SidebarInset } from "../components/ui/sidebar";
import { useEnvironments } from "../state/environments";

function ChatIndexRouteView() {
  const gt = useGT();
  const { authGateState } = Route.useRouteContext();
  const { environments, isReady } = useEnvironments();
  const [homeMode] = useLunaxHomeMode();

  if (authGateState.status === "hosted-static") {
    if (!isReady) return null;
    if (environments.length === 0) return <HostedEmptyState />;
  }

  if (homeMode === "lunax") {
    const contentArea = workspaceAreaProps(
      "home",
      1,
      gt("Lunax Sinir Ağı", { $context: "the Lunax neural home screen" }),
    );
    return (
      <SidebarInset
        {...contentArea}
        role="main"
        className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
      >
        <LunaxCoreHome />
      </SidebarInset>
    );
  }

  return <LunaxDirectChatLanding expectedPathname="/" />;
}

export const Route = createFileRoute("/_chat/")({
  component: ChatIndexRouteView,
});
