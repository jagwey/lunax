import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";

import * as LunaxCloudHubService from "./LunaxCloudHubService.ts";

const LUNAX_CLOUD_ROUTE_PREFIX = "/api/lunax/cloud";
const NO_STORE_HEADERS = { "cache-control": "no-store" } as const;

const StartOAuthBodySchema = Schema.Struct({
  hubUrl: Schema.optional(Schema.String),
});

const TunnelToggleBodySchema = Schema.Struct({
  enabled: Schema.Boolean,
});

const BridgeMintBodySchema = Schema.Struct({
  clientKind: Schema.optional(Schema.String),
});

const decodeStartOAuthBody = Schema.decodeUnknownEffect(
  Schema.fromJsonString(StartOAuthBodySchema),
);
const decodeTunnelToggleBody = Schema.decodeUnknownEffect(
  Schema.fromJsonString(TunnelToggleBodySchema),
);
const decodeBridgeMintBody = Schema.decodeUnknownEffect(
  Schema.fromJsonString(BridgeMintBodySchema),
);

const jsonResponse = (body: unknown, status = 200): HttpServerResponse.HttpServerResponse =>
  HttpServerResponse.jsonUnsafe(body, { status, headers: NO_STORE_HEADERS });

const jsonError = (
  status: number,
  code: string,
  message: string,
): HttpServerResponse.HttpServerResponse =>
  jsonResponse({ ok: false, error: code, message }, status);

const htmlResponse = (html: string, status = 200): HttpServerResponse.HttpServerResponse =>
  HttpServerResponse.text(html, {
    status,
    contentType: "text/html; charset=utf-8",
    headers: NO_STORE_HEADERS,
  });

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function renderOAuthResultHtml(input: {
  readonly ok: boolean;
  readonly title: string;
  readonly message: string;
}): string {
  return `<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(input.title)}</title>
  <style>
    body { margin:0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background:#09090d; color:#f4f5f8; display:grid; place-items:center; min-height:100vh; }
    .card { max-width:440px; padding:28px; border-radius:16px; border:1px solid rgba(255,255,255,0.1); background:#11131b; text-align:center; }
    h1 { font-size:18px; margin:0 0 8px; }
    p { font-size:14px; color:#9aa1b2; margin:0 0 18px; }
    a { display:inline-block; padding:9px 16px; border-radius:10px; background:#e11d48; color:#fff; text-decoration:none; font-weight:600; font-size:13px; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${escapeHtml(input.title)}</h1>
    <p>${escapeHtml(input.message)}</p>
    <a href="/lunax">Lunax Kontrol Merkezine Dön</a>
  </div>
</body>
</html>`;
}

export type LunaxCloudHubRouteScope = "read" | "operate";

export interface LunaxCloudHubRouteOptions<E, R> {
  readonly authorize?: (scope: LunaxCloudHubRouteScope) => Effect.Effect<void, E, R>;
}

const handleGetStatus = Effect.gen(function* () {
  const cloudHub = yield* LunaxCloudHubService.LunaxCloudHubService;
  return jsonResponse(yield* cloudHub.getStatus);
});

const handleStartOAuth = Effect.fn("lunaxCloud.http.startOAuth")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const cloudHub = yield* LunaxCloudHubService.LunaxCloudHubService;
  const raw = yield* request.text.pipe(Effect.orElseSucceed(() => ""));
  let hubUrl: string | undefined;
  if (raw.trim().length > 0) {
    const parsed = yield* decodeStartOAuthBody(raw).pipe(Effect.result);
    if (parsed._tag === "Failure") {
      return jsonError(400, "invalid_body", "Expected JSON body with optional 'hubUrl'.");
    }
    hubUrl = parsed.success.hubUrl;
  }
  return jsonResponse(yield* cloudHub.startDesktopOAuth(hubUrl ? { hubUrl } : undefined));
});

const handlePostTunnel = Effect.fn("lunaxCloud.http.postTunnel")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const cloudHub = yield* LunaxCloudHubService.LunaxCloudHubService;
  const raw = yield* request.text.pipe(Effect.option);
  if (Option.isNone(raw)) {
    return jsonError(400, "invalid_body", "Could not read request body.");
  }
  const parsed = yield* decodeTunnelToggleBody(raw.value).pipe(Effect.result);
  if (parsed._tag === "Failure") {
    return jsonError(400, "invalid_body", "Expected JSON body with boolean 'enabled'.");
  }
  return yield* cloudHub.setTunnelEnabled(parsed.success.enabled).pipe(
    Effect.map((status) => jsonResponse(status)),
    Effect.catch((err) => Effect.succeed(jsonError(500, err.code, err.detail))),
  );
});

const handleCreatePairingLink = Effect.gen(function* () {
  const cloudHub = yield* LunaxCloudHubService.LunaxCloudHubService;
  return yield* cloudHub.createQuickTunnelPairingLink().pipe(
    Effect.map((res) => jsonResponse(res)),
    Effect.catch((err) =>
      Effect.succeed(
        jsonError(
          err.code === "tunnel_not_running" ? 409 : err.code === "tunnel_unhealthy" ? 503 : 500,
          err.code,
          err.detail,
        ),
      ),
    ),
  );
});

const handlePostSync = Effect.gen(function* () {
  const cloudHub = yield* LunaxCloudHubService.LunaxCloudHubService;
  return yield* cloudHub.syncNow.pipe(
    Effect.map((status) => jsonResponse(status)),
    Effect.catch((err) =>
      Effect.succeed(jsonError(err.code === "not_linked" ? 400 : 502, err.code, err.detail)),
    ),
  );
});

