import { runAgentOnce } from "./testing/run-agent-once.js";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { CORE_MIGRATIONS, printAgents, printJobs, withTransaction } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedVenue } from "@waitron/db/testing/seed.js";
import { claimPrintJobs, reportPrintJob } from "./runtime.js";
import type { ClaimedJob } from "./runtime.js";
import { createPrinter } from "./printers.js";
import { enqueuePrintJob } from "./outbox.js";
import { FakeSink } from "@waitron/print-agent";
import type { PrinterTarget, Transport } from "@waitron/print-agent";

/**
 * Two agents pulling one venue's queue deliver each job at most once.
 *
 * One writer holds the venue file at a time, so contention shows as the second agent's transaction
 * not STARTING while the first is open — which `parkedThenRelease` asserts. For the same reason
 * this suite cannot tell a one-statement claim from a select followed by a separate stamp.
 */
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

/**
 * A sink that PARKS the agent mid-push, holding its transaction open until the test releases it.
 * `entered` resolves the instant `send` is reached, so the test stages the second agent's pull with
 * certainty rather than by timing luck.
 */
class GatedSink implements Transport {
  readonly written: { printerId: string; bytes: Uint8Array }[] = [];
  private markEntered!: () => void;
  readonly entered = new Promise<void>((resolve) => (this.markEntered = resolve));
  release!: () => void;
  private readonly gate = new Promise<void>((resolve) => (this.release = resolve));
  async send(printer: PrinterTarget, bytes: Uint8Array): Promise<void> {
    this.written.push({ printerId: printer.id, bytes });
    this.markEntered();
    await this.gate;
  }
}

/**
 * Runs `second` while `first`'s transaction is parked open, and asserts it did not start.
 *
 * `parked` is what tells the helper the first transaction is open and stuck — the gated sink's
 * `entered` for a push, a latch the body opens for a claim. The pause afterwards is a real timer,
 * not a microtask turn: it has to give the second transaction every chance to run a statement it
 * must not run.
 */
async function parkedThenRelease<A, B>(
  first: (tx: Transaction) => Promise<A>,
  parked: Promise<void>,
  release: () => void,
  second: (tx: Transaction) => Promise<B>,
): Promise<[A, B]> {
  let secondStarted = false;
  const one = withTransaction(suite.db, first);
  await parked;
  // Started without awaiting `one`. Nothing but the write queue keeps it out.
  const two = withTransaction(suite.db, (tx: Transaction) => {
    secondStarted = true;
    return second(tx);
  });
  const settled = Promise.all([one, two]);
  try {
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(secondStarted, "the second transaction started while the first was still open").toBe(
      false,
    );
  } finally {
    release();
  }
  return settled;
}

describe("double-pull race", () => {
  it("marks printing atomically so two agents don't double-print", async () => {
    await setup();
    // Two agent RUNS will both try to pull the one queued job — the reimaged-agent / two-boxes
    // topology.
    const agentId = await seedAgent("Kitchen");
    const printerId = await withTransaction(suite.db, (tx: Transaction) =>
      createPrinter(tx, {
        name: "Kitchen",
        transport: "network_tcp",
        host: "10.0.0.9",
      }).then((p) => p.id),
    );
    const { jobId } = await withTransaction(suite.db, (tx: Transaction) =>
      enqueuePrintJob(tx, printerId, new Uint8Array([0x41]), null),
    );

    const gated = new GatedSink();
    const sinkB = new FakeSink();

    const [aResult, bResult] = await parkedThenRelease(
      (tx) =>
        runAgentOnce({
          tx,
          agentId,
          visibleKeys: [],
          transport: gated,
        }),
      gated.entered,
      () => gated.release(),
      (tx) =>
        runAgentOnce({
          tx,
          agentId,
          visibleKeys: [],
          transport: sinkB,
        }),
    );

    expect(gated.written.length + sinkB.written.length).toBe(1);
    expect(gated.written).toHaveLength(1);
    expect(sinkB.written).toHaveLength(0);
    expect(aResult).toEqual({ claimed: 1, delivered: 1, failed: 0 });
    expect(bResult).toEqual({ claimed: 0, delivered: 0, failed: 0 });

    const [row] = await suite.db
      .select({ status: printJobs.status, attempts: printJobs.attempts })
      .from(printJobs)
      .where(eq(printJobs.id, jobId));
    expect(row!.status).toBe("done");
    expect(row!.attempts).toBe(0);
  });

  it("two DISTINCT agents claiming one network printer's queue never double-claim a job", async () => {
    // A network printer carries no agent binding, so BOTH agents in the venue are eligible for the
    // same queue. Distinct agentIds so the claim's `claimed_by` stamp differs per winner.
    await setup();
    const agentA = await seedAgent("Kitchen A");
    const agentB = await seedAgent("Kitchen B");
    const printerId = await withTransaction(suite.db, (tx: Transaction) =>
      createPrinter(tx, { name: "Kitchen", transport: "network_tcp", host: "10.0.0.9" }).then(
        (p) => p.id,
      ),
    );
    const N = 8;
    await withTransaction(suite.db, async (tx: Transaction) => {
      for (let i = 0; i < N; i++) await enqueuePrintJob(tx, printerId, new Uint8Array([i]), null);
    });

    let releaseA!: () => void;
    const gate = new Promise<void>((resolve) => (releaseA = resolve));
    let aClaimedResolve!: () => void;
    const aClaimed = new Promise<void>((resolve) => (aClaimedResolve = resolve));

    const [aResult, bResult] = await parkedThenRelease<ClaimedJob[], ClaimedJob[]>(
      async (tx) => {
        const claimed = await claimPrintJobs(tx, agentA, {
          visibleKeys: [],
        });
        aClaimedResolve();
        await gate;
        return claimed;
      },
      aClaimed,
      () => releaseA(),
      (tx) => claimPrintJobs(tx, agentB, { visibleKeys: [] }),
    );

    expect(aResult).toHaveLength(1);
    expect(bResult).toEqual([]);
    const claimedIds = [aResult[0]!.id];
    for (let pull = 0; pull < N; pull += 1) {
      const agentId = pull % 2 === 0 ? agentA : agentB;
      await withTransaction(suite.db, async (tx) => {
        if (pull > 0) {
          const next = await claimPrintJobs(tx, agentId, { visibleKeys: [] });
          expect(next).toHaveLength(1);
          claimedIds.push(next[0]!.id);
        }
        const jobId = claimedIds[pull]!;
        const [stamp] = await tx.select().from(printJobs).where(eq(printJobs.id, jobId));
        expect(stamp).toMatchObject({ status: "printing", claimedBy: agentId });
        expect(await reportPrintJob(tx, { agentId, jobId, outcome: { status: "done" } })).toEqual({
          updated: true,
        });
      });
    }
    expect(new Set(claimedIds).size).toBe(claimedIds.length);
    expect(claimedIds).toHaveLength(N);
    expect(
      await withTransaction(suite.db, (tx) => claimPrintJobs(tx, agentA, { visibleKeys: [] })),
    ).toEqual([]);

    const rows = await suite.db
      .select({ id: printJobs.id })
      .from(printJobs)
      .where(eq(printJobs.printerId, printerId));
    expect(rows).toHaveLength(N);
    const stamped = await suite.db
      .select({ id: printJobs.id, claimedBy: printJobs.claimedBy, status: printJobs.status })
      .from(printJobs)
      .where(eq(printJobs.printerId, printerId));
    expect(stamped.filter((r) => r.status === "done" && r.claimedBy !== null)).toHaveLength(N);
  });
});
