import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  billReopenings,
  CORE_MIGRATIONS,
  invoiceSeries,
  printAgents,
  sales,
  unpaidDepartures,
  withTransaction,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedNode, seedPerson, seedVenue, seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { endMovedPrintJob, enqueuePrintJob, resendPrintJob } from "./outbox.js";
import { endDeletedPrinterJobs } from "./printer-delete-jobs.js";
import { createPrinter } from "./printers.js";
import { claimPrintJobs, endKitchenPaperBefore, reportPrintJob } from "./runtime.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
const start = Date.parse("2026-11-18T12:00:00.000Z");
const address = "AA:BB:CC:DD:EE:FF";
let agentId: string;
let printerId: string;

beforeEach(async () => {
  await seedVenue(suite.db);
  const [agent] = await suite.db
    .insert(printAgents)
    .values({ name: "Print agent", tokenHash: "scrypt$fixture" })
    .returning({ id: printAgents.id });
  agentId = agent!.id;
  printerId = await withTransaction(suite.db, async (tx) => {
    const printer = await createPrinter(tx, {
      name: "Receipt",
      transport: "bluetooth",
      localKey: address,
    });
    return printer.id;
  });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(start);
});
afterEach(() => vi.useRealTimers());

const queue = (kind: "document" | "drawer" = "document", target = printerId) =>
  withTransaction(suite.db, async (tx) => {
    const job = await enqueuePrintJob(tx, target, new Uint8Array([1]), null, { kind: kind });
    return job.jobId;
  });

const claim = () =>
  withTransaction(suite.db, async (tx) => {
    const jobs = await claimPrintJobs(tx, agentId, { visibleKeys: [address] });
    return jobs.map((job) => job.id);
  });

const report = (jobId: string, status: "done" | "failed") =>
  withTransaction(suite.db, (tx) =>
    reportPrintJob(tx, {
      agentId,
      jobId,
      outcome: status === "done" ? { status } : { status, error: "offline" },
    }),
  );

const state = (id: string) =>
  suite.db.all(sql`select status, attempts, next_attempt_at from print_jobs where id = ${id}`)[0];

async function failFirstAttempt() {
  const id = await queue();
  expect(await claim()).toEqual([id]);
  expect(await report(id, "failed")).toEqual({ updated: true });
  return id;
}

it("records the accepted document failure even after a new claim", async () => {
  const id = await failFirstAttempt();
  vi.setSystemTime(start + 5_000);
  expect(await claim()).toEqual([id]);
  expect(suite.db.all(sql`select * from print_jobs where id = ${id}`)[0]).toMatchObject({
    last_delivery_failure: "print_job.delivery_failed",
    last_delivery_failure_at: "2026-11-18T12:00:00.000Z",
  });
});

it("keeps a failed drawer pulse out of document delivery history", async () => {
  const drawer = await queue("drawer");
  expect(await claim()).toEqual([drawer]);
  expect(await report(drawer, "failed")).toEqual({ updated: true });
  expect(suite.db.all(sql`select * from print_jobs where id = ${drawer}`)[0]).toMatchObject({
    status: "failed",
    last_delivery_failure: null,
    last_delivery_failure_at: null,
  });
});

it("waits 5, 15, 30 and 60 seconds between failed attempts and ends after the fifth", async () => {
  const id = await failFirstAttempt();
  let due = start;
  for (const wait of [5_000, 15_000, 30_000, 60_000]) {
    due += wait;
    vi.setSystemTime(due - 1);
    expect(await claim()).toEqual([]);
    vi.setSystemTime(due);
    expect(await claim()).toEqual([id]);
    expect(await report(id, "failed")).toEqual({ updated: true });
  }
  expect(state(id)).toEqual({ status: "failed", attempts: 5, next_attempt_at: null });
  vi.setSystemTime(due + 60_000);
  expect(await claim()).toEqual([]);
});

it("clears the retry time when the job prints", async () => {
  const id = await failFirstAttempt();
  expect(state(id)).toMatchObject({ next_attempt_at: new Date(start + 5_000).toISOString() });
  vi.setSystemTime(start + 5_000);
  expect(await claim()).toEqual([id]);
  expect(await report(id, "done")).toEqual({ updated: true });
  expect(state(id)).toEqual({ status: "done", attempts: 1, next_attempt_at: null });
});

it("treats a retry stamped more than 60 seconds ahead as due after a backward clock step", async () => {
  const id = await failFirstAttempt();
  vi.setSystemTime(start - 55_000);
  expect(await claim()).toEqual([]);
  vi.setSystemTime(start - 55_001);
  expect(await claim()).toEqual([id]);
});

