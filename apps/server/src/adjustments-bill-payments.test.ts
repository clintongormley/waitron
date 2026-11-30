import { printSaleReceipt } from "./till-sale.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { readBillEditState } from "./bill-editing.js";
import { randomUUID } from "node:crypto";
import { asc, eq, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  printJobs,
  serviceCommands,
  sales,
  withTransaction,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import type { RefundAnswer } from "@waitron/payments";
import { adjustments, createAdjustmentReason } from "@waitron/adjustments";
import { AppError, centsToDecimal } from "@waitron/shared";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import {
  inTx,
  provisionBillVenue,
  fiscalRecordCount,
  send,
  statusOf,
  tabWith,
  tendersOfBill,
  type BillVenue,
} from "./testing/bill-venue.js";
import { printedLines, withoutRules } from "./testing/decode-ticket.js";
import { systemClock } from "./till-backend.js";
import { REASONS } from "./testing/adjustment-venue.js";
import { discountRowsHeldOn } from "./testing/bill-discounts.js";
import "./errors.js";

// A comp on a bill that already holds money (bill payments design §6a, §8 tests 5, 11 and 23),
// proved with the bill payment suites' own venue, as Task 14 proved them with a void. Every case
// opens its own bill.
let venue: BillVenue;
let reasonId: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    reasonId = await withTransaction(
      db,
      async (tx) => (await createAdjustmentReason(tx, REASONS.house)).id,
    );
  },
});

const LOST: RefundAnswer = { kind: "uncertain", reason: "timeout" };

async function linesOf(billId: string) {
  return inTx(venue, (tx) =>
    tx
      .select({
        id: workingOrderLines.id,
        lineNo: workingOrderLines.lineNo,
        lineTotal: workingOrderLines.lineTotal,
      })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, billId))
      .orderBy(asc(workingOrderLines.lineNo)),
  );
}

async function revisionOf(billId: string): Promise<number> {
  const [row] = await inTx(venue, (tx) =>
    tx
      .select({ revision: workingOrders.revision })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId)),
  );
  return row!.revision;
}

function recordedOn(billId: string) {
  return inTx(venue, (tx) =>
    tx.select().from(adjustments).where(eq(adjustments.workingOrderId, billId)),
  );
}

async function adjust(billId: string, lineNo: number, ask: Record<string, unknown>) {
  const line = (await linesOf(billId)).find((row) => row.lineNo === lineNo)!;
  return send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/adjustments`, {
    expectedEdit: await readBillEditState(venue.db, billId),
    submissionId: randomUUID(),
    expectedRevision: await revisionOf(billId),
    lineId: line.id,
    reasonId,
    note: null,
    ...ask,
  });
}

/** What the till is shown before {@link adjust} asks the same adjustment. */
async function previewOf(billId: string, lineNo: number, ask: Record<string, unknown>) {
  const line = (await linesOf(billId)).find((row) => row.lineNo === lineNo)!;
  return send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${billId}/adjustments/preview`,
    {
      expectedEdit: await readBillEditState(venue.db, billId),
      expectedRevision: await revisionOf(billId),
      lineId: line.id,
      reasonId,
      note: null,
      ...ask,
    },
  );
}

async function pay(billId: string, body: Record<string, unknown>) {
  return send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/payments`, {
    submissionId: randomUUID(),
    tip: "0.00",
    ...body,
  });
}

/** A contribution of `amount`: cash tendered exactly, or a card on the device's reader. */
async function contribute(billId: string, method: "cash" | "card", amount: string) {
  const paid = await pay(billId, {
    kind: "contribution",
    amount,
    method,
    ...(method === "cash" ? { tendered: amount } : { entry: "reader" }),
    applied: amount,
  });
  expect(paid.status).toBe(200);
  return (paid.json.payment as { id: string }).id;
}

function refund(billId: string, paymentId: string, applied: string) {
  return send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${billId}/payments/${paymentId}/refunds`,
    {
      submissionId: randomUUID(),
      appliedAmount: applied,
      tipAmount: "0.00",
      reason: "Customer overpaid",
      override: { personId: venue.adminId, pin: "1234" },
    },
  );
}

function documentJobs() {
  return inTx(venue, (tx) =>
    tx
      .select({ id: printJobs.id, payload: printJobs.payload })
      .from(printJobs)
      .where(eq(printJobs.kind, "document")),
  );
}

