import type { Transaction } from "@waitron/db";
import type { IncludeFolder } from "@waitron/shared";
import { saveMenuStructure } from "../src/menu-structure-save.js";

export async function saveSingleInclude(
  tx: Transaction,
  menuId: string,
  includedId: string,
  folder: IncludeFolder,
  id: string = crypto.randomUUID(),
) {
  await saveMenuStructure(tx, menuId, {
    rows: [{ id, kind: "include", menuId: includedId, folder }],
    prices: [],
  });
  return { id };
}
