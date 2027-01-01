import { runAgentOnce } from "./testing/run-agent-once.js";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { CORE_MIGRATIONS, printAgents, printJobs, withTransaction } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedVenue } from "@waitron/db/testing/seed.js";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { esc } from "./escpos.js";
import {
  claimPrintJobs,
  MAX_DELIVERY_ATTEMPTS,
  PRINT_JOB_LEASE_MS,
  renewPrintJob,
  reportPrintJob,
} from "./runtime.js";
import { createPrinter } from "./printers.js";
import { enqueueA4PrintJob, enqueuePrintJob } from "./outbox.js";
import { FakeSink } from "@waitron/print-agent";
import type { PrinterTarget, Transport } from "@waitron/print-agent";

const SETTING = { paperWidth: "58mm", resolution: "180dpi" } as const;

// Every case below runs its transactions one after another, so none of them observes two agents
// contending; that property is runtime.race.test.ts's.
const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

async function seedFixtureVenue(name: string): Promise<void> {
  await seedVenue(suite.db, {
    name,
    invoiceLocales: ["es-ES"],
  });
}

async function setup(): Promise<void> {
  await seedFixtureVenue("Bar");
}

async function seedAgent(name = "Kitchen agent"): Promise<string> {
  const [row] = await suite.db
    .insert(printAgents)
    .values({ name, tokenHash: "scrypt$fixture" })
    .returning({ id: printAgents.id });
  return row!.id;
}

async function seedPrinter(tx: Transaction): Promise<string> {
  const { id } = await createPrinter(tx, {
    name: "Kitchen",
    transport: "network_tcp",
    host: "10.0.0.9",
    port: 9100,
  });
  return id;
}

async function jobRow(
  tx: Transaction,
  jobId: string,
): Promise<{
  status: string;
  attempts: number;
  lastError: string | null;
  deliveredAt: string | null;
}> {
  const [row] = await tx
    .select({
      status: printJobs.status,
      attempts: printJobs.attempts,
      lastError: printJobs.lastError,
      deliveredAt: printJobs.deliveredAt,
    })
    .from(printJobs)
    .where(eq(printJobs.id, jobId));
  return row!;
}

/** A sink that FAILS for one nominated printer and records the rest — the down-printer double. */
class FlakySink implements Transport {
  readonly written: { printerId: string; bytes: Uint8Array }[] = [];
  constructor(private readonly downPrinterId: string) {}
  send(printer: PrinterTarget, bytes: Uint8Array): Promise<void> {
    if (printer.id === this.downPrinterId) return Promise.reject(new Error("printer offline"));
    this.written.push({ printerId: printer.id, bytes });
    return Promise.resolve();
  }
}

it("leaves an office test page printing when its agent reports through the thermal route", async () => {
  await setup();
  const agentId = await seedAgent();
  await withTransaction(suite.db, async (tx) => {
    const office = await insertA4Printer(tx);
    const at = new Date().toISOString();
    const { jobId } = await enqueueA4PrintJob(tx, office, null, at);
    await tx
      .update(printJobs)
      .set({ status: "printing", claimedBy: agentId, claimedAt: at })
      .where(eq(printJobs.id, jobId));
    const result = await reportPrintJob(tx, { agentId, jobId, outcome: { status: "done" } });
    expect(result.updated).toBe(false);
    expect(await jobRow(tx, jobId)).toMatchObject({ status: "printing", deliveredAt: null });
  });
});

