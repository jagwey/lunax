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
  const [scannerLocked, setScannerLocked] = useState(false);
  // A good scan parks the camera so it can't re-read the code over later edits.
  const [scanComplete, setScanComplete] = useState(false);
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

    try {
      const pairingUrl = extractPairingUrlFromQrPayload(data);
      const { host, code } = parsePairingUrl(pairingUrl);
      setHostInput(host);
      setCodeInput(code);
      onChangeConnectionPairingUrl(pairingUrl);
      setScanComplete(true);
      setScannerLocked(false);
    } catch (error) {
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
    }
  };

  const handleSubmit = async () => {
    const pairingUrl = buildPairingUrl(hostInput, codeInput);
    setOwnAttempt(true);
    setSubmitError(null);
    setIsSubmitting(true);
    onChangeConnectionPairingUrl(pairingUrl);
    const outcome = await onConnectPress(pairingUrl, routeFor);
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
          <PairingScanCard
            cameraActive={cameraPermission?.granted === true && screenFocused && !scanComplete}
            onScan={handleQrScan}
            onScanPress={() => {
              void handleScanPress();
            }}
          />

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

const SCAN_CARD_HEIGHT = 250;
const SCAN_RETICLE_SIZE = 150;
const SCAN_RETICLE_TOP = 36;
const SCAN_RETICLE_RADIUS = 28;

function PairingScanCard(props: {
  readonly cameraActive: boolean;
  readonly onScan: (result: { readonly data: string }) => void;
  readonly onScanPress: () => void;
}) {
  const gt = useGT();
  const light = useAppearancePreferences().themeAppearance === "light";
  return (
    <Pressable
      accessibilityRole={props.cameraActive ? undefined : "button"}
      accessibilityLabel={props.cameraActive ? undefined : gt("Scan QR code")}
      disabled={props.cameraActive}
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
          {props.cameraActive ? null : (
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
                <T>Tap to scan</T>
              </Text>
            </>
          )}
        </View>
        <Text className={cn("text-center text-sm", light ? "text-black/70" : "text-white/80")}>
          {gt("Scan the code from {command} or desktop Connections settings", {
            command: "lunax pair",
          })}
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
