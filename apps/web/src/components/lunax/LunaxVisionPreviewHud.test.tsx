import { GTProvider, initializeGT } from "gt-react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vite-plus/test";

initializeGT({ defaultLocale: "en", locales: ["en"] });

import { createOfflineVisionStatus, parseLunaxVisionDetections } from "./LunaxVisionPanel";
import { containedFrameRect, LunaxVisionPreviewHud } from "./LunaxVisionPreviewHud";

function render(node: ReactNode): string {
  return renderToStaticMarkup(
    <GTProvider locale="en" translations={{}}>
      {node}
    </GTProvider>,
  );
}

describe("parseLunaxVisionDetections", () => {
  it("keeps valid boxes, clamps values and drops malformed entries", () => {
    const parsed = parseLunaxVisionDetections([
      { label: "kupa", confidence: 0.91, box: { x: 0.1, y: 0.2, width: 0.3, height: 0.4 } },
      { name: "telefon", score: 1.4, bbox: { left: -0.2, top: 0.5, w: 0.2, h: 0.2 } },
      { label: "", x: 0, y: 0, width: 1, height: 1 },
      { label: "boş", x: 0.1, y: 0.1, width: 0, height: 0.2 },
      "çöp",
    ]);
    expect(parsed).toEqual([
      { label: "kupa", confidence: 0.91, x: 0.1, y: 0.2, width: 0.3, height: 0.4 },
      { label: "telefon", confidence: 1, x: 0, y: 0.5, width: 0.2, height: 0.2 },
    ]);
    expect(parseLunaxVisionDetections(undefined)).toEqual([]);
  });
});

describe("containedFrameRect", () => {
  it("letterboxes frames that do not match the 16:9 preview", () => {
    expect(containedFrameRect(null)).toEqual({ width: 100, height: 100 });
    expect(containedFrameRect(16 / 9)).toEqual({ width: 100, height: 100 });
    const square = containedFrameRect(1);
    expect(square.height).toBe(100);
    expect(square.width).toBeCloseTo(56.25, 2);
  });
});

describe("LunaxVisionPreviewHud", () => {
  it("shows the camera off and permission badges when idle", () => {
    const html = render(
      <LunaxVisionPreviewHud
        status={{ ...createOfflineVisionStatus(), state: "stopped" }}
        mode="idle"
        permission="denied"
      />,
    );
    expect(html).toContain("data-lunax-vision-hud");
    expect(html).toContain("KAMERA İZNİ YOK");
    expect(html).not.toContain("data-lunax-vision-detections");
  });

  it("draws labelled object boxes over a live frame", () => {
    const status = {
      ...createOfflineVisionStatus(),
      state: "active" as const,
      sidecarConnected: true,
    };
    const html = render(
      <LunaxVisionPreviewHud
        status={status}
        mode="live"
        permission="granted"
        frameAspect={16 / 9}
        detections={[{ label: "kupa", confidence: 0.87, x: 0.1, y: 0.2, width: 0.3, height: 0.4 }]}
      />,
    );
    expect(html).toContain("data-lunax-vision-detections");
    expect(html).toContain('data-lunax-vision-detection="kupa"');
    expect(html).toContain("87%");
    expect(html).toContain("NESNE");
  });
});
