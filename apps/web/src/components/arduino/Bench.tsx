import type { ArduinoPort, ArduinoSketch } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { BotIcon, CheckIcon, PlusIcon, SaveIcon, UploadIcon } from "lucide-react";
import { lazy, Suspense, useState } from "react";

import { isMacPlatform } from "../../lib/utils";
import { Button } from "../ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Spinner } from "../ui/spinner";
import { Switch } from "../ui/switch";
import { Textarea } from "../ui/textarea";
import type { ArduinoBoard } from "./arduinoBoards";
import { type ArduinoModel, ArduinoModelPicker } from "./ArduinoModel";
import { wiringFromCode } from "./arduinoPins";
import { RunPanel, type RunTab } from "./RunPanel";
import { serialValues } from "./serialSeries";
import { baudOf } from "./sketchFile.logic";
import type { ArduinoWorkshop } from "./useArduinoWorkshop";
import type { SketchFile } from "./useSketchFile";
import { WiringDiagram } from "./WiringDiagram";

const SketchEditor = lazy(() => import("./SketchEditor"));

/** How far back a value the board printed still counts as what a part reads now. */
const READING_LINES = 20;

/** What should be built, in the person's words, and one button that has an agent write it. */
function GoalForm({
  model,
  starting,
  noModelMessage,
  onWrite,
}: {
  readonly model: ArduinoModel;
  readonly starting: boolean;
  readonly noModelMessage: string;
  /** Gives back whether an agent took the job. */
  readonly onWrite: (goal: string, team: boolean) => Promise<boolean>;
}) {
  const gt = useGT();
  const [goal, setGoal] = useState("");
  const [team, setTeam] = useState(false);
  return (
    <form
      className="shrink-0 border-b p-3"
      onSubmit={(event) => {
        event.preventDefault();
        void onWrite(goal.trim(), team).then((taken) => {
          if (taken) setGoal("");
        });
      }}
    >
      <Textarea
        value={goal}
        rows={2}
        onChange={(event) => setGoal(event.target.value)}
        aria-label={gt("What should the board do?")}
        placeholder={gt(
          "What should the board do? For example: open the lid when a hand comes near",
        )}
      />
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
        <ArduinoModelPicker model={model} />
        <span className="flex items-center gap-2">
          <Switch id="arduino-team" checked={team} onCheckedChange={setTeam} />
          <Label htmlFor="arduino-team">
            <T>Work as a team</T>
          </Label>
        </span>
        <Button
          type="submit"
          size="sm"
          className="ms-auto"
          disabled={goal.trim() === "" || starting || model.selection === null}
        >
          {starting ? <Spinner /> : <BotIcon aria-hidden />}
          <T>Write the code</T>
        </Button>
      </div>
      {model.selection === null ? (
        <p className="mt-2 text-xs text-muted-foreground">{noModelMessage}</p>
      ) : null}
    </form>
  );
}

/** Names a part; an agent looks up its pins and draws it in. */
function AddPartForm({
  disabled,
  onAdd,
}: {
  readonly disabled: boolean;
  readonly onAdd: (part: string) => Promise<boolean>;
}) {
  const gt = useGT();
  const [part, setPart] = useState("");
  return (
    <form
      className="mb-3 flex gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void onAdd(part.trim()).then((taken) => {
          if (taken) setPart("");
        });
      }}
    >
      <Input
        size="sm"
        className="min-w-0 flex-1"
        value={part}
        onChange={(event) => setPart(event.target.value)}
        aria-label={gt("Part to add to the diagram")}
        placeholder={gt("Add a part, like a 0.96 inch OLED")}
      />
      <Button type="submit" size="sm" variant="outline" disabled={disabled || part.trim() === ""}>
        <PlusIcon aria-hidden />
        <T context="button: draw this part into the diagram">Add</T>
      </Button>
    </form>
  );
}

