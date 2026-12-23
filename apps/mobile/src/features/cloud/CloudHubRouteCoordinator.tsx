import type { EnvironmentId } from "@t3tools/contracts";
import { useEffect } from "react";
import { AppState } from "react-native";

import { followEnvironment } from "../../connection/onboarding";
import { useEnvironments } from "../../state/environments";
import { useAtomCommand } from "../../state/use-atom-command";
import { recoverFromCloudHub, unreachableEnvironmentIds } from "./hubRouteRecovery";

// A short drop heals at the saved address, so the account is asked only after it lasts.
const FIRST_LOOKUP_DELAY_MS = 3_000;
const LOOKUP_INTERVAL_MS = 30_000;

/** A computer's quick tunnel gets a new address on every restart; this keeps the phone on it. */
export function CloudHubRouteCoordinator() {
  const { environments } = useEnvironments();
  const follow = useAtomCommand(followEnvironment, { reportFailure: false });
  const unreachable = JSON.stringify(unreachableEnvironmentIds(environments));

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls the hub only while a paired computer is unreachable
  useEffect(() => {
    const environmentIds = JSON.parse(unreachable) as ReadonlyArray<EnvironmentId>;
    if (environmentIds.length === 0) return;
    const lookup = () => {
      if (AppState.currentState !== "active") return;
      void recoverFromCloudHub(environmentIds, (environmentId, hosts) =>
        follow({ environmentId, hosts }),
      );
    };
    const first = setTimeout(lookup, FIRST_LOOKUP_DELAY_MS);
    const repeat = setInterval(lookup, LOOKUP_INTERVAL_MS);
    const resumed = AppState.addEventListener("change", lookup);
    return () => {
      clearTimeout(first);
      clearInterval(repeat);
      resumed.remove();
    };
  }, [unreachable, follow]);

  return null;
}
