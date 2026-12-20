import { adjustments, workingOrders, type Database } from "@waitron/db";
import { jsonFile, type PersonalDataPart, type WaitronModule } from "@waitron/module";
import { payments } from "@waitron/payments";
import { paymentRefunds } from "@waitron/payments/src/schema/payment-refunds.js";
import { centsToDecimal } from "@waitron/shared";
import { and, eq, or } from "drizzle-orm";
import { byTime, readHistory } from "./personal-data-service-actions.js";

const PAYMENT_FILE = "payment-actions.json";
const CREDIT_FILE = "adjustment-credits.json";

async function paymentActions(db: Database, personId: string) {
  const rows = await readHistory(db, payments, (range) =>
    db
      .select({
        id: payments.id,
        order: workingOrders.orderNumber,
        requestedBy: payments.requestedBy,
        requestedAmount: payments.requestedAmount,
        createdAt: payments.createdAt,
        resolvedBy: payments.resolvedBy,
        resolvedAt: payments.resolvedAt,
        outcome: payments.resolutionOutcome,
        amount: payments.amount,
      })
      .from(payments)
      .innerJoin(workingOrders, eq(workingOrders.id, payments.workingOrderId))
      .where(and(range, or(eq(payments.requestedBy, personId), eq(payments.resolvedBy, personId))))
      .all(),
  );
  const refunds = await readHistory(db, paymentRefunds, (range) =>
    db
      .select({
        id: paymentRefunds.id,
        order: workingOrders.orderNumber,
        amount: paymentRefunds.amount,
        at: paymentRefunds.createdAt,
        state: paymentRefunds.state,
      })
      .from(paymentRefunds)
      .innerJoin(payments, eq(payments.id, paymentRefunds.paymentId))
      .innerJoin(workingOrders, eq(workingOrders.id, payments.workingOrderId))
      .where(and(range, eq(paymentRefunds.authorizedBy, personId)))
      .all(),
  );
  if (!rows.length && !refunds.length) return [];
  return [
    jsonFile(PAYMENT_FILE, {
      requests: rows
        .filter((row) => row.requestedBy === personId)
        .map((row) => ({
          id: row.id,
          order: row.order,
          amount: row.requestedAmount ?? row.amount,
          at: row.createdAt,
        }))
        .sort(byTime)
        .map(({ order, amount, at }) => ({ order, amount: centsToDecimal(amount), at })),
      resolutions: rows
        .filter((row) => row.resolvedBy === personId)
        .map((row) => ({
          id: row.id,
          order: row.order,
          amount: row.amount,
          at: row.resolvedAt,
          outcome: row.outcome,
        }))
        .sort(byTime)
        .map(({ order, amount, at, outcome }) => ({
          order,
          amount: centsToDecimal(amount),
          at,
          outcome,
        })),
      refunds: refunds
        .sort(byTime)
        .map(({ order, amount, at, state }) => ({
          order,
          amount: centsToDecimal(amount),
          at,
          state,
        })),
    }),
  ];
}

async function adjustmentCredits(db: Database, personId: string) {
  const credits = await readHistory(db, adjustments, (range) =>
    db
      .select({
        id: adjustments.id,
        order: workingOrders.orderNumber,
        at: adjustments.createdAt,
        listValue: adjustments.nominalValue,
        takenOff: adjustments.reduction,
      })
      .from(adjustments)
      .innerJoin(workingOrders, eq(workingOrders.id, adjustments.workingOrderId))
      .where(and(range, eq(adjustments.creditedTo, personId)))
      .all(),
  );
  if (!credits.length) return [];
  return [
    jsonFile(CREDIT_FILE, {
      entries: credits.sort(byTime).map(({ order, at, listValue, takenOff }) => ({
        order,
        at,
        listValue: centsToDecimal(listValue),
        takenOff: centsToDecimal(takenOff),
      })),
    }),
  ];
}

export function orderActionsPersonalData(
  modules: readonly WaitronModule[],
  db: Database,
): PersonalDataPart[] {
  const parts: PersonalDataPart[] = [];
  if (modules.some((m) => m.name === "payments")) {
    parts.push({
      owner: "server",
      part: {
        files: [PAYMENT_FILE],
        prepare:
          async (_tx, { personId }) =>
          () =>
            paymentActions(db, personId),
      },
    });
  }
  if (modules.some((m) => m.name === "adjustments")) {
    parts.push({
      owner: "server",
      part: {
        files: [CREDIT_FILE],
        prepare:
          async (_tx, { personId }) =>
          () =>
            adjustmentCredits(db, personId),
      },
    });
  }
  return parts;
}
