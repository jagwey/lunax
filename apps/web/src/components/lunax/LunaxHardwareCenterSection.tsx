import { T, useGT, Var } from "gt-react";
import {
  ActivityIcon,
  BotIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CpuIcon,
  Gamepad2Icon,
  OctagonAlertIcon,
  PlugIcon,
  PowerIcon,
  RadioIcon,
  SendIcon,
  SunIcon,
  TerminalIcon,
  Trash2Icon,
  UnplugIcon,
  UsbIcon,
} from "lucide-react";
import { useState, type FormEvent } from "react";

import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { lunaxFetch } from "./LunaxVoiceHud";

export interface HardwareSerialPort {
  readonly port: string;
  readonly description: string;
  readonly chip: string;
  readonly vid: number | null;
  readonly pid: number | null;
  readonly espLikely: boolean;
}

export interface HardwareDeviceItem {
  readonly id: string;
  readonly kind: "desk_robot" | "arc_reactor";
  readonly name: string;
  readonly connected: boolean;
  readonly reconnecting: boolean;
  readonly transport: "serial" | "wifi" | "simulation" | null;
  readonly port: string | null;
  readonly simulation: boolean;
}

export interface HardwareIrItem {
  readonly id: string;
  readonly name: string;
  readonly protocol: string;
  readonly address: string;
  readonly command: string;
  readonly rawHex: string;
  readonly bits: number;
  readonly createdAt: string;
}

export interface HardwareRfidItem {
  readonly uid: string;
  readonly name: string;
  readonly authorized: boolean;
  readonly actionExpression: string | null;
  readonly actionLedMode: string | null;
  readonly createdAt: string;
}

export interface HardwareConsoleItem {
  readonly seq: number;
  readonly ts: number;
  readonly dir: "tx" | "rx" | "err";
  readonly raw: string;
}

export interface HardwareTelemetryView {
  readonly deviceId: string;
  readonly connected: boolean;
  readonly transport: "serial" | "wifi" | null;
  readonly port: string | null;
  readonly baud: number | null;
  readonly reconnecting: boolean;
  readonly lastSeenAt: string | null;
  readonly expression: string;
  readonly tftBrightness: number;
  readonly led: {
    readonly mode: string;
    readonly color: string;
    readonly brightness: number;
    readonly cap: number;
  };
  readonly touch: boolean | null;
  readonly distanceMm: number | null;
  readonly motion: boolean | null;
  readonly rfidUid: string | null;
  readonly relay: boolean;
  readonly servo: {
    readonly pan: number;
    readonly tilt: number;
    readonly stopped: boolean;
    readonly panMin: number;
    readonly panMax: number;
    readonly tiltMin: number;
    readonly tiltMax: number;
    readonly speed: number;
  };
  readonly irLearning: boolean;
  readonly irLastLearned: {
    readonly protocol: string;
    readonly address: string;
    readonly command: string;
    readonly rawHex: string;
    readonly bits: number;
  } | null;
  readonly chip: {
    readonly model: string | null;
    readonly flashMb: number | null;
    readonly psramMb: number | null;
    readonly freeHeapKb: number | null;
    readonly uptimeS: number | null;
    readonly rssi: number | null;
  };
  readonly console: readonly HardwareConsoleItem[];
}

export interface HardwareStatusSnapshot {
  readonly bridgeAvailable: boolean;
  readonly devices: readonly HardwareDeviceItem[];
  readonly telemetry: HardwareTelemetryView;
  readonly allowlist: readonly string[];
  readonly aiSync: boolean;
  readonly irCommands: readonly HardwareIrItem[];
  readonly rfidCards: readonly HardwareRfidItem[];
}

export interface ControlCenterHardwareData {
  readonly status: HardwareStatusSnapshot;
  readonly serialPorts: readonly HardwareSerialPort[];
}

type HardwareSubTab = "connection" | "face-led" | "sensor-rfid" | "ir" | "servo-relay" | "console";

const EXPRESSIONS = [
  "normal",
  "happy",
  "sad",
  "angry",
  "sleepy",
  "surprised",
  "listening",
  "thinking",
  "speaking",
  "error",
] as const;

