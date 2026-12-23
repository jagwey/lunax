import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { T, useGT } from "gt-react-native";
import { ListRow } from "../../components/ui/ListRow";
import * as Dialog from "../../components/ui/Dialog";
import { ScreenScrollView as ScrollView } from "../../components/ui/ScreenScrollView";
import { useAuth } from "@clerk/expo";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as Haptics from "expo-haptics";
import * as Network from "expo-network";
import {
  StackActions,
  useIsFocused,
  useNavigation,
  type StaticScreenProps,
} from "@react-navigation/native";
import type { EnvironmentId } from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";
import { useEffect, useRef, useState } from "react";
import { Linking, Pressable, StyleSheet, View } from "react-native";
import Svg, { Defs, RadialGradient, Rect, Stop } from "react-native-svg";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { cn } from "../../lib/cn";
import { useUniwindTheme } from "../../lib/useUniwindTheme";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";
import { SettingsScreen } from "../settings/components/SettingsScreen";
import { AppText as Text, AppTextInput, type AppTextInputProps } from "../../components/ui/AppText";
import { FrostedCutout } from "../../components/ui/FrostedCutout";
import { discoverLunaxServers, type DiscoveredLunaxServer } from "./lanDiscovery";
import { buildPairingUrl, extractPairingUrlFromQrPayload, parsePairingUrl } from "./pairing";
import {
  fetchCloudHubDashboard,
  loadCloudHubSession,
  mintCloudHubHostPairing,
  openCloudHubPortal,
  signInToCloudHubWithGitHub,
  signOutFromCloudHub,
  type LunaxCloudHubDashboard,
  type LunaxCloudHubSession,
} from "../cloud/lunaxCloudHub";
import { useRemoteConnections } from "../../state/use-remote-environment-registry";
import { SymbolView } from "../../components/ui/AppSymbol";
import { hasCloudPublicConfig } from "../cloud/publicConfig";
import { CloudEnvironmentRows } from "./CloudEnvironmentRows";
import { autoConnectReport, devAutoConnectAttemptAtom } from "./devAutoConnect";
import { linkedEnvironmentPrefillAtom } from "./linkedEnvironmentPrefill";
import { splitEnvironmentSections } from "./environmentSections";
import { leaveSettingsPage } from "../settings/settings-navigation";
import { workspaceHasColumns } from "../layout/workspace/workspace-selection-store";
import { m } from "../../i18n/messages";

type ConnectionsNewRouteParams = {
  readonly mode?: string;
  readonly pairingUrl?: string;
  readonly autoConnect?: string;
  readonly routeFor?: EnvironmentId;
  /** A linked machine this app chose to pair with; its details come from app state, never the link. */
  readonly linked?: string;
};

export function ConnectionsNewRouteScreen({
  route,
}: StaticScreenProps<ConnectionsNewRouteParams | undefined>) {
  const params = route.params ?? {};
  // Dev-only prefill prevents production links from supplying an attacker-chosen host and token.
  const routePairingUrl = __DEV__ ? (params.pairingUrl?.trim() ?? "") : "";
  const known = useAtomValue(linkedEnvironmentPrefillAtom);
  const linked = known !== null && known.environmentId === params.linked ? known : null;
  // A new prefill link replaces whatever the form held.
  return (
    <PairingForm
      key={`${routePairingUrl}:${linked?.environmentId ?? ""}`}
      routePairingUrl={routePairingUrl}
      routeFor={params.routeFor ?? linked?.environmentId}
      linked={linked}
    />
  );
}

async function runNetworkDiscovery(
  knownUrls: ReadonlyArray<string>,
  signal: AbortSignal,
  onUpdate: (servers: ReadonlyArray<DiscoveredLunaxServer>) => void,
  onComplete: (servers: ReadonlyArray<DiscoveredLunaxServer>) => void,
): Promise<void> {
  let localIpv4: string | null = null;
  try {
    localIpv4 = await Network.getIpAddressAsync();
  } catch {
    localIpv4 = null;
  }
  if (signal.aborted) {
    return;
  }
  const found = await discoverLunaxServers({
    knownUrls,
    localIpv4,
    signal,
    onUpdate: (servers) => {
      if (!signal.aborted) {
        onUpdate(servers);
      }
    },
  });
  if (!signal.aborted) {
    onComplete(found);
  }
}

