import {
  serviceCommands,
  billPayments,
  diningTables,
  guestTableOrders,
  type Transaction,
} from "@waitron/db";
import { and, eq, isNotNull } from "drizzle-orm";

import { centsToDecimal, decimalToCents, newCustomerText } from "@waitron/shared";
import { canonicalJson, fingerprint } from "./parties.js";
import { type StaffUnit } from "./staff-unit-names.js";
import { guestLineNames, readGuestLanguage } from "./guest-line-names.js";
import { readBillsSetMenus } from "./set-menu-bill.js";
import { readTabLines, storedOrderTotal } from "./stored-order-lines.js";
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

type CheckoutChange = {
  submissionId: string;
  kept: DishCount[];
  unavailable: DishCount[];
  empty: boolean;
  meal: number;
};

export async function preparePaidGuestOrder(
  tx: Transaction,
  cfg: TradingContext,
  id: string,
  at: Date,
): Promise<{ change?: CheckoutChange } | undefined> {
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
  const available = async (lines: typeof basket.lines, split = false) => {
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
      split ? "split" : "paid",
    );
    return quote.differences.every((d) => d.what === "price");
  };
  if (await available(basket.lines)) return {};
  const lines = new Map((await readTabLines(tx, checkout.bill)).map((row) => [row.id, row]));
  let index = 0;
  const rejected: string[] = [];
  const dishes: { ids: string[]; set: boolean }[] = [];
  for (const line of basket.lines) {
    const parts = line.picks.map(() => portions[index++]!.filter((id) => lines.has(id)));
    const split = parts.some((ids) => !ids.length);
    const groups = split ? parts : [parts.flat()];
    for (const [i, ids] of groups.entries()) {
      if (!ids.length) continue;
      dishes.push({ ids, set: !split && line.setMenuId !== null });
      const pick = split ? { ...line, picks: [line.picks[i]!] } : line;
      if (!(await available([pick], split))) rejected.push(...ids);
    }
  }
  if (!rejected.length) return {};
  const guest = await readGuestLanguage(tx, undefined);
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
  const meal = decimalToCents(await storedOrderTotal(tx, checkout.bill));
  if (!meal && kept.length) {
    await remove(portions.flat().filter((id) => lines.has(id) && !rejected.includes(id)));
    unavailable.push(...kept.splice(0));
  }
  return {
    change: {
      submissionId: body.submissionId as string,
      kept,
      unavailable,
      empty: meal === 0,
      meal,
    },
  };
}

type DishCount = Partial<StaffUnit> & { names: Record<string, string>; quantity: number };
type Changes = { kept: DishCount[]; unavailable: DishCount[]; held: string };

export async function checkoutChanges(tx: Transaction, bill: string, submissionId: string) {
  const c = serviceCommands;
  const row = await tx
    .select({ result: c.result })
    .from(c)
    .where(
      and(
        eq(c.scopeKind, "bill"),
        eq(c.scopeId, bill),
        eq(c.submissionId, `guest-unavailable:${submissionId}`),
        eq(c.kind, "guest-unavailable"),
      ),
    )
    .get();
  return row?.result.value as Changes | undefined;
}

export async function holdGuestCharge(
  tx: Transaction,
  payment: PaymentRow,
  change: CheckoutChange,
  alreadyPaid: number,
  log: Logger | undefined,
) {
  const bill = payment.workingOrderId;
  const used = Math.min(payment.applied, Math.max(0, change.meal - alreadyPaid));
  // The bill stays open with other money on it: what the phone paid counts for later food.
  const applied = used === 0 && alreadyPaid > 0 ? payment.applied : used;
  const [held] = await tx
    .update(billPayments)
    .set({
      applied,
      held: payment.applied - applied,
      receiptEmail: used === 0 ? null : undefined,
    })
    .where(eq(billPayments.id, payment.id))
    .returning();
  await tx.insert(serviceCommands).values({
    scopeKind: "bill",
    scopeId: bill,
    submissionId: `guest-unavailable:${change.submissionId}`,
    kind: "guest-unavailable",
    fingerprint: fingerprint({ id: payment.id }),
    createdAt: payment.receivedAt!,
    result: {
      value: {
        kept: change.kept,
        unavailable: change.unavailable,
        held: centsToDecimal(payment.applied - used),
      } satisfies Changes,
    },
  });
  if (used === 0 && change.empty) {
    await tx
      .update(guestTableOrders)
      .set({ pending: null, reason: "order.changed" })
      .where(and(eq(guestTableOrders.acceptedBillId, bill), isNotNull(guestTableOrders.pending)));
    if (!alreadyPaid) await settleEmptyBill(tx, bill, payment.receivedAt!, false, log);
  }
  return { payment: held!, stop: used === 0 };
}