function DiagramPane({
  file,
  board,
  workshop,
  cannotAsk,
  onAddPart,
}: {
  readonly cannotAsk: boolean;
  readonly onAddPart: (part: string) => Promise<boolean>;
  readonly file: SketchFile;
  readonly board: ArduinoBoard;
  readonly workshop: ArduinoWorkshop;
}) {
  const written = file.open?.disk.wiring ?? null;
  const wiring = written ?? wiringFromCode(file.code, board.power);
  const readings = new Map<string, number>();
  for (const line of workshop.lines.slice(-READING_LINES)) {
    if (line.source !== "board") continue;
    for (const [name, value] of serialValues(line.text)) readings.set(name, value);
  }
  return file.open === null ? (
    <Spinner className="m-auto" />
  ) : (
    <div className="min-h-0 overflow-y-auto border-b p-3 lg:border-e lg:border-b-0">
      <AddPartForm disabled={cannotAsk} onAdd={onAddPart} />
      {file.open.disk.wiringBroken ? (
        <p className="mb-2 text-xs text-warning-foreground">
          <T>wiring.json cannot be read, so the wires below come from the code.</T>
        </p>
      ) : null}
      {wiring === null ? (
        <p className="text-sm text-muted-foreground">
          <T>The code names no pins yet. Once it does, the parts and wires are drawn here.</T>
        </p>
      ) : (
        <>
          <WiringDiagram
            key={file.open.disk.name}
            wiring={wiring}
            boardName={board.name}
            readings={workshop.state?.monitor?.status === "open" ? readings : undefined}
          />
          {written === null ? (
            <p className="mt-2 text-xs text-muted-foreground">
              <T>Read from the code. Check it against your parts before you connect power.</T>
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}

/** Describe, wire, read, run: one sketch from the idea to the board. */
export function Bench({
  workshop,
  file,
  sketch,
  onPick,
  onCreateEmpty,
  onLessons,
  board,
  port,
  model,
  starting,
  noModelMessage,
  onWrite,
  onFix,
  onAddPart,
  tab,
  onTab,
}: {
  readonly workshop: ArduinoWorkshop;
  readonly file: SketchFile;
  readonly sketch: ArduinoSketch | null;
  readonly onPick: (name: string) => void;
  readonly onCreateEmpty: () => void;
  readonly onLessons: () => void;
  readonly board: ArduinoBoard;
  readonly port: ArduinoPort | null;
  readonly model: ArduinoModel;
  readonly starting: boolean;
  readonly noModelMessage: string;
  readonly onWrite: (goal: string, team: boolean) => Promise<boolean>;
  readonly onFix: () => void;
  /** Has an agent draw a part into the open sketch. Gives back whether it took the job. */
  readonly onAddPart: (part: string) => Promise<boolean>;
  readonly tab: RunTab;
  readonly onTab: (tab: RunTab) => void;
}) {
  const gt = useGT();
  const { sketches, state } = workshop;
  const running = state?.job?.status === "running";
  const cannotBuild =
    sketch === null || running || file.saving || file.stale || !workshop.toolReady;
  // A build of another sketch has nothing to say about the lines on screen.
  const problems =
    state?.job != null && state.job.target === sketch?.name && !file.dirty
      ? state.job.problems.filter(
          (problem) => problem.file === null || problem.file.endsWith(`${sketch.name}.ino`),
        )
      : NO_PROBLEMS;

  const build = async (address: string | null) => {
    if (sketch === null || !(await file.save())) return;
    onTab("output");
    await workshop.run({ sketch: sketch.name, fqbn: board.fqbn, port: address });
  };

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-y-auto scrollbar-gutter-both lg:overflow-hidden lg:[scrollbar-gutter:auto]"
      onKeyDown={(event) => {
        const held = isMacPlatform(navigator.platform) ? event.metaKey : event.ctrlKey;
        if (!held || event.key.toLowerCase() !== "s") return;
        event.preventDefault();
        void file.save();
      }}
    >
      <GoalForm
        model={model}
        starting={starting}
        noModelMessage={noModelMessage}
        onWrite={onWrite}
      />
      {sketches === null ? (
        <Spinner className="m-auto" />
      ) : sketches.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>
              <T>No sketch yet</T>
            </EmptyTitle>
            <EmptyDescription>
              <T>Say above what you want to build, or take the code from a lesson.</T>
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <div className="flex flex-wrap justify-center gap-2">
              <Button size="sm" onClick={onLessons}>
                <T>See the lessons</T>
              </Button>
              <Button size="sm" variant="outline" onClick={onCreateEmpty}>
                <T>Empty sketch</T>
              </Button>
            </div>
          </EmptyContent>
        </Empty>
      ) : (
        <>
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-3 py-2">
            <Select value={sketch?.name ?? ""} onValueChange={(name) => name && onPick(name)}>
              <SelectTrigger size="sm" className="w-48 min-w-0" aria-label={gt("Sketch")}>
                <SelectValue />
              </SelectTrigger>
              <SelectPopup>
                {sketches.map((item) => (
                  <SelectItem key={item.name} value={item.name}>
                    {item.name}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={gt("New empty sketch")}
              onClick={onCreateEmpty}
            >
              <PlusIcon aria-hidden />
            </Button>
            {file.dirty ? (
              <span className="text-xs text-muted-foreground">
                <T>Unsaved changes</T>
              </span>
            ) : null}
            <span className="ms-auto flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="ghost"
                disabled={!file.dirty || file.saving}
                onClick={() => void file.save()}
              >
                <SaveIcon aria-hidden />
                <T>Save</T>
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={cannotBuild}
                onClick={() => void build(null)}
              >
                <CheckIcon aria-hidden />
                <T context="verb, build Arduino code">Compile</T>
              </Button>
              <Button
                size="sm"
                disabled={cannotBuild || port === null}
                title={port === null ? gt("Plug in a board and pick its port first.") : undefined}
                onClick={() => port !== null && void build(port.address)}
              >
                <UploadIcon aria-hidden />
                <T context="verb, send the program to the board">Upload</T>
              </Button>
            </span>
          </div>
          {file.stale ? (
            <div
              role="status"
              className="flex shrink-0 flex-wrap items-center gap-3 border-b px-4 py-2 text-xs"
            >
              <span className="min-w-0 flex-1">
                <T>The file changed on disk while you were editing. Saving replaces that change.</T>
              </span>
              <Button size="xs" variant="outline" onClick={file.dropChanges}>
                <T>Load the file and drop my changes</T>
              </Button>
            </div>
          ) : null}
          <div className="grid shrink-0 lg:min-h-0 lg:flex-[3] lg:shrink lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:grid-rows-[minmax(0,1fr)]">
            <DiagramPane
              file={file}
              board={board}
              workshop={workshop}
              cannotAsk={starting || model.selection === null}
              onAddPart={onAddPart}
            />
            <section
              aria-label={gt("Code")}
              className="flex h-96 min-h-0 min-w-0 flex-col border-b lg:h-auto lg:border-b-0"
            >
              {file.open === null ? (
                <Spinner className="m-auto" />
              ) : (
                <Suspense fallback={<Spinner className="m-auto" />}>
                  <SketchEditor
                    key={file.open.disk.name}
                    file={file.open.shown}
                    problems={problems}
                    onChange={file.edit}
                  />
                </Suspense>
              )}
            </section>
          </div>
          <div className="flex h-80 min-h-0 shrink-0 flex-col lg:h-auto lg:flex-[2] lg:shrink lg:border-t">
            <RunPanel
              workshop={workshop}
              port={port}
              codeBaud={baudOf(file.code)}
              tab={tab}
              onTab={onTab}
              onFix={starting || model.selection === null ? null : onFix}
            />
          </div>
        </>
      )}
    </div>
  );
}

const NO_PROBLEMS: ReadonlyArray<never> = [];
