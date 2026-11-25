import { createFileRoute } from "@tanstack/react-router";
import { useGT } from "gt-react";

import { LunaxCoreHome } from "../components/lunax/LunaxCoreHome";
import { SidebarInset } from "../components/ui/sidebar";
import { workspaceAreaProps } from "../lib/workspaceFocus";

function LunaxRouteView() {
  const gt = useGT();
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

export const Route = createFileRoute("/_chat/lunax")({
  component: LunaxRouteView,
});
