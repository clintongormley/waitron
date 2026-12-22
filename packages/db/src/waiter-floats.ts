import { and, asc, count, eq, isNull, sql } from "drizzle-orm";
import {
  AppError,
  addDecimal,
  centsToDecimal,
  decimalToCents,
  rawCentsToDecimal,
  subtractDecimal,
} from "@waitron/shared";
import type { Transaction } from "./client.js";
import { appendDrawerEntry } from "./drawer-entries.js";
import "./errors.js";
import { billPayments, receivedBeforeTip } from "./schema/bill-payments.js";
import { drawerEntries } from "./schema/drawer-entries.js";
import { isReceiptPrinter, printers } from "./schema/printers.js";
import { waiterFloats } from "./schema/waiter-floats.js";

type FloatRow = typeof waiterFloats.$inferSelect;
type Actor = Pick<
  typeof drawerEntries.$inferInsert,
  "printerId" | "personId" | "nodeId" | "recordedAt"
> & { deviceId: string };
type Prepare = () => Promise<void>;

export async function openWaiterFloat(tx: Transaction, personId: string) {
  const [float] = await tx
    .select()
    .from(waiterFloats)
    .where(and(eq(waiterFloats.personId, personId), isNull(waiterFloats.settledAt)));
  return float;
}

export async function waiterFloatSummary(
  tx: Transaction,
  { id: floatId, firstCount }: Pick<FloatRow, "id" | "firstCount">,
) {
  const withdrawals = await tx
    .select({ amount: drawerEntries.amount, at: drawerEntries.recordedAt })
    .from(drawerEntries)
    .where(and(eq(drawerEntries.waiterFloatId, floatId), eq(drawerEntries.kind, "cash_out")))
    .orderBy(asc(drawerEntries.recordedAt), asc(drawerEntries.id));
  const [payments] = await tx
    .select({
      cash: sql<string>`cast(coalesce(sum(${receivedBeforeTip(sql`${billPayments}`)} + ${billPayments.tip}), 0) as text)`,
      total: count(),
    })
    .from(billPayments)
    .where(and(eq(billPayments.waiterFloatId, floatId), eq(billPayments.state, "received")));
  const additions = withdrawals.map(({ amount, at }) => ({ amount: centsToDecimal(-amount), at }));
  const taken = additions.reduce(
    (total, { amount }) => addDecimal(total, amount),
    centsToDecimal(0),
  );
  const guestCash = rawCentsToDecimal(payments!.cash);
  return {
    floatId,
    canAdd: firstCount === null,
    taken,
    guestCash,
    paymentCount: payments!.total,
    expected: addDecimal(taken, guestCash),
    additions,
  };
}

function changed(): never {
  throw new AppError("waiter_float.changed", {});
}

export async function withdrawWaiterFloat(
  tx: Transaction,
  actor: Actor,
  request: { floatId: string | null; submissionId: string; cents: number },
  prepare: Prepare,
) {
  const { floatId, submissionId, cents } = request;
  const [earlier] = await tx.select().from(drawerEntries).where(eq(drawerEntries.id, submissionId));
  if (earlier !== undefined) {
    if (
      earlier.kind !== "cash_out" ||
      earlier.waiterFloatId === null ||
      earlier.amount !== -cents ||
      earlier.personId !== actor.personId ||
      earlier.deviceId !== actor.deviceId ||
      earlier.printerId !== actor.printerId ||
      (floatId === null
        ? earlier.facts?.initialFloat !== true
        : earlier.waiterFloatId !== floatId || earlier.facts?.initialFloat === true)
    )
      throw new AppError("submission.id_reused", { submissionId });
    return { floatId: earlier.waiterFloatId };
  }
  const current = await openWaiterFloat(tx, actor.personId);
  if ((current?.id ?? null) !== floatId) changed();
  if (current !== undefined && current.firstCount !== null)
    throw new AppError("waiter_float.count_started", {});
  await prepare();
  const float =
    current ??
    (
      await tx
        .insert(waiterFloats)
        .values({ personId: actor.personId, openedAt: actor.recordedAt })
        .returning()
    )[0]!;
  await appendDrawerEntry(tx, {
    ...actor,
    id: submissionId,
    waiterFloatId: float.id,
    kind: "cash_out",
    amount: -cents,
    facts: { initialFloat: current === undefined },
  });
  return { floatId: float.id };
}

function countResult(float: FloatRow, expected: ReturnType<typeof centsToDecimal>) {
  const counted = centsToDecimal((float.recount ?? float.firstCount)!);
  return {
    counted,
    expected,
    difference: subtractDecimal(counted, expected),
    recounted: float.recount !== null,
  };
}

export async function settleWaiterFloat(
  tx: Transaction,
  actor: Actor,
  floatId: string,
  action:
    | { kind: "start"; replay: boolean }
    | { kind: "finish" }
    | { kind: "count" | "recount"; cents: number },
  prepare: Prepare,
) {
  const [float] = await tx
    .select()
    .from(waiterFloats)
    .where(and(eq(waiterFloats.id, floatId), eq(waiterFloats.personId, actor.personId)));
  if (float === undefined) changed();
  if (float.settledAt !== null) {
    if (action.kind !== "finish" || float.settlementDrawerId !== actor.printerId) changed();
    return countResult(float, centsToDecimal(float.expectedAtSettlement!));
  }
  if (float.firstCount !== null && float.settlementDrawerId !== actor.printerId) {
    const [drawer] = await tx
      .select({ name: printers.name })
      .from(printers)
      .where(and(eq(printers.id, float.settlementDrawerId!), isReceiptPrinter()));
    if (drawer === undefined) changed();
    throw new AppError("waiter_float.settle_at_original_drawer", { printer: drawer.name });
  }

  const target = eq(waiterFloats.id, floatId);
  if (action.kind === "start" && !action.replay) {
    await prepare();
    if (float.settlementDrawerId !== actor.printerId)
      await tx.update(waiterFloats).set({ settlementDrawerId: actor.printerId }).where(target);
  } else if (float.settlementDrawerId !== actor.printerId) changed();

  if (action.kind === "start" && float.firstCount === null) return { count: null };

  if (action.kind === "count" || action.kind === "recount") {
    const field = action.kind === "count" ? "firstCount" : "recount";
    if (action.kind === "recount" && float.firstCount === null) changed();
    if (float[field] === null) {
      await prepare();
      await tx
        .update(waiterFloats)
        .set({ [field]: action.cents })
        .where(target);
      float[field] = action.cents;
    } else if (float[field] !== action.cents) changed();
  }

  if (float.firstCount === null) changed();
  const summary = await waiterFloatSummary(tx, float);
  const count = countResult(float, summary.expected);
  if (action.kind !== "finish") return { count, summary };

  await prepare();
  await tx
    .update(waiterFloats)
    .set({
      settledAt: actor.recordedAt,
      expectedAtSettlement: decimalToCents(summary.expected),
    })
    .where(target);
  const returned = float.recount ?? float.firstCount;
  if (returned > 0)
    await appendDrawerEntry(tx, {
      ...actor,
      waiterFloatId: floatId,
      kind: "cash_in",
      amount: returned,
    });
  return count;
}
