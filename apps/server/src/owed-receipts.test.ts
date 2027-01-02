import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  billAdvances,
  deviceProfiles,
  devices,
  diningTables,
  invoiceDeliveries,
  invoiceSeries,
  nodes,
  parties,
  printAgents,
  printers,
  printJobs,
  sales,
  taxpayer,
  unpaidDepartures,
  withTransaction,
  workingOrders,
} from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedDevice, seedPerson, seedVenue, seedWorkingOrder } from "@waitron/db/testing/seed.js";
import {
  claimPrintJobs,
  createPrinter,
  enqueueA4PrintJob,
  enqueuePrintJob,
  MAX_DELIVERY_ATTEMPTS,
  updatePrinter,
} from "@waitron/printing";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import {
  expireInvoiceDeliveryClaims,
  recordUnsentInvoiceDelivery,
  reserveInvoiceDelivery,
} from "./invoice-delivery.js";
import { seedVoid } from "@waitron/reporting/test/fixtures.js";
import { insertCorrective } from "./testing/replacement-fixture.js";
import type { Transaction } from "@waitron/db";
import type { Logger } from "./logger.js";
import type { LayOutSaleReceipt } from "./receipt-print.js";
import {
  givenUpOriginals,
  missedReceipts,
  owedReceiptJob,
  owedSales,
  owesFirstPaper,
  owesOriginal,
  printOwedTickets,
  reprintsAsOriginal,
  startFreshRounds,
} from "./owed-receipts.js";
import type { FiscalBackend } from "@waitron/fiscal";
import {
  deviceOrigin,
  nodeId as brandNodeId,
  jobOrigin,
  saleId as brandSaleId,
} from "@waitron/shared";
import { CAPABILITY_FLAGS } from "@waitron/layouts";
import { printSaleReceipt } from "./till-sale.js";
import { setOrderInvoiceChoice } from "./working-order-invoice.js";
import { createOpenOrder } from "./working-order-open.js";
import { readBillEditState } from "./bill-editing.js";
import { listInvoicePrinter } from "./testing/invoice-printer.js";
import {
  cashPayment,
  provisionBillVenue,
  seatedWith,
  send,
  tabWith,
} from "./testing/bill-venue.js";
import { closingEditsForTest } from "./testing/party-close-fixture.js";
import { ACME } from "./testing/bill-invoice-fixture.js";
import { billRow } from "./testing/party-venue.js";
import { deletePrinter } from "./printer-delete.js";
import type { TradingContext } from "./trading-context.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

const STAFF = "dddddddd-0000-4000-8000-000000000001";
const NODE = "eeeeeeee-0000-4000-8000-000000000001";

/** Stands in for the sale's receipt laid out again: bytes naming the sale, the copy marking and the roll. */
const layOut: LayOutSaleReceipt = async (_tx, saleId, duplicate, printer) =>
  new TextEncoder().encode(`${saleId} ${duplicate} ${printer.paperWidth}`);
const AT = "2026-11-19T12:00:00.000Z";

/** A recorded sale on its own bill, and a receipt printer to print it on. */
async function issued(saleValues: Partial<typeof sales.$inferInsert> = {}): Promise<{
  saleId: string;
  billId: string;
  partyId: string;
  printerId: string;
}> {
  await seedPerson(suite.db, { id: STAFF });
  await seedVenue(suite.db, { name: "Bar", invoiceLocales: ["es-ES"] });
  const nodeId = NODE;
  await suite.db.insert(nodes).values({ id: NODE, name: "Test node" });
  const { deviceId } = await seedDevice(suite.db);
  return withTransaction(suite.db, async (tx) => {
    const [series] = await tx
      .insert(invoiceSeries)
      .values({ nodeId, code: "F", purpose: "standard" })
      .returning({ id: invoiceSeries.id });
    const [party] = await tx.insert(parties).values({ openedBy: STAFF }).returning();
    const bill = await seedWorkingOrder(tx, {
      source: "dashboard",
      deviceId: null,
      nodeId,
      orderNumber: 1,
      status: "placed",
      openedAt: AT,
      partyId: party!.id,
    });
    const [sale] = await tx
      .insert(sales)
      .values({
        source: "device",
        deviceId,
        nodeId,
        seriesId: series!.id,
        invoiceNumber: 1,
        issuedAt: AT,
        issuedOffsetMinutes: 60,
        total: 150,
        vatBreakdown: [],
        locale: "es-ES",
        invoiceLocales: ["es-ES"],
        fiscalBackend: "verifactu",
        fiscalState: "recorded",
        workingOrderId: bill.id,
        ...saleValues,
      })
      .returning({ id: sales.id });
    const printer = await createPrinter(tx, {
      name: "Recibos",
      transport: "network_tcp",
      host: "recibos.test",
    });
    return { saleId: sale!.id, billId: bill.id, partyId: party!.id, printerId: printer.id };
  });
}

async function receiptJob(
  saleId: string,
  printerId: string,
  set: Partial<typeof printJobs.$inferInsert> = {},
  receiptCopy = false,
): Promise<string> {
  return withTransaction(suite.db, async (tx) => {
    const { jobId } = await enqueuePrintJob(tx, printerId, new Uint8Array([27, 64]), null, {
      saleId,
      receiptCopy,
    });
    if (Object.keys(set).length > 0)
      await tx.update(printJobs).set(set).where(eq(printJobs.id, jobId));
    return jobId;
  });
}

async function delivery(
  saleId: string,
  values: Pick<typeof invoiceDeliveries.$inferInsert, "medium" | "status"> &
    Partial<typeof invoiceDeliveries.$inferInsert>,
  generation = 1,
): Promise<void> {
  await suite.db.insert(invoiceDeliveries).values({
    saleId,
    requestKey: randomUUID(),
    designation: "original",
    generation,
    personId: STAFF,
    ...(values.medium === "email" ? { recipient: "customer@example.test" } : {}),
    ...values,
  });
}

/** These suites' own sales never reach the fiscal seat: each already has an original job. */
const unusedBackend = {} as FiscalBackend;
const nodeCfg: TradingContext = {
  nodeId: brandNodeId(NODE),
  locale: "es-ES",
  simplifiedInvoiceLimit: null,
};

const owes = (saleId: string) => withTransaction(suite.db, (tx) => owesOriginal(tx, saleId));

const GIVEN_UP = {
  status: "failed",
  attempts: MAX_DELIVERY_ATTEMPTS,
  lastError: "refused",
} as const;

describe("owesOriginal", () => {
  it("owes a sale nothing has printed or sent", async () => {
    const { saleId } = await issued();
    expect(await owes(saleId)).toBe(true);
  });

  it("owes a sale whose original email failed", async () => {
    const { saleId } = await issued();
    await delivery(saleId, { medium: "email", status: "failed", failureCode: "transport_failed" });
    expect(await owes(saleId)).toBe(true);
  });

  it("owes a sale whose plain original print gave up", async () => {
    const { saleId, printerId } = await issued();
    await receiptJob(saleId, printerId, GIVEN_UP);
    expect(await owes(saleId)).toBe(true);
  });

  it("owes a full invoice whose tracked receipt original gave up", async () => {
    const { saleId, printerId } = await issued();
    const jobId = await receiptJob(saleId, printerId, GIVEN_UP);
    await delivery(saleId, {
      medium: "receipt",
      status: "failed",
      printJobId: jobId,
      printerId,
      failureCode: "printer_refused",
    });
    expect(await owes(saleId)).toBe(true);
  });

  it.each([false, true])(
    "owes nothing for a full invoice's tracked receipt that may have printed (restart: %s)",
    async (restart) => {
      const { saleId, printerId } = await issued();
      const claimedAt = "2026-11-19T11:00:00.000Z";
      const jobId = await receiptJob(saleId, printerId, {
        status: "printing",
        attempts: 1,
        claimedAt,
      });
      await delivery(saleId, {
        medium: "receipt",
        status: "sending",
        printJobId: jobId,
        printerId,
      });
      expect(
        await withTransaction(suite.db, (tx) =>
          expireInvoiceDeliveryClaims(tx, new Date("2026-11-19T12:00:00.000Z"), restart),
        ),
      ).toBe(1);
      const [job] = await suite.db.select().from(printJobs).where(eq(printJobs.id, jobId));
      expect(job).toMatchObject({ status: "failed", attempts: MAX_DELIVERY_ATTEMPTS });
      expect(await owes(saleId)).toBe(false);
    },
  );

  it("does not take an A4 page's job for a receipt original", async () => {
    const { saleId } = await issued();
    await withTransaction(suite.db, async (tx) => {
      const office = await insertA4Printer(tx);
      const { jobId } = await enqueueA4PrintJob(tx, office, saleId, AT);
      await tx.update(printJobs).set({ status: "done" }).where(eq(printJobs.id, jobId));
    });
    expect(await owes(saleId)).toBe(true);
  });

  it("still owes a sale whose only printed receipt is a copy", async () => {
    const { saleId, printerId } = await issued();
    await receiptJob(saleId, printerId, GIVEN_UP);
    await receiptJob(saleId, printerId, { status: "done" }, true);
    expect(await owes(saleId)).toBe(true);
  });

  it.each([
    ["done", { status: "done" }],
    ["queued", {}],
    ["printing", { status: "printing", attempts: 1 }],
    ["failed with attempts left", { status: "failed", attempts: MAX_DELIVERY_ATTEMPTS - 1 }],
  ] as const)("owes nothing while an original print is %s", async (_, set) => {
    const { saleId, printerId } = await issued();
    await receiptJob(saleId, printerId, set);
    expect(await owes(saleId)).toBe(false);
  });

  it("owes nothing while a resend of a given-up original is still trying", async () => {
    const { saleId, printerId } = await issued();
    const first = await receiptJob(saleId, printerId, GIVEN_UP);
    await receiptJob(saleId, printerId, { resendOf: first });
    expect(await owes(saleId)).toBe(false);
  });

  it.each(
    (["email", "a4"] as const).flatMap((medium) =>
      (["queued", "sending", "sent", "unknown"] as const).map(
        (status) => [medium, status] as const,
      ),
    ),
  )("owes nothing once an %s original is %s", async (medium, status) => {
    const { saleId } = await issued();
    await delivery(saleId, { medium, status });
    expect(await owes(saleId)).toBe(false);
  });

  it.each(["unknown", "sent"] as const)(
    "owes nothing for an email the mail server accepted late, stored as %s",
    async (status) => {
      const { saleId } = await issued();
      await delivery(saleId, {
        medium: "email",
        status,
        reportedOutcome: "sent",
        reportedAt: AT,
      });
      expect(await owes(saleId)).toBe(false);
    },
  );

  it("owes nothing to a corrective", async () => {
    const { saleId } = await issued();
    const corrective = await withTransaction(suite.db, (tx) =>
      insertCorrective(tx, saleId, { total: "-1.50" }),
    );
    expect(await owes(corrective)).toBe(false);
  });

  it("owes nothing to a bill whose party left without paying", async () => {
    const { saleId, billId, partyId } = await issued();
    const [bill] = await suite.db.select().from(sales).where(eq(sales.id, saleId));
    await suite.db.insert(unpaidDepartures).values({
      partyId,
      workingOrderId: billId,
      saleId,
      amount: bill!.total,
      reopenings: 0,
      reason: "Left without paying",
      recordedBy: STAFF,
      authorizedBy: STAFF,
      source: "device",
      deviceId: bill!.deviceId,
    });
    expect(await owes(saleId)).toBe(false);
  });
});

