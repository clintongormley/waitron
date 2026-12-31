import type { Transaction } from "@waitron/db";
import { readMenuStructure, type MenuStructureNode } from "../src/menu-structure.js";
import { menuPrices } from "../src/operations.js";
import type {
  IncludeFolder,
  IncludeFolderInput,
  MenuStructureMemberInput,
  MenuStructurePriceInput,
} from "@waitron/shared";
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

function draftRow(node: MenuStructureNode): MenuStructureMemberInput {
  const { memberId: id, ref, includedMenuId, folder } = node;
  if (ref.kind !== "section") return { id, ...ref };
  if (includedMenuId !== undefined)
    return { id, kind: "include", menuId: includedMenuId, folder: folder! };
  return {
    id,
    ...ref,
    internalName: node.internalName!,
    names: node.names!,
    image: node.image ?? null,
    color: node.color ?? null,
    rows: node.children!.map(draftRow),
  };
}

export async function editStructure(
  tx: Transaction,
  menuId: string,
  edit: (rows: MenuStructureMemberInput[]) => void,
) {
  const rows = (await readMenuStructure(tx, menuId)).nodes.map(draftRow);
  const prices: MenuStructurePriceInput[] = [];
  for (const { productId, override, variants } of await menuPrices(tx, menuId)) {
    if (override !== null) prices.push({ productId, price: override });
    for (const { variantId, price } of variants)
      if (price !== null) prices.push({ productId, variantId, price });
  }
  edit(rows);
  return saveMenuStructure(tx, menuId, { rows, prices });
}

export async function saveFolder(
  tx: Transaction,
  menuId: string,
  memberId: string,
  input: IncludeFolderInput,
) {
  function change(rows: MenuStructureMemberInput[]): boolean {
    return rows.some((row) => {
      if (row.kind === "section") return change(row.rows);
      if (row.kind !== "include" || row.id !== memberId) return false;
      row.folder = { ...row.folder, ...input };
      return true;
    });
  }
  await editStructure(tx, menuId, (rows) => {
    if (!change(rows)) throw new Error("Missing included menu");
  });
}

export function draftSection(rows: MenuStructureMemberInput[], sectionId: string) {
  const section = rows.find((row) => row.kind === "section" && row.sectionId === sectionId);
  if (section?.kind !== "section") throw new Error("Missing section");
  return section;
}

export function removeDraftSection(tx: Transaction, menuId: string, sectionId: string) {
  return editStructure(tx, menuId, (rows) => {
    const section = draftSection(rows, sectionId);
    rows.splice(rows.indexOf(section), 1);
  });
}
