import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, ProjectId, ProviderInstanceId, RunId, ThreadId } from "@t3tools/contracts";
import { GTProvider, initializeGT } from "gt-react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { EnvironmentPresentation } from "../../state/environments";

initializeGT({ defaultLocale: "en", locales: ["en"] });

function renderMarkup(node: ReactNode): string {
  return renderToStaticMarkup(
    <GTProvider locale="en" translations={{}}>
      {node}
    </GTProvider>,
  );
}

const mockState = vi.hoisted(() => ({
  projects: [] as ReadonlyArray<EnvironmentProject>,
  threads: [] as ReadonlyArray<EnvironmentThreadShell>,
  environments: [] as ReadonlyArray<
    Pick<EnvironmentPresentation, "environmentId" | "label" | "displayUrl">
  >,
  connectedEnvironmentIds: [] as ReadonlyArray<EnvironmentId>,
  primaryEnvironmentId: null as EnvironmentId | null,
  httpBaseUrl: null as string | null,
  scratchEnvironmentId: null as EnvironmentId | null,
  navigate: vi.fn(),
  handleNewThread: vi.fn(),
  openCommandPalette: vi.fn(),
  openScratchProject: vi.fn(),
  startScratchThread: vi.fn(),
  confirmAndDeleteThread: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => mockState.navigate,
}));

vi.mock("../../state/entities", () => ({
  useProjects: () => mockState.projects,
  useVisibleThreadShells: () => mockState.threads,
}));

vi.mock("../../state/environments", () => ({
  useEnvironments: () => ({
    isReady: true,
    networkStatus: "online",
    environments: mockState.environments,
    presentationById: new Map(),
  }),
  useConnectedEnvironmentIds: () => mockState.connectedEnvironmentIds,
  usePrimaryEnvironmentId: () => mockState.primaryEnvironmentId,
  useEnvironmentHttpBaseUrl: () => mockState.httpBaseUrl,
}));

vi.mock("../../hooks/useHandleNewThread", () => ({
  useNewThreadHandler: () => mockState.handleNewThread,
}));

vi.mock("../../hooks/useScratchProject", () => ({
  useScratchProject: () => ({
    scratchEnvironmentId: () => mockState.scratchEnvironmentId,
    openScratchProject: mockState.openScratchProject,
    startScratchThread: mockState.startScratchThread,
  }),
}));

vi.mock("../../hooks/useThreadActions", () => ({
  useThreadActions: () => ({
    confirmAndDeleteThread: mockState.confirmAndDeleteThread,
  }),
}));

vi.mock("../../commandPaletteBus", () => ({
  openCommandPalette: mockState.openCommandPalette,
}));

import {
  DEFAULT_LUNAX_HOME_MODE,
  getLunaxHomeMode,
  LUNAX_HOME_MODE_STORAGE_KEY,
  parseLunaxHomeMode,
  setLunaxHomeMode,
  subscribeLunaxHomeMode,
} from "./lunaxModePreference";
import { LunaxCoreHome } from "./LunaxCoreHome";
import { buildLunaxNeuralNetwork } from "./LunaxNeuralNetwork";
import {
  createOfflineVisionStatus,
  fetchLunaxVisionStatus,
  LunaxVisionPanel,
  normalizeLunaxVisionStatus,
} from "./LunaxVisionPanel";

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    clear: () => store.clear(),
    getItem: (key) => store.get(key) ?? null,
    key: (index) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
    removeItem: (key) => {
      store.delete(key);
    },
    setItem: (key, value) => {
      store.set(key, value);
    },
  };
}

function makeProject(overrides: Partial<EnvironmentProject> = {}): EnvironmentProject {
  const environmentId = overrides.environmentId ?? EnvironmentId.make("env-local");
  const id = overrides.id ?? ProjectId.make("proj-lunax");
  return {
    environmentId,
    id,
    title: "Lunax Core",
    workspaceRoot: "C:/Users/Osman/lunax-dev",
    repositoryIdentity: null,
    defaultModelSelection: null,
    scripts: [],
    createdAt: "2026-11-23T10:00:00.000Z",
    updatedAt: "2026-11-23T12:00:00.000Z",
    archivedAt: null,
    deletedAt: null,
    ...overrides,
  } as EnvironmentProject;
}

