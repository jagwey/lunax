import { expect, it, vi } from "vite-plus/test";

import { render, stubGlobal } from "../../../test/render";
import {
  LunaxHardwareCenterSection,
  normalizeHardwareData,
  normalizeHardwareStatus,
  type ControlCenterHardwareData,
} from "./LunaxHardwareCenterSection";

const rawStatus = (relay = false) => ({
  bridgeAvailable: true,
  devices: [{ id: "robot-1", kind: "desk_robot", name: "Desk", connected: true }],
  telemetry: { deviceId: "robot-1", connected: true, relay },
});

function hardwareData(): ControlCenterHardwareData {
  const data = normalizeHardwareData(rawStatus());
  if (data === null) throw new Error("Expected valid hardware data");
  return data;
}

const section = (overrides: Partial<Parameters<typeof LunaxHardwareCenterSection>[0]> = {}) => (
  <LunaxHardwareCenterSection
    httpBaseUrl="http://hardware.test"
    data={hardwareData()}
    onDataChange={() => {}}
    onRefresh={async () => {}}
    onError={() => {}}
    {...overrides}
  />
);

it("falls back to safe actuator values when telemetry omits them", () => {
  const status = normalizeHardwareStatus({ telemetry: {} });

  expect(status?.telemetry.relay).toBe(false);
  expect(status?.telemetry.servo.stopped).toBe(true);
  expect(status?.telemetry.connected).toBe(false);
  expect(status?.bridgeAvailable).toBe(false);
});

it("rejects a status without telemetry and drops malformed entries", () => {
  expect(normalizeHardwareStatus({ devices: [] })).toBeNull();
  expect(normalizeHardwareStatus("offline")).toBeNull();

  const data = normalizeHardwareData(
    {
      telemetry: { console: [{ raw: "ok", dir: "tx" }, { dir: "rx" }] },
      devices: [{ name: "no id" }, { id: "robot-2" }],
      rfidCards: [{ uid: "A1", authorized: false }, {}],
      irCommands: [{ id: "ir-1" }],
      allowlist: ["COM3", 7],
    },
    { ports: [{ port: "COM3" }, { port: " " }] },
  );

  expect(data?.status.devices.map((device) => device.id)).toEqual(["robot-2"]);
  expect(data?.status.rfidCards).toMatchObject([{ uid: "A1", authorized: false }]);
  expect(data?.status.irCommands).toEqual([]);
  expect(data?.status.allowlist).toEqual(["COM3"]);
  expect(data?.status.telemetry.console.map((line) => line.raw)).toEqual(["ok"]);
  expect(data?.serialPorts.map((port) => port.port)).toEqual(["COM3"]);
});

it("sends an emergency stop while another command is still pending", async () => {
  const paths: string[] = [];
  using _fetch = stubGlobal("fetch", (input: string) => {
    const path = new URL(input).pathname;
    paths.push(path);
    return path.endsWith("/estop")
      ? Promise.resolve(Response.json(rawStatus()))
      : new Promise<Response>(() => {});
  });
  const onDataChange = vi.fn();
  await using screen = await render(section({ onDataChange }));

  await screen.getByRole("button", { name: /AI Oto-Senkron/ }).click();
  await expect.element(screen.getByRole("button", { name: /AI Oto-Senkron/ })).toBeDisabled();
  await screen.getByRole("button", { name: "ACİL DURDUR" }).click();

  await vi.waitFor(() => expect(onDataChange).toHaveBeenCalledOnce());
  expect(paths).toEqual(["/api/lunax/hardware/sync", "/api/lunax/hardware/estop"]);
});

it("reports a refused emergency stop", async () => {
  using _fetch = stubGlobal("fetch", async () =>
    Response.json({ message: "Bridge is offline" }, { status: 503 }),
  );
  const onError = vi.fn();
  await using screen = await render(section({ onError }));

  await screen.getByRole("button", { name: "ACİL DURDUR" }).click();

  await vi.waitFor(() => expect(onError).toHaveBeenLastCalledWith("Bridge is offline"));
});
