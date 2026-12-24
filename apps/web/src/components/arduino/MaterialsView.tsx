import type { ArduinoMaterial } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { CircuitBoardIcon, PencilIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";

import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Spinner } from "../ui/spinner";
import { Textarea } from "../ui/textarea";
import { type ArduinoModel, ArduinoModelPicker } from "./ArduinoModel";
import {
  addMaterial,
  isToBuy,
  materialRows,
  quantityOf,
  receiveMaterial,
  replaceMaterial,
} from "./materials.logic";
import type { ArduinoWorkshop } from "./useArduinoWorkshop";

const MAX_QUANTITY = 1_000_000;

/** The number typed, or null when it is no count of parts. */
const readQuantity = (text: string): number | null => {
  const value = Number(text);
  return text.trim() !== "" && Number.isInteger(value) && value >= 0 && value <= MAX_QUANTITY
    ? value
    : null;
};

/** Name, count and note of one part: the same fields to add one and to correct one. */
function MaterialForm({
  material,
  onSubmit,
  children,
}: {
  readonly material?: ArduinoMaterial;
  /** `side` is the value of the button that was pressed. Gives back whether it was saved. */
  readonly onSubmit: (material: ArduinoMaterial, side: string) => Promise<boolean>;
  /** The buttons, given whether the fields hold a part. */
  readonly children: (valid: boolean) => React.ReactNode;
}) {
  const gt = useGT();
  const [name, setName] = useState(material?.name ?? "");
  const [quantity, setQuantity] = useState(String(material ? quantityOf(material) : 1));
  const [note, setNote] = useState(material?.note ?? "");
  const count = readQuantity(quantity);
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (count === null || name.trim() === "") return;
        const pressed = (event.nativeEvent as SubmitEvent).submitter;
        const side = pressed instanceof HTMLButtonElement ? pressed.value : "";
        const next = {
          name: name.trim(),
          quantity: count,
          ...(note.trim() === "" ? {} : { note: note.trim() }),
        };
        void onSubmit(next, side).then((saved) => {
          if (!saved || material !== undefined) return;
          setName("");
          setQuantity("1");
          setNote("");
        });
      }}
    >
      <Input
        size="sm"
        className="min-w-40 flex-3"
        value={name}
        maxLength={200}
        aria-label={gt("Part")}
        placeholder={gt("Part, like HC-SR04")}
        onChange={(event) => setName(event.target.value)}
      />
      <Input
        size="sm"
        className="w-20"
        inputMode="numeric"
        value={quantity}
        aria-label={gt("Quantity")}
        aria-invalid={count === null}
        onChange={(event) => setQuantity(event.target.value)}
      />
      <Input
        size="sm"
        className="min-w-32 flex-2"
        value={note}
        maxLength={500}
        aria-label={gt("Note")}
        placeholder={gt("Note")}
        onChange={(event) => setNote(event.target.value)}
      />
      {children(count !== null && name.trim() !== "")}
    </form>
  );
}

