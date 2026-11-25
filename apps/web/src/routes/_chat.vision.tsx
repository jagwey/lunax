import { createFileRoute } from "@tanstack/react-router";

import { LunaxVisionPanel } from "../components/lunax/LunaxVisionPanel";

export const Route = createFileRoute("/_chat/vision")({
  component: LunaxVisionPanel,
});
