import { createFileRoute } from "@tanstack/react-router";
import { useGT } from "gt-react";

import { ArduinoPage } from "../components/arduino/ArduinoPage";
import { SidebarInset } from "../components/ui/sidebar";
import { workspaceAreaProps } from "../lib/workspaceFocus";

function ArduinoRouteView() {
  const gt = useGT();
  return (
    <SidebarInset
      {...workspaceAreaProps("home", 1, gt("Arduino"))}
      role="main"
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <ArduinoPage />
    </SidebarInset>
  );
}

export const Route = createFileRoute("/_chat/arduino")({
  component: ArduinoRouteView,
});
