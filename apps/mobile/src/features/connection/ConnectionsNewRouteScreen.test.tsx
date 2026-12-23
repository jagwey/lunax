import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

const { Children, harness } = vi.hoisted(() => {
  (globalThis as { __DEV__?: boolean }).__DEV__ = false;
  return {
    Children: ({ children }: { children?: ReactNode }) => <>{children}</>,
    harness: {
      // The app-wide error slot other features (composer sends, branch refreshes) write to.
      pendingConnectionError: null as string | null,
      connectPress: vi.fn(),
      localIpAddress: null as string | null,
      cameraPermission: null as { readonly granted: boolean; readonly canAskAgain: boolean } | null,
      requestCameraPermission: vi.fn(async () => ({ granted: true, canAskAgain: true })),
      onBarcodeScanned: null as ((result: { readonly data: string }) => void) | null,
      discoveredServers: [] as ReadonlyArray<{
        readonly environmentId: string;
        readonly label: string;
        readonly baseUrl: string;
        readonly displayAddress: string;
        readonly serverVersion: string;
        readonly platformOs: string;
        readonly transport: "tailscale-https" | "tailnet" | "lan";
        readonly isTailscaleHttps: boolean;
        readonly latencyMs: number;
        readonly source: "known-host" | "tailscale-hint" | "lan-subnet";
      }>,
    },
  };
});

vi.mock("react-native", () => ({
  View: Children,
  Pressable: ({
    children,
    onPress,
    accessibilityLabel,
    disabled,
  }: {
    children?: ReactNode;
    onPress?: () => void;
    accessibilityLabel?: string;
    disabled?: boolean;
  }) => (
    <button type="button" aria-label={accessibilityLabel} disabled={disabled} onClick={onPress}>
      {children}
    </button>
  ),
  Linking: { openSettings: vi.fn() },
  StyleSheet: { absoluteFill: {} },
}));
vi.mock("react-native-svg", () => ({
  default: Children,
  Defs: Children,
  RadialGradient: Children,
  Rect: () => null,
  Stop: () => null,
}));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock("@react-navigation/native", () => ({
  StackActions: { replace: vi.fn() },
  useIsFocused: () => true,
  useNavigation: () => ({ canGoBack: () => true, goBack: vi.fn(), dispatch: vi.fn() }),
  useRoute: () => ({ name: "ConnectionsNew" }),
}));
vi.mock("@effect/atom-react", () => ({ useAtomValue: () => null }));
vi.mock("@clerk/expo", () => ({ useAuth: () => ({ isLoaded: false, isSignedIn: false }) }));
vi.mock("expo-camera", async () => {
  const { useState } = await import("react");
  return {
    CameraView: ({
      onBarcodeScanned,
    }: {
      onBarcodeScanned?: (result: { readonly data: string }) => void;
    }) => {
      harness.onBarcodeScanned = onBarcodeScanned ?? null;
      return <div data-testid="mock-camera-view" />;
    },
    useCameraPermissions: () => {
      const [, setTick] = useState(0);
      return [
        harness.cameraPermission,
        async () => {
          const next = await harness.requestCameraPermission();
          harness.cameraPermission = next;
          setTick((tick) => tick + 1);
          return next;
        },
      ];
    },
  };
});
vi.mock("expo-haptics", () => ({
  notificationAsync: vi.fn(async () => {}),
  selectionAsync: vi.fn(async () => {}),
  NotificationFeedbackType: { Success: "success", Error: "error" },
}));
vi.mock("expo-network", () => ({
  getIpAddressAsync: vi.fn(async () => harness.localIpAddress),
}));
vi.mock("./lanDiscovery", () => ({
  discoverLunaxServers: vi.fn(async (options?: { onUpdate?: (servers: unknown) => void }) => {
    options?.onUpdate?.(harness.discoveredServers);
    return harness.discoveredServers;
  }),
}));
vi.mock("../../components/ui/ListRow", () => ({ ListRow: () => null }));
vi.mock("../../components/ui/Dialog", () => ({ alert: vi.fn() }));
vi.mock("../../components/ui/ScreenScrollView", () => ({ ScreenScrollView: Children }));
vi.mock("../../components/ui/AppText", () => ({
  AppText: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
  AppTextInput: ({
    accessibilityLabel,
    value,
    onChangeText,
  }: {
    accessibilityLabel: string;
    value: string;
    onChangeText: (value: string) => void;
  }) => (
    <input
      aria-label={accessibilityLabel}
      value={value}
      onChange={(event) => onChangeText(event.currentTarget.value)}
    />
  ),
}));
vi.mock("../../components/ui/FrostedCutout", () => ({ FrostedCutout: () => null }));
vi.mock("../../components/ui/AppSymbol", () => ({ SymbolView: () => null }));
vi.mock("../../lib/useUniwindTheme", () => ({ useUniwindTheme: () => ({}) }));
vi.mock("../settings/appearance/AppearancePreferencesProvider", () => ({
  useAppearancePreferences: () => ({ themeAppearance: "dark" }),
}));
vi.mock("../settings/components/SettingsScreen", () => ({ SettingsScreen: Children }));
vi.mock("../settings/settings-navigation", () => ({
  leaveSettingsPage: vi.fn(),
  openSettings: vi.fn(),
}));
vi.mock("../layout/workspace/workspace-selection-store", () => ({
  workspaceHasColumns: () => false,
}));
vi.mock("../cloud/publicConfig", () => ({ hasCloudPublicConfig: () => false }));
vi.mock("../cloud/lunaxCloudHub", () => ({
  fetchCloudHubDashboard: vi.fn(async () => ({ user: null, repositories: [], hosts: [] })),
  loadCloudHubSession: vi.fn(async () => null),
  mintCloudHubHostPairing: vi.fn(async () => {
    throw new Error("not mocked");
  }),
  openCloudHubPortal: vi.fn(async () => {}),
  signInToCloudHubWithGitHub: vi.fn(async () => null),
  signOutFromCloudHub: vi.fn(async () => {}),
}));
vi.mock("./CloudEnvironmentRows", () => ({ CloudEnvironmentRows: () => null }));
vi.mock("./environmentSections", () => ({
  splitEnvironmentSections: () => ({ connectedCloudEnvironments: [] }),
}));
vi.mock("./devAutoConnect", () => ({
  autoConnectReport: () => ({ connecting: false, error: null }),
  devAutoConnectAttemptAtom: {},
}));
vi.mock("../../state/use-remote-environment-registry", () => ({
  setPendingConnectionError: (message: string | null) => {
    harness.pendingConnectionError = message;
  },
  useRemoteConnections: () => ({
    connectionPairingUrl: "",
    connectedEnvironments: [],
    pairingConnectionError: harness.pendingConnectionError,
    onChangeConnectionPairingUrl: vi.fn(),
    onConnectPress: harness.connectPress,
    onSetEnvironmentEnabled: vi.fn(),
    onRemoveEnvironmentPress: vi.fn(),
  }),
}));

