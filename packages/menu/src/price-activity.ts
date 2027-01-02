import { eq } from "drizzle-orm";
import { menus, recordActivities, type ActivityKindData, type Transaction } from "@waitron/db";
import type { ProductEditorValue, MenuDocument } from "@waitron/shared";
import { menuPrices } from "./operations.js";
import { readSetMenu } from "./set-menus.js";
import { patchFieldValue } from "./menu-patch.js";
import type { MenuPatchChange } from "./menu-patch-types.js";

type Change = ActivityKindData["product.price_changed"];
type Price = Omit<Change, "from" | "to"> & {
  id: string;
  amount: string | null;
  setting?: string | null;
};

export async function recordPrices(
  tx: Transaction,
  personId: string,
  before: Price[],
  after: Price[],
) {
  const key = (row: Price) => row.id + ":" + (row.extraId ?? "");
  const held = new Map(before.map((row) => [key(row), row]));
  const entries = after.flatMap((row) => {
    const old = held.get(key(row));
    const { id, amount, setting, ...context } = row;
    if (!old || old.amount === amount || (setting !== undefined && old.setting === setting))
      return [];
    return [
      {
        kind: "product.price_changed" as const,
        subjectId: id,
        personId,
        data: { ...context, from: old.amount, to: amount },
      },
    ];
  });
  if (entries.length) await recordActivities(tx, entries);
}

export function editorPrices(product: ProductEditorValue): Price[] {
  const amount = product.unitPrice ?? product.inherited!.unitPrice;
  return [
    { id: product.id, amount, setting: product.unitPrice },
    ...product.variants.map((v) => ({
      id: v.id,
      amount: v.unitPrice ?? amount,
      setting: v.unitPrice,
    })),
  ];
}

export async function withSetMenuPrices<T>(
  tx: Transaction,
  personId: string,
  menuId: string,
  save: () => Promise<T>,
) {
  const [menu] = await tx
    .select({ kind: menus.kind, name: menus.name, active: menus.active })
    .from(menus)
    .where(eq(menus.id, menuId));
  if (!menu?.active || menu.kind !== "set_menu") return save();
  const before = await readSetMenu(tx, menuId);
  await save();
  const after = await readSetMenu(tx, menuId);
  if (before.price !== after.price)
    await recordActivities(tx, [
      {
        kind: "menu.price_changed",
        personId,
        subjectId: menuId,
        data: { menuName: after.name, from: before.price, to: after.price },
      },
    ]);
  const supplements = (draft: typeof before) =>
    draft.dishes.flatMap((dish) =>
      [
        { id: dish.productId, surcharge: dish.surcharge },
        ...dish.variants.filter((v) => v.included),
      ].map(({ id, surcharge }) => ({
        id,
        amount: surcharge ?? dish.surcharge,
        setting: surcharge,
        menuId,
        menuName: draft.name,
        supplement: true,
      })),
    );
  await recordPrices(tx, personId, supplements(before), supplements(after));
  return after;
}
export async function withMenuPrices<T>(
  tx: Transaction,
  personId: string,
  menuId: string,
  save: () => Promise<T>,
) {
  const [menu] = await tx
    .select({ kind: menus.kind, name: menus.name, active: menus.active })
    .from(menus)
    .where(eq(menus.id, menuId));
  if (!menu?.active || menu.kind === "set_menu") return save();
  const context = { menuId, menuName: menu.name };
  async function prices() {
    const rows: Price[] = [];
    for (const dish of await menuPrices(tx, menuId)) {
      if (!dish.variants.length && dish.combined.price.state === "decided")
        rows.push({
          ...context,
          id: dish.productId,
          amount: dish.effectivePrice,
          setting: dish.override,
        });
      const settings = new Map(dish.variants.map((v) => [v.variantId, v.price]));
      for (const { variantId, price } of dish.combined.variants)
        if (price.state === "decided")
          rows.push({
            ...context,
            id: variantId,
            amount: price.value,
            setting: settings.get(variantId)!,
          });
    }
    return rows;
  }
  const before = await prices();
  const result = await save();
  await recordPrices(tx, personId, before, await prices());
  return result;
}

export function livePrices(doc: MenuDocument, changes: MenuPatchChange[]) {
  const rows = new Map<string, Price>();
  for (const { target, field } of changes) {
    if (field !== "price") continue;
    const amount = patchFieldValue(doc, target, field);
    if (typeof amount !== "string") continue;
    const context = { amount, menuId: doc.menuId, menuName: doc.menuName, live: true };
    if (target.kind === "extra")
      rows.set(target.listId + target.productId, {
        ...context,
        id: target.productId,
        extraId: target.listId,
      });
    else if (target.kind === "offer" || target.kind === "variant") {
      const id =
        target.kind === "offer" ? doc.offers[target.menuItemId]!.productId : target.variantId;
      rows.set(id, { ...context, id });
    }
  }
  return [...rows.values()];
}
