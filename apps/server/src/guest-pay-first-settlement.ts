import {
  serviceCommands,
  workingOrderLines,
  billPayments,
  diningTables,
  guestTableOrders,
  type Transaction,
} from "@waitron/db";
import { and, eq, isNotNull } from "drizzle-orm";

import { centsToDecimal, decimalToCents } from "@waitron/shared";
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
  const dishes = [];
  for (const line of basket.lines) {
    const ids = portions.slice(index, index + line.picks.length).flat();
    index += line.picks.length;
    dishes.push({ ids, set: line.setMenuId !== null });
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
  const names = new Map((await readTabLines(tx, checkout.bill)).map((l) => [l.id, l.customerName]));
  const sets = new Map(
    (
      await tx
        .select({ id: workingOrderLines.id, parent: workingOrderLines.setMenuLineId })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, checkout.bill))
    ).map((l) => [l.id, l.parent]),
  );
  const kept = new Map<string, number>(),
    unavailable = new Map<string, number>();
  for (const { ids, set } of dishes) {
    const counts = rejected.includes(ids[0]!) ? unavailable : kept;
    for (const id of set ? [sets.get(ids[0]!)!] : ids) {
      const name = names.get(id)!;
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  }
  const list = (counts: Map<string, number>) =>
    Array.from(counts, ([name, quantity]) => ({ name, quantity }));
  await deleteDishes(
    tx,
    checkout.bill,
    rejected.map((id) => ({ id, started: false })),
    undefined,
  );
  await regroupBills(tx, [checkout.bill]);
  return {
    kept: list(kept),
    unavailable: list(unavailable),
    empty: rejected.length === portions.flat().length,
    meal: decimalToCents(await storedOrderTotal(tx, checkout.bill)),
  };
}

type DishCount = { name: string; quantity: number };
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
    await settleEmptyBill(tx, bill, payment.receivedAt!, false, log);
  }
  return held!;
}