import * as Dialog from "../../components/ui/Dialog";
import { ConnectionsNewRouteScreen } from "./ConnectionsNewRouteScreen";

it("does not show another feature's error as a pairing failure", () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("__DEV__", false);
  harness.pendingConnectionError = "Could not send the message.";
  const container = document.createElement("div");
  const root = createRoot(container);
  act(() => root.render(<ConnectionsNewRouteScreen route={{ params: undefined }} />));

  expect(container.textContent).not.toContain("Could not send the message.");
  expect(container.textContent).toContain("For machines on your local network or tailnet.");

  act(() => root.unmount());
  // Leaving the form must not wipe an error that belongs to another screen.
  expect(harness.pendingConnectionError).toBe("Could not send the message.");
});

it("splits a pasted pairing link and preserves the code during address edits", () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("__DEV__", false);
  harness.pendingConnectionError = null;
  const container = document.createElement("div");
  const root = createRoot(container);

  try {
    act(() => root.render(<ConnectionsNewRouteScreen route={{ params: undefined }} />));
    const address = container.querySelector<HTMLInputElement>('input[aria-label="Address"]')!;
    const code = container.querySelector<HTMLInputElement>('input[aria-label="Code"]')!;
    const enter = (input: HTMLInputElement, value: string) => {
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
          input,
          value,
        );
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };

    enter(code, "manual-code");
    enter(address, "  http://100.82.53.91:3773/pair#token=test-pairing-code\n");
    expect(address.value).toBe("http://100.82.53.91:3773");
    expect(code.value).toBe("test-pairing-code");

    enter(code, "replacement-code");
    for (const value of ["", "100.82.53.92:3773", "http://100.82.53.92:3773/"]) {
      enter(address, value);
      expect(address.value).toBe(value);
      expect(code.value).toBe("replacement-code");
    }
  } finally {
    act(() => root.unmount());
  }
});

