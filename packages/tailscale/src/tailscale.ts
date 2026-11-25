import { ExecutionEnvironmentDescriptor } from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as NetService from "@t3tools/shared/Net";
import { isLocalLoopbackHost, normalizeHostname } from "@t3tools/shared/hostClassification";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

export const DEFAULT_TAILSCALE_SERVE_PORT = 443;
/**
 * Bounds `tailscale status` and `tailscale debug prefs`. Allows the 1.8-2.6 s
 * `tailscale status` has been measured at when Lunax spawns it on Windows.
 * A CLI that never answers takes longer than this to fail, because the kill
 * that follows the timeout also takes time (`taskkill` on Windows).
 */
const TAILSCALE_STATUS_TIMEOUT = Duration.millis(3_500);
/**
 * How long a probe killed on timeout gets to exit after SIGTERM before its
 * process group is SIGKILLed. Without it the spawner never escalates, so a group
 * member that ignores SIGTERM outlives the call. Short because the timeout error
 * only surfaces once cleanup finishes, and a healthy `tailscale` exits at once.
 */
const TAILSCALE_KILL_GRACE = Duration.millis(500);
const TAILSCALE_SERVE_TIMEOUT = Duration.seconds(10);
const TAILSCALE_PROBE_TIMEOUT = Duration.millis(2_500);

const tailscaleCommandForPlatform = (platform: NodeJS.Platform): "tailscale" | "tailscale.exe" =>
  platform === "win32" ? "tailscale.exe" : "tailscale";

const TailscaleCommandContext = {
  executable: Schema.Literals(["tailscale", "tailscale.exe"]),
  subcommand: Schema.Literals(["status", "serve", "debug"]),
  argumentCount: Schema.Number,
};

/**
 * Failure kinds we can name without quoting the CLI. Anything unrecognized
 * becomes "unknown" rather than falling back to raw text — stderr can contain
 * auth keys (`tskey-…`) and node names, and these labels are logged.
 */
export const TailscaleStderrDiagnostic = Schema.Literals([
  "no-existing-handler",
  "not-logged-in",
  "not-running",
  "permission-denied",
  "unsupported-target",
  "unknown",
]);
export type TailscaleStderrDiagnostic = typeof TailscaleStderrDiagnostic.Type;

const STDERR_DIAGNOSTIC_PATTERNS: ReadonlyArray<
  readonly [RegExp, Exclude<TailscaleStderrDiagnostic, "unknown">]
