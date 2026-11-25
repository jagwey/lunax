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
            hubUrl: "https://lunax-hub.nakis-sitesi.workers.dev",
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
    expect(html).toContain("https://lunax-hub.nakis-sitesi.workers.dev");
    expect(html).toContain("Tüneli Aç");
  });

  it("renders linked Primary PC status and active Cloudflare tunnel details", () => {
    const html = renderMarkup(
      <LunaxControlCenterTabs
        initialTab="cloud"
        initialData={{
          cloud: {
            linked: true,
            hubUrl: "https://lunax-hub.nakis-sitesi.workers.dev",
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
});