function makeThread(overrides: Partial<EnvironmentThreadShell> = {}): EnvironmentThreadShell {
  const environmentId = overrides.environmentId ?? EnvironmentId.make("env-local");
  const id = overrides.id ?? ThreadId.make("thread-1");
  const projectId = overrides.projectId ?? ProjectId.make("proj-lunax");
  return {
    environmentId,
    id,
    projectId,
    title: "Vision v2 el kontrol entegrasyonu",
    providerInstanceId: ProviderInstanceId.make("provider-1"),
    modelSelection: {
      provider: "claudeAgent",
      model: "claude-opus-5-5",
      instanceId: ProviderInstanceId.make("provider-1"),
    },
    runtimeMode: "full-access",
    interactionMode: "default",
    branch: "feat/lunax-4",
    worktreePath: null,
    lineage: {
      parentThreadId: null,
      rootThreadId: id,
      relationshipToParent: null,
    },
    forkedFrom: null,
    linkOrigin: null,
    delegatedFrom: null,
    workflowRun: null,
    activeProviderThreadId: null,
    latestRun: null,
    runtime: null,
    blockedOnThreadWait: false,
    latestUserMessageAt: "2026-11-23T12:00:00.000Z",
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pendingSubagentRequest: null,
    pendingGuestMessageCount: 0,
    hasActionableProposedPlan: false,
    pendingBackgroundTasks: [],
    providerInstanceHistory: [],
    goal: null,
    itemCount: 2,
    visibleItemCount: 2,
    createdAt: "2026-11-23T11:00:00.000Z",
    updatedAt: "2026-11-23T12:00:00.000Z",
    archivedAt: null,
    settledOverride: null,
    settledAt: null,
    unsettledAt: null,
    snoozedUntil: null,
    snoozedAt: null,
    pinnedAt: null,
    pinOrderKey: null,
    activeOrderKey: null,
    pullRequests: [],
    issues: [],
    deletedAt: null,
    source: {} as EnvironmentThreadShell["source"],
    ...overrides,
  } as EnvironmentThreadShell;
}

let storage: Storage;

