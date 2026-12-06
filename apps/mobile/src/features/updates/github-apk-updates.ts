import * as Application from "expo-application";
import Constants from "expo-constants";
import { msg } from "gt-react-native";
import { AppState, Platform } from "react-native";

import { m } from "../../i18n/messages";
import { tryOpenExternalUrl } from "../../lib/openExternalUrl";

export const GITHUB_RELEASES_LATEST_URL =
  "https://api.github.com/repos/jagwey/lunax-releases/releases/latest";
export const GITHUB_RELEASES_PAGE_URL = "https://github.com/jagwey/lunax-releases/releases/latest";

const ANDROID_APK_ASSET_PATTERN = /^Lunax-.*-android\.apk$/i;
const STABLE_SEMVER_TAG_PATTERN = /^v?(\d+)\.(\d+)\.(\d+)$/;
const INSTALLED_SEMVER_PATTERN = /^v?(\d+)\.(\d+)\.(\d+)(?:$|[+-])/;
const FETCH_TIMEOUT_MS = 10_000;
const FOREGROUND_RECHECK_AFTER_MS = 15 * 60 * 1000;

export type GitHubApkUpdateState = "idle" | "checking" | "ready" | "current";

export type GitHubApkReleaseMatch =
  | {
      readonly upToDate: false;
      readonly version: string;
      readonly tagName: string;
      readonly downloadUrl: string;
      readonly releaseUrl: string;
    }
  | {
      readonly upToDate: true;
      readonly version: string;
      readonly tagName: string;
    };

export interface GitHubApkUpdateCheckOptions {
  readonly manual?: boolean;
  readonly currentVersion?: string;
  readonly fetchImpl?: typeof fetch;
  readonly openUrl?: (url: string) => Promise<boolean>;
  readonly confirmDownload?: (
    match: Extract<GitHubApkReleaseMatch, { readonly upToDate: false }>,
  ) => Promise<boolean>;
  readonly onStateChange?: (state: GitHubApkUpdateState) => void;
  readonly onFailure?: (message: string) => void;
  readonly platformOs?: string;
  readonly isDev?: boolean;
  readonly dismissedTagNames?: Set<string>;
}

const sessionDismissedTags = new Set<string>();
let activeCheckPromise: Promise<void> | undefined;

export function resolveInstalledMobileVersion(): string {
  const nativeVersion = Application.nativeApplicationVersion?.trim();
  if (nativeVersion) return nativeVersion;
  const expoVersion = Constants.expoConfig?.version?.trim();
  if (expoVersion) return expoVersion;
  return "0.0.0";
}

function parseSemverParts(
  rawVersion: string,
  pattern: RegExp,
): readonly [number, number, number] | null {
  const match = pattern.exec(rawVersion.trim());
  if (!match) return null;
  const major = Number.parseInt(match[1]!, 10);
  const minor = Number.parseInt(match[2]!, 10);
  const patch = Number.parseInt(match[3]!, 10);
  if (!Number.isFinite(major) || !Number.isFinite(minor) || !Number.isFinite(patch)) {
    return null;
  }
  return [major, minor, patch];
}

export function compareReleaseSemver(a: string, b: string): number {
  const partsA = parseSemverParts(a, INSTALLED_SEMVER_PATTERN);
  const partsB = parseSemverParts(b, INSTALLED_SEMVER_PATTERN);
  if (!partsA || !partsB) return 0;
  for (let index = 0; index < 3; index += 1) {
    const delta = partsA[index]! - partsB[index]!;
    if (delta !== 0) return delta < 0 ? -1 : 1;
  }
  return 0;
}

export function isNewerReleaseVersion(currentVersion: string, latestTag: string): boolean {
  const current = parseSemverParts(currentVersion, INSTALLED_SEMVER_PATTERN);
  const latest = parseSemverParts(latestTag, STABLE_SEMVER_TAG_PATTERN);
  if (!current || !latest) return false;
  for (let index = 0; index < 3; index += 1) {
    if (latest[index]! > current[index]!) return true;
    if (latest[index]! < current[index]!) return false;
  }
  return false;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSafeHttpsUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function parseLatestAndroidApkRelease(
  payload: unknown,
  currentVersion: string,
): GitHubApkReleaseMatch | null {
  if (!isRecord(payload)) return null;
  if (payload.draft === true || payload.prerelease === true) return null;

  const rawTag = payload.tag_name;
  if (typeof rawTag !== "string") return null;
  const tagName = rawTag.trim();
  const parsedTag = parseSemverParts(tagName, STABLE_SEMVER_TAG_PATTERN);
  if (!parsedTag) return null;

  const version = tagName.replace(/^v/, "");
  if (!isNewerReleaseVersion(currentVersion, tagName)) {
    return { upToDate: true, version, tagName };
  }

  const releaseUrl = isSafeHttpsUrl(payload.html_url) ? payload.html_url : GITHUB_RELEASES_PAGE_URL;
  const assets = Array.isArray(payload.assets) ? payload.assets : [];

  let namedApkUrl: string | undefined;
  let fallbackApkUrl: string | undefined;
  for (const asset of assets) {
    if (!isRecord(asset)) continue;
    const name = typeof asset.name === "string" ? asset.name.trim() : "";
    const url = asset.browser_download_url;
    if (!isSafeHttpsUrl(url)) continue;
    if (ANDROID_APK_ASSET_PATTERN.test(name)) {
      namedApkUrl = url;
      break;
    }
    if (!fallbackApkUrl && name.toLowerCase().endsWith(".apk")) {
      fallbackApkUrl = url;
    }
  }

  return {
    upToDate: false,
    version,
    tagName,
    downloadUrl: namedApkUrl ?? fallbackApkUrl ?? releaseUrl,
    releaseUrl,
  };
}

export function isGitHubApkUpdateCheckAvailable(options?: {
  readonly allowDev?: boolean;
  readonly platformOs?: string;
  readonly isDev?: boolean;
}): boolean {
  const platformOs = options?.platformOs ?? Platform.OS;
  if (platformOs !== "android") return false;
  if (options?.allowDev) return true;
  const isDev = options?.isDev ?? (typeof __DEV__ !== "undefined" && __DEV__);
  return !isDev;
}

async function defaultConfirmDownload(
  match: Extract<GitHubApkReleaseMatch, { readonly upToDate: false }>,
): Promise<boolean> {
  const Dialog = await import("../../components/ui/Dialog");
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (accepted: boolean) => {
      if (settled) return;
      settled = true;
      resolve(accepted);
    };
    Dialog.confirm({
      title: m(msg("Update ready")),
      message: m(msg("Version {version} is available."), { version: match.version }),
      confirmText: m(msg("Download", { $context: "verb" })),
      cancelText: m(msg("Later")),
      onConfirm: () => finish(true),
      onCancel: () => finish(false),
    });
  });
}

