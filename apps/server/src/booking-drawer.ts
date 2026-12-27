import { and, desc, eq, inArray } from "drizzle-orm";
import {
  appendDrawerEntry,
  drawerEntries,
  drawerOpens,
  readVenueClock,
  type Transaction,
} from "@waitron/db";
import { enqueuePrintJob } from "@waitron/printing";
import { businessDayAt, decimalToCents, type Decimal } from "@waitron/shared";
import { DRAWER_KICK } from "./receipt-print.js";

async function alreadyCounted(tx: Transaction, printerId: string, receivedOn: string) {
  const [last] = await tx
    .select({ at: drawerEntries.recordedAt })
    .from(drawerEntries)
    .where(
      and(
        eq(drawerEntries.printerId, printerId),
        inArray(drawerEntries.kind, ["count", "recount", "finish"]),
      ),
    )
    .orderBy(desc(drawerEntries.recordedAt))
    .limit(1);
  // A backdated payment has no time of day. A count covers that whole business day.
  return (
    last !== undefined && businessDayAt(await readVenueClock(tx), new Date(last.at)) >= receivedOn
  );
}

export async function recordBookingCash(
  tx: Transaction,
  cash: {
    printerId: string;
    nodeId: string;
    saleId: string;
    personId: string;
    amount: Decimal;
    receivedOn: string;
    today: string;
    recordedAt: string;
  },
) {
  const { printerId, personId, saleId } = cash;
  const today = cash.receivedOn === cash.today;
  if (!today && (await alreadyCounted(tx, printerId, cash.receivedOn))) return;
  await appendDrawerEntry(tx, {
    printerId,
    personId,
    nodeId: cash.nodeId,
    recordedAt: cash.recordedAt,
    kind: "cash_payment",
    amount: decimalToCents(cash.amount),
    advanceSaleId: saleId,
  });
  if (!today) return;
  await tx.insert(drawerOpens).values({ printerId, personId, saleId, reason: "cash_sale" });
  await enqueuePrintJob(tx, printerId, DRAWER_KICK, null, {
    kind: "drawer",
    id: saleId,
    whileSwitchedOff: true,
  });
}