beforeEach(() => {
  storage = createMemoryStorage();
  vi.stubGlobal("localStorage", storage);
  setLunaxHomeMode(DEFAULT_LUNAX_HOME_MODE);
  storage.clear();

  mockState.projects = [];
  mockState.threads = [];
  mockState.environments = [];
  mockState.connectedEnvironmentIds = [];
  mockState.primaryEnvironmentId = null;
  mockState.httpBaseUrl = null;
  mockState.scratchEnvironmentId = null;
  mockState.navigate.mockReset();
  mockState.handleNewThread.mockReset();
  mockState.openCommandPalette.mockReset();
  mockState.openScratchProject.mockReset();
  mockState.startScratchThread.mockReset();
  mockState.confirmAndDeleteThread.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("lunaxModePreference", () => {
  it("defaults to lunax core view and persists switches under lunax.home_mode", () => {
    expect(DEFAULT_LUNAX_HOME_MODE).toBe("lunax");
    expect(getLunaxHomeMode()).toBe("lunax");
    expect(storage.getItem(LUNAX_HOME_MODE_STORAGE_KEY)).toBe("lunax");

    const notified = vi.fn();
    const unsubscribe = subscribeLunaxHomeMode(notified);

    setLunaxHomeMode("coding");
    expect(getLunaxHomeMode()).toBe("coding");
    expect(storage.getItem(LUNAX_HOME_MODE_STORAGE_KEY)).toBe("coding");
    expect(notified).toHaveBeenCalledTimes(1);

    setLunaxHomeMode("lunax");
    expect(getLunaxHomeMode()).toBe("lunax");
    expect(storage.getItem(LUNAX_HOME_MODE_STORAGE_KEY)).toBe("lunax");
    expect(notified).toHaveBeenCalledTimes(2);

    unsubscribe();
  });

  it("falls back safely to lunax on corrupt or unknown stored values", () => {
    storage.setItem(LUNAX_HOME_MODE_STORAGE_KEY, "unexpected-mode");
    expect(getLunaxHomeMode()).toBe("lunax");
    expect(parseLunaxHomeMode('"lunax"')).toBe("lunax");
    expect(parseLunaxHomeMode('"coding"')).toBe("coding");
    expect(parseLunaxHomeMode(null)).toBe("lunax");
  });
});

describe("LunaxCoreHome & Neural Network Topology", () => {
  it("builds a core + sensor + agent graph from real threads and subsystem readings without mock nodes", () => {
    const sensorIds = [
      "sensor:vision-v2",
      "sensor:voice",
      "sensor:os",
      "sensor:hardware",
      "sensor:cloud",
      "sensor:routines",
      "sensor:memory",
    ];
    const emptyGraph = buildLunaxNeuralNetwork({ threads: [] });
    expect(emptyGraph.nodes.map((node) => node.id)).toEqual(["core:lunax", ...sensorIds]);
    expect(emptyGraph.edges).toHaveLength(sensorIds.length);
    expect(emptyGraph.agentCount).toBe(0);
    expect(emptyGraph.sensorOnlineCount).toBe(0);
    expect(emptyGraph.activeNodeCount).toBe(0);
    expect(
      emptyGraph.nodes.filter((node) => node.kind === "sensor").map((node) => node.state),
    ).toEqual(sensorIds.map(() => "offline"));

    const envId = EnvironmentId.make("env-local");
    const projectId = ProjectId.make("proj-1");
    const parentThreadId = ThreadId.make("thread-parent");
    const subagentThreadId = ThreadId.make("thread-subagent");

    const populatedGraph = buildLunaxNeuralNetwork({
      projectTitleByKey: new Map([[`${envId}:${projectId}`, "Lunax Studio"]]),
      sensors: {
        vision: {
          ...createOfflineVisionStatus(),
          state: "active",
          fps: 24,
          presenceState: "present",
        },
        os: { toolCount: 5, pendingApprovals: 1 },
        memory: { count: 25, capped: true },
      },
      threads: [
        makeThread({
          environmentId: envId,
          id: ThreadId.make("thread-idle"),
          projectId,
          title: "Eski sohbet",
        }),
        makeThread({
          environmentId: envId,
          id: parentThreadId,
          projectId,
          title: "Ana koordinatör",
          runtime: {
            status: "running",
            activeRunId: RunId.make("run-1"),
            providerInstanceId: ProviderInstanceId.make("provider-1"),
            providerName: "Claude",
            lastError: null,
            updatedAt: "2026-11-23T12:05:00.000Z",
          },
          pendingBackgroundTasks: [
            { kind: "background_task", description: "Birim test koşusu", taskId: "bg-1" },
          ],
        }),
        makeThread({
          environmentId: envId,
          id: subagentThreadId,
          projectId,
          title: "UI alt ajanı",
          lineage: {
            parentThreadId,
            rootThreadId: parentThreadId,
            relationshipToParent: "subagent",
          },
          runtime: {
            status: "running",
            activeRunId: RunId.make("run-2"),
            providerInstanceId: ProviderInstanceId.make("provider-1"),
            providerName: "Claude",
            lastError: null,
            updatedAt: "2026-11-23T12:06:00.000Z",
          },
        }),
      ],
    });

    expect(populatedGraph.nodes.map((node) => node.id)).toEqual([
      "core:lunax",
      ...sensorIds,
      "thread:env-local:thread-parent",
      "thread:env-local:thread-subagent",
      "task:env-local:thread-parent:bg-1",
    ]);
    expect(populatedGraph.agentCount).toBe(2);
    expect(populatedGraph.sensorOnlineCount).toBe(3);

    const nodeById = new Map(populatedGraph.nodes.map((node) => [node.id, node]));
    const parentNode = nodeById.get("thread:env-local:thread-parent");
    expect(parentNode?.kind).toBe("agent");
    expect(parentNode?.state).toBe("working");
    expect(parentNode?.provider).toBe("Claude");
    expect(parentNode?.projectTitle).toBe("Lunax Studio");
    expect(parentNode?.activity).toEqual({ kind: "raw", value: "Birim test koşusu" });
    expect(nodeById.get("thread:env-local:thread-subagent")?.kind).toBe("subagent");
    expect(nodeById.get("sensor:vision-v2")?.state).toBe("working");
    expect(nodeById.get("sensor:vision-v2")?.metric).toEqual({ kind: "raw", value: "24 FPS" });
    expect(nodeById.get("sensor:os")?.state).toBe("approval");
    expect(nodeById.get("core:lunax")?.state).toBe("working");

    expect(
      populatedGraph.edges.some(
        (edge) =>
          edge.fromId === "thread:env-local:thread-parent" &&
          edge.toId === "thread:env-local:thread-subagent" &&
          edge.active,
      ),
    ).toBe(true);
    expect(
      populatedGraph.edges.some(
        (edge) =>
          edge.fromId === "thread:env-local:thread-parent" &&
          edge.toId === "task:env-local:thread-parent:bg-1" &&
          edge.active,
      ),
    ).toBe(true);
    expect(
      populatedGraph.edges.some(
        (edge) => edge.fromId === "core:lunax" && edge.toId === "sensor:vision-v2" && edge.active,
      ),
    ).toBe(true);
  });

  it("renders live projects, running threads as neural nodes, Turkish Sil buttons, connected environments, and honest offline Vision status with zero fake telemetry", () => {
    const localEnvId = EnvironmentId.make("env-local");
    const remoteEnvId = EnvironmentId.make("env-vps");
    mockState.projects = [
      makeProject({
        environmentId: localEnvId,
        id: ProjectId.make("proj-1"),
        title: "Lunax Studio",
        workspaceRoot: "C:/Projects/lunax-studio",
      }),
    ];
    mockState.threads = [
      makeThread({
        environmentId: localEnvId,
        id: ThreadId.make("thread-running"),
        projectId: ProjectId.make("proj-1"),
        title: "Arc Core animasyon optimizasyonu",
        runtime: {
          status: "running",
          activeRunId: RunId.make("run-1"),
          providerInstanceId: ProviderInstanceId.make("provider-1"),
          providerName: "Claude",
          lastError: null,
          updatedAt: "2026-11-23T12:05:00.000Z",
        },
      }),
      makeThread({
        environmentId: localEnvId,
        id: ThreadId.make("thread-ready"),
        projectId: ProjectId.make("proj-1"),
        title: "Sidebar rota incelemesi",
        runtime: null,
      }),
    ];
    mockState.environments = [
      { environmentId: localEnvId, label: "Yerel Makine", displayUrl: "http://127.0.0.1:3773" },
      {
        environmentId: remoteEnvId,
        label: "Atölye Sunucusu",
        displayUrl: "https://vps.lunax.local",
      },
    ];
    mockState.connectedEnvironmentIds = [localEnvId];
    mockState.primaryEnvironmentId = localEnvId;

    const html = renderMarkup(<LunaxCoreHome initialVisionStatus={createOfflineVisionStatus()} />);

    expect(html).toContain("Lunax Core");
    expect(html).toContain("Lunax Studio");
    expect(html).toContain("Arc Core animasyon optimizasyonu");
    expect(html).toContain("Sidebar rota incelemesi");
    expect(html).toContain("1 aktif görev");
    expect(html).toContain("1 çalışan");
    expect(html).toContain("Yerel Makine");
    expect(html).toContain("Atölye Sunucusu");
    expect(html).toContain("1 / 2 bağlı");
    expect(html).toContain("Kamera servisi çevrimdışı / kapalı");
    expect(html).toContain("Kamera &amp; El Kontrolü (Vision v2)");
    expect(html).toContain("Alt Ajan &amp; Koordinatör Akışı");
    expect(html).toContain("Aktif Projeler &amp; Çalışma Alanları");
    expect(html).toContain("Varsayılan açılış");
    expect(html).toContain("data-lunax-neural-graph");
    expect(html).toContain('data-neural-node="thread:env-local:thread-running"');
    expect(html).toContain('data-node-status="working"');
    expect(html).toContain("prefers-reduced-motion: reduce");
    expect(html).toContain(">Sil<");
    expect(html).toContain("Arc Core animasyon optimizasyonu oturumunu sil");
    expect(html).not.toMatch(/\b\d+\s*FPS\b/u);
    expect(html).toContain(">--<");
  });

  it("renders honest empty state with Proje Ekle when no projects or threads exist", () => {
    const html = renderMarkup(<LunaxCoreHome initialVisionStatus={createOfflineVisionStatus()} />);

    expect(html).toContain("Proje Ekle");
    expect(html).toContain("Sistem beklemede");
    expect(html).toContain("Henüz açık veya çalışan oturum bulunmuyor.");
    expect(html).toContain("Kayıtlı ortam bulunamadı.");
    expect(html).toContain("0 / 0 bağlı");
    expect(html).not.toMatch(/\b\d+\s*FPS\b/u);
  });

  it("reflects home mode preference toggles between lunax and coding", () => {
    setLunaxHomeMode("lunax");
    const html = renderMarkup(<LunaxCoreHome initialVisionStatus={createOfflineVisionStatus()} />);

    expect(getLunaxHomeMode()).toBe("lunax");
    expect(html).toContain("Lunax Ana Ekran");
    expect(html).toContain("Normal Sohbet");
    expect(html).toContain("Sohbet &amp; Komut Ekranı");
  });

  it("renders projectless chat & command target when zero projects exist but scratch workspace is available", () => {
    mockState.scratchEnvironmentId = EnvironmentId.make("env-local");
    const html = renderMarkup(<LunaxCoreHome initialVisionStatus={createOfflineVisionStatus()} />);

    expect(html).toContain("Genel Sohbet &amp; Komut (Projesiz)");
    expect(html).toContain("Bir kodlama görevi veya komut yazın...");
    expect(html).toContain("Sohbet Ekranı");
  });

  it("renders subagent and background task indicators with Turkish Sil controls on session rows", () => {
    const localEnvId = EnvironmentId.make("env-local");
    const parentId = ThreadId.make("thread-parent");
    mockState.projects = [
      makeProject({
        environmentId: localEnvId,
        id: ProjectId.make("proj-1"),
        title: "Lunax Core",
      }),
    ];
    mockState.threads = [
      makeThread({
        environmentId: localEnvId,
        id: ThreadId.make("thread-sub"),
        projectId: ProjectId.make("proj-1"),
        title: "Sinir ağı düğüm ajanı",
        lineage: {
          parentThreadId: parentId,
          rootThreadId: parentId,
          relationshipToParent: "subagent",
        },
        pendingBackgroundTasks: [
          { kind: "background_task", description: "Test doğrulama", taskId: "bg-1" },
        ],
      }),
    ];

    const html = renderMarkup(<LunaxCoreHome initialVisionStatus={createOfflineVisionStatus()} />);

    expect(html).toContain("Sinir ağı düğüm ajanı");
    expect(html).toContain("Alt Ajan");
    expect(html).toContain("1 alt görev");
    expect(html).toContain('aria-label="Sinir ağı düğüm ajanı oturumunu sil"');
    expect(html).toContain(">Sil<");
  });
});

describe("LunaxVisionPanel & Vision v2 status normalization", () => {
  it("resolves offline status honestly when /api/lunax/vision/status fails or returns 404", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("ECONNREFUSED")));
    const networkFail = await fetchLunaxVisionStatus(null);
    expect(networkFail.state).toBe("offline");
    expect(networkFail.fps).toBeNull();
    expect(networkFail.cameraName).toBeNull();

    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(null, { status: 404, headers: { "content-type": "application/json" } }),
        ),
    );
    const missingRoute = await fetchLunaxVisionStatus("http://127.0.0.1:3773");
    expect(missingRoute.state).toBe("offline");
    expect(missingRoute.httpStatus).toBe(404);
    expect(missingRoute.fps).toBeNull();
  });

  it("normalizes stopped, degraded, and active responses without fabricating FPS", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ status: "stopped", profile: "two_hand" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );
    const stopped = await fetchLunaxVisionStatus(null);
    expect(stopped.state).toBe("stopped");
    expect(stopped.profile).toBe("two_hand");
    expect(stopped.fps).toBeNull();

    const activeWithoutFps = normalizeLunaxVisionStatus({ status: "active" });
    expect(activeWithoutFps.state).toBe("active");
    expect(activeWithoutFps.fps).toBeNull();

    const backendStoppedZeroFps = normalizeLunaxVisionStatus({
      state: "stopped",
      handMode: "two_hand",
      muted: false,
      gameGuardPaused: false,
      activeGesture: "none",
      fps: 0,
      cameraAvailable: false,
      lastError: null,
    });
    expect(backendStoppedZeroFps.state).toBe("stopped");
    expect(backendStoppedZeroFps.profile).toBe("two_hand");
    expect(backendStoppedZeroFps.fps).toBeNull();
    expect(backendStoppedZeroFps.activeGesture).toBeNull();

    const backendRunning = normalizeLunaxVisionStatus({
      state: "running",
      handMode: "single_hand",
      muted: false,
      gameGuardPaused: false,
      activeGesture: "pinch_click",
      fps: 29.6,
      cameraAvailable: true,
      cameraName: "USB HD Kamera",
      lastError: null,
    });
    expect(backendRunning.state).toBe("active");
    expect(backendRunning.fps).toBe(30);
    expect(backendRunning.cameraName).toBe("USB HD Kamera");
    expect(backendRunning.activeGesture).toBe("pinch_click");
  });

  it("renders honest offline/degraded/stopped banners, controls, profiles, and full Turkish gesture table", () => {
    const offlineHtml = renderMarkup(
      <LunaxVisionPanel initialStatusOverride={createOfflineVisionStatus(null, 404)} />,
    );
    expect(offlineHtml).toContain("Canlı Kamera &amp; El İskeleti Önizlemesi");
    expect(offlineHtml).toContain("Kamerayı Aç &amp; Vision Başlat");
    expect(offlineHtml).toContain("Kamera servisi çevrimdışı / kapalı");
    expect(offlineHtml).toContain("Başlat");
    expect(offlineHtml).toContain("Durdur");
    expect(offlineHtml).toContain("Gizlilik Sustur");
    expect(offlineHtml).toContain("Oyun/OBS Koruması");
    expect(offlineHtml).toContain("Tek El Ergonomik");
    expect(offlineHtml).toContain("İki El Üretim");
    expect(offlineHtml).toContain("Lunax Ana Ekrana Dön");
    expect(offlineHtml).toContain("Kodlama Alanına Geç");
    expect(offlineHtml).toContain("Kıstır-Dondur Sol Tık");
    expect(offlineHtml).toContain("Debriyaj Duraklatma");
    expect(offlineHtml).toContain("Hava Kaydırma");
    expect(offlineHtml).toContain("Örümcek / Pencere Taşı &amp; Fırlat");
    expect(offlineHtml).toContain("Lunax Radyal Menü");
    expect(offlineHtml).toContain("Acil Durdur E-STOP");
    expect(offlineHtml).not.toMatch(/\b\d+\s*FPS\b/u);

    const stoppedHtml = renderMarkup(
      <LunaxVisionPanel
        initialStatusOverride={normalizeLunaxVisionStatus({ status: "stopped" })}
      />,
    );
    expect(stoppedHtml).toContain("Vision v2 durduruldu");
    expect(stoppedHtml).not.toMatch(/\b\d+\s*FPS\b/u);

    const degradedHtml = renderMarkup(
      <LunaxVisionPanel
        initialStatusOverride={normalizeLunaxVisionStatus({
          status: "degraded",
          reason: "Kamera erişimi reddedildi",
        })}
      />,
    );
    expect(degradedHtml).toContain("Vision v2 kısıtlı / kamera hatası");
    expect(degradedHtml).toContain("Kamera erişimi reddedildi");
    expect(degradedHtml).not.toMatch(/\b\d+\s*FPS\b/u);
  });
});
