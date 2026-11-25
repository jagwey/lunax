import { EnvironmentId } from "@t3tools/contracts";
import { GTProvider, initializeGT } from "gt-react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";

initializeGT({ defaultLocale: "en", locales: ["en"] });

vi.mock("../../state/environments", () => ({
  useEnvironmentHttpBaseUrl: () => null,
}));

import { LunaxCloudWelcomeSection } from "./LunaxCloudWelcomeSection";

function renderMarkup(node: ReactNode): string {
  return renderToStaticMarkup(
    <GTProvider locale="en" translations={{}}>
      {node}
    </GTProvider>,
  );
}

const envId = EnvironmentId.make("primary");

describe("LunaxCloudWelcomeSection", () => {
  it("renders GitHub sign-in and phone QR connect actions when unlinked", () => {
    const html = renderMarkup(
      <LunaxCloudWelcomeSection environmentId={envId} initialCloud={null} />,
    );

    expect(html).toContain("Remote &amp; Cloud");
    expect(html).toContain("GitHub Cloud Sign-in");
    expect(html).toContain("Sign in with GitHub");
    expect(html).toContain("Connect Phone (QR)");
    expect(html).toContain("Connect phone");
  });

  it("renders linked Primary PC status and active tunnel URL", () => {
    const html = renderMarkup(
      <LunaxCloudWelcomeSection
        environmentId={envId}
        initialCloud={{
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
          directWebUrl: null,
          lastHeartbeatAt: "2026-11-25T10:00:00Z",
          lastSyncProjectCount: 2,
          pendingQueueCount: 0,
          cloudflaredAvailable: true,
          error: null,
        }}
      />,
    );

    expect(html).toContain("Primary PC");
    expect(html).toContain("@jagwey");
    expect(html).toContain("HTTPS Active");
    expect(html).toContain("https://demo-pc.trycloudflare.com");
  });

  it("renders the QR code card when a pairing ticket is active", () => {
    const html = renderMarkup(
      <LunaxCloudWelcomeSection
        environmentId={envId}
        initialCloud={null}
        initialPairing={{
          pairingUrl: "https://demo-pc.trycloudflare.com/pair#token=abc",
          pairingAppLink:
            "lunax://pair?url=https%3A%2F%2Fdemo-pc.trycloudflare.com%2Fpair%23token%3Dabc",
          directWebUrl: "https://demo-pc.trycloudflare.com/pair#token=abc",
          code: "LNX-4821",
        }}
      />,
    );

    expect(html).toContain("<svg");
    expect(html).toContain("Scan with the Lunax mobile app");
    expect(html).toContain("LNX-4821");
    expect(html).toContain("Copy link");
    expect(html).toContain("Refresh QR");
  });
});
