import type { ArduinoMaterial } from "@t3tools/contracts";

export type Materials = ReadonlyArray<ArduinoMaterial>;

export const quantityOf = (material: ArduinoMaterial): number => material.quantity ?? 1;
export const isToBuy = (material: ArduinoMaterial): boolean => material.status === "buy";

const nameKey = (name: string) => name.trim().toLowerCase().replace(/\s+/g, " ");
const isSame = (a: ArduinoMaterial, b: ArduinoMaterial) =>
  a.name === b.name && a.quantity === b.quantity && isToBuy(a) === isToBuy(b) && a.note === b.note;

/** Adds a part, or raises the count of the same one when it is already on that side of the list. */
export function addMaterial(materials: Materials, added: ArduinoMaterial): Materials {
  const at = materials.findIndex(
    (item) => nameKey(item.name) === nameKey(added.name) && isToBuy(item) === isToBuy(added),
  );
  const known = materials[at];
  if (known === undefined) return [...materials, added];
  const note = known.note ?? added.note;
  return materials.with(at, {
    ...known,
    quantity: quantityOf(known) + quantityOf(added),
    ...(note === undefined ? {} : { note }),
  });
}

/** Changes the entry that still reads as it did on screen; one an agent changed since stays. */
export function replaceMaterial(
  materials: Materials,
  shown: ArduinoMaterial,
  next: ArduinoMaterial | null,
): Materials {
  const at = materials.findIndex((item) => isSame(item, shown));
  if (at === -1) return materials;
  return next === null ? materials.toSpliced(at, 1) : materials.with(at, next);
}

/** A bought part moves over to the ones at hand. Why it was bought no longer matters. */
export function receiveMaterial(materials: Materials, bought: ArduinoMaterial): Materials {
  const rest = replaceMaterial(materials, bought, null);
  return rest === materials
    ? materials
    : addMaterial(rest, { name: bought.name, quantity: quantityOf(bought) });
}

/** Rows with a key that survives other rows coming and going. */
export function materialRows(
  materials: Materials,
): ReadonlyArray<{ readonly key: string; readonly material: ArduinoMaterial }> {
  const seen = new Map<string, number>();
  return materials.map((material) => {
    const count = seen.get(material.name) ?? 0;
    seen.set(material.name, count + 1);
    return { key: `${material.name}:${count}`, material };
  });
}
