import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, Var } from "gt-react";
import {
  AppWindowIcon,
  CheckIcon,
  ExternalLinkIcon,
  SendIcon,
  ShieldAlertIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useEffectEvent, useState, type FormEvent } from "react";

import { useNewThreadHandler } from "../../hooks/useHandleNewThread";
import { useScratchProject } from "../../hooks/useScratchProject";
import { useProjects, useVisibleThreadShells } from "../../state/entities";
import { useEnvironmentHttpBaseUrl, usePrimaryEnvironmentId } from "../../state/environments";
import { sortScopedProjectsForSidebar } from "../Sidebar.logic";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import {
  lunaxFetch,
  LunaxVoiceHud,
  type LunaxForegroundWindowContext,
  type LunaxVoiceBridgeGlobal,
  type LunaxVoiceLoopStatus,
  type LunaxVoiceWakeBridgePayload,
} from "./LunaxVoiceHud";

export interface PendingSpotlightApproval {
  readonly id: string;
  readonly source: "routine" | "os-mcp";
  readonly label: string;
  readonly summary: string;
}

export function isAmbientHudLocation(search?: string): boolean {
  const effectiveSearch = search ?? (typeof window !== "undefined" ? window.location.search : "");
  if (!effectiveSearch) return false;
  try {
    return new URLSearchParams(effectiveSearch).get("lunaxHud") === "1";
  } catch {
    return effectiveSearch.includes("lunaxHud=1");
  }
}

