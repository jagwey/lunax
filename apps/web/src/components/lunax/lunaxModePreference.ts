import { useSyncExternalStore } from "react";

export const LUNAX_HOME_MODE_STORAGE_KEY = "lunax.home_mode";
const JARVIS_DEFAULT_MIGRATED_KEY = "lunax:jarvis-home-v44-migrated";

export type LunaxHomeMode = "lunax" | "coding";

export const DEFAULT_LUNAX_HOME_MODE: LunaxHomeMode = "lunax";

const HOME_MODE_CHANGE_EVENT = "lunax:home-mode-change";

let fallbackHomeMode: LunaxHomeMode = DEFAULT_LUNAX_HOME_MODE;
const listeners = new Set<() => void>();

function resolveStorage(): Storage | null {
  try {
    if (
      typeof window !== "undefined" &&
      window.localStorage &&
      typeof window.localStorage.getItem === "function" &&
      typeof window.localStorage.setItem === "function"
    ) {
      return window.localStorage;
    }
    if (
      typeof globalThis !== "undefined" &&
      "localStorage" in globalThis &&
      globalThis.localStorage &&
      typeof globalThis.localStorage.getItem === "function" &&
      typeof globalThis.localStorage.setItem === "function"
    ) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function parseLunaxHomeMode(raw: string | null | undefined): LunaxHomeMode {
  if (raw == null) return DEFAULT_LUNAX_HOME_MODE;
  const trimmed = raw.trim();
  if (trimmed === "coding" || trimmed === '"coding"') return "coding";
  if (trimmed === "lunax" || trimmed === '"lunax"') return "lunax";
  return DEFAULT_LUNAX_HOME_MODE;
}

export function getLunaxHomeMode(): LunaxHomeMode {
  const storage = resolveStorage();
  if (storage === null) {
    return fallbackHomeMode;
  }
  try {
    const raw = storage.getItem(LUNAX_HOME_MODE_STORAGE_KEY);
    if (storage.getItem(JARVIS_DEFAULT_MIGRATED_KEY) !== "1") {
      storage.setItem(JARVIS_DEFAULT_MIGRATED_KEY, "1");
      if (raw === null || raw.trim() === "coding" || raw.trim() === '"coding"') {
        storage.setItem(LUNAX_HOME_MODE_STORAGE_KEY, DEFAULT_LUNAX_HOME_MODE);
        return DEFAULT_LUNAX_HOME_MODE;
      }
    }
    if (raw === null) return DEFAULT_LUNAX_HOME_MODE;
    return parseLunaxHomeMode(raw);
  } catch {
    return fallbackHomeMode;
  }
}

function notifyListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function setLunaxHomeMode(mode: LunaxHomeMode): void {
  const normalized: LunaxHomeMode = mode === "lunax" ? "lunax" : "coding";
  fallbackHomeMode = normalized;
  const storage = resolveStorage();
  if (storage !== null) {
    try {
      storage.setItem(JARVIS_DEFAULT_MIGRATED_KEY, "1");
      storage.setItem(LUNAX_HOME_MODE_STORAGE_KEY, normalized);
    } catch {
      // Storage may be unavailable in private browsing or restricted hosts.
    }
  }
  notifyListeners();
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    try {
      window.dispatchEvent(new CustomEvent(HOME_MODE_CHANGE_EVENT, { detail: normalized }));
    } catch {
      // Ignore synthetic event dispatch errors in headless environments.
    }
  }
}

export function subscribeLunaxHomeMode(onChange: () => void): () => void {
  listeners.add(onChange);
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") {
    return () => {
      listeners.delete(onChange);
    };
  }

  const handleStorage = (event: StorageEvent) => {
    if (event.key === LUNAX_HOME_MODE_STORAGE_KEY || event.key === null) {
      onChange();
    }
  };
  const handleCustom = () => {
    onChange();
  };

  window.addEventListener("storage", handleStorage);
  window.addEventListener(HOME_MODE_CHANGE_EVENT, handleCustom);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener(HOME_MODE_CHANGE_EVENT, handleCustom);
  };
}

export function useLunaxHomeMode(): readonly [LunaxHomeMode, (mode: LunaxHomeMode) => void] {
  const mode = useSyncExternalStore(
    subscribeLunaxHomeMode,
    getLunaxHomeMode,
    () => DEFAULT_LUNAX_HOME_MODE,
  );
  return [mode, setLunaxHomeMode] as const;
}
