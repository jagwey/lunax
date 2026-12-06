import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import * as DesktopEnvironment from "../app/DesktopEnvironment.ts";
import { activeWindow, type ActiveWindow } from "../snapShot/ActiveWindow.ts";

const SCREEN_CONTEXT_SOFT_TIMEOUT_MS = 120;

const PRIVACY_REDACTED_PATTERNS = [
  "1password",
  "bitwarden",
  "keepass",
  "credentialuibroker",
] as const;

export interface ForegroundWindowSummary {
  readonly title: string | null;
  readonly appName: string | null;
  readonly pid: number | null;
  readonly processPath: string | null;
  readonly blockedByPrivacy: boolean;
}

export class DesktopScreenContextService extends Context.Service<
  DesktopScreenContextService,
  {
    readonly captureForegroundSummary: Effect.Effect<ForegroundWindowSummary | null>;
  }
>()("@t3tools/desktop/context/DesktopScreenContextService") {}

function isPrivacySensitiveWindow(candidate: {
  readonly title: string | null;
  readonly appName: string | null;
  readonly processPath: string | null;
}): boolean {
  const haystack = [candidate.appName, candidate.processPath, candidate.title]
    .filter((value): value is string => typeof value === "string" && value.length > 0)
    .join(" ")
    .toLowerCase();
  if (haystack.length === 0) return false;
  return PRIVACY_REDACTED_PATTERNS.some((pattern) => haystack.includes(pattern));
}

function sanitizeActiveWindow(window: ActiveWindow | undefined): ForegroundWindowSummary | null {
  if (!window) return null;
  const rawTitle = window.title.trim();
  const rawAppName = window.owner.name.trim();
  const rawProcessPath = window.owner.path.trim();
  const title = rawTitle.length > 0 ? rawTitle : null;
  const appName = rawAppName.length > 0 ? rawAppName : null;
  const processPath = rawProcessPath.length > 0 ? rawProcessPath : null;
  const pid =
    Number.isFinite(window.owner.processId) && window.owner.processId > 0
      ? window.owner.processId
      : null;

  if (isPrivacySensitiveWindow({ title, appName, processPath })) {
    return {
      title: null,
      appName: null,
      pid: null,
      processPath: null,
      blockedByPrivacy: true,
    };
  }

  if (title === null && appName === null && processPath === null) {
    return null;
  }

  return {
    title,
    appName,
    pid,
    processPath,
    blockedByPrivacy: false,
  };
}

export interface MakeDesktopScreenContextServiceOptions {
  readonly lookupActiveWindow?: (platform: NodeJS.Platform) => Promise<ActiveWindow | undefined>;
  readonly timeoutMs?: number;
  readonly platform?: NodeJS.Platform;
}

export const make = Effect.fn("desktop.screenContext.make")(function* (
  options: MakeDesktopScreenContextServiceOptions = {},
) {
  const envOption = yield* Effect.serviceOption(DesktopEnvironment.DesktopEnvironment);
  const platform: NodeJS.Platform =
    options.platform ??
    Option.match(envOption, {
      onNone: () => "win32" as const,
      onSome: (env) => env.platform,
    });
  const lookupActiveWindow = options.lookupActiveWindow ?? activeWindow;
  const timeoutMs = options.timeoutMs ?? SCREEN_CONTEXT_SOFT_TIMEOUT_MS;

  const captureForegroundSummary: Effect.Effect<ForegroundWindowSummary | null> = Effect.tryPromise(
    {
      try: () => lookupActiveWindow(platform),
      catch: () => "lookup_failed" as const,
    },
  ).pipe(
    Effect.orElseSucceed((): ActiveWindow | undefined => undefined),
    Effect.timeoutOption(Duration.millis(timeoutMs)),
    Effect.map((timed) =>
      Option.match(timed, {
        onNone: () => null,
        onSome: (captured) => sanitizeActiveWindow(captured),
      }),
    ),
    Effect.withSpan("desktop.screenContext.captureForegroundSummary"),
  );

  return DesktopScreenContextService.of({
    captureForegroundSummary,
  });
});

/** @public */
export const layer = Layer.effect(DesktopScreenContextService, make());
