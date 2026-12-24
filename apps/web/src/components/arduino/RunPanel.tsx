import {
  ARDUINO_BAUD_RATES,
  type ArduinoJob,
  type ArduinoLine,
  type ArduinoMemoryUse,
  type ArduinoPort,
} from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { ActivityIcon, BotIcon, PlugZapIcon, SquareIcon, Trash2Icon } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";

import { cn } from "../../lib/utils";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Spinner } from "../ui/spinner";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { SerialPlotter } from "./SerialPlotter";
import type { BaudRate } from "./sketchFile.logic";
import type { ArduinoWorkshop } from "./useArduinoWorkshop";

export type RunTab = "output" | "monitor" | "plot";

/** The log keeps more than this; painting all of it on every line would drop frames. */
const PAINTED_LINES = 400;

function LineList({
  lines,
  empty,
}: {
  readonly lines: ReadonlyArray<ArduinoLine>;
  readonly empty: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const last = lines.at(-1)?.seq;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the scroll position of the log on its newest line
  useLayoutEffect(() => {
    if (last !== undefined && following.current && box.current)
      box.current.scrollTop = box.current.scrollHeight;
  }, [last]);
  return (
    <div
      ref={box}
      onScroll={({ currentTarget: at }) => {
        following.current = at.scrollHeight - at.scrollTop - at.clientHeight < 24;
      }}
      className="min-h-0 flex-1 overflow-auto px-3 py-2 font-mono text-xs leading-5"
    >
      {lines.length === 0 ? <p className="font-sans text-muted-foreground">{empty}</p> : null}
      {lines.slice(-PAINTED_LINES).map((line) => (
        <div
          key={line.seq}
          className={cn(
            "break-words whitespace-pre-wrap",
            line.source === "error" && "text-destructive-foreground",
            line.source === "sent" && "text-muted-foreground",
          )}
        >
          {line.source === "sent" ? "› " : null}
          {line.text}
        </div>
      ))}
    </div>
  );
}

function MemoryMeter({ label, use }: { readonly label: string; readonly use: ArduinoMemoryUse }) {
  const percent = use.max === 0 ? 0 : Math.floor((use.used / use.max) * 100);
  return (
    <span className="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
      {label}
      <span className="h-1 w-14 overflow-hidden rounded-full bg-muted" aria-hidden>
        <span
          className={cn("block h-full rounded-full", percent > 85 ? "bg-warning" : "bg-primary")}
          style={{ width: `${Math.min(percent, 100)}%` }}
        />
      </span>
      {percent}%
    </span>
  );
}

function useJobTitle() {
  const gt = useGT();
  return (job: ArduinoJob): string => {
    const target = job.target;
    if (job.status === "running") {
      if (job.kind === "compile") return gt("Compiling {target}…", { target });
      if (job.kind === "upload") return gt("Uploading {target}…", { target });
      return gt("Installing {target}…", { target });
    }
    if (job.status === "cancelled") return gt("Stopped");
    if (job.status === "succeeded") {
      if (job.kind === "compile") return gt("{target} compiles", { target });
      if (job.kind === "upload") return gt("{target} is running on the board", { target });
      return gt("{target} is installed", { target });
    }
    if (job.failure === "core-missing") return gt("This board's support package is not installed.");
    if (job.failure === "library-missing") return gt("A library is missing.");
    if (job.failure === "port") return gt("The board did not answer on this port.");
    if (job.failure === "download") return gt("The download failed. Check the connection.");
    if (job.kind === "compile" || job.kind === "upload")
      return gt("The code does not compile yet.");
    return gt("{target} could not be installed", { target });
  };
}

function JobStrip({
  job,
  onInstallCore,
  onInstallLibrary,
  onFix,
  onCancel,
}: {
  readonly job: ArduinoJob;
  readonly onInstallCore: (core: string) => void;
  readonly onInstallLibrary: (library: string) => void;
  readonly onFix: (() => void) | null;
  readonly onCancel: () => void;
}) {
  const gt = useGT();
  const title = useJobTitle()(job);
  const running = job.status === "running";
  const failed = job.status === "failed";
  const missing = failed ? job.missing : null;
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b px-3 py-2">
      <span role="status" className="flex min-w-0 items-center gap-2 text-xs font-medium">
        {running ? (
          <Spinner className="size-3.5" />
        ) : (
          <span
            aria-hidden
            className={cn(
              "size-2 rounded-full",
              failed ? "bg-destructive" : job.status === "succeeded" ? "bg-success" : "bg-muted",
            )}
          />
        )}
        <span className="truncate">{title}</span>
      </span>
      {job.flash === null ? null : (
        <MemoryMeter
          label={gt("Flash", { $context: "program memory of a board" })}
          use={job.flash}
        />
      )}
      {job.ram === null ? null : <MemoryMeter label={gt("RAM")} use={job.ram} />}
      <span className="ms-auto flex flex-wrap gap-2">
        {running ? (
          <Button size="xs" variant="outline" onClick={onCancel}>
            <SquareIcon aria-hidden />
            <T context="verb, stop a running build">Stop</T>
          </Button>
        ) : null}
        {missing !== null && job.failure === "core-missing" ? (
          <Button size="xs" onClick={() => onInstallCore(missing)}>
            {gt("Install {target}", { target: missing })}
          </Button>
        ) : null}
        {missing !== null && job.failure === "library-missing" ? (
          <Button size="xs" onClick={() => onInstallLibrary(missing)}>
            {gt("Install {target}", { target: missing })}
          </Button>
        ) : null}
        {failed && onFix !== null && job.failure !== "download" ? (
          <Button size="xs" variant="outline" onClick={onFix}>
            <BotIcon aria-hidden />
            <T>Fix with an agent</T>
          </Button>
        ) : null}
      </span>
      {job.problems.length === 0 ? null : (
        <ul className="w-full space-y-1 text-xs">
          {job.problems.slice(0, 6).map((problem, index) => (
            // oxlint-disable-next-line react/no-array-index-key -- a compiler may report the same line twice
            <li key={index} className="flex gap-2">
              <Badge variant={problem.severity === "error" ? "error" : "warning"} size="sm">
                {problem.line === null ? "·" : gt("Line {line}", { line: problem.line })}
              </Badge>
              <span className="min-w-0 break-words">{problem.message}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Where a sketch runs: the build and its log, what the board says, and that drawn over time. */
export function RunPanel({
  workshop,
  port,
  codeBaud,
  tab,
  onTab,
  onFix,
}: {
  readonly workshop: ArduinoWorkshop;
  readonly port: ArduinoPort | null;
  /** The speed the open sketch talks at, when its code says so. */
  readonly codeBaud: BaudRate | null;
  readonly tab: RunTab;
  readonly onTab: (tab: RunTab) => void;
  readonly onFix: (() => void) | null;
}) {
  const gt = useGT();
  const { state, lines } = workshop;
  const monitor = state?.monitor ?? null;
  const [pickedBaud, setPickedBaud] = useState<BaudRate | null>(null);
  const [text, setText] = useState("");
  const baud: BaudRate = pickedBaud ?? codeBaud ?? 9_600;
  const output = lines.filter((line) => line.source === "tool" || line.source === "error");
  const board = lines.filter((line) => line.source === "board" || line.source === "sent");
  const listening = monitor !== null && monitor.status !== "failed";

  const send = () => {
    const wanted = text;
    if (wanted === "") return;
    setText("");
    // A line the board never got goes back in the box, unless the person has typed on.
    void workshop.send(wanted).then((sent) => {
      if (!sent) setText((now) => (now === "" ? wanted : now));
    });
  };

  return (
    <section className="flex min-h-0 flex-1 flex-col" aria-label={gt("Run")}>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-3 py-2">
        <ToggleGroup
          aria-label={gt("Show")}
          value={[tab]}
          onValueChange={(next) => {
            const value = next[0];
            if (value === "output" || value === "monitor" || value === "plot") onTab(value);
          }}
        >
          <Toggle value="output">
            {gt("Output", { $context: "tab: what the compiler printed" })}
          </Toggle>
          <Toggle value="monitor">
            {gt("Monitor", { $context: "tab: text the board sends over the serial port" })}
          </Toggle>
          <Toggle value="plot">
            {gt("Graph", { $context: "tab: numbers the board sends, drawn over time" })}
          </Toggle>
        </ToggleGroup>
        <span className="ms-auto flex items-center gap-2">
          <Select
            value={String(monitor?.baud ?? baud)}
            disabled={listening}
            onValueChange={(value) =>
              setPickedBaud(ARDUINO_BAUD_RATES.find((rate) => String(rate) === value) ?? null)
            }
          >
            <SelectTrigger size="xs" aria-label={gt("Speed in baud")} className="w-28">
              <SelectValue />
            </SelectTrigger>
            <SelectPopup>
              {ARDUINO_BAUD_RATES.map((rate) => (
                <SelectItem key={rate} value={String(rate)}>
                  {rate}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
          {listening ? (
            <Button size="xs" variant="outline" onClick={() => void workshop.closeMonitor()}>
              <SquareIcon aria-hidden />
              <T>Stop listening</T>
            </Button>
          ) : (
            <Button
              size="xs"
              variant="outline"
              disabled={port === null || !workshop.toolReady}
              onClick={() => {
                if (port === null) return;
                if (tab === "output") onTab("monitor");
                void workshop.openMonitor({ port: port.address, baud });
              }}
            >
              <PlugZapIcon aria-hidden />
              <T>Listen to the board</T>
            </Button>
          )}
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={gt("Clear")}
            onClick={workshop.clearLines}
          >
            <Trash2Icon aria-hidden />
          </Button>
        </span>
      </div>
      {monitor === null ? null : (
        <p role="status" className="shrink-0 border-b px-3 py-1 text-xs text-muted-foreground">
          <ActivityIcon className="me-1.5 inline size-3" aria-hidden />
          {monitor.status === "open"
            ? gt("Listening on {port} at {baud} baud", { port: monitor.port, baud: monitor.baud })
            : monitor.status === "paused"
              ? gt("Paused while the upload uses the port")
              : gt("The connection to {port} was lost", { port: monitor.port })}
        </p>
      )}
      {tab === "output" ? (
        <>
          {state?.job == null ? null : (
            <JobStrip
              job={state.job}
              onInstallCore={(core) => void workshop.installCore(core)}
              onInstallLibrary={(library) => void workshop.installLibrary(library)}
              onCancel={() => void workshop.cancelRun()}
              onFix={onFix}
            />
          )}
          <LineList lines={output} empty={gt("Compile a sketch and its log appears here.")} />
        </>
      ) : null}
      {tab === "monitor" ? (
        <>
          <LineList
            lines={board}
            empty={gt("Listen to the board and what it prints appears here.")}
          />
          <form
            className="flex shrink-0 gap-2 border-t p-2"
            onSubmit={(event) => {
              event.preventDefault();
              send();
            }}
          >
            <Input
              size="sm"
              value={text}
              maxLength={2_000}
              disabled={monitor?.status !== "open"}
              onChange={(event) => setText(event.target.value)}
              aria-label={gt("Text for the board")}
              placeholder={gt("Write to the board")}
            />
            <Button size="sm" type="submit" disabled={monitor?.status !== "open" || text === ""}>
              <T context="verb, send text to the board">Send</T>
            </Button>
          </form>
        </>
      ) : null}
      {tab === "plot" ? (
        <div className="min-h-0 flex-1 overflow-auto p-3">
          <SerialPlotter lines={board} />
        </div>
      ) : null}
    </section>
  );
}
