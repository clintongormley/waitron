import { eq } from "drizzle-orm";
import type { KeyRing } from "@waitron/credentials";
import { collectionSchedule, workingOrders, type Transaction } from "@waitron/db";

import { isUnansweredCopy } from "./copied-bill-mark.js";
import { orderingSecret, signPass, verifiedPassBody } from "./guest-visit.js";
import { ONLINE_PAYMENT_HOLD_MS } from "./online-payment-result.js";

const lifetime = 24 * 60 * 60 * 1000;

export async function createOrderKey(tx: Transaction, ring: KeyRing, workingOrderId: string) {
  const body = Buffer.from(workingOrderId.replaceAll("-", ""), "hex").toString("base64url");
  return signPass(tx, await orderingSecret(tx, ring), "order-key", body);
}

export async function verifyOrderKey(
  tx: Transaction,
  ring: KeyRing,
  key: string,
  now: number,
): Promise<
  | { workingOrderId: string; receiptEmail: string; payBy: string | null }
  | { status: 401; error: "pass.invalid" }
  | { status: 410; error: "order.closed" }
> {
  const order = await authenticateOrderKey(tx, ring, key, now);
  if ("error" in order) return order;
  if (order.expired) return { status: 410, error: "order.closed" };
  const { workingOrderId, receiptEmail, payBy } = order;
  return { workingOrderId, receiptEmail, payBy };
}

export async function authenticateOrderKey(
  tx: Transaction,
  ring: KeyRing,
  key: string,
  now: number,
) {
  const invalid = { status: 401, error: "pass.invalid" } as const;
  const body = await verifiedPassBody(tx, ring, "order-key", key);
  if (!body) return invalid;
  const workingOrderId = Buffer.from(body, "base64url")
    .toString("hex")
    .replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-");
  const [order] = await tx
    .select({
      receiptEmail: collectionSchedule.email,
      wantedAt: collectionSchedule.wantedAt,
      trustedOpenedAt: workingOrders.trustedOpenedAt,
      beforeRestore: workingOrders.beforeRestore,
      status: workingOrders.status,
    })
    .from(collectionSchedule)
    .innerJoin(workingOrders, eq(workingOrders.id, collectionSchedule.orderId))
    .where(eq(workingOrders.id, workingOrderId));
  if (!order) return invalid;
  return {
    workingOrderId,
    receiptEmail: order.receiptEmail,
    payBy: payByOf(order),
    expired: now >= Date.parse(order.wantedAt) + lifetime,
    copied: isUnansweredCopy(order),
  };
}

export function payByOf(
  order: Pick<typeof workingOrders.$inferSelect, "trustedOpenedAt" | "beforeRestore" | "status">,
) {
  return isUnansweredCopy(order) ? null : paymentDeadline(order.trustedOpenedAt);
}

export function paymentDeadline(opened: string | null) {
  return opened === null
    ? null
    : new Date(Date.parse(opened) + ONLINE_PAYMENT_HOLD_MS).toISOString();
}