/** The ticket lines printed by document jobs made after `before`, for the one with a total. */
async function newTicket(before: Set<string>) {
  const tickets = (await documentJobs())
    .filter((job) => !before.has(job.id))
    .map((job) => printedLines(job.payload).map((line) => line.trim().replace(/\s+/g, " ")))
    .filter((printed) => printed.some((line) => line.startsWith("TOTAL")));
  expect(tickets).toHaveLength(1);
  return tickets[0]!;
}

it("closes a bill when a fixed-amount comp brings it to zero", async () => {
  const billId = await tabWith(venue, "Small beer");

  const adjusted = await adjust(billId, 1, { action: "discount_amount", amount: "3.00" });

  expect(adjusted).toMatchObject({ status: 200, json: { invoice: { total: "0.00" } } });
  expect(await statusOf(venue, billId)).toBe("settled");
  expect(fiscalRecordCount(venue, billId)).toBe(1);
  expect(await tendersOfBill(venue, billId)).toEqual([]);
});

describe("a reduction after contributions (design §8 test 11)", () => {
  it("refuses a €20.00 comp by the €10.00 excess; after a €10.00 refund the comp issues the €40.00 invoice", async () => {
    const billId = await tabWith(venue, "Red wine bottle", "Octopus", "Croquettes");
    const paymentId = await contribute(billId, "cash", "50.00");
    const before = { lines: await linesOf(billId), revision: await revisionOf(billId) };
    const excess = [
      409,
      { code: "bill.received_exceeds_total", params: { workingOrderId: billId, excess: "10.00" } },
    ];

    const previewed = await previewOf(billId, 2, { action: "comp" });
    expect([previewed.status, previewed.json]).toEqual(excess);
    const discount = { action: "discount_amount", amount: "15.00" };
    const discountPreviewed = await previewOf(billId, 2, discount);
    expect([discountPreviewed.status, discountPreviewed.json]).toEqual([
      409,
      { code: "bill.received_exceeds_total", params: { workingOrderId: billId, excess: "5.00" } },
    ]);
    const discountRefused = await adjust(billId, 2, discount);
    expect([discountRefused.status, discountRefused.json]).toEqual([
      409,
      { code: "bill.received_exceeds_total", params: { workingOrderId: billId, excess: "5.00" } },
    ]);
    const covered = await previewOf(billId, 2, { action: "discount_amount", amount: "10.00" });
    expect([covered.status, covered.json.billTotal]).toEqual([
      200,
      { before: "60.00", after: "50.00" },
    ]);
    const refused = await adjust(billId, 2, { action: "comp" });

    expect([refused.status, refused.json]).toEqual(excess);
    expect({ lines: await linesOf(billId), revision: await revisionOf(billId) }).toEqual(before);
    expect(await recordedOn(billId)).toEqual([]);
    expect(fiscalRecordCount(venue, billId)).toBe(0);

    expect((await refund(billId, paymentId, "10.00")).status).toBe(200);
    const jobsBefore = new Set((await documentJobs()).map((job) => job.id));
    const comped = await adjust(billId, 2, { action: "comp" });

    expect(comped.status).toBe(200);
    expect(await statusOf(venue, billId)).toBe("settled");
    expect(fiscalRecordCount(venue, billId)).toBe(1);
    expect(await tendersOfBill(venue, billId)).toEqual([
      expect.objectContaining({ method: "cash", amount: 4000, tip: 0, billPaymentId: paymentId }),
    ]);
    await printSaleReceipt({ db: venue.db, backend: venue.backend }, venue.cfg, billId, "original");
    const printed = await newTicket(jobsBefore);
    // The comped line prints at its price, with the comp on its own line beneath it.
    const pulpo = printed.findIndex((line) => line.endsWith(" Pulpo a la gallega 20,00"));
    expect(pulpo).toBeGreaterThanOrEqual(0);
    expect(printed[pulpo + 1]).toBe("Descuento 100% -20,00");
    const start = printed.findIndex((line) => line.startsWith("TOTAL"));
    expect(printed[start]).toBe("TOTAL 40,00 €");
    expect(withoutRules(printed.slice(start + 1)).slice(0, 4)).toEqual([
      "Tipo Base IVA Total",
      "10% 36,36 3,64 40,00",
      "Efectivo 50,00 €",
      "Devolución -10,00 €",
    ]);
  });
});

