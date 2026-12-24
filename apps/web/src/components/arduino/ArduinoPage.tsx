import type { ArduinoPort, EnvironmentId } from "@t3tools/contracts";
import { teamTaskPrompt } from "@t3tools/client-runtime/state/agent-roles";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import { useBlocker } from "@tanstack/react-router";
import { T, useGT, useMessages } from "gt-react";
import * as Schema from "effect/Schema";
import { RefreshCwIcon, XIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { requestConfirmDialog } from "../../confirmDialog";
import { isElectron } from "../../env";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { useStableCallback } from "../../hooks/useStableCallback";
import { useEnvironmentHttpBaseUrl, usePrimaryEnvironmentId } from "../../state/environments";
import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Spinner } from "../ui/spinner";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import {
  WorkspaceBreadcrumb,
  WorkspaceBreadcrumbItem,
  WorkspaceBreadcrumbText,
} from "../WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import {
  type ArduinoBoard,
  boardOf,
  boardOnPort,
  coreOf,
  DEFAULT_ARDUINO_BOARD,
  plainBoard,
} from "./arduinoBoards";
import { ArduinoChatPane, type OpenChat } from "./ArduinoChatPane";
import type { ArduinoLesson } from "./arduinoLessons";
import { useArduinoModel } from "./ArduinoModel";
import { benchSituation } from "./arduinoPrompts";
import { Bench } from "./Bench";
import { BoardPicker } from "./BoardPicker";
import { LessonsView } from "./LessonsView";
import { MaterialsView } from "./MaterialsView";
import { RobotTab } from "./RobotTab";
import type { RunTab } from "./RunPanel";
import { freeSketchName, likelyPort } from "./sketchFile.logic";
import { useArduinoChat } from "./useArduinoChat";
import { type ArduinoWorkshop, useArduinoWorkshop } from "./useArduinoWorkshop";
import { useSketchFile } from "./useSketchFile";

const VIEWS = ["bench", "materials", "lessons", "robot", "chat"] as const;
type View = (typeof VIEWS)[number];

const Stored = Schema.NullOr(Schema.String);
const ESP32_CORE = "esp32:esp32";
const AGENT_FILES_INTERVAL_MS = 3_000;

const EMPTY_SKETCH = `void setup() {
  Serial.begin(115200);
}

void loop() {
}
`;

/** The board and port in use: what was picked, else what is plugged in, else an Uno. */
function useHardwareChoice(ports: ReadonlyArray<ArduinoPort>) {
  const [pickedFqbn, pickBoard] = useLocalStorage("lunax:arduino:board", null, Stored);
  const [pickedPort, pickPort] = useLocalStorage("lunax:arduino:port", null, Stored);
  const port = ports.find((item) => item.address === pickedPort) ?? likelyPort(ports);
  const onPort = boardOnPort(port);
  const fqbn = pickedFqbn ?? onPort ?? DEFAULT_ARDUINO_BOARD.fqbn;
  // A board outside the list still builds; it only borrows the Uno's pin names for the lessons.
  const board: ArduinoBoard = boardOf(fqbn) ?? {
    ...DEFAULT_ARDUINO_BOARD,
    fqbn,
    group: "more",
    typicalPins: true,
    name: ports.find((item) => item.fqbn === fqbn)?.boardName ?? fqbn,
  };
  // Options such as memory sizes are the person's to choose; a port never names them.
  const plugged =
    onPort !== null && plainBoard(onPort) !== plainBoard(fqbn)
      ? { fqbn: onPort, name: port?.boardName ?? onPort }
      : null;
  const unnamedEsp32 = port?.fqbn != null && onPort === null && coreOf(fqbn) !== ESP32_CORE;
  return { board, port, plugged, unnamedEsp32, pickBoard, pickPort };
}