function PairingForm({
  routePairingUrl,
  routeFor,
  linked,
}: {
  readonly routePairingUrl: string;
  readonly routeFor: EnvironmentId | undefined;
  readonly linked: { readonly label: string; readonly host: string | null } | null;
}) {
  const gt = useGT();
  const {
    connectionPairingUrl,
    connectedEnvironments,
    onChangeConnectionPairingUrl,
    onConnectPress,
  } = useRemoteConnections();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const [initialPairing] = useState(() => parsePairingUrl(routePairingUrl || connectionPairingUrl));
  const [hostInput, setHostInput] = useState(linked?.host ?? initialPairing.host);
  const [codeInput, setCodeInput] = useState(initialPairing.code);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  // The user's own edit or submit dismisses the dev auto-connect report.
  const [ownAttempt, setOwnAttempt] = useState(false);
  const autoConnect = autoConnectReport(
    useAtomValue(devAutoConnectAttemptAtom),
    routePairingUrl,
    ownAttempt,
  );
  const connecting = isSubmitting || autoConnect.connecting;
  const pairingConnectionError = submitError ?? autoConnect.error;
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const screenFocused = useIsFocused();
  const autoCameraRequestedRef = useRef(false);
  const [scannerLocked, setScannerLocked] = useState(false);
  // A good scan parks the camera so it can't re-read the code over later edits.
  const [scanComplete, setScanComplete] = useState(false);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Request camera permission automatically when Add Environment opens so the QR preview is immediately visible.
  useEffect(() => {
    if (
      !screenFocused ||
      autoCameraRequestedRef.current ||
      cameraPermission === null ||
      cameraPermission.granted ||
      !cameraPermission.canAskAgain
    ) {
      return;
    }
    autoCameraRequestedRef.current = true;
    void requestCameraPermission();
  }, [cameraPermission, requestCameraPermission, screenFocused]);
  const [discoveredServers, setDiscoveredServers] = useState<ReadonlyArray<DiscoveredLunaxServer>>(
    [],
  );
  const [isScanningNetwork, setIsScanningNetwork] = useState(true);
  const activeScanRef = useRef<AbortController | null>(null);

  const knownDiscoveryUrls = [
    ...(linked?.host ? [linked.host] : []),
    ...(initialPairing.host ? [initialPairing.host] : []),
    ...connectedEnvironments
      .filter(
        (environment) => !environment.isRelayManaged && environment.displayUrl.trim().length > 0,
      )
      .map((environment) => environment.displayUrl.trim()),
  ];
  const knownDiscoveryKey = knownDiscoveryUrls.join("\n");

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Probes local LAN/Tailnet endpoints on mount and aborts in-flight HTTP probes on unmount.
  useEffect(() => {
    activeScanRef.current?.abort();
    const controller = new AbortController();
    activeScanRef.current = controller;
    const urls = knownDiscoveryKey.length > 0 ? knownDiscoveryKey.split("\n") : [];

    void runNetworkDiscovery(
      urls,
      controller.signal,
      (servers) => setDiscoveredServers(servers),
      (servers) => {
        setDiscoveredServers(servers);
        setIsScanningNetwork(false);
      },
    );

    return () => {
      controller.abort();
      if (activeScanRef.current === controller) {
        activeScanRef.current = null;
      }
    };
  }, [knownDiscoveryKey]);

  const headerIconColor = useUniwindTheme()["--color-icon"];

  const connectDisabled = connecting || hostInput.trim().length === 0;

  const clearError = () => {
    setSubmitError(null);
    setOwnAttempt(true);
  };

  const handleRescanNetwork = () => {
    activeScanRef.current?.abort();
    const controller = new AbortController();
    activeScanRef.current = controller;
    const urls = knownDiscoveryKey.length > 0 ? knownDiscoveryKey.split("\n") : [];
    setIsScanningNetwork(true);
    void runNetworkDiscovery(
      urls,
      controller.signal,
      (servers) => setDiscoveredServers(servers),
      (servers) => {
        setDiscoveredServers(servers);
        setIsScanningNetwork(false);
      },
    );
  };

  const handleSelectDiscoveredServer = (server: DiscoveredLunaxServer) => {
    setHostInput(server.baseUrl);
    clearError();
    if (typeof Haptics.selectionAsync === "function") {
      void Haptics.selectionAsync();
    }
  };

  const handleHostChange = (value: string) => {
    const pairing = parsePairingUrl(value);
    if (pairing.code) {
      setHostInput(pairing.host);
      setCodeInput(pairing.code);
    } else {
      setHostInput(value);
    }
    clearError();
  };

  const handleCodeChange = (value: string) => {
    setCodeInput(value);
    clearError();
  };

  const handleScanPress = async () => {
    const permission = await requestCameraPermission();
    if (permission.granted) {
      setScannerLocked(false);
      setScanComplete(false);
      return;
    }
    if (permission.canAskAgain) return;
    Dialog.alert(
      gt("Camera access needed"),
      gt("Camera access was denied for this app. Open Settings to enable it."),
      [
        { text: gt("Cancel"), style: "cancel" },
        { text: gt("Open Settings"), onPress: () => void Linking.openSettings() },
      ],
    );
  };

  const handleQrScan = ({ data }: { readonly data: string }) => {
    if (scannerLocked) {
      return;
    }

    setScannerLocked(true);

    const scanned = parseQrPairingPayload(data);
    if (!scanned.ok) {
      const { error } = scanned;
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      Dialog.alert(
        gt("Invalid QR code"),
        error instanceof Error
          ? (errorDisplayMessage(error, m) ?? error.message)
          : gt("Scanned QR code was not recognized."),
      );
      setTimeout(() => {
        setScannerLocked(false);
      }, 600);
      return;
    }

    setHostInput(scanned.host);
    setCodeInput(scanned.code);
    onChangeConnectionPairingUrl(scanned.pairingUrl);
    setScanComplete(true);
    if (scanned.targetUrl !== null) {
      void connectWithPairingUrl(scanned.targetUrl).then((outcome) => {
        if (!outcome.ok) {
          setScanComplete(false);
          setScannerLocked(false);
        }
      });
      return;
    }
    setScannerLocked(false);
  };

  const confirmNewAddress = (label: string) =>
    new Promise<boolean>((resolve) => {
      Dialog.alert(
        gt("Already saved"),
        gt("This code is from {environment}, which is saved at another address. Use the new one?", {
          environment: label,
        }),
        [
          { text: gt("Cancel"), style: "cancel", onPress: () => resolve(false) },
          { text: gt("Use new address"), onPress: () => resolve(true) },
        ],
      );
    });

  const connectWithPairingUrl = async (
    pairingUrl: string,
    /** The link came from the signed-in account, so the machine needs no confirmation. */
    fromAccount = false,
  ) => {
    setOwnAttempt(true);
    setSubmitError(null);
    setIsSubmitting(true);
    onChangeConnectionPairingUrl(pairingUrl);
    let outcome = await onConnectPress(pairingUrl, routeFor);
    const saved = outcome.savedEnvironment;
    if (saved !== undefined && (fromAccount || (await confirmNewAddress(saved.label)))) {
      outcome = await onConnectPress(pairingUrl, saved.environmentId);
    }
    setIsSubmitting(false);
    setSubmitError(outcome.error);
    void Haptics.notificationAsync(
      outcome.ok
        ? Haptics.NotificationFeedbackType.Success
        : Haptics.NotificationFeedbackType.Error,
    );
    if (outcome.ok) {
      // Replacing with Home would nest it inside any sheet below; return to the opener.
      if (!navigation.canGoBack()) {
        navigation.dispatch(StackActions.replace("Home"));
      } else {
        // Added from the Settings list, the new environment shows on Environments.
        leaveSettingsPage(navigation, workspaceHasColumns(), "SettingsEnvironments");
      }
    }
    return outcome;
  };

  const handleSubmit = async () => {
    const pairingUrl = buildPairingUrl(hostInput, codeInput);
    await connectWithPairingUrl(pairingUrl);
  };

  return (
    <SettingsScreen
      title={
        linked
          ? gt("Connect to {environment}", { environment: linked.label })
          : gt("Add environment")
      }
      actions={[
        {
          accessibilityLabel: connecting
            ? gt("Connecting", { $context: "connection status" })
            : gt("Add environment"),
          loading: connecting,
          icon: "checkmark",
          tintColor: headerIconColor,
          disabled: connectDisabled,
          onPress: () => {
            void handleSubmit();
          },
        },
      ]}
    >
      <ScrollView
        nestedScrollEnabled
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        className="flex-1"
        contentContainerStyle={{
          paddingHorizontal: 16,
          paddingTop: 4,
          paddingBottom: Math.max(insets.bottom, 18) + 18,
        }}
      >
        <View collapsable={false} className="gap-6.5">
          <LunaxCloudHubSection
            onConnectPairingUrl={(pairingUrl) => connectWithPairingUrl(pairingUrl, true)}
          />

          <PairingScanCard
            cameraActive={cameraPermission?.granted === true && screenFocused && !scanComplete}
            connecting={connecting}
            scanComplete={scanComplete}
            onScan={handleQrScan}
            onScanPress={() => {
              void handleScanPress();
            }}
          />

          {pairingConnectionError ? (
            <View
              collapsable={false}
              className="rounded-[18px] border border-danger-foreground bg-grouped-card px-4 py-3"
            >
              <Text
                accessibilityLiveRegion="polite"
                className="text-sm font-t3-medium leading-normal text-danger-foreground"
              >
                {pairingConnectionError}
              </Text>
            </View>
          ) : null}

          <NearbyLunaxSection
            servers={discoveredServers}
            scanning={isScanningNetwork}
            selectedAddress={hostInput}
            onRescan={handleRescanNetwork}
            onSelectServer={handleSelectDiscoveredServer}
          />

          <View collapsable={false} className="gap-2">
            <Text className="px-4 text-sm font-t3-medium text-foreground-muted">
              <T>Or enter it</T>
            </Text>
            <View
              collapsable={false}
              className={cn(
                "overflow-hidden rounded-[26px] border-continuous border bg-grouped-card",
                pairingConnectionError ? "border-danger-foreground" : "border-transparent",
              )}
            >
              <PairingInputRow
                label={gt("Address")}
                keyboardType="url"
                placeholder="192.168.1.100:3888"
                value={hostInput}
                onChangeText={handleHostChange}
              />
              <View className="ml-4 border-t border-border-subtle" />
              <PairingInputRow
                label={gt("Code", { $context: "pairing code field" })}
                placeholder={gt("Pairing code")}
                returnKeyType="go"
                value={codeInput}
                onChangeText={handleCodeChange}
                onSubmitEditing={() => {
                  if (!connectDisabled) void handleSubmit();
                }}
              />
            </View>
            <Text
              accessibilityLiveRegion="polite"
              className={cn(
                "px-4 text-sm leading-normal",
                pairingConnectionError ? "text-danger-foreground" : "text-foreground-muted",
              )}
            >
              {pairingConnectionError ??
                (linked
                  ? gt(
                      "Create a pairing code on {environment}, in its Settings → Sharing & access or with `lunax auth pairing create`, and enter it here.",
                      { environment: linked.label },
                    )
                  : gt(
                      "For machines on your local network or tailnet. The machine keeps its own provider credentials.",
                    ))}
            </Text>
          </View>

          {hasCloudPublicConfig() ? <LunaxConnectSection /> : null}
        </View>
      </ScrollView>
    </SettingsScreen>
  );
}

