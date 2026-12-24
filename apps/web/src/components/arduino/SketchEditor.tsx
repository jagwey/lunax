import type { ArduinoProblem, ArduinoSketchFile } from "@t3tools/contracts";
import type { FileContents } from "@pierre/diffs";
import { Editor, type EditorFactory, type EditorOptions, type Marker } from "@pierre/diffs/edit";
import { EditProvider, File, Virtualizer } from "@pierre/diffs/react";
import { useEffect, useRef } from "react";

import { useTheme } from "../../hooks/useTheme";
import { resolveDiffThemeName } from "../../lib/diffRendering";
import { PREFERRED_HIGHLIGHTER } from "../../lib/syntaxHighlighting";
import { DiffWorkerPoolProvider } from "../DiffWorkerPoolProvider";
import { FILE_LINK_REVEAL_UNSAFE_CSS } from "../files/fileSurfaceChrome";
import { useEditableAfterHighlight } from "../files/useEditableAfterHighlight";

type InoEditor = Editor<"file", undefined, undefined>;
const createEditor: EditorFactory<undefined, undefined> = (editorType, options, editStateKey) =>
  new Editor(editorType, options, editStateKey);

const markersOf = (problems: ReadonlyArray<ArduinoProblem>): Marker[] =>
  problems.flatMap((problem) =>
    problem.line === null
      ? []
      : [
          {
            start: { line: problem.line - 1, character: 0 },
            end: { line: problem.line - 1, character: Number.MAX_SAFE_INTEGER },
            severity: problem.severity,
            message: problem.message,
            source: "arduino-cli",
          },
        ],
  );

function Surface({
  file,
  problems,
  onChange,
}: {
  readonly file: ArduinoSketchFile;
  readonly problems: ReadonlyArray<ArduinoProblem>;
  readonly onChange: (code: string) => void;
}) {
  const { resolvedTheme } = useTheme();
  const editorRef = useRef<InoEditor | null>(null);
  const shown: FileContents = {
    name: `${file.name}.ino`,
    contents: file.code,
    lang: "cpp",
    cacheKey: `arduino:${file.name}:${file.revision}:${file.code.length}`,
  };
  const { ready, onPostRender } = useEditableAfterHighlight(shown);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the editor draws markers itself and takes them only through its own method
  useEffect(() => {
    editorRef.current?.setMarkers(markersOf(problems));
  }, [problems]);

  const editorOptions: EditorOptions<"file", undefined, undefined> = {
    onAttach: (editor) => {
      editorRef.current = editor;
      editor.setMarkers(markersOf(problems));
    },
    onComplete: () => {
      editorRef.current = null;
    },
  };
  return (
    <EditProvider createEditor={createEditor}>
      <Virtualizer
        className="min-h-0 flex-1 overflow-auto bg-(--code-background,var(--background))"
        config={{ overscrollSize: 600, intersectionObserverMargin: 1200 }}
      >
        <File
          file={shown}
          edit={ready}
          editorOptions={editorOptions}
          onEditChange={({ file: next }) => onChange(next.contents)}
          options={{
            disableFileHeader: true,
            overflow: "scroll",
            theme: resolveDiffThemeName(resolvedTheme),
            preferredHighlighter: PREFERRED_HIGHLIGHTER,
            themeType: resolvedTheme,
            unsafeCSS: FILE_LINK_REVEAL_UNSAFE_CSS,
            onPostRender: (_container, instance, phase) => onPostRender(instance.file, phase),
          }}
          className="min-h-full"
        />
      </Virtualizer>
    </EditProvider>
  );
}

/** The code of one sketch, with the last build's problems marked on their lines. */
export default function SketchEditor(props: Parameters<typeof Surface>[0]) {
  return (
    <DiffWorkerPoolProvider>
      <Surface {...props} />
    </DiffWorkerPoolProvider>
  );
}
