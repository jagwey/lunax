import type { ArduinoPort, ArduinoWorkshopState } from "@t3tools/contracts";

import type { ArduinoBoard } from "./arduinoBoards";

export interface BenchSituation {
  readonly board: ArduinoBoard;
  readonly port: ArduinoPort | null;
  readonly sketch: string | null;
  /** How many entries the material list has. */
  readonly parts: number;
  readonly state: ArduinoWorkshopState | null;
}

/**
 * The facts an agent cannot see from the workshop folder, set below what the person asked for. It
 * is for the agent, so it stays in English whatever language the person writes in.
 */
export function benchSituation({ board, port, sketch, parts, state }: BenchSituation): string {
  const problems = state?.job?.status === "failed" ? state.job.problems.slice(0, 5) : [];
  return [
    "---",
    `Board: ${board.name} (FQBN ${board.fqbn})`,
    port === null ? null : `Port: ${port.address}`,
    sketch === null ? null : `Open sketch: ${sketch}/${sketch}.ino`,
    parts === 0
      ? "materials.json: empty, so ask what parts the user has when it matters"
      : `materials.json: ${parts} entries. Read it before you choose parts.`,
    state?.tool.path ? `arduino-cli: ${state.tool.path}` : "arduino-cli: not installed yet",
    ...problems.map(
      (problem) =>
        `Last build ${problem.severity}: ${problem.file ?? ""}${problem.line === null ? "" : `:${problem.line}`} ${problem.message}`,
    ),
    "Follow AGENTS.md in this folder. Reply in the language of the request.",
  ]
    .filter((line) => line !== null)
    .join("\n");
}