describe("reprintsAsOriginal", () => {
  /** The names a receipt, its correction or its credit is listed as not delivered under. */
  const LISTED = ["undelivered:", "restored-advance:", "reissue-credit:", "replacement:"];
  type Since = (saleId: string, printerId: string) => Promise<unknown>;
  const printed =
    (receiptCopy: boolean, set: Parameters<typeof receiptJob>[2] = {}): Since =>
    (saleId, printerId) =>
      receiptJob(saleId, printerId, set, receiptCopy);
  const emailed =
    (status: "queued" | "unknown" | "sent"): Since =>
    (saleId) =>
      delivery(saleId, { medium: "email", status }, 2);

  /** What the next paper is for a receipt's correction not listed, and for one listed under each of
   * `names`, once `since` has happened to it. */
  async function nextPaper(names: readonly string[], since: Since) {
    const { saleId, printerId } = await issued();
    const answers: Record<string, string> = {};
    for (const name of ["not listed", ...names]) {
      const id = await withTransaction(suite.db, async (tx) => {
        const id = await insertCorrective(tx, saleId, { total: "-0.10" });
        if (name !== "not listed")
          await recordUnsentInvoiceDelivery(tx, id, {
            requestKey: name + id,
            personId: STAFF,
            medium: "receipt",
            failureCode: null,
          });
        return id;
      });
      await since(id, printerId);
      const original = await withTransaction(suite.db, (tx) => reprintsAsOriginal(tx, id));
      answers[name] = original ? "original" : "copy";
    }
    return answers;
  }

  it.each<[string, Since]>([
    ["its original waits at the printer", printed(false)],
    ["its original has printed", printed(false, { status: "done" })],
    ["a copy waits at the printer", printed(true)],
    ["a copy has printed", printed(true, { status: "done" })],
    ["an email of it is queued", emailed("queued")],
    ["an email of it may have arrived", emailed("unknown")],
    ["an email of it was sent", emailed("sent")],
  ])("gives a copy, listed as not delivered or not, while or once %s", async (_, since) => {
    expect(await nextPaper(["reissue-credit:"], since)).toEqual({
      "not listed": "copy",
      "reissue-credit:": "copy",
    });
  });

  it("gives the original as the first paper of one listed as not delivered, by any name", async () => {
    expect(await nextPaper(LISTED, async () => {})).toEqual({
      "not listed": "copy",
      ...Object.fromEntries(LISTED.map((name) => [name, "original"])),
    });
  });
});

it.each<[string, (saleId: string, printerId: string) => Promise<unknown>]>([
  ["email went out no way", (id) => delivery(id, { medium: "email", status: "failed" })],
  ["A4 page went out no way", (id) => delivery(id, { medium: "a4", status: "failed" })],
  [
    "printed copy gave up",
    async (id, printerId) => {
      const printJobId = await receiptJob(id, printerId, GIVEN_UP, true);
      const copy = { designation: "duplicate", printJobId, printerId } as const;
      await delivery(id, { medium: "receipt", status: "failed", ...copy });
    },
  ],
])("does not take a full invoice whose %s for one listed for receipt paper", async (_, set) => {
  const { saleId, printerId } = await issued({
    counterpartyTaxId: "B00000000",
    counterpartyLegalName: "Acme",
  });
  await set(saleId, printerId);
  expect(await withTransaction(suite.db, (tx) => owesFirstPaper(tx, saleId))).toBe(false);
  await delivery(saleId, { medium: "receipt", status: "failed" }, 2);
  expect(await withTransaction(suite.db, (tx) => owesFirstPaper(tx, saleId))).toBe(true);
});

it.each([
  ["gave up", true],
  ["was never queued", false],
] as const)("owes nothing to a voided sale whose original %s", async (_, gaveUp) => {
  const { saleId, printerId } = await issued();
  if (gaveUp) await receiptJob(saleId, printerId, { ...GIVEN_UP, claimedAt: AT });
  const found = async () =>
    (gaveUp
      ? await givenUpOriginals(suite.db, NODE, new Date(AT))
      : await owedSales(suite.db, NODE, new Date(AT))
    ).length;
  expect(await found()).toBe(1);
  await seedVoid(suite.db, { saleId: brandSaleId(saleId) }, AT);
  expect(await found()).toBe(0);
});

