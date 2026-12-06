import { GTProvider, initializeGT } from "gt-react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";

initializeGT({ defaultLocale: "en", locales: ["en"] });

vi.mock("../../state/environments", () => ({
  usePrimaryEnvironmentId: () => null,
  useEnvironmentHttpBaseUrl: () => null,
}));

import { LunaxControlCenterTabs } from "./LunaxControlCenterTabs";

function renderMarkup(node: ReactNode): string {
  return renderToStaticMarkup(
    <GTProvider locale="en" translations={{}}>
      {node}
    </GTProvider>,
  );
}

describe("LunaxControlCenterTabs", () => {
  it("renders the Bulut & GitHub tab when unlinked and shows hub portal + connect controls", () => {
    const html = renderMarkup(
      <LunaxControlCenterTabs
        initialTab="cloud"
        initialData={{
          cloud: {
            linked: false,
            hubUrl: "https://lunax.kage95.com",
            hostId: null,
            isPrimary: true,
            role: "primary",
            githubLogin: null,
            avatarUrl: null,
            tunnelEnabled: false,
            tunnelState: "stopped",
            tunnelUrl: null,
            pairingAppLink: null,
            directWebUrl: null,
            lastHeartbeatAt: null,
            lastSyncProjectCount: 0,
            pendingQueueCount: 0,
            cloudflaredAvailable: true,
            error: null,
          },
        }}
      />,
    );

    expect(html).toContain("Bulut &amp; GitHub");
    expect(html).toContain("GitHub ile Bağla (Ana PC Yap)");
    expect(html).toContain("https://lunax.kage95.com");
    expect(html).toContain("Tüneli Aç");
  });

  it("renders linked Primary PC status and active Cloudflare tunnel details", () => {
    const html = renderMarkup(
      <LunaxControlCenterTabs
        initialTab="cloud"
        initialData={{
          cloud: {
            linked: true,
            hubUrl: "https://lunax.kage95.com",
            hostId: "host_123",
            isPrimary: true,
            role: "primary",
            githubLogin: "jagwey",
            avatarUrl: null,
            tunnelEnabled: true,
            tunnelState: "running",
            tunnelUrl: "https://demo-pc.trycloudflare.com",
            pairingAppLink: null,
            directWebUrl: "https://demo-pc.trycloudflare.com/pair",
            lastHeartbeatAt: "2026-11-25T10:00:00Z",
            lastSyncProjectCount: 4,
            pendingQueueCount: 1,
            cloudflaredAvailable: true,
            error: null,
          },
        }}
      />,
    );

    expect(html).toContain("@jagwey");
    expect(html).toContain("Ana Bilgisayar");
    expect(html).toContain("https://demo-pc.trycloudflare.com");
    expect(html).toContain("Telefon QR Kodu Oluştur");
    expect(html).toContain("Şimdi Senkronize Et");
  });

  it("renders the Donanım tab with honest offline telemetry, Simülasyon badges, and ACİL DURDUR", () => {
    const html = renderMarkup(
      <LunaxControlCenterTabs
        initialTab="hardware"
        initialData={{
          hardware: {
            serialPorts: [],
            status: {
              bridgeAvailable: true,
              allowlist: ["robot-1", "arc-1"],
              aiSync: true,
              irCommands: [],
              rfidCards: [],
              devices: [
                {
                  id: "robot-1",
                  kind: "desk_robot",
                  name: "ESP32-S3 Robot Control",
                  connected: false,
                  reconnecting: false,
                  transport: null,
                  port: null,
                  simulation: false,
                },
                {
                  id: "mock-robot",
                  kind: "desk_robot",
                  name: "Simulated Desk Robot",
                  connected: true,
                  reconnecting: false,
                  transport: "simulation",
                  port: null,
                  simulation: true,
                },
              ],
              telemetry: {
                deviceId: "robot-1",
                connected: false,
                transport: null,
                port: null,
                baud: null,
                reconnecting: false,
                lastSeenAt: null,
                expression: "normal",
                tftBrightness: 200,
                led: { mode: "crimson_moon", color: "#dc143c", brightness: 160, cap: 220 },
                touch: null,
                distanceMm: null,
                motion: null,
                rfidUid: null,
                relay: false,
                servo: {
                  pan: 90,
                  tilt: 90,
                  stopped: true,
                  panMin: 0,
                  panMax: 180,
                  tiltMin: 0,
                  tiltMax: 180,
                  speed: 50,
                },
                irLearning: false,
                irLastLearned: null,
                chip: {
                  model: null,
                  flashMb: null,
                  psramMb: null,
                  freeHeapKb: null,
                  uptimeS: null,
                  rssi: null,
                },
                console: [],
              },
            },
          },
        }}
      />,
    );

    expect(html).toContain("Donanım");
    expect(html).toContain("ESP32-S3 Robot Control");
    expect(html).toContain("ACİL DURDUR");
    expect(html).toContain("Simülasyon");
    expect(html).toContain("–");
  });
});
