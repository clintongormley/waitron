import {
  serviceCommands,
  billPayments,
  diningTables,
  guestTableOrders,
  type Transaction,
} from "@waitron/db";
import { and, eq, isNotNull } from "drizzle-orm";

import { decimalToCents } from "@waitron/shared";
import { fingerprint } from "./parties.js";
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
  let index = 0;
  const rejected: string[] = [];
  for (const line of basket.lines) {
    const ids = portions.slice(index, index + line.picks.length).flat();
    index += line.picks.length;
    if (version && menu.state === "open") {
      const { quote } = await quoteGuestBasket(
        tx,
        cfg,
        zone,
        { ...basket, menuVersionId: version.versionId, lines: [line] },
        version.id,
        offers,
        routing,
        {},
        "paid",
      );
      if (quote.differences.every((d) => d.what === "price")) continue;
    }
    rejected.push(...ids);
  }
  if (!rejected.length) return;
  const counts = new Map<string, number>();
  const missing = new Set(rejected);
  for (const line of await readTabLines(tx, checkout.bill)) {
    if (missing.has(line.id) && line.parentLineNo === null)
      counts.set(line.customerName, (counts.get(line.customerName) ?? 0) + Number(line.quantity));
  }
  await tx.insert(serviceCommands).values({
    scopeKind: "bill",
    scopeId: checkout.bill,
    submissionId: "guest-unavailable",
    kind: "guest-unavailable",
    fingerprint: fingerprint({ id }),
    createdAt: at.toISOString(),
    result: { value: Array.from(counts, ([name, quantity]) => ({ name, quantity })) },
  });
  await deleteDishes(
    tx,
    checkout.bill,
    rejected.map((id) => ({ id, started: false })),
    undefined,
  );
  await regroupBills(tx, [checkout.bill]);
  return {
    empty: rejected.length === portions.flat().length,
    meal: decimalToCents(await storedOrderTotal(tx, checkout.bill)),
  };
}

export async function holdGuestCharge(
  tx: Transaction,
  payment: PaymentRow,
  change: { empty: boolean; meal: number },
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
  if (change.empty) {
    await tx
      .update(guestTableOrders)
      .set({ pending: null, reason: "order.changed" })
      .where(eq(guestTableOrders.acceptedBillId, bill));
    await settleEmptyBill(tx, bill, payment.receivedAt!, false, log);
  }
  return held!;
}
