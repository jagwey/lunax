import { describe, expect, it, vi } from "vite-plus/test";

import {
  buildDiscoveryCandidates,
  classifyDiscoveredTransport,
  discoverLunaxServers,
  formatDiscoveredDisplayAddress,
  parsePrivateSubnetPrefix,
  probeLunaxEnvironment,
  rankDiscoveredServers,
  type DiscoveredLunaxServer,
} from "./lanDiscovery";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("lanDiscovery", () => {
  it("extracts RFC1918 /24 subnet prefixes and rejects loopback, link-local, public, and CGNAT IPs", () => {
    expect(parsePrivateSubnetPrefix("192.168.1.42")).toEqual({
      prefix: "192.168.1",
      selfOctet: 42,
    });
    expect(parsePrivateSubnetPrefix("10.0.4.9")).toEqual({
      prefix: "10.0.4",
      selfOctet: 9,
    });
    expect(parsePrivateSubnetPrefix("172.20.10.5")).toEqual({
      prefix: "172.20.10",
      selfOctet: 5,
    });
    expect(parsePrivateSubnetPrefix("127.0.0.1")).toBeNull();
    expect(parsePrivateSubnetPrefix("169.254.1.2")).toBeNull();
    expect(parsePrivateSubnetPrefix("100.88.1.5")).toBeNull();
    expect(parsePrivateSubnetPrefix("8.8.8.8")).toBeNull();
    expect(parsePrivateSubnetPrefix(null)).toBeNull();
  });

  it("classifies Tailscale HTTPS, plain Tailnet, and LAN server URLs accurately", () => {
    expect(classifyDiscoveredTransport("https://osman-pc.tail1234.ts.net")).toEqual({
      transport: "tailscale-https",
      isTailscaleHttps: true,
    });
    expect(classifyDiscoveredTransport("http://100.88.12.4:3888")).toEqual({
      transport: "tailnet",
      isTailscaleHttps: false,
    });
    expect(classifyDiscoveredTransport("http://osman-pc.tail1234.ts.net:3888")).toEqual({
      transport: "tailnet",
      isTailscaleHttps: false,
    });
    expect(classifyDiscoveredTransport("http://192.168.1.50:3888")).toEqual({
      transport: "lan",
      isTailscaleHttps: false,
    });
    expect(formatDiscoveredDisplayAddress("https://osman-pc.tail1234.ts.net/")).toBe(
      "osman-pc.tail1234.ts.net",
    );
    expect(formatDiscoveredDisplayAddress("http://192.168.1.50:3888/")).toBe("192.168.1.50:3888");
  });

  it("builds prioritized, deduplicated discovery candidates across Tailscale hints, known hosts, and LAN subnet", () => {
    const candidates = buildDiscoveryCandidates({
      tailscaleHints: ["studio-pc.tailnet.ts.net", "https://studio-pc.tailnet.ts.net/"],
      knownUrls: ["http://192.168.1.50:3773/pair#token=secret"],
      localIpv4: "192.168.1.2",
      port: 3888,
      maxSubnetHosts: 3,
    });

    expect(candidates).toEqual([
      { baseUrl: "https://studio-pc.tailnet.ts.net", source: "tailscale-hint" },
      { baseUrl: "http://192.168.1.50:3773", source: "known-host" },
      { baseUrl: "http://192.168.1.50:3888", source: "known-host" },
      // Octet 2 is skipped because it is the phone's own IP.
      { baseUrl: "http://192.168.1.1:3888", source: "lan-subnet" },
      { baseUrl: "http://192.168.1.3:3888", source: "lan-subnet" },
      { baseUrl: "http://192.168.1.4:3888", source: "lan-subnet" },
    ]);
  });

  it("probes /.well-known/t3/environment and rejects non-Lunax or failing responses", async () => {
    let clock = 100;
    const now = () => {
      clock += 12;
      return clock;
    };

    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url === "https://osman-pc.tailnet.ts.net/.well-known/t3/environment") {
        return jsonResponse({
          environmentId: "env-pc-1",
          label: "Osman PC",
          serverVersion: "4.3.0",
          platform: { os: "windows", arch: "x64" },
          capabilities: { repositoryIdentity: true },
        });
      }
      if (url === "http://192.168.1.1:3888/.well-known/t3/environment") {
        return new Response("<html>Router admin</html>", { status: 200 });
      }
      return new Response("Not Found", { status: 404 });
    });

    const valid = await probeLunaxEnvironment(
      { baseUrl: "https://osman-pc.tailnet.ts.net", source: "tailscale-hint" },
      { fetchImpl: fetchMock as unknown as typeof fetch, timeoutMs: 500, now },
    );
    expect(valid).toEqual({
      environmentId: "env-pc-1",
      label: "Osman PC",
      baseUrl: "https://osman-pc.tailnet.ts.net",
      displayAddress: "osman-pc.tailnet.ts.net",
      serverVersion: "4.3.0",
      platformOs: "windows",
      transport: "tailscale-https",
      isTailscaleHttps: true,
      latencyMs: 12,
      source: "tailscale-hint",
    });

    const routerHtml = await probeLunaxEnvironment(
      { baseUrl: "http://192.168.1.1:3888", source: "lan-subnet" },
      { fetchImpl: fetchMock as unknown as typeof fetch, timeoutMs: 500, now },
    );
    expect(routerHtml).toBeNull();

    const notFound = await probeLunaxEnvironment(
      { baseUrl: "http://192.168.1.9:3888", source: "lan-subnet" },
      { fetchImpl: fetchMock as unknown as typeof fetch, timeoutMs: 500, now },
    );
    expect(notFound).toBeNull();
  });

  it("deduplicates by environmentId preferring Tailscale HTTPS over LAN and streams progressive updates", async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (
        url === "https://osman-pc.tailnet.ts.net/.well-known/t3/environment" ||
        url === "http://192.168.1.50:3888/.well-known/t3/environment"
      ) {
        return jsonResponse({
          environmentId: "env-same-pc",
          label: "Osman PC",
          serverVersion: "4.3.0",
          platform: { os: "windows", arch: "x64" },
          capabilities: { repositoryIdentity: true },
        });
      }
      if (url === "http://192.168.1.3:3888/.well-known/t3/environment") {
        return jsonResponse({
          environmentId: "env-laptop",
          label: "Work Laptop",
          serverVersion: "4.3.0",
          platform: { os: "darwin", arch: "arm64" },
          capabilities: { repositoryIdentity: true },
        });
      }
      throw new Error("ECONNREFUSED");
    });

    const snapshots: Array<ReadonlyArray<DiscoveredLunaxServer>> = [];
    const results = await discoverLunaxServers({
      tailscaleHints: ["https://osman-pc.tailnet.ts.net"],
      knownUrls: ["http://192.168.1.50:3888"],
      localIpv4: "192.168.1.2",
      maxSubnetHosts: 3,
      concurrency: 4,
      now: () => 1000,
      fetchImpl: fetchMock as unknown as typeof fetch,
      onUpdate: (servers) => snapshots.push(servers),
    });

    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({
      environmentId: "env-same-pc",
      label: "Osman PC",
      baseUrl: "https://osman-pc.tailnet.ts.net",
      transport: "tailscale-https",
      isTailscaleHttps: true,
    });
    expect(results[1]).toMatchObject({
      environmentId: "env-laptop",
      label: "Work Laptop",
      baseUrl: "http://192.168.1.3:3888",
      transport: "lan",
      isTailscaleHttps: false,
    });
    expect(snapshots.length).toBeGreaterThan(0);

    // Direct ranking check: faster LAN server stays below Tailscale HTTPS of same machine.
    const ranked = rankDiscoveredServers([
      {
        environmentId: "env-1",
        label: "Desk",
        baseUrl: "http://192.168.1.10:3888",
        displayAddress: "192.168.1.10:3888",
        serverVersion: "4.3.0",
        platformOs: "windows",
        transport: "lan",
        isTailscaleHttps: false,
        latencyMs: 3,
        source: "lan-subnet",
      },
      {
        environmentId: "env-1",
        label: "Desk",
        baseUrl: "https://desk.tailnet.ts.net",
        displayAddress: "desk.tailnet.ts.net",
        serverVersion: "4.3.0",
        platformOs: "windows",
        transport: "tailscale-https",
        isTailscaleHttps: true,
        latencyMs: 45,
        source: "tailscale-hint",
      },
    ]);
    expect(ranked).toHaveLength(1);
    expect(ranked[0]!.isTailscaleHttps).toBe(true);
  });

  it("aborts discovery immediately when AbortSignal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchMock = vi.fn();
    const results = await discoverLunaxServers({
      knownUrls: ["http://192.168.1.50:3888"],
      signal: controller.signal,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(results).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
