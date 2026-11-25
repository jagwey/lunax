import { describe, expect, it } from "vite-plus/test";

import {
  nativeLanguageName,
  resolveLocale,
  resolveLocaleSelection,
  SYSTEM_LANGUAGE,
} from "./locales.js";

const SUPPORTED = ["en", "de", "es", "fr", "ja", "ko", "pt-BR", "ru", "sv", "tr", "zh"] as const;

describe("client-runtime locales", () => {
  it("returns native language names including Turkish", () => {
    expect(nativeLanguageName("en")).toBe("English");
    expect(nativeLanguageName("tr")).toBe("Türkçe");
    expect(nativeLanguageName("pt-BR")).toBe("Português (Brasil)");
    expect(nativeLanguageName("unknown")).toBe("unknown");
  });

  it("resolves explicit and system Turkish locales", () => {
    expect(resolveLocale("tr", ["en-US"], SUPPORTED, "en")).toBe("tr");
    expect(resolveLocale(SYSTEM_LANGUAGE, ["tr-TR", "en-US"], SUPPORTED, "en")).toBe("tr");
    expect(resolveLocaleSelection(SYSTEM_LANGUAGE, ["tr_TR"], SUPPORTED, "en")).toEqual({
      catalogLocale: "tr",
      formattingLocale: "tr-TR",
    });
  });
});
