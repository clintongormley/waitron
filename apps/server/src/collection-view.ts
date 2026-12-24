import { addressLines } from "./venue-address.js";
import { and, eq, sql } from "drizzle-orm";
import {
  billPayments,
  collectionSchedule,
  readVenueSettings,
  workingOrderLines,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { readReceiptLanguage } from "@waitron/menu";
import {
  centsToDecimal,
  formatNameWithQuantity,
  joinCustomerPresentationText,
  resolveSnapshotText,
} from "@waitron/shared";

import { payByOf } from "./collection-key.js";
import { expiredOrder } from "./online-payment-result.js";
import { storedOrderTotal } from "./stored-order-lines.js";

interface Dish {
  name: string;
  choices: string[];
  quantity: number;
  cents: number;
}

/** What the guest sees of an order: no name or email, as its link can be passed on. Text is in the
 * venue's default content language when the line was written, the only one it keeps. */
export async function collectionOrderView<Payment>(
  tx: Transaction,
  orderId: string,
  { now, payment }: { now: Date; payment: Payment | null },
) {
  const [row] = await tx
    .select({
      number: workingOrders.orderNumber,
      status: workingOrders.status,
      beforeRestore: workingOrders.beforeRestore,
      trustedOpenedAt: workingOrders.trustedOpenedAt,
      readyAt: collectionSchedule.wantedAt,
      cancelledAt: collectionSchedule.cancelledAt,
      expired: sql<number>`${expiredOrder(tx, now)}`,
    })
    .from(collectionSchedule)
    .innerJoin(workingOrders, eq(workingOrders.id, collectionSchedule.orderId))
    .where(eq(workingOrders.id, orderId));
  const order = row!;
  const received = await tx
    .select({ applied: billPayments.applied })
    .from(billPayments)
    .where(and(eq(billPayments.workingOrderId, orderId), eq(billPayments.state, "received")));
  const payBy = payByOf(order);
  const state = order.cancelledAt
    ? "cancelled"
    : received.length
      ? "received"
      : order.status === "abandoned" && !(payBy && Date.parse(payBy) <= now.getTime())
        ? "cancelled"
        : order.expired || order.status === "abandoned"
          ? "expired"
          : "waiting_for_payment";
  const { doc } = await readVenueSettings(tx);
  return {
    version: 1,
    at: now.toISOString(),
    number: received.length ? order.number : null,
    state,
    readyAt: order.readyAt,
    dishes: await readDishes(tx, orderId),
    total: await storedOrderTotal(tx, orderId),
    paid: centsToDecimal(received.reduce((sum, { applied }) => sum + applied, 0)),
    payBy: state === "waiting_for_payment" ? payBy : null,
    cancelUntil: null,
    refunded: null,
    payment,
    venue: { name: doc.name, address: addressLines(doc).join(", ") || null },
  };
}

async function readDishes(tx: Transaction, orderId: string) {
  const lines = await tx
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, orderId))
    .orderBy(workingOrderLines.lineNo);
  const { locale } = await readReceiptLanguage(tx);
  const read = (line: (typeof lines)[number]): Dish => {
    const { id, descriptions, variantDescriptions, variantName, optionSnapshots, quantity } = line;
    const names = joinCustomerPresentationText(descriptions, variantDescriptions, variantName);
    const dish: Dish = {
      name: resolveSnapshotText(names, locale, locale),
      choices: (optionSnapshots ?? []).map((o) =>
        resolveSnapshotText(o.labelCustomerName ?? o.labelName, locale, locale),
      ),
      quantity: quantity / 1000,
      cents: line.lineTotal,
    };
    for (const part of lines) {
      if (part.parentLineId !== id && part.setMenuLineId !== id) continue;
      const { name, choices, cents, quantity } = read(part);
      dish.choices.push(formatNameWithQuantity(String(quantity), name), ...choices);
      dish.cents += cents;
    }
    return dish;
  };
  // Portions ordered together are stored apart.
  const dishes = new Map<string, Dish>();
  for (const line of lines) {
    if (line.parentLineId || line.setMenuLineId) continue;
    const dish = read(line);
    const key = JSON.stringify([dish.name, dish.choices]);
    const same = dishes.get(key);
    if (same) {
      same.quantity += dish.quantity;
      same.cents += dish.cents;
    } else dishes.set(key, dish);
  }
  return [...dishes.values()].map(({ cents, ...dish }) => ({
    ...dish,
    price: centsToDecimal(cents),
  }));
}