async function defaultOpenDownloadUrl(url: string): Promise<boolean> {
  return tryOpenExternalUrl(url, "external-link");
}

async function executeGitHubApkUpdateCheck(options: GitHubApkUpdateCheckOptions): Promise<void> {
  const manual = options.manual === true;
  if (
    !isGitHubApkUpdateCheckAvailable({
      allowDev: manual,
      platformOs: options.platformOs,
      isDev: options.isDev,
    })
  ) {
    return;
  }

  const setState = options.onStateChange ?? (() => {});
  const fetchImpl = options.fetchImpl ?? fetch;
  const currentVersion = options.currentVersion ?? resolveInstalledMobileVersion();
  const confirmDownload = options.confirmDownload ?? defaultConfirmDownload;
  const openUrl = options.openUrl ?? defaultOpenDownloadUrl;
  const dismissedTags = options.dismissedTagNames ?? sessionDismissedTags;

  setState("checking");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  let match: GitHubApkReleaseMatch | null = null;
  try {
    const response = await fetchImpl(GITHUB_RELEASES_LATEST_URL, {
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const payload: unknown = await response.json();
    match = parseLatestAndroidApkRelease(payload, currentVersion);
    if (!match) {
      throw new Error("Invalid release metadata");
    }
  } catch {
    setState("idle");
    options.onFailure?.(m(msg("Could not check for updates.")));
    return;
  } finally {
    clearTimeout(timeout);
  }

  if (match.upToDate) {
    setState("current");
    return;
  }

  setState("ready");
  if (!manual && dismissedTags.has(match.tagName)) {
    return;
  }

  const accepted = await confirmDownload(match);
  if (!accepted) {
    if (!manual) {
      dismissedTags.add(match.tagName);
    }
    return;
  }

  const opened = await openUrl(match.downloadUrl);
  if (!opened) {
    options.onFailure?.(m(msg("Could not check for updates.")));
  }
}

export async function runGitHubApkUpdateCheck(
  options: GitHubApkUpdateCheckOptions = {},
): Promise<void> {
  if (activeCheckPromise) {
    if (!options.manual) {
      await activeCheckPromise;
      return;
    }
    await activeCheckPromise.catch(() => undefined);
  }

  const run = executeGitHubApkUpdateCheck(options);
  activeCheckPromise = run;
  try {
    await run;
  } finally {
    if (activeCheckPromise === run) {
      activeCheckPromise = undefined;
    }
  }
}

function shouldRecheckOnForeground(backgroundedAtMs: number | null, activeAtMs: number): boolean {
  return backgroundedAtMs !== null && activeAtMs - backgroundedAtMs >= FOREGROUND_RECHECK_AFTER_MS;
}

/**
 * Checks GitHub Releases for newer signed Android APKs at startup and when returning
 * from a long background stay on Android production builds.
 */
export function installGitHubApkUpdateChecks(
  options: Pick<GitHubApkUpdateCheckOptions, "platformOs" | "isDev"> = {},
): () => void {
  if (!isGitHubApkUpdateCheckAvailable(options)) return () => undefined;

  void runGitHubApkUpdateCheck({ manual: false, ...options });
  let backgroundedAtMs: number | null = null;
  const subscription = AppState.addEventListener("change", (state) => {
    if (state === "background") {
      backgroundedAtMs = Date.now();
      return;
    }
    if (state !== "active") return;
    const shouldCheck = shouldRecheckOnForeground(backgroundedAtMs, Date.now());
    backgroundedAtMs = null;
    if (shouldCheck) {
      void runGitHubApkUpdateCheck({ manual: false, ...options });
    }
  });
  return () => subscription.remove();
}