function HardwarePickers({
  workshop,
  choice,
}: {
  readonly workshop: ArduinoWorkshop;
  readonly choice: ReturnType<typeof useHardwareChoice>;
}) {
  const gt = useGT();
  const { board, port, pickBoard, pickPort } = choice;
  return (
    <div className="flex min-w-0 items-center gap-2">
      <BoardPicker board={board} onPick={pickBoard} />
      <Select
        value={port?.address ?? ""}
        disabled={workshop.ports.length === 0}
        onValueChange={(address) => pickPort(address)}
      >
        <SelectTrigger size="sm" className="w-36 min-w-0" aria-label={gt("Port")}>
          <SelectValue>{port?.address ?? gt("No port")}</SelectValue>
        </SelectTrigger>
        <SelectPopup>
          {workshop.ports.map((item) => (
            <SelectItem key={item.address} value={item.address}>
              {item.boardName === null ? item.address : `${item.address} · ${item.boardName}`}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
      <Button
        size="icon-sm"
        variant="ghost"
        disabled={!workshop.toolReady}
        aria-label={gt("Look for boards again")}
        onClick={() => void workshop.refreshPorts()}
      >
        <RefreshCwIcon aria-hidden />
      </Button>
    </div>
  );
}

/** What still stands between this computer and a running sketch, one step at a time. */
function SetupNotice({
  workshop,
  choice,
}: {
  readonly workshop: ArduinoWorkshop;
  readonly choice: ReturnType<typeof useHardwareChoice>;
}) {
  const gt = useGT();
  const { state } = workshop;
  if (state === null) return null;
  const { board, plugged, unnamedEsp32, pickBoard } = choice;
  const core = coreOf(board.fqbn);
  const busy = state.job?.status === "running";
  const notice =
    state.tool.path === null
      ? {
          text: state.tool.installable
            ? gt("Lunax needs Arduino's own tool to compile and upload.")
            : gt("Install arduino-cli on this computer to compile and upload."),
          action: state.tool.installable ? gt("Install the Arduino tool") : null,
          run: () => void workshop.installTool(),
        }
      : plugged !== null
        ? {
            text: gt("{plugged} is plugged in, but {board} is chosen.", {
              plugged: plugged.name,
              board: board.name,
            }),
            action: gt("Use the plugged-in board"),
            run: () => pickBoard(plugged.fqbn),
          }
        : unnamedEsp32
          ? {
              text: gt("An ESP32 is plugged in, but it does not say which one. Choose it above."),
              action: null,
              run: () => {},
            }
          : state.cores.some((item) => item.id === core)
            ? null
            : {
                text: gt("{board} needs its support package once.", { board: board.name }),
                action: gt("Install {target}", { target: core }),
                run: () => void workshop.installCore(core),
              };
  if (notice === null) return null;
  return (
    <div
      role="status"
      className="flex shrink-0 flex-wrap items-center gap-3 border-b px-4 py-2 text-xs"
    >
      <span className="min-w-0 flex-1">{notice.text}</span>
      {notice.action === null ? null : (
        <Button size="xs" disabled={busy} onClick={notice.run}>
          {busy ? <Spinner /> : null}
          {notice.action}
        </Button>
      )}
    </div>
  );
}

function Workshop({
  environmentId,
  httpBaseUrl,
}: {
  readonly environmentId: EnvironmentId;
  readonly httpBaseUrl: string | null;
}) {
  const gt = useGT();
  const m = useMessages();
  const wide = useMediaQuery("xl");
  const workshop = useArduinoWorkshop(httpBaseUrl);
  const { state, sketches } = workshop;
  const chat = useArduinoChat({
    environmentId,
    workspaceRoot: state?.workspaceRoot ?? null,
    prepareWorkspace: workshop.prepareWorkspace,
  });
  const model = useArduinoModel(environmentId);
  const choice = useHardwareChoice(workshop.ports);
  const { board, port } = choice;

  const [pickedView, setView] = useState<View>("bench");
  const view = wide && pickedView === "chat" ? "bench" : pickedView;
  const [runTab, setRunTab] = useState<RunTab>("output");
  const [openChat, setOpenChat] = useState<OpenChat>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const listed = sketches?.find((item) => item.name === picked) ?? sketches?.[0] ?? null;
  // Pinned once known: the list is newest first, and an agent's save must not switch the editor.
  if (listed !== null && listed.name !== picked) setPicked(listed.name);
  const file = useSketchFile(workshop, listed);

  const mayDrop = async () =>
    !file.dirty ||
    ((await requestConfirmDialog(gt("Leave without saving? Your changes to this file are lost."), {
      variant: "destructive",
    })) ??
      false);
  useBlocker({
    shouldBlockFn: async () => !(await mayDrop()),
    enableBeforeUnload: () => file.dirty,
  });

  const followAgentFiles = useStableCallback(async () => {
    const before = new Set(sketches?.map((item) => item.name));
    void workshop.refreshMaterials();
    const now = await workshop.refreshSketches();
    const added = now?.find((item) => !before.has(item.name));
    if (sketches !== null && added !== undefined && !file.dirty) setPicked(added.name);
  });
  const working = chat.threads.some(isThreadWorking);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls the sketch folder on the server while an agent writes in it
  useEffect(() => {
    if (!working) return;
    const timer = setInterval(() => void followAgentFiles(), AGENT_FILES_INTERVAL_MS);
    return () => {
      clearInterval(timer);
      void followAgentFiles();
    };
  }, [followAgentFiles, working]);

  /** Starts a chat about the bench as it stands and shows it. */
  const ask = async (question: string, title = question): Promise<boolean> => {
    if (model.selection === null) return false;
    // The agent reads the file, so it has to hold what is on screen.
    if (file.dirty && !(await file.save())) return false;
    const situation = benchSituation({
      board,
      port,
      sketch: listed?.name ?? null,
      parts: workshop.materials?.materials.length ?? 0,
      state,
    });
    const ref = await chat.start({
      text: `${question}\n\n${situation}`,
      title,
      modelSelection: model.selection,
    });
    if (ref === null) return false;
    setOpenChat(ref.threadId);
    if (!wide) setView("chat");
    return true;
  };

  const create = async (wanted: string, code: string, wiring: LessonWiring) => {
    if (!(await mayDrop())) return;
    try {
      await workshop.prepareWorkspace();
      const taken = (await workshop.refreshSketches())?.map((item) => item.name) ?? [];
      const made = await workshop.createSketch({
        name: freeSketchName(wanted, taken),
        code,
        wiring,
      });
      await workshop.refreshSketches();
      file.dropChanges();
      setPicked(made.name);
      setView("bench");
    } catch (cause) {
      workshop.report(cause);
    }
  };

  const addPart = (part: string) =>
    ask(
      gt(
        "Add this part to the diagram of the open sketch: {part}. Look up its real pins and choose free pins on my board. Change only the diagram, not the code.",
        { part },
      ),
      gt("Diagram: {part}", { part }),
    );
  const fix = () =>
    void ask(gt("The last build failed. Find out why, fix the sketch and compile it."));
  const chatPane = (
    <ArduinoChatPane
      chat={chat}
      open={openChat}
      onOpen={setOpenChat}
      model={model}
      onAsk={ask}
      quickAsks={
        listed === null
          ? [
              {
                label: gt("What can I build with a few parts?"),
                text: gt(
                  "Suggest three small projects for my board and list the parts each needs.",
                ),
              },
            ]
          : [
              {
                label: gt("Explain this sketch"),
                text: gt(
                  "Explain the open sketch step by step, as if I had never seen Arduino code.",
                ),
              },
              {
                label: gt("Check my wiring"),
                text: gt(
                  "Check the wiring of the open sketch against its code. Look for missing resistors, wrong voltages and pins that do not fit.",
                ),
              },
              {
                label: gt("Explain it with pictures"),
                text: gt(
                  "Make a picture page that explains the open sketch: the circuit, the signal over time and what each part does.",
                ),
              },
            ]
      }
    />
  );
  const error = workshop.error ?? chat.error;

  return (
    <>
      <WorkspacePageHeader electron={isElectron} reserveNativeControls className="border-b">
        <WorkspaceBreadcrumb ariaLabel={gt("Location")} className="flex-1">
          <WorkspaceBreadcrumbItem current>
            <WorkspaceBreadcrumbText>{gt("Arduino")}</WorkspaceBreadcrumbText>
          </WorkspaceBreadcrumbItem>
        </WorkspaceBreadcrumb>
      </WorkspacePageHeader>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
        <ToggleGroup
          aria-label={gt("Section")}
          value={[view]}
          onValueChange={(next) => {
            const value = VIEWS.find((item) => item === next[0]);
            if (value !== undefined) setView(value);
          }}
        >
          <Toggle value="bench">
            {gt("Bench", { $context: "tab: the workbench where a sketch is written and run" })}
          </Toggle>
          <Toggle value="materials">
            {gt("Parts", { $context: "tab: electronic parts the person owns or has to buy" })}
          </Toggle>
          <Toggle value="lessons">{gt("Lessons")}</Toggle>
          <Toggle value="robot">
            {gt("Robot", { $context: "tab: controls of the desk robot" })}
          </Toggle>
          {wide ? null : <Toggle value="chat">{gt("Chat")}</Toggle>}
        </ToggleGroup>
        {view === "robot" ? null : <HardwarePickers workshop={workshop} choice={choice} />}
      </div>
      {view === "robot" ? null : <SetupNotice workshop={workshop} choice={choice} />}
      {error === null ? null : (
        <div
          role="alert"
          className="flex shrink-0 items-center gap-3 border-b px-4 py-2 text-xs text-destructive-foreground"
        >
          <span className="min-w-0 flex-1">{error}</span>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={gt("Dismiss")}
            onClick={() => {
              workshop.dismissError();
              chat.dismissError();
            }}
          >
            <XIcon aria-hidden />
          </Button>
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {view === "bench" ? (
            <Bench
              workshop={workshop}
              file={file}
              sketch={listed}
              onPick={(name) =>
                void mayDrop().then((drop) => {
                  if (!drop) return;
                  file.dropChanges();
                  setPicked(name);
                })
              }
              onCreateEmpty={() => void create("sketch", EMPTY_SKETCH, null)}
              onLessons={() => setView("lessons")}
              board={board}
              port={port}
              model={model}
              starting={chat.starting}
              noModelMessage={chat.noModelMessage}
              onWrite={(goal, team) => ask(team ? `${teamTaskPrompt(m)}${goal}` : goal, goal)}
              onFix={fix}
              onAddPart={addPart}
              tab={runTab}
              onTab={setRunTab}
            />
          ) : null}
          {view === "materials" ? (
            <MaterialsView
              workshop={workshop}
              model={model}
              starting={chat.starting}
              noModelMessage={chat.noModelMessage}
              sketch={listed?.name ?? null}
              onAsk={ask}
              onAddToDiagram={(part) =>
                void addPart(part).then((started) => {
                  if (started && wide) setView("bench");
                })
              }
            />
          ) : null}
          {view === "lessons" ? (
            <LessonsView
              board={board}
              canAsk={!chat.starting && model.selection !== null}
              onUse={(lesson: ArduinoLesson) => {
                const { code, wiring } = lesson.build(board, m);
                return create(lesson.sketch, code, wiring);
              }}
              onAsk={(lesson) =>
                void ask(
                  gt(
                    'Teach me the lesson "{lesson}" on my board. Start with the idea, then the wires, then the code, and end with one small exercise.',
                    { lesson: m(lesson.title) },
                  ),
                  m(lesson.title),
                )
              }
            />
          ) : null}
          {view === "robot" ? <RobotTab httpBaseUrl={httpBaseUrl} /> : null}
          {view === "chat" ? chatPane : null}
        </div>
        {wide ? (
          <aside className="flex min-h-0 w-104 shrink-0 flex-col border-s">{chatPane}</aside>
        ) : null}
      </div>
    </>
  );
}

type LessonWiring = ReturnType<ArduinoLesson["build"]>["wiring"] | null;

/** Everything Arduino in one place: write, wire, run, learn and ask. */
export function ArduinoPage() {
  const environmentId = usePrimaryEnvironmentId();
  const httpBaseUrl = useEnvironmentHttpBaseUrl(environmentId);
  if (environmentId === null) {
    return (
      <p className="m-auto text-sm text-muted-foreground">
        <T>Connect to a Lunax server first.</T>
      </p>
    );
  }
  return <Workshop key={environmentId} environmentId={environmentId} httpBaseUrl={httpBaseUrl} />;
}