> = [
  [/handler does not exist/i, "no-existing-handler"],
  [/not logged in|logged out|needs? login/i, "not-logged-in"],
  // Only answers that confirm no daemon; a dial can also fail for want of permission. Windows
  // reports a missing service as its pipe not being found, without the usual prefix.
  [
    /doesn't appear to be running|tailscaled\.service not running|tailscale is stopped|tailscaled: the system cannot find the file specified|failed to connect to local tailscale[\s\S]*(connection refused|no such file or directory|cannot find the file)/i,
    "not-running",
  ],
  [/permission denied|access denied|must be root|operation not permitted/i, "permission-denied"],
  // The macOS apps, and tailscaled without SO_MARK, proxy only to localhost, 127.0.0.1 and ::1.
  [/doesn't support connecting to remote destinations/i, "unsupported-target"],
];

const stderrDiagnosticOf = (stderr: string): TailscaleStderrDiagnostic | undefined => {
  if (stderr.trim().length === 0) {
    return undefined;
  }
  return STDERR_DIAGNOSTIC_PATTERNS.find(([pattern]) => pattern.test(stderr))?.[1] ?? "unknown";
};

export class TailscaleCommandSpawnError extends Schema.TaggedError<TailscaleCommandSpawnError>()(
  "TailscaleCommandSpawnError",
  {
    ...TailscaleCommandContext,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Failed to spawn tailscale ${this.subcommand}.`;
  }
}

class TailscaleCommandOutputError extends Schema.TaggedError<TailscaleCommandOutputError>()(
  "TailscaleCommandOutputError",
  {
    ...TailscaleCommandContext,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Failed to read output from tailscale ${this.subcommand}.`;
  }
}

export class TailscaleCommandExitError extends Schema.TaggedError<TailscaleCommandExitError>()(
  "TailscaleCommandExitError",
  {
    ...TailscaleCommandContext,
    exitCode: Schema.Number,
    stdoutLength: Schema.optional(Schema.Number),
    stderrLength: Schema.Number,
    stderrDiagnostic: Schema.optional(TailscaleStderrDiagnostic),
  },
) {
  override get message(): string {
    return `tailscale ${this.subcommand} exited with code ${this.exitCode}.`;
  }
}

export class TailscaleCommandTimeoutError extends Schema.TaggedError<TailscaleCommandTimeoutError>()(
  "TailscaleCommandTimeoutError",
  {
    ...TailscaleCommandContext,
    timeoutMs: Schema.Number,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `tailscale ${this.subcommand} timed out after ${this.timeoutMs}ms.`;
  }
}

export type TailscaleCommandError =
  | TailscaleCommandSpawnError
  | TailscaleCommandOutputError
  | TailscaleCommandExitError
  | TailscaleCommandTimeoutError;

export class TailscaleStatusParseError extends Schema.TaggedError<TailscaleStatusParseError>()(
  "TailscaleStatusParseError",
  { cause: Schema.Defect() },
) {
  override get message(): string {
    return "Failed to decode tailscale status JSON.";
  }
}

const TailscaleStatusSelf = Schema.Struct({
  DNSName: Schema.optional(Schema.Unknown),
  TailscaleIPs: Schema.optional(Schema.Unknown),
  CapMap: Schema.optional(Schema.Unknown),
});

const TailscaleStatusJson = Schema.Struct({
  BackendState: Schema.optional(Schema.Unknown),
  Self: Schema.optional(TailscaleStatusSelf),
});

export type TailscaleStatusJson = typeof TailscaleStatusJson.Type;

export interface TailscaleStatus {
  /**
   * `tailscale down` keeps `Self` from the last netmap, so the DNS name alone
   * does not mean the tailnet is reachable. `null` when the CLI omits BackendState.
   */
  readonly running: boolean | null;
  readonly magicDnsName: string | null;
  readonly tailnetIpv4Addresses: readonly string[];
  /**
   * `tailscale serve --https` needs the `https` capability, which the control
   * plane grants once the tailnet enables HTTPS certificates. `null` when the
   * CLI reports no capability map (older CLI), so callers still attempt serve.
   */
  readonly httpsServeEnabled: boolean | null;
}

const collectStdout = <E>(stream: Stream.Stream<Uint8Array, E>): Effect.Effect<string, E> =>
  stream.pipe(
    Stream.decodeText(),
    Stream.runFold(
      () => "",
      (acc, chunk) => acc + chunk,
    ),
  );

const collectStderr = collectStdout;

const decodeTailscaleStatusJson = Schema.decodeEffect(Schema.fromJsonString(TailscaleStatusJson));

function normalizeMagicDnsName(status: TailscaleStatusJson): string | null {
  const dnsName = status.Self?.DNSName;
  if (typeof dnsName !== "string") {
    return null;
  }

  const normalized = dnsName.trim().replace(/\.$/u, "");
  return normalized.length > 0 ? normalized : null;
}

export function isTailscaleIpv4Address(address: string): boolean {
  const parts = address.split(".");
  if (parts.length !== 4) {
    return false;
  }
  const [first, second, third, fourth] = parts.map((part) => Number.parseInt(part, 10));
  if (
    first === undefined ||
    second === undefined ||
    third === undefined ||
    fourth === undefined ||
    [first, second, third, fourth].some((part) => !Number.isInteger(part) || part < 0 || part > 255)
  ) {
    return false;
  }
  return first === 100 && second >= 64 && second <= 127;
}

export const parseTailscaleStatus = (
  rawStatusJson: string,
): Effect.Effect<TailscaleStatus, TailscaleStatusParseError> =>
  decodeTailscaleStatusJson(rawStatusJson).pipe(
    Effect.mapError((cause) => new TailscaleStatusParseError({ cause })),
    Effect.map((parsed) => {
      const rawIps = parsed.Self?.TailscaleIPs;
      const tailnetIpv4Addresses: Array<string> = [];
      if (Array.isArray(rawIps)) {
        for (const address of rawIps) {
          if (typeof address === "string" && isTailscaleIpv4Address(address)) {
            tailnetIpv4Addresses.push(address);
          }
        }
      }

      const capMap = parsed.Self?.CapMap;
      return {
        running: parsed.BackendState === undefined ? null : parsed.BackendState === "Running",
        magicDnsName: normalizeMagicDnsName(parsed),
        tailnetIpv4Addresses,
        httpsServeEnabled:
          typeof capMap === "object" && capMap !== null && !Array.isArray(capMap)
            ? Object.hasOwn(capMap, "https")
            : null,
      };
    }),
  );

const readTailscaleOutput = Effect.fn("tailscale.readTailscaleOutput")(function* (
  subcommand: "status" | "serve" | "debug",
  args: readonly string[],
  timeoutInput: Duration.Input = TAILSCALE_STATUS_TIMEOUT,
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const hostPlatform = yield* HostProcess.Platform;
  const executable = tailscaleCommandForPlatform(hostPlatform);
  const commandContext = {
    executable,
    subcommand,
    argumentCount: args.length,
  };
  const timeout = Duration.fromInputUnsafe(timeoutInput);
  const command = ChildProcess.make(executable, [...args], {
    forceKillAfter: TAILSCALE_KILL_GRACE,
  });
  return yield* Effect.gen(function* () {
    const child = yield* spawner.spawn(command).pipe(
      Effect.mapError((cause) => new TailscaleCommandSpawnError({ ...commandContext, cause })),
      // Spawning can also fail as a defect rather than a typed error - a
      // non-directory entry on PATH makes node throw ENOTDIR synchronously.
      // `mapError` never sees that, so it would escape as an uncaught error.
      Effect.catchDefect((cause) =>
        Effect.fail(new TailscaleCommandSpawnError({ ...commandContext, cause })),
      ),
    );
    const [stdout, stderr, exitCode] = yield* Effect.all(
      [
        collectStdout(child.stdout),
        collectStderr(child.stderr),
        child.exitCode.pipe(Effect.map(Number)),
      ],
      { concurrency: "unbounded" },
    ).pipe(
      Effect.mapError((cause) => new TailscaleCommandOutputError({ ...commandContext, cause })),
    );
    if (exitCode !== 0) {
      return yield* new TailscaleCommandExitError({
        ...commandContext,
        exitCode,
        stdoutLength: stdout.length,
        stderrLength: stderr.length,
        ...(stderrDiagnosticOf(stderr) !== undefined
          ? { stderrDiagnostic: stderrDiagnosticOf(stderr) }
          : {}),
      });
    }
    return stdout;
  }).pipe(
    Effect.scoped,
    Effect.timeout(timeout),
    Effect.catchTags({
      TimeoutError: (cause) =>
        Effect.fail(
          new TailscaleCommandTimeoutError({
            ...commandContext,
            timeoutMs: Duration.toMillis(timeout),
            cause,
          }),
        ),
    }),
  );
});

export const readTailscaleStatus = readTailscaleOutput("status", ["status", "--json"]).pipe(
  Effect.flatMap(parseTailscaleStatus),
);

const TailscaleExitNodeJson = Schema.Struct({
  ExitNodeStatus: Schema.optional(Schema.Struct({ Online: Schema.optional(Schema.Unknown) })),
  Peer: Schema.optional(
    Schema.Record(
      Schema.String,
      Schema.Struct({
        ExitNode: Schema.optional(Schema.Unknown),
        HostName: Schema.optional(Schema.Unknown),
        DNSName: Schema.optional(Schema.Unknown),
      }),
    ),
  ),
});

const decodeTailscaleExitNodeJson = Schema.decodeEffect(
  Schema.fromJsonString(TailscaleExitNodeJson),
);

export interface TailscaleExitNode {
  readonly name: string | null;
  readonly online: boolean;
}

/**
 * `ExitNodeStatus` is present only while an exit node is in use, but it has no
 * name. The name comes from the peer marked `ExitNode: true`.
 */
export const parseTailscaleExitNode = (
  rawStatusJson: string,
): Effect.Effect<TailscaleExitNode | null, TailscaleStatusParseError> =>
  decodeTailscaleExitNodeJson(rawStatusJson).pipe(
    Effect.mapError((cause) => new TailscaleStatusParseError({ cause })),
    Effect.map((parsed) => {
      if (parsed.ExitNodeStatus === undefined) return null;
      const peer = Object.values(parsed.Peer ?? {}).find(
        (candidate) => candidate.ExitNode === true,
      );
      // The DNS label is the tailnet machine name; HostName is the OS name and ignores renames.
      const dnsLabel = typeof peer?.DNSName === "string" ? (peer.DNSName.split(".")[0] ?? "") : "";
      const hostName = typeof peer?.HostName === "string" ? peer.HostName.trim() : "";
      return {
        name: dnsLabel || hostName || null,
        online: parsed.ExitNodeStatus.Online === true,
      };
    }),
  );

export const readTailscaleExitNode = readTailscaleOutput("status", ["status", "--json"]).pipe(
  Effect.flatMap(parseTailscaleExitNode),
);

const TailscalePrefsJson = Schema.Struct({
  RunSSH: Schema.optional(Schema.Unknown),
  WantRunning: Schema.optional(Schema.Unknown),
});

const decodeTailscalePrefsJson = Schema.decodeEffect(Schema.fromJsonString(TailscalePrefsJson));

/**
 * `tailscale status --json` does not report this for the local node. `tailscale
 * down` clears WantRunning but keeps RunSSH, so check both.
 */
export const parseTailscaleSshEnabled = (
  rawPrefsJson: string,
): Effect.Effect<boolean, TailscaleStatusParseError> =>
  decodeTailscalePrefsJson(rawPrefsJson).pipe(
    Effect.mapError((cause) => new TailscaleStatusParseError({ cause })),
    Effect.map((prefs) => prefs.RunSSH === true && prefs.WantRunning !== false),
  );

export const readTailscaleSshEnabled = readTailscaleOutput("debug", ["debug", "prefs"]).pipe(
  Effect.flatMap(parseTailscaleSshEnabled),
);

export function buildTailscaleHttpsBaseUrl(input: {
  readonly magicDnsName: string;
  readonly servePort?: number;
}): string {
  const url = new URL(`https://${input.magicDnsName}`);
  const servePort = input.servePort ?? DEFAULT_TAILSCALE_SERVE_PORT;
  if (servePort !== DEFAULT_TAILSCALE_SERVE_PORT) {
    url.port = String(servePort);
  }
  url.pathname = "/";
  return url.toString();
}

const runTailscaleCommand = Effect.fn("tailscale.runTailscaleCommand")(function* (
  args: readonly string[],
  timeoutInput: Duration.Input,
): Effect.fn.Return<void, TailscaleCommandError, ChildProcessSpawner.ChildProcessSpawner> {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const hostPlatform = yield* HostProcess.Platform;
  const executable = tailscaleCommandForPlatform(hostPlatform);
  const commandContext = {
    executable,
    subcommand: "serve" as const,
    argumentCount: args.length,
  };
  const timeout = Duration.fromInputUnsafe(timeoutInput);
  return yield* Effect.gen(function* () {
    const child = yield* spawner
      .spawn(ChildProcess.make(executable, args, { forceKillAfter: TAILSCALE_KILL_GRACE }))
      .pipe(
        Effect.mapError((cause) => new TailscaleCommandSpawnError({ ...commandContext, cause })),
        Effect.catchDefect((cause) =>
          Effect.fail(new TailscaleCommandSpawnError({ ...commandContext, cause })),
        ),
      );
    // An unread stdout pipe fills on a long success summary and blocks the child before it exits.
    const [, stderr, exitCode] = yield* Effect.all(
      [
        Stream.runDrain(child.stdout),
        collectStderr(child.stderr),
        child.exitCode.pipe(Effect.map(Number)),
      ],
      { concurrency: "unbounded" },
    ).pipe(
      Effect.mapError((cause) => new TailscaleCommandOutputError({ ...commandContext, cause })),
    );
    if (exitCode !== 0) {
      return yield* new TailscaleCommandExitError({
        ...commandContext,
        exitCode,
        stderrLength: stderr.length,
        ...(stderrDiagnosticOf(stderr) !== undefined
          ? { stderrDiagnostic: stderrDiagnosticOf(stderr) }
          : {}),
      });
    }
  }).pipe(
    Effect.scoped,
    Effect.timeout(timeout),
    Effect.catchTags({
      TimeoutError: (cause) =>
        Effect.fail(
          new TailscaleCommandTimeoutError({
            ...commandContext,
            timeoutMs: Duration.toMillis(timeout),
            cause,
          }),
        ),
    }),
  );
});

export class TailscaleServeHttpsDisabledError extends Schema.TaggedError<TailscaleServeHttpsDisabledError>()(
  "TailscaleServeHttpsDisabledError",
  {},
) {
  override get message(): string {
    return "Tailscale Serve needs HTTPS enabled on the tailnet. Enable HTTPS certificates at https://login.tailscale.com/admin/dns.";
  }
}

export const ensureTailscaleServe = Effect.fn("tailscale.ensureTailscaleServe")(function* (input: {
  readonly localPort: number;
  readonly servePort?: number;
  readonly localHost?: string;
}): Effect.fn.Return<
  void,
  TailscaleCommandError | TailscaleServeHttpsDisabledError,
  ChildProcessSpawner.ChildProcessSpawner
> {
  // Without the capability `tailscale serve` prints an enablement notice and exits 0, or blocks on
  // it, having configured nothing either way.
  const status = yield* Effect.option(readTailscaleStatus);
  if (Option.isSome(status) && status.value.httpsServeEnabled === false) {
    return yield* new TailscaleServeHttpsDisabledError();
  }
  const servePort = input.servePort ?? DEFAULT_TAILSCALE_SERVE_PORT;
  const localHost = input.localHost ?? "127.0.0.1";
  const args = ["serve", "--bg", `--https=${servePort}`, `http://${localHost}:${input.localPort}`];
  return yield* runTailscaleCommand(args, TAILSCALE_SERVE_TIMEOUT);
});

/** A Serve route: a web handler at `mount` on `servePort`, or a TCP forward without one. */
export interface TailscaleServeRoute {
  readonly servePort: number;
  readonly mount?: string;
  /** The machine name a web route serves under. */
  readonly host?: string;
  /** A target, such as a name, that may dial this server or another service on the same port. */
  readonly ambiguous?: string;
  /** The Tailscale Service it belongs to, or `foreground` for a `tailscale serve` still running. */
  readonly owner?: string;
}

/**
 * The `tailscale` arguments that turn `route` off; a foreground route has none, since it ends with
 * its command. A web route names its path: without one the CLI removes every handler on the port,
 * and answers its own confirmation prompt with yes when nobody is there to answer.
 */
export const tailscaleServeOffArgs = (
  route: TailscaleServeRoute,
): ReadonlyArray<string> | undefined =>
  route.owner === "foreground"
    ? undefined
    : [
        "serve",
        ...(route.owner === undefined ? [] : [`--service=${route.owner}`]),
        ...(route.mount === undefined
          ? [`--tcp=${route.servePort}`]
          : [`--https=${route.servePort}`, `--set-path=${route.mount}`]),
        "off",
      ];

/** Removes the web handler at `mount` on `servePort`, the root one `ensureTailscaleServe` adds by default. */
export const disableTailscaleServe = Effect.fn("tailscale.disableTailscaleServe")(function* (
  input: {
    readonly servePort?: number;
    readonly mount?: string;
  } = {},
): Effect.fn.Return<void, TailscaleCommandError, ChildProcessSpawner.ChildProcessSpawner> {
  return yield* runTailscaleCommand(
    tailscaleServeOffArgs({
      servePort: input.servePort ?? DEFAULT_TAILSCALE_SERVE_PORT,
      mount: input.mount ?? "/",
    })!,
    TAILSCALE_SERVE_TIMEOUT,
  );
});

/** Removes a TCP forward on `servePort`; one port holds one forward, so nothing else goes. */
export const disableTailscaleServeTcp = (servePort: number) =>
  runTailscaleCommand(tailscaleServeOffArgs({ servePort })!, TAILSCALE_SERVE_TIMEOUT);

const TailscaleServeConfigJson = Schema.Struct({
  TCP: Schema.optional(
    Schema.Record(Schema.String, Schema.Struct({ TCPForward: Schema.optional(Schema.String) })),
  ),
  Web: Schema.optional(
    Schema.Record(
      Schema.String,
      Schema.Struct({
        Handlers: Schema.optional(
          Schema.Record(Schema.String, Schema.Struct({ Proxy: Schema.optional(Schema.String) })),
        ),
      }),
    ),
  ),
});
const TailscaleServeStatusJson = Schema.Struct({
  ...TailscaleServeConfigJson.fields,
  // A Tailscale Service's routes, and those of each `tailscale serve` still running in the foreground.
  Services: Schema.optional(Schema.Record(Schema.String, TailscaleServeConfigJson)),
  Foreground: Schema.optional(Schema.Record(Schema.String, TailscaleServeConfigJson)),
});
// A node without any Serve configuration prints `null`.
const decodeTailscaleServeStatusJson = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.NullOr(TailscaleServeStatusJson)),
);

