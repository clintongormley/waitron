import {
  serviceCommands,
  workingOrderLines,
  billPayments,
  diningTables,
  guestTableOrders,
  type Transaction,
} from "@waitron/db";
import { and, eq, isNotNull } from "drizzle-orm";

import { centsToDecimal, newCustomerText } from "@waitron/shared";
import { canonicalJson, fingerprint } from "./parties.js";
import { type StaffUnit } from "./staff-unit-names.js";
import { guestLineNames, readGuestLanguage } from "./guest-line-names.js";
import { readBillsSetMenus } from "./set-menu-bill.js";
import { readTabLines } from "./stored-order-lines.js";
import { oldPayments } from "./copied-bill-answer.js";
import { approvedCheckout } from "./guest-approved-checkout.js";
import { currentGuestMenu } from "./guest-table.js";
import { guestBasket, quoteGuestBasket } from "./guest-order.js";
import { routingOnce } from "./working-order-kitchen-fire.js";
import { VENUE_SERVICE } from "./modules.js";
import { deleteDishes } from "./working-order-removal.js";
import { regroupBills } from "./set-menu-regroup.js";
import { settleEmptyBill } from "./settle-empty-bill.js";
import type { TradingContext } from "./trading-context.js";
import type { PaymentRow } from "./bill-payment-rows.js";
import type { Logger } from "./logger.js";

export async function completePaidGuestOrder(
  tx: Transaction,
  billId: string,
  sentAt: string | null,
) {
  const orders = guestTableOrders;
  await tx
    .update(orders)
    .set({ pending: null, sentAt, reason: sentAt ? null : "route.dish_not_sent" })
    .where(and(eq(orders.acceptedBillId, billId), isNotNull(orders.pending)));
}

export async function unavailableCheckout(
  tx: Transaction,
  cfg: TradingContext,
  id: string,
  at: Date,
) {
  const checkout = await tx
    .select({ pending: approvedCheckout, bill: billPayments.workingOrderId })
    .from(billPayments)
    .where(and(eq(billPayments.id, id), eq(billPayments.source, "customer")))
    .get();
  if (!checkout?.pending || oldPayments(tx, checkout.bill, "pending").some((p) => p.id === id))
    return;
  const { body, visit } = checkout.pending;
  const basket = guestBasket({
    dishes: body.dishes,
    menuVersionId: body.menuVersionId,
    expectedTotal: body.expectedTotal,
  });
  const table = await tx
    .select({ zone: diningTables.zoneId })
    .from(diningTables)
    .where(eq(diningTables.id, visit.tableId))
    .get();
  const zone = table!.zone;
  const menu = await currentGuestMenu(tx, zone, at);
  const offers = await VENUE_SERVICE.listZoneOffers(tx, zone, { at });
  const version = offers.menus.find((m) => m.id === menu.running);
  const routing = routingOnce(tx, at);
  const { portions } = checkout.pending as typeof checkout.pending & { portions: string[][] };
  const available = async (lines: typeof basket.lines) => {
    if (!version || menu.state !== "open") return false;
    const { quote } = await quoteGuestBasket(
      tx,
      cfg,
      zone,
      { ...basket, menuVersionId: version.versionId, lines },
      version.id,
      offers,
      routing,
      {},
      "paid",
    );
    return quote.differences.every((d) => d.what === "price");
  };
  if (await available(basket.lines)) return;
  let index = 0;
  const rejected: string[] = [];
  const dishes = [];
  for (const line of basket.lines) {
    const ids = portions.slice(index, index + line.picks.length).flat();
    index += line.picks.length;
    dishes.push({ ids, set: line.setMenuId !== null });
    if (!(await available([line]))) rejected.push(...ids);
  }
  if (!rejected.length) return;
  const guest = await readGuestLanguage(tx, undefined);
  const lines = new Map((await readTabLines(tx, checkout.bill)).map((row) => [row.id, row]));
  const { setMenus, setMenuCopies } = (
    await readBillsSetMenus(tx, [checkout.bill], "recorded")
  ).get(checkout.bill)!;
  const parents = new Map(setMenus.dishes.map((d) => [d.lineId, d.setMenuLineId]));
  const byItem = new Map(
    [...offers.offers, ...setMenuCopies.flatMap((c) => c.offers)].map((o) => [o.id, o]),
  );
  const kept: DishCount[] = [],
    unavailable: DishCount[] = [];
  for (const { ids, set } of dishes) {
    const list = rejected.includes(ids[0]!) ? unavailable : kept;
    const parent = set && parents.get(ids[0]!);
    for (const id of parent ? [parent] : ids) {
      const row = lines.get(id)!;
      const copyId = setMenus.setMenus.find((m) => m.lineId === id)?.copyId;
      const copy = setMenuCopies.find((c) => c.key === copyId);
      const offer = byItem.get(row.menuItemId ?? "");
      const names = Object.fromEntries(
        guest.languages.languages.map((locale) => [
          locale,
          copy
            ? newCustomerText(copy.terms.names, row.customerName, locale, guest.languages)
            : guestLineNames(offer, { productId: row.productId, name: row.customerName }, [], {
                ...guest,
                locale,
              }).name,
        ]),
      );
      const { unitName, hardwareUnit } = row;
      const previous =
        !unitName &&
        list.find((d) => !d.unitName && canonicalJson(d.names) === canonicalJson(names));
      if (previous) previous.quantity++;
      else
        list.push({
          names,
          quantity: unitName ? Number(row.quantity) : 1,
          ...(unitName && { unitName }),
          ...(hardwareUnit && { hardwareUnit }),
        });
    }
  }
  const remove = async (ids: string[]) => {
    await deleteDishes(
      tx,
      checkout.bill,
      ids.map((id) => ({ id, started: false })),
      undefined,
    );
    await regroupBills(tx, [checkout.bill]);
  };
  await remove(rejected);
  const own = new Set(portions.flat().filter((id) => !rejected.includes(id)));
  const w = workingOrderLines;
  const rows = await tx
    .select({ id: w.id, parent: w.parentLineId, set: w.setMenuLineId, total: w.lineTotal })
    .from(w)
    .where(eq(w.workingOrderId, checkout.bill));
  for (const row of rows) if (own.has(row.id) && row.set) own.add(row.set);
  let meal = 0;
  let staff = false;
  for (const row of rows) {
    if (own.has(row.parent ?? row.id)) meal += row.total;
    else staff = true;
  }
  if (!meal && kept.length) {
    await remove(portions.flat().filter((id) => own.has(id)));
    unavailable.push(...kept.splice(0));
  }
  return { kept, unavailable, empty: meal === 0, staff, meal };
}