describe("startFreshRounds", () => {
  const NOW = new Date(Date.parse(AT) + 60 * 60_000);
  const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();
  const givenUpAt = (minutes: number, lastError = "refused") => ({
    ...GIVEN_UP,
    lastError,
    claimedAt: minutesAgo(minutes),
  });
  let warnings: string[] = [];
  const log: Logger = (level, message) => {
    if (level === "warn") warnings.push(message);
  };
  const run = async (at = NOW) => {
    warnings = [];
    return (await startFreshRounds(suite.db, layOut, NODE, at, log)).resent;
  };
  // Each refusal below is the round's own filter, not a resend that threw and was logged.
  const leftAlone = async (saleId: string, at = NOW) => {
    expect(await run(at)).toEqual([]);
    expect(warnings).toEqual([]);
    expect(await jobsOf(saleId)).toHaveLength(1);
  };
  const jobsOf = (saleId: string) =>
    suite.db.select().from(printJobs).where(eq(printJobs.saleId, saleId));

  it("resends an original that gave up 11 minutes ago once, on its printer, naming the first job", async () => {
    const { saleId, printerId } = await issued();
    const first = await receiptJob(saleId, printerId, givenUpAt(11));
    const [resent] = await run();
    expect(await run()).toEqual([]);
    const jobs = await jobsOf(saleId);
    expect(jobs).toHaveLength(2);
    expect(jobs.find((job) => job.id === resent)).toMatchObject({
      printerId,
      receiptCopy: false,
      status: "queued",
      resendOf: first,
    });
    expect(new TextDecoder().decode(jobs.find((job) => job.id === resent)!.payload!)).toMatch(
      new RegExp(`^${saleId} false `, "u"),
    );
  });

  it("leaves an original that gave up 9 minutes ago", async () => {
    const { saleId, printerId } = await issued();
    await receiptJob(saleId, printerId, givenUpAt(9));
    await leftAlone(saleId);
  });

  it("leaves a sale issued over 24 hours ago", async () => {
    const { saleId, printerId } = await issued();
    const later = new Date(Date.parse(AT) + 24 * 60 * 60_000 + 60_000);
    await receiptJob(saleId, printerId, {
      ...GIVEN_UP,
      claimedAt: new Date(later.getTime() - 11 * 60_000).toISOString(),
    });
    await leftAlone(saleId, later);
  });

  it.each(["printer.deleted", "print_job.moved"])(
    "never resends an original ended by %s",
    async (lastError) => {
      const { saleId, printerId } = await issued();
      await receiptJob(saleId, printerId, givenUpAt(11, lastError));
      expect(await owes(saleId)).toBe(true);
      await leftAlone(saleId);
    },
  );

  it("leaves an original whose printer was deleted", async () => {
    const { saleId, printerId } = await issued();
    await receiptJob(saleId, printerId, givenUpAt(11));
    await suite.db
      .update(printers)
      .set({ active: false, deletedAt: minutesAgo(5) })
      .where(eq(printers.id, printerId));
    await leftAlone(saleId);
  });

  it("leaves an original on a switched-off printer until it is switched back on", async () => {
    const { saleId, printerId } = await issued();
    await receiptJob(saleId, printerId, givenUpAt(11));
    await suite.db.update(printers).set({ active: false }).where(eq(printers.id, printerId));
    await leftAlone(saleId);
    await suite.db.update(printers).set({ active: true }).where(eq(printers.id, printerId));
    expect(await run()).toHaveLength(1);
    expect(await jobsOf(saleId)).toHaveLength(2);
  });

  it("stops resending once the runner asks it to stop", async () => {
    const { saleId, printerId } = await issued();
    await receiptJob(saleId, printerId, givenUpAt(11));
    const stopped = new AbortController();
    stopped.abort();
    expect(await startFreshRounds(suite.db, layOut, NODE, NOW, log, stopped.signal)).toEqual({
      resent: [],
      nextDueAt: null,
    });
    const job = owedReceiptJob({
      db: suite.db,
      layOutSaleReceipt: layOut,
      backend: unusedBackend,
      cfg: nodeCfg,
      isPrimary: () => true,
      log,
    });
    expect(await job.pass({ now: NOW, signal: stopped.signal })).toEqual({ nextDueAt: null });
    expect(await jobsOf(saleId)).toHaveLength(1);
  });

  /** The suite's database, calling `onWriteLock` each time a transaction asks for the write lock. */
  const watching = (onWriteLock: () => void) =>
    new Proxy(suite.db, {
      get(target, key) {
        if (key === "withWriteLock")
          return (fn: () => Promise<unknown>) => {
            onWriteLock();
            return target.withWriteLock(fn);
          };
        const value: unknown = Reflect.get(target, key, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });

  /**
   * Holds the write lock until the round has read its candidates and asked for the lock, then runs
   * `meanwhile` inside the held transaction before letting the round in.
   */
  async function raceTheRound(
    meanwhile: (tx: Transaction) => Promise<void>,
    signal?: AbortSignal,
  ): Promise<string[]> {
    let holding!: () => void;
    const holds = new Promise<void>((resolve) => (holding = resolve));
    let asked!: () => void;
    const asking = new Promise<void>((resolve) => (asked = resolve));
    const holder = withTransaction(suite.db, async (tx) => {
      holding();
      await asking;
      await meanwhile(tx);
    });
    await holds;
    warnings = [];
    const round = startFreshRounds(watching(asked), layOut, NODE, NOW, log, signal);
    await holder;
    return (await round).resent;
  }

  it("resends nothing once stopped while it waited for the write lock", async () => {
    const { saleId, printerId } = await issued();
    await receiptJob(saleId, printerId, givenUpAt(11));
    const stop = new AbortController();
    expect(await raceTheRound(async () => stop.abort(), stop.signal)).toEqual([]);
    expect(warnings).toEqual([]);
    expect(await jobsOf(saleId)).toHaveLength(1);
  });

  it("leaves a candidate that a newer original replaced while it waited for the write lock", async () => {
    const { saleId, printerId } = await issued();
    const first = await receiptJob(saleId, printerId, givenUpAt(11));
    expect(
      await raceTheRound(async (tx) => {
        const { jobId } = await enqueuePrintJob(tx, printerId, new Uint8Array([27, 64]), null, {
          saleId,
          receiptCopy: false,
        });
        await tx
          .update(printJobs)
          .set({ ...givenUpAt(1), resendOf: first })
          .where(eq(printJobs.id, jobId));
      }),
    ).toEqual([]);
    expect(warnings).toEqual([]);
    expect(await jobsOf(saleId)).toHaveLength(2);
  });

  it.each([
    [
      "its original was then emailed",
      async (saleId: string) => delivery(saleId, { medium: "email", status: "sent" }),
    ],
    [
      "its party then left without paying",
      async (saleId: string, billId: string, partyId: string) => {
        const [sale] = await suite.db.select().from(sales).where(eq(sales.id, saleId));
        await suite.db.insert(unpaidDepartures).values({
          partyId,
          workingOrderId: billId,
          saleId,
          amount: sale!.total,
          reopenings: 0,
          reason: "Left without paying",
          recordedBy: STAFF,
          authorizedBy: STAFF,
          source: "device",
          deviceId: sale!.deviceId,
        });
      },
    ],
  ] as const)(
    "takes no write lock for a given-up original whose sale no longer owes it: %s",
    async (_, settle) => {
      const { saleId, billId, partyId, printerId } = await issued();
      await receiptJob(saleId, printerId, givenUpAt(11));
      await settle(saleId, billId, partyId);
      let locks = 0;
      expect(
        await startFreshRounds(
          watching(() => locks++),
          layOut,
          NODE,
          NOW,
          log,
        ),
      ).toEqual({
        resent: [],
        nextDueAt: null,
      });
      expect(locks).toBe(0);
    },
  );

  it("says when the next given-up original falls due, and nothing when none waits", async () => {
    const { saleId, printerId } = await issued();
    expect(await startFreshRounds(suite.db, layOut, NODE, NOW, log)).toEqual({
      resent: [],
      nextDueAt: null,
    });
    await receiptJob(saleId, printerId, givenUpAt(7));
    expect(await startFreshRounds(suite.db, layOut, NODE, NOW, log)).toEqual({
      resent: [],
      nextDueAt: new Date(NOW.getTime() + 3 * 60_000),
    });
  });

  it("looks again in a minute after a resend that failed", async () => {
    const { saleId, printerId } = await issued();
    await receiptJob(saleId, printerId, { ...givenUpAt(11), payload: new Uint8Array() });
    expect(await startFreshRounds(suite.db, layOut, NODE, NOW, log)).toEqual({
      resent: [],
      nextDueAt: NOW,
    });
  });

  it("leaves a sale that no longer owes its original", async () => {
    const { saleId, printerId } = await issued();
    await receiptJob(saleId, printerId, givenUpAt(11));
    await delivery(saleId, { medium: "email", status: "unknown" });
    await leftAlone(saleId);
  });

  it("resends only the newest of a sale's given-up originals, on that job's printer", async () => {
    const { saleId, printerId } = await issued();
    const elsewhere = await withTransaction(suite.db, async (tx) =>
      createPrinter(tx, { name: "Bar", transport: "network_tcp", host: "barra.test" }),
    );
    const first = await receiptJob(saleId, printerId, givenUpAt(30));
    await receiptJob(saleId, elsewhere.id, { ...givenUpAt(20), resendOf: first });
    const resent = await run();
    expect(resent).toHaveLength(1);
    const jobs = await jobsOf(saleId);
    expect(jobs).toHaveLength(3);
    expect(jobs.find((job) => job.id === resent[0])).toMatchObject({
      printerId: elsewhere.id,
      resendOf: first,
      status: "queued",
    });
  });

  it("takes the last original made as the newest, even after the clock stepped back", async () => {
    const { saleId, printerId } = await issued();
    const elsewhere = await withTransaction(suite.db, async (tx) =>
      createPrinter(tx, { name: "Terrace", transport: "network_tcp", host: "terrace.test" }),
    );
    const first = await receiptJob(saleId, printerId, {
      ...givenUpAt(30),
      createdAt: minutesAgo(40),
    });
    await receiptJob(saleId, elsewhere.id, {
      ...givenUpAt(20),
      resendOf: first,
      createdAt: minutesAgo(90),
    });
    const [resent] = await run();
    const jobs = await jobsOf(saleId);
    expect(jobs).toHaveLength(3);
    expect(jobs.find((job) => job.id === resent)).toMatchObject({ printerId: elsewhere.id });
  });

  it("logs a resend that fails and carries on with the next sale", async () => {
    const { saleId, printerId } = await issued();
    await receiptJob(saleId, printerId, { ...givenUpAt(11), payload: new Uint8Array() });
    const [first] = await suite.db.select().from(sales).where(eq(sales.id, saleId));
    const [next] = await suite.db
      .insert(sales)
      .values({ ...first!, id: randomUUID(), invoiceNumber: 2, workingOrderId: null })
      .returning({ id: sales.id });
    await receiptJob(next!.id, printerId, givenUpAt(11));
    const resent = await run();
    expect(warnings).toEqual(["receipt.fresh_round_failed"]);
    expect(resent).toHaveLength(1);
    expect(await jobsOf(next!.id)).toHaveLength(2);
    expect(await jobsOf(saleId)).toHaveLength(1);
  });

  it("resends a full invoice's tracked original with no person", async () => {
    const { saleId, printerId } = await issued({
      counterpartyTaxId: "B12345674",
      counterpartyLegalName: "Customer SL",
    });
    const first = await receiptJob(saleId, printerId, givenUpAt(11));
    await delivery(saleId, {
      medium: "receipt",
      status: "failed",
      printJobId: first,
      printerId,
      failureCode: "printer_refused",
    });
    const [resent] = await run();
    const rows = await suite.db
      .select()
      .from(invoiceDeliveries)
      .where(eq(invoiceDeliveries.printJobId, resent!));
    expect(rows).toEqual([
      expect.objectContaining({
        medium: "receipt",
        designation: "original",
        status: "queued",
        personId: null,
        generation: 2,
      }),
    ]);
  });
});

describe("owedReceiptJob", () => {
  it("runs on the primary only, at most once a minute, woken by what can make a receipt owed", async () => {
    let primary = false;
    const job = owedReceiptJob({
      db: suite.db,
      layOutSaleReceipt: layOut,
      backend: unusedBackend,
      cfg: nodeCfg,
      isPrimary: () => primary,
      log: () => {},
    });
    expect(job).toMatchObject({
      name: "receipt.owed",
      minSleepMs: 60_000,
      maxSleepMs: 60 * 60_000,
      wakeOn: [
        "print_jobs",
        "printers",
        "invoice_deliveries",
        "sales",
        "devices",
        "device_profiles",
      ],
    });
    expect(job.applies()).toBe(false);
    primary = true;
    expect(job.applies()).toBe(true);
  });

  it("starts a fresh round on each pass", async () => {
    const { saleId, printerId } = await issued();
    await receiptJob(saleId, printerId, {
      ...GIVEN_UP,
      claimedAt: AT,
    });
    const job = owedReceiptJob({
      db: suite.db,
      layOutSaleReceipt: layOut,
      backend: unusedBackend,
      cfg: nodeCfg,
      isPrimary: () => true,
      log: () => {},
    });
    expect(
      await job.pass({
        now: new Date(Date.parse(AT) + 11 * 60_000),
        signal: new AbortController().signal,
      }),
    ).toEqual({ nextDueAt: null });
    expect(
      await suite.db.select().from(printJobs).where(eq(printJobs.saleId, saleId)),
    ).toHaveLength(2);
  });
});

it("finds candidates through the issued-time index, and checks unpaid departures by the bill's key", async () => {
  const plan = await withTransaction(suite.db, async (tx) => {
    const rows = await tx.execute<{ detail: string }>(
      sql`explain query plan ${givenUpOriginals(tx, NODE, new Date(AT)).getSQL()}`,
    );
    return rows.rows.map((row) => row.detail);
  });
  const joined = plan.indexOf("SEARCH print_jobs USING INDEX print_jobs_sale_id_idx (sale_id=?)");
  expect(plan[0]).toBe("SEARCH sales USING INDEX sales_issued_idx (issued_at>?)");
  expect(plan[1]).toBe(
    "SEARCH invoice_series EXISTS USING INDEX sqlite_autoindex_invoice_series_1 (id=?)",
  );
  expect(joined).toBe(2);
  expect(plan.filter((step) => step.startsWith("SCAN"))).toEqual([]);
  expect(plan).toContain(
    "SEARCH unpaid_departures USING INDEX unpaid_departures_working_order_key (working_order_id=?)",
  );
});

it("finds owed sales through the issued-time index, and scans neither print jobs nor unpaid departures", async () => {
  const plan = await withTransaction(suite.db, async (tx) => {
    const rows = await tx.execute<{ detail: string }>(
      sql`explain query plan ${owedSales(tx, NODE, new Date(AT)).getSQL()}`,
    );
    return rows.rows.map((row) => row.detail);
  });
  expect(plan[0]).toBe("SEARCH sales USING INDEX sales_issued_idx (issued_at>?)");
  expect(plan.filter((step) => step.startsWith("SCAN"))).toEqual([]);
  expect(plan).toContain("SEARCH owed_original_job USING INDEX print_jobs_sale_id_idx (sale_id=?)");
  expect(plan).toContain(
    "SEARCH unpaid_departures USING INDEX unpaid_departures_working_order_key (working_order_id=?)",
  );
});

it("finds missed receipts through the issued-time index, bounded at both ends, and scans nothing", async () => {
  const plan = await withTransaction(suite.db, async (tx) => {
    const rows = await tx.execute<{ detail: string }>(
      sql`explain query plan ${missedReceipts(tx, new Date(AT)).getSQL()}`,
    );
    return rows.rows.map((row) => row.detail);
  });
  expect(plan[0]).toBe("SEARCH sales USING INDEX sales_issued_idx (issued_at>? AND issued_at<?)");
  expect(plan.filter((step) => step.startsWith("SCAN"))).toEqual([]);
});

it("reads one sale again by its id, and one given-up original by the job's id then its sale's", async () => {
  const plans = await withTransaction(suite.db, async (tx) => {
    const planOf = async (query: { getSQL(): ReturnType<typeof sql> }) =>
      (await tx.execute<{ detail: string }>(sql`explain query plan ${query.getSQL()}`)).rows.map(
        (row) => row.detail,
      );
    return {
      sale: await planOf(owedSales(tx, NODE, new Date(AT), "sale")),
      job: await planOf(givenUpOriginals(tx, NODE, new Date(AT), "job")),
    };
  });
  expect(plans.sale[0]).toBe("SEARCH sales USING INDEX sqlite_autoindex_sales_1 (id=?)");
  expect(plans.job[0]).toBe("SEARCH print_jobs USING INDEX sqlite_autoindex_print_jobs_1 (id=?)");
  expect(plans.job).toContain("SEARCH sales USING INDEX sqlite_autoindex_sales_1 (id=?)");
  expect([...plans.sale, ...plans.job].filter((step) => step.startsWith("SCAN"))).toEqual([]);
  expect([...plans.sale, ...plans.job].filter((step) => step.includes("sales_issued_idx"))).toEqual(
    [],
  );
});

describe("printOwedTickets", () => {
  let backend: FiscalBackend;
  let warnings: { message: string; params: unknown }[] = [];
  const log: Logger = (level, message, params) => {
    if (level === "warn") warnings.push({ message, params });
  };
  const PRINTS = CAPABILITY_FLAGS.filter((flag) => flag !== "open-cash-drawer");

  /**
   * The bill venue's first till, its profile allowing only `capabilities`, on a receipt printer of
   * its own unless `printer` is false. A sale is a table bill paid in cash on that till; `close` is
   * its window's close request (Done).
   */
  async function till({
    printer = true,
    capabilities = PRINTS,
  }: { printer?: boolean; capabilities?: readonly string[] } = {}) {
    const venue = await provisionBillVenue(suite.db);
    backend = venue.backend;
    const { cfg, deviceId, operatorId } = venue;
    const [device] = await suite.db
      .select({ profileId: devices.deviceProfileId })
      .from(devices)
      .where(eq(devices.id, deviceId));
    await suite.db
      .update(deviceProfiles)
      .set({ capabilities: [...capabilities] })
      .where(eq(deviceProfiles.id, device!.profileId!));
    await suite.db.update(devices).set({ receiptPrinterId: null }).where(eq(devices.id, deviceId));
    const newPrinter = () =>
      withTransaction(suite.db, async (tx) => {
        const { id } = await createPrinter(tx, {
          name: "Recibos",
          transport: "network_tcp",
          host: `recibos-${randomUUID()}.test`,
        });
        await tx.update(devices).set({ receiptPrinterId: id }).where(eq(devices.id, deviceId));
        return id;
      });
    const printerId = printer ? await newPrinter() : null;
    async function ring() {
      const orderId = await tabWith(venue, "Croquettes");
      expect((await cashPayment(venue, venue.cookie, orderId, "10.00")).status).toBe(200);
      const [sale] = await suite.db.select().from(sales).where(eq(sales.workingOrderId, orderId));
      return { orderId, saleId: sale!.id, sale: sale!, issuedAt: Date.parse(sale!.issuedAt) };
    }
    const close = async (orderId: string) => {
      const res = await send(venue.app, venue.cookie, "POST", `/api/sales/${orderId}/receipt`, {
        ifOwed: true,
      });
      expect(res.status).toBe(200);
    };
    return { venue, cfg, deviceId, printerId, operatorId, newPrinter, ring, close };
  }

  const after = (sale: { issuedAt: number }, minutes: number) =>
    new Date(sale.issuedAt + minutes * 60_000);
  const pass = (
    cfg: TradingContext,
    at: Date,
    deps: { db?: typeof suite.db; backend?: FiscalBackend } = {},
  ) => {
    warnings = [];
    return printOwedTickets(
      { db: deps.db ?? suite.db, backend: deps.backend ?? backend, cfg, log },
      at,
    );
  };
  /** The sales the pass takes as candidates at `at`. */
  const owedAt = async (cfg: TradingContext, at: Date) =>
    (await owedSales(suite.db, cfg.nodeId, at)).map((row) => row.saleId);
  const jobsOf = (saleId: string) =>
    suite.db
      .select({
        id: printJobs.id,
        printerId: printJobs.printerId,
        receiptCopy: printJobs.receiptCopy,
        status: printJobs.status,
        payload: printJobs.payload,
      })
      .from(printJobs)
      .where(eq(printJobs.saleId, saleId));
  const shape = async (saleId: string) =>
    (await jobsOf(saleId)).map(({ printerId, receiptCopy, status }) => ({
      printerId,
      receiptCopy,
      status,
    }));

  it("prints the original 10 minutes after a sale whose close request never came", async () => {
    const { cfg, printerId, ring } = await till();
    const sale = await ring();
    expect((await pass(cfg, after(sale, 9))).queued).toEqual([]);
    expect(await jobsOf(sale.saleId)).toEqual([]);
    expect((await pass(cfg, after(sale, 10))).queued).toEqual([sale.saleId]);
    expect((await pass(cfg, after(sale, 11))).queued).toEqual([]);
    expect(await shape(sale.saleId)).toEqual([{ printerId, receiptCopy: false, status: "queued" }]);
    expect(warnings).toEqual([]);
  });

  it("prints the original after an email sent before Done failed", async () => {
    const { cfg, printerId, operatorId, ring } = await till();
    const sale = await ring();
    await delivery(sale.saleId, {
      medium: "email",
      status: "failed",
      failureCode: "transport_failed",
      personId: operatorId,
    });
    expect((await pass(cfg, after(sale, 10))).queued).toEqual([sale.saleId]);
    expect(await shape(sale.saleId)).toEqual([{ printerId, receiptCopy: false, status: "queued" }]);
  });

  it("prints the original after a failed email, though a copy has printed", async () => {
    const { cfg, printerId, operatorId, ring } = await till();
    const sale = await ring();
    await delivery(sale.saleId, { medium: "email", status: "failed", personId: operatorId });
    await receiptJob(sale.saleId, printerId!, { status: "done" }, true);
    expect((await pass(cfg, after(sale, 10))).queued).toEqual([sale.saleId]);
  });

  it.each(["queued", "sending", "sent", "unknown"] as const)(
    "prints nothing while an original email is %s",
    async (status) => {
      const { cfg, operatorId, ring } = await till();
      const sale = await ring();
      await delivery(sale.saleId, { medium: "email", status, personId: operatorId });
      expect((await pass(cfg, after(sale, 10))).queued).toEqual([]);
      expect((await pass(cfg, after(sale, 23 * 60))).queued).toEqual([]);
      expect(warnings).toEqual([]);
      expect(await jobsOf(sale.saleId)).toEqual([]);
    },
  );

  it("prints once the device is given a receipt printer, and nothing for a sale over 24 hours old", async () => {
    const { cfg, newPrinter, ring } = await till({ printer: false });
    const sale = await ring();
    expect((await pass(cfg, after(sale, 10))).queued).toEqual([]);
    const printerId = await newPrinter();
    expect((await pass(cfg, after(sale, 24 * 60 + 1))).queued).toEqual([]);
    expect(await jobsOf(sale.saleId)).toEqual([]);
    expect((await pass(cfg, after(sale, 11))).queued).toEqual([sale.saleId]);
    expect(await shape(sale.saleId)).toEqual([{ printerId, receiptCopy: false, status: "queued" }]);
    expect(warnings).toEqual([]);
  });

  it("queues on a switched-off printer, which prints when switched on", async () => {
    const { cfg, printerId, ring } = await till();
    await withTransaction(suite.db, (tx) => updatePrinter(tx, printerId!, { active: false }));
    const sale = await ring();
    expect((await pass(cfg, after(sale, 10))).queued).toEqual([sale.saleId]);
    expect(await shape(sale.saleId)).toEqual([{ printerId, receiptCopy: false, status: "queued" }]);
    await suite.db.insert(printAgents).values({ id: "agent-one", name: "Agent", tokenHash: "x" });
    const claim = () =>
      withTransaction(suite.db, (tx) => claimPrintJobs(tx, "agent-one", { visibleKeys: [] }));
    expect(await claim()).toEqual([]);
    await withTransaction(suite.db, (tx) => updatePrinter(tx, printerId!, { active: true }));
    expect((await claim()).map((job) => job.printer_id)).toEqual([printerId]);
  });

  it("leaves a sale whose original was ended by a deleted printer", async () => {
    const { cfg, printerId, newPrinter, ring, close } = await till();
    const sale = await ring();
    await close(sale.orderId);
    await withTransaction(suite.db, (tx) => deletePrinter(tx, printerId!));
    await newPrinter();
    expect(await owes(sale.saleId)).toBe(true);
    expect(await owedAt(cfg, after(sale, 11))).toEqual([]);
    expect((await pass(cfg, after(sale, 11))).queued).toEqual([]);
    expect(warnings).toEqual([]);
    expect(await shape(sale.saleId)).toEqual([{ printerId, receiptCopy: false, status: "failed" }]);
  });

  it("leaves a bill whose party left without paying", async () => {
    const { venue, cfg, ring, newPrinter } = await till({ printer: false });
    const party = await seatedWith(venue, "Croquettes");
    const left = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/parties/${party.partyId}/unpaid-departure`,
      {
        billId: party.tabId,
        expectedEdits: await withTransaction(suite.db, (tx) =>
          closingEditsForTest(tx, party.partyId),
        ),
        expectedPartyRevision: party.revision,
        reason: "Guests left",
        override: { personId: venue.adminId, pin: "1234" },
      },
    );
    expect(left.status).toBe(200);
    await newPrinter();
    const [walkout] = await suite.db
      .select({ id: sales.id, issuedAt: sales.issuedAt })
      .from(sales)
      .where(eq(sales.workingOrderId, party.tabId));
    const paid = await ring();
    const at = after({ issuedAt: Date.parse(walkout!.issuedAt) }, 11);
    expect(await owedAt(cfg, at)).toEqual([paid.saleId]);
    expect((await pass(cfg, after(paid, 11))).queued).toEqual([paid.saleId]);
    expect(await jobsOf(walkout!.id)).toEqual([]);
  });

  it("names only the sale it is asked about", async () => {
    const { cfg, ring } = await till();
    const sale = await ring();
    const other = await ring();
    const at = after(other, 11);
    expect(await owedAt(cfg, at)).toEqual(expect.arrayContaining([sale.saleId, other.saleId]));
    expect(
      (await owedSales(suite.db, cfg.nodeId, at, sale.saleId)).map((row) => row.saleId),
    ).toEqual([sale.saleId]);
    expect(await owedSales(suite.db, cfg.nodeId, at, "no-such-sale")).toEqual([]);
  });

  it("leaves a device whose profile may not print receipts", async () => {
    const { cfg, ring } = await till({
      capabilities: PRINTS.filter((flag) => flag !== "print-receipt"),
    });
    const sale = await ring();
    expect((await pass(cfg, after(sale, 11))).queued).toEqual([]);
    expect(warnings).toEqual([]);
    expect(await jobsOf(sale.saleId)).toEqual([]);
  });

  /** The database, running `change` once after the pass's candidate read and before its write. */
  function changedBeforeWrite(change: () => Promise<unknown>) {
    const state = { ran: false };
    const db = new Proxy(suite.db, {
      get(target, key) {
        if (key === "withWriteLock")
          return async (fn: () => Promise<unknown>) => {
            if (!state.ran) {
              state.ran = true;
              await change();
            }
            return target.withWriteLock(fn);
          };
        const value: unknown = Reflect.get(target, key, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    return { db, state };
  }

  it("Done between the pass's read and its write leaves one original", async () => {
    const { cfg, printerId, ring, close } = await till();
    const sale = await ring();
    const { db, state } = changedBeforeWrite(() => close(sale.orderId));
    expect((await pass(cfg, after(sale, 11), { db })).queued).toEqual([]);
    expect(state.ran).toBe(true);
    expect(warnings).toEqual([]);
    expect(await shape(sale.saleId)).toEqual([{ printerId, receiptCopy: false, status: "queued" }]);
  });

  it("a profile that stops printing receipts between the pass's read and its write prints nothing", async () => {
    const { cfg, deviceId, ring } = await till();
    const sale = await ring();
    const { db, state } = changedBeforeWrite(async () => {
      const [device] = await suite.db
        .select({ profileId: devices.deviceProfileId })
        .from(devices)
        .where(eq(devices.id, deviceId));
      await suite.db
        .update(deviceProfiles)
        .set({ capabilities: PRINTS.filter((flag) => flag !== "print-receipt") })
        .where(eq(deviceProfiles.id, device!.profileId!));
    });
    expect((await pass(cfg, after(sale, 11), { db })).queued).toEqual([]);
    expect(state.ran).toBe(true);
    expect(warnings).toEqual([]);
    expect(await jobsOf(sale.saleId)).toEqual([]);
  });

  it("a series retired between the pass's read and its write prints nothing", async () => {
    const { cfg, ring } = await till();
    const sale = await ring();
    const { db, state } = changedBeforeWrite(() =>
      suite.db
        .update(invoiceSeries)
        .set({ retiredAt: new Date(AT) })
        .where(eq(invoiceSeries.id, sale.sale.seriesId)),
    );
    expect((await pass(cfg, after(sale, 11), { db })).queued).toEqual([]);
    expect(state.ran).toBe(true);
    expect(warnings).toEqual([]);
    expect(await jobsOf(sale.saleId)).toEqual([]);
  });

  it("a full invoice whose A4 page failed prints on the receipt printer, enrolled with no person", async () => {
    const { venue, cfg, printerId, operatorId } = await till();
    await suite.db.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
    const orderId = await tabWith(venue, "Croquettes");
    await setOrderInvoiceChoice(venue.db, venue.backend, venue.cfg, orderId, {
      revision: (await billRow(venue, orderId)).revision,
      invoiceType: "F1",
      recipient: ACME,
      operatorId,
      expectedEdit: await withTransaction(suite.db, (tx) => readBillEditState(tx, orderId)),
    });
    expect((await cashPayment(venue, venue.cookie, orderId, "10.00")).status).toBe(200);
    const [{ id: saleId, taxId }] = await suite.db
      .select({ id: sales.id, taxId: sales.counterpartyTaxId })
      .from(sales)
      .where(eq(sales.workingOrderId, orderId));
    expect(taxId).toBe(ACME.taxId);
    const page = await withTransaction(suite.db, async (tx) =>
      reserveInvoiceDelivery(tx, saleId, {
        medium: "a4",
        pagePrinterId: await insertA4Printer(tx),
        personId: operatorId,
        requestKey: randomUUID(),
      }),
    );
    await suite.db
      .update(invoiceDeliveries)
      .set({ status: "failed", failureCode: "printer_refused" })
      .where(eq(invoiceDeliveries.id, page.id));
    const [sale] = await suite.db.select().from(sales).where(eq(sales.id, saleId));
    expect((await pass(cfg, after({ issuedAt: Date.parse(sale!.issuedAt) }, 11))).queued).toEqual([
      saleId,
    ]);
    const [job] = await suite.db
      .select()
      .from(printJobs)
      .where(and(eq(printJobs.saleId, saleId), eq(printJobs.kind, "document")));
    expect(job).toMatchObject({ printerId, receiptCopy: false, status: "queued" });
    expect(
      await suite.db
        .select({
          medium: invoiceDeliveries.medium,
          designation: invoiceDeliveries.designation,
          status: invoiceDeliveries.status,
          personId: invoiceDeliveries.personId,
        })
        .from(invoiceDeliveries)
        .where(eq(invoiceDeliveries.printJobId, job!.id)),
    ).toEqual([{ medium: "receipt", designation: "original", status: "queued", personId: null }]);
  });

  /** A till whose invoice printer is the receipt printer "Bar", and a paid bill, a full invoice
   * unless `invoiceType` says otherwise, whose receipt-paper choice `savedOn` saved. */
  async function fullInvoiceOnBar(
    printer: boolean,
    savedOn: "elsewhere" | "payer",
    invoiceType: "F1" | "F2" = "F1",
  ) {
    const made = await till({ printer });
    const { venue, deviceId, operatorId } = made;
    await suite.db.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
    const bar = await withTransaction(suite.db, async (tx) => {
      const { id } = await createPrinter(tx, {
        name: "Bar",
        transport: "network_tcp",
        host: `bar-${randomUUID()}.test`,
      });
      await tx.update(devices).set({ invoicePrinterId: id }).where(eq(devices.id, deviceId));
      return id;
    });
    const orderId = await tabWith(venue, "Croquettes");
    await setOrderInvoiceChoice(venue.db, venue.backend, venue.cfg, orderId, {
      revision: (await billRow(venue, orderId)).revision,
      invoiceType,
      recipient: invoiceType === "F1" ? ACME : null,
      delivery: { medium: "receipt" },
      operatorId,
      expectedEdit: await withTransaction(suite.db, (tx) => readBillEditState(tx, orderId)),
    });
    const saver = savedOn === "payer" ? deviceId : (await seedDevice(suite.db)).deviceId;
    await suite.db
      .update(workingOrders)
      .set({ invoiceDelivery: { medium: "receipt", deviceId: saver } })
      .where(eq(workingOrders.id, orderId));
    expect((await cashPayment(venue, venue.cookie, orderId, "10.00")).status).toBe(200);
    const [sale] = await suite.db.select().from(sales).where(eq(sales.workingOrderId, orderId));
    return { ...made, bar, sale: sale! };
  }

  it.each([
    ["with", true],
    ["without", false],
  ] as const)(
    "prints a full invoice saved on another device on the paying device's receipt invoice printer, %s a receipt printer",
    async (_, printer) => {
      const { cfg, bar, sale } = await fullInvoiceOnBar(printer, "elsewhere");
      expect((await pass(cfg, after({ issuedAt: Date.parse(sale.issuedAt) }, 11))).queued).toEqual([
        sale.id,
      ]);
      expect(await shape(sale.id)).toEqual([
        { printerId: bar, receiptCopy: false, status: "queued" },
      ]);
    },
  );

  it("leaves a simplified invoice, and a full invoice it saved itself, on a device whose only printer is its receipt invoice printer, without asking for the write lock", async () => {
    const { cfg, sale, ring } = await fullInvoiceOnBar(false, "payer");
    const simplified = await ring();
    const { db, state } = changedBeforeWrite(async () => {});
    const at = after({ issuedAt: Math.max(Date.parse(sale.issuedAt), simplified.issuedAt) }, 11);
    expect(await owedAt(cfg, at)).toEqual(expect.arrayContaining([sale.id, simplified.saleId]));
    expect((await pass(cfg, at, { db })).queued).toEqual([]);
    expect(state.ran).toBe(false);
    expect(await shape(sale.id)).toEqual([]);
  });

  it("leaves a simplified invoice whose receipt-paper choice another device saved on a device whose only printer is its receipt invoice printer, without asking for the write lock", async () => {
    const { cfg, sale } = await fullInvoiceOnBar(false, "elsewhere", "F2");
    expect(sale.counterpartyTaxId).toBeNull();
    const [order] = await suite.db
      .select({ delivery: workingOrders.invoiceDelivery })
      .from(workingOrders)
      .where(eq(workingOrders.id, sale.workingOrderId!));
    expect(order!.delivery).toMatchObject({ medium: "receipt" });
    const { db, state } = changedBeforeWrite(async () => {});
    const at = after({ issuedAt: Date.parse(sale.issuedAt) }, 11);
    expect(await owedAt(cfg, at)).toContain(sale.id);
    expect((await pass(cfg, at, { db })).queued).toEqual([]);
    expect(state.ran).toBe(false);
    expect(await shape(sale.id)).toEqual([]);
  });

  /** A till, its own receipt printer unless `printer` is false, listing the receipt printer "Bar"
   * (not its default), and a full invoice the till saved on Bar and was paid for in cash. */
  async function billSavedOnBar({ printer = true }: { printer?: boolean } = {}) {
    const made = await till({ printer });
    const { venue, cfg, operatorId } = made;
    await suite.db.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
    const bar = await withTransaction(suite.db, async (tx) => {
      const { id } = await createPrinter(tx, {
        name: "Bar",
        transport: "network_tcp",
        host: `bar-${randomUUID()}.test`,
      });
      const [device] = await tx
        .select({ profileId: devices.deviceProfileId })
        .from(devices)
        .where(eq(devices.id, venue.deviceId));
      await listInvoicePrinter(tx, {
        profileId: device!.profileId,
        printerId: id,
        isDefault: false,
      });
      return id;
    });
    const orderId = await tabWith(venue, "Croquettes");
    const device = { ...cfg, origin: deviceOrigin(venue.deviceId) };
    await setOrderInvoiceChoice(venue.db, venue.backend, device, orderId, {
      revision: (await billRow(venue, orderId)).revision,
      invoiceType: "F1",
      recipient: ACME,
      delivery: { medium: "receipt", printerId: bar },
      operatorId,
      expectedEdit: await withTransaction(suite.db, (tx) => readBillEditState(tx, orderId)),
    });
    expect((await cashPayment(venue, venue.cookie, orderId, "10.00")).status).toBe(200);
    const [sale] = await suite.db.select().from(sales).where(eq(sales.workingOrderId, orderId));
    return { ...made, bar, sale: sale! };
  }

  it.each([
    ["switched on", false],
    ["switched off, with the device's own receipt printer switched off too", true],
  ] as const)(
    "queues the owed original of a full invoice saved on the receipt printer Bar, %s",
    async (_name, off) => {
      const { cfg, printerId, bar, sale } = await billSavedOnBar();
      if (off)
        await suite.db
          .update(printers)
          .set({ active: false })
          .where(inArray(printers.id, [bar, printerId!]));
      expect((await pass(cfg, after({ issuedAt: Date.parse(sale.issuedAt) }, 11))).queued).toEqual([
        sale.id,
      ]);
      expect(await shape(sale.id)).toEqual([
        { printerId: off ? printerId : bar, receiptCopy: false, status: "queued" },
      ]);
    },
  );

  it("queues the owed original of a full invoice saved on Bar by a till with no receipt printer of its own", async () => {
    const { cfg, bar, sale } = await billSavedOnBar({ printer: false });
    expect((await pass(cfg, after({ issuedAt: Date.parse(sale.issuedAt) }, 11))).queued).toEqual([
      sale.id,
    ]);
    expect(await shape(sale.id)).toEqual([
      { printerId: bar, receiptCopy: false, status: "queued" },
    ]);
  });

  it("leaves the original of a full invoice saved on a switched-off Bar by a till with no receipt printer, without asking for the write lock, until the till gets one", async () => {
    const { cfg, bar, sale, newPrinter } = await billSavedOnBar({ printer: false });
    await suite.db.update(printers).set({ active: false }).where(eq(printers.id, bar));
    const at = after({ issuedAt: Date.parse(sale.issuedAt) }, 11);
    const { db, state } = changedBeforeWrite(async () => {});
    expect(await owedAt(cfg, at)).toEqual([sale.id]);
    expect(await pass(cfg, at, { db })).toEqual({ queued: [], nextDueAt: null });
    expect(state.ran).toBe(false);
    expect(warnings).toEqual([]);
    expect(await shape(sale.id)).toEqual([]);
    const printerId = await newPrinter();
    expect((await pass(cfg, at)).queued).toEqual([sale.id]);
    expect(await shape(sale.id)).toEqual([{ printerId, receiptCopy: false, status: "queued" }]);
  });

  it("prints the same bytes as the close request", async () => {
    const { cfg, deviceId, ring } = await till();
    const sale = await ring();
    await printSaleReceipt(
      { db: suite.db, backend },
      { ...cfg, origin: deviceOrigin(deviceId) },
      sale.orderId,
      "owed",
    );
    const [asked] = await jobsOf(sale.saleId);
    await suite.db.delete(printJobs).where(eq(printJobs.id, asked!.id));
    expect((await pass(cfg, after(sale, 11))).queued).toEqual([sale.saleId]);
    const [unasked] = await jobsOf(sale.saleId);
    expect(unasked!.id).not.toBe(asked!.id);
    expect(Buffer.from(unasked!.payload!)).toEqual(Buffer.from(asked!.payload!));
  });

  /** The sale's original as the till's close request queued it, given up 11 minutes before `at`. */
  async function givenUp(saleId: string, at: Date) {
    await suite.db
      .update(printJobs)
      .set({ ...GIVEN_UP, claimedAt: new Date(at.getTime() - 11 * 60_000).toISOString() })
      .where(eq(printJobs.saleId, saleId));
  }

  it.each([
    [
      "under a series a restore retired",
      async (cfg: TradingContext, seriesId: string, at: Date) => {
        await suite.db
          .update(invoiceSeries)
          .set({ retiredAt: new Date(at.getTime() - 60_000) })
          .where(eq(invoiceSeries.id, seriesId));
        return cfg;
      },
    ],
    [
      "another node recorded",
      async (cfg: TradingContext) => ({ ...cfg, nodeId: brandNodeId(randomUUID()) }),
    ],
  ] as const)("leaves a sale %s, and its given-up original", async (_, elsewhere) => {
    const { cfg, ring, close } = await till();
    const sale = await ring();
    const other = await ring();
    await close(other.orderId);
    const at = after(other, 30);
    await givenUp(other.saleId, at);
    const seen = await elsewhere(cfg, sale.sale.seriesId, at);
    expect((await pass(seen, at)).queued).toEqual([]);
    expect(await jobsOf(sale.saleId)).toEqual([]);
    expect(await startFreshRounds(suite.db, layOut, seen.nodeId, at, log)).toEqual({
      resent: [],
      nextDueAt: null,
    });
    expect(await jobsOf(other.saleId)).toHaveLength(1);
  });

  /** A copy of `sale` under the next free number, with `values` in place of its own. */
  async function copyOf(
    sale: typeof sales.$inferSelect,
    values: Partial<typeof sales.$inferInsert>,
  ): Promise<string> {
    const [copy] = await suite.db
      .insert(sales)
      .values({ ...sale, id: randomUUID(), invoiceNumber: sale.invoiceNumber + 100, ...values })
      .returning({ id: sales.id });
    return copy!.id;
  }

  /** Pays part of a new bill on a receipt of its own. */
  async function payOwnReceipt(venue: Awaited<ReturnType<typeof provisionBillVenue>>) {
    const orderId = await tabWith(venue, "Croquettes");
    const paid = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${orderId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "1.00",
        method: "cash",
        tendered: "1.00",
        applied: "1.00",
        tip: "0.00",
        ownReceipt: true,
      },
    );
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const [advance] = await suite.db
      .select({ saleId: billAdvances.advanceSaleId })
      .from(billAdvances)
      .where(eq(billAdvances.workingOrderId, orderId));
    return advance!;
  }

  it("prints an advance's own ticket that never printed, with the bytes its payment printed, though its table was renamed since", async () => {
    const { venue, cfg, ring } = await till();
    const sale = await ring();
    const advance = await payOwnReceipt(venue);
    const [printedAtOnce] = await jobsOf(advance.saleId);
    await suite.db.delete(printJobs).where(eq(printJobs.id, printedAtOnce!.id));
    await suite.db.update(diningTables).set({ label: sql`${diningTables.label} || ' renamed'` });

    expect((await pass(cfg, after(sale, 11))).queued).toEqual([sale.saleId, advance.saleId]);
    const [owed] = await jobsOf(advance.saleId);
    expect(owed!.id).not.toBe(printedAtOnce!.id);
    expect(owed!.receiptCopy).toBe(false);
    expect(Buffer.from(owed!.payload!)).toEqual(Buffer.from(printedAtOnce!.payload!));
    expect(warnings).toEqual([]);
  });

  it("leaves a sale with no working order that is not an advance", async () => {
    const { cfg, ring } = await till();
    const sale = await ring();
    const loose = await copyOf(sale.sale, { workingOrderId: null });
    expect(await owedAt(cfg, after(sale, 11))).toEqual([sale.saleId]);
    expect((await pass(cfg, after(sale, 11))).queued).toEqual([sale.saleId]);
    expect(warnings).toEqual([]);
    expect(await jobsOf(loose)).toEqual([]);
  });

  it.each(["business_day_close", "demo_seed"] as const)("leaves a %s sale", async (source) => {
    const { cfg, ring } = await till();
    const sale = await ring();
    const orderId = randomUUID();
    await withTransaction(suite.db, (tx) =>
      createOpenOrder(tx, { ...cfg, origin: jobOrigin("operator_script") }, orderId, [], null),
    );
    const other = await copyOf(sale.sale, { source, deviceId: null, workingOrderId: orderId });
    expect(await owedAt(cfg, after(sale, 11))).toEqual([sale.saleId]);
    expect((await pass(cfg, after(sale, 11))).queued).toEqual([sale.saleId]);
    expect(warnings).toEqual([]);
    expect(await jobsOf(other)).toEqual([]);
  });

  it("resolves a printerless device once for many owed sales", async () => {
    const { cfg, ring } = await till({ printer: false });
    /** The pass's reads, counted as calls on the database, and the write locks it asked for. */
    async function counted(at: Date) {
      let reads = 0;
      let locks = 0;
      const db = new Proxy(suite.db, {
        get(target, key) {
          if (key === "withWriteLock")
            return (fn: () => Promise<unknown>) => {
              locks++;
              return target.withWriteLock(fn);
            };
          const value: unknown = Reflect.get(target, key, target);
          if (typeof value !== "function") return value;
          return (...args: unknown[]) => {
            reads++;
            return (value as (...a: unknown[]) => unknown).apply(target, args);
          };
        },
      });
      expect((await pass(cfg, at, { db })).queued).toEqual([]);
      expect(warnings).toEqual([]);
      return { reads, locks };
    }
    const first = await ring();
    const one = await counted(after(first, 11));
    const rung = [first];
    for (let n = 1; n < 20; n++) rung.push(await ring());
    expect(await counted(after(rung.at(-1)!, 11))).toEqual(one);
    expect(one.locks).toBe(0);
  });

  it("says when a sale issued after the pass's time falls due, as after the clock stepped back", async () => {
    const { cfg, ring } = await till();
    const sale = await ring();
    expect(await pass(cfg, after(sale, -5))).toEqual({ queued: [], nextDueAt: after(sale, 10) });
  });

  it("says when the next sale falls due", async () => {
    const { cfg, ring } = await till();
    expect(await pass(cfg, new Date())).toEqual({ queued: [], nextDueAt: null });
    const sale = await ring();
    expect(await pass(cfg, after(sale, 3))).toEqual({
      queued: [],
      nextDueAt: after(sale, 10),
    });
    const job = owedReceiptJob({
      db: suite.db,
      layOutSaleReceipt: layOut,
      backend,
      cfg,
      isPrimary: () => true,
      log,
    });
    expect(await job.pass({ now: after(sale, 3), signal: new AbortController().signal })).toEqual({
      nextDueAt: after(sale, 10),
    });
  });

  it("logs a failure and carries on", async () => {
    const { cfg, ring } = await till();
    const failing = await ring();
    const next = await ring();
    const broken = Object.create(backend, {
      filedReceiptFor: {
        value: (tx: Transaction, saleId: string) => {
          if (saleId === failing.saleId) throw new Error("no record");
          return backend.filedReceiptFor(
            tx,
            saleId as Parameters<FiscalBackend["filedReceiptFor"]>[1],
          );
        },
      },
    }) as FiscalBackend;
    const answer = await pass(cfg, after(next, 11), { backend: broken });
    expect(answer.queued).toEqual([next.saleId]);
    expect(warnings).toEqual([
      {
        message: "receipt.owed_ticket_failed",
        params: { saleId: failing.saleId, errorCode: expect.any(String) },
      },
    ]);
    expect(await jobsOf(failing.saleId)).toEqual([]);
    expect(await jobsOf(next.saleId)).toHaveLength(1);
  });

  describe("through the job, a day after the sale", () => {
    const HOUR = 60;
    const DAY = 24 * HOUR;
    /** One pass of the job at `at`: the sales it logs as listed. */
    async function look(
      cfg: TradingContext,
      at: Date,
      deps: { db?: typeof suite.db; backend?: FiscalBackend; signal?: AbortSignal } = {},
    ): Promise<unknown[]> {
      const listed: unknown[] = [];
      await owedReceiptJob({
        db: deps.db ?? suite.db,
        layOutSaleReceipt: layOut,
        backend: deps.backend ?? backend,
        cfg,
        isPrimary: () => true,
        log: (_, message, params) => {
          if (message === "receipt.missed") listed.push((params as { saleId: string }).saleId);
        },
      }).pass({ now: at, signal: deps.signal ?? new AbortController().signal });
      return listed;
    }
    const recorded = async () =>
      (
        await suite.db
          .select({
            saleId: invoiceDeliveries.saleId,
            medium: invoiceDeliveries.medium,
            status: invoiceDeliveries.status,
            requestKey: invoiceDeliveries.requestKey,
          })
          .from(invoiceDeliveries)
      ).map(({ saleId, ...row }) => {
        expect(row).toEqual({
          medium: "receipt",
          status: "failed",
          requestKey: `undelivered:${saleId}`,
        });
        return saleId;
      });
    type Till = Awaited<ReturnType<typeof till>>;

    it.each([
      [
        "till lost its printer",
        async ({ deviceId }: Till) => {
          await suite.db
            .update(devices)
            .set({ receiptPrinterId: null })
            .where(eq(devices.id, deviceId));
          return backend;
        },
      ],
      [
        "ticket cannot be laid out",
        async () =>
          Object.create(backend, {
            filedReceiptFor: {
              value: () => {
                throw new Error("no record");
              },
            },
          }) as FiscalBackend,
      ],
    ] as const)("lists once a receipt whose %s", async (_, lose) => {
      const made = await till();
      const sale = await made.ring();
      const left = await lose(made);
      for (const minutes of [10, 23 * HOUR + 59, DAY])
        expect(await look(made.cfg, after(sale, minutes), { backend: left })).toEqual([]);
      expect(await recorded()).toEqual([]);

      expect(await look(made.cfg, after(sale, DAY + 1), { backend: left })).toEqual([sale.saleId]);
      const { db, state } = changedBeforeWrite(async () => {});
      expect(await look(made.cfg, after(sale, DAY + 11), { db, backend: left })).toEqual([]);
      expect(state.ran).toBe(false);
      expect(await recorded()).toEqual([sale.saleId]);
      expect(await jobsOf(sale.saleId)).toEqual([]);
    });

    it.each([
      [
        "of a retired series",
        async (cfg: TradingContext, seriesId: string) => {
          await suite.db
            .update(invoiceSeries)
            .set({ retiredAt: new Date(AT) })
            .where(eq(invoiceSeries.id, seriesId));
          return cfg;
        },
      ],
      [
        "of another box",
        async (cfg: TradingContext) => ({ ...cfg, nodeId: brandNodeId(randomUUID()) }),
      ],
    ] as const)("lists a receipt %s", async (_, elsewhere) => {
      const { cfg, ring } = await till();
      const sale = await ring();
      const seen = await elsewhere(cfg, sale.sale.seriesId);
      expect(await look(seen, after(sale, DAY + 1))).toEqual([sale.saleId]);
      expect(await recorded()).toEqual([sale.saleId]);
    });

    it("lists one the box was off for, and none older than 31 days", async () => {
      const { cfg, ring } = await till();
      const sale = await ring();
      expect(await look(cfg, after(sale, 31 * DAY + 1))).toEqual([]);
      expect(await look(cfg, after(sale, 31 * DAY - 1))).toEqual([sale.saleId]);
    });

    it("prints at 23 hours and lists nothing", async () => {
      const { cfg, printerId, ring } = await till();
      const sale = await ring();
      expect(await look(cfg, after(sale, 23 * HOUR))).toEqual([]);
      expect(await shape(sale.saleId)).toEqual([
        { printerId, receiptCopy: false, status: "queued" },
      ]);
      expect(await look(cfg, after(sale, 25 * HOUR))).toEqual([]);
      expect(await recorded()).toEqual([]);
    });

    it("lists no correction, void, printed copy, print that gave up, day-close or demo sale", async () => {
      const { cfg, printerId, ring } = await till();
      const sale = await ring();
      const newOrder = async () => {
        const orderId = randomUUID();
        await withTransaction(suite.db, (tx) =>
          createOpenOrder(tx, { ...cfg, origin: jobOrigin("operator_script") }, orderId, [], null),
        );
        return orderId;
      };
      let taken = 0;
      const copy = async (values: Partial<typeof sales.$inferInsert> = {}) =>
        copyOf(sale.sale, {
          workingOrderId: await newOrder(),
          invoiceNumber: 500 + taken++,
          ...values,
        });
      const plain = await copy();
      await copy({ correctsSaleId: sale.saleId, correctionReason: "article_80" });
      const voided = await copy();
      await seedVoid(suite.db, { saleId: brandSaleId(voided) }, AT);
      await receiptJob(await copy(), printerId!, { status: "done" }, true);
      await receiptJob(await copy(), printerId!, { ...GIVEN_UP, claimedAt: sale.sale.issuedAt });
      await copy({ source: "business_day_close", deviceId: null });
      await copy({ source: "demo_seed", deviceId: null });
      await copy({ workingOrderId: null });
      expect(await look(cfg, after(sale, DAY + 1))).toEqual([sale.saleId, plain]);
    });

    it("lists a payer's own receipt", async () => {
      const { venue, cfg, ring } = await till();
      const at = after(await ring(), DAY + 1);
      const { saleId } = await payOwnReceipt(venue);
      await suite.db.delete(printJobs).where(eq(printJobs.saleId, saleId));
      expect(await look(cfg, at)).toContain(saleId);
    });

    it("says nothing of a receipt whose record is refused, and lists it once the refusal ends", async () => {
      const { cfg, ring } = await till();
      const sale = await ring();
      await suite.db.execute(
        sql`create trigger refuse_undelivered before insert on invoice_deliveries begin select raise(abort, 'synthetic refusal'); end`,
      );
      try {
        expect(await look(cfg, after(sale, DAY + 1))).toEqual([]);
        expect(await recorded()).toEqual([]);
      } finally {
        await suite.db.execute(sql`drop trigger refuse_undelivered`);
      }
      expect(await look(cfg, after(sale, DAY + 2))).toEqual([sale.saleId]);
      expect(await recorded()).toEqual([sale.saleId]);
    });

    it("lists nothing printed while it waited for the write lock", async () => {
      const { cfg, ring, close } = await till();
      const sale = await ring();
      const { db, state } = changedBeforeWrite(() => close(sale.orderId));
      expect(await look(cfg, after(sale, DAY + 1), { db })).toEqual([]);
      expect(state.ran).toBe(true);
      expect(await recorded()).toEqual([]);
    });

    it("lists nothing once stopped while it waited for the write lock", async () => {
      const { cfg, ring } = await till();
      const sale = await ring();
      const stop = new AbortController();
      const { db, state } = changedBeforeWrite(async () => stop.abort());
      expect(await look(cfg, after(sale, DAY + 1), { db, signal: stop.signal })).toEqual([]);
      expect(state.ran).toBe(true);
      expect(await recorded()).toEqual([]);
    });
  });
});
