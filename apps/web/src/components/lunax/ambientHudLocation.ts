export function isAmbientHudLocation(search?: string): boolean {
  const effectiveSearch = search ?? (typeof window !== "undefined" ? window.location.search : "");
  if (!effectiveSearch) return false;
  try {
    return new URLSearchParams(effectiveSearch).get("lunaxHud") === "1";
  } catch {
    return effectiveSearch.includes("lunaxHud=1");
  }
}
