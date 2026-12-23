import {
  BearerConnectionProfile,
  BearerConnectionTarget,
  RelayConnectionTarget,
  type EnvironmentConnectionPhase,
} from "@t3tools/client-runtime/connection";
import { EnvironmentId } from "@t3tools/contracts";
import * as Option from "effect/Option";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

const hub = vi.hoisted(() => ({
  loadCloudHubSession: vi.fn(),
  fetchCloudHubAddresses: vi.fn(),
}));
vi.mock("./lunaxCloudHub", () => hub);

import { recoverFromCloudHub, unreachableEnvironmentIds } from "./hubRouteRecovery";

const environment = (
  id: string,
  phase: EnvironmentConnectionPhase,
  options: { readonly enabled?: boolean; readonly relay?: boolean } = {},
) => {
  const environmentId = EnvironmentId.make(id);
  const base = { environmentId, label: id };
  const connectionId = `bearer:${id}`;
  return {
    environmentId,
    connection: { phase, error: null, traceId: null },
    entry: {
      enabled: options.enabled ?? true,
      ...(options.relay
        ? { target: new RelayConnectionTarget(base), profile: Option.none() }
        : {
            target: new BearerConnectionTarget({ ...base, connectionId }),
            profile: Option.some(
              new BearerConnectionProfile({
                ...base,
                connectionId,
                httpBaseUrl: "https://old.trycloudflare.com/",
                wsBaseUrl: "wss://old.trycloudflare.com/",
              }),
            ),
          }),
    },
  };
};

beforeEach(() => {
  hub.loadCloudHubSession.mockReset();
  hub.fetchCloudHubAddresses.mockReset();
});

describe("hub route recovery", () => {
  it("looks only for paired computers that are on and not answering", () => {
    expect(
      unreachableEnvironmentIds([
        environment("connected", "connected"),
        environment("first-try", "connecting"),
        environment("lost", "reconnecting"),
        environment("failed", "error"),
        environment("off", "error", { enabled: false }),
        environment("relay", "reconnecting", { relay: true }),
      ]),
    ).toEqual(["lost", "failed"]);
  });

  it("tries the account's current addresses for each lost computer", async () => {
    const follow = vi.fn(async () => true);
    hub.loadCloudHubSession.mockResolvedValue({ hubUrl: "https://hub.example.test" });
    hub.fetchCloudHubAddresses.mockResolvedValue(["https://new.trycloudflare.com"]);
    await recoverFromCloudHub([EnvironmentId.make("lost")], follow);
    expect(follow.mock.calls).toEqual([["lost", ["https://new.trycloudflare.com"]]]);
  });

  it("does nothing signed out or while the hub cannot be reached", async () => {
    const follow = vi.fn(async () => true);
    hub.loadCloudHubSession.mockResolvedValue(null);
    await recoverFromCloudHub([EnvironmentId.make("lost")], follow);
    expect(hub.fetchCloudHubAddresses).not.toHaveBeenCalled();
    hub.loadCloudHubSession.mockResolvedValue({ hubUrl: "https://hub.example.test" });
    hub.fetchCloudHubAddresses.mockRejectedValue(new TypeError("Network request failed"));
    await recoverFromCloudHub([EnvironmentId.make("lost")], follow);
    expect(follow).not.toHaveBeenCalled();
  });
});
