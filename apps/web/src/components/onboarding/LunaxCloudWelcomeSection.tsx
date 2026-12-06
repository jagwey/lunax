import type { EnvironmentId } from "@t3tools/contracts";
import {
  DEFAULT_LUNAX_HUB_URL,
  type LunaxCloudHubStatusSnapshot,
} from "@t3tools/shared/lunaxCloudHub";
import { T, useGT, Var } from "gt-react";
import { CheckIcon, CloudIcon, CopyIcon, QrCodeIcon, SmartphoneIcon } from "lucide-react";
import { useEffect, useState } from "react";

import {
  createLunaxCloudPairingLink,
  fetchLunaxCloudStatus,
  type LunaxCloudPairingTicket,
  openLunaxExternalUrl,
  setLunaxCloudTunnelEnabled,
  startLunaxGithubOAuth,
} from "../../lib/lunaxCloud";
import { useEnvironmentHttpBaseUrl } from "../../state/environments";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { QRCodeSvg } from "../ui/qr-code";

interface LunaxCloudWelcomeSectionProps {
  readonly environmentId: EnvironmentId;
  readonly initialCloud?: LunaxCloudHubStatusSnapshot | null;
  readonly initialPairing?: LunaxCloudPairingTicket | null;
}

const TUNNEL_POLL_ATTEMPTS = 15;
const TUNNEL_POLL_INTERVAL_MS = 1000;
const OAUTH_POLL_INTERVAL_MS = 2000;
const OAUTH_POLL_MAX_MS = 120_000;

