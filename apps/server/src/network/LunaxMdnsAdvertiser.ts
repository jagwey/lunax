// @effect-diagnostics nodeBuiltinImport:off - Zero-dependency UDP mDNS responder uses Node's built-in dgram, net, and os modules.
import * as NodeDgram from "node:dgram";
import * as NodeNet from "node:net";
import * as NodeOS from "node:os";

import * as HostProcess from "@t3tools/shared/HostProcess";
import { isSharedAddressSpaceHost } from "@t3tools/shared/hostClassification";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Semaphore from "effect/Semaphore";
import { HttpServer } from "effect/http";

import packageJson from "../../package.json" with { type: "json" };
import * as ServerConfig from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import {
  isPrivateNetworkAddress,
  isVirtualInterface,
  WINDOWS_HOST_ADAPTER_MAC,
} from "../startupAccess.ts";

export const LUNAX_MDNS_MULTICAST_ADDRESS = "224.0.0.251";
export const LUNAX_MDNS_PORT = 5353;
export const LUNAX_MDNS_SERVICE_TYPE = "_lunax._tcp.local";
const DNS_SD_ENUMERATION_NAME = "_services._dns-sd._udp.local";
const DEFAULT_MDNS_TTL_SECONDS = 120;
const DEFAULT_ANNOUNCE_INTERVAL_MS = 60_000;

export const DNS_TYPE_A = 1;
export const DNS_TYPE_PTR = 12;
export const DNS_TYPE_TXT = 16;
export const DNS_TYPE_SRV = 33;
export const DNS_TYPE_ANY = 255;

const DNS_CLASS_IN = 1;
const DNS_CLASS_IN_CACHE_FLUSH = 0x8001;
const DNS_QU_BIT = 0x8000;
const DNS_HEADER_LENGTH = 12;
const DNS_FLAGS_AUTHORITATIVE_RESPONSE = 0x8400;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

type NetworkInterfacesMap = ReturnType<typeof NodeOS.networkInterfaces>;

export type LunaxMdnsState = "stopped" | "advertising" | "error";

export interface LunaxMdnsServiceRecord {
  readonly serviceType: string;
  readonly instanceName: string;
  readonly hostname: string;
  readonly port: number;
  readonly addresses: readonly string[];
  readonly version: string;
  readonly instanceId: string;
  readonly txt: Readonly<Record<string, string>>;
}

export interface LunaxMdnsStatusSnapshot {
  readonly state: LunaxMdnsState;
  readonly active: boolean;
  readonly serviceType: string;
  readonly instanceName: string;
  readonly hostname: string;
  readonly port: number;
  readonly addresses: readonly string[];
  readonly version: string;
  readonly instanceId: string;
  readonly txt: Readonly<Record<string, string>>;
  readonly multicastAddress: string;
  readonly multicastPort: number;
  readonly lastAnnouncedAtMs: number | null;
  readonly errorCode: string | null;
  readonly lastError: string | null;
}

export interface MdnsQuestion {
  readonly name: string;
  readonly qtype: number;
  readonly qclass: number;
  readonly unicastResponse: boolean;
}

export interface MdnsRemoteInfo {
  readonly address: string;
  readonly port: number;
}

export interface MdnsUdpSocket {
  readonly bind: (port: number, callback: () => void) => void;
  readonly addMembership: (multicastAddress: string, multicastInterface?: string) => void;
  readonly setMulticastTTL: (ttl: number) => void;
  readonly setMulticastLoopback: (flag: boolean) => void;
  readonly send: (
    msg: Uint8Array,
    port: number,
    address: string,
    callback?: (error: Error | null) => void,
  ) => void;
  readonly on: {
    (event: "message", listener: (msg: Uint8Array, rinfo: MdnsRemoteInfo) => void): void;
    (event: "error", listener: (error: NodeJS.ErrnoException) => void): void;
  };
  readonly close: (callback?: () => void) => void;
}

export interface LunaxMdnsAdvertiserOptions {
  readonly autoStart?: boolean | undefined;
  readonly port?: number | undefined;
  readonly hostname?: string | undefined;
  readonly instanceName?: string | undefined;
  readonly instanceId?: string | undefined;
  readonly version?: string | undefined;
  readonly addresses?: readonly string[] | undefined;
  readonly announceIntervalMs?: number | undefined;
  readonly socketFactory?: (() => MdnsUdpSocket) | undefined;
  readonly getNetworkInterfaces?: (() => NetworkInterfacesMap) | undefined;
}

