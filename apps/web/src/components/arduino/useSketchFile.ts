import type { ArduinoSketch } from "@t3tools/contracts";
import { useEffect, useRef, useState } from "react";

import { useStableCallback } from "../../hooks/useStableCallback";
import {
  isDirty,
  isStale,
  openSketch,
  type OpenSketch,
  receiveSketch,
  sketchCode,
} from "./sketchFile.logic";
import { type ArduinoWorkshop, isRequestError } from "./useArduinoWorkshop";

/** The sketch in the editor, kept in step with its file without losing what is typed. */
export function useSketchFile(workshop: ArduinoWorkshop, listed: ArduinoSketch | null) {
  const [held, setHeld] = useState<OpenSketch | null>(null);
  const [saving, setSaving] = useState(false);
  /** Counts saves, so a read that began before one cannot bring the older text back. */
  const saves = useRef(0);
  const name = listed?.name ?? null;
  const updatedAt = listed?.updatedAt ?? null;

  const read = useStableCallback(async (wanted: string, isCurrent: () => boolean) => {
    const begun = saves.current;
    try {
      const file = await workshop.readSketch(wanted);
      if (isCurrent() && begun === saves.current) setHeld((now) => receiveSketch(now, file));
    } catch (cause) {
      if (isCurrent()) workshop.report(cause);
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the file from the server again whenever it changed on disk
  useEffect(() => {
    if (name === null) return;
    let current = true;
    void read(name, () => current);
    return () => {
      current = false;
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- a new date on the file is what asks for another read
  }, [name, read, updatedAt]);

  const open = held !== null && held.disk.name === name ? held : null;

  /** Writes what is typed. Gives back whether the file on disk now is what the editor shows. */
  const save = async (): Promise<boolean> => {
    if (open === null || saving) return false;
    if (!isDirty(open)) return true;
    setSaving(true);
    saves.current += 1;
    const written = await workshop
      .saveSketch(open.disk.name, sketchCode(open), open.disk.revision)
      .then(
        (saved) => {
          saves.current += 1;
          setHeld((now) =>
            now?.disk.name === saved.name ? { ...now, disk: saved, baseline: saved } : now,
          );
          void workshop.refreshSketches();
          return true;
        },
        async (cause: unknown) => {
          workshop.report(cause);
          if (isRequestError(cause) && cause.code === "conflict")
            await read(open.disk.name, () => true);
          return false;
        },
      );
    setSaving(false);
    return written;
  };

  return {
    open,
    code: open === null ? "" : sketchCode(open),
    dirty: open !== null && isDirty(open),
    stale: open !== null && isDirty(open) && isStale(open),
    saving,
    save,
    edit: (draft: string) => setHeld((now) => (now === null ? now : { ...now, draft })),
    dropChanges: () => setHeld((now) => (now === null ? now : openSketch(now.disk))),
  };
}

export type SketchFile = ReturnType<typeof useSketchFile>;