describe("runAgentOnce (pull → push → report)", () => {
  it("pulls a queued job, pushes the exact bytes, and reports done", async () => {
    await setup();
    const agentId = await seedAgent();
    await withTransaction(suite.db, async (tx) => {
      const printerId = await seedPrinter(tx);
      const { jobId } = await enqueuePrintJob(
        tx,
        printerId,
        esc(SETTING).line("Table 4").cut().bytes(),
        null,
      );

      const sink = new FakeSink();
      const result = await runAgentOnce({
        tx,
        agentId,
        visibleKeys: [],
        transport: sink,
      });

      expect(sink.written).toEqual([
        { printerId, bytes: esc(SETTING).line("Table 4").cut().bytes() },
      ]);
      expect(result).toEqual({ claimed: 1, delivered: 1, failed: 0 });
      const row = await jobRow(tx, jobId);
      expect(row.status).toBe("done");
      expect(row.deliveredAt).not.toBeNull();
    });
  });

  it("isolates a down printer: it fails that job (attempts++) without blocking another printer's job", async () => {
    await setup();
    const agentId = await seedAgent();
    await withTransaction(suite.db, async (tx) => {
      const down = await createPrinter(tx, {
        name: "Down",
        transport: "network_tcp",
        host: "10.0.0.1",
      });
      const up = await createPrinter(tx, {
        name: "Up",
        transport: "network_tcp",
        host: "10.0.0.2",
      });
      const { jobId: downJob } = await enqueuePrintJob(tx, down.id, new Uint8Array([1]), null);
      const { jobId: upJob } = await enqueuePrintJob(tx, up.id, new Uint8Array([2]), null);

      const sink = new FlakySink(down.id);
      const runs = [];
      for (let pull = 0; pull < 2; pull += 1) {
        runs.push(
          await runAgentOnce({
            tx,
            agentId,
            visibleKeys: [],
            transport: sink,
          }),
        );
      }
      expect(runs).toEqual([
        { claimed: 1, delivered: 0, failed: 1 },
        { claimed: 1, delivered: 1, failed: 0 },
      ]);
      const result = runs.reduce(
        (sum, run) => ({
          claimed: sum.claimed + run.claimed,
          delivered: sum.delivered + run.delivered,
          failed: sum.failed + run.failed,
        }),
        { claimed: 0, delivered: 0, failed: 0 },
      );

      expect(result).toEqual({ claimed: 2, delivered: 1, failed: 1 });
      expect(sink.written).toEqual([{ printerId: up.id, bytes: new Uint8Array([2]) }]);
      expect((await jobRow(tx, upJob)).status).toBe("done");
      const failed = await jobRow(tx, downJob);
      expect(failed.status).toBe("failed");
      expect(failed.attempts).toBe(1);
      expect(failed.lastError).toBe("print_job.delivery_failed");
      expect(failed.deliveredAt).toBeNull();
    });
  });

  it("records the catch-all when the transport rejects with a non-Error value", async () => {
    await setup();
    const agentId = await seedAgent();
    await withTransaction(suite.db, async (tx) => {
      const printerId = await seedPrinter(tx);
      const { jobId } = await enqueuePrintJob(tx, printerId, new Uint8Array([1]), null);
      const rejecting: Transport = { send: () => Promise.reject("drawer jammed") };
      const result = await runAgentOnce({
        tx,
        agentId,
        visibleKeys: [],
        transport: rejecting,
      });
      expect(result).toEqual({ claimed: 1, delivered: 0, failed: 1 });
      const row = await jobRow(tx, jobId);
      expect(row.status).toBe("failed");
      expect(row.lastError).toBe("print_job.delivery_failed");
    });
  });

  it("does not record a sent job as failed when its done report is refused; the refusal propagates", async () => {
    await setup();
    const agentId = await seedAgent();
    await suite.db.run(sql`create trigger refuse_done before update on print_jobs
      when new.status = 'done' begin select raise(abort, 'done report refused'); end`);
    try {
      await withTransaction(suite.db, async (tx) => {
        const printerId = await seedPrinter(tx);
        const { jobId } = await enqueuePrintJob(tx, printerId, new Uint8Array([7]), null);

        const sink = new FakeSink();
        await expect(
          runAgentOnce({
            tx,
            agentId,
            visibleKeys: [],
            transport: sink,
          }),
        ).rejects.toThrow("done report refused");

        expect(sink.written).toEqual([{ printerId, bytes: new Uint8Array([7]) }]);
        const row = await jobRow(tx, jobId);
        expect(row).toEqual({
          status: "printing",
          attempts: 0,
          lastError: null,
          deliveredAt: null,
        });
      });
    } finally {
      await suite.db.run(sql`drop trigger refuse_done`);
    }
  });

  it("delivers a failed job on a later run once its retry is due", async () => {
    await setup();
    const agentId = await seedAgent();
    vi.useFakeTimers({ toFake: ["Date"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    await withTransaction(suite.db, async (tx) => {
      const printerId = await seedPrinter(tx);
      const { jobId } = await enqueuePrintJob(tx, printerId, new Uint8Array([7]), null);

      await runAgentOnce({
        tx,
        agentId,
        visibleKeys: [],
        transport: new FlakySink(printerId),
      });
      expect(await jobRow(tx, jobId).then((r) => r.status)).toBe("failed");
      expect(await jobRow(tx, jobId).then((r) => r.attempts)).toBe(1);

      vi.setSystemTime(Date.now() + 5_000);
      const sink = new FakeSink();
      const result = await runAgentOnce({
        tx,
        agentId,
        visibleKeys: [],
        transport: sink,
      });
      expect(result).toEqual({ claimed: 1, delivered: 1, failed: 0 });
      expect(sink.written).toEqual([{ printerId, bytes: new Uint8Array([7]) }]);
      expect((await jobRow(tx, jobId)).status).toBe("done");
    });
  });

  it("only renews the current agent's live document and never a drawer", async () => {
    await setup();
    const agent = await seedAgent();
    const other = await seedAgent("Other");
    await withTransaction(suite.db, async (tx) => {
      const printer = await seedPrinter(tx);
      const { jobId } = await enqueuePrintJob(tx, printer, new Uint8Array([1]), null);
      const { jobId: drawer } = await enqueuePrintJob(tx, printer, esc().kick().bytes(), null, {
        kind: "drawer",
      });
      const start = Date.now();
      const renew = (id: string, who: string, ms: number) =>
        renewPrintJob(tx, id, who, new Date(start + ms));
      await tx
        .update(printJobs)
        .set({ status: "printing", claimedBy: agent, claimedAt: new Date(start).toISOString() });
      expect(await renew(drawer, agent, 1000)).toBe(false);
      expect(await renew(jobId, other, 1000)).toBe(false);
      expect(await renew(jobId, agent, -60_001)).toBe(false);
      expect(await renew(jobId, agent, 60_000)).toBe(false);
      expect(await renew(jobId, agent, 59_999)).toBe(true);
      expect(await renew(jobId, agent, 80_000)).toBe(true);
      await reportPrintJob(tx, { agentId: agent, jobId, outcome: { status: "done" } });
      expect(await renew(jobId, agent, 81_000)).toBe(false);
    });
  });

  it("reclaims a claim whose lease has EXPIRED and leaves one still INSIDE the lease alone", async () => {
    await setup();
    const agentId = await seedAgent();
    const deadAgentId = await seedAgent("Crashed agent");
    await withTransaction(suite.db, async (tx) => {
      const printerId = await seedPrinter(tx);
      const other = await createPrinter(tx, {
        name: "Bar",
        transport: "network_tcp",
        host: "10.0.0.10",
      });
      const { jobId: live } = await enqueuePrintJob(tx, other.id, new Uint8Array([1]), null);
      const { jobId: waiting } = await enqueuePrintJob(tx, other.id, new Uint8Array([3]), null);
      const { jobId: stale } = await enqueuePrintJob(tx, printerId, new Uint8Array([2]), null);
      const claimedAgo = (ms: number) => new Date(Date.now() - ms).toISOString();
      const held = { status: "printing" as const, claimedBy: deadAgentId };
      await tx
        .update(printJobs)
        .set({ ...held, claimedAt: claimedAgo(PRINT_JOB_LEASE_MS - 1_000) })
        .where(eq(printJobs.id, live));
      await tx
        .update(printJobs)
        .set({ ...held, claimedAt: claimedAgo(PRINT_JOB_LEASE_MS + 1_000) })
        .where(eq(printJobs.id, stale));

      const sink = new FakeSink();
      const result = await runAgentOnce({
        tx,
        agentId,
        visibleKeys: [],
        transport: sink,
      });

      expect(result).toEqual({ claimed: 1, delivered: 1, failed: 0 });
      expect(sink.written).toEqual([{ printerId, bytes: new Uint8Array([2]) }]);
      expect((await jobRow(tx, waiting)).status).toBe("queued");
      expect((await jobRow(tx, stale)).status).toBe("done");
      expect((await jobRow(tx, live)).status).toBe("printing");
      expect((await jobRow(tx, live)).deliveredAt).toBeNull();
    });
  });

  it.each([60_000, -1])(
    "lets a drawer and another document pass a collection slip until release at %i ms",
    async (offset) => {
      await setup();
      const agent = await seedAgent();
      vi.useFakeTimers({ toFake: ["Date"] });
      onTestFinished(() => {
        vi.useRealTimers();
      });
      await withTransaction(suite.db, async (tx) => {
        const printer = await seedPrinter(tx);
        const bytes = new Uint8Array([3]);
        const start = Date.now();
        const slip = await enqueuePrintJob(tx, printer, bytes, "collection_ticket", {
          nextAttemptAt: new Date(start + 60_000).toISOString(),
        });
        const drawer = await enqueuePrintJob(tx, printer, bytes, null, { kind: "drawer" });
        const other = await enqueuePrintJob(tx, printer, bytes, null);
        const claim = async () =>
          (await claimPrintJobs(tx, agent, { visibleKeys: [] })).map((j) => j.id);
        expect(await claim()).toEqual([drawer.jobId]);
        expect(await claim()).toEqual([other.jobId]);
        vi.setSystemTime(start + 59_999);
        expect(await claim()).toEqual([]);
        vi.setSystemTime(start + offset);
        expect(await claim()).toEqual([slip.jobId]);
      });
    },
  );

  // `claimed_at` is a text column, so a stamp in any spelling other than the cutoff's sorts against
  // it as plain characters: a `datetime('now')` stamp ('2026-09-22 08:00:00') sorts BEFORE a
  // same-day 'T'-separated cutoff, and a job claimed a moment ago would be reprinted on the next
  // batch. The lease case above cannot notice, because it writes `claimed_at` itself.
  it("does not re-claim a job it claimed moments ago (the stamp is in the cutoff's own spelling)", async () => {
    await setup();
    const agentId = await seedAgent();
    await withTransaction(suite.db, async (tx) => {
      const printerId = await seedPrinter(tx);
      const { jobId } = await enqueuePrintJob(tx, printerId, new Uint8Array([3]), null);

      // Claim WITHOUT reporting — the job is left `printing`, holding the stamp the claim wrote.
      const claimed = await claimPrintJobs(tx, agentId, {
        visibleKeys: [],
      });
      expect(claimed.map((j) => j.id)).toEqual([jobId]);

      const sink = new FakeSink();
      const result = await runAgentOnce({
        tx,
        agentId,
        visibleKeys: [],
        transport: sink,
      });
      expect(result).toEqual({ claimed: 0, delivered: 0, failed: 0 });
      expect(sink.written).toEqual([]);
      expect((await jobRow(tx, jobId)).status).toBe("printing");
    });
  });

  it("stops retrying once a job has reached the attempt cap (bounded)", async () => {
    await setup();
    const agentId = await seedAgent();
    await withTransaction(suite.db, async (tx) => {
      const printerId = await seedPrinter(tx);
      const { jobId } = await enqueuePrintJob(tx, printerId, new Uint8Array([9]), null);
      await tx
        .update(printJobs)
        .set({ status: "failed", attempts: MAX_DELIVERY_ATTEMPTS })
        .where(eq(printJobs.id, jobId));

      const sink = new FakeSink();
      const result = await runAgentOnce({
        tx,
        agentId,
        visibleKeys: [],
        transport: sink,
      });
      expect(result).toEqual({ claimed: 0, delivered: 0, failed: 0 });
      expect(sink.written).toEqual([]);
      expect((await jobRow(tx, jobId)).status).toBe("failed");
    });
  });

  it("reports an empty batch when the agent has no queued work", async () => {
    await setup();
    const agentId = await seedAgent();
    await withTransaction(suite.db, async (tx) => {
      await seedPrinter(tx);
      const sink = new FakeSink();
      expect(
        await runAgentOnce({
          tx,
          agentId,
          visibleKeys: [],
          transport: sink,
        }),
      ).toEqual({
        claimed: 0,
        delivered: 0,
        failed: 0,
      });
      expect(sink.written).toEqual([]);
    });
  });
});

it("hands labels out last and in order, and one waiting for its retry holds back only labels", async () => {
  await setup();
  const agentId = await seedAgent();
  await withTransaction(suite.db, async (tx) => {
    const printer = await seedPrinter(tx);
    const queue = async (kind: "equipment_label" | null) =>
      (await enqueuePrintJob(tx, printer, new Uint8Array([1]), kind)).jobId;
    const claim = async () =>
      (await claimPrintJobs(tx, agentId, { visibleKeys: [] })).map((job) => job.id);
    const first = await queue("equipment_label");
    const second = await queue("equipment_label");
    await queue("equipment_label");
    expect(await claim()).toEqual([first]);
    const ticket = await queue(null);
    const receipt = await queue(null);
    expect(await claim()).toEqual([ticket]);
    expect(await claim()).toEqual([receipt]);
    expect(await claim()).toEqual([second]);
    const outcome = { status: "failed", error: "offline" } as const;
    await reportPrintJob(tx, { agentId, jobId: second, outcome });
    const late = await queue(null);
    expect(await claim()).toEqual([late]);
    expect(await claim()).toEqual([]);
  });
});
