import { nativeLanguageName } from "@t3tools/client-runtime/locales";
import { describe, expect, it } from "vite-plus/test";

import { resolveWebLocaleSelection, SUPPORTED_LOCALES } from "./locales";

describe("resolveWebLocaleSelection", () => {
  it.each([
    ["system", ["en-GB"], "en", undefined],
    ["system", ["zh-TW", "en-GB"], "en", undefined],
    ["system", ["tr-TR", "en-US"], "tr", undefined],
    ["en", ["en-GB"], "en", undefined],
    ["en", ["de-DE"], "en", "en"],
    ["de", ["en-US"], "de", "de"],
    ["tr", ["en-US"], "tr", "tr"],
    ["tr", ["tr-TR"], "tr", "tr"],
  ] as const)("%s with browser languages %j", (language, browserLocales, catalog, formatting) => {
    expect(resolveWebLocaleSelection(language, browserLocales)).toEqual({
      catalogLocale: catalog,
      formattingLocale: formatting,
    });
  });

  it("includes Turkish (Türkçe) in supported locales", () => {
    expect(SUPPORTED_LOCALES).toContain("tr");
    expect(nativeLanguageName("tr")).toBe("Türkçe");
  });
});
