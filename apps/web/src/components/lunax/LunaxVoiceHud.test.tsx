import { GTProvider, initializeGT } from "gt-react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

initializeGT({ defaultLocale: "en", locales: ["en"] });

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
}));

vi.mock("../../state/entities", () => ({
  useProjects: () => [],
  useVisibleThreadShells: () => [],
}));

vi.mock("../../state/environments", () => ({
  usePrimaryEnvironmentId: () => null,
  useEnvironmentHttpBaseUrl: () => null,
}));

vi.mock("../../hooks/useHandleNewThread", () => ({
  useNewThreadHandler: () => vi.fn(),
}));

vi.mock("../../hooks/useScratchProject", () => ({
  useScratchProject: () => ({
    scratchEnvironmentId: () => null,
    openScratchProject: vi.fn(),
    startScratchThread: vi.fn(),
  }),
}));

import { formatForegroundAppSummary, LunaxAmbientHud } from "./LunaxAmbientHud";
import { isAmbientHudLocation } from "./ambientHudLocation";
import {
  LunaxControlCenterTabs,
  normalizeFailoverResponse,
  normalizeMemoryResponse,
  normalizeMeshResponse,
  normalizeOsApprovalsResponse,
  normalizeOsAuditResponse,
  normalizeOsToolsResponse,
  normalizeRoutinesResponse,
} from "./LunaxControlCenterTabs";
import {
  createOfflineVoiceLoopStatus,
  extractVisionWakeGesture,
  fetchVoiceLoopStatus,
  interruptVoiceLoop,
  isVisionWakeGesture,
  isVoiceWakeKeydown,
  LUNAX_VOICE_HOTKEY_LABEL,
  LunaxVoiceHud,
  normalizeVoiceLoopStatus,
  speakVoiceLoop,
  updateVoiceLoopConfig,
} from "./LunaxVoiceHud";
import { LunaxVisionPanel, normalizeLunaxVisionStatus } from "./LunaxVisionPanel";

