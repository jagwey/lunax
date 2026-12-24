import { useGT } from "gt-react";
import { useEffect, useState } from "react";

import { useStableCallback } from "../../hooks/useStableCallback";
import {
  type ControlCenterHardwareData,
  LunaxHardwareCenterSection,
  normalizeHardwareData,
} from "../lunax/LunaxHardwareCenterSection";
import { lunaxFetch } from "../lunax/LunaxVoiceHud";
import { Spinner } from "../ui/spinner";

/** The desk robot and the arc reactor: the same panel as in the Lunax control centre. */
export function RobotTab({ httpBaseUrl }: { readonly httpBaseUrl: string | null }) {
  const gt = useGT();
  const [data, setData] = useState<ControlCenterHardwareData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useStableCallback(async () => {
    try {
      const [status, ports] = await Promise.all([
        lunaxFetch(httpBaseUrl, "/api/lunax/hardware/status"),
        lunaxFetch(httpBaseUrl, "/api/lunax/hardware/serial/ports"),
      ]);
      if (!status.ok) {
        setError(gt("The server answered with status {status}.", { status: status.status }));
        return;
      }
      setData(normalizeHardwareData(await status.json(), ports.ok ? await ports.json() : null));
      setError(null);
    } catch {
      setError(gt("Lunax could not reach the server."));
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks the server for the robot's state when the tab opens
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both p-4">
      {error === null ? null : (
        <p role="alert" className="mb-3 text-sm text-destructive-foreground">
          {error}
        </p>
      )}
      {data === null ? (
        error === null ? (
          <Spinner className="mx-auto mt-10" />
        ) : null
      ) : (
        <LunaxHardwareCenterSection
          httpBaseUrl={httpBaseUrl}
          data={data}
          onDataChange={setData}
          onRefresh={load}
          onError={setError}
        />
      )}
    </div>
  );
}
