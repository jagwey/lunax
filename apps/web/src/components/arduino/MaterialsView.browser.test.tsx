import type { ArduinoMaterials } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import type { ArduinoModel } from "./ArduinoModel";
import type { Materials } from "./materials.logic";
import { MaterialsView } from "./MaterialsView";
import type { ArduinoWorkshop } from "./useArduinoWorkshop";

const MATERIALS: Materials = [
  { name: "SG90 servo", quantity: 2 },
  { name: "MG996R servo", status: "buy", note: "For the arm" },
];

function setup(file: Partial<ArduinoMaterials> = {}) {
  let saved: Materials = MATERIALS;
  const changeMaterials = vi.fn(async (change: (now: Materials) => Materials) => {
    saved = change(saved);
    return true;
  });
  const onAsk = vi.fn(async (_question: string, _title: string) => true);
  const onAddToDiagram = vi.fn();
  // The view reads nothing else of the workshop, and only whether a model is there.
  const workshop = {
    materials: { materials: MATERIALS, revision: "1", broken: false, ...file },
    changeMaterials,
  } as unknown as ArduinoWorkshop;
  const model = {
    selection: { instanceId: "claude", model: "m" },
    entries: [],
    settings: {},
    providers: [],
  } as unknown as ArduinoModel;
  const view = (withModel: boolean, sketch: string | null = "blink") => (
    <MaterialsView
      workshop={workshop}
      model={withModel ? model : { ...model, selection: null }}
      starting={false}
      noModelMessage="No model"
      sketch={sketch}
      onAsk={onAsk}
      onAddToDiagram={onAddToDiagram}
    />
  );
  return { view, onAsk, onAddToDiagram, saved: () => saved };
}

it("adds, corrects, receives and removes parts by hand", async () => {
  const { view, saved } = setup();
  await using _screen = await render(view(false));

  await userEvent.fill(page.getByLabelText("Part", { exact: true }), "LDR");
  await userEvent.fill(page.getByLabelText("Quantity"), "x");
  await expect.element(page.getByRole("button", { name: "To buy" })).toBeDisabled();
  await userEvent.fill(page.getByLabelText("Quantity"), "3");
  await userEvent.click(page.getByRole("button", { name: "To buy" }));
  await vi.waitFor(() =>
    expect(saved()).toContainEqual({ name: "LDR", quantity: 3, status: "buy" }),
  );
  await expect.element(page.getByLabelText("Part", { exact: true })).toHaveValue("");

  await userEvent.click(page.getByRole("button", { name: "Edit SG90 servo" }));
  await userEvent.fill(page.getByLabelText("Quantity").last(), "4");
  await userEvent.click(page.getByRole("button", { name: "Save" }));
  await vi.waitFor(() => expect(saved()).toContainEqual({ name: "SG90 servo", quantity: 4 }));

  await userEvent.click(page.getByRole("button", { name: "I have it now" }));
  await vi.waitFor(() => expect(saved()).toContainEqual({ name: "MG996R servo", quantity: 1 }));
});

it("hands a pasted cart to an agent as parts to buy", async () => {
  const { view, onAsk, onAddToDiagram } = setup();
  await using _screen = await render(view(true));

  await userEvent.fill(page.getByLabelText("Parts to add"), "OLED x2\nDHT22");
  await userEvent.click(page.getByRole("button", { name: "I still have to buy these" }));
  expect(onAsk.mock.calls[0]?.[0]).toBe(
    "Put these parts on my material list. I still have to buy them.\n\nOLED x2\nDHT22",
  );
  await expect.element(page.getByLabelText("Parts to add")).toHaveValue("");

  await userEvent.click(page.getByRole("button", { name: "Add SG90 servo to the diagram" }));
  expect(onAddToDiagram).toHaveBeenCalledWith("SG90 servo");
});

it("never offers to edit a list it cannot read", async () => {
  const { view } = setup({ materials: [], broken: true });
  await using _screen = await render(view(true));

  await expect.element(page.getByRole("button", { name: "Have it repaired" })).toBeEnabled();
  await expect.element(page.getByText("Add one by hand")).not.toBeInTheDocument();
});
