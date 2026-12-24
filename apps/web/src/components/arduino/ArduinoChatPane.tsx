import type { ScopedThreadRef } from "@t3tools/contracts";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { T, useGT } from "gt-react";
import { ExternalLinkIcon, PlusIcon } from "lucide-react";
import { lazy, Suspense, useState } from "react";

import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Spinner } from "../ui/spinner";
import { Textarea } from "../ui/textarea";
import { useOpenThreadPage } from "../workflows/WorkflowThreadPane";
import { type ArduinoModel, ArduinoModelPicker } from "./ArduinoModel";
import type { ArduinoChat } from "./useArduinoChat";

const WorkflowThreadPane = lazy(() => import("../workflows/WorkflowThreadPane"));

export interface QuickAsk {
  readonly label: string;
  readonly text: string;
}

/** Which chat the pane shows: a thread by id, the empty form, or whichever is newest. */
export type OpenChat = ScopedThreadRef["threadId"] | "new" | null;

/** The workshop's own chats, beside the bench. */
export function ArduinoChatPane({
  chat,
  open,
  onOpen,
  model,
  quickAsks,
  onAsk,
}: {
  readonly chat: ArduinoChat;
  readonly open: OpenChat;
  readonly onOpen: (open: OpenChat) => void;
  readonly model: ArduinoModel;
  readonly quickAsks: ReadonlyArray<QuickAsk>;
  /** Starts a chat with this question. Gives back whether it started. */
  readonly onAsk: (text: string) => Promise<boolean>;
}) {
  const gt = useGT();
  const openThreadPage = useOpenThreadPage();
  const [text, setText] = useState("");
  const shell =
    open === "new"
      ? undefined
      : (chat.threads.find((thread) => thread.id === open) ?? chat.threads[0]);
  const threadRef = shell === undefined ? null : scopeThreadRef(shell.environmentId, shell.id);
  const blocked = chat.starting || model.selection === null;

  const ask = async (question: string) => {
    if (question.trim() === "" || blocked) return;
    if (await onAsk(question.trim())) setText("");
  };

  return (
    <section className="flex min-h-0 flex-1 flex-col" aria-label={gt("Arduino chat")}>
      <div className="flex shrink-0 items-center gap-1.5 border-b px-3 py-2">
        {chat.threads.length === 0 ? (
          <h2 className="flex-1 text-sm font-medium">
            <T>Arduino chat</T>
          </h2>
        ) : (
          <Select
            value={shell?.id ?? "new"}
            onValueChange={(value) =>
              onOpen(chat.threads.find((thread) => thread.id === value)?.id ?? "new")
            }
          >
            <SelectTrigger size="sm" className="min-w-0 flex-1" aria-label={gt("Chat")}>
              <SelectValue>{shell?.title ?? gt("New chat")}</SelectValue>
            </SelectTrigger>
            <SelectPopup>
              {shell === undefined ? <SelectItem value="new">{gt("New chat")}</SelectItem> : null}
              {chat.threads.map((thread) => (
                <SelectItem key={thread.id} value={thread.id}>
                  {thread.title}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        )}
        {threadRef === null ? null : (
          <>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={gt("New chat")}
              onClick={() => onOpen("new")}
            >
              <PlusIcon aria-hidden />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={gt("Open as a full thread")}
              onClick={() => openThreadPage(threadRef)}
            >
              <ExternalLinkIcon aria-hidden />
            </Button>
          </>
        )}
      </div>
      {threadRef === null ? (
        <form
          className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3"
          onSubmit={(event) => {
            event.preventDefault();
            void ask(text);
          }}
        >
          <Textarea
            value={text}
            rows={4}
            onChange={(event) => setText(event.target.value)}
            aria-label={gt("Your question")}
            placeholder={gt("Ask about a part, a wire or the open sketch")}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <ArduinoModelPicker model={model} />
            <Button type="submit" size="sm" disabled={blocked || text.trim() === ""}>
              {chat.starting ? <Spinner /> : null}
              <T context="verb, send a question to the agent">Ask</T>
            </Button>
          </div>
          {quickAsks.length === 0 ? null : (
            <ul className="mt-1 divide-y border-y text-sm">
              {quickAsks.map((quick) => (
                <li key={quick.label}>
                  <button
                    type="button"
                    disabled={blocked}
                    onClick={() => void ask(quick.text)}
                    className="w-full py-2 text-start text-muted-foreground hover:text-foreground disabled:opacity-60"
                  >
                    {quick.label}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {model.selection === null ? (
            <p className="text-xs text-muted-foreground">{chat.noModelMessage}</p>
          ) : null}
        </form>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          <Suspense fallback={<Spinner className="m-auto" />}>
            <WorkflowThreadPane key={threadRef.threadId} threadRef={threadRef} />
          </Suspense>
        </div>
      )}
    </section>
  );
}
