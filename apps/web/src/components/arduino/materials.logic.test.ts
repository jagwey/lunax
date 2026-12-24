import { describe, expect, it } from "vite-plus/test";

import {
  addMaterial,
  materialRows,
  type Materials,
  receiveMaterial,
  replaceMaterial,
} from "./materials.logic";

const LED = { name: "LED red", quantity: 5 };
const SERVO = { name: "SG90 servo", status: "buy", note: "For the lid" } as const;

describe("material list", () => {
  it("raises the count of a part that is already there", () => {
    expect(addMaterial([LED], { name: " led  RED", quantity: 3, note: "5 mm" })).toEqual([
      { name: "LED red", quantity: 8, note: "5 mm" },
    ]);
  });

  it("keeps parts to buy apart from the ones at hand", () => {
    expect(addMaterial([SERVO], { name: "SG90 servo", quantity: 1 })).toHaveLength(2);
  });

  it("moves a bought part to the ones at hand", () => {
    expect(receiveMaterial([LED, SERVO], SERVO)).toEqual([
      LED,
      { name: "SG90 servo", quantity: 1 },
    ]);
    expect(receiveMaterial([{ name: "SG90 servo" }, SERVO], SERVO)).toEqual([
      { name: "SG90 servo", quantity: 2 },
    ]);
  });

  it("leaves an entry alone that changed since it was shown", () => {
    const now: Materials = [{ ...LED, quantity: 9 }];
    expect(replaceMaterial(now, LED, null)).toBe(now);
    expect(receiveMaterial(now, SERVO)).toBe(now);
  });

  it("changes only the first of two entries that read the same", () => {
    expect(replaceMaterial([LED, LED], LED, null)).toEqual([LED]);
    expect(materialRows([LED, LED]).map((row) => row.key)).toEqual(["LED red:0", "LED red:1"]);
  });
});
