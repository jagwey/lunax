import { describe, expect, it } from "vite-plus/test";

import {
  buildPairingUrl,
  extractPairingUrlFromQrPayload,
  normalizeServerAddressUrl,
  parsePairingUrl,
} from "./pairing";

describe("buildPairingUrl", () => {
  it("uses HTTP for a schemeless IP address", () => {
    expect(buildPairingUrl("192.168.1.100:3888", "pairing-token")).toBe(
      "http://192.168.1.100:3888/#token=pairing-token",
    );
  });

  it("uses HTTP for schemeless localhost, .local, and IPv6 addresses", () => {
    expect(buildPairingUrl("localhost:3888", "pairing-token")).toBe(
      "http://localhost:3888/#token=pairing-token",
    );
    expect(buildPairingUrl("desktop.local:3888", "pairing-token")).toBe(
      "http://desktop.local:3888/#token=pairing-token",
    );
    expect(buildPairingUrl("[::1]:3888", "pairing-token")).toBe(
      "http://[::1]:3888/#token=pairing-token",
    );
  });

  it("keeps HTTPS as the default for a schemeless hostname", () => {
    expect(buildPairingUrl("remote.example.com", "pairing-token")).toBe(
      "https://remote.example.com/#token=pairing-token",
    );
    expect(buildPairingUrl("  demo-pc.trycloudflare.com ", " G2W6 GANP VLRH ")).toBe(
      "https://demo-pc.trycloudflare.com/#token=G2W6GANPVLRH",
    );
  });

  it("preserves an explicit scheme for an IP address or localhost", () => {
    expect(buildPairingUrl("https://192.168.1.100:3888", "pairing-token")).toBe(
      "https://192.168.1.100:3888/#token=pairing-token",
    );
    expect(buildPairingUrl("https://localhost:3888", "pairing-token")).toBe(
      "https://localhost:3888/#token=pairing-token",
    );
  });
});

describe("normalizeServerAddressUrl", () => {
  it("adds HTTP for LAN IPs, localhost, and .local hosts and HTTPS for public domains", () => {
    expect(normalizeServerAddressUrl("192.168.1.100:3888")).toBe("http://192.168.1.100:3888/");
    expect(normalizeServerAddressUrl("localhost:3888")).toBe("http://localhost:3888/");
    expect(normalizeServerAddressUrl("workstation.local:3888")).toBe(
      "http://workstation.local:3888/",
    );
    expect(normalizeServerAddressUrl("desktop.tailnet.ts.net")).toBe(
      "https://desktop.tailnet.ts.net/",
    );
    expect(normalizeServerAddressUrl("https://192.168.1.100:3888")).toBe(
      "https://192.168.1.100:3888/",
    );
  });
});

describe("extractPairingUrlFromQrPayload", () => {
  it.each(["lunax", "lunax-dev", "lunax-preview", "t3code"])(
    "unwraps %s:// mobile deep links that carry an encoded pairing url",
    (scheme) => {
      expect(
        extractPairingUrlFromQrPayload(
          `${scheme}://pair?pairingUrl=https%3A%2F%2Fremote.example.com%2Fpair%23token%3Dpairing-token`,
        ),
      ).toBe("https://remote.example.com/pair#token=pairing-token");
    },
  );

  it("unwraps lunax:// LAN pairing QR links with HTTP IP targets", () => {
    expect(
      extractPairingUrlFromQrPayload(
        "lunax://pair?pairingUrl=http%3A%2F%2F192.168.1.100%3A3888%2Fpair%23token%3Dlan-token",
      ),
    ).toBe("http://192.168.1.100:3888/pair#token=lan-token");
  });
});

describe("parsePairingUrl", () => {
  it("reads hosted pairing links into backend host fields", () => {
    expect(
      parsePairingUrl(
        "https://app.t3.codes/pair?host=https%3A%2F%2Fdesktop.tailnet.ts.net%2F#token=pairing-token",
      ),
    ).toEqual({
      host: "https://desktop.tailnet.ts.net",
      code: "pairing-token",
    });
  });

  it("unwraps pasted lunax://pair app links into host and pairing code", () => {
    expect(
      parsePairingUrl(
        "lunax://pair?pairingUrl=http%3A%2F%2F192.168.1.100%3A3888%2Fpair%23token%3Dpairing-token",
      ),
    ).toEqual({
      host: "http://192.168.1.100:3888",
      code: "pairing-token",
    });
  });

  it("parses schemeless localhost pairing links without mistaking localhost for a URL scheme", () => {
    expect(parsePairingUrl("localhost:3888/pair#token=pairing-token")).toEqual({
      host: "http://localhost:3888",
      code: "pairing-token",
    });
    expect(parsePairingUrl("localhost:3888")).toEqual({
      host: "localhost:3888",
      code: "",
    });
  });
});