// Kept outside components: React Compiler cannot lower conditionals inside try/catch.
function parseQrPairingPayload(data: string):
  | {
      readonly ok: true;
      readonly pairingUrl: string;
      readonly host: string;
      readonly code: string;
      readonly targetUrl: string | null;
    }
  | { readonly ok: false; readonly error: unknown } {
  try {
    const pairingUrl = extractPairingUrlFromQrPayload(data);
    const { host, code } = parsePairingUrl(pairingUrl);
    const targetUrl =
      host.trim().length > 0 && code.trim().length > 0 ? buildPairingUrl(host, code) : null;
    return { ok: true, pairingUrl, host, code, targetUrl };
  } catch (error) {
    return { ok: false, error };
  }
}

function cloudHubErrorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

const SCAN_CARD_HEIGHT = 268;
const SCAN_RETICLE_SIZE = 164;
const SCAN_RETICLE_TOP = 34;
const SCAN_RETICLE_RADIUS = 28;

function PairingScanCard(props: {
  readonly cameraActive: boolean;
  readonly connecting: boolean;
  readonly scanComplete: boolean;
  readonly onScan: (result: { readonly data: string }) => void;
  readonly onScanPress: () => void;
}) {
  const gt = useGT();
  const light = useAppearancePreferences().themeAppearance === "light";
  return (
    <Pressable
      accessibilityRole={props.cameraActive ? undefined : "button"}
      accessibilityLabel={props.cameraActive ? undefined : gt("Scan QR code")}
      disabled={props.cameraActive || props.connecting}
      onPress={props.onScanPress}
      className={cn(
        "overflow-hidden rounded-[26px] border-continuous",
        light ? "bg-white" : "bg-black",
      )}
      style={{ height: SCAN_CARD_HEIGHT }}
    >
      <Svg accessibilityElementsHidden height="100%" style={StyleSheet.absoluteFill} width="100%">
        <Defs>
          <RadialGradient id="pairing-scan-backdrop" cx="50%" cy="50%" r="50%">
            <Stop offset="0%" stopColor={light ? "#f4f4f5" : "#2e2e2e"} />
            <Stop offset="100%" stopColor={light ? "#d9d9dc" : "#0e0e0e"} />
          </RadialGradient>
        </Defs>
        <Rect fill="url(#pairing-scan-backdrop)" height="100%" width="100%" />
      </Svg>

      {props.cameraActive ? (
        <>
          <CameraView
            active
            barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
            onBarcodeScanned={props.onScan}
            style={StyleSheet.absoluteFill}
          />
          <FrostedCutout
            cutoutTop={SCAN_RETICLE_TOP}
            cutoutWidth={SCAN_RETICLE_SIZE}
            cutoutHeight={SCAN_RETICLE_SIZE}
            cutoutRadius={SCAN_RETICLE_RADIUS}
            appearance={light ? "light" : "dark"}
          />
        </>
      ) : null}

      <View
        pointerEvents="none"
        className="absolute inset-x-0 items-center gap-3.5"
        style={{ top: SCAN_RETICLE_TOP }}
      >
        <View
          className={cn(
            "items-center justify-center gap-2 border-continuous border-[3px]",
            light ? "border-black/70" : "border-white/80",
          )}
          style={{
            borderRadius: SCAN_RETICLE_RADIUS,
            height: SCAN_RETICLE_SIZE,
            width: SCAN_RETICLE_SIZE,
          }}
        >
          {props.connecting ? (
            <Text
              className={cn("font-t3-semibold text-sm", light ? "text-black/85" : "text-white/95")}
            >
              <T>Connecting to PC…</T>
            </Text>
          ) : props.cameraActive ? null : (
            <>
              <SymbolView
                name="qrcode.viewfinder"
                size={44}
                tintColorClassName={light ? "accent-black/60" : "accent-white/70"}
                type="monochrome"
                weight="light"
              />
              <Text
                className={cn("font-t3-medium text-sm", light ? "text-black/70" : "text-white/80")}
              >
                {props.scanComplete ? <T>Tap to scan again</T> : <T>Tap to scan</T>}
              </Text>
            </>
          )}
        </View>
        <Text
          className={cn(
            "text-center text-sm",
            props.cameraActive ? "font-t3-medium" : undefined,
            light ? "text-black/80" : "text-white/90",
          )}
        >
          {props.cameraActive ? (
            <T>Camera open · Align QR code</T>
          ) : (
            gt("Scan the code from {command} or desktop Connections settings", {
              command: "lunax pair",
            })
          )}
        </Text>
      </View>
    </Pressable>
  );
}