export interface LunaxMdnsAdvertiserShape {
  readonly getStatus: Effect.Effect<LunaxMdnsStatusSnapshot>;
  readonly start: Effect.Effect<LunaxMdnsStatusSnapshot>;
  readonly stop: Effect.Effect<LunaxMdnsStatusSnapshot>;
  readonly announceNow: Effect.Effect<boolean>;
}

export class LunaxMdnsAdvertiser extends Context.Service<
  LunaxMdnsAdvertiser,
  LunaxMdnsAdvertiserShape
>()("t3/network/LunaxMdnsAdvertiser") {
  static readonly layerTest = (options?: LunaxMdnsAdvertiserOptions) => layerWithOptions(options);
}

const isIpv4Family = (family: string | number): boolean => family === "IPv4" || family === 4;

/**
 * Truncates a string to at most `maxBytes` UTF-8 bytes without splitting a surrogate pair.
 */
function truncateUtf8Bytes(value: string, maxBytes: number): string {
  if (textEncoder.encode(value).byteLength <= maxBytes) {
    return value;
  }
  let result = "";
  let usedBytes = 0;
  for (const ch of value) {
    const chBytes = textEncoder.encode(ch).byteLength;
    if (usedBytes + chBytes > maxBytes) {
      break;
    }
    result += ch;
    usedBytes += chBytes;
  }
  return result;
}

/**
 * Produces a valid single DNS-SD instance label (no dots or control chars, <= 63 UTF-8 bytes).
 */
export function sanitizeMdnsLabel(raw: string, fallback = "Lunax"): string {
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f]/gu, "")
    .replace(/\.+/gu, "-")
    .trim();
  const truncated = truncateUtf8Bytes(cleaned, 63).trim();
  return truncated.length > 0 ? truncated : fallback;
}

/**
 * Produces a canonical `<host>.local` mDNS target hostname.
 */
export function sanitizeMdnsHostname(raw: string, fallback = "lunax"): string {
  const withoutLocal = raw
    .trim()
    .toLowerCase()
    .replace(/\.+$/u, "")
    .replace(/\.local$/u, "");
  const firstLabel = withoutLocal.split(".")[0] ?? "";
  const rfcLabel = firstLabel
    .replace(/[^a-z0-9-]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 63);
  const label = rfcLabel.length > 0 ? rfcLabel : fallback;
  return `${label}.local`;
}

/**
 * Collects private LAN IPv4 addresses suitable for link-local mDNS advertisement, filtering out
 * loopback, link-local, virtual container/VM adapters, and Tailscale CGNAT addresses.
 */
export function collectLanIpv4Addresses(options?: {
  readonly interfaces?: NetworkInterfacesMap | undefined;
  readonly platform?: NodeJS.Platform | undefined;
}): readonly string[] {
  const interfaces = options?.interfaces ?? NodeOS.networkInterfaces();
  const platform = options?.platform ?? "linux";
  const addresses: Array<string> = [];
  const seen = new Set<string>();

  for (const [name, entries] of Object.entries(interfaces)) {
    if (isVirtualInterface(name, platform) || /^tailscale/iu.test(name)) {
      continue;
    }
    for (const entry of entries ?? []) {
      if (entry.internal || !isIpv4Family(entry.family)) {
        continue;
      }
      if (platform === "win32" && WINDOWS_HOST_ADAPTER_MAC.test(entry.mac)) {
        continue;
      }
      if (
        !NodeNet.isIPv4(entry.address) ||
        entry.address.startsWith("127.") ||
        !isPrivateNetworkAddress(entry.address) ||
        isSharedAddressSpaceHost(entry.address)
      ) {
        continue;
      }
      if (!seen.has(entry.address)) {
        seen.add(entry.address);
        addresses.push(entry.address);
      }
    }
  }
  return addresses;
}

