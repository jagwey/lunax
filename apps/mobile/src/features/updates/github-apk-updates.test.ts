import { describe, expect, it, vi } from "vite-plus/test";

vi.mock("expo-application", () => ({
  nativeApplicationVersion: "4.5.0",
}));

vi.mock("expo-constants", () => ({
  default: {
    expoConfig: {
      version: "4.5.0",
    },
  },
}));

vi.mock("react-native", () => ({
  Platform: {
    OS: "android",
  },
  AppState: {
    currentState: "active",
    addEventListener: vi.fn(() => ({ remove: vi.fn() })),
  },
  Linking: {
    openURL: vi.fn(async () => true),
  },
}));

import {
  compareReleaseSemver,
  installGitHubApkUpdateChecks,
  isGitHubApkUpdateCheckAvailable,
  isNewerReleaseVersion,
  parseLatestAndroidApkRelease,
  runGitHubApkUpdateCheck,
  type GitHubApkUpdateState,
} from "./github-apk-updates";

describe("github-apk-updates semver and payload parsing", () => {
  it("compares release semver tags accurately", () => {
    expect(compareReleaseSemver("4.4.0", "v4.5.0")).toBe(-1);
    expect(compareReleaseSemver("v4.5.0", "4.5.0")).toBe(0);
    expect(compareReleaseSemver("4.6.0", "v4.5.9")).toBe(1);
    expect(isNewerReleaseVersion("4.4.0", "v4.5.0")).toBe(true);
    expect(isNewerReleaseVersion("4.5.0", "v4.5.0")).toBe(false);
    expect(isNewerReleaseVersion("4.5.1", "v4.5.0")).toBe(false);
  });

  it("skips drafts, prereleases, and non-semver tags", () => {
    expect(
      parseLatestAndroidApkRelease({ draft: true, prerelease: false, tag_name: "v4.6.0" }, "4.5.0"),
    ).toBeNull();
    expect(
      parseLatestAndroidApkRelease({ draft: false, prerelease: true, tag_name: "v4.6.0" }, "4.5.0"),
    ).toBeNull();
    expect(
      parseLatestAndroidApkRelease(
        { draft: false, prerelease: false, tag_name: "nightly-20261201" },
        "4.5.0",
      ),
    ).toBeNull();
  });

  it("prefers the Lunax-*-android.apk asset URL when a newer release exists", () => {
    const match = parseLatestAndroidApkRelease(
      {
        tag_name: "v4.6.0",
        html_url: "https://github.com/jagwey/lunax-releases/releases/tag/v4.6.0",
        assets: [
          {
            name: "Lunax-Setup-4.6.0-x64.exe",
            browser_download_url:
              "https://github.com/jagwey/lunax-releases/releases/download/v4.6.0/Lunax-Setup-4.6.0-x64.exe",
          },
          {
            name: "other-debug.apk",
            browser_download_url:
              "https://github.com/jagwey/lunax-releases/releases/download/v4.6.0/other-debug.apk",
          },
          {
            name: "Lunax-4.6.0-android.apk",
            browser_download_url:
              "https://github.com/jagwey/lunax-releases/releases/download/v4.6.0/Lunax-4.6.0-android.apk",
          },
        ],
      },
      "4.5.0",
    );

    expect(match).toEqual({
      upToDate: false,
      version: "4.6.0",
      tagName: "v4.6.0",
      downloadUrl:
        "https://github.com/jagwey/lunax-releases/releases/download/v4.6.0/Lunax-4.6.0-android.apk",
      releaseUrl: "https://github.com/jagwey/lunax-releases/releases/tag/v4.6.0",
    });
  });

  it("reports upToDate when installed version matches latest release", () => {
    const match = parseLatestAndroidApkRelease(
      {
        tag_name: "v4.5.0",
        html_url: "https://github.com/jagwey/lunax-releases/releases/tag/v4.5.0",
        assets: [],
      },
      "4.5.0",
    );

    expect(match).toEqual({
      upToDate: true,
      version: "4.5.0",
      tagName: "v4.5.0",
    });
  });
});

describe("runGitHubApkUpdateCheck", () => {
  it("opens the APK download URL after user confirmation", async () => {
    const states: GitHubApkUpdateState[] = [];
    const openUrl = vi.fn(async () => true);
    const confirmDownload = vi.fn(async () => true);
    const fetchImpl = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            tag_name: "v4.6.0",
            html_url: "https://github.com/jagwey/lunax-releases/releases/tag/v4.6.0",
            assets: [
              {
                name: "Lunax-4.6.0-android.apk",
                browser_download_url:
                  "https://github.com/jagwey/lunax-releases/releases/download/v4.6.0/Lunax-4.6.0-android.apk",
              },
            ],
          }),
          { status: 200 },
        ),
    ) as unknown as typeof fetch;

    await runGitHubApkUpdateCheck({
      manual: true,
      currentVersion: "4.5.0",
      platformOs: "android",
      isDev: false,
      fetchImpl,
      confirmDownload,
      openUrl,
      onStateChange: (state) => states.push(state),
    });

    expect(states).toEqual(["checking", "ready"]);
    expect(confirmDownload).toHaveBeenCalledOnce();
    expect(openUrl).toHaveBeenCalledWith(
      "https://github.com/jagwey/lunax-releases/releases/download/v4.6.0/Lunax-4.6.0-android.apk",
    );
  });

  it("remembers dismissal for automatic checks but still prompts when manual", async () => {
    const dismissed = new Set<string>();
    const confirmDownload = vi.fn(async () => false);
    const fetchImpl = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            tag_name: "v4.6.0",
            html_url: "https://github.com/jagwey/lunax-releases/releases/tag/v4.6.0",
            assets: [],
          }),
          { status: 200 },
        ),
    ) as unknown as typeof fetch;

    await runGitHubApkUpdateCheck({
      manual: false,
      currentVersion: "4.5.0",
      platformOs: "android",
      isDev: false,
      dismissedTagNames: dismissed,
      fetchImpl,
      confirmDownload,
    });
    await runGitHubApkUpdateCheck({
      manual: false,
      currentVersion: "4.5.0",
      platformOs: "android",
      isDev: false,
      dismissedTagNames: dismissed,
      fetchImpl,
      confirmDownload,
    });
    expect(confirmDownload).toHaveBeenCalledTimes(1);

    await runGitHubApkUpdateCheck({
      manual: true,
      currentVersion: "4.5.0",
      platformOs: "android",
      isDev: false,
      dismissedTagNames: dismissed,
      fetchImpl,
      confirmDownload,
    });
    expect(confirmDownload).toHaveBeenCalledTimes(2);
  });

  it("only enables background installer checks on non-dev Android builds", () => {
    expect(isGitHubApkUpdateCheckAvailable({ platformOs: "ios", isDev: false })).toBe(false);
    expect(isGitHubApkUpdateCheckAvailable({ platformOs: "android", isDev: true })).toBe(false);
    expect(isGitHubApkUpdateCheckAvailable({ platformOs: "android", isDev: false })).toBe(true);
    expect(
      isGitHubApkUpdateCheckAvailable({ platformOs: "android", isDev: true, allowDev: true }),
    ).toBe(true);

    const dispose = installGitHubApkUpdateChecks({ platformOs: "ios", isDev: false });
    expect(() => dispose()).not.toThrow();
  });
});
