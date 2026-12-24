import {
  ArduinoErrorBody,
  type ArduinoLine,
  type ArduinoPort,
  ArduinoPortsResult,
  type ArduinoRunBody,
  type ArduinoSketch,
  type ArduinoSketchFile,
  ArduinoSketchesResult,
  ArduinoMaterials,
  ArduinoSketchFile as ArduinoSketchFileSchema,
  ArduinoWorkshopEvent,
  type ArduinoWorkshopState,
  type ArduinoCreateSketchBody,
  type ArduinoMonitorBody,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { useEffect, useState } from "react";

import { useStableCallback } from "../../hooks/useStableCallback";

import type { Materials } from "./materials.logic";
import { followLunaxEventStream } from "../lunax/lunaxEventStream";
import { lunaxFetch } from "../lunax/LunaxVoiceHud";

const API = "/api/lunax/arduino";
const KEPT_LINES = 2_000;

const decodeEvent = Schema.decodeUnknownSync(ArduinoWorkshopEvent);
const decodeError = Schema.decodeUnknownSync(ArduinoErrorBody);
const decodePorts = Schema.decodeUnknownSync(ArduinoPortsResult);
const decodeSketches = Schema.decodeUnknownSync(ArduinoSketchesResult);
const decodeSketchFile = Schema.decodeUnknownSync(ArduinoSketchFileSchema);

const decodeMaterials = Schema.decodeUnknownSync(ArduinoMaterials);

export class ArduinoRequestError extends Schema.TaggedError<ArduinoRequestError>()(
  "ArduinoRequestError",
  { code: Schema.String, detail: Schema.String },
) {
  override get message() {
    return this.detail;
  }
}

export const isRequestError = Schema.is(ArduinoRequestError);

/** The workshop of one environment: what its server reports, and everything a screen may ask of it. */
export function useArduinoWorkshop(httpBaseUrl: string | null) {
  const gt = useGT();
  const [state, setState] = useState<ArduinoWorkshopState | null>(null);
  const [lines, setLines] = useState<ReadonlyArray<ArduinoLine>>([]);
  const [ports, setPorts] = useState<ReadonlyArray<ArduinoPort>>([]);
  const [sketches, setSketches] = useState<ReadonlyArray<ArduinoSketch> | null>(null);
  const [materials, setMaterials] = useState<ArduinoMaterials | null>(null);
  const [error, setError] = useState<string | null>(null);

  const request = async (method: string, path: string, body?: unknown): Promise<unknown> => {
    const response = await lunaxFetch(httpBaseUrl, `${API}${path}`, {
      method,
      ...(body === undefined
        ? {}
        : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    });
    const answer: unknown = await response.json().catch(() => null);
    if (response.ok) return answer;
    let failure: typeof ArduinoErrorBody.Type;
    try {
      failure = decodeError(answer);
    } catch {
      failure = {
        error: "failed",
        message: gt("The server answered with status {status}.", { status: response.status }),
      };
    }
    throw new ArduinoRequestError({ code: failure.error, detail: failure.message });
  };

  const messageOf = (cause: unknown): string => {
    if (isRequestError(cause)) {
      if (cause.code === "port_in_use") {
        return gt("Another program is using this port. Close it, or stop the robot connection.");
      }
      if (cause.code === "busy") return gt("Something is still running. Wait for it or stop it.");
      if (cause.code === "tool_missing") return gt("Install the Arduino tool first.");
      return cause.message;
    }
    return gt("Lunax could not reach the server.");
  };

  /** Runs one request and shows its failure on the page. Gives back whether it went through. */
  const attempt = async (work: () => Promise<unknown>): Promise<boolean> => {
    setError(null);
    try {
      await work();
      return true;
    } catch (cause) {
      setError(messageOf(cause));
      return false;
    }
  };

  const refreshPorts = useStableCallback(async () => {
    try {
      setPorts(decodePorts(await request("GET", "/ports")).ports);
    } catch {
      // Listing needs the Arduino tool; until it is there the page offers to install it.
      setPorts([]);
    }
  });

  /** Gives back the list, or null when it could not be read. */
  const refreshSketches = useStableCallback(async () => {
    try {
      const list = decodeSketches(await request("GET", "/sketches")).sketches;
      setSketches(list);
      return list;
    } catch (cause) {
      setError(messageOf(cause));
      return null;
    }
  });

  const refreshMaterials = useStableCallback(async () => {
    try {
      setMaterials(decodeMaterials(await request("GET", "/materials")));
    } catch (cause) {
      setError(messageOf(cause));
    }
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- follows the server's event stream while the page is open
  useEffect(() => {
    let toolSeen = false;
    return followLunaxEventStream({
      open: (init) => lunaxFetch(httpBaseUrl, `${API}/events`, init),
      onEvent: (raw) => {
        const event = decodeEvent(raw);
        if (event.type === "lines") {
          setLines((now) => [...now, ...event.lines].slice(-KEPT_LINES));
        } else if (event.type === "history") {
          // Sent once per connection, so whatever changed while it was away is read again.
          setLines(event.lines);
          void refreshSketches();
          void refreshMaterials();
          if (toolSeen) void refreshPorts();
        } else {
          setState(event.state);
          const ready = event.state.tool.path !== null;
          if (ready && !toolSeen) void refreshPorts();
          toolSeen = ready;
        }
      },
    });
  }, [httpBaseUrl, refreshMaterials, refreshPorts, refreshSketches]);

  const toolReady = state !== null && state.tool.path !== null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- listens to the window: a board is usually plugged in while another one has the focus
  useEffect(() => {
    if (!toolReady) return;
    const refresh = () => void refreshPorts();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [refreshPorts, toolReady]);

  return {
    state,
    lines,
    ports,
    sketches,
    materials,
    error,
    dismissError: () => setError(null),
    report: (cause: unknown) => setError(messageOf(cause)),
    toolReady,
    refreshPorts,
    refreshSketches,
    refreshMaterials,
    /** Changes the list as it is on disk now, so that what an agent just added is kept. */
    changeMaterials: (change: (now: Materials) => Materials) =>
      attempt(async () => {
        const now = decodeMaterials(await request("GET", "/materials"));
        setMaterials(now);
        if (now.broken) return;
        const next = change(now.materials);
        if (next === now.materials) return;
        setMaterials(
          decodeMaterials(
            await request("PUT", "/materials", { materials: next, revision: now.revision }),
          ),
        );
      }),
    clearLines: () => setLines([]),
    prepareWorkspace: () => request("POST", "/workspace"),
    readSketch: async (name: string): Promise<ArduinoSketchFile> =>
      decodeSketchFile(await request("GET", `/sketches/${encodeURIComponent(name)}`)),
    createSketch: async (body: ArduinoCreateSketchBody): Promise<ArduinoSketchFile> =>
      decodeSketchFile(await request("POST", "/sketches", body)),
    saveSketch: async (name: string, code: string, revision: string): Promise<ArduinoSketchFile> =>
      decodeSketchFile(
        await request("PUT", `/sketches/${encodeURIComponent(name)}`, { code, revision }),
      ),
    installTool: () => attempt(() => request("POST", "/tool")),
    installCore: (core: string) => attempt(() => request("POST", "/cores", { core })),
    installLibrary: (library: string) => attempt(() => request("POST", "/libraries", { library })),
    run: (body: ArduinoRunBody) => attempt(() => request("POST", "/run", body)),
    cancelRun: () => attempt(() => request("DELETE", "/run")),
    openMonitor: (body: ArduinoMonitorBody) => attempt(() => request("POST", "/monitor", body)),
    closeMonitor: () => attempt(() => request("DELETE", "/monitor")),
    send: (text: string) => attempt(() => request("POST", "/monitor/send", { text })),
  };
}

export type ArduinoWorkshop = ReturnType<typeof useArduinoWorkshop>;
