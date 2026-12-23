import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import {
  departments,
  printAgents,
  printers,
  printJobs,
  readSettings,
  saveSettings,
  withTransaction,
} from "@waitron/db";
import { createPrinter, type JobOutcome } from "@waitron/printing";
import { expect, onTestFinished } from "vitest";
import { saveDepartmentReceiptPrinter } from "../department-printers.js";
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

/** Two new receipt printers until the test ends: the venue's, and, unless `own` is false, one every
 * department chose. `printsOn` is the one a department's receipts use. */
export async function useDepartmentPrinters(venue: PrintingVenue, { own = true } = {}) {
  const ofVenue = await receiptPrinter(venue, true);
  const ofDepartment = await receiptPrinter(venue, true);
  const choose = async (venueId: string | null, departmentId: string | null) => {
    await chooseVenuePrinters(venue, { receiptPrinterId: venueId, invoicePrinterId: null });
    await withTransaction(venue.db, async (tx) => {
      for (const { id } of await tx.select({ id: departments.id }).from(departments))
        await saveDepartmentReceiptPrinter(tx, id, departmentId, null);
    });
  };
  await choose(ofVenue.id, own ? ofDepartment.id : null);
  onTestFinished(() => choose(null, null));
  const printsOn = own ? ofDepartment.id : ofVenue.id;
  return {
    printsOn,
    switched: (active: boolean) =>
      withTransaction(venue.db, (tx) =>
        tx.update(printers).set({ active }).where(eq(printers.id, printsOn)),
      ),
  };
}

export const drawerJobs = async (venue: PrintingVenue): Promise<number> =>
  venue.db.$count(printJobs, eq(printJobs.kind, "drawer"));
