import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as HostProcess from "@t3tools/shared/HostProcess";

import {
  collectLanIpv4Addresses,
  decodeDnsName,
  DNS_TYPE_A,
  DNS_TYPE_ANY,
  DNS_TYPE_PTR,
  DNS_TYPE_SRV,
  DNS_TYPE_TXT,
  encodeDnsName,
  encodeMdnsAnnouncementPacket,
  encodeMdnsGoodbyePacket,
  encodeTxtRecord,
  LUNAX_MDNS_MULTICAST_ADDRESS,
  LUNAX_MDNS_PORT,
  LUNAX_MDNS_SERVICE_TYPE,
  LunaxMdnsAdvertiser,
  matchMdnsQuestions,
  parseMdnsQueryPacket,
  sanitizeMdnsHostname,
  sanitizeMdnsLabel,
  type LunaxMdnsServiceRecord,
  type MdnsRemoteInfo,
  type MdnsUdpSocket,
} from "./LunaxMdnsAdvertiser.ts";

interface SentDatagram {
  readonly msg: Uint8Array;
  readonly port: number;
  readonly address: string;
}

interface ParsedAnswer {
  readonly name: string;
  readonly type: number;
  readonly rrClass: number;
  readonly ttl: number;
  readonly rdata: Uint8Array;
}

function parseResponseAnswers(packet: Uint8Array): {
  readonly flags: number;
  readonly answers: ReadonlyArray<ParsedAnswer>;
} {
  const view = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
  const flags = view.getUint16(2, false);
  const anCount = view.getUint16(6, false);
  const answers: Array<ParsedAnswer> = [];
  let offset = 12;
  for (let index = 0; index < anCount; index += 1) {
    const decoded = decodeDnsName(packet, offset);
    assert.isNotNull(decoded);
    const type = view.getUint16(decoded.nextOffset, false);
    const rrClass = view.getUint16(decoded.nextOffset + 2, false);
    const ttl = view.getUint32(decoded.nextOffset + 4, false);
    const rdLength = view.getUint16(decoded.nextOffset + 8, false);
    const rdataStart = decoded.nextOffset + 10;
    const rdata = packet.subarray(rdataStart, rdataStart + rdLength);
    answers.push({ name: decoded.name, type, rrClass, ttl, rdata });
    offset = rdataStart + rdLength;
  }
  return { flags, answers };
}