const LED_MODES = [
  "crimson_moon",
  "breathe",
  "spin",
  "listening",
  "thinking",
  "speaking",
  "music",
  "error",
  "sleep",
  "off",
] as const;

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function asFiniteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asNullableBool(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

function normalizeHardwareSerialPorts(raw: unknown): HardwareSerialPort[] {
  const obj = asRecord(raw);
  const list = Array.isArray(obj?.ports) ? obj.ports : Array.isArray(raw) ? raw : [];
  const ports: HardwareSerialPort[] = [];
  for (const item of list) {
    const rec = asRecord(item);
    const port = asString(rec?.port);
    if (!port) continue;
    ports.push({
      port,
      description: asString(rec?.description) ?? "",
      chip: asString(rec?.chip) ?? "UART",
      vid: asFiniteNumber(rec?.vid),
      pid: asFiniteNumber(rec?.pid),
      espLikely: rec?.espLikely === true,
    });
  }
  return ports;
}

export function normalizeHardwareStatus(raw: unknown): HardwareStatusSnapshot | null {
  const obj = asRecord(raw);
  const tel = asRecord(obj?.telemetry);
  if (!obj || !tel) return null;

  const ledRec = asRecord(tel.led);
  const servoRec = asRecord(tel.servo);
  const chipRec = asRecord(tel.chip);
  const irLearnedRec = asRecord(tel.irLastLearned);

  const devices: HardwareDeviceItem[] = [];
  if (Array.isArray(obj.devices)) {
    for (const item of obj.devices) {
      const rec = asRecord(item);
      const id = asString(rec?.id);
      if (!id) continue;
      const transport =
        rec?.transport === "serial" || rec?.transport === "wifi" || rec?.transport === "simulation"
          ? rec.transport
          : null;
      devices.push({
        id,
        kind: rec?.kind === "arc_reactor" ? "arc_reactor" : "desk_robot",
        name: asString(rec?.name) ?? id,
        connected: rec?.connected === true,
        reconnecting: rec?.reconnecting === true,
        transport,
        port: asString(rec?.port),
        simulation: rec?.simulation === true,
      });
    }
  }

  const irCommands: HardwareIrItem[] = [];
  if (Array.isArray(obj.irCommands)) {
    for (const item of obj.irCommands) {
      const rec = asRecord(item);
      const id = asString(rec?.id);
      const name = asString(rec?.name);
      if (!id || !name) continue;
      irCommands.push({
        id,
        name,
        protocol: asString(rec?.protocol) ?? "NEC",
        address: asString(rec?.address) ?? "0x00",
        command: asString(rec?.command) ?? "0x00",
        rawHex: typeof rec?.rawHex === "string" ? rec.rawHex : "",
        bits: asFiniteNumber(rec?.bits) ?? 32,
        createdAt: asString(rec?.createdAt) ?? "",
      });
    }
  }

  const rfidCards: HardwareRfidItem[] = [];
  if (Array.isArray(obj.rfidCards)) {
    for (const item of obj.rfidCards) {
      const rec = asRecord(item);
      const uid = asString(rec?.uid);
      if (!uid) continue;
      rfidCards.push({
        uid,
        name: asString(rec?.name) ?? uid,
        authorized: rec?.authorized !== false,
        actionExpression: asString(rec?.actionExpression),
        actionLedMode: asString(rec?.actionLedMode),
        createdAt: asString(rec?.createdAt) ?? "",
      });
    }
  }

  const consoleItems: HardwareConsoleItem[] = [];
  if (Array.isArray(tel.console)) {
    for (const item of tel.console) {
      const rec = asRecord(item);
      const rawLine = typeof rec?.raw === "string" ? rec.raw : null;
      if (rawLine === null) continue;
      const dir = rec?.dir === "tx" || rec?.dir === "err" ? rec.dir : "rx";
      consoleItems.push({
        seq: asFiniteNumber(rec?.seq) ?? consoleItems.length,
        ts: asFiniteNumber(rec?.ts) ?? 0,
        dir,
        raw: rawLine,
      });
    }
  }

  const allowlist = Array.isArray(obj.allowlist)
    ? obj.allowlist.filter((entry): entry is string => typeof entry === "string")
    : [];

  return {
    bridgeAvailable: obj.bridgeAvailable === true,
    devices,
    telemetry: {
      deviceId: asString(tel.deviceId) ?? "robot-1",
      connected: tel.connected === true,
      transport: tel.transport === "serial" || tel.transport === "wifi" ? tel.transport : null,
      port: asString(tel.port),
      baud: asFiniteNumber(tel.baud),
      reconnecting: tel.reconnecting === true,
      lastSeenAt: asString(tel.lastSeenAt),
      expression: asString(tel.expression) ?? "normal",
      tftBrightness: asFiniteNumber(tel.tftBrightness) ?? 200,
      led: {
        mode: asString(ledRec?.mode) ?? "crimson_moon",
        color: asString(ledRec?.color) ?? "#dc143c",
        brightness: asFiniteNumber(ledRec?.brightness) ?? 160,
        cap: asFiniteNumber(ledRec?.cap) ?? 220,
      },
      touch: asNullableBool(tel.touch),
      distanceMm: asFiniteNumber(tel.distanceMm),
      motion: asNullableBool(tel.motion),
      rfidUid: asString(tel.rfidUid),
      relay: tel.relay === true,
      servo: {
        pan: asFiniteNumber(servoRec?.pan) ?? 90,
        tilt: asFiniteNumber(servoRec?.tilt) ?? 90,
        stopped: servoRec?.stopped !== false,
        panMin: asFiniteNumber(servoRec?.panMin) ?? 0,
        panMax: asFiniteNumber(servoRec?.panMax) ?? 180,
        tiltMin: asFiniteNumber(servoRec?.tiltMin) ?? 0,
        tiltMax: asFiniteNumber(servoRec?.tiltMax) ?? 180,
        speed: asFiniteNumber(servoRec?.speed) ?? 50,
      },
      irLearning: tel.irLearning === true,
      irLastLearned: irLearnedRec
        ? {
            protocol: asString(irLearnedRec.protocol) ?? "RAW",
            address: asString(irLearnedRec.address) ?? "0x00",
            command: asString(irLearnedRec.command) ?? "0x00",
            rawHex: typeof irLearnedRec.rawHex === "string" ? irLearnedRec.rawHex : "",
            bits: asFiniteNumber(irLearnedRec.bits) ?? 32,
          }
        : null,
      chip: {
        model: asString(chipRec?.model),
        flashMb: asFiniteNumber(chipRec?.flashMb),
        psramMb: asFiniteNumber(chipRec?.psramMb),
        freeHeapKb: asFiniteNumber(chipRec?.freeHeapKb),
        uptimeS: asFiniteNumber(chipRec?.uptimeS),
        rssi: asFiniteNumber(chipRec?.rssi),
      },
      console: consoleItems,
    },
    allowlist,
    aiSync: obj.aiSync !== false,
    irCommands,
    rfidCards,
  };
}

export function normalizeHardwareData(
  statusRaw: unknown,
  portsRaw?: unknown,
): ControlCenterHardwareData | null {
  const status = normalizeHardwareStatus(statusRaw);
  if (!status) return null;
  return {
    status,
    serialPorts: normalizeHardwareSerialPorts(portsRaw),
  };
}

async function readHardwareErrorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const data = (await response.json()) as {
      readonly message?: unknown;
      readonly error?: unknown;
    };
    if (typeof data.message === "string" && data.message.trim().length > 0) {
      return data.message;
    }
    if (typeof data.error === "string" && data.error.trim().length > 0) {
      return data.error;
    }
  } catch {
    // Ignore non-JSON error body
  }
  return fallback;
}