it("clears a waiting retry when its document is moved to another printer", async () => {
  const id = await failFirstAttempt();
  expect(await withTransaction(suite.db, (tx) => endMovedPrintJob(tx, id))).toBe(true);
  expect(state(id)).toEqual({ status: "failed", attempts: 5, next_attempt_at: null });
});

it("clears a waiting retry when its printer is deleted", async () => {
  const id = await failFirstAttempt();
  expect(await withTransaction(suite.db, (tx) => endDeletedPrinterJobs(tx, printerId))).toEqual([
    id,
  ]);
  expect(state(id)).toEqual({ status: "failed", attempts: 5, next_attempt_at: null });
});

it("holds later documents on the same printer while drawers and other printers continue", async () => {
  const id = await failFirstAttempt();
  const otherPrinter = await withTransaction(suite.db, (tx) =>
    createPrinter(tx, { name: "Kitchen", transport: "network_tcp", host: "192.0.2.12" }),
  );
  const later = await queue();
  const drawer = await queue("drawer");
  const other = await queue("document", otherPrinter.id);
  expect(await claim()).toEqual([other]);
  expect(await report(other, "done")).toEqual({ updated: true });
  expect(await claim()).toEqual([drawer]);
  expect(await report(drawer, "done")).toEqual({ updated: true });
  expect(await claim()).toEqual([]);
  vi.setSystemTime(start + 5_000);
  expect(await claim()).toEqual([id]);
  expect(await report(id, "done")).toEqual({ updated: true });
  expect(await claim()).toEqual([later]);
});

async function failRemainingAttempts(id: string) {
  for (const wait of [5_000, 15_000, 30_000, 60_000]) {
    expect(await claim()).toEqual([]);
    vi.advanceTimersByTime(wait);
    expect(await claim()).toEqual([id]);
    expect(await report(id, "failed")).toEqual({ updated: true });
  }
}

async function freshRound() {
  const givenUp = await failFirstAttempt();
  await failRemainingAttempts(givenUp);
  return async () => {
    vi.advanceTimersByTime(1);
    return withTransaction(suite.db, async (tx) => (await resendPrintJob(tx, givenUp)).jobId);
  };
}

it("prints a kitchen ticket queued before a fresh round's receipt without waiting", async () => {
  const startRound = await freshRound();
  const kitchen = await queue();
  const round = await startRound();
  expect(await claim()).toEqual([kitchen]);
  expect(await report(kitchen, "done")).toEqual({ updated: true });
  expect(await claim()).toEqual([round]);
});

it("holds a kitchen ticket queued during a fresh round only while the round retries", async () => {
  const round = await (await freshRound())();
  expect(await claim()).toEqual([round]);
  expect(await report(round, "failed")).toEqual({ updated: true });
  const kitchen = await queue();
  await failRemainingAttempts(round);
  expect(await claim()).toEqual([kitchen]);
});

it.each([
  ["kitchen_ticket", "print_job.could_not_connect", true],
  ["correction_slip", "print_job.connection_refused", true],
  ["kitchen_notice", "print_job.could_not_connect", true],
  ["kitchen_ticket", "print_job.stopped_answering", false],
  ["kitchen_ticket", "print_job.delivery_failed", false],
  ["sample_receipt", "print_job.connection_refused", false],
] as const)("retries %s after %s with the right limit", async (paper, error, keepsWaiting) => {
  const kind = paper === "kitchen_notice" || paper === "sample_receipt" ? paper : null;
  const { jobId } = await withTransaction(suite.db, (tx) =>
    enqueuePrintJob(tx, printerId, new Uint8Array([1]), kind, {
      reprintDocument: kind === null ? { builder: paper } : null,
    }),
  );
  for (const [index, wait] of [5_000, 15_000, 30_000, 60_000, 60_000, 60_000].entries()) {
    expect(await claim()).toEqual([jobId]);
    await withTransaction(suite.db, (tx) =>
      reportPrintJob(tx, { agentId, jobId, outcome: { status: "failed", error } }),
    );
    if (!keepsWaiting && index === 4) {
      expect(state(jobId)).toEqual({ status: "failed", attempts: 5, next_attempt_at: null });
      vi.advanceTimersByTime(60_000);
      expect(await claim()).toEqual([]);
      return;
    }
    if (keepsWaiting) {
      expect(state(jobId)).toEqual({
        status: "queued",
        attempts: index + 1,
        next_attempt_at: new Date(Date.now() + wait).toISOString(),
      });
    }
    vi.advanceTimersByTime(wait - 1);
    expect(await claim()).toEqual([]);
    vi.advanceTimersByTime(1);
  }
  expect(await claim()).toEqual([jobId]);
  await report(jobId, "done");
  expect(state(jobId)).toEqual({ status: "done", attempts: 6, next_attempt_at: null });
});

