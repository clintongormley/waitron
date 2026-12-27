import { and, eq, inArray } from "drizzle-orm";
import { DRAWER_QUEUE_WAIT_MS, PRINT_JOB_LEASE_MS } from "@waitron/printing";
import {
  drawerEntries,
  isReceiptPrinter,
  printers,
  printJobs,
  type Transaction,
} from "@waitron/db";

export async function refundDrawers(tx: Transaction, ids: string[], now: number) {
  if (!ids.length) return undefined;
  const rows = await tx
    .select({
      id: drawerEntries.refundId,
      name: printers.name,
      state: printJobs.status,
      created: printJobs.createdAt,
      claimed: printJobs.claimedAt,
      error: printJobs.lastError,
    })
    .from(drawerEntries)
    .innerJoin(printers, and(eq(printers.id, drawerEntries.printerId), isReceiptPrinter()))
    .leftJoin(
      printJobs,
      and(eq(printJobs.id, drawerEntries.refundId), eq(printJobs.kind, "drawer")),
    )
    .where(inArray(drawerEntries.refundId, ids));
  function opening(job: (typeof rows)[number]): "waiting" | "failed" | "done" | "unknown" {
    if (job.state === "queued") {
      const age = now - Date.parse(job.created!);
      return age >= DRAWER_QUEUE_WAIT_MS || age < -DRAWER_QUEUE_WAIT_MS ? "failed" : "waiting";
    }
    if (job.state === "printing") {
      if (!job.claimed) return "unknown";
      const age = now - Date.parse(job.claimed);
      return age >= PRINT_JOB_LEASE_MS || age < -PRINT_JOB_LEASE_MS ? "unknown" : "waiting";
    }
    if (job.state === "failed" && job.error === "print_job.drawer_outcome_unknown")
      return "unknown";
    return job.state === "skipped" ? "unknown" : (job.state ?? "unknown");
  }
  return new Map(rows.map((row) => [row.id, { name: row.name, opening: opening(row) }]));
}