function LunaxConnectSection() {
  const gt = useGT();
  const { isLoaded, isSignedIn } = useAuth({ treatPendingAsSignedOut: false });
  const navigation = useNavigation();
  const { connectedEnvironments, onSetEnvironmentEnabled, onRemoveEnvironmentPress } =
    useRemoteConnections();
  const { connectedCloudEnvironments } = splitEnvironmentSections({
    connectedEnvironments,
    cloudEnvironments: null,
  });

  return (
    <View collapsable={false} className="gap-2">
      <Text className="px-4 text-sm font-t3-medium text-foreground-muted">
        <T>Or use the managed relay</T>
      </Text>
      {isSignedIn ? (
        <CloudEnvironmentRows
          connectedCloudEnvironments={connectedCloudEnvironments}
          onSetEnvironmentEnabled={onSetEnvironmentEnabled}
          onRemoveEnvironment={onRemoveEnvironmentPress}
          showHeader={false}
        />
      ) : (
        <ListRow
          label={gt("Sign in to {product}", { product: "Lunax Connect" })}
          description={gt("Reach your machines from anywhere, no network setup.")}
          disabled={!isLoaded}
          onPress={() => navigation.navigate("SettingsAuth")}
        />
      )}
    </View>
  );
}

function PairingInputRow({
  label,
  ...inputProps
}: Omit<AppTextInputProps, "accessibilityLabel" | "className"> & {
  readonly label: string;
}) {
  return (
    <View collapsable={false} className="min-h-[48px] flex-row items-center gap-3 px-4">
      <Text
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        className="w-20 text-base leading-[23px] text-foreground-muted"
      >
        {label}
      </Text>
      <AppTextInput
        {...inputProps}
        accessibilityLabel={label}
        autoCapitalize="none"
        autoCorrect={false}
        textAlignVertical="center"
        className="min-h-[48px] flex-1 self-stretch rounded-none border-0 bg-transparent p-0 text-base leading-[23px]"
      />
    </View>
  );
}

