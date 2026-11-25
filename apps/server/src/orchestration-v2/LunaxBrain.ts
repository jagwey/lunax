// @effect-diagnostics-next-line nodeBuiltinImport:off -- Pure synchronous path normalization helper.
import * as NodePath from "node:path";

import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { ServerConfig } from "../config.ts";

export function resolveLunaxHomeDir(baseDir: string): string {
  if (NodePath.basename(baseDir) === ".lunax") {
    return baseDir;
  }
  const parent = NodePath.dirname(baseDir);
  if (NodePath.basename(parent) === ".lunax") {
    return parent;
  }
  return baseDir;
}

export const lunaxBrainPath = Effect.gen(function* () {
  const config = yield* ServerConfig;
  const path = yield* Path.Path;
  if (config.mode !== "desktop") {
    return null;
  }
  if (path.basename(config.baseDir) === ".lunax") {
    return path.join(config.baseDir, "brain", "BRAIN.md");
  }
  const home = path.dirname(config.baseDir);
  return path.basename(home) === ".lunax" ? path.join(home, "brain", "BRAIN.md") : null;
});

const MAX_BRAIN_BYTES = 8_192;

export const readLunaxBrain = Effect.fn("LunaxBrain.read")(
  function* (brainPath: string) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    if (!(yield* fs.exists(brainPath))) {
      yield* fs.makeDirectory(path.dirname(brainPath), { recursive: true });
      yield* fs.writeFileString(brainPath, `${DEFAULT_LUNAX_BRAIN}\n`, { flag: "wx" }).pipe(
        Effect.catchIf(
          (error) => error.reason._tag === "AlreadyExists",
          () => Effect.void,
        ),
      );
    }
    const file = yield* fs.stat(brainPath);
    if (file.type !== "File" || file.size > MAX_BRAIN_BYTES) return null;
    return (yield* fs.readFileString(brainPath)).trim().slice(0, MAX_BRAIN_BYTES) || null;
  },
  Effect.orElseSucceed(() => null),
);

const DEFAULT_LUNAX_BRAIN = `# Lunax ortak beyin

Birincil yönetici Antigravity Argon, yedek yönetici Antigravity 2 Argon.
Kullanıcının son isteğini, mevcut iş planını ve çalışma klasörünü koru.
Kaldığın adımı doğrula, yarım kalan çalışmayı tamamla ve sonucu test et.
Tamamlandığı doğrulanan işlemleri tekrarlama.`;