type DishCount = Partial<StaffUnit> & { names: Record<string, string>; quantity: number };
type Changes = { kept: DishCount[]; unavailable: DishCount[]; held: string };

export async function checkoutChanges(tx: Transaction, bill: string) {
  const c = serviceCommands;
  const row = await tx
    .select({ result: c.result })
    .from(c)
    .where(
      and(
        eq(c.scopeKind, "bill"),
        eq(c.scopeId, bill),
        eq(c.submissionId, "guest-unavailable"),
        eq(c.kind, "guest-unavailable"),
      ),
    )
    .get();
  return row?.result.value as Changes | undefined;
}

export async function holdGuestCharge(
  tx: Transaction,
  payment: PaymentRow,
  change: NonNullable<Awaited<ReturnType<typeof unavailableCheckout>>>,
  log: Logger | undefined,
) {
  const bill = payment.workingOrderId;
  const [held] = await tx
    .update(billPayments)
    .set({
      applied: change.meal,
      held: payment.applied - change.meal,
      receiptEmail: change.empty ? null : undefined,
    })
    .where(eq(billPayments.id, payment.id))
    .returning();
  await tx.insert(serviceCommands).values({
    scopeKind: "bill",
    scopeId: bill,
    submissionId: "guest-unavailable",
    kind: "guest-unavailable",
    fingerprint: fingerprint({ id: payment.id }),
    createdAt: payment.receivedAt!,
    result: {
      value: {
        kept: change.kept,
        unavailable: change.unavailable,
        held: centsToDecimal(held!.held),
      } satisfies Changes,
    },
  });
  if (change.empty) {
    await tx
      .update(guestTableOrders)
      .set({ pending: null, reason: "order.changed" })
      .where(eq(guestTableOrders.acceptedBillId, bill));
    if (!change.staff) await settleEmptyBill(tx, bill, payment.receivedAt!, false, log);
  }
  return held!;
}