it("lets a receipt through while an allergy slip waits behind its ticket across a clock step", async () => {
  const paper = (builder: string) =>
    withTransaction(suite.db, (tx) =>
      enqueuePrintJob(tx, printerId, new Uint8Array([1]), null, { reprintDocument: { builder } }),
    );
  const ticket = await paper("kitchen_ticket");
  expect(await claim()).toEqual([ticket.jobId]);
  vi.setSystemTime(start - 1_000);
  const allergy = await paper("correction_slip");
  const receipt = await queue();
  expect(await claim()).toEqual([receipt]);
  await report(receipt, "done");
  expect(await claim()).toEqual([]);
  await report(ticket.jobId, "done");
  expect(await claim()).toEqual([allergy.jobId]);
});

it.each(["done", "failed", "lost"])(
  "ends retries but accepts a live report at close: %s",
  async (result) => {
    const { jobId } = await withTransaction(suite.db, (tx) =>
      enqueuePrintJob(tx, printerId, new Uint8Array([1]), "kitchen_notice"),
    );
    expect(await claim()).toEqual([jobId]);
    vi.advanceTimersByTime(1);
    await withTransaction(suite.db, async (tx) => endKitchenPaperBefore(tx, new Date()));
    expect(state(jobId)).toMatchObject({ status: "printing" });
    if (result !== "lost") {
      const outcome =
        result === "done"
          ? { status: "done" as const }
          : { status: "failed" as const, error: "print_job.connection_refused" };
      expect(
        await withTransaction(suite.db, (tx) => reportPrintJob(tx, { agentId, jobId, outcome })),
      ).toEqual({ updated: true });
    }
    vi.advanceTimersByTime(60_001);
    expect(await claim()).toEqual([]);
    if (result !== "done")
      expect(suite.db.all(sql`select last_error from print_jobs where id = ${jobId}`)[0]).toEqual({
        last_error: "print_job.day_closed",
      });
    expect(state(jobId)).toMatchObject({
      status: result === "done" ? "done" : "failed",
      next_attempt_at: null,
    });
  },
);

/** A printed bill left unpaid, with a kitchen ticket still to print; answers the ticket and what
 * reopens the bill for a person. */
async function leftUnpaidWithTicket() {
  return withTransaction(suite.db, async (tx) => {
    const personId = await seedPerson(tx);
    const nodeId = await seedNode(tx);
    const bill = await seedWorkingOrder(tx, { nodeId, status: "placed" });
    const [series] = await tx
      .insert(invoiceSeries)
      .values({ nodeId, code: "A" })
      .returning({ id: invoiceSeries.id });
    const [sale] = await tx
      .insert(sales)
      .values({
        source: "dashboard",
        nodeId,
        seriesId: series!.id,
        invoiceNumber: 1,
        issuedAt: new Date().toISOString(),
        issuedOffsetMinutes: 60,
        total: 3000,
        vatBreakdown: [],
        locale: "es",
        invoiceLocales: ["es"],
        fiscalBackend: "verifactu",
        fiscalState: "recorded",
        workingOrderId: bill.id,
      })
      .returning({ id: sales.id });
    await tx.insert(unpaidDepartures).values({
      workingOrderId: bill.id,
      saleId: sale!.id,
      amount: 3000,
      reopenings: 0,
      reason: "Left",
      source: "dashboard",
      recordedBy: personId,
      authorizedBy: personId,
    });
    const { jobId } = await enqueuePrintJob(tx, printerId, new Uint8Array([1]), null, {
      reprintDocument: {
        builder: "kitchen_ticket",
        input: { orderNumbers: [bill.orderNumber] },
      },
    });
    const reopen = () =>
      withTransaction(suite.db, async (later) => {
        await later.insert(billReopenings).values({
          workingOrderId: bill.id,
          reopenedAt: new Date().toISOString(),
          reopenedBy: personId,
          statusBefore: "placed",
          reopenedVersionId: sale!.id,
        });
        await later
          .update(workingOrders)
          .set({ status: "open" })
          .where(eq(workingOrders.id, bill.id));
      });
    return { jobId, reopen };
  });
}

it.each([
  ["ends", "left unpaid", false, "failed"],
  ["keeps", "left unpaid and then reopened by a person", true, "queued"],
] as const)(
  "%s the kitchen paper of a bill %s at the day's end",
  async (_, __, reopened, expected) => {
    const { jobId, reopen } = await leftUnpaidWithTicket();
    if (reopened) await reopen();
    vi.advanceTimersByTime(1);
    await withTransaction(suite.db, async (tx) => endKitchenPaperBefore(tx, new Date()));
    expect(state(jobId)).toMatchObject({ status: expected });
  },
);
