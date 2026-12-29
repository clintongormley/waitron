import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { CORE_MIGRATIONS, printAgents, printJobs, withTransaction } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedVenue } from "@waitron/db/testing/seed.js";
import { claimPrintJobs, runAgentOnce } from "./runtime.js";
import { createPrinter } from "./printers.js";
import { enqueuePrintJob } from "./outbox.js";
import { FakeSink } from "@waitron/print-agent";

// `claimed_at` is compared as a string, so every aged stamp below is written in the one ISO-8601
// spelling the cutoff uses.
const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

async function setup(): Promise<void> {
  await seedVenue(suite.db, {
    name: "Bar",
    invoiceLocales: ["es-ES"],
  });
}

async function seedAgent(): Promise<string> {
  const [row] = await suite.db
    .insert(printAgents)
    .values({ name: "Kitchen", tokenHash: "scrypt$fixture" })
    .returning({ id: printAgents.id });
  return row!.id;
}

async function jobRow(jobId: string): Promise<{
  status: string;
  claimedAt: string | null;
  deliveredAt: string | null;
  attempts: number;
}> {
  const [row] = await suite.db
    .select({
      status: printJobs.status,
      claimedAt: printJobs.claimedAt,
      deliveredAt: printJobs.deliveredAt,
      attempts: printJobs.attempts,
    })
    .from(printJobs)
    .where(eq(printJobs.id, jobId));
  return row!;
}

async function seedPrinterAndJob(): Promise<string> {
  return withTransaction(suite.db, async (tx: Transaction) => {
    const printer = await createPrinter(tx, {
      name: "Kitchen",
      transport: "network_tcp",
      host: "10.0.0.9",
    });
    const { jobId } = await enqueuePrintJob(tx, printer.id, new Uint8Array([0x41]), null);
    return jobId;
  });
}

describe("print-job lease reclaim", () => {
  it("stamps claimed_at on claim, then RECLAIMS a stuck printing job once the lease has expired", async () => {
    await setup();
    const agentId = await seedAgent();
    const jobId = await seedPrinterAndJob();

    // The agent CLAIMS the job (queued → printing, claimed_at stamped) in its own committed transaction,
    // then "dies": it never reports, so the row is left committed in `printing`.
    const claimed = await withTransaction(suite.db, (tx: Transaction) =>
      claimPrintJobs(tx, agentId, { visibleKeys: [] }),
    );
    expect(claimed).toHaveLength(1);
    expect(claimed[0]!.id).toBe(jobId);
    const afterClaim = await jobRow(jobId);
    expect(afterClaim.status).toBe("printing");
    expect(afterClaim.claimedAt).not.toBeNull(); // the lease anchor was stamped

    // Simulate the lease elapsing: age the claim well past PRINT_JOB_LEASE_MS — a dropped claim.
    await suite.db
      .update(printJobs)
      .set({ claimedAt: new Date(Date.now() - 120_000).toISOString() })
      .where(eq(printJobs.id, jobId));

    // A SECOND run (a surviving agent's pull, or the same agent rebooted) re-selects the stuck job.
    const sink = new FakeSink();
    const result = await withTransaction(suite.db, (tx: Transaction) =>
      runAgentOnce({
        tx,
        agentId,
        visibleKeys: [],
        transport: sink,
      }),
    );
    expect(result).toEqual({ claimed: 1, delivered: 1, failed: 0 });
    expect(sink.written).toEqual([
      { printerId: claimed[0]!.printer_id, bytes: new Uint8Array([0x41]) },
    ]);

    const afterReclaim = await jobRow(jobId);
    expect(afterReclaim.status).toBe("done");
    expect(afterReclaim.deliveredAt).not.toBeNull();
  });

  it("RECLAIMS an anomalous printing job whose claimed_at is NULL (no live lease)", async () => {
    await setup();
    const agentId = await seedAgent();
    const jobId = await seedPrinterAndJob();

    // Force the row into the anomalous state the lease's own guarantee must cover: `printing` with NO
    // `claimed_at`. The claim UPDATE stamps `status='printing'` and `claimed_at` atomically and is
    // the only writer of `status='printing'`, so this cannot arise today — but a `printing` row with no
    // lease timestamp is, by definition, not a live claim, so the pull must treat it as stuck and reclaim
    // it immediately rather than strand it forever (`claimed_at < …` is UNKNOWN for NULL).
    await suite.db
      .update(printJobs)
      .set({ status: "printing", claimedAt: null })
      .where(eq(printJobs.id, jobId));
    const beforeReclaim = await jobRow(jobId);
    expect(beforeReclaim.status).toBe("printing");
    expect(beforeReclaim.claimedAt).toBeNull();
    const [printerRow] = await suite.db
      .select({ printerId: printJobs.printerId })
      .from(printJobs)
      .where(eq(printJobs.id, jobId));
    const printerId = printerRow!.printerId;

    const sink = new FakeSink();
    const result = await withTransaction(suite.db, (tx: Transaction) =>
      runAgentOnce({
        tx,
        agentId,
        visibleKeys: [],
        transport: sink,
      }),
    );
    expect(result).toEqual({ claimed: 1, delivered: 1, failed: 0 });
    expect(sink.written).toEqual([{ printerId, bytes: new Uint8Array([0x41]) }]);

    const afterReclaim = await jobRow(jobId);
    expect(afterReclaim.status).toBe("done");
    expect(afterReclaim.deliveredAt).not.toBeNull();
  });

  it("does NOT steal a live claim: a freshly-claimed printing job (lease not expired) is not re-selected", async () => {
    await setup();
    const agentId = await seedAgent();
    const jobId = await seedPrinterAndJob();

    const claimed = await withTransaction(suite.db, (tx: Transaction) =>
      claimPrintJobs(tx, agentId, { visibleKeys: [] }),
    );
    expect(claimed).toHaveLength(1);
    const firstClaimedAt = (await jobRow(jobId)).claimedAt;
    expect(firstClaimedAt).not.toBeNull();

    const second = await withTransaction(suite.db, (tx: Transaction) =>
      claimPrintJobs(tx, agentId, { visibleKeys: [] }),
    );
    expect(second).toEqual([]);

    const row = await jobRow(jobId);
    expect(row.status).toBe("printing");
    expect(row.claimedAt).toBe(firstClaimedAt);
  });
});