/** Encodes a domain name into RFC 1035 wire labels terminated with 0x00. */
export function encodeDnsName(name: string): Uint8Array {
  const normalized = name.trim().replace(/\.+$/u, "");
  if (normalized.length === 0) {
    return new Uint8Array([0]);
  }
  const encodedLabels: Array<Uint8Array> = [];
  let totalBytes = 1;
  for (const rawLabel of normalized.split(".")) {
    if (rawLabel.length === 0) continue;
    const labelBytes = textEncoder.encode(truncateUtf8Bytes(rawLabel, 63));
    encodedLabels.push(labelBytes);
    totalBytes += 1 + labelBytes.byteLength;
  }
  const out = new Uint8Array(totalBytes);
  let offset = 0;
  for (const labelBytes of encodedLabels) {
    out[offset] = labelBytes.byteLength;
    offset += 1;
    out.set(labelBytes, offset);
    offset += labelBytes.byteLength;
  }
  out[offset] = 0;
  return out;
}

/**
 * Decodes an RFC 1035 domain name from `packet` at `offset`, safely handling compression pointers.
 */
export function decodeDnsName(
  packet: Uint8Array,
  offset: number,
): { readonly name: string; readonly nextOffset: number } | null {
  if (offset < 0 || offset >= packet.byteLength) {
    return null;
  }
  const labels: Array<string> = [];
  const visited = new Set<number>();
  let cursor = offset;
  let nextOffset = -1;

  while (cursor < packet.byteLength) {
    if (visited.has(cursor)) {
      return null;
    }
    visited.add(cursor);
    const length = packet[cursor]!;
    if (length === 0) {
      if (nextOffset === -1) {
        nextOffset = cursor + 1;
      }
      return { name: labels.join("."), nextOffset };
    }
    if ((length & 0xc0) === 0xc0) {
      if (cursor + 1 >= packet.byteLength) {
        return null;
      }
      const pointer = ((length & 0x3f) << 8) | packet[cursor + 1]!;
      if (pointer >= packet.byteLength) {
        return null;
      }
      if (nextOffset === -1) {
        nextOffset = cursor + 2;
      }
      cursor = pointer;
      continue;
    }
    if ((length & 0xc0) !== 0) {
      return null;
    }
    const labelStart = cursor + 1;
    const labelEnd = labelStart + length;
    if (labelEnd > packet.byteLength) {
      return null;
    }
    labels.push(textDecoder.decode(packet.subarray(labelStart, labelEnd)));
    cursor = labelEnd;
  }
  return null;
}

/** Encodes key-value pairs into RFC 6763 DNS-SD TXT RDATA (length-prefixed `key=value` entries). */
export function encodeTxtRecord(entries: Readonly<Record<string, string>>): Uint8Array {
  const chunks: Array<Uint8Array> = [];
  let totalLength = 0;
  for (const [key, value] of Object.entries(entries)) {
    const pairBytes = textEncoder.encode(truncateUtf8Bytes(`${key}=${value}`, 255));
    chunks.push(pairBytes);
    totalLength += 1 + pairBytes.byteLength;
  }
  if (chunks.length === 0) {
    return new Uint8Array([0]);
  }
  const out = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    out[offset] = chunk.byteLength;
    offset += 1;
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function encodeIpv4Rdata(address: string): Uint8Array | null {
  if (!NodeNet.isIPv4(address)) return null;
  const parts = address.split(".").map((part) => Number.parseInt(part, 10));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return null;
  }
  return new Uint8Array(parts);
}

