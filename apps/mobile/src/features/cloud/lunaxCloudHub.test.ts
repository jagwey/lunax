import { afterEach, describe, expect, it, vi } from "vite-plus/test";

const store = new Map<string, string>();
const mocks = vi.hoisted(() => ({
  openAuthSessionAsync: vi.fn(),
  openBrowserAsync: vi.fn(),
}));

vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn((key: string) => Promise.resolve(store.get(key) ?? null)),
  setItemAsync: vi.fn((key: string, value: string) => {
    store.set(key, value);
    return Promise.resolve();
  }),
  deleteItemAsync: vi.fn((key: string) => {
    store.delete(key);
    return Promise.resolve();
  }),
}));

vi.mock("expo-web-browser", () => ({
  openAuthSessionAsync: mocks.openAuthSessionAsync,
  openBrowserAsync: mocks.openBrowserAsync,
}));

import {
  fetchCloudHubAddresses,
  fetchCloudHubDashboard,
  loadCloudHubSession,
  mintCloudHubHostPairing,
  signInToCloudHubWithGitHub,
  signOutFromCloudHub,
} from "./lunaxCloudHub";

afterEach(() => {
  store.clear();
  vi.unstubAllGlobals();
  mocks.openAuthSessionAsync.mockReset();
  mocks.openBrowserAsync.mockReset();
});

describe("lunaxCloudHub mobile client", () => {
  it("lists where the account's computers can be reached now", async () => {
    const session = {
      hubUrl: "https://hub.example.test",
      sessionToken: "ses",
      githubLogin: "dev",
      avatarUrl: null,
    };
    const hosts = [
      {
        tunnelUrl: "https://new.trycloudflare.com",
        tailscaleUrl: null,
        lanUrls: ["http://192.168.1.5:3888"],
      },
      { tunnelUrl: null, tailscaleUrl: "https://pc.tail1.ts.net" },
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ hosts })),
    );
    expect(await fetchCloudHubAddresses(session)).toEqual([
      "https://new.trycloudflare.com",
      "http://192.168.1.5:3888",
      "https://pc.tail1.ts.net",
    ]);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 401 })),
    );
    expect(await fetchCloudHubAddresses(session)).toEqual([]);
  });

  it("completes GitHub OAuth sign-in, fetches dashboard, mints host pairing, and signs out", async () => {
    mocks.openAuthSessionAsync.mockResolvedValue({
      type: "success",
      url: "lunax://cloud-auth?code=ex_code_123",
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/api/auth/exchange")) {
        return new Response(
          JSON.stringify({
            token: "ses_token_123",
            user: { githubLogin: "jagwey", avatarUrl: "https://avatars.githubusercontent.com/u/1" },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/api/me")) {
        return new Response(
          JSON.stringify({
            primaryHost: {
              id: "host_1",
              label: "Ev PC",
              role: "primary",
              isPrimary: true,
              platform: "win32",
              version: "4.4.0",
              hasTunnel: true,
              online: true,
              lastSeenAt: "2026-11-25T10:00:00Z",
            },
            hosts: [],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/api/projects")) {
        return new Response(
          JSON.stringify({
            projects: [
              {
                id: "p1",
                name: "lunax",
                githubFullName: "jagwey/lunax",
                defaultBranch: "main",
                isPrivate: true,
                hasHostSync: true,
                hasGithub: true,
                pinned: false,
              },
            ],
            githubError: null,
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/api/hosts/host_1/mint-pairing")) {
        return new Response(
          JSON.stringify({
            pairingUrl: "https://home.trycloudflare.com#token=pair_999",
            tunnelUrl: "https://home.trycloudflare.com",
            code: "pair_999",
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const session = await signInToCloudHubWithGitHub("https://lunax.kage95.com");
    expect(session.githubLogin).toBe("jagwey");
    expect(await loadCloudHubSession()).toEqual(session);

    const dash = await fetchCloudHubDashboard(session);
    expect(dash.primaryHost?.id).toBe("host_1");
    expect(dash.projects[0]?.githubFullName).toBe("jagwey/lunax");

    const minted = await mintCloudHubHostPairing(session, "host_1");
    expect(minted.pairingUrl).toBe("https://home.trycloudflare.com#token=pair_999");

    await signOutFromCloudHub(session);
    expect(await loadCloudHubSession()).toBeNull();
  });
});
