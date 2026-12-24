import { useAtomValue } from "@effect/atom-react";
import { useGT } from "gt-react";
import { useEffect, useEffectEvent, useRef } from "react";

import { useStartCommandThread } from "../../hooks/useStartCommandThread";
import { allReachableShellsLiveAtom } from "../../state/shell";
import { toastManager } from "../ui/toast";
import { subscribeAmbientHudCommands, takeAmbientHudCommands } from "./ambientHudCommand";

/** Opens commands typed or spoken into the spotlight HUD in the main window. */
export function AmbientHudCommandReceiver() {
  const gt = useGT();
  const startCommandThread = useStartCommandThread();
  // Projects decide where a command goes, so commands wait in storage until they are known.
  const projectsSettled = useAtomValue(allReachableShellsLiveAtom);
  const queueRef = useRef<Promise<void>>(Promise.resolve());

  const openCommand = useEffectEvent(async (prompt: string) => {
    if (await startCommandThread(prompt)) return;
    toastManager.add({
      type: "error",
      title: gt("Komutu çalıştırmak için önce ana pencerede bir ortam bağlayın."),
      description: prompt,
    });
  });

  const receive = useEffectEvent(() => {
    for (const prompt of takeAmbientHudCommands()) {
      queueRef.current = queueRef.current.then(() => openCommand(prompt)).catch(() => undefined);
    }
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drains commands the HUD window leaves in shared storage
  useEffect(() => {
    if (!projectsSettled) return;
    receive();
    return subscribeAmbientHudCommands(() => receive());
  }, [projectsSettled]);

  return null;
}