it("surfaces discovered Lunax PCs with Tailscale HTTPS badge and prefills address on tap", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("__DEV__", false);
  harness.pendingConnectionError = null;
  harness.discoveredServers = [
    {
      environmentId: "env-pc-ts",
      label: "Osman PC",
      baseUrl: "https://osman-pc.tailnet.ts.net",
      displayAddress: "osman-pc.tailnet.ts.net",
      serverVersion: "4.3.0",
      platformOs: "windows",
      transport: "tailscale-https",
      isTailscaleHttps: true,
      latencyMs: 18,
      source: "tailscale-hint",
    },
    {
      environmentId: "env-pc-lan",
      label: "Studio Desk",
      baseUrl: "http://192.168.1.50:3888",
      displayAddress: "192.168.1.50:3888",
      serverVersion: "4.3.0",
      platformOs: "windows",
      transport: "lan",
      isTailscaleHttps: false,
      latencyMs: 5,
      source: "lan-subnet",
    },
  ];
  const container = document.createElement("div");
  const root = createRoot(container);

  try {
    await act(async () => {
      root.render(<ConnectionsNewRouteScreen route={{ params: undefined }} />);
    });

    expect(container.textContent).toContain("Nearby Lunax PCs");
    expect(container.textContent).toContain("Osman PC");
    expect(container.textContent).toContain("Tailscale HTTPS");
    expect(container.textContent).toContain("Studio Desk");
    expect(container.textContent).toContain("LAN");

    const pcButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Osman PC, Tailscale HTTPS, osman-pc.tailnet.ts.net"]',
    );
    expect(pcButton).not.toBeNull();
    act(() => {
      pcButton!.click();
    });

    const address = container.querySelector<HTMLInputElement>('input[aria-label="Address"]')!;
    expect(address.value).toBe("https://osman-pc.tailnet.ts.net");
  } finally {
    harness.discoveredServers = [];
    act(() => root.unmount());
  }
});

it("auto-requests camera permission on mount and auto-connects immediately when a QR code is scanned", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("__DEV__", false);
  harness.pendingConnectionError = null;
  harness.cameraPermission = { granted: false, canAskAgain: true };
  harness.requestCameraPermission.mockClear();
  harness.connectPress.mockReset();
  harness.connectPress.mockResolvedValue({ ok: false, error: "Tunnel timeout" });
  harness.onBarcodeScanned = null;

  const container = document.createElement("div");
  const root = createRoot(container);

  try {
    await act(async () => {
      root.render(<ConnectionsNewRouteScreen route={{ params: undefined }} />);
    });
    expect(harness.requestCameraPermission).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-testid="mock-camera-view"]')).not.toBeNull();
    expect(container.textContent).toContain("Camera open");
    expect(harness.onBarcodeScanned).not.toBeNull();

    await act(async () => {
      harness.onBarcodeScanned!({
        data: "lunax://pair?pairingUrl=https%3A%2F%2Fdemo-pc.trycloudflare.com%23token%3DG2W6GANPVLRH",
      });
    });

    expect(harness.connectPress).toHaveBeenCalledWith(
      "https://demo-pc.trycloudflare.com/#token=G2W6GANPVLRH",
      undefined,
    );
    expect(container.textContent).toContain("Tunnel timeout");
  } finally {
    harness.cameraPermission = null;
    harness.onBarcodeScanned = null;
    act(() => root.unmount());
  }
});

it("asks before moving a saved PC to the address in a scanned code", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("__DEV__", false);
  harness.pendingConnectionError = null;
  harness.cameraPermission = { granted: true, canAskAgain: true };
  harness.connectPress.mockReset();
  harness.connectPress
    .mockResolvedValueOnce({
      ok: false,
      error: "already saved",
      savedEnvironment: { environmentId: "env-home", label: "Home PC" },
    })
    .mockResolvedValueOnce({ ok: false, error: "second attempt" });
  const root = createRoot(document.createElement("div"));

  try {
    await act(async () => {
      root.render(<ConnectionsNewRouteScreen route={{ params: undefined }} />);
    });
    await act(async () => {
      harness.onBarcodeScanned!({ data: "https://new.trycloudflare.com/pair#token=G2W6GANPVLRH" });
    });
    expect(harness.connectPress).toHaveBeenCalledTimes(1);
    const buttons = vi.mocked(Dialog.alert).mock.lastCall![2]!;
    await act(async () => buttons.find((button) => button.style !== "cancel")!.onPress!());
    expect(harness.connectPress.mock.calls[1]![1]).toBe("env-home");
  } finally {
    harness.cameraPermission = null;
    harness.onBarcodeScanned = null;
    act(() => root.unmount());
  }
});
