import { T, useGT, useMessages, Var } from "gt-react";
import { MessageCircleQuestionIcon, PlayIcon } from "lucide-react";
import { useState } from "react";

import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import type { ArduinoBoard } from "./arduinoBoards";
import { ARDUINO_LESSONS, type ArduinoLesson } from "./arduinoLessons";
import { LessonFigure } from "./LessonFigure";
import { LessonPhoto } from "./LessonPhoto";
import { WiringDiagram } from "./WiringDiagram";

/** Lessons in pictures: one idea to play with, where each wire goes, and the code behind it. */
export function LessonsView({
  board,
  onUse,
  onAsk,
  canAsk,
}: {
  readonly board: ArduinoBoard;
  readonly onUse: (lesson: ArduinoLesson) => Promise<void>;
  readonly onAsk: (lesson: ArduinoLesson) => void;
  readonly canAsk: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const [openId, setOpenId] = useState(ARDUINO_LESSONS[0]!.id);
  const [using, setUsing] = useState(false);
  const lesson = ARDUINO_LESSONS.find((candidate) => candidate.id === openId)!;
  const { code, wiring } = lesson.build(board, m);

  return (
    <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
      <nav
        aria-label={gt("Lessons")}
        className="shrink-0 overflow-x-auto border-b p-2 lg:w-60 lg:overflow-y-auto lg:border-e lg:border-b-0"
      >
        <ol className="flex gap-1 lg:flex-col">
          {ARDUINO_LESSONS.map((item, index) => (
            <li key={item.id} className="shrink-0">
              <button
                type="button"
                aria-current={item.id === openId ? "true" : undefined}
                onClick={() => setOpenId(item.id)}
                className={cn(
                  "flex w-full items-baseline gap-2.5 rounded-lg px-2.5 py-2 text-start text-sm text-muted-foreground hover:bg-accent/50",
                  item.id === openId && "bg-accent text-foreground",
                )}
              >
                <span className="font-mono text-xs text-primary tabular-nums">{index + 1}</span>
                {m(item.title)}
              </button>
            </li>
          ))}
        </ol>
      </nav>
      <article className="@container min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-xl font-semibold text-balance">{m(lesson.title)}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{m(lesson.goal)}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={!canAsk} onClick={() => onAsk(lesson)}>
              <MessageCircleQuestionIcon aria-hidden />
              <T>Ask about this lesson</T>
            </Button>
            <Button
              size="sm"
              disabled={using}
              onClick={() => {
                setUsing(true);
                void onUse(lesson).finally(() => setUsing(false));
              }}
            >
              <PlayIcon aria-hidden />
              <T>Open it on the bench</T>
            </Button>
          </div>
        </header>
        <div className="grid items-start gap-x-8 gap-y-6 @3xl:grid-cols-2">
          <section className="flex min-w-0 flex-col gap-3">
            <LessonPhoto lesson={lesson.id} />
            <LessonFigure key={lesson.id} lesson={lesson.id} board={board} />
            <p className="text-sm leading-relaxed text-pretty">{m(lesson.how)}</p>
            <p className="border-s-2 border-primary ps-3 text-sm text-pretty">
              <span className="block text-xs text-muted-foreground">
                <T>Try next</T>
              </span>
              {m(lesson.next)}
            </p>
          </section>
          <section className="min-w-0">
            <h3 className="mb-2 text-sm font-medium">
              <T>
                Wiring on the <Var>{board.name}</Var>
              </T>
            </h3>
            <WiringDiagram
              key={`${lesson.id}:${board.fqbn}`}
              wiring={wiring}
              boardName={board.name}
            />
            {board.typicalPins ? (
              <p className="mt-3 border-s-2 border-warning ps-3 text-xs text-pretty text-muted-foreground">
                <T>
                  These pins are typical for the chip, not checked on this very board. Compare them
                  with your board's pin map before you connect power.
                </T>
              </p>
            ) : null}
          </section>
          <section className="min-w-0 @3xl:col-span-2">
            <h3 className="mb-2 text-sm font-medium">
              <T>The code</T>
            </h3>
            <pre className="overflow-x-auto rounded-xl border bg-card p-3 font-mono text-xs leading-5">
              <code>{code}</code>
            </pre>
          </section>
        </div>
      </article>
    </div>
  );
}