export interface LunaxHardwareCenterSectionProps {
  readonly httpBaseUrl: string | null;
  readonly data: ControlCenterHardwareData | null;
  readonly onDataChange: (next: ControlCenterHardwareData) => void;
  readonly onRefresh: () => Promise<void>;
  readonly onError: (message: string | null) => void;
}

export function LunaxHardwareCenterSection({
  httpBaseUrl,
  data,
  onDataChange,
  onRefresh,
  onError,
}: LunaxHardwareCenterSectionProps) {
  const gt = useGT();
  const status = data?.status ?? null;
  const serialPorts = data?.serialPorts ?? [];
  const tel = status?.telemetry ?? null;

  const realDevices = (status?.devices ?? []).filter((d) => !d.simulation);
  const simDevices = (status?.devices ?? []).filter((d) => d.simulation);

  const [subTab, setSubTab] = useState<HardwareSubTab>("connection");
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>("robot-1");
  const [busy, setBusy] = useState(false);
  const [simOpen, setSimOpen] = useState(false);

  const [portInput, setPortInput] = useState("");
  const [baudInput, setBaudInput] = useState("115200");
  const [allowlistDraft, setAllowlistDraft] = useState<string | null>(null);

  const [tftDraft, setTftDraft] = useState<number | null>(null);
  const [ledColorDraft, setLedColorDraft] = useState<string | null>(null);
  const [ledBrightDraft, setLedBrightDraft] = useState<number | null>(null);

  const [rfidUidDraft, setRfidUidDraft] = useState("");
  const [rfidNameDraft, setRfidNameDraft] = useState("");
  const [rfidExprDraft, setRfidExprDraft] = useState("");
  const [rfidLedDraft, setRfidLedDraft] = useState("");

  const [irNameDraft, setIrNameDraft] = useState("");
  const [irProtocolDraft, setIrProtocolDraft] = useState("NEC");
  const [irCommandDraft, setIrCommandDraft] = useState("");
  const [irRawDraft, setIrRawDraft] = useState("");

  const [panDraft, setPanDraft] = useState<number | null>(null);
  const [tiltDraft, setTiltDraft] = useState<number | null>(null);
  const [speedDraft, setSpeedDraft] = useState<number | null>(null);

  const [rawJsonDraft, setRawJsonDraft] = useState('{"type":"ping"}');

  const activeDeviceId = realDevices.some((d) => d.id === selectedDeviceId)
    ? selectedDeviceId
    : (realDevices[0]?.id ?? "robot-1");
  const activeDevice = realDevices.find((d) => d.id === activeDeviceId) ?? null;

  const applyStatusResponse = (rawStatus: unknown) => {
    const normalized = normalizeHardwareStatus(rawStatus);
    if (!normalized) return;
    onDataChange({
      status: normalized,
      serialPorts,
    });
  };

  const postHardwareAction = async (
    path: string,
    body: unknown | undefined,
    errorFallback: string,
    useRefresh = false,
  ) => {
    setBusy(true);
    onError(null);
    const run = async () => {
      const init: RequestInit =
        body !== undefined
          ? {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(body),
            }
          : { method: "POST" };
      const response = await lunaxFetch(httpBaseUrl, path, init);
      if (!response.ok) {
        onError(await readHardwareErrorMessage(response, errorFallback));
        return false;
      }
      if (useRefresh) {
        await onRefresh();
      } else {
        applyStatusResponse(await response.json());
      }
      return true;
    };
    return run()
      .catch(() => {
        onError(errorFallback);
        return false;
      })
      .finally(() => {
        setBusy(false);
      });
  };

  const sendCommand = (
    command: string,
    payload: Record<string, unknown> = {},
    targetDeviceId = activeDeviceId,
  ) =>
    postHardwareAction(
      "/api/lunax/hardware/command",
      { deviceId: targetDeviceId, command, payload },
      gt("Donanım komutu gönderilemedi."),
    );

  const handleConnectSerial = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const targetPort = (portInput || serialPorts[0]?.port || "").trim();
    if (!targetPort) return;
    const baudNum = Number.parseInt(baudInput.trim(), 10);
    await postHardwareAction(
      "/api/lunax/hardware/serial/connect",
      {
        port: targetPort,
        baud: Number.isFinite(baudNum) && baudNum > 0 ? baudNum : 115200,
        deviceId: activeDeviceId,
        autoReconnect: true,
      },
      gt("Seri port bağlantısı açılamadı."),
    );
  };

  const handleSaveAllowlist = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const raw = allowlistDraft ?? (status?.allowlist ?? []).join(", ");
    const entries = raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const ok = await postHardwareAction(
      "/api/lunax/hardware/allowlist",
      { allowlist: entries },
      gt("Cihaz izin listesi güncellenemedi."),
    );
    if (ok) setAllowlistDraft(null);
  };

  const handleSaveRfid = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!rfidUidDraft.trim()) return;
    const ok = await postHardwareAction(
      "/api/lunax/hardware/rfid",
      {
        uid: rfidUidDraft.trim(),
        name: rfidNameDraft.trim() || undefined,
        authorized: true,
        actionExpression: rfidExprDraft.trim() || null,
        actionLedMode: rfidLedDraft.trim() || null,
      },
      gt("RFID kart kaydedilemedi."),
      true,
    );
    if (ok) {
      setRfidUidDraft("");
      setRfidNameDraft("");
      setRfidExprDraft("");
      setRfidLedDraft("");
    }
  };

  const handleDeleteRfid = async (uid: string) => {
    setBusy(true);
    onError(null);
    const run = async () => {
      const response = await lunaxFetch(
        httpBaseUrl,
        `/api/lunax/hardware/rfid/${encodeURIComponent(uid)}`,
        { method: "DELETE" },
      );
      if (!response.ok) {
        onError(await readHardwareErrorMessage(response, gt("RFID kart silinemedi.")));
        return;
      }
      await onRefresh();
    };
    await run()
      .catch(() => {
        onError(gt("RFID kart silinemedi."));
      })
      .finally(() => {
        setBusy(false);
      });
  };

  const handleSaveIr = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!irNameDraft.trim()) return;
    const ok = await postHardwareAction(
      "/api/lunax/hardware/ir",
      {
        name: irNameDraft.trim(),
        protocol: irProtocolDraft.trim() || "NEC",
        address: tel?.irLastLearned?.address ?? "0x00",
        command: irCommandDraft.trim() || tel?.irLastLearned?.command || "0x00",
        rawHex: irRawDraft.trim() || tel?.irLastLearned?.rawHex || "",
        bits: tel?.irLastLearned?.bits ?? 32,
      },
      gt("IR komutu kaydedilemedi."),
      true,
    );
    if (ok) {
      setIrNameDraft("");
      setIrCommandDraft("");
      setIrRawDraft("");
    }
  };

  const handleDeleteIr = async (id: string) => {
    setBusy(true);
    onError(null);
    const run = async () => {
      const response = await lunaxFetch(
        httpBaseUrl,
        `/api/lunax/hardware/ir/${encodeURIComponent(id)}`,
        { method: "DELETE" },
      );
      if (!response.ok) {
        onError(await readHardwareErrorMessage(response, gt("IR komutu silinemedi.")));
        return;
      }
      await onRefresh();
    };
    await run()
      .catch(() => {
        onError(gt("IR komutu silinemedi."));
      })
      .finally(() => {
        setBusy(false);
      });
  };

  const handleRawSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const raw = rawJsonDraft.trim();
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        onError(gt("Ham komut geçerli bir JSON nesnesi olmalıdır."));
        return;
      }
      await sendCommand("raw", { frame: parsed });
    } catch {
      onError(gt("Ham komut JSON ayrıştırması başarısız."));
    }
  };

  const handleSubTabChange = (values: readonly string[]) => {
    const next = values[0];
    if (
      next === "connection" ||
      next === "face-led" ||
      next === "sensor-rfid" ||
      next === "ir" ||
      next === "servo-relay" ||
      next === "console"
    ) {
      setSubTab(next);
    }
  };

  if (!status || !tel) {
    return (
      <p className="text-xs text-muted-foreground">
        <T>Donanım durumu henüz yüklenmedi.</T>
      </p>
    );
  }

  const ledCap = tel.led.cap;
  const effectiveTft = tftDraft ?? tel.tftBrightness;
  const effectiveLedColor = ledColorDraft ?? tel.led.color;
  const effectiveLedBright = Math.min(ledCap, ledBrightDraft ?? tel.led.brightness);
  const effectivePan = panDraft ?? tel.servo.pan;
  const effectiveTilt = tiltDraft ?? tel.servo.tilt;
  const effectiveSpeed = speedDraft ?? tel.servo.speed;

  return (
    <div className="flex flex-col gap-3">
      {/* Top device, status, AI sync & E-STOP bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-background/60 p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {realDevices.map((device) => (
            <Button
              key={device.id}
              size="xs"
              variant={device.id === activeDeviceId ? "default" : "outline"}
              onClick={() => setSelectedDeviceId(device.id)}
            >
              <CpuIcon aria-hidden />
              {device.name}
            </Button>
          ))}
          <Badge
            variant={
              activeDevice?.connected
                ? "success"
                : activeDevice?.reconnecting
                  ? "warning"
                  : "outline"
            }
            size="sm"
          >
            {activeDevice?.connected ? (
              <T>Bağlı</T>
            ) : activeDevice?.reconnecting ? (
              <T>Yeniden Bağlanıyor</T>
            ) : (
              <T>Çevrimdışı</T>
            )}
          </Badge>
          {activeDevice?.port ? (
            <Badge variant="outline" size="sm">
              {activeDevice.port}
            </Badge>
          ) : null}
          {!status.bridgeAvailable ? (
            <Badge variant="warning" size="sm">
              <T>Köprü Bekleniyor</T>
            </Badge>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="xs"
            variant={status.aiSync ? "secondary" : "outline"}
            disabled={busy}
            onClick={() =>
              void postHardwareAction(
                "/api/lunax/hardware/sync",
                { enabled: !status.aiSync },
                gt("AI oto-senkron ayarı güncellenemedi."),
              )
            }
          >
            <BotIcon aria-hidden />
            {status.aiSync ? <T>AI Oto-Senkron: Açık</T> : <T>AI Oto-Senkron: Kapalı</T>}
          </Button>
          {/* Never gated on busy: a hung command must not block the emergency stop. */}
          <Button
            size="xs"
            variant="destructive"
            onClick={() =>
              void postHardwareAction(
                "/api/lunax/hardware/estop",
                undefined,
                gt("Acil durdurma gönderilemedi."),
              )
            }
          >
            <OctagonAlertIcon aria-hidden />
            <T>ACİL DURDUR</T>
          </Button>
        </div>
      </div>

      {/* Collapsible Simulation Devices */}
      <div className="rounded-xl border border-border/70 bg-background/60 px-3 py-2">
        <button
          type="button"
          onClick={() => setSimOpen((prev) => !prev)}
          className="flex w-full items-center justify-between gap-2 text-left text-xs font-medium text-foreground"
        >
          <span className="flex items-center gap-1.5">
            {simOpen ? (
              <ChevronDownIcon className="size-3.5 text-muted-foreground" aria-hidden />
            ) : (
              <ChevronRightIcon className="size-3.5 text-muted-foreground" aria-hidden />
            )}
            <T>Simülasyon Cihazları</T>
            <Badge variant="warning" size="sm">
              <T>Simülasyon</T>
            </Badge>
          </span>
          <span className="font-mono text-2xs text-muted-foreground">{simDevices.length}</span>
        </button>

        {simOpen ? (
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {simDevices.map((sim) => (
              <div
                key={sim.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-background/50 px-2.5 py-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-medium text-foreground">{sim.name}</span>
                    <Badge variant="warning" size="sm">
                      <T>Simülasyon</T>
                    </Badge>
                  </div>
                  <div className="font-mono text-2xs text-muted-foreground">{sim.id}</div>
                </div>
                <Button
                  size="xs"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    void sendCommand(
                      sim.kind === "arc_reactor" ? "led" : "expression",
                      sim.kind === "arc_reactor"
                        ? { mode: "crimson_moon", brightness: 160 }
                        : { value: "happy" },
                      sim.id,
                    )
                  }
                >
                  <T>Test Sinyali</T>
                </Button>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {/* 6 Sub-tabs */}
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup
          aria-label={gt("Donanım alt sekmeleri")}
          variant="segmented"
          value={[subTab]}
          onValueChange={handleSubTabChange}
        >
          <Toggle value="connection">
            <UsbIcon className="size-3.5" aria-hidden />
            <T>Bağlantı</T>
          </Toggle>
          <Toggle value="face-led">
            <SunIcon className="size-3.5" aria-hidden />
            <T>Yüz &amp; LED</T>
          </Toggle>
          <Toggle value="sensor-rfid">
            <ActivityIcon className="size-3.5" aria-hidden />
            <T>Sensör &amp; RFID</T>
          </Toggle>
          <Toggle value="ir">
            <RadioIcon className="size-3.5" aria-hidden />
            <T>IR Kumanda</T>
          </Toggle>
          <Toggle value="servo-relay">
            <Gamepad2Icon className="size-3.5" aria-hidden />
            <T>Servo &amp; Röle</T>
          </Toggle>
          <Toggle value="console">
            <TerminalIcon className="size-3.5" aria-hidden />
            <T>Konsol</T>
          </Toggle>
        </ToggleGroup>
      </div>

      {/* 1. Bağlantı */}
      {subTab === "connection" ? (
        <div className="flex flex-col gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-2 rounded-xl border border-border/70 bg-background/60 p-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-foreground">
                  <T>Seri Portlar (USB / UART)</T>
                </h3>
                <Badge variant="outline" size="sm">
                  {serialPorts.length}
                </Badge>
              </div>

              {serialPorts.length > 0 ? (
                <ul className="flex flex-col gap-1.5">
                  {serialPorts.map((item) => (
                    <li
                      key={item.port}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-background/50 px-2.5 py-1.5"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-xs font-medium text-foreground">
                            {item.port}
                          </span>
                          {item.espLikely ? (
                            <Badge variant="info" size="sm">
                              {item.chip}
                            </Badge>
                          ) : (
                            <Badge variant="outline" size="sm">
                              {item.chip}
                            </Badge>
                          )}
                        </div>
                        {item.description ? (
                          <div className="truncate text-2xs text-muted-foreground">
                            {item.description}
                          </div>
                        ) : null}
                      </div>
                      <Button size="xs" variant="outline" onClick={() => setPortInput(item.port)}>
                        <T>Seç</T>
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-muted-foreground">
                  <T>Algılanan USB / COM portu yok.</T>
                </p>
              )}

              <form
                onSubmit={(event) => void handleConnectSerial(event)}
                className="mt-1 flex flex-wrap items-center gap-1.5"
              >
                <Input
                  size="compact"
                  className="min-w-28 flex-1"
                  aria-label={gt("COM Portu")}
                  placeholder={gt("COM port (örn. COM5)")}
                  value={portInput}
                  onChange={(event) => setPortInput(event.target.value)}
                />
                <Input
                  size="compact"
                  className="w-24"
                  aria-label={gt("Baud hızı")}
                  value={baudInput}
                  onChange={(event) => setBaudInput(event.target.value)}
                />
                <Button type="submit" size="xs" variant="outline" disabled={busy}>
                  <PlugIcon aria-hidden />
                  <T>Bağlan</T>
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={busy || (!tel.connected && !tel.reconnecting)}
                  onClick={() =>
                    void postHardwareAction(
                      "/api/lunax/hardware/serial/disconnect",
                      undefined,
                      gt("Seri port bağlantısı kesilemedi."),
                    )
                  }
                >
                  <UnplugIcon aria-hidden />
                  <T>Kes</T>
                </Button>
              </form>
            </div>

            <div className="flex flex-col gap-2 rounded-xl border border-border/70 bg-background/60 p-3">
              <h3 className="text-xs font-semibold text-foreground">
                <T>Çip Telemetrisi</T>
              </h3>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                <dt className="text-muted-foreground">
                  <T>Model</T>
                </dt>
                <dd className="text-right font-mono text-foreground">{tel.chip.model ?? "–"}</dd>
                <dt className="text-muted-foreground">
                  <T>Flash</T>
                </dt>
                <dd className="text-right font-mono text-foreground">
                  {tel.chip.flashMb !== null ? `${tel.chip.flashMb} MB` : "–"}
                </dd>
                <dt className="text-muted-foreground">PSRAM</dt>
                <dd className="text-right font-mono text-foreground">
                  {tel.chip.psramMb !== null ? `${tel.chip.psramMb} MB` : "–"}
                </dd>
                <dt className="text-muted-foreground">
                  <T>Boş Heap</T>
                </dt>
                <dd className="text-right font-mono text-foreground">
                  {tel.chip.freeHeapKb !== null ? `${tel.chip.freeHeapKb} KB` : "–"}
                </dd>
                <dt className="text-muted-foreground">
                  <T>Çalışma Süresi</T>
                </dt>
                <dd className="text-right font-mono text-foreground">
                  {tel.chip.uptimeS !== null ? `${tel.chip.uptimeS} s` : "–"}
                </dd>
                <dt className="text-muted-foreground">RSSI</dt>
                <dd className="text-right font-mono text-foreground">
                  {tel.chip.rssi !== null ? `${tel.chip.rssi} dBm` : "–"}
                </dd>
              </dl>

              <form
                onSubmit={(event) => void handleSaveAllowlist(event)}
                className="mt-2 flex flex-col gap-1.5 border-t border-border/70 pt-2"
              >
                <label className="text-2xs font-medium text-muted-foreground">
                  <T>Cihaz İzin Listesi (Allowlist)</T>
                </label>
                <div className="flex items-center gap-1.5">
                  <Input
                    size="compact"
                    aria-label={gt("Cihaz İzin Listesi")}
                    value={allowlistDraft ?? status.allowlist.join(", ")}
                    onChange={(event) => setAllowlistDraft(event.target.value)}
                  />
                  <Button type="submit" size="xs" variant="outline" disabled={busy}>
                    <T>Kaydet</T>
                  </Button>
                </div>
              </form>
            </div>
          </div>
        </div>
      ) : null}

      {/* 2. Yüz & LED */}
      {subTab === "face-led" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-2 rounded-xl border border-border/70 bg-background/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-foreground">
                <T>Robot Yüz İfadesi</T>
              </h3>
              <Badge variant="outline" size="sm">
                {tel.expression}
              </Badge>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {EXPRESSIONS.map((expr) => (
                <Button
                  key={expr}
                  size="xs"
                  variant={tel.expression === expr ? "default" : "outline"}
                  disabled={busy}
                  onClick={() =>
                    void sendCommand("expression", {
                      value: expr,
                      tft_brightness: effectiveTft,
                    })
                  }
                >
                  {expr}
                </Button>
              ))}
            </div>
            <div className="mt-1 flex items-center gap-2 border-t border-border/70 pt-2">
              <span className="text-2xs text-muted-foreground">
                <T>TFT Parlaklık:</T> {effectiveTft}
              </span>
              <input
                type="range"
                min={0}
                max={255}
                value={effectiveTft}
                aria-label={gt("TFT Parlaklık")}
                onChange={(event) => setTftDraft(Number(event.target.value))}
                className="flex-1 accent-foreground"
              />
              <Button
                size="xs"
                variant="outline"
                disabled={busy}
                onClick={() => void sendCommand("tft_brightness", { value: effectiveTft })}
              >
                <T>Uygula</T>
              </Button>
            </div>
          </div>

          <div className="flex flex-col gap-2 rounded-xl border border-border/70 bg-background/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-foreground">
                <T>WS2812B LED Halkası</T>
              </h3>
              <Badge variant="outline" size="sm">
                {tel.led.mode} · {tel.led.brightness}/{ledCap}
              </Badge>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {LED_MODES.map((mode) => (
                <Button
                  key={mode}
                  size="xs"
                  variant={tel.led.mode === mode ? "default" : "outline"}
                  disabled={busy}
                  onClick={() =>
                    void sendCommand("led", {
                      mode,
                      color: effectiveLedColor,
                      brightness: effectiveLedBright,
                    })
                  }
                >
                  {mode}
                </Button>
              ))}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2 border-t border-border/70 pt-2">
              <Input
                size="compact"
                font="mono"
                className="w-24"
                aria-label={gt("LED Rengi")}
                value={effectiveLedColor}
                onChange={(event) => setLedColorDraft(event.target.value)}
              />
              <span className="text-2xs text-muted-foreground">
                {effectiveLedBright}/{ledCap}
              </span>
              <input
                type="range"
                min={0}
                max={ledCap}
                value={effectiveLedBright}
                aria-label={gt("LED Parlaklık")}
                onChange={(event) => setLedBrightDraft(Number(event.target.value))}
                className="flex-1 accent-foreground"
              />
              <Button
                size="xs"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void sendCommand("led", {
                    mode: tel.led.mode,
                    color: effectiveLedColor,
                    brightness: effectiveLedBright,
                  })
                }
              >
                <T>Uygula</T>
              </Button>
            </div>
            <p className="text-2xs text-muted-foreground">
              <T>
                Güvenlik sınırı: maksimum <Var>{ledCap}</Var>/255 parlaklık.
              </T>
            </p>
          </div>
        </div>
      ) : null}

      {/* 3. Sensör & RFID */}
      {subTab === "sensor-rfid" ? (
        <div className="flex flex-col gap-3">
          <div className="grid gap-2 sm:grid-cols-4">
            <div className="rounded-xl border border-border/70 bg-background/60 p-3">
              <div className="text-2xs text-muted-foreground">
                <T>Dokunma</T>
              </div>
              <div className="mt-1 font-mono text-sm font-semibold text-foreground">
                {tel.touch === null ? "–" : tel.touch ? <T>Algılandı</T> : <T>Yok</T>}
              </div>
            </div>
            <div className="rounded-xl border border-border/70 bg-background/60 p-3">
              <div className="text-2xs text-muted-foreground">
                <T>Mesafe</T>
              </div>
              <div className="mt-1 font-mono text-sm font-semibold text-foreground">
                {tel.distanceMm === null ? "–" : `${tel.distanceMm} mm`}
              </div>
            </div>
            <div className="rounded-xl border border-border/70 bg-background/60 p-3">
              <div className="text-2xs text-muted-foreground">
                <T>Hareket (PIR)</T>
              </div>
              <div className="mt-1 font-mono text-sm font-semibold text-foreground">
                {tel.motion === null ? "–" : tel.motion ? <T>Algılandı</T> : <T>Yok</T>}
              </div>
            </div>
            <div className="rounded-xl border border-border/70 bg-background/60 p-3">
              <div className="text-2xs text-muted-foreground">
                <T>Son RFID UID</T>
              </div>
              <div className="mt-1 truncate font-mono text-sm font-semibold text-foreground">
                {tel.rfidUid ?? "–"}
              </div>
            </div>
          </div>

          <form
            onSubmit={(event) => void handleSaveRfid(event)}
            className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border/70 bg-background/60 p-3"
          >
            <Input
              size="compact"
              font="mono"
              className="min-w-32 flex-1"
              aria-label={gt("RFID UID")}
              placeholder={gt("UID (örn. 04:A1:B2:C3)")}
              value={rfidUidDraft}
              onChange={(event) => setRfidUidDraft(event.target.value)}
            />
            <Input
              size="compact"
              className="min-w-28 flex-1"
              aria-label={gt("Kart adı")}
              placeholder={gt("Kart adı")}
              value={rfidNameDraft}
              onChange={(event) => setRfidNameDraft(event.target.value)}
            />
            <Input
              size="compact"
              className="w-28"
              aria-label={gt("Tetiklenecek ifade")}
              placeholder={gt("İfade (happy)")}
              value={rfidExprDraft}
              onChange={(event) => setRfidExprDraft(event.target.value)}
            />
            <Input
              size="compact"
              className="w-32"
              aria-label={gt("Tetiklenecek LED modu")}
              placeholder={gt("LED (crimson_moon)")}
              value={rfidLedDraft}
              onChange={(event) => setRfidLedDraft(event.target.value)}
            />
            <Button type="submit" size="xs" variant="outline" disabled={busy}>
              <T>Kart Ekle</T>
            </Button>
          </form>

          {status.rfidCards.length > 0 ? (
            <ul className="flex flex-col gap-1.5">
              {status.rfidCards.map((card) => (
                <li
                  key={card.uid}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-background/60 px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-xs font-medium text-foreground">
                        {card.uid}
                      </span>
                      <span className="text-xs text-muted-foreground">{card.name}</span>
                      <Badge variant={card.authorized ? "success" : "outline"} size="sm">
                        {card.authorized ? <T>Yetkili</T> : <T>Engelli</T>}
                      </Badge>
                    </div>
                  </div>
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    disabled={busy}
                    aria-label={gt("RFID kartı sil")}
                    onClick={() => void handleDeleteRfid(card.uid)}
                  >
                    <Trash2Icon className="size-3.5" aria-hidden />
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-muted-foreground">
              <T>Henüz kayıtlı RFID kartı yok.</T>
            </p>
          )}
        </div>
      ) : null}

      {/* 4. IR Kumanda */}
      {subTab === "ir" ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-background/60 p-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Button
                size="xs"
                variant={tel.irLearning ? "default" : "outline"}
                disabled={busy}
                onClick={() => void sendCommand("ir_learn")}
              >
                <RadioIcon aria-hidden />
                {tel.irLearning ? <T>IR Öğrenme Aktif…</T> : <T>IR Öğren</T>}
              </Button>
              <span className="text-muted-foreground">
                <T>Son Yakalanan:</T>
              </span>
              <span className="font-mono text-foreground">
                {tel.irLastLearned
                  ? `${tel.irLastLearned.protocol} ${tel.irLastLearned.address}:${tel.irLastLearned.command}`
                  : "–"}
              </span>
            </div>
          </div>

          <form
            onSubmit={(event) => void handleSaveIr(event)}
            className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border/70 bg-background/60 p-3"
          >
            <Input
              size="compact"
              className="min-w-28 flex-1"
              aria-label={gt("IR komut adı")}
              placeholder={gt("Komut adı (örn. Klima Aç)")}
              value={irNameDraft}
              onChange={(event) => setIrNameDraft(event.target.value)}
            />
            <Input
              size="compact"
              font="mono"
              className="w-24"
              aria-label={gt("Protokol")}
              value={irProtocolDraft}
              onChange={(event) => setIrProtocolDraft(event.target.value)}
            />
            <Input
              size="compact"
              font="mono"
              className="w-28"
              aria-label={gt("IR Komut Kodu")}
              placeholder={gt("0x08")}
              value={irCommandDraft}
              onChange={(event) => setIrCommandDraft(event.target.value)}
            />
            <Input
              size="compact"
              font="mono"
              className="w-32"
              aria-label={gt("Ham Hex")}
              placeholder={gt("Ham Hex")}
              value={irRawDraft}
              onChange={(event) => setIrRawDraft(event.target.value)}
            />
            <Button type="submit" size="xs" variant="outline" disabled={busy}>
              <T>IR Kaydet</T>
            </Button>
          </form>

          {status.irCommands.length > 0 ? (
            <ul className="grid gap-1.5 sm:grid-cols-2">
              {status.irCommands.map((ir) => (
                <li
                  key={ir.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-background/60 px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-medium text-foreground">{ir.name}</div>
                    <div className="truncate font-mono text-2xs text-muted-foreground">
                      {ir.protocol} · {ir.address} · {ir.command}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={busy}
                      onClick={() => void sendCommand("ir_send", { id: ir.id })}
                    >
                      <SendIcon aria-hidden />
                      <T>Gönder</T>
                    </Button>
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      disabled={busy}
                      aria-label={gt("IR komutunu sil")}
                      onClick={() => void handleDeleteIr(ir.id)}
                    >
                      <Trash2Icon className="size-3.5" aria-hidden />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-muted-foreground">
              <T>Henüz kayıtlı IR komutu yok.</T>
            </p>
          )}
        </div>
      ) : null}

      {/* 5. Servo & Röle */}
      {subTab === "servo-relay" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-2.5 rounded-xl border border-border/70 bg-background/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-foreground">
                <T>Pan / Tilt Servo</T>
              </h3>
              <Badge variant={tel.servo.stopped ? "outline" : "success"} size="sm">
                {effectivePan}° / {effectiveTilt}°
              </Badge>
            </div>
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <span className="w-16">
                <T>Pan</T>
              </span>
              <input
                type="range"
                min={tel.servo.panMin}
                max={tel.servo.panMax}
                value={effectivePan}
                aria-label={gt("Pan Açısı")}
                onChange={(event) => setPanDraft(Number(event.target.value))}
                className="flex-1 accent-foreground"
              />
              <span className="w-9 text-right font-mono text-foreground">{effectivePan}°</span>
            </label>
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <span className="w-16">
                <T>Tilt</T>
              </span>
              <input
                type="range"
                min={tel.servo.tiltMin}
                max={tel.servo.tiltMax}
                value={effectiveTilt}
                aria-label={gt("Tilt Açısı")}
                onChange={(event) => setTiltDraft(Number(event.target.value))}
                className="flex-1 accent-foreground"
              />
              <span className="w-9 text-right font-mono text-foreground">{effectiveTilt}°</span>
            </label>
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <span className="w-16">
                <T>Hız</T>
              </span>
              <input
                type="range"
                min={1}
                max={100}
                value={effectiveSpeed}
                aria-label={gt("Servo Hızı")}
                onChange={(event) => setSpeedDraft(Number(event.target.value))}
                className="flex-1 accent-foreground"
              />
              <span className="w-9 text-right font-mono text-foreground">{effectiveSpeed}%</span>
            </label>
            <div className="flex items-center gap-1.5 pt-1">
              <Button
                size="xs"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void sendCommand("servo", {
                    pan: effectivePan,
                    tilt: effectiveTilt,
                    speed: effectiveSpeed,
                  })
                }
              >
                <T>Uygula</T>
              </Button>
              <Button
                size="xs"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  setPanDraft(90);
                  setTiltDraft(90);
                  void sendCommand("servo", { center: true, speed: effectiveSpeed });
                }}
              >
                <T>Merkezle</T>
              </Button>
            </div>
          </div>

          <div className="flex flex-col justify-between gap-3 rounded-xl border border-border/70 bg-background/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-foreground">
                <T>Güç Rölesi (Relay)</T>
              </h3>
              <Badge variant={tel.relay ? "success" : "outline"} size="sm">
                {tel.relay ? <T>Açık</T> : <T>Kapalı</T>}
              </Badge>
            </div>
            <p className="text-2xs text-muted-foreground">
              <T>Acil durdurma etkinleştirildiğinde röle otomatik olarak kapatılır.</T>
            </p>
            <Button
              size="sm"
              variant={tel.relay ? "destructive" : "outline"}
              disabled={busy}
              onClick={() => void sendCommand("relay", { state: !tel.relay })}
            >
              <PowerIcon aria-hidden />
              {tel.relay ? <T>Röleyi Kapat</T> : <T>Röleyi Aç</T>}
            </Button>
          </div>
        </div>
      ) : null}

      {/* 6. Konsol */}
      {subTab === "console" ? (
        <div className="flex flex-col gap-2">
          <form
            onSubmit={(event) => void handleRawSubmit(event)}
            className="flex items-center gap-1.5"
          >
            <Input
              size="compact"
              font="mono"
              className="flex-1"
              aria-label={gt("Ham JSON Komutu")}
              placeholder='{"type":"ping"}'
              value={rawJsonDraft}
              onChange={(event) => setRawJsonDraft(event.target.value)}
            />
            <Button type="submit" size="xs" variant="outline" disabled={busy}>
              <SendIcon aria-hidden />
              <T>Ham Gönder</T>
            </Button>
          </form>
          <div className="max-h-56 overflow-y-auto rounded-xl border border-border/70 bg-background/70 p-2.5 font-mono text-2xs">
            {tel.console.length > 0 ? (
              <ul className="flex flex-col gap-1">
                {tel.console.map((entry) => (
                  <li key={`${entry.seq}:${entry.ts}`} className="flex items-start gap-2 break-all">
                    <span
                      className={
                        entry.dir === "err"
                          ? "shrink-0 text-destructive"
                          : entry.dir === "tx"
                            ? "shrink-0 text-info"
                            : "shrink-0 text-success"
                      }
                    >
                      [{entry.dir.toUpperCase()}]
                    </span>
                    <span className="text-muted-foreground">{entry.raw}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">
                <T>Henüz seri/Wi-Fi kare kaydı yok.</T>
              </p>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