function buildQueryPacket(
  questions: ReadonlyArray<{
    readonly name: string;
    readonly qtype: number;
    readonly unicast?: boolean;
  }>,
): Uint8Array {
  const header = new Uint8Array(12);
  const headerView = new DataView(header.buffer);
  headerView.setUint16(4, questions.length, false);
  const parts: Array<Uint8Array> = [header];
  for (const question of questions) {
    parts.push(encodeDnsName(question.name));
    const tail = new Uint8Array(4);
    const tailView = new DataView(tail.buffer);
    tailView.setUint16(0, question.qtype, false);
    tailView.setUint16(2, (question.unicast ? 0x8000 : 0) | 1, false);
    parts.push(tail);
  }
  let total = 0;
  for (const part of parts) total += part.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

function decodeTxtEntries(rdata: Uint8Array): ReadonlyArray<string> {
  const decoder = new TextDecoder();
  const entries: Array<string> = [];
  let offset = 0;
  while (offset < rdata.byteLength) {
    const len = rdata[offset]!;
    offset += 1;
    if (len === 0) break;
    entries.push(decoder.decode(rdata.subarray(offset, offset + len)));
    offset += len;
  }
  return entries;
}

function makeFakeUdpSocket(options?: { readonly bindError?: NodeJS.ErrnoException }): {
  readonly socket: MdnsUdpSocket;
  readonly sent: Array<SentDatagram>;
  readonly memberships: Array<{ readonly multicastAddress: string; readonly iface?: string }>;
  readonly emitMessage: (msg: Uint8Array, rinfo: MdnsRemoteInfo) => void;
  readonly isClosed: () => boolean;
} {
  const sent: Array<SentDatagram> = [];
  const memberships: Array<{ readonly multicastAddress: string; readonly iface?: string }> = [];
  let messageListener: ((msg: Uint8Array, rinfo: MdnsRemoteInfo) => void) | null = null;
  let errorListener: ((error: NodeJS.ErrnoException) => void) | null = null;
  let closed = false;

  const socket: MdnsUdpSocket = {
    bind: (_port, callback) => {
      if (options?.bindError) {
        errorListener?.(options.bindError);
        return;
      }
      callback();
    },
    addMembership: (multicastAddress, multicastInterface) => {
      memberships.push(
        multicastInterface === undefined
          ? { multicastAddress }
          : { multicastAddress, iface: multicastInterface },
      );
    },
    setMulticastTTL: () => {},
    setMulticastLoopback: () => {},
    send: (msg, port, address, callback) => {
      sent.push({ msg: new Uint8Array(msg), port, address });
      callback?.(null);
    },
    on: ((event: "message" | "error", listener: unknown) => {
      if (event === "message") {
        messageListener = listener as (msg: Uint8Array, rinfo: MdnsRemoteInfo) => void;
      } else {
        errorListener = listener as (error: NodeJS.ErrnoException) => void;
      }
    }) as MdnsUdpSocket["on"],
    close: (callback) => {
      closed = true;
      callback?.();
    },
  };

  return {
    socket,
    sent,
    memberships,
    emitMessage: (msg, rinfo) => messageListener?.(msg, rinfo),
    isClosed: () => closed,
  };
}

const sampleRecord: LunaxMdnsServiceRecord = {
  serviceType: LUNAX_MDNS_SERVICE_TYPE,
  instanceName: "Lunax (Studio-PC)",
  hostname: "studio-pc.local",
  port: 3888,
  addresses: ["192.168.1.42", "10.0.0.15"],
  version: "4.3.0",
  instanceId: "env-abc-123",
  txt: {
    version: "4.3.0",
    instanceId: "env-abc-123",
    port: "3888",
    host: "studio-pc.local",
    path: "/.well-known/t3/environment",
    protocol: "lunax",
  },
};

describe("LunaxMdnsAdvertiser", () => {
  it("encodes and decodes DNS names including compression pointers safely", () => {
    const encoded = encodeDnsName("_lunax._tcp.local");
    const decoded = decodeDnsName(encoded, 0);
    assert.deepEqual(decoded, { name: "_lunax._tcp.local", nextOffset: encoded.byteLength });

    // Construct a compressed name pointing back to `_lunax._tcp.local` at offset 0.
    const prefix = encodeDnsName("studio");
    const compressed = new Uint8Array(encoded.byteLength + prefix.byteLength - 1 + 2);
    compressed.set(encoded, 0);
    compressed.set(prefix.subarray(0, prefix.byteLength - 1), encoded.byteLength);
    compressed[encoded.byteLength + prefix.byteLength - 1] = 0xc0;
    compressed[encoded.byteLength + prefix.byteLength] = 0x00;
    const expanded = decodeDnsName(compressed, encoded.byteLength);
    assert.deepEqual(expanded, {
      name: "studio._lunax._tcp.local",
      nextOffset: compressed.byteLength,
    });

    // Self-referential pointer loop must return null rather than hang.
    const loopPacket = new Uint8Array([0xc0, 0x00]);
    assert.isNull(decodeDnsName(loopPacket, 0));
  });

  it("sanitizes hostnames and DNS-SD labels cleanly", () => {
    assert.equal(sanitizeMdnsHostname("OSMAN_PC.home.local."), "osman-pc.local");
    assert.equal(sanitizeMdnsHostname("   "), "lunax.local");
    assert.equal(sanitizeMdnsLabel("My.PC\u0007 Name"), "My-PC Name");
  });

  it("encodes RFC 6762/6763 announcement and goodbye packets with PTR, SRV, TXT, and A records", () => {
    const announcement = encodeMdnsAnnouncementPacket(sampleRecord);
    const { flags, answers } = parseResponseAnswers(announcement);
    assert.equal(flags, 0x8400);
    // PTR + SRV + TXT + 2x A = 5 records
    assert.equal(answers.length, 5);

    const ptr = answers.find((a) => a.type === DNS_TYPE_PTR);
    assert.isDefined(ptr);
    assert.equal(ptr.name, "_lunax._tcp.local");
    assert.equal(ptr.ttl, 120);
    assert.equal(decodeDnsName(ptr.rdata, 0)?.name, "Lunax (Studio-PC)._lunax._tcp.local");

    const srv = answers.find((a) => a.type === DNS_TYPE_SRV);
    assert.isDefined(srv);
    assert.equal(srv.rrClass, 0x8001);
    const srvView = new DataView(srv.rdata.buffer, srv.rdata.byteOffset, srv.rdata.byteLength);
    assert.equal(srvView.getUint16(4, false), 3888);
    assert.equal(decodeDnsName(srv.rdata, 6)?.name, "studio-pc.local");

    const txt = answers.find((a) => a.type === DNS_TYPE_TXT);
    assert.isDefined(txt);
    const txtStrings = decodeTxtEntries(txt.rdata);
    assert.include(txtStrings, "version=4.3.0");
    assert.include(txtStrings, "instanceId=env-abc-123");
    assert.include(txtStrings, "port=3888");
    assert.include(txtStrings, "protocol=lunax");

    const aRecords = answers.filter((a) => a.type === DNS_TYPE_A);
    assert.equal(aRecords.length, 2);
    assert.deepEqual(
      aRecords.map((r) => Array.from(r.rdata).join(".")),
      ["192.168.1.42", "10.0.0.15"],
    );

    const goodbye = encodeMdnsGoodbyePacket(sampleRecord);
    const parsedGoodbye = parseResponseAnswers(goodbye);
    assert.isTrue(parsedGoodbye.answers.every((answer) => answer.ttl === 0));

    // Empty TXT record encodes as single 0x00 byte per RFC 6763.
    assert.deepEqual(Array.from(encodeTxtRecord({})), [0]);
  });

  it("parses and matches mDNS queries for service type, instance, host, and DNS-SD enumeration", () => {
    const ptrQuery = buildQueryPacket([{ name: "_lunax._tcp.local", qtype: DNS_TYPE_PTR }]);
    const questions = parseMdnsQueryPacket(ptrQuery);
    assert.isNotNull(questions);
    assert.equal(questions.length, 1);
    assert.deepEqual(matchMdnsQuestions(questions, sampleRecord), {
      shouldRespond: true,
      unicast: false,
      includeEnumerationPtr: false,
    });

    const quQuery = buildQueryPacket([
      { name: "studio-pc.local", qtype: DNS_TYPE_A, unicast: true },
    ]);
    const quQuestions = parseMdnsQueryPacket(quQuery);
    assert.isNotNull(quQuestions);
    assert.deepEqual(matchMdnsQuestions(quQuestions, sampleRecord), {
      shouldRespond: true,
      unicast: true,
      includeEnumerationPtr: false,
    });

    const enumQuery = buildQueryPacket([
      { name: "_services._dns-sd._udp.local", qtype: DNS_TYPE_PTR },
    ]);
    const enumQuestions = parseMdnsQueryPacket(enumQuery);
    assert.isNotNull(enumQuestions);
    assert.deepEqual(matchMdnsQuestions(enumQuestions, sampleRecord), {
      shouldRespond: true,
      unicast: false,
      includeEnumerationPtr: true,
    });

    const unrelated = parseMdnsQueryPacket(
      buildQueryPacket([{ name: "_http._tcp.local", qtype: DNS_TYPE_ANY }]),
    );
    assert.isNotNull(unrelated);
    assert.equal(matchMdnsQuestions(unrelated, sampleRecord).shouldRespond, false);

    // Response packets are ignored by the query parser.
    assert.isNull(parseMdnsQueryPacket(encodeMdnsAnnouncementPacket(sampleRecord)));
  });

  it("filters virtual, loopback, link-local, and Tailscale adapters when collecting LAN IPv4 addresses", () => {
    const lanIps = collectLanIpv4Addresses({
      platform: "win32",
      interfaces: {
        Loopback: [
          {
            address: "127.0.0.1",
            netmask: "255.0.0.0",
            family: "IPv4",
            mac: "00:00:00:00:00:00",
            internal: true,
            cidr: "127.0.0.1/8",
          },
        ],
        "vEthernet (WSL)": [
          {
            address: "172.24.0.1",
            netmask: "255.255.240.0",
            family: "IPv4",
            mac: "00:15:5d:01:02:03",
            internal: false,
            cidr: "172.24.0.1/20",
          },
        ],
        Tailscale: [
          {
            address: "100.88.10.4",
            netmask: "255.192.0.0",
            family: "IPv4",
            mac: "00:00:00:00:00:00",
            internal: false,
            cidr: "100.88.10.4/10",
          },
        ],
        "Wi-Fi": [
          {
            address: "192.168.1.55",
            netmask: "255.255.255.0",
            family: "IPv4",
            mac: "aa:bb:cc:dd:ee:ff",
            internal: false,
            cidr: "192.168.1.55/24",
          },
          {
            address: "169.254.12.3",
            netmask: "255.255.0.0",
            family: "IPv4",
            mac: "aa:bb:cc:dd:ee:ff",
            internal: false,
            cidr: "169.254.12.3/16",
          },
        ],
        VirtualBoxHostOnly: [
          {
            address: "192.168.56.1",
            netmask: "255.255.255.0",
            family: "IPv4",
            mac: "0a:00:27:00:00:01",
            internal: false,
            cidr: "192.168.56.1/24",
          },
        ],
      },
    });
    assert.deepEqual(lanIps, ["192.168.1.55"]);
  });

  it.effect("advertises, answers multicast/unicast queries, and sends goodbye on stop", () =>
    Effect.gen(function* () {
      const fake = makeFakeUdpSocket();
      const layer = LunaxMdnsAdvertiser.layerTest({
        autoStart: true,
        port: 3888,
        hostname: "osman-pc",
        instanceId: "env-test-1",
        version: "4.3.0",
        addresses: ["192.168.1.77"],
        announceIntervalMs: 0,
        socketFactory: () => fake.socket,
      }).pipe(Layer.provide(Layer.succeed(HostProcess.Platform, "win32")));

      yield* Effect.gen(function* () {
        const mdns = yield* LunaxMdnsAdvertiser;
        const status = yield* mdns.getStatus;
        assert.equal(status.state, "advertising");
        assert.equal(status.active, true);
        assert.equal(status.serviceType, "_lunax._tcp.local");
        assert.equal(status.hostname, "osman-pc.local");
        assert.equal(status.port, 3888);
        assert.deepEqual(status.addresses, ["192.168.1.77"]);
        assert.isNotNull(status.lastAnnouncedAtMs);

        // Initial announcement sent to 224.0.0.251:5353.
        assert.equal(fake.sent.length, 1);
        assert.equal(fake.sent[0]!.address, LUNAX_MDNS_MULTICAST_ADDRESS);
        assert.equal(fake.sent[0]!.port, LUNAX_MDNS_PORT);

        // Incoming multicast PTR query triggers multicast response.
        fake.emitMessage(buildQueryPacket([{ name: "_lunax._tcp.local", qtype: DNS_TYPE_PTR }]), {
          address: "192.168.1.99",
          port: 5353,
        });
        assert.equal(fake.sent.length, 2);
        assert.equal(fake.sent[1]!.address, LUNAX_MDNS_MULTICAST_ADDRESS);

        // Incoming unicast (QU) query responds directly to requester.
        fake.emitMessage(
          buildQueryPacket([{ name: "_lunax._tcp.local", qtype: DNS_TYPE_PTR, unicast: true }]),
          { address: "192.168.1.99", port: 54321 },
        );
        assert.equal(fake.sent.length, 3);
        assert.equal(fake.sent[2]!.address, "192.168.1.99");
        assert.equal(fake.sent[2]!.port, 54321);

        const stopped = yield* mdns.stop;
        assert.equal(stopped.state, "stopped");
        assert.equal(stopped.active, false);
        assert.isTrue(fake.isClosed());
        // Final packet is the TTL=0 goodbye packet.
        const goodbye = parseResponseAnswers(fake.sent[3]!.msg);
        assert.isTrue(goodbye.answers.every((answer) => answer.ttl === 0));
      }).pipe(Effect.provide(layer));
    }),
  );

  it.effect("handles EADDRINUSE and EACCES bind failures gracefully without crashing startup", () =>
    Effect.gen(function* () {
      for (const code of ["EADDRINUSE", "EACCES"] as const) {
        const fake = makeFakeUdpSocket({
          bindError: Object.assign(new Error(`bind ${code} 0.0.0.0:5353`), { code }),
        });
        const layer = LunaxMdnsAdvertiser.layerTest({
          autoStart: true,
          port: 3888,
          hostname: "osman-pc",
          instanceId: "env-test-2",
          addresses: ["192.168.1.77"],
          announceIntervalMs: 0,
          socketFactory: () => fake.socket,
        });

        const status = yield* Effect.gen(function* () {
          const mdns = yield* LunaxMdnsAdvertiser;
          return yield* mdns.getStatus;
        }).pipe(Effect.provide(layer));

        assert.equal(status.state, "error");
        assert.equal(status.active, false);
        assert.equal(status.errorCode, code);
        assert.include(status.lastError ?? "", code);
        assert.isTrue(fake.isClosed());
      }
    }),
  );
});
