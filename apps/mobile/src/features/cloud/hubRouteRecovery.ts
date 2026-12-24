import {
  hasSavedBearerRoute,
  type EnvironmentPresentation,
} from "@t3tools/client-runtime/connection";
import type { EnvironmentId } from "@t3tools/contracts";

import { fetchCloudHubAddresses, loadCloudHubSession } from "./lunaxCloudHub";

/** Paired machines that are switched on but do not answer at any saved address. */
export function unreachableEnvironmentIds(
  environments: ReadonlyArray<
    Pick<EnvironmentPresentation, "entry" | "connection"> & {
      readonly environmentId: EnvironmentId;
    }
  >,
): ReadonlyArray<EnvironmentId> {
  return environments
    .filter(
      ({ entry, connection }) =>
        entry.enabled &&
        hasSavedBearerRoute(entry) &&
        (connection.phase === "reconnecting" || connection.phase === "error"),
    )
    .map((environment) => environment.environmentId);
}

/** Asks the signed-in account where its computers are now, and tries those addresses. */
export async function recoverFromCloudHub(
  environmentIds: ReadonlyArray<EnvironmentId>,
  follow: (environmentId: EnvironmentId, hosts: ReadonlyArray<string>) => Promise<unknown>,
): Promise<void> {
  const session = await loadCloudHubSession();
  if (session === null) return;
  const hosts = await fetchCloudHubAddresses(session).catch(() => []);
  if (hosts.length === 0) return;
  await Promise.all(environmentIds.map((environmentId) => follow(environmentId, hosts)));
}
