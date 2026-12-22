import { randomUUID } from "node:crypto";
import { printAgents, readSettings, saveSettings, withTransaction } from "@waitron/db";
import { createPrinter, type JobOutcome } from "@waitron/printing";
import { expect } from "vitest";
import { claimInvoicePrintJobs, reportInvoicePrintJob } from "../invoice-print.js";
import { VENUE_PRINTERS } from "../venue-printers.js";
import type { BillVenue } from "./bill-venue.js";

type PrintingVenue = Pick<BillVenue, "db">;

/** A new receipt printer an agent prints on. */
export async function receiptPrinter(
  venue: PrintingVenue,
  hasCashDrawer = false,
): Promise<{ id: string; name: string }> {
  const name = `Bar ${randomUUID().slice(0, 6)}`;
  const { id } = await withTransaction(venue.db, (tx) =>
    createPrinter(tx, {
      name,
      transport: "network_tcp",
      host: `${randomUUID()}.test`,
      paperWidth: "80mm",
      hasCashDrawer,
    }),
  );
  return { id, name };
}

/** Saves the printers the venue's own documents print on. */
export function chooseVenuePrinters(
  venue: PrintingVenue,
  doc: { receiptPrinterId: string | null; invoicePrinterId: string | null },
): Promise<void> {
  return withTransaction(venue.db, async (tx) => {
    const { revision } = await readSettings(tx, VENUE_PRINTERS);
    await saveSettings(tx, VENUE_PRINTERS, { doc, expectedRevision: revision, personId: null });
  });
}

/** A new print agent's id. */
export async function addPrintAgent(venue: PrintingVenue): Promise<string> {
  const [agent] = await withTransaction(venue.db, (tx) =>
    tx
      .insert(printAgents)
      .values({ name: `Agent ${randomUUID()}`, tokenHash: "scrypt$fixture" })
      .returning({ id: printAgents.id }),
  );
  return agent!.id;
}

/** The agent takes the printer's due jobs. */
export function claimJobs(venue: PrintingVenue, agentId: string, printerId: string) {
  return withTransaction(venue.db, (tx) =>
    claimInvoicePrintJobs(tx, agentId, { visibleKeys: [], printerId }),
  );
}

/** The agent takes the printer's one due job and reports `outcomeOf` it; the job's id. */
export async function printNextJob(
  venue: PrintingVenue,
  agentId: string,
  printerId: string,
  outcomeOf: (jobId: string) => JobOutcome = () => ({ status: "done" }),
): Promise<string> {
  const jobs = await claimJobs(venue, agentId, printerId);
  expect(jobs).toHaveLength(1);
  const { id: jobId, invoiceClaim } = jobs[0]!;
  expect(
    await withTransaction(venue.db, (tx) =>
      reportInvoicePrintJob(tx, { agentId, jobId, invoiceClaim, outcome: outcomeOf(jobId) }),
    ),
  ).toBe(true);
  return jobId;
}