function concatBytes(parts: ReadonlyArray<Uint8Array>): Uint8Array {
  let total = 0;
  for (const part of parts) {
    total += part.byteLength;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

function encodeResourceRecord(input: {
  readonly name: string;
  readonly type: number;
  readonly rrClass: number;
  readonly ttlSeconds: number;
  readonly rdata: Uint8Array;
}): Uint8Array {
  const encodedName = encodeDnsName(input.name);
  const meta = new Uint8Array(10);
  const view = new DataView(meta.buffer);
  view.setUint16(0, input.type, false);
  view.setUint16(2, input.rrClass, false);
  view.setUint32(4, input.ttlSeconds >>> 0, false);
  view.setUint16(8, input.rdata.byteLength, false);
  return concatBytes([encodedName, meta, input.rdata]);
}

function encodeSrvRdata(port: number, targetHostname: string): Uint8Array {
  const header = new Uint8Array(6);
  const view = new DataView(header.buffer);
  view.setUint16(0, 0, false); // priority
  view.setUint16(2, 0, false); // weight
  view.setUint16(4, port & 0xffff, false);
  return concatBytes([header, encodeDnsName(targetHostname)]);
}

/**
 * Encodes an RFC 6762 authoritative mDNS response advertising PTR, SRV, TXT, and A records
 * for the Lunax service instance.
 */
function encodeMdnsResponsePacket(
  record: LunaxMdnsServiceRecord,
  options?: { readonly ttlSeconds?: number | undefined; readonly includeEnumerationPtr?: boolean },
): Uint8Array {
  const ttlSeconds = Math.max(0, Math.floor(options?.ttlSeconds ?? DEFAULT_MDNS_TTL_SECONDS));
  const fullInstanceName = `${record.instanceName}.${record.serviceType}`;
  const records: Array<Uint8Array> = [];

  if (options?.includeEnumerationPtr === true) {
    records.push(
      encodeResourceRecord({
        name: DNS_SD_ENUMERATION_NAME,
        type: DNS_TYPE_PTR,
        rrClass: DNS_CLASS_IN,
        ttlSeconds,
        rdata: encodeDnsName(record.serviceType),
      }),
    );
  }

  records.push(
    encodeResourceRecord({
      name: record.serviceType,
      type: DNS_TYPE_PTR,
      rrClass: DNS_CLASS_IN,
      ttlSeconds,
      rdata: encodeDnsName(fullInstanceName),
    }),
    encodeResourceRecord({
      name: fullInstanceName,
      type: DNS_TYPE_SRV,
      rrClass: DNS_CLASS_IN_CACHE_FLUSH,
      ttlSeconds,
      rdata: encodeSrvRdata(record.port, record.hostname),
    }),
    encodeResourceRecord({
      name: fullInstanceName,
      type: DNS_TYPE_TXT,
      rrClass: DNS_CLASS_IN_CACHE_FLUSH,
      ttlSeconds,
      rdata: encodeTxtRecord(record.txt),
    }),
  );

  for (const address of record.addresses) {
    const rdata = encodeIpv4Rdata(address);
    if (rdata === null) continue;
    records.push(
      encodeResourceRecord({
        name: record.hostname,
        type: DNS_TYPE_A,
        rrClass: DNS_CLASS_IN_CACHE_FLUSH,
        ttlSeconds,
        rdata,
      }),
    );
  }

  const header = new Uint8Array(DNS_HEADER_LENGTH);
  const view = new DataView(header.buffer);
  view.setUint16(0, 0, false); // ID must be 0 in mDNS responses (RFC 6762 §18.1)
  view.setUint16(2, DNS_FLAGS_AUTHORITATIVE_RESPONSE, false);
  view.setUint16(4, 0, false); // QDCOUNT
  view.setUint16(6, records.length, false); // ANCOUNT
  view.setUint16(8, 0, false); // NSCOUNT
  view.setUint16(10, 0, false); // ARCOUNT
  return concatBytes([header, ...records]);
}

/** Encodes a standard mDNS announcement packet (TTL = 120s). */
export function encodeMdnsAnnouncementPacket(record: LunaxMdnsServiceRecord): Uint8Array {
  return encodeMdnsResponsePacket(record, { ttlSeconds: DEFAULT_MDNS_TTL_SECONDS });
}

/** Encodes an RFC 6762 §10.1 goodbye packet (TTL = 0) so peers evict the service promptly. */
export function encodeMdnsGoodbyePacket(record: LunaxMdnsServiceRecord): Uint8Array {
  return encodeMdnsResponsePacket(record, { ttlSeconds: 0 });
}

/**
 * Parses questions from an incoming mDNS query packet. Returns `null` for response packets or
 * malformed/truncated buffers.
 */
export function parseMdnsQueryPacket(packet: Uint8Array): ReadonlyArray<MdnsQuestion> | null {
  if (packet.byteLength < DNS_HEADER_LENGTH) {
    return null;
  }
  const view = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
  const flags = view.getUint16(2, false);
  const isResponse = (flags & 0x8000) !== 0;
  if (isResponse) {
    return null;
  }
  const qdCount = view.getUint16(4, false);
  const questions: Array<MdnsQuestion> = [];
  let offset = DNS_HEADER_LENGTH;

  for (let index = 0; index < qdCount; index += 1) {
    const decoded = decodeDnsName(packet, offset);
    if (decoded === null || decoded.nextOffset + 4 > packet.byteLength) {
      return null;
    }
    const qtype = view.getUint16(decoded.nextOffset, false);
    const rawClass = view.getUint16(decoded.nextOffset + 2, false);
    questions.push({
      name: decoded.name,
      qtype,
      qclass: rawClass & 0x7fff,
      unicastResponse: (rawClass & DNS_QU_BIT) !== 0,
    });
    offset = decoded.nextOffset + 4;
  }
  return questions;
}

/** Determines whether an incoming set of mDNS questions matches this Lunax advertisement. */
export function matchMdnsQuestions(
  questions: ReadonlyArray<MdnsQuestion>,
  record: LunaxMdnsServiceRecord,
): {
  readonly shouldRespond: boolean;
  readonly unicast: boolean;
  readonly includeEnumerationPtr: boolean;
} {
  const serviceNameLower = record.serviceType.toLowerCase();
  const fullInstanceLower = `${record.instanceName}.${record.serviceType}`.toLowerCase();
  const hostLower = record.hostname.toLowerCase();

  let shouldRespond = false;
  let unicast = false;
  let includeEnumerationPtr = false;

  for (const question of questions) {
    const qname = question.name.trim().replace(/\.+$/u, "").toLowerCase();
    const isInOrAnyClass = question.qclass === DNS_CLASS_IN || question.qclass === DNS_TYPE_ANY;
    if (!isInOrAnyClass) continue;

    if (
      qname === DNS_SD_ENUMERATION_NAME &&
      (question.qtype === DNS_TYPE_PTR || question.qtype === DNS_TYPE_ANY)
    ) {
      shouldRespond = true;
      includeEnumerationPtr = true;
      unicast = unicast || question.unicastResponse;
      continue;
    }
    if (
      qname === serviceNameLower &&
      (question.qtype === DNS_TYPE_PTR || question.qtype === DNS_TYPE_ANY)
    ) {
      shouldRespond = true;
      unicast = unicast || question.unicastResponse;
      continue;
    }
    if (
      qname === fullInstanceLower &&
      (question.qtype === DNS_TYPE_SRV ||
        question.qtype === DNS_TYPE_TXT ||
        question.qtype === DNS_TYPE_ANY)
    ) {
      shouldRespond = true;
      unicast = unicast || question.unicastResponse;
      continue;
    }
    if (qname === hostLower && (question.qtype === DNS_TYPE_A || question.qtype === DNS_TYPE_ANY)) {
      shouldRespond = true;
      unicast = unicast || question.unicastResponse;
    }
  }

  return { shouldRespond, unicast, includeEnumerationPtr };
}

function defaultSocketFactory(): MdnsUdpSocket {
  const socket = NodeDgram.createSocket({ type: "udp4", reuseAddr: true });
  return {
    bind: (port, callback) => {
      socket.bind(port, callback);
    },
    addMembership: (multicastAddress, multicastInterface) => {
      if (multicastInterface !== undefined) {
        socket.addMembership(multicastAddress, multicastInterface);
      } else {
        socket.addMembership(multicastAddress);
      }
    },
    setMulticastTTL: (ttl) => {
      socket.setMulticastTTL(ttl);
    },
    setMulticastLoopback: (flag) => {
      socket.setMulticastLoopback(flag);
    },
    send: (msg, port, address, callback) => {
      socket.send(msg, port, address, (error) => callback?.(error));
    },
    on: ((
      event: "message" | "error",
      listener:
        | ((msg: Uint8Array, rinfo: MdnsRemoteInfo) => void)
        | ((error: NodeJS.ErrnoException) => void),
    ) => {
      if (event === "message") {
        socket.on("message", listener as (msg: Uint8Array, rinfo: MdnsRemoteInfo) => void);
      } else {
        socket.on("error", listener as (error: NodeJS.ErrnoException) => void);
      }
    }) as MdnsUdpSocket["on"],
    close: (callback) => {
      try {
        socket.close(callback);
      } catch {
        callback?.();
      }
    },
  };
}

function resolveListeningPort(address: unknown, fallbackPort: number): number {
  if (
    typeof address === "object" &&
    address !== null &&
    "port" in address &&
    typeof address.port === "number" &&
    address.port > 0
  ) {
    return address.port;
  }
  return fallbackPort > 0 ? fallbackPort : ServerConfig.DEFAULT_PORT;
}

function sendUdpPacket(
  socket: MdnsUdpSocket,
  packet: Uint8Array,
  port: number,
  address: string,
): Effect.Effect<boolean> {
  return Effect.callback<boolean>((resume) => {
    try {
      socket.send(packet, port, address, (error) => {
        resume(Effect.succeed(error === null));
      });
    } catch {
      resume(Effect.succeed(false));
    }
  });
}

function closeUdpSocket(socket: MdnsUdpSocket): Effect.Effect<void> {
  return Effect.callback<void>((resume) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resume(Effect.void);
    };
    try {
      socket.close(done);
    } catch {
      done();
    }
  });
}

