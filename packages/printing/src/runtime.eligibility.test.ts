import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { CORE_MIGRATIONS, printAgents, printJobs, withTransaction } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedVenue } from "@waitron/db/testing/seed.js";
import { esc } from "./escpos.js";
import { claimPrintJobs, reportPrintJob } from "./runtime.js";
import { createPrinter } from "./printers.js";
import { endMovedPrintJob, enqueuePrintJob } from "./outbox.js";

const SETTING = { paperWidth: "58mm", resolution: "180dpi" } as const;

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

async function setup(): Promise<void> {
  await seedVenue(suite.db, {
    name: "Bar",
    invoiceLocales: ["es-ES"],
  });
}

async function seedAgent(name: string): Promise<string> {
  const [row] = await suite.db
    .insert(printAgents)
    .values({ name, tokenHash: "scrypt$fixture" })
    .returning({ id: printAgents.id });
  return row!.id;
}

describe("claim eligibility — derived from transport and visible keys", () => {
  it("a printer-specific pull leaves another visible printer's job queued", async () => {
    await setup();
    const agentId = await seedAgent("Demo printer");
    await withTransaction(suite.db, async (tx: Transaction) => {
      const selected = await createPrinter(tx, {
        name: "Selected",
        transport: "usb",
        localKey: "DEMO-SELECTED",
      });
      const other = await createPrinter(tx, {
        name: "Other",
        transport: "usb",
        localKey: "DEMO-OTHER",
      });
      const selectedJob = await enqueuePrintJob(
        tx,
        selected.id,
        esc(SETTING).line("one").bytes(),
        null,
      );
      const otherJob = await enqueuePrintJob(tx, other.id, esc(SETTING).line("two").bytes(), null);

      const claimed = await claimPrintJobs(tx, agentId, {
        visibleKeys: ["DEMO-SELECTED", "DEMO-OTHER"],
        printerId: selected.id,
      });

      expect(claimed.map((job) => job.id)).toEqual([selectedJob.jobId]);
      const [untouched] = await tx
        .select({ status: printJobs.status })
        .from(printJobs)
        .where(eq(printJobs.id, otherJob.jobId));
      expect(untouched?.status).toBe("queued");
    });
  });

  it("claims a network_tcp job for any agent in the venue", async () => {
    await setup();
    // An agent that registered nothing: a network printer's job is any agent's to claim.
    const otherAgentId = await seedAgent("Other");
    await withTransaction(suite.db, async (tx: Transaction) => {
      const p = await createPrinter(tx, {
        name: "IP",
        transport: "network_tcp",
        host: "10.0.0.5",
      });
      await enqueuePrintJob(tx, p.id, esc(SETTING).line("x").bytes(), null);
      const office = await insertA4Printer(tx);
      await tx.insert(printJobs).values({ printerId: office, payload: new Uint8Array([1]) });
      const claimed = await claimPrintJobs(tx, otherAgentId, { visibleKeys: [] });
      expect(claimed).toHaveLength(1);
      expect(claimed[0]).toMatchObject({
        transport: "network_tcp",
        host: "10.0.0.5",
        local_key: null,
      });
      expect(await claimPrintJobs(tx, otherAgentId, { visibleKeys: [] })).toEqual([]);
    });
  });

  it("claims a usb job only for an agent that reports its serial", async () => {
    await setup();
    const agentId = await seedAgent("Kitchen");
    await withTransaction(suite.db, async (tx: Transaction) => {
      const p = await createPrinter(tx, { name: "USB", transport: "usb", localKey: "SN-9" });
      const { jobId } = await enqueuePrintJob(tx, p.id, esc(SETTING).line("x").bytes(), null);
      // An agent that does NOT see SN-9 must claim it 0 times AND leave it `queued` for another box
      // that CAN see the device.
      expect(await claimPrintJobs(tx, agentId, { visibleKeys: [] })).toHaveLength(0);
      const [afterMiss] = await tx
        .select({ status: printJobs.status })
        .from(printJobs)
        .where(eq(printJobs.id, jobId));
      expect(afterMiss!.status).toBe("queued");
      const claimed = await claimPrintJobs(tx, agentId, {
        visibleKeys: ["SN-9"],
      });
      expect(claimed).toHaveLength(1);
      expect(claimed[0]).toMatchObject({ transport: "usb", local_key: "SN-9", host: null });
    });
  });

  it("claims a bluetooth job by its visible key too (usb/bluetooth share the branch)", async () => {
    await setup();
    const agentId = await seedAgent("Kitchen");
    await withTransaction(suite.db, async (tx: Transaction) => {
      const p = await createPrinter(tx, {
        name: "BT",
        transport: "bluetooth",
        localKey: "AA:BB:CC",
      });
      await enqueuePrintJob(tx, p.id, esc(SETTING).line("x").bytes(), null);
      expect(await claimPrintJobs(tx, agentId, { visibleKeys: [] })).toHaveLength(0);
      const claimed = await claimPrintJobs(tx, agentId, {
        visibleKeys: ["AA:BB:CC"],
      });
      expect(claimed).toHaveLength(1);
      expect(claimed[0]).toMatchObject({ transport: "bluetooth", local_key: "AA:BB:CC" });
    });
  });

  it("stamps claimed_by and lets only the claimer report", async () => {
    await setup();
    const agentId = await seedAgent("Kitchen");
    const otherAgentId = await seedAgent("Other");
    await withTransaction(suite.db, async (tx: Transaction) => {
      const p = await createPrinter(tx, {
        name: "IP",
        transport: "network_tcp",
        host: "10.0.0.5",
      });
      const { jobId } = await enqueuePrintJob(tx, p.id, esc(SETTING).line("x").bytes(), null);
      await claimPrintJobs(tx, agentId, { visibleKeys: [] });
      expect(
        (
          await reportPrintJob(tx, {
            agentId: otherAgentId,
            jobId,
            outcome: { status: "done" },
          })
        ).updated,
      ).toBe(false);
      expect(
        (await reportPrintJob(tx, { agentId, jobId, outcome: { status: "done" } })).updated,
      ).toBe(true);
    });
  });

  it("never hands out a moved job when its printer is back", async () => {
    await setup();
    const agentId = await seedAgent("Bar");
    await withTransaction(suite.db, async (tx: Transaction) => {
      const p = await createPrinter(tx, { name: "USB", transport: "usb", localKey: "SER-BACK" });
      const moved = await enqueuePrintJob(tx, p.id, esc(SETTING).line("moved").bytes(), null);
      const waiting = await enqueuePrintJob(tx, p.id, esc(SETTING).line("waiting").bytes(), null);
      expect(await endMovedPrintJob(tx, moved.jobId)).toBe(true);

      // The agent sees the printer again and collects until nothing is left.
      const handedOut: string[] = [];
      for (let pass = 0; pass < 10; pass++) {
        const batch = await claimPrintJobs(tx, agentId, { visibleKeys: ["SER-BACK"] });
        if (batch.length === 0) break;
        for (const job of batch) {
          handedOut.push(job.id);
          await reportPrintJob(tx, { agentId, jobId: job.id, outcome: { status: "done" } });
        }
      }

      expect(handedOut).toEqual([waiting.jobId]);
    });
  });
});
