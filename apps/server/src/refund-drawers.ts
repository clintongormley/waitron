import { and, eq, type GetColumnData, inArray } from "drizzle-orm";
import { DRAWER_QUEUE_WAIT_MS, PRINT_JOB_LEASE_MS } from "@waitron/printing";
import {
  advancePlaces,
  drawerEntries,
  isReceiptPrinter,
  printers,
  printJobs,
  type Transaction,
} from "@waitron/db";

export async function refundDrawers(tx: Transaction, ids: string[], now: number) {
  if (!ids.length) return undefined;
  const rows = await drawerRows(tx, "cash_refund", ids);
  return new Map(rows.map((row) => [row.id, { name: row.name, opening: opening(row, now) }]));
}

/** The drawer each cash payment went in. Only the Dashboard's opening takes the payment's own id, so
 * a till's cash says nothing about opening it. */
export async function paymentDrawers(tx: Transaction, ids: string[], now: number) {
  const rows = await drawerRows(tx, "cash_payment", ids);
  return new Map(
    rows.map((row) => [
      row.id,
      { name: row.name, ...(row.state && { opening: opening(row, now) }) },
    ]),
  );
}

function drawerRows(tx: Transaction, kind: "cash_refund" | "cash_payment", ids: string[]) {
  const id = kind === "cash_refund" ? drawerEntries.refundId : drawerEntries.billPaymentId;
  return tx
    .select({ id, name: printers.name, ...jobFields })
    .from(drawerEntries)
    .innerJoin(printers, and(eq(printers.id, drawerEntries.printerId), isReceiptPrinter()))
    .leftJoin(printJobs, and(eq(printJobs.id, id), eq(printJobs.kind, "drawer")))
    .where(and(inArray(id, ids), eq(drawerEntries.kind, kind)));
}

const jobFields = {
  state: printJobs.status,
  created: printJobs.createdAt,
  claimed: printJobs.claimedAt,
  error: printJobs.lastError,
};
type Job = { [K in keyof typeof jobFields]: GetColumnData<(typeof jobFields)[K]> | null };

function opening(job: Job, now: number): "waiting" | "failed" | "done" | "unknown" {
  if (job.state === "queued") {
    const age = now - Date.parse(job.created!);
    return age >= DRAWER_QUEUE_WAIT_MS || age < -DRAWER_QUEUE_WAIT_MS ? "failed" : "waiting";
  }
  if (job.state === "printing") {
    if (!job.claimed) return "unknown";
    const age = now - Date.parse(job.claimed);
    return age >= PRINT_JOB_LEASE_MS || age < -PRINT_JOB_LEASE_MS ? "unknown" : "waiting";
  }
  if (job.state === "failed" && job.error === "print_job.drawer_outcome_unknown") return "unknown";
  return job.state === "skipped" ? "unknown" : (job.state ?? "unknown");
}

export async function advancePlacesOf(tx: Transaction, ids: readonly string[], now: number) {
  const rows = await tx
    .select({
      saleId: advancePlaces.advanceSaleId,
      id: advancePlaces.printerId,
      note: advancePlaces.note,
      name: printers.name,
      ...jobFields,
    })
    .from(advancePlaces)
    .leftJoin(printers, and(eq(printers.id, advancePlaces.printerId), isReceiptPrinter()))
    .leftJoin(
      printJobs,
      and(eq(printJobs.id, advancePlaces.advanceSaleId), eq(printJobs.kind, "drawer")),
    )
    .where(inArray(advancePlaces.advanceSaleId, [...ids]));
  return new Map(
    rows.map(
      (row) =>
        [
          row.saleId,
          {
            place:
              row.id === null
                ? "outside_waitron"
                : { id: row.id, name: row.name!, opening: opening(row, now) },
            ...(row.note && { note: row.note }),
          },
        ] as const,
    ),
  );
}