function createSocketSafely(
  socketFactory: () => MdnsUdpSocket,
):
  | { readonly ok: true; readonly socket: MdnsUdpSocket }
  | { readonly ok: false; readonly code: string; readonly message: string } {
  try {
    return { ok: true, socket: socketFactory() };
  } catch (cause) {
    const code =
      typeof cause === "object" && cause !== null && "code" in cause
        ? String((cause as { readonly code?: unknown }).code)
        : "SOCKET_CREATE_FAILED";
    const message = cause instanceof Error ? cause.message : String(cause);
    return { ok: false, code, message };
  }
}

function configureMulticastBestEffort(socket: MdnsUdpSocket, addresses: readonly string[]): void {
  try {
    socket.setMulticastTTL(255);
    socket.setMulticastLoopback(true);
  } catch {
    // Ignore optional multicast socket option errors on restricted environments.
  }
  let joinedAny = false;
  for (const address of addresses) {
    try {
      socket.addMembership(LUNAX_MDNS_MULTICAST_ADDRESS, address);
      joinedAny = true;
    } catch {
      // Individual adapters can reject multicast membership (e.g. disconnected Wi-Fi).
    }
  }
  if (!joinedAny) {
    try {
      socket.addMembership(LUNAX_MDNS_MULTICAST_ADDRESS);
    } catch {
      // Continue with outbound multicast announcements even if membership fails.
    }
  }
}