/**
 * Whether a proxy to `hostname` dials `bindHost`. `0.0.0.0` reaches 127.0.0.1. `[::]` may reach
 * either loopback, since Go dials `::` and then 0.0.0.0 (golang/go#18806), and a name such as
 * `localhost` may resolve to whatever the server binds.
 */
const reaches = (hostname: string, bindHost: string): "exact" | "either" | undefined => {
  let address = normalizeHostname(hostname);
  // Compare IPv6 by value: 0:0:0:0:0:ffff:7f00:1 is ::ffff:7f00:1.
  if (address.includes(":") && URL.canParse(`http://[${address}]`)) {
    address = normalizeHostname(new URL(`http://[${address}]`).hostname);
  }
  // An IPv4-mapped address can be written as hex, such as ::ffff:7f00:1 for 127.0.0.1.
  const mapped = /^::ffff:([\da-f]{1,4}):([\da-f]{1,4})$/u.exec(address);
  if (mapped !== null) {
    const high = Number.parseInt(mapped[1]!, 16);
    const low = Number.parseInt(mapped[2]!, 16);
    address = [high >>> 8, high & 0xff, low >>> 8, low & 0xff].join(".");
  } else if (address.startsWith("::ffff:")) {
    address = address.slice("::ffff:".length);
  }
  // Strict, as Go's ParseIP is; anything else, such as `127.1` or `box.1`, goes to the resolver.
  const literal =
    address.includes(":") ||
    /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?!$)|$)){4}$/u.test(address);
  if (!literal) return "either";
  if (address === "::")
    return bindHost === "127.0.0.1" || bindHost === "::1" ? "either" : undefined;
  return (address === "0.0.0.0" ? "127.0.0.1" : address) === bindHost ? "exact" : undefined;
};