const handleDisconnect = Effect.gen(function* () {
  const cloudHub = yield* LunaxCloudHubService.LunaxCloudHubService;
  return jsonResponse(yield* cloudHub.disconnect);
});

const handleOAuthCallback = Effect.fn("lunaxCloud.http.oauthCallback")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const cloudHub = yield* LunaxCloudHubService.LunaxCloudHubService;
  const url = new URL(request.url, "http://127.0.0.1");
  const code = url.searchParams.get("code")?.trim() ?? "";
  const state = url.searchParams.get("state")?.trim() ?? "";
  if (!code || !state) {
    return htmlResponse(
      renderOAuthResultHtml({
        ok: false,
        title: "GitHub Bağlantısı Başarısız",
        message: "Eksik OAuth parametreleri (code veya state bulunamadı).",
      }),
      400,
    );
  }
  return yield* cloudHub.completeDesktopOAuth({ code, state }).pipe(
    Effect.map((done) =>
      htmlResponse(
        renderOAuthResultHtml({
          ok: true,
          title: "Lunax Cloud Bağlandı",
          message: `@${done.githubLogin} GitHub hesabı ve Cloudflare tüneli bu bilgisayarı Ana Bilgisayar (Primary PC) olarak kaydetti. Bu sekmeyi kapatabilirsin.`,
        }),
      ),
    ),
    Effect.catch((err) =>
      Effect.succeed(
        htmlResponse(
          renderOAuthResultHtml({
            ok: false,
            title: "GitHub Bağlantısı Tamamlanamadı",
            message: err.detail,
          }),
          400,
        ),
      ),
    ),
  );
});

const handleBridgeMint = Effect.fn("lunaxCloud.http.bridgeMint")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const cloudHub = yield* LunaxCloudHubService.LunaxCloudHubService;
  const timestamp = request.headers["x-lunax-hub-timestamp"] ?? "";
  const nonce = request.headers["x-lunax-hub-nonce"] ?? "";
  const signatureHex = request.headers["x-lunax-hub-signature"] ?? "";
  if (!timestamp || !nonce || !signatureHex) {
    return jsonError(401, "missing_bridge_headers", "Missing Hub bridge signature headers.");
  }

  let clientKind = "web";
  const raw = yield* request.text.pipe(Effect.orElseSucceed(() => ""));
  if (raw.trim().length > 0) {
    const parsed = yield* decodeBridgeMintBody(raw).pipe(Effect.result);
    if (parsed._tag === "Success" && parsed.success.clientKind) {
      clientKind = parsed.success.clientKind;
    }
  }

  return yield* cloudHub
    .verifyAndMintBridgePairing({
      timestamp,
      nonce,
      clientKind,
      signatureHex,
    })
    .pipe(
      Effect.map((minted) => jsonResponse(minted)),
      Effect.catch((err) => Effect.succeed(jsonError(401, err.code, err.detail))),
    );
});

export const makeLunaxCloudHubRoutes = <E = never, R = never>(
  options: LunaxCloudHubRouteOptions<E, R> = {},
) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const cloudHub = yield* LunaxCloudHubService.LunaxCloudHubService;
      const provideService = <A, E2, R2>(effect: Effect.Effect<A, E2, R2>) =>
        effect.pipe(Effect.provideService(LunaxCloudHubService.LunaxCloudHubService, cloudHub));
      const guarded =
        (scope: LunaxCloudHubRouteScope) =>
        <A, E2, R2>(effect: Effect.Effect<A, E2, R2>) =>
          provideService(
            options.authorize ? Effect.andThen(options.authorize(scope), effect) : effect,
          );
      const read = guarded("read");
      const operate = guarded("operate");

      return Layer.mergeAll(
        HttpRouter.add("GET", `${LUNAX_CLOUD_ROUTE_PREFIX}/status`, read(handleGetStatus)),
        HttpRouter.add(
          "POST",
          `${LUNAX_CLOUD_ROUTE_PREFIX}/start-oauth`,
          operate(Effect.flatMap(HttpServerRequest.HttpServerRequest, handleStartOAuth)),
        ),
        HttpRouter.add(
          "POST",
          `${LUNAX_CLOUD_ROUTE_PREFIX}/tunnel`,
          operate(Effect.flatMap(HttpServerRequest.HttpServerRequest, handlePostTunnel)),
        ),
        HttpRouter.add(
          "POST",
          `${LUNAX_CLOUD_ROUTE_PREFIX}/pairing-link`,
          operate(handleCreatePairingLink),
        ),
        HttpRouter.add("POST", `${LUNAX_CLOUD_ROUTE_PREFIX}/sync`, operate(handlePostSync)),
        HttpRouter.add("POST", `${LUNAX_CLOUD_ROUTE_PREFIX}/disconnect`, operate(handleDisconnect)),
        HttpRouter.add(
          "GET",
          `${LUNAX_CLOUD_ROUTE_PREFIX}/oauth-callback`,
          provideService(Effect.flatMap(HttpServerRequest.HttpServerRequest, handleOAuthCallback)),
        ),
        HttpRouter.add(
          "POST",
          `${LUNAX_CLOUD_ROUTE_PREFIX}/bridge-mint`,
          provideService(Effect.flatMap(HttpServerRequest.HttpServerRequest, handleBridgeMint)),
        ),
      );
    }),
  );

export const layerLunaxCloudHubRoutes = makeLunaxCloudHubRoutes();
