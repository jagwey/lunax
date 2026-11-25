import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import * as ServerConfig from "../config.ts";
import { lunaxBrainPath, readLunaxBrain } from "./LunaxBrain.ts";

const resolveBrainPath = (mode: "desktop" | "web", baseDir: string) =>
  Effect.gen(function* () {
    const baseConfig = yield* ServerConfig.ServerConfig;
    return yield* lunaxBrainPath.pipe(
      Effect.provideService(ServerConfig.ServerConfig, { ...baseConfig, mode }),
    );
  }).pipe(Effect.provide(ServerConfig.layerTest(process.cwd(), baseDir)));

it.layer(NodeServices.layer)("LunaxBrain", (it) => {
  it.effect("resolves BRAIN.md for desktop mode under ~/.lunax/app and direct ~/.lunax", () =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const root = path.join(process.cwd(), ".lunax");
      const appDir = path.join(root, "app");

      const fromAppDir = yield* resolveBrainPath("desktop", appDir);
      assert.equal(fromAppDir, path.join(root, "brain", "BRAIN.md"));

      const fromRootDir = yield* resolveBrainPath("desktop", root);
      assert.equal(fromRootDir, path.join(root, "brain", "BRAIN.md"));
    }),
  );

  it.effect("returns null outside desktop mode or outside a .lunax directory", () =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const lunaxRoot = path.join(process.cwd(), ".lunax");
      const otherDir = path.join(process.cwd(), "other-home", "app");

      assert.isNull(yield* resolveBrainPath("web", lunaxRoot));
      assert.isNull(yield* resolveBrainPath("web", path.join(lunaxRoot, "app")));
      assert.isNull(yield* resolveBrainPath("desktop", otherDir));
    }),
  );

  it.effect("creates default BRAIN.md if missing, reads custom text, and enforces 8KB limit", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "lunax-brain-test-" });
      const brainPath = path.join(tempDir, "brain", "BRAIN.md");

      const created = yield* readLunaxBrain(brainPath);
      assert.isNotNull(created);
      assert.include(created!, "Lunax ortak beyin");
      assert.isTrue(yield* fs.exists(brainPath));

      yield* fs.writeFileString(brainPath, "  Custom brain instructions  \n");
      const updated = yield* readLunaxBrain(brainPath);
      assert.equal(updated, "Custom brain instructions");

      yield* fs.writeFileString(brainPath, "x".repeat(8_193));
      assert.isNull(yield* readLunaxBrain(brainPath));
    }),
  );
});