export function formatForegroundAppSummary(
  context: LunaxForegroundWindowContext | null,
): string | null {
  if (!context || context.blockedByPrivacy) return null;
  const app = context.appName?.trim() || "";
  const title = context.title?.trim() || "";
  if (!app && !title) return null;
  const compactTitle = title.length > 42 ? `${title.slice(0, 41)}…` : title;
  if (app && compactTitle) {
    return `${app} · ${compactTitle}`;
  }
  return app || compactTitle;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function parseApprovalsArray(
  raw: unknown,
  source: "routine" | "os-mcp",
): PendingSpotlightApproval[] {
  const obj = asRecord(raw);
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray(obj?.approvals)
      ? obj.approvals
      : Array.isArray(obj?.pending)
        ? obj.pending
        : [];
  const items: PendingSpotlightApproval[] = [];
  for (const entry of list) {
    const rec = asRecord(entry);
    if (!rec) continue;
    const id = asNonEmptyString(rec.id);
    if (!id) continue;
    const status = asNonEmptyString(rec.status) ?? "pending";
    if (status !== "pending") continue;
    const label =
      asNonEmptyString(rec.tool) ??
      asNonEmptyString(rec.routineName) ??
      asNonEmptyString(rec.routineId) ??
      id;
    const summary =
      asNonEmptyString(rec.summary) ??
      asNonEmptyString(rec.reason) ??
      asNonEmptyString(rec.action) ??
      label;
    items.push({ id, source, label, summary });
  }
  return items;
}

async function fetchSpotlightApprovals(
  baseUrl: string | null,
): Promise<PendingSpotlightApproval[]> {
  const [routineRes, osMcpRes] = await Promise.all([
    lunaxFetch(baseUrl, "/api/lunax/routines/approvals").catch(() => null),
    lunaxFetch(baseUrl, "/api/lunax/os-mcp/approvals").catch(() => null),
  ]);

  let routineItems: PendingSpotlightApproval[] = [];
  if (routineRes?.ok) {
    routineItems = parseApprovalsArray(await routineRes.json().catch(() => null), "routine");
  } else {
    const fallbackRes = await lunaxFetch(baseUrl, "/api/lunax/routines").catch(() => null);
    if (fallbackRes?.ok) {
      routineItems = parseApprovalsArray(await fallbackRes.json().catch(() => null), "routine");
    }
  }

  const osMcpItems = osMcpRes?.ok
    ? parseApprovalsArray(await osMcpRes.json().catch(() => null), "os-mcp")
    : [];

  return [...osMcpItems, ...routineItems];
}

async function decideSpotlightApproval(
  baseUrl: string | null,
  item: PendingSpotlightApproval,
  decision: "approved" | "rejected",
): Promise<boolean> {
  const endpoint =
    item.source === "os-mcp" ? "/api/lunax/os-mcp/approvals" : "/api/lunax/routines/approvals";
  try {
    const response = await lunaxFetch(baseUrl, endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: item.id, decision }),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export interface LunaxAmbientHudProps {
  readonly initialForegroundWindow?: LunaxForegroundWindowContext | null;
  readonly initialApprovals?: readonly PendingSpotlightApproval[];
  readonly initialVoiceStatus?: LunaxVoiceLoopStatus;
  readonly onCommandDispatch?: (command: string) => void;
}

export function LunaxAmbientHud({
  initialForegroundWindow = null,
  initialApprovals,
  initialVoiceStatus,
  onCommandDispatch,
}: LunaxAmbientHudProps = {}) {
  const gt = useGT();
  const navigate = useNavigate();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const httpBaseUrl = useEnvironmentHttpBaseUrl(primaryEnvironmentId);
  const projects = useProjects();
  const threads = useVisibleThreadShells();
  const handleNewThread = useNewThreadHandler();
  const { scratchEnvironmentId, openScratchProject } = useScratchProject();

  const [foregroundWindow, setForegroundWindow] = useState<LunaxForegroundWindowContext | null>(
    initialForegroundWindow,
  );
  const [commandText, setCommandText] = useState("");
  const [dispatching, setDispatching] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [pendingApprovals, setPendingApprovals] = useState<readonly PendingSpotlightApproval[]>(
    () => initialApprovals ?? [],
  );
  const [approvalBusyId, setApprovalBusyId] = useState<string | null>(null);

  const dismissHud = () => {
    const bridge = (window as unknown as { lunaxVoiceBridge?: LunaxVoiceBridgeGlobal })
      .lunaxVoiceBridge;
    if (bridge?.dismissHud) {
      bridge.dismissHud();
      return;
    }
    if (typeof window !== "undefined") {
      window.close();
    }
  };

  const openMainWindow = () => {
    const bridge = (window as unknown as { lunaxVoiceBridge?: LunaxVoiceBridgeGlobal })
      .lunaxVoiceBridge;
    if (bridge?.openMainWindow) {
      bridge.openMainWindow();
      return;
    }
    void navigate({ to: "/lunax" });
  };

  const onEscapeDismiss = useEffectEvent(() => {
    dismissHud();
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- handles Esc shortcut to dismiss the translucent Spotlight HUD cleanly
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onEscapeDismiss();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetches pending routine and OS-MCP approvals for the Spotlight quick-action row
  useEffect(() => {
    if (initialApprovals !== undefined) return;
    let cancelled = false;
    void fetchSpotlightApprovals(httpBaseUrl).then((items) => {
      if (!cancelled) {
        setPendingApprovals(items);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [httpBaseUrl, initialApprovals]);

  const dispatchCommand = async (rawCommand: string) => {
    const trimmed = rawCommand.trim();
    if (trimmed.length === 0 || dispatching) return;

    const appSummary = formatForegroundAppSummary(foregroundWindow);
    const enrichedPrompt = appSummary ? `[Aktif pencere: ${appSummary}]\n${trimmed}` : trimmed;

    if (onCommandDispatch) {
      onCommandDispatch(enrichedPrompt);
      setCommandText("");
      setFeedback(gt("Komut iletildi."));
      return;
    }

    setDispatching(true);
    setFeedback(null);
    const run = async () => {
      const nonArchivedProjects = sortScopedProjectsForSidebar(
        projects.filter((project) => project.archivedAt == null),
        threads,
        "updated_at",
      );
      const targetProject =
        nonArchivedProjects.find((project) => project.isScratch !== true) ??
        nonArchivedProjects[0] ??
        null;

      let targetRef =
        targetProject !== null
          ? scopeProjectRef(targetProject.environmentId, targetProject.id)
          : null;

      if (targetRef === null) {
        const scratchEnvId = scratchEnvironmentId(primaryEnvironmentId);
        if (scratchEnvId !== null) {
          const scratch = await openScratchProject(scratchEnvId);
          if (scratch) {
            targetRef = scopeProjectRef(scratch.environmentId, scratch.id);
          }
        }
      }

      if (targetRef === null) {
        setFeedback(gt("Komutu çalıştırmak için önce ana pencerede bir ortam bağlayın."));
        return;
      }

      await handleNewThread(targetRef, { prompt: enrichedPrompt });
      setCommandText("");
      setFeedback(gt("Komut yeni oturuma gönderildi."));
      openMainWindow();
    };
    await run()
      .catch(() => {
        setFeedback(gt("Komut gönderilirken bir hata oluştu."));
      })
      .finally(() => {
        setDispatching(false);
      });
  };

  const handleCommandSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void dispatchCommand(commandText);
  };

  const handleWakePayload = (payload: LunaxVoiceWakeBridgePayload) => {
    if (payload.foregroundWindow !== undefined) {
      setForegroundWindow(payload.foregroundWindow);
    }
  };

  const handleApprovalAction = async (
    item: PendingSpotlightApproval,
    decision: "approved" | "rejected",
  ) => {
    setApprovalBusyId(item.id);
    const ok = await decideSpotlightApproval(httpBaseUrl, item, decision);
    if (ok) {
      setPendingApprovals((prev) => prev.filter((entry) => entry.id !== item.id));
    }
    setApprovalBusyId(null);
  };

  const appSummary = formatForegroundAppSummary(foregroundWindow);
  const topApproval = pendingApprovals[0] ?? null;

  return (
    <div
      data-lunax-ambient-hud="true"
      className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-background/85 p-2.5 backdrop-blur-xl"
    >
      <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto rounded-2xl border border-primary/30 bg-card/90 p-3 shadow-2xl backdrop-blur-xl">
        <div className="flex items-center justify-between gap-2 [-webkit-app-region:drag]">
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-lg border border-primary/30 bg-background/80">
              <img
                src="/lunax-logo-transparent.png"
                alt="Lunax"
                className="size-4 object-contain"
              />
            </span>
            <span className="truncate text-xs font-semibold text-foreground">
              <T>Lunax Spotlight</T>
            </span>

            {foregroundWindow?.blockedByPrivacy ? (
              <Badge variant="warning" size="sm">
                <ShieldAlertIcon className="size-3" aria-hidden />
                <T>Gizli Pencere Korundu</T>
              </Badge>
            ) : appSummary ? (
              <Badge variant="secondary" size="sm">
                <AppWindowIcon className="size-3" aria-hidden />
                <span className="max-w-52 truncate">{appSummary}</span>
              </Badge>
            ) : (
              <Badge variant="outline" size="sm">
                <T>Bağlam Hazır</T>
              </Badge>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1 [-webkit-app-region:no-drag]">
            <Button size="xs" variant="outline" onClick={openMainWindow}>
              <ExternalLinkIcon aria-hidden />
              <T>Ana Pencerede Aç</T>
            </Button>
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={gt("Spotlight penceresini kapat")}
              onClick={dismissHud}
            >
              <XIcon className="size-3.5" aria-hidden />
            </Button>
          </div>
        </div>

        <form onSubmit={handleCommandSubmit} className="flex items-center gap-2">
          <Input
            aria-label={gt("Hızlı Spotlight komutu")}
            placeholder={gt("Lunax'a komut yazın veya konuşun…")}
            value={commandText}
            onChange={(event) => setCommandText(event.currentTarget.value)}
          />
          <Button type="submit" size="sm" disabled={dispatching || commandText.trim().length === 0}>
            <SendIcon aria-hidden />
            <T>Gönder</T>
          </Button>
        </form>

        {feedback ? (
          <div className="rounded-lg border border-primary/25 bg-primary/5 px-2.5 py-1.5 text-2xs text-foreground">
            {feedback}
          </div>
        ) : null}

        {topApproval ? (
          <div
            data-spotlight-approvals="true"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary/5 px-3 py-2"
          >
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <Badge variant="warning" size="sm">
                <T>
                  Bekleyen Onay (<Var>{pendingApprovals.length}</Var>)
                </T>
              </Badge>
              <span className="truncate text-xs font-medium text-foreground">
                {topApproval.label}
              </span>
              <span className="hidden truncate text-2xs text-muted-foreground sm:inline">
                {topApproval.summary}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                size="xs"
                disabled={approvalBusyId === topApproval.id}
                onClick={() => void handleApprovalAction(topApproval, "approved")}
              >
                <CheckIcon aria-hidden />
                <T>Onayla</T>
              </Button>
              <Button
                size="xs"
                variant="outline"
                disabled={approvalBusyId === topApproval.id}
                onClick={() => void handleApprovalAction(topApproval, "rejected")}
              >
                <XIcon aria-hidden />
                <T>Reddet</T>
              </Button>
            </div>
          </div>
        ) : null}

        <LunaxVoiceHud
          variant="card"
          {...(initialVoiceStatus !== undefined ? { initialStatus: initialVoiceStatus } : {})}
          onWakePayload={handleWakePayload}
          onTranscriptCommitted={(transcript) => void dispatchCommand(transcript)}
        />
      </div>
    </div>
  );
}