function renderMarkup(node: ReactNode): string {
  return renderToStaticMarkup(
    <GTProvider locale="en" translations={{}}>
      {node}
    </GTProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("LunaxVoiceHud pure helpers & HTTP client", () => {
  it("matches Ctrl+Shift+Space and Cmd+Shift+Space while ignoring plain Space or Alt combos", () => {
    expect(
      isVoiceWakeKeydown({ ctrlKey: true, metaKey: false, shiftKey: true, code: "Space" }),
    ).toBe(true);
    expect(isVoiceWakeKeydown({ ctrlKey: false, metaKey: true, shiftKey: true, key: " " })).toBe(
      true,
    );
    expect(
      isVoiceWakeKeydown({ ctrlKey: false, metaKey: false, shiftKey: true, code: "Space" }),
    ).toBe(false);
    expect(
      isVoiceWakeKeydown({
        ctrlKey: true,
        metaKey: false,
        shiftKey: true,
        altKey: true,
        code: "Space",
      }),
    ).toBe(false);
  });

  it("matches Vision open_palm_wake gestures while excluding air-mouse pinch gestures and suppressed/end phases", () => {
    expect(isVisionWakeGesture("open_palm")).toBe(true);
    expect(isVisionWakeGesture("open_palm_wake")).toBe(true);
    expect(isVisionWakeGesture("radial_menu")).toBe(true);
    expect(isVisionWakeGesture("voice_wake")).toBe(true);
    expect(isVisionWakeGesture("pinch")).toBe(false);
    expect(isVisionWakeGesture("pinch_click")).toBe(false);
    expect(isVisionWakeGesture("pinch_drag")).toBe(false);
    expect(isVisionWakeGesture("none")).toBe(false);
    expect(isVisionWakeGesture(null)).toBe(false);

    expect(
      extractVisionWakeGesture({
        type: "gesture",
        event: { gesture: "open_palm_wake", phase: "trigger", suppressedBy: null },
      }),
    ).toBe("open_palm_wake");
    expect(
      extractVisionWakeGesture({
        type: "gesture",
        event: { gesture: "open_palm_wake", phase: "end", suppressedBy: null },
      }),
    ).toBeNull();
    expect(
      extractVisionWakeGesture({
        type: "gesture",
        event: { gesture: "open_palm_wake", phase: "trigger", suppressedBy: "game_guard" },
      }),
    ).toBeNull();
    expect(extractVisionWakeGesture({ type: "gesture", gesture: "pinch_click" })).toBeNull();
    expect(extractVisionWakeGesture({ type: "gesture", gesture: "pinch_drag" })).toBeNull();
  });

  it("syncs autoSpeakReplies via POST /api/voice/config and falls back gracefully on 404", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(
        new Response(JSON.stringify({ autoSpeakReplies: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );
    const synced = await updateVoiceLoopConfig("http://127.0.0.1:3888", {
      autoSpeakReplies: true,
    });
    expect(synced).toEqual({ ok: true, synced: true, autoSpeakReplies: true });

    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response(null, { status: 404 })));
    const fallback = await updateVoiceLoopConfig("http://127.0.0.1:3888", {
      autoSpeakReplies: false,
    });
    expect(fallback).toEqual({ ok: true, synced: false, autoSpeakReplies: false });
  });

  it("normalizes voice-loop status and handles offline HTTP failures honestly", async () => {
    const normalized = normalizeVoiceLoopStatus({
      state: "speaking",
      ttsAvailable: true,
      ttsEngine: "windows-sapi",
      platform: "win32",
      hotkey: "CommandOrControl+Shift+Space",
      activeUtteranceId: "utt-42",
      activeTextPreview: "Lunax aktif",
      interruptedCount: 3,
      spokenCount: 7,
      lastError: null,
    });
    expect(normalized.state).toBe("speaking");
    expect(normalized.ttsAvailable).toBe(true);
    expect(normalized.ttsEngine).toBe("windows-sapi");
    expect(normalized.interruptedCount).toBe(3);

    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("ECONNREFUSED")));
    const offline = await fetchVoiceLoopStatus("http://127.0.0.1:3888");
    expect(offline.state).toBe("offline");
    expect(offline.ttsAvailable).toBe(false);
  });

  it("posts /api/voice/speak and /api/voice/interrupt with barge-in payload", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            utteranceId: "utt-1",
            snapshot: {
              state: "speaking",
              ttsAvailable: true,
              ttsEngine: "windows-sapi",
              activeUtteranceId: "utt-1",
              activeTextPreview: "Merhaba Osman",
              interruptedCount: 0,
              spokenCount: 1,
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            interrupted: true,
            snapshot: {
              state: "idle",
              ttsAvailable: true,
              ttsEngine: "windows-sapi",
              activeUtteranceId: null,
              activeTextPreview: null,
              interruptedCount: 1,
              spokenCount: 1,
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const speakRes = await speakVoiceLoop("http://127.0.0.1:3888", "Merhaba Osman");
    expect(speakRes.ok).toBe(true);
    expect(speakRes.status?.state).toBe("speaking");

    const interruptRes = await interruptVoiceLoop("http://127.0.0.1:3888", "vad-barge-in");
    expect(interruptRes.ok).toBe(true);
    expect(interruptRes.interrupted).toBe(true);
    expect(interruptRes.status?.interruptedCount).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("renders LunaxVoiceHud card and floating variants with hotkey and barge-in controls", () => {
    const cardHtml = renderMarkup(
      <LunaxVoiceHud
        variant="card"
        initialStatus={normalizeVoiceLoopStatus({
          state: "speaking",
          ttsAvailable: true,
          ttsEngine: "windows-sapi",
          activeUtteranceId: "utt-9",
          activeTextPreview: "Sistem kontrolü tamamlandı",
          interruptedCount: 2,
          spokenCount: 5,
        })}
      />,
    );
    expect(cardHtml).toContain("Yerel Ses Döngüsü");
    expect(cardHtml).toContain("Konuşuyor");
    expect(cardHtml).toContain("Windows SAPI");
    expect(cardHtml).toContain("Kes (Barge-In)");
    expect(cardHtml).toContain("Hibrit Sesli Yanıt");
    expect(cardHtml).toContain(LUNAX_VOICE_HOTKEY_LABEL);
    expect(cardHtml).toContain("Sistem kontrolü tamamlandı");

    const floatingHtml = renderMarkup(
      <LunaxVoiceHud variant="floating" initialStatus={createOfflineVoiceLoopStatus()} />,
    );
    expect(floatingHtml).toContain('data-lunax-voice-hud="floating-pill"');
    expect(floatingHtml).toContain("Ses Döngüsü");
    expect(floatingHtml).toContain(LUNAX_VOICE_HOTKEY_LABEL);
  });
});

describe("LunaxControlCenterTabs normalizers & rendering", () => {
  it("normalizes Stage 2 Memory, Routines, Mesh, and OS MCP payloads cleanly", () => {
    const memories = normalizeMemoryResponse({
      memories: [
        {
          id: "mem-1",
          kind: "preference",
          title: "Tema",
          content: "Koyu zümrüt Lunax temasını tercih eder.",
          tags: ["ui"],
          importance: 0.9,
        },
      ],
    });
    expect(memories).toHaveLength(1);
    expect(memories[0]?.kind).toBe("preference");

    const { routines, approvals } = normalizeRoutinesResponse({
      routines: [
        { id: "r-1", name: "CI Kontrolü", kind: "repo_ci", enabled: true, intervalMinutes: 60 },
      ],
      approvals: [
        {
          id: "a-1",
          routineName: "CI Kontrolü",
          summary: "Bozuk testi yeniden çalıştır",
          status: "pending",
        },
      ],
    });
    expect(routines).toHaveLength(1);
    expect(approvals).toHaveLength(1);

    const mesh = normalizeMeshResponse({
      mdns: { active: true, serviceType: "_lunax._tcp.local" },
      lanIps: ["192.168.1.42"],
      port: 3888,
      tailscaleServe: { serveActive: true, httpsUrl: "https://osman-pc.tailnet.ts.net" },
      firewall: {
        status: "allowed_private",
        enabled: true,
        message: "Windows Firewall allows inbound TCP 3888 on Private networks.",
      },
      pairingUrls: {
        primary: "lunax://pair?pairingUrl=https%3A%2F%2Fosman-pc.tailnet.ts.net",
        tailscale: "lunax://pair?pairingUrl=https%3A%2F%2Fosman-pc.tailnet.ts.net",
        lan: ["lunax://pair?pairingUrl=http%3A%2F%2F192.168.1.42%3A3888"],
        all: ["lunax://pair?pairingUrl=https%3A%2F%2Fosman-pc.tailnet.ts.net"],
      },
    });
    expect(mesh?.mdnsActive).toBe(true);
    expect(mesh?.tailscaleEnabled).toBe(true);
    expect(mesh?.tailscaleUrl).toBe("https://osman-pc.tailnet.ts.net");
    expect(mesh?.firewallRuleActive).toBe(true);
    expect(mesh?.firewallSummary).toContain("TCP 3888");
    expect(mesh?.pairingUrls).toHaveLength(1);

    const failover = normalizeFailoverResponse({
      policy: {
        enabled: true,
        cooldownMs: 900_000,
        windowMs: 300_000,
        chain: [
          { instanceId: "claudeAgent", model: "claude-opus-5-5" },
          { instanceId: "antigravity", model: "gemini-4-argon" },
        ],
      },
      cooldowns: [
        {
          instanceId: "antigravity",
          reason: "quota_exhausted",
          untilIso: "2026-11-25T08:00:00Z",
        },
      ],
    });
    expect(failover?.enabled).toBe(true);
    expect(failover?.chain).toHaveLength(2);
    expect(failover?.cooldowns[0]?.instanceId).toBe("antigravity");

    const tools = normalizeOsToolsResponse({
      policy: { scopes: { read_context: "allow", power_control: "deny" } },
      tools: [
        { name: "lunax_active_window", description: "Aktif pencereyi okur", scope: "read_context" },
      ],
    });
    expect(tools[0]?.mode).toBe("allow");

    const audit = normalizeOsAuditResponse({
      entries: [
        {
          id: "aud-1",
          timestamp: "2026-11-25T07:00:00Z",
          tool: "lunax_active_window",
          decision: "allow",
          outcome: "ok",
          durationMs: 12,
        },
      ],
    });
    expect(audit[0]?.tool).toBe("lunax_active_window");
  });

  it("renders all 5 Stage 2 Control Center tabs cleanly without fake data", () => {
    const initialData = {
      memories: [
        {
          id: "mem-1",
          kind: "goal",
          title: "Lunax 4.3",
          content: "Ses döngüsü ve yerel OS araçları",
          tags: [],
          importance: 0.9,
          updatedAt: null,
        },
      ],
      routines: [
        {
          id: "r-1",
          name: "Günlük Brifing",
          description: "Sabah özeti",
          kind: "daily_briefing",
          enabled: true,
          intervalMinutes: 1440,
          lastRunAt: null,
        },
      ],
      approvals: [
        {
          id: "ap-1",
          routineName: "Günlük Brifing",
          summary: "Özet bildirimi gönderilsin mi?",
          status: "pending",
          createdAt: null,
        },
      ],
      failover: {
        enabled: true,
        cooldownMs: 900_000,
        windowMs: 300_000,
        chain: [
          { instanceId: "claudeAgent", model: "claude-opus-5-5" },
          { instanceId: "antigravity", model: "gemini-4-argon" },
        ],
        cooldowns: [
          {
            instanceId: "antigravity",
            reason: "quota_exhausted",
            untilIso: "2026-11-25T08:00:00Z",
          },
        ],
      },
      mesh: {
        mdnsActive: true,
        mdnsServiceName: "_lunax._tcp.local",
        lanIps: ["192.168.1.42"],
        port: 3888,
        tailscaleEnabled: true,
        tailscaleUrl: "https://osman-pc.tailnet.ts.net",
        tailscaleError: null,
        firewallRuleActive: true,
        firewallSummary: "TCP 3888 aktif",
        firewallElevatedCommand: null,
        pairingUrls: ["lunax://pair?pairingUrl=http%3A%2F%2F192.168.1.42%3A3888"],
      },
      osTools: [
        {
          name: "lunax_android_status",
          description: "Android cihaz durumu",
          scope: "android_bridge",
          mode: "allow",
        },
      ],
      osAudit: [
        {
          id: "aud-1",
          timestamp: "2026-11-25T07:00:00Z",
          tool: "lunax_android_status",
          decision: "allow",
          outcome: "ok",
          durationMs: 8,
        },
      ],
    };

    const memHtml = renderMarkup(
      <LunaxControlCenterTabs initialTab="memory" initialData={initialData} />,
    );
    expect(memHtml).toContain("Lunax Kontrol Merkezi");
    expect(memHtml).toContain("Ses döngüsü ve yerel OS araçları");

    const routHtml = renderMarkup(
      <LunaxControlCenterTabs initialTab="routines" initialData={initialData} />,
    );
    expect(routHtml).toContain("Günlük Brifing");
    expect(routHtml).toContain("Bekleyen Onaylar");
    expect(routHtml).toContain("Onayla");

    const failoverHtml = renderMarkup(
      <LunaxControlCenterTabs initialTab="failover" initialData={initialData} />,
    );
    expect(failoverHtml).toContain("Otomatik Sağlayıcı Kota Devri");
    expect(failoverHtml).toContain("claude-opus-5-5");
    expect(failoverHtml).toContain("gemini-4-argon");
    expect(failoverHtml).toContain("Bekleme Sürelerini Temizle");

    const meshHtml = renderMarkup(
      <LunaxControlCenterTabs initialTab="mesh" initialData={initialData} />,
    );
    expect(meshHtml).toContain("_lunax._tcp.local");
    expect(meshHtml).toContain("https://osman-pc.tailnet.ts.net");
    expect(meshHtml).toContain("TCP 3888 Açık");

    const mcpHtml = renderMarkup(
      <LunaxControlCenterTabs initialTab="os-mcp" initialData={initialData} />,
    );
    expect(mcpHtml).toContain("lunax_android_status");
    expect(mcpHtml).toContain("Değişmez Denetim Kaydı");
  });

  it("surfaces combined OS-MCP and Routine pending approvals banner in Control Center", () => {
    const osApprovals = normalizeOsApprovalsResponse({
      approvals: [
        {
          id: "os-ap-1",
          tool: "lunax_power_lock",
          summary: "Windows oturumunu kilitle",
          status: "pending",
        },
      ],
    });
    expect(osApprovals).toHaveLength(1);

    const html = renderMarkup(
      <LunaxControlCenterTabs
        initialTab="os-mcp"
        initialData={{
          approvals: [
            {
              id: "r-ap-1",
              routineName: "CI Kontrolü",
              summary: "Testleri yeniden çalıştır",
              status: "pending",
              createdAt: null,
            },
          ],
          osApprovals,
          osTools: [],
          osAudit: [],
        }}
      />,
    );
    expect(html).toContain('data-control-center-pending-approvals="true"');
    expect(html).toContain("Bekleyen Onay (2)");
    expect(html).toContain("Bekleyen OS MCP Onayları (1)");
    expect(html).toContain("lunax_power_lock");
  });
});

describe("LunaxAmbientHud & Vision auto-lock controls", () => {
  it("detects ?lunaxHud=1 and renders foreground app pill, privacy guard, and pending approvals", () => {
    expect(isAmbientHudLocation("?lunaxHud=1")).toBe(true);
    expect(isAmbientHudLocation("?foo=bar&lunaxHud=1")).toBe(true);
    expect(isAmbientHudLocation("?lunaxHud=0")).toBe(false);
    expect(isAmbientHudLocation("")).toBe(false);

    expect(
      formatForegroundAppSummary({
        title: "Vault - 1Password",
        appName: "1Password.exe",
        pid: 123,
        processPath: null,
        blockedByPrivacy: true,
      }),
    ).toBeNull();

    const html = renderMarkup(
      <LunaxAmbientHud
        initialForegroundWindow={{
          title: "LunaxVoiceHud.tsx - Visual Studio Code",
          appName: "Code.exe",
          pid: 4242,
          processPath: "C:\\VSCode\\Code.exe",
          blockedByPrivacy: false,
        }}
        initialApprovals={[
          {
            id: "os-1",
            source: "os-mcp",
            label: "lunax_window_focus",
            summary: "VS Code penceresine odaklan",
          },
        ]}
        initialVoiceStatus={createOfflineVoiceLoopStatus()}
      />,
    );

    expect(html).toContain('data-lunax-ambient-hud="true"');
    expect(html).toContain("Lunax Spotlight");
    expect(html).toContain("Code.exe");
    expect(html).toContain("Ana Pencerede Aç");
    expect(html).toContain("Bekleyen Onay (1)");
    expect(html).toContain("lunax_window_focus");

    const privateHtml = renderMarkup(
      <LunaxAmbientHud
        initialForegroundWindow={{
          title: null,
          appName: null,
          pid: null,
          processPath: null,
          blockedByPrivacy: true,
        }}
        initialApprovals={[]}
        initialVoiceStatus={createOfflineVoiceLoopStatus()}
      />,
    );
    expect(privateHtml).toContain("Gizli Pencere Korundu");
  });

  it("normalizes and renders autoLockOnDeparture and live presenceState badge in LunaxVisionPanel", () => {
    const presentStatus = normalizeLunaxVisionStatus({
      state: "active",
      autoLockOnDeparture: true,
      presenceState: "present",
    });
    expect(presentStatus.autoLockOnDeparture).toBe(true);
    expect(presentStatus.presenceState).toBe("present");

    const awayStatus = normalizeLunaxVisionStatus({
      state: "active",
      auto_lock_on_departure: false,
      presence_state: "away",
    });
    expect(awayStatus.autoLockOnDeparture).toBe(false);
    expect(awayStatus.presenceState).toBe("away");

    const presentHtml = renderMarkup(<LunaxVisionPanel initialStatusOverride={presentStatus} />);
    expect(presentHtml).toContain("Masadan Kalkınca PC Otomatik Kilitle");
    expect(presentHtml).toContain("Masada");

    const awayHtml = renderMarkup(<LunaxVisionPanel initialStatusOverride={awayStatus} />);
    expect(awayHtml).toContain("Uzakta");
  });
});
