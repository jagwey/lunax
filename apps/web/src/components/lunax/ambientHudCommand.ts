import * as Schema from "effect/Schema";

import {
  readLocalStorageValue,
  subscribeLocalStorageKey,
  writeLocalStorageValue,
} from "../../hooks/useLocalStorage";

const PENDING_COMMANDS_KEY = "lunax:ambient-hud-commands:v1";
/** A command left over from an earlier run must not open a thread much later. */
const COMMAND_LIFETIME_MS = 5 * 60_000;

const PendingCommands = Schema.Array(Schema.Struct({ prompt: Schema.String, at: Schema.Number }));
const NO_COMMANDS: typeof PendingCommands.Type = [];

/** The HUD is a window of its own, so it leaves commands where the main window can pick them up. */
export function queueAmbientHudCommand(prompt: string, now = Date.now()): void {
  writeLocalStorageValue(
    PENDING_COMMANDS_KEY,
    (pending) => [...pending, { prompt, at: now }],
    NO_COMMANDS,
    PendingCommands,
  );
}

export function takeAmbientHudCommands(now = Date.now()): ReadonlyArray<string> {
  const pending = readLocalStorageValue(PENDING_COMMANDS_KEY, NO_COMMANDS, PendingCommands);
  if (pending.length === 0) return [];
  writeLocalStorageValue(PENDING_COMMANDS_KEY, NO_COMMANDS, NO_COMMANDS, PendingCommands);
  return pending
    .filter((command) => now - command.at < COMMAND_LIFETIME_MS)
    .map((command) => command.prompt);
}

export function subscribeAmbientHudCommands(onChange: () => void): () => void {
  return subscribeLocalStorageKey(PENDING_COMMANDS_KEY, onChange);
}
