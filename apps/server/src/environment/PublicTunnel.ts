import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as Scope from "effect/Scope";

/** The public HTTPS address this server currently answers on through its quick tunnel. */
export class PublicTunnel extends Context.Service<
  PublicTunnel,
  {
    readonly currentUrl: Effect.Effect<string | null>;
    /** The tunnel's owner supplies the address until its scope closes. */
    readonly provideFrom: (read: () => string | null) => Effect.Effect<void, never, Scope.Scope>;
  }
>()("t3/environment/PublicTunnel") {}

export const layer = Layer.sync(PublicTunnel, () => {
  let source: (() => string | null) | null = null;
  return PublicTunnel.of({
    currentUrl: Effect.sync(() => source?.() ?? null),
    provideFrom: Effect.fn("PublicTunnel.provideFrom")(function* (read) {
      source = read;
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          if (source === read) source = null;
        }),
      );
    }),
  });
});
