import { readHostedPairingRequest, readPairingAppLink } from "@t3tools/shared/remote";
import * as Schema from "effect/Schema";
import { msg } from "gt-react-native";

import { m } from "../../i18n/messages";

const EXPLICIT_URL_SCHEME_PATTERN = /^[a-zA-Z][a-zA-Z\d+.-]*:\/\//;

function isLocalHttpHost(host: string): boolean {
  try {
    const hostname = new URL(`http://${host}`).hostname
      .replace(/^\[|\]$/g, "")
      .replace(/\.$/, "")
      .toLowerCase();
    if (hostname.includes(":")) return true;
    if (
      hostname === "localhost" ||
      hostname.endsWith(".localhost") ||
      hostname.endsWith(".local")
    ) {
      return true;
    }

    const octets = hostname.split(".");
    return (
      octets.length === 4 &&
      octets.every((octet) => /^\d{1,3}$/.test(octet) && Number(octet) <= 255)
    );
  } catch {
    return false;
  }
}

export class PairingQrPayloadEmptyError extends Schema.TaggedError<PairingQrPayloadEmptyError>()(
  "PairingQrPayloadEmptyError",
  {},
) {
  override get message(): string {
    return m(msg("Scanned QR code did not contain a pairing URL."));
  }
}

export function normalizeServerAddressUrl(host: string): string {
  const trimmed = host.trim().replace(/\s+/g, "");
  if (!trimmed) return "";

  try {
    const candidate = EXPLICIT_URL_SCHEME_PATTERN.test(trimmed)
      ? trimmed
      : `${isLocalHttpHost(trimmed) ? "http" : "https"}://${trimmed}`;
    return new URL(candidate).toString();
  } catch {
    return trimmed;
  }
}

export function buildPairingUrl(host: string, code: string): string {
  const h = host.trim().replace(/\s+/g, "");
  const c = code.trim().replace(/\s+/g, "");
  if (!h) return "";
  if (!c) return h;

  try {
    const url = new URL(
      EXPLICIT_URL_SCHEME_PATTERN.test(h) ? h : `${isLocalHttpHost(h) ? "http" : "https"}://${h}`,
    );
    url.hash = new URLSearchParams([["token", c]]).toString();
    return url.toString();
  } catch {
    return `${h}#token=${c}`;
  }
}

export function parsePairingUrl(url: string): { host: string; code: string } {
  const trimmed = url.trim();
  if (!trimmed) return { host: "", code: "" };

  const candidate = readPairingAppLink(trimmed) ?? trimmed;
  const hasExplicitScheme = EXPLICIT_URL_SCHEME_PATTERN.test(candidate);
  if (!hasExplicitScheme && !candidate.includes("#") && !candidate.includes("?")) {
    return { host: candidate, code: "" };
  }

  try {
    const parsed = new URL(
      hasExplicitScheme
        ? candidate
        : `${isLocalHttpHost(candidate) ? "http" : "https"}://${candidate}`,
    );
    const hostedPairingRequest = readHostedPairingRequest(parsed);
    if (hostedPairingRequest) {
      return {
        host: hostedPairingRequest.host.replace(/\/$/, ""),
        code: hostedPairingRequest.token,
      };
    }

    const hashParams = new URLSearchParams(parsed.hash.slice(1));
    const hashToken = hashParams.get("token");
    const queryToken = parsed.searchParams.get("token");
    const code = hashToken || queryToken || "";
    if (!hasExplicitScheme && !code) {
      return { host: candidate, code: "" };
    }

    parsed.hash = "";
    parsed.search = "";
    parsed.pathname = "/";
    return { host: parsed.toString().replace(/\/$/, ""), code };
  } catch {
    return { host: candidate, code: "" };
  }
}

export function extractPairingUrlFromQrPayload(payload: string): string {
  const trimmed = payload.trim();
  if (!trimmed) {
    throw new PairingQrPayloadEmptyError({});
  }

  return readPairingAppLink(trimmed) ?? trimmed;
}