export function LunaxCloudWelcomeSection({
  environmentId,
  initialCloud,
  initialPairing,
}: LunaxCloudWelcomeSectionProps) {
  const gt = useGT();
  const httpBaseUrl = useEnvironmentHttpBaseUrl(environmentId);
  const [cloud, setCloud] = useState<LunaxCloudHubStatusSnapshot | null>(
    () => initialCloud ?? null,
  );
  const [pairing, setPairing] = useState<LunaxCloudPairingTicket | null>(
    () => initialPairing ?? null,
  );
  const [busyAction, setBusyAction] = useState<"github" | "phone" | null>(null);
  const [waitingForOAuth, setWaitingForOAuth] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads initial Lunax Cloud Hub and tunnel status from the local server
  useEffect(() => {
    if (initialCloud !== undefined || httpBaseUrl === null) return;
    const controller = new AbortController();
    void fetchLunaxCloudStatus(httpBaseUrl, controller.signal).then((status) => {
      if (!controller.signal.aborted && status) {
        setCloud(status);
      }
    });
    return () => controller.abort();
  }, [httpBaseUrl, initialCloud]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls Lunax Cloud Hub status after launching browser GitHub OAuth until linked
  useEffect(() => {
    if (!waitingForOAuth || httpBaseUrl === null) return;
    const startedAt = Date.now();
    let cancelled = false;

    const refresh = () => {
      if (cancelled) return;
      if (Date.now() - startedAt > OAUTH_POLL_MAX_MS) {
        setWaitingForOAuth(false);
        return;
      }
      void fetchLunaxCloudStatus(httpBaseUrl).then((status) => {
        if (cancelled || !status) return;
        setCloud(status);
        if (status.linked) {
          setWaitingForOAuth(false);
        }
      });
    };

    const intervalId = window.setInterval(refresh, OAUTH_POLL_INTERVAL_MS);
    window.addEventListener("focus", refresh);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      window.removeEventListener("focus", refresh);
    };
  }, [httpBaseUrl, waitingForOAuth]);

  const handleGithubSignIn = async () => {
    setBusyAction("github");
    setError(null);
    const run = async () => {
      const result = await startLunaxGithubOAuth(
        httpBaseUrl,
        cloud?.hubUrl ?? DEFAULT_LUNAX_HUB_URL,
        gt("Could not start GitHub sign-in."),
      );
      if (!result.ok) {
        setError(result.error);
        return;
      }
      if (result.data) {
        const opened = await openLunaxExternalUrl(result.data);
        if (opened) {
          setWaitingForOAuth(true);
        } else {
          setError(gt("Could not start GitHub sign-in."));
        }
      }
    };
    await run().finally(() => {
      setBusyAction(null);
    });
  };

  const handleConnectPhone = async () => {
    setBusyAction("phone");
    setError(null);
    const run = async () => {
      let currentCloud = cloud;
      if (!currentCloud?.tunnelUrl) {
        const tunnelResult = await setLunaxCloudTunnelEnabled(
          httpBaseUrl,
          true,
          gt("Could not start the Cloudflare HTTPS tunnel."),
        );
        if (!tunnelResult.ok) {
          setError(tunnelResult.error);
          return;
        }
        currentCloud = tunnelResult.data;
        if (currentCloud) setCloud(currentCloud);

        for (let attempt = 0; attempt < TUNNEL_POLL_ATTEMPTS; attempt += 1) {
          if (currentCloud?.tunnelUrl) break;
          if (currentCloud?.tunnelState === "error") break;
          await new Promise((resolve) => window.setTimeout(resolve, TUNNEL_POLL_INTERVAL_MS));
          const refreshed = await fetchLunaxCloudStatus(httpBaseUrl);
          if (refreshed) {
            currentCloud = refreshed;
            setCloud(refreshed);
          }
        }
      }

      if (!currentCloud?.tunnelUrl) {
        setError(currentCloud?.error ?? gt("Tunnel URL is still starting. Please try again."));
        return;
      }

      const pairingResult = await createLunaxCloudPairingLink(
        httpBaseUrl,
        gt("Could not generate a phone pairing QR code."),
      );
      if (!pairingResult.ok) {
        setError(pairingResult.error);
        return;
      }
      if (!pairingResult.data) {
        setError(gt("Could not generate a phone pairing QR code."));
        return;
      }
      setPairing(pairingResult.data);
      setCopied(false);
    };
    await run().finally(() => {
      setBusyAction(null);
    });
  };

  const handleCopyPairingLink = async () => {
    if (!pairing || typeof navigator === "undefined" || !navigator.clipboard) return;
    await navigator.clipboard.writeText(pairing.directWebUrl).catch(() => {});
    setCopied(true);
  };

  const isLinked = cloud?.linked === true && Boolean(cloud.githubLogin);

  return (
    <section className="grid gap-x-10 border-b border-border/60 py-4 sm:grid-cols-[6rem_minmax(0,1fr)]">
      <h2 className="pt-2.5 text-sm leading-5 text-muted-foreground">
        <T>Remote &amp; Cloud</T>
      </h2>
      <div className="min-w-0 divide-y divide-border/40">
        <div className="flex min-h-10 items-center justify-between gap-4 py-1.5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex size-5 shrink-0 items-center justify-center text-muted-foreground">
              <CloudIcon className="size-4" aria-hidden />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-foreground">
                  <T>GitHub Cloud Sign-in</T>
                </span>
                {isLinked ? (
                  <Badge variant="success" size="sm">
                    <T>Primary PC</T>
                  </Badge>
                ) : null}
              </div>
              <p className="truncate text-xs text-muted-foreground">
                {isLinked ? (
                  <T>
                    Signed in as <Var>@{cloud?.githubLogin}</Var> on Lunax Hub.
                  </T>
                ) : waitingForOAuth ? (
                  <T>Waiting for GitHub authorization in your browser…</T>
                ) : (
                  <T>Sign in with GitHub to sync projects and unlock remote access.</T>
                )}
              </p>
            </div>
          </div>
          {isLinked ? (
            <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-success-foreground">
              <CheckIcon className="size-3.5" aria-hidden />
              <T>Connected</T>
            </span>
          ) : (
            <Button
              size="xs"
              variant="outline"
              disabled={busyAction !== null}
              onClick={() => void handleGithubSignIn()}
            >
              {busyAction === "github" ? <T>Opening…</T> : <T>Sign in with GitHub</T>}
            </Button>
          )}
        </div>

        <div className="flex flex-col gap-3 py-1.5">
          <div className="flex min-h-10 items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex size-5 shrink-0 items-center justify-center text-muted-foreground">
                <SmartphoneIcon className="size-4" aria-hidden />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-foreground">
                    <T>Connect Phone (QR)</T>
                  </span>
                  {cloud?.tunnelUrl ? (
                    <Badge variant="success" size="sm">
                      <T>HTTPS Active</T>
                    </Badge>
                  ) : null}
                </div>
                <p className="truncate text-xs text-muted-foreground">
                  {cloud?.tunnelUrl ? (
                    <span className="font-mono">{cloud.tunnelUrl}</span>
                  ) : cloud?.tunnelState === "starting" ? (
                    <T>Starting Cloudflare HTTPS tunnel…</T>
                  ) : cloud?.cloudflaredAvailable === false ? (
                    <T>cloudflared is not installed on this PC.</T>
                  ) : (
                    <T>Start an encrypted tunnel and create a QR code for the mobile app.</T>
                  )}
                </p>
              </div>
            </div>
            <Button
              size="xs"
              variant="outline"
              disabled={busyAction !== null || cloud?.cloudflaredAvailable === false}
              onClick={() => void handleConnectPhone()}
            >
              <QrCodeIcon className="size-3.5" aria-hidden />
              {busyAction === "phone" ? (
                <T>Starting…</T>
              ) : pairing ? (
                <T>Refresh QR</T>
              ) : (
                <T>Connect phone</T>
              )}
            </Button>
          </div>

          {pairing ? (
            <div className="flex flex-wrap items-center gap-4 rounded-xl border border-primary/30 bg-primary/5 p-3.5">
              <div className="shrink-0 rounded-lg bg-white p-2 shadow-sm">
                <QRCodeSvg
                  value={pairing.pairingAppLink}
                  size={132}
                  marginSize={1}
                  title={gt("Phone pairing QR code")}
                />
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-foreground">
                    <T>Scan with the Lunax mobile app</T>
                  </span>
                  <Badge variant="outline" size="sm">
                    {pairing.code}
                  </Badge>
                </div>
                <code className="truncate font-mono text-2xs text-muted-foreground">
                  {pairing.directWebUrl}
                </code>
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="xs" variant="outline" onClick={() => void handleCopyPairingLink()}>
                    <CopyIcon className="size-3" aria-hidden />
                    {copied ? <T>Copied</T> : <T>Copy link</T>}
                  </Button>
                  <Button size="xs" variant="ghost" onClick={() => setPairing(null)}>
                    <T>Hide</T>
                  </Button>
                </div>
              </div>
            </div>
          ) : null}

          {error ? <p className="text-xs text-destructive-foreground">{error}</p> : null}
        </div>
      </div>
    </section>
  );
}