interface ActiveMdnsHandle {
  readonly socket: MdnsUdpSocket;
  readonly announceFiber: Fiber.Fiber<void, never> | null;
}

const makeLunaxMdnsAdvertiser = Effect.fn("lunaxMdns.make")(function* (
  options: LunaxMdnsAdvertiserOptions = {},
) {
  const serverConfigOpt = yield* Effect.serviceOption(ServerConfig.ServerConfig);
  const serverEnvOpt = yield* Effect.serviceOption(ServerEnvironment.ServerEnvironment);
  const httpServerOpt = yield* Effect.serviceOption(HttpServer.HttpServer);
  const platform = yield* HostProcess.Platform;
  const hostNameRaw = yield* HostProcess.Hostname;

  const configuredPort =
    options.port ??
    (Option.isSome(httpServerOpt)
      ? resolveListeningPort(
          httpServerOpt.value.address,
          Option.isSome(serverConfigOpt) ? serverConfigOpt.value.port : ServerConfig.DEFAULT_PORT,
        )
      : Option.isSome(serverConfigOpt) && serverConfigOpt.value.port > 0
        ? serverConfigOpt.value.port
        : ServerConfig.DEFAULT_PORT);

  const instanceId =
    options.instanceId ??
    (Option.isSome(serverEnvOpt)
      ? yield* serverEnvOpt.value.getEnvironmentId
      : `lunax-${sanitizeMdnsLabel(hostNameRaw, "host").toLowerCase()}`);

  const version = options.version ?? packageJson.version;
  const hostname = sanitizeMdnsHostname(options.hostname ?? hostNameRaw);
  const instanceName = sanitizeMdnsLabel(
    options.instanceName ?? `Lunax (${hostNameRaw.trim() || "PC"})`,
  );
  const announceIntervalMs = options.announceIntervalMs ?? DEFAULT_ANNOUNCE_INTERVAL_MS;
  const socketFactory = options.socketFactory ?? defaultSocketFactory;
  const getNetworkInterfaces = options.getNetworkInterfaces ?? NodeOS.networkInterfaces;

  const buildCurrentRecord = (): LunaxMdnsServiceRecord => {
    const addresses =
      options.addresses !== undefined
        ? [...options.addresses]
        : collectLanIpv4Addresses({ interfaces: getNetworkInterfaces(), platform });
    return {
      serviceType: LUNAX_MDNS_SERVICE_TYPE,
      instanceName,
      hostname,
      port: configuredPort,
      addresses,
      version,
      instanceId,
      txt: {
        version,
        instanceId,
        port: String(configuredPort),
        host: hostname,
        path: "/.well-known/t3/environment",
        protocol: "lunax",
      },
    };
  };

  const initialRecord = buildCurrentRecord();
  const statusRef = yield* Ref.make<LunaxMdnsStatusSnapshot>({
    state: "stopped",
    active: false,
    serviceType: initialRecord.serviceType,
    instanceName: initialRecord.instanceName,
    hostname: initialRecord.hostname,
    port: initialRecord.port,
    addresses: initialRecord.addresses,
    version: initialRecord.version,
    instanceId: initialRecord.instanceId,
    txt: initialRecord.txt,
    multicastAddress: LUNAX_MDNS_MULTICAST_ADDRESS,
    multicastPort: LUNAX_MDNS_PORT,
    lastAnnouncedAtMs: null,
    errorCode: null,
    lastError: null,
  });

  const activeHandleRef = yield* Ref.make<ActiveMdnsHandle | null>(null);
  const lifecycleSemaphore = yield* Semaphore.make(1);

  const getStatus: Effect.Effect<LunaxMdnsStatusSnapshot> = Effect.gen(function* () {
    const current = yield* Ref.get(statusRef);
    const freshRecord = buildCurrentRecord();
    return {
      ...current,
      addresses: freshRecord.addresses,
      txt: freshRecord.txt,
    };
  });

  const announceWithSocket = Effect.fn("lunaxMdns.announceWithSocket")(function* (
    socket: MdnsUdpSocket,
  ) {
    const record = buildCurrentRecord();
    const packet = encodeMdnsAnnouncementPacket(record);
    const ok = yield* sendUdpPacket(socket, packet, LUNAX_MDNS_PORT, LUNAX_MDNS_MULTICAST_ADDRESS);
    const nowMs = yield* Clock.currentTimeMillis;
    yield* Ref.update(statusRef, (prev) => ({
      ...prev,
      addresses: record.addresses,
      txt: record.txt,
      lastAnnouncedAtMs: ok ? nowMs : prev.lastAnnouncedAtMs,
    }));
    return ok;
  });

  const stopInternal = Effect.fn("lunaxMdns.stopInternal")(function* () {
    const active = yield* Ref.getAndSet(activeHandleRef, null);
    if (active !== null) {
      if (active.announceFiber !== null) {
        yield* Fiber.interrupt(active.announceFiber).pipe(Effect.ignore);
      }
      const goodbye = encodeMdnsGoodbyePacket(buildCurrentRecord());
      yield* sendUdpPacket(
        active.socket,
        goodbye,
        LUNAX_MDNS_PORT,
        LUNAX_MDNS_MULTICAST_ADDRESS,
      ).pipe(Effect.ignore);
      yield* closeUdpSocket(active.socket).pipe(Effect.ignore);
    }
    const freshRecord = buildCurrentRecord();
    const stopped: LunaxMdnsStatusSnapshot = {
      state: "stopped",
      active: false,
      serviceType: freshRecord.serviceType,
      instanceName: freshRecord.instanceName,
      hostname: freshRecord.hostname,
      port: freshRecord.port,
      addresses: freshRecord.addresses,
      version: freshRecord.version,
      instanceId: freshRecord.instanceId,
      txt: freshRecord.txt,
      multicastAddress: LUNAX_MDNS_MULTICAST_ADDRESS,
      multicastPort: LUNAX_MDNS_PORT,
      lastAnnouncedAtMs: (yield* Ref.get(statusRef)).lastAnnouncedAtMs,
      errorCode: null,
      lastError: null,
    };
    yield* Ref.set(statusRef, stopped);
    return stopped;
  });

  const startInternal = Effect.fn("lunaxMdns.startInternal")(function* () {
    const existing = yield* Ref.get(activeHandleRef);
    if (existing !== null) {
      return yield* getStatus;
    }

    const created = createSocketSafely(socketFactory);
    if (!created.ok) {
      yield* Effect.logWarning("Lunax mDNS advertiser could not create UDP socket; continuing.", {
        code: created.code,
        message: created.message,
      });
      const failed = yield* Ref.updateAndGet(statusRef, (prev) => ({
        ...prev,
        state: "error" as const,
        active: false,
        errorCode: created.code,
        lastError: created.message,
      }));
      return failed;
    }
    const socket = created.socket;

    const bindOutcome = yield* Effect.callback<
      | { readonly ok: true }
      | { readonly ok: false; readonly code: string; readonly message: string }
    >((resume) => {
      let settled = false;
      const settle = (
        outcome:
          | { readonly ok: true }
          | { readonly ok: false; readonly code: string; readonly message: string },
      ) => {
        if (settled) return;
        settled = true;
        resume(Effect.succeed(outcome));
      };
      socket.on("error", (error) => {
        if (!settled) {
          settle({
            ok: false,
            code: error.code ?? "SOCKET_ERROR",
            message: error.message || "mDNS UDP socket error.",
          });
        }
      });
      try {
        socket.bind(LUNAX_MDNS_PORT, () => settle({ ok: true }));
      } catch (cause) {
        const code =
          typeof cause === "object" && cause !== null && "code" in cause
            ? String((cause as { readonly code?: unknown }).code)
            : "BIND_FAILED";
        const message = cause instanceof Error ? cause.message : String(cause);
        settle({ ok: false, code, message });
      }
    });

    if (!bindOutcome.ok) {
      yield* closeUdpSocket(socket).pipe(Effect.ignore);
      yield* Effect.logWarning(
        "Lunax mDNS advertiser could not bind UDP 5353; server startup continues without mDNS.",
        { code: bindOutcome.code, message: bindOutcome.message },
      );
      const failed = yield* Ref.updateAndGet(statusRef, (prev) => ({
        ...prev,
        state: "error" as const,
        active: false,
        errorCode: bindOutcome.code,
        lastError: bindOutcome.message,
      }));
      return failed;
    }

    // Best-effort multicast configuration: a host with no active multicast route should stay non-fatal.
    const currentRecord = buildCurrentRecord();
    configureMulticastBestEffort(socket, currentRecord.addresses);

    socket.on("message", (msg, rinfo) => {
      const questions = parseMdnsQueryPacket(msg);
      if (questions === null || questions.length === 0) return;
      const record = buildCurrentRecord();
      const match = matchMdnsQuestions(questions, record);
      if (!match.shouldRespond) return;
      const response = encodeMdnsResponsePacket(record, {
        ttlSeconds: DEFAULT_MDNS_TTL_SECONDS,
        includeEnumerationPtr: match.includeEnumerationPtr,
      });
      const destPort = match.unicast ? rinfo.port : LUNAX_MDNS_PORT;
      const destAddr = match.unicast ? rinfo.address : LUNAX_MDNS_MULTICAST_ADDRESS;
      try {
        socket.send(response, destPort, destAddr);
      } catch {
        // Never let a single send failure crash the responder.
      }
    });

    const announceFiber =
      announceIntervalMs > 0
        ? yield* Effect.sleep(Duration.millis(announceIntervalMs)).pipe(
            Effect.andThen(announceWithSocket(socket)),
            Effect.ignore,
            Effect.forever,
            Effect.forkDetach,
          )
        : null;

    yield* Ref.set(activeHandleRef, { socket, announceFiber });
    yield* Ref.update(statusRef, (prev) => ({
      ...prev,
      state: "advertising" as const,
      active: true,
      addresses: currentRecord.addresses,
      txt: currentRecord.txt,
      errorCode: null,
      lastError: null,
    }));

    yield* announceWithSocket(socket).pipe(Effect.ignore);
    return yield* getStatus;
  });

  const start = lifecycleSemaphore.withPermits(1)(startInternal());
  const stop = lifecycleSemaphore.withPermits(1)(stopInternal());
  const announceNow = Effect.gen(function* () {
    const active = yield* Ref.get(activeHandleRef);
    if (active === null) return false;
    return yield* announceWithSocket(active.socket);
  });

  yield* Effect.addFinalizer(() => stop.pipe(Effect.ignore));

  if (options.autoStart !== false) {
    yield* start.pipe(Effect.ignore);
  }

  return LunaxMdnsAdvertiser.of({
    getStatus,
    start,
    stop,
    announceNow,
  });
});

export const layerWithOptions = (options?: LunaxMdnsAdvertiserOptions) =>
  Layer.effect(LunaxMdnsAdvertiser, makeLunaxMdnsAdvertiser(options));

export const layer = layerWithOptions();