const HALFWAY = "print_job.stopped_answering";
const NO_CONNECTION = "print_job.could_not_connect";
const NUMBERED = {
  version: 1,
  builder: "collection_ticket",
  input: { orderNumber: 7, language: "en" },
};
const TICKET = { version: 1, builder: "kitchen_ticket" };
const MARK = { mayHavePrinted: true };

describe("the mark a print that may have left paper carries", () => {
  it.each([
    ["an original on its first try", "queued", null, false, null, null],
    ["an original whose agent went silent", "printing", null, false, null, MARK],
    ["an original stopped halfway", "failed", HALFWAY, false, null, MARK],
    ["an original failed for no known reason", "failed", null, false, null, MARK],
    ["an original that never connected", "failed", NO_CONNECTION, false, null, null],
    ["an original refused", "failed", "print_job.connection_refused", false, null, null],
    ["an original already marked", "failed", NO_CONNECTION, false, MARK, MARK],
    [
      "an original with its order number",
      "failed",
      HALFWAY,
      false,
      NUMBERED,
      { ...NUMBERED, ...MARK },
    ],
    ["a copy stopped halfway", "failed", HALFWAY, true, null, null],
    ["another printout stopped halfway", "failed", HALFWAY, null, NUMBERED, NUMBERED],
    ["a kitchen ticket on its first try", "queued", null, null, TICKET, TICKET],
    [
      "a kitchen ticket whose agent went silent",
      "printing",
      null,
      null,
      TICKET,
      { ...TICKET, ...MARK },
    ],
    [
      "a kitchen ticket that never connected",
      "failed",
      NO_CONNECTION,
      null,
      TICKET,
      { ...TICKET, ...MARK },
    ],
  ] as const)("%s", async (_name, status, failure, receiptCopy, before, after) => {
    await setup();
    const agentId = await seedAgent();
    const jobId = await seedPrinterAndJob();
    const past = new Date(Date.now() - 120_000).toISOString();
    await suite.db
      .update(printJobs)
      .set({
        status,
        receiptCopy,
        reprintDocument: before,
        claimedAt: status === "queued" ? null : past,
        lastDeliveryFailure: failure,
        lastDeliveryFailureAt: failure && past,
      })
      .where(eq(printJobs.id, jobId));

    const claimed = await withTransaction(suite.db, (tx) =>
      claimPrintJobs(tx, agentId, { visibleKeys: [] }),
    );

    expect(claimed.map(({ id }) => id)).toEqual([jobId]);
    const [row] = await suite.db
      .select({ document: printJobs.reprintDocument })
      .from(printJobs)
      .where(eq(printJobs.id, jobId));
    expect(row!.document).toEqual(after);
  });
});