/** The parts at hand and the ones still to buy. The agents build with the same list. */
export function MaterialsView({
  workshop,
  model,
  starting,
  noModelMessage,
  sketch,
  onAsk,
  onAddToDiagram,
}: {
  readonly workshop: ArduinoWorkshop;
  readonly model: ArduinoModel;
  readonly starting: boolean;
  readonly noModelMessage: string;
  readonly sketch: string | null;
  /** Starts a chat with this question. Gives back whether it started. */
  readonly onAsk: (question: string, title: string) => Promise<boolean>;
  readonly onAddToDiagram: (part: string) => void;
}) {
  const gt = useGT();
  const [pasted, setPasted] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const { materials } = workshop;
  if (materials === null) return <Spinner className="m-auto" />;

  const cannotAsk = starting || model.selection === null;
  const { broken } = materials;
  const rows = materialRows(materials.materials);
  const owned = rows.filter(({ material }) => !isToBuy(material));
  const wanted = rows.filter(({ material }) => isToBuy(material));
  const change = workshop.changeMaterials;

  const makeList = (toBuy: boolean) => {
    const question = toBuy
      ? gt("Put these parts on my material list. I still have to buy them.")
      : gt("Put these parts on my material list. I have them.");
    void onAsk(`${question}\n\n${pasted.trim()}`, gt("Material list")).then((started) => {
      if (started) setPasted("");
    });
  };

  const list = (items: typeof rows) => (
    <ul className="divide-y border-y">
      {items.map(({ key, material }) =>
        editing === key ? (
          <li key={key} className="py-2">
            <MaterialForm
              material={material}
              onSubmit={async (next) => {
                const status = material.status === undefined ? {} : { status: material.status };
                const saved = await change((now) =>
                  replaceMaterial(now, material, { ...next, ...status }),
                );
                if (saved) setEditing(null);
                return saved;
              }}
            >
              {(valid) => (
                <>
                  <Button type="submit" size="sm" disabled={!valid}>
                    <T>Save</T>
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(null)}>
                    <T>Cancel</T>
                  </Button>
                </>
              )}
            </MaterialForm>
          </li>
        ) : (
          <li key={key} className="flex items-center gap-3 py-1.5">
            <span className="w-12 shrink-0 text-end font-mono text-xs text-muted-foreground tabular-nums">
              {quantityOf(material)}×
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm wrap-anywhere">{material.name}</span>
              {material.note === undefined ? null : (
                <span className="block text-xs text-pretty wrap-anywhere text-muted-foreground">
                  {material.note}
                </span>
              )}
            </span>
            {isToBuy(material) ? (
              <Button
                size="xs"
                variant="outline"
                onClick={() => void change((now) => receiveMaterial(now, material))}
              >
                <T context="button: the part to buy has arrived">I have it now</T>
              </Button>
            ) : (
              <Button
                size="icon-sm"
                variant="ghost"
                disabled={sketch === null || cannotAsk}
                aria-label={gt("Add {part} to the diagram", { part: material.name })}
                title={
                  sketch === null
                    ? gt("Open a sketch on the bench first.")
                    : gt("Add it to the diagram of {sketch}", { sketch })
                }
                onClick={() => onAddToDiagram(material.name)}
              >
                <CircuitBoardIcon aria-hidden />
              </Button>
            )}
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={gt("Edit {part}", { part: material.name })}
              onClick={() => setEditing(key)}
            >
              <PencilIcon aria-hidden />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={gt("Remove {part}", { part: material.name })}
              onClick={() => void change((now) => replaceMaterial(now, material, null))}
            >
              <Trash2Icon aria-hidden />
            </Button>
          </li>
        ),
      )}
    </ul>
  );

  return (
    <div className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both p-4 sm:p-6">
      <div className="mx-auto flex max-w-3xl flex-col gap-8">
        <section>
          <h2 className="text-xl font-semibold text-balance">
            <T>Your parts</T>
          </h2>
          <p className="mt-1 mb-4 text-sm text-pretty text-muted-foreground">
            <T>
              Agents build with what is on this list. When something is missing, they take the
              closest part you have or put the right one under To buy.
            </T>
          </p>
          <Textarea
            value={pasted}
            rows={4}
            onChange={(event) => setPasted(event.target.value)}
            aria-label={gt("Parts to add")}
            placeholder={gt(
              "Paste anything: an order, a shopping cart, or what is in the drawer in your own words",
            )}
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <ArduinoModelPicker model={model} />
            <Button
              size="sm"
              variant="outline"
              className="ms-auto"
              disabled={pasted.trim() === "" || cannotAsk}
              onClick={() => makeList(true)}
            >
              <T>I still have to buy these</T>
            </Button>
            <Button
              size="sm"
              disabled={pasted.trim() === "" || cannotAsk}
              onClick={() => makeList(false)}
            >
              {starting ? <Spinner /> : null}
              <T>I have these</T>
            </Button>
          </div>
          {model.selection === null ? (
            <p className="mt-2 text-xs text-muted-foreground">{noModelMessage}</p>
          ) : null}
        </section>
        {broken ? (
          <div role="alert" className="flex flex-wrap items-center gap-3 border-y py-3 text-sm">
            <span className="min-w-0 flex-1 text-pretty">
              <T>materials.json cannot be read, so the list is not shown. Nothing was deleted.</T>
            </span>
            <Button
              size="sm"
              disabled={cannotAsk}
              onClick={() =>
                void onAsk(
                  gt("Repair materials.json so that it can be read again. Keep every entry."),
                  gt("Material list"),
                )
              }
            >
              <T>Have it repaired</T>
            </Button>
          </div>
        ) : (
          <>
            <section>
              <h3 className="mb-2 text-sm font-medium">
                <T>Add one by hand</T>
              </h3>
              <MaterialForm
                onSubmit={(material, side) =>
                  change((now) =>
                    addMaterial(now, side === "buy" ? { ...material, status: "buy" } : material),
                  )
                }
              >
                {(valid) => (
                  <>
                    <Button type="submit" size="sm" value="have" disabled={!valid}>
                      <T context="button: add this part as one the person owns">I have it</T>
                    </Button>
                    <Button type="submit" size="sm" variant="outline" value="buy" disabled={!valid}>
                      <T context="button: add this part to the shopping list">To buy</T>
                    </Button>
                  </>
                )}
              </MaterialForm>
            </section>
            {wanted.length === 0 ? null : (
              <section>
                <h3 className="mb-2 text-sm font-medium">
                  <T context="heading: parts still to buy">To buy</T>
                </h3>
                {list(wanted)}
              </section>
            )}
            <section>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-medium">
                  <T context="heading: parts the person owns">At hand</T>
                </h3>
                {owned.length === 0 ? null : (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={cannotAsk}
                    onClick={() =>
                      void onAsk(
                        gt(
                          "What can I build with the parts on my material list? Give me three ideas, from easy to hard, and say for each what I would still have to buy.",
                        ),
                        gt("What can I build with my parts?"),
                      )
                    }
                  >
                    <T>What can I build with these?</T>
                  </Button>
                )}
              </div>
              {owned.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  <T>Nothing here yet. Paste your parts above or add them one by one.</T>
                </p>
              ) : (
                list(owned)
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
