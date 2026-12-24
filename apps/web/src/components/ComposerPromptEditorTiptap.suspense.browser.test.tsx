import { Component, createRef, type ReactNode, Suspense, use, useState } from "react";
import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render, stubGlobal } from "../../test/render";
import {
  ComposerPromptEditorTiptap as ComposerPromptEditor,
  type ComposerPromptEditorHandle,
} from "./ComposerPromptEditorTiptap";

class FailureBoundary extends Component<{
  readonly onFailure: (error: unknown) => void;
  readonly children: ReactNode;
}> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(error: unknown) {
    this.props.onFailure(error);
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

function Late({ part }: { part: Promise<string> }) {
  return <p>{use(part)}</p>;
}

const editorRef = createRef<ComposerPromptEditorHandle>();

function Chat({ part }: { part: Promise<string> }) {
  const [value, setValue] = useState("first words");
  return (
    <Suspense fallback={<p>Loading</p>}>
      <ComposerPromptEditor
        editorRef={editorRef}
        value={value}
        cursor={0}
        contextRecords={new Map()}
        skills={[]}
        disabled={false}
        placeholder=""
        onChange={setValue}
        onPaste={() => {}}
      />
      <Late part={part} />
    </Suspense>
  );
}

function Page({ part, onFailure }: { part: Promise<string>; onFailure: (error: unknown) => void }) {
  const [open, setOpen] = useState(false);
  return open ? (
    <FailureBoundary onFailure={onFailure}>
      <Chat part={part} />
    </FailureBoundary>
  ) : (
    <button type="button" onClick={() => setOpen(true)}>
      Open chat
    </button>
  );
}

// React holds back a commit that soon follows a fallback. Tiptap destroys an editor whose
// component is not mounted a moment after its render, so that commit finds a destroyed editor.
it("opens a composer whose first commit was held back", async () => {
  let load = (_text: string) => {};
  const part = new Promise<string>((resolve) => {
    load = resolve;
  });
  const failures: unknown[] = [];
  await using _screen = await render(
    <Page part={part} onFailure={(error) => failures.push(error)} />,
  );
  // Inside act React commits at once, which is not what a browser does.
  using _outsideAct = stubGlobal("IS_REACT_ACT_ENVIRONMENT", false);
  await page.getByRole("button", { name: "Open chat" }).click();
  await expect.element(page.getByText("Loading")).toBeVisible();
  load("Part is here");

  await expect
    .poll(() => failures.length > 0 || page.getByText("Part is here").query() !== null)
    .toBe(true);
  expect(failures).toEqual([]);
  const composer = page.getByRole("textbox");
  await expect.element(composer).toHaveTextContent("first words");
  await composer.fill("next words");
  await expect.element(composer).toHaveTextContent("next words");
});