it("refuses a whole-bill discount that takes the bill below the money received, writing nothing", async () => {
  const billId = await tabWith(venue, "Red wine bottle", "Octopus", "Croquettes");
  await contribute(billId, "cash", "50.00");
  const before = { lines: await linesOf(billId), revision: await revisionOf(billId) };

  const refused = await adjust(billId, 1, {
    lineId: null,
    action: "discount_amount",
    amount: "20.00",
  });

  expect([refused.status, refused.json]).toEqual([
    409,
    { code: "bill.received_exceeds_total", params: { workingOrderId: billId, excess: "10.00" } },
  ]);
  expect({ lines: await linesOf(billId), revision: await revisionOf(billId) }).toEqual(before);
  expect(await recordedOn(billId)).toEqual([]);
  expect(fiscalRecordCount(venue, billId)).toBe(0);
});

it("refuses a further whole-bill discount that takes a bill holding 10% below the money received, writing nothing", async () => {
  const billId = await tabWith(venue, "Red wine bottle", "Octopus", "Croquettes");
  expect(
    (await adjust(billId, 1, { lineId: null, action: "discount_percent", percentBp: 1000 })).status,
  ).toBe(200);
  await contribute(billId, "cash", "50.00");
  const held = () => inTx(venue, (tx) => discountRowsHeldOn(tx, billId));
  const before = {
    lines: await linesOf(billId),
    revision: await revisionOf(billId),
    held: await held(),
  };
  const fiveOff = { lineId: null, action: "discount_amount", amount: "5.00" };
  const [ten] = before.held;
  const excess = [
    409,
    {
      code: "bill.received_exceeds_total",
      params: {
        workingOrderId: billId,
        excess: "1.00",
        discounts: [
          {
            discountId: ten!.id,
            on: { kind: "bill", targetName: null },
            action: "discount_percent",
            percentBp: 1000,
            amount: null,
          },
        ],
      },
    },
  ];

  const previewed = await previewOf(billId, 1, fiveOff);
  const refused = await adjust(billId, 1, fiveOff);

  expect([previewed.status, previewed.json]).toEqual(excess);
  expect([refused.status, refused.json]).toEqual(excess);
  // The refused 5.00 does not name itself: the list is the held 10% alone.
  expect(
    (refused.json as { params: { discounts: { discountId: string }[] } }).params.discounts.map(
      ({ discountId }) => discountId,
    ),
  ).toEqual([ten!.id]);
  expect({
    lines: await linesOf(billId),
    revision: await revisionOf(billId),
    held: await held(),
  }).toEqual(before);
  expect(before.held).toHaveLength(1);
  const fourOff = await previewOf(billId, 1, { ...fiveOff, amount: "4.00" });
  expect([fourOff.status, fourOff.json.billTotal]).toEqual([
    200,
    { before: "54.00", after: "50.00" },
  ]);
});