function NearbyLunaxSection(props: {
  readonly servers: ReadonlyArray<DiscoveredLunaxServer>;
  readonly scanning: boolean;
  readonly selectedAddress: string;
  readonly onRescan: () => void;
  readonly onSelectServer: (server: DiscoveredLunaxServer) => void;
}) {
  const gt = useGT();
  const normalizedSelected = props.selectedAddress.trim().replace(/\/+$/u, "").toLowerCase();

  return (
    <View collapsable={false} className="gap-2">
      <View className="flex-row items-center justify-between px-4">
        <Text className="text-sm font-t3-medium text-foreground-muted">
          <T>Nearby Lunax PCs</T>
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt("Scan for nearby Lunax PCs")}
          disabled={props.scanning}
          onPress={props.onRescan}
          className="flex-row items-center gap-1.5 active:opacity-70 disabled:opacity-50"
        >
          <SymbolView
            name="arrow.clockwise"
            size={13}
            tintColorClassName="accent-primary-text"
            type="monochrome"
            weight="semibold"
          />
          <Text className="text-xs font-t3-semibold text-primary-text">
            {props.scanning ? gt("Scanning…") : gt("Rescan")}
          </Text>
        </Pressable>
      </View>

      <View
        collapsable={false}
        className="overflow-hidden rounded-[26px] border-continuous bg-grouped-card"
      >
        {props.servers.length > 0 ? (
          props.servers.map((server, index) => {
            const isSelected = normalizedSelected === server.baseUrl.toLowerCase();
            const badgeText = server.isTailscaleHttps
              ? gt("Tailscale HTTPS")
              : server.transport === "tailnet"
                ? gt("Tailnet")
                : gt("LAN");

            return (
              <View key={server.environmentId} collapsable={false}>
                {index > 0 ? <View className="ml-4 border-t border-border-subtle" /> : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${server.label}, ${badgeText}, ${server.displayAddress}`}
                  accessibilityState={{ selected: isSelected }}
                  onPress={() => props.onSelectServer(server)}
                  className="flex-row items-center gap-3 px-4 py-3.5 active:opacity-70"
                >
                  <View className="h-9 w-9 items-center justify-center rounded-[12px] bg-subtle">
                    <SymbolView
                      name="desktopcomputer"
                      size={18}
                      tintColorClassName={
                        server.isTailscaleHttps ? "accent-primary-text" : "accent-icon-muted"
                      }
                      type="monochrome"
                    />
                  </View>
                  <View className="min-w-0 flex-1 gap-1">
                    <View className="flex-row flex-wrap items-center gap-2">
                      <Text
                        className="min-w-0 flex-shrink text-base font-t3-bold text-foreground"
                        numberOfLines={1}
                      >
                        {server.label}
                      </Text>
                      <View
                        className={cn(
                          "flex-row items-center gap-1 rounded-full px-2 py-0.5",
                          server.isTailscaleHttps ? "bg-primary/15" : "bg-subtle",
                        )}
                      >
                        {server.isTailscaleHttps ? (
                          <SymbolView
                            name={{ ios: "lock.fill", android: "lock" }}
                            size={10}
                            tintColorClassName="accent-primary-text"
                            type="monochrome"
                          />
                        ) : null}
                        <Text
                          className={cn(
                            "text-[11px] font-t3-semibold",
                            server.isTailscaleHttps ? "text-primary-text" : "text-foreground-muted",
                          )}
                        >
                          {badgeText}
                        </Text>
                      </View>
                    </View>
                    <Text className="text-xs text-foreground-muted" numberOfLines={1}>
                      {`${server.displayAddress} · v${server.serverVersion}`}
                    </Text>
                  </View>
                  <SymbolView
                    name={isSelected ? "checkmark.circle.fill" : "chevron.right"}
                    size={16}
                    tintColorClassName={isSelected ? "accent-primary-text" : "accent-chevron"}
                    type="monochrome"
                    weight="semibold"
                  />
                </Pressable>
              </View>
            );
          })
        ) : props.scanning ? (
          <View className="flex-row items-center gap-3 px-4 py-4">
            <SymbolView
              name="wifi"
              size={16}
              tintColorClassName="accent-icon-muted"
              type="monochrome"
            />
            <Text className="flex-1 text-sm text-foreground-muted">
              <T>Searching your local network and Tailnet…</T>
            </Text>
          </View>
        ) : (
          <View className="px-4 py-3.5">
            <Text className="text-sm text-foreground-muted">
              <T>No Lunax PCs found automatically. Tap Rescan or enter the address below.</T>
            </Text>
          </View>
        )}
      </View>
    </View>
  );
}

function LunaxCloudHubSection(props: {
  readonly onConnectPairingUrl: (
    pairingUrl: string,
  ) => Promise<{ readonly ok: boolean; readonly error: string | null }>;
}) {
  const gt = useGT();
  const [session, setSession] = useState<LunaxCloudHubSession | null>(null);
  const [dashboard, setDashboard] = useState<LunaxCloudHubDashboard | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  const refreshCloud = async (activeSession: LunaxCloudHubSession) => {
    setBusy(true);
    setStatusError(null);
    try {
      const nextDashboard = await fetchCloudHubDashboard(activeSession);
      setDashboard(nextDashboard);
    } catch (err) {
      setStatusError(cloudHubErrorMessage(err, gt("Could not reach Lunax Cloud Hub.")));
    }
    setBusy(false);
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads persisted GitHub Cloud Hub session once on mount
  useEffect(() => {
    let cancelled = false;
    void loadCloudHubSession().then(async (saved) => {
      if (cancelled || !saved) return;
      setSession(saved);
      try {
        const nextDashboard = await fetchCloudHubDashboard(saved);
        if (!cancelled) setDashboard(nextDashboard);
      } catch (err) {
        if (!cancelled) {
          setStatusError(
            err instanceof Error ? err.message : gt("Could not reach Lunax Cloud Hub."),
          );
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [gt]);

  const handleGitHubSignIn = async () => {
    setBusy(true);
    setStatusError(null);
    try {
      const nextSession = await signInToCloudHubWithGitHub();
      setSession(nextSession);
      await refreshCloud(nextSession);
    } catch (err) {
      setStatusError(cloudHubErrorMessage(err, gt("GitHub sign-in failed.")));
    }
    setBusy(false);
  };

  const handleConnectPrimary = async () => {
    const primary = dashboard?.primaryHost;
    if (!session || !primary) return;
    setBusy(true);
    setStatusError(null);
    let outcome: { readonly ok: boolean; readonly error: string | null } | null = null;
    try {
      const minted = await mintCloudHubHostPairing(session, primary.id);
      outcome = await props.onConnectPairingUrl(minted.pairingUrl);
    } catch (err) {
      setStatusError(cloudHubErrorMessage(err, gt("Could not connect to your Primary PC.")));
    }
    if (outcome && !outcome.ok && outcome.error) {
      setStatusError(outcome.error);
    }
    setBusy(false);
  };

  const handleSignOut = async () => {
    setBusy(true);
    await signOutFromCloudHub(session);
    setSession(null);
    setDashboard(null);
    setStatusError(null);
    setBusy(false);
  };

  const primaryHost = dashboard?.primaryHost ?? null;
  const primaryOnline = Boolean(primaryHost?.online && primaryHost?.hasTunnel);
  const topProjects = (dashboard?.projects ?? []).slice(0, 6);

  return (
    <View collapsable={false} className="gap-2">
      <View className="flex-row items-center justify-between px-4">
        <Text className="text-sm font-t3-medium text-foreground-muted">
          <T>Lunax Cloud · GitHub</T>
        </Text>
        {session ? (
          <View className="flex-row items-center gap-3">
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={() => void refreshCloud(session)}
              className="active:opacity-70 disabled:opacity-50"
            >
              <Text className="text-xs font-t3-semibold text-primary-text">
                {busy ? gt("Refreshing…") : gt("Refresh")}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={() => void handleSignOut()}
              className="active:opacity-70 disabled:opacity-50"
            >
              <Text className="text-xs font-t3-semibold text-foreground-muted">
                <T>Sign out</T>
              </Text>
            </Pressable>
          </View>
        ) : null}
      </View>

      <View
        collapsable={false}
        className="overflow-hidden rounded-[26px] border-continuous bg-grouped-card p-4"
      >
        {!session ? (
          <View className="gap-3">
            <Text className="text-base font-t3-bold text-foreground">
              <T>Sign in with GitHub</T>
            </Text>
            <Text className="text-sm leading-normal text-foreground-muted">
              <T>
                Connect to your Primary PC from school or anywhere, and browse your GitHub projects
                even when your PC is off.
              </T>
            </Text>
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={() => void handleGitHubSignIn()}
              className="items-center justify-center rounded-[14px] bg-primary px-4 py-3 active:opacity-80 disabled:opacity-50"
            >
              <Text className="text-sm font-t3-bold text-white">
                {busy ? gt("Connecting to GitHub…") : gt("Sign in with GitHub")}
              </Text>
            </Pressable>
          </View>
        ) : (
          <View className="gap-3">
            <View className="flex-row items-center justify-between gap-2">
              <View className="min-w-0 flex-1">
                <Text className="text-base font-t3-bold text-foreground" numberOfLines={1}>
                  {`@${session.githubLogin}`}
                </Text>
                <Text className="text-xs text-foreground-muted" numberOfLines={1}>
                  {primaryHost
                    ? primaryOnline
                      ? gt("{host} · Online (Tunnel ready)", { host: primaryHost.label })
                      : gt("{host} · Offline", { host: primaryHost.label })
                    : gt("No Primary PC registered yet")}
                </Text>
              </View>
              <View
                className={cn(
                  "rounded-full px-2.5 py-1",
                  primaryOnline ? "bg-primary/15" : "bg-subtle",
                )}
              >
                <Text
                  className={cn(
                    "text-[11px] font-t3-semibold",
                    primaryOnline ? "text-primary-text" : "text-foreground-muted",
                  )}
                >
                  {primaryOnline ? gt("Online") : gt("Offline")}
                </Text>
              </View>
            </View>

            <View className="flex-row flex-wrap gap-2">
              {primaryOnline ? (
                <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={() => void handleConnectPrimary()}
                  className="flex-1 items-center justify-center rounded-[14px] bg-primary px-3.5 py-2.5 active:opacity-80 disabled:opacity-50"
                >
                  <Text className="text-sm font-t3-bold text-white">
                    <T>Connect Primary PC</T>
                  </Text>
                </Pressable>
              ) : null}
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                onPress={() => void openCloudHubPortal(session.hubUrl)}
                className="flex-1 items-center justify-center rounded-[14px] bg-subtle px-3.5 py-2.5 active:opacity-80 disabled:opacity-50"
              >
                <Text className="text-sm font-t3-semibold text-foreground">
                  <T>Open Cloud Portal</T>
                </Text>
              </Pressable>
            </View>

            {topProjects.length > 0 ? (
              <View className="gap-1.5 border-t border-border-subtle pt-2.5">
                <Text className="text-xs font-t3-semibold text-foreground-muted">
                  <T>Account & GitHub Projects</T>
                </Text>
                {topProjects.map((project) => (
                  <Pressable
                    key={project.id}
                    accessibilityRole="button"
                    onPress={() => void openCloudHubPortal(session.hubUrl)}
                    className="flex-row items-center justify-between gap-2 rounded-[10px] bg-subtle/60 px-3 py-2 active:opacity-75"
                  >
                    <Text
                      className="min-w-0 flex-1 text-xs font-t3-medium text-foreground"
                      numberOfLines={1}
                    >
                      {project.githubFullName ?? project.name}
                    </Text>
                    <Text className="text-[11px] text-foreground-muted">
                      {project.hasHostSync ? gt("PC + GitHub") : project.defaultBranch}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
          </View>
        )}

        {statusError ? (
          <Text className="mt-2.5 text-xs text-danger-foreground">{statusError}</Text>
        ) : null}
      </View>
    </View>
  );
}