/** The URL Tailscale's proxy dials for a handler's `Proxy`, expanded as its `expandProxyArg` does. */
const expandProxy = (proxy: string) =>
  /^\d+$/u.test(proxy)
    ? `http://127.0.0.1:${proxy}`
    : proxy.startsWith("https+insecure://")
      ? `https://${proxy.slice("https+insecure://".length)}`
      : /^(?:https?:\/\/|unix:)/u.test(proxy)
        ? proxy
        : `http://${proxy}`;

/**
 * The host and port a proxy target dials, read as Go's url.Parse reads it rather than as a WHATWG
 * URL, which rejects `box.1` and rewrites `127.1`; none for a Unix socket.
 */
const dialedHostPort = (url: string) => {
  const match = /^(https?|tcp):\/\/(?:[^@/?#]*@)?(\[[^\]]*\]|[^/?#:]*)(?::(\d*))?/iu.exec(url);
  if (match === null) return undefined;
  const [, scheme = "", host = "", port] = match;
  return { host, port: port || (scheme.toLowerCase() === "https" ? "443" : "80") };
};

const reachesTarget = (url: string, target: { readonly host: string; readonly port: number }) => {
  const dialed = dialedHostPort(url);
  // Go reads the port as a decimal number, so 03773 is 3773.
  if (dialed === undefined || Number(dialed.port) !== target.port) return undefined;
  const reach = reaches(dialed.host, target.host);
  return reach === undefined ? undefined : { reach, hostname: dialed.host };
};

/**
 * The Serve routes that forward to the server bound at `target`, or undefined when the status
 * cannot be read.
 */
export const parseTailscaleServeRoutesTo = (
  rawServeStatusJson: string,
  target: { readonly host: string; readonly port: number },
): ReadonlyArray<TailscaleServeRoute> | undefined => {
  const status = decodeTailscaleServeStatusJson(rawServeStatusJson);
  if (Option.isNone(status)) return undefined;
  const routesIn = (
    config: typeof TailscaleServeConfigJson.Type | undefined,
    owner?: string,
  ): ReadonlyArray<TailscaleServeRoute> => {
    const scope = owner === undefined ? {} : { owner };
    const reached = (url: string) => {
      const found = reachesTarget(url, target);
      if (found === undefined) return undefined;
      return found.reach === "either" ? { ambiguous: found.hostname } : {};
    };
    const tcp = Object.entries(config?.TCP ?? {}).flatMap(([port, handler]) => {
      const reach =
        handler.TCPForward === undefined || handler.TCPForward.startsWith("unix:")
          ? undefined
          : reached(`tcp://${handler.TCPForward}`);
      return reach !== undefined && Number.isInteger(Number(port))
        ? [{ servePort: Number(port), ...reach, ...scope }]
        : [];
    });
    const web = Object.entries(config?.Web ?? {}).flatMap(([hostPort, site]) => {
      const separator = hostPort.lastIndexOf(":");
      const servePort = Number(hostPort.slice(separator + 1));
      if (!Number.isInteger(servePort)) return [];
      const host = hostPort.slice(0, separator);
      return Object.entries(site.Handlers ?? {}).flatMap(([mount, handler]) => {
        const reach = handler.Proxy === undefined ? undefined : reached(expandProxy(handler.Proxy));
        return reach === undefined ? [] : [{ servePort, mount, host, ...reach, ...scope }];
      });
    });
    return [...tcp, ...web];
  };
  return [
    ...routesIn(status.value ?? undefined),
    ...Object.entries(status.value?.Services ?? {}).flatMap(([name, service]) =>
      routesIn(service, name),
    ),
    ...Object.values(status.value?.Foreground ?? {}).flatMap((session) =>
      routesIn(session, "foreground"),
    ),
  ];
};

/** The Serve routes that forward to the server bound at `target` on this machine. */
export const readTailscaleServeRoutesTo = (target: {
  readonly host: string;
  readonly port: number;
}) =>
  readTailscaleOutput("serve", ["serve", "status", "--json"]).pipe(
    Effect.flatMap((status) => {
      const routes = parseTailscaleServeRoutesTo(status, target);
      return routes === undefined
        ? Effect.fail(new TailscaleStatusParseError({ cause: "unreadable serve status" }))
        : Effect.succeed(routes);
    }),
  );

/** A handler at the root of a Serve port: this server's, or another with the loopback port it dials. */
export type TailscaleServeRootHolder =
  | { readonly ours: true }
  | { readonly ours: false; readonly loopback?: { readonly host: string; readonly port: number } };

/**
 * What answers at the root of `servePort` outside any Tailscale Service, where
 * `ensureTailscaleServe` publishes, or undefined when the status cannot be read.
 */
export const parseTailscaleServeRootHolders = (
  rawServeStatusJson: string,
  servePort: number,
  target: { readonly host: string; readonly port: number },
): ReadonlyArray<TailscaleServeRootHolder> | undefined => {
  const status = decodeTailscaleServeStatusJson(rawServeStatusJson);
  if (Option.isNone(status)) return undefined;
  const config = status.value ?? undefined;
  const tcp: ReadonlyArray<TailscaleServeRootHolder> =
    config?.TCP?.[String(servePort)]?.TCPForward === undefined ? [] : [{ ours: false }];
  const web = Object.entries(config?.Web ?? {}).flatMap(
    ([hostPort, site]): ReadonlyArray<TailscaleServeRootHolder> => {
      const root = site.Handlers?.["/"];
      if (Number(hostPort.slice(hostPort.lastIndexOf(":") + 1)) !== servePort || root === undefined)
        return [];
      if (root.Proxy === undefined) return [{ ours: false }];
      const url = expandProxy(root.Proxy);
      if (reachesTarget(url, target) !== undefined) return [{ ours: true }];
      const dialed = dialedHostPort(url);
      return [
        dialed !== undefined && isLocalLoopbackHost(dialed.host)
          ? {
              ours: false,
              loopback: { host: normalizeHostname(dialed.host), port: Number(dialed.port) },
            }
          : { ours: false },
      ];
    },
  );
  return [...tcp, ...web];
};

const readTailscaleServeRootHolders = (
  servePort: number,
  target: { readonly host: string; readonly port: number },
) =>
  readTailscaleOutput("serve", ["serve", "status", "--json"]).pipe(
    Effect.flatMap((status) => {
      const holders = parseTailscaleServeRootHolders(status, servePort, target);
      return holders === undefined
        ? Effect.fail(new TailscaleStatusParseError({ cause: "unreadable serve status" }))
        : Effect.succeed(holders);
    }),
  );

/**
 * Who holds the root of `servePort`: nobody, the server at `target`, only dead loopback ports (an
 * unclean exit leaves one), or another live server or app, whose route must be left alone.
 */
export const readTailscaleServeRootHolder = Effect.fn("tailscale.readTailscaleServeRootHolder")(
  function* (servePort: number, target: { readonly host: string; readonly port: number }) {
    const net = yield* NetService.NetService;
    const holders = yield* readTailscaleServeRootHolders(servePort, target);
    if (holders.length === 0) return "none" as const;
    if (holders.some((holder) => holder.ours)) return "ours" as const;
    const live = yield* Effect.forEach(holders, (holder) =>
      holder.ours || holder.loopback === undefined
        ? Effect.succeed(true)
        : net.hasListenerOnHost(holder.loopback.port, holder.loopback.host),
    );
    return live.includes(true) ? ("other" as const) : ("dead" as const);
  },
);

export const probeTailscaleHttpsEndpoint = Effect.fn("tailscale.probeTailscaleHttpsEndpoint")(
  function* (input: {
    readonly baseUrl: string;
    readonly environmentId: string;
    readonly timeout?: Duration.Input;
  }) {
    const client = yield* HttpClient.HttpClient;
    const descriptor = yield* Effect.gen(function* () {
      const url = new URL("/.well-known/t3/environment", input.baseUrl);
      const response = yield* client
        .execute(HttpClientRequest.get(url.toString()))
        .pipe(Effect.flatMap(HttpClientResponse.filterStatusOk));
      // Another app or another Lunax server can hold the Serve port; only our own descriptor counts.
      return yield* HttpClientResponse.schemaBodyJson(ExecutionEnvironmentDescriptor)(response);
    }).pipe(Effect.timeoutOption(input.timeout ?? TAILSCALE_PROBE_TIMEOUT));

    return Option.isSome(descriptor) && descriptor.value.environmentId === input.environmentId;
  },
  Effect.orElseSucceed(() => false),
);

export type TailscaleServeStatusErrorCode =
  | TailscaleStderrDiagnostic
  | "not-installed"
  | "https-disabled"
  | "timeout"
  | "parse-error"
  | "invalid-port";

export interface TailscaleServeHttpsOptions {
  readonly localPort?: number | undefined;
  readonly localHost?: string | undefined;
  readonly servePort?: number | undefined;
  readonly mount?: string | undefined;
}

export interface TailscaleServeHttpsStatus {
  readonly installed: boolean;
  readonly running: boolean;
  readonly loggedIn: boolean;
  readonly httpsCapabilityEnabled: boolean | null;
  readonly magicDnsName: string | null;
  readonly tailnetIpv4Addresses: readonly string[];
  readonly serveActive: boolean;
  readonly httpsUrl: string | null;
  readonly servePort: number;
  readonly mount: string;
  readonly targetUrl: string | null;
  readonly matchesLocalTarget: boolean;
  readonly errorCode: TailscaleServeStatusErrorCode | null;
  readonly errorMessage: string | null;
}

export class TailscaleServeInvalidPortError extends Schema.TaggedError<TailscaleServeInvalidPortError>()(
  "TailscaleServeInvalidPortError",
  { port: Schema.Number },
) {
  override get message(): string {
    return `Invalid local port for Tailscale Serve: ${String(this.port)}. Expected an integer between 1 and 65535.`;
  }
}

const TAILSCALE_TS_NET_HTTPS_URL_PATTERN =
  /https:\/\/([a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.ts\.net)(?::(\d{1,5}))?(?:\/[^\s"'<>]*)?/iu;

const normalizeHttpsOrigin = (host: string, servePort: number): string | null => {
  const trimmedHost = host.trim().replace(/\.$/u, "");
  if (trimmedHost.length === 0) return null;
  try {
    const base = buildTailscaleHttpsBaseUrl({ magicDnsName: trimmedHost, servePort });
    return new URL(base).origin;
  } catch {
    return null;
  }
};

/**
 * Extracts a live `https://<node>.ts.net` origin from either `tailscale serve status --json`
 * output or the human-readable output of `tailscale serve --bg ...`.
 */
export function parseTailscaleServeHttpsUrl(
  rawOutput: string,
  options: { readonly servePort?: number | undefined; readonly mount?: string | undefined } = {},
): string | null {
  const trimmed = rawOutput.trim();
  if (trimmed.length === 0) return null;

  const preferredPort = options.servePort ?? DEFAULT_TAILSCALE_SERVE_PORT;
  const preferredMount = options.mount ?? "/";
  const decoded = decodeTailscaleServeStatusJson(trimmed);
  if (Option.isSome(decoded) && decoded.value !== null) {
    const webEntries = Object.entries(decoded.value.Web ?? {});
    let fallbackUrl: string | null = null;
    for (const [hostPort, site] of webEntries) {
      const separator = hostPort.lastIndexOf(":");
      if (separator <= 0) continue;
      const host = hostPort.slice(0, separator);
      const port = Number(hostPort.slice(separator + 1));
      if (!Number.isInteger(port) || port <= 0 || port > 65535) continue;
      const handlers = site.Handlers ?? {};
      if (Object.keys(handlers).length === 0) continue;
      const url = normalizeHttpsOrigin(host, port);
      if (url === null) continue;
      if (port === preferredPort && Object.hasOwn(handlers, preferredMount)) {
        return url;
      }
      fallbackUrl ??= url;
    }
    if (fallbackUrl !== null) return fallbackUrl;
  }

  const match = TAILSCALE_TS_NET_HTTPS_URL_PATTERN.exec(trimmed);
  if (match === null) return null;
  const host = match[1];
  const parsedPort =
    match[2] !== undefined ? Number.parseInt(match[2], 10) : DEFAULT_TAILSCALE_SERVE_PORT;
  if (host === undefined || !Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
    return null;
  }
  return normalizeHttpsOrigin(host, parsedPort);
}

/**
 * Combines `tailscale status --json` and `tailscale serve status --json` into a normalized
 * one-click status snapshot.
 */
export function parseTailscaleServeHttpsStatus(input: {
  readonly status: TailscaleStatus | null;
  readonly rawServeStatusJson: string | null;
  readonly localPort?: number | undefined;
  readonly localHost?: string | undefined;
  readonly servePort?: number | undefined;
  readonly mount?: string | undefined;
  readonly fallbackHttpsUrl?: string | null | undefined;
}): TailscaleServeHttpsStatus {
  const servePort = input.servePort ?? DEFAULT_TAILSCALE_SERVE_PORT;
  const mount = input.mount ?? "/";
  const localHost = normalizeHostname(input.localHost ?? "127.0.0.1");
  const target =
    input.localPort !== undefined ? { host: localHost, port: input.localPort } : undefined;
  const status = input.status;

  let matchedHttpsUrl: string | null = null;
  let matchedTargetUrl: string | null = null;
  let matchesLocalTarget = false;
  let anyPortHttpsUrl: string | null = null;
  let anyPortTargetUrl: string | null = null;
  let parseError = false;

  if (input.rawServeStatusJson !== null && input.rawServeStatusJson.trim().length > 0) {
    const decoded = decodeTailscaleServeStatusJson(input.rawServeStatusJson);
    if (Option.isNone(decoded)) {
      parseError = true;
    } else if (decoded.value !== null) {
      for (const [hostPort, site] of Object.entries(decoded.value.Web ?? {})) {
        const separator = hostPort.lastIndexOf(":");
        if (separator <= 0) continue;
        const host = hostPort.slice(0, separator);
        const port = Number(hostPort.slice(separator + 1));
        if (port !== servePort) continue;
        const handler = site.Handlers?.[mount];
        if (handler === undefined) continue;
        const origin = normalizeHttpsOrigin(host, port);
        const proxyUrl = handler.Proxy !== undefined ? expandProxy(handler.Proxy) : null;
        if (origin !== null && anyPortHttpsUrl === null) {
          anyPortHttpsUrl = origin;
          anyPortTargetUrl = proxyUrl;
        }
        if (
          target !== undefined &&
          proxyUrl !== null &&
          reachesTarget(proxyUrl, target) !== undefined
        ) {
          matchedHttpsUrl = origin;
          matchedTargetUrl = proxyUrl;
          matchesLocalTarget = true;
          break;
        }
      }
    }
  }

  const httpsUrl = matchedHttpsUrl ?? anyPortHttpsUrl ?? input.fallbackHttpsUrl ?? null;
  const targetUrl = matchedTargetUrl ?? anyPortTargetUrl;
  const serveActive = httpsUrl !== null;

  return {
    installed: true,
    running: status?.running !== false,
    loggedIn: true,
    httpsCapabilityEnabled: status?.httpsServeEnabled ?? null,
    magicDnsName: status?.magicDnsName ?? null,
    tailnetIpv4Addresses: status?.tailnetIpv4Addresses ?? [],
    serveActive,
    httpsUrl,
    servePort,
    mount,
    targetUrl,
    matchesLocalTarget: matchesLocalTarget || (target === undefined && serveActive),
    errorCode: parseError ? "parse-error" : null,
    errorMessage: parseError ? "Could not parse tailscale serve status JSON." : null,
  };
}

const mapCommandErrorToServeStatus = (
  error: TailscaleCommandError | TailscaleStatusParseError,
  options: {
    readonly servePort: number;
    readonly mount: string;
    readonly status?: TailscaleStatus;
  },
): TailscaleServeHttpsStatus => {
  const base: TailscaleServeHttpsStatus = {
    installed: true,
    running: options.status?.running ?? false,
    loggedIn: true,
    httpsCapabilityEnabled: options.status?.httpsServeEnabled ?? null,
    magicDnsName: options.status?.magicDnsName ?? null,
    tailnetIpv4Addresses: options.status?.tailnetIpv4Addresses ?? [],
    serveActive: false,
    httpsUrl: null,
    servePort: options.servePort,
    mount: options.mount,
    targetUrl: null,
    matchesLocalTarget: false,
    errorCode: "unknown",
    errorMessage: error.message,
  };

  switch (error._tag) {
    case "TailscaleCommandSpawnError":
      return {
        ...base,
        installed: false,
        running: false,
        loggedIn: false,
        errorCode: "not-installed",
        errorMessage: "Tailscale CLI was not found on PATH.",
      };
    case "TailscaleCommandTimeoutError":
      return {
        ...base,
        errorCode: "timeout",
        errorMessage: error.message,
      };
    case "TailscaleStatusParseError":
      return {
        ...base,
        errorCode: "parse-error",
        errorMessage: error.message,
      };
    case "TailscaleCommandExitError": {
      const diagnostic = error.stderrDiagnostic ?? "unknown";
      return {
        ...base,
        running: diagnostic !== "not-running" && (options.status?.running ?? true),
        loggedIn: diagnostic !== "not-logged-in",
        errorCode: diagnostic,
        errorMessage:
          diagnostic === "not-running"
            ? "Tailscale daemon is not running."
            : diagnostic === "not-logged-in"
              ? "Tailscale is not logged in. Run `tailscale up` to authenticate."
              : diagnostic === "permission-denied"
                ? "Permission denied by Tailscale. Set your user as Tailscale operator or run with elevated privileges."
                : error.message,
      };
    }
    case "TailscaleCommandOutputError":
      return {
        ...base,
        errorCode: "unknown",
        errorMessage: error.message,
      };
  }
};

/**
 * Inspects Tailscale daemon state and live `tailscale serve status --json` configuration without
 * failing on missing CLI, logged-out tailnet, or stopped daemon.
 */
export const getServeStatus = Effect.fn("tailscale.getServeStatus")(function* (
  options: TailscaleServeHttpsOptions = {},
): Effect.fn.Return<TailscaleServeHttpsStatus, never, ChildProcessSpawner.ChildProcessSpawner> {
  const servePort = options.servePort ?? DEFAULT_TAILSCALE_SERVE_PORT;
  const mount = options.mount ?? "/";

  const statusResult = yield* readTailscaleStatus.pipe(Effect.result);
  if (statusResult._tag === "Failure") {
    return mapCommandErrorToServeStatus(statusResult.failure, { servePort, mount });
  }
  const status = statusResult.success;
  if (status.running === false) {
    return {
      installed: true,
      running: false,
      loggedIn: status.magicDnsName !== null,
      httpsCapabilityEnabled: status.httpsServeEnabled,
      magicDnsName: status.magicDnsName,
      tailnetIpv4Addresses: status.tailnetIpv4Addresses,
      serveActive: false,
      httpsUrl: null,
      servePort,
      mount,
      targetUrl: null,
      matchesLocalTarget: false,
      errorCode: "not-running",
      errorMessage: "Tailscale is stopped. Run `tailscale up` to connect your tailnet.",
    };
  }

  const serveResult = yield* readTailscaleOutput("serve", ["serve", "status", "--json"]).pipe(
    Effect.result,
  );
  if (serveResult._tag === "Failure") {
    return mapCommandErrorToServeStatus(serveResult.failure, { servePort, mount, status });
  }

  return parseTailscaleServeHttpsStatus({
    status,
    rawServeStatusJson: serveResult.success,
    localPort: options.localPort,
    localHost: options.localHost,
    servePort,
    mount,
  });
});

/**
 * One-click helper wrapping `tailscale serve --bg --https=<servePort> http://127.0.0.1:<localPort>`
 * and returning the live `https://<node>.ts.net` Serve status snapshot.
 */
export const enableTailscaleServeHttps = Effect.fn("tailscale.enableTailscaleServeHttps")(
  function* (
    localPort: number,
    options: Omit<TailscaleServeHttpsOptions, "localPort"> = {},
  ): Effect.fn.Return<
    TailscaleServeHttpsStatus,
    TailscaleCommandError | TailscaleServeHttpsDisabledError | TailscaleServeInvalidPortError,
    ChildProcessSpawner.ChildProcessSpawner
  > {
    if (!Number.isInteger(localPort) || localPort < 1 || localPort > 65535) {
      return yield* new TailscaleServeInvalidPortError({ port: localPort });
    }
    const servePort = options.servePort ?? DEFAULT_TAILSCALE_SERVE_PORT;
    const mount = options.mount ?? "/";
    const localHost = options.localHost ?? "127.0.0.1";

    const status = yield* Effect.option(readTailscaleStatus);
    if (Option.isSome(status) && status.value.httpsServeEnabled === false) {
      return yield* new TailscaleServeHttpsDisabledError();
    }

    const args = [
      "serve",
      "--bg",
      `--https=${servePort}`,
      ...(mount !== "/" ? [`--set-path=${mount}`] : []),
      `http://${localHost}:${localPort}`,
    ];
    const serveStdout = yield* readTailscaleOutput("serve", args, TAILSCALE_SERVE_TIMEOUT);
    const stdoutUrl = parseTailscaleServeHttpsUrl(serveStdout, { servePort, mount });
    const liveStatus = yield* getServeStatus({ localPort, localHost, servePort, mount });

    if (liveStatus.serveActive && liveStatus.httpsUrl !== null) {
      return liveStatus;
    }

    const magicDnsName =
      liveStatus.magicDnsName ?? (Option.isSome(status) ? status.value.magicDnsName : null);
    const fallbackUrl =
      stdoutUrl ?? (magicDnsName !== null ? normalizeHttpsOrigin(magicDnsName, servePort) : null);
    return {
      ...liveStatus,
      magicDnsName,
      serveActive: fallbackUrl !== null,
      httpsUrl: fallbackUrl,
      targetUrl: liveStatus.targetUrl ?? `http://${localHost}:${localPort}`,
      matchesLocalTarget: fallbackUrl !== null,
    };
  },
);

/**
 * One-click helper to turn off Tailscale Serve HTTPS on `servePort` (default 443) and return the
 * refreshed status snapshot. Idempotent when no handler is configured.
 */
export const disableTailscaleServeHttps = Effect.fn("tailscale.disableTailscaleServeHttps")(
  function* (
    options: TailscaleServeHttpsOptions = {},
  ): Effect.fn.Return<
    TailscaleServeHttpsStatus,
    TailscaleCommandError,
    ChildProcessSpawner.ChildProcessSpawner
  > {
    const servePort = options.servePort ?? DEFAULT_TAILSCALE_SERVE_PORT;
    const mount = options.mount ?? "/";
    yield* disableTailscaleServe({ servePort, mount }).pipe(
      Effect.catchIf(
        (error) =>
          error._tag === "TailscaleCommandExitError" &&
          error.stderrDiagnostic === "no-existing-handler",
        () => Effect.void,
      ),
    );
    return yield* getServeStatus({ ...options, servePort, mount });
  },
);