describe("a discount that leaves a bill fully paid", () => {
  it("rolls back the adjustment and its cached result when issuance refuses", async () => {
    const billId = await tabWith(venue, "Red wine bottle", "Croquettes");
    await contribute(billId, "cash", "30.00");
    const commands = await venue.db.select().from(serviceCommands);
    const adjustmentsBefore = await recordedOn(billId);
    const revision = await revisionOf(billId);
    const records = fiscalRecordCount(venue, billId);
    const probe = vi
      .spyOn(venue.backend, "recordSale")
      .mockRejectedValue(
        new AppError("clock.unusable", { clockAt: "2001-01-01T00:00:00.000Z", offsetMinutes: 0 }),
      );
    try {
      const answer = await adjust(billId, 2, { action: "discount_amount", amount: "10.00" });
      expect(answer.json).toMatchObject({ code: "clock.unusable" });
      expect(await recordedOn(billId)).toEqual(adjustmentsBefore);
      expect(await revisionOf(billId)).toBe(revision);
      expect(await venue.db.select().from(serviceCommands)).toEqual(commands);
      expect(fiscalRecordCount(venue, billId)).toBe(records);
    } finally {
      probe.mockRestore();
    }
  });

  it("rolls back the issued invoice when caching the completed adjustment refuses", async () => {
    const billId = await tabWith(venue, "Red wine bottle", "Croquettes");
    await contribute(billId, "cash", "30.00");
    const before = await recordedOn(billId);
    const commands = await venue.db.select().from(serviceCommands);
    const records = fiscalRecordCount(venue, billId);
    expect(billId).toMatch(/^[a-f0-9-]{36}$/);
    await venue.db
      .execute(sql`create trigger refuse_completed_adjustment before insert on service_commands
      when new.kind = 'adjustment.apply' and exists (select 1 from sales where working_order_id = '${sql.raw(billId)}')
      begin select raise(abort, 'completed adjustment probe'); end`);
    try {
      const answer = await adjust(billId, 2, { action: "discount_amount", amount: "10.00" });
      expect(answer.json).toMatchObject({ code: "server.internal" });
      expect(await recordedOn(billId)).toEqual(before);
      expect(await venue.db.select().from(serviceCommands)).toEqual(commands);
      expect(fiscalRecordCount(venue, billId)).toBe(records);
    } finally {
      await venue.db.execute(sql`drop trigger refuse_completed_adjustment`);
    }
  });

  it("stores the party's count read when the discount issues the invoice", async () => {
    const billId = await tabWith(venue, "Red wine bottle", "Croquettes");
    venue.db.run(
      sql`update parties set guest_count = 3
          where id = (select party_id from working_orders where id = ${billId})`,
    );
    await contribute(billId, "cash", "30.00");

    const command = {
      action: "discount_amount",
      amount: "10.00",
      submissionId: randomUUID(),
      expectedEdit: await readBillEditState(venue.db, billId),
    };
    const discounted = await adjust(billId, 2, command);

    expect(discounted.status).toBe(200);
    expect(discounted.json).toMatchObject({ invoice: { total: "30.00" } });
    const records = fiscalRecordCount(venue, billId);
    expect(await adjust(billId, 2, command)).toEqual(discounted);
    expect(fiscalRecordCount(venue, billId)).toBe(records);
    expect(await statusOf(venue, billId)).toBe("settled");
    expect(
      await inTx(venue, (tx) =>
        tx
          .select({ guests: sales.receiptGuestCount })
          .from(sales)
          .where(eq(sales.workingOrderId, billId)),
      ),
    ).toEqual([{ guests: 3 }]);
  });
});

describe("the invoice waits for the refund (design §8 test 23)", () => {
  it("refuses the comp that would issue it while a card refund is pending, then one cash payment issues it", async () => {
    const billId = await tabWith(venue, "Red wine bottle", "Octopus", "Croquettes");
    const card = await contribute(billId, "card", "30.00");
    await contribute(billId, "cash", "20.00");
    venue.card.scriptNextRefund({ made: "completed", answer: LOST });
    await refund(billId, card, "10.00");

    const refused = await adjust(billId, 3, { action: "comp" });

    expect([refused.status, refused.json]).toEqual([
      409,
      { code: "bill.refund_in_progress", params: { workingOrderId: billId } },
    ]);
    expect(fiscalRecordCount(venue, billId)).toBe(0);
    expect(await recordedOn(billId)).toEqual([]);
    expect((await linesOf(billId)).map((line) => centsToDecimal(line.lineTotal))).toEqual([
      "30.00",
      "20.00",
      "10.00",
    ]);

    await recoverTenderRefunds({
      admission: testTradingAdmission(),
      db: venue.db,
      backend: venue.backend,
      clock: systemClock(),
      cfg: venue.cfg,
      refundProviderFor: (name) => venue.pool.get(name),
    });
    const last = await pay(billId, {
      kind: "contribution",
      amount: "20.00",
      method: "cash",
      tendered: "20.00",
      applied: "20.00",
    });

    expect(last.status).toBe(200);
    expect(last.json).toMatchObject({ invoice: { total: "60.00" } });
    expect(fiscalRecordCount(venue, billId)).toBe(1);
    const tenders = await tendersOfBill(venue, billId);
    expect(tenders.map((tender) => [tender.method, tender.amount]).sort()).toEqual(
      [
        ["card", 2000],
        ["cash", 2000],
        ["cash", 2000],
      ].sort(),
    );
  });
});
