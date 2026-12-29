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
  saleLines,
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
  refundAsManager,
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
import {
  expectClosedByButton,
  expectStillOpen,
  pressClose,
} from "./testing/exactly-paid-fixture.js";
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
    venue = await provisionBillVenue(db, { printReceipts: true });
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

it("leaves a bill open when a fixed-amount comp brings it to zero, for the button to close", async () => {
  const billId = await tabWith(venue, "Small beer");

  const adjusted = await adjust(billId, 1, { action: "discount_amount", amount: "3.00" });

  const closed = await expectClosedByButton(venue, venue.cookie, billId, adjusted);
  expect(closed.json).toMatchObject({ invoice: { total: "0.00" } });
  expect(await tendersOfBill(venue, billId)).toEqual([]);
});

describe("a reduction after contributions (design §8 test 11)", () => {
  it("a comp leaves the excess on the open bill and Close after giving it back issues the €40.00 invoice", async () => {
    const billId = await tabWith(venue, "Red wine bottle", "Octopus", "Croquettes");
    const paymentId = await contribute(billId, "cash", "50.00");
    const before = { lines: await linesOf(billId), revision: await revisionOf(billId) };
    const comp = { action: "comp" };

    expect(await previewOf(billId, 2, comp)).toMatchObject({
      status: 200,
      json: { billTotal: { before: "60.00", after: "40.00" } },
    });
    expect({ lines: await linesOf(billId), revision: await revisionOf(billId) }).toEqual(before);
    expect(await recordedOn(billId)).toEqual([]);
    expect(await adjust(billId, 2, comp)).toMatchObject({ status: 200 });
    expect(await statusOf(venue, billId)).toBe("open");
    expect(fiscalRecordCount(venue, billId)).toBe(0);
    expect(
      await send(venue.app, venue.cookie, "GET", `/api/working-orders/${billId}/payments`),
    ).toMatchObject({ status: 200, json: { total: "40.00", overpaid: "10.00" } });

    expect((await refund(billId, paymentId, "10.00")).status).toBe(200);
    expect(await statusOf(venue, billId)).toBe("open");
    expect(await pressClose(venue, venue.cookie, billId)).toMatchObject({ status: 200 });
    const jobsBefore = new Set((await documentJobs()).map((job) => job.id));
    expect(await statusOf(venue, billId)).toBe("settled");
    expect(fiscalRecordCount(venue, billId)).toBe(1);
    expect(await tendersOfBill(venue, billId)).toEqual([
      expect.objectContaining({ method: "cash", amount: 4000, tip: 0, billPaymentId: paymentId }),
    ]);
    await printSaleReceipt({ db: venue.db, backend: venue.backend }, venue.cfg, billId, "original");
    const printed = await newTicket(jobsBefore);
    // The comped line prints at its price, with the comp on its own line beneath it.
    const octopusRow = printed.findIndex((line) => line === "Galician octopus 20,00");
    expect(octopusRow).toBeGreaterThanOrEqual(0);
    expect(printed[octopusRow + 1]).toBe("Descuento 100 % -20,00");
    const start = printed.findIndex((line) => line.startsWith("TOTAL"));
    expect(printed[start]).toBe("TOTAL 40,00 €");
    expect(withoutRules(printed.slice(start + 1)).slice(0, 4)).toEqual([
      "Tipo Base IVA Total",
      "10 % 36,36 3,64 40,00",
      "Efectivo 50,00 €",
      "Devolución -10,00 €",
    ]);
  });
});

it("previews a comp without saving and leaves the guest advance overpaid on apply", async () => {
  const billId = await tabWith(venue, "Red wine bottle", "Octopus", "Croquettes");
  expect(
    await pay(billId, {
      kind: "contribution",
      amount: "50.00",
      applied: "50.00",
      method: "cash",
      tendered: "50.00",
      ownReceipt: true,
    }),
  ).toMatchObject({ status: 200 });
  const before = { lines: await linesOf(billId), revision: await revisionOf(billId) };
  const comp = { action: "comp" };
  expect(await previewOf(billId, 2, comp)).toMatchObject({
    status: 200,
    json: { billTotal: { before: "60.00", after: "40.00" } },
  });
  expect({ lines: await linesOf(billId), revision: await revisionOf(billId) }).toEqual(before);
  expect(await recordedOn(billId)).toEqual([]);
  expect(await adjust(billId, 2, comp)).toMatchObject({ status: 200 });
  expect(await recordedOn(billId)).toEqual([]);
  expect(await inTx(venue, (tx) => discountRowsHeldOn(tx, billId))).toHaveLength(1);
  expect(await statusOf(venue, billId)).toBe("open");
  expect(fiscalRecordCount(venue, billId)).toBe(0);
  const balance = await send(
    venue.app,
    venue.cookie,
    "GET",
    `/api/working-orders/${billId}/payments`,
  );
  expect(balance).toMatchObject({ status: 200, json: { total: "40.00", overpaid: "10.00" } });
  const [{ id: paymentId, saleId }] = balance.json.payments as [{ id: string; saleId: string }];
  expect(balance.json.refundDestinations).toMatchObject({
    overpaid: expect.arrayContaining([
      expect.objectContaining({ method: "cash", paymentId, maximum: "10.00" }),
    ]),
  });
  const submissionId = randomUUID();
  const back = () =>
    refundAsManager(venue, billId, paymentId, "10.00", { overpaid: true, submissionId });
  expect(await refund(billId, paymentId, "10.00")).toMatchObject({
    status: 409,
    json: { code: "bill.refund_of_advance" },
  });
  const jobs = await documentJobs();
  const records = fiscalRecordCount(venue);
  venue.db.run(sql`create trigger block_cash_correction before insert on sales
    when new.corrects_sale_id is not null begin select raise(abort,'correction blocked'); end`);
  try {
    expect(await back()).toMatchObject({ json: { code: "server.internal" } });
    expect(fiscalRecordCount(venue)).toBe(records);
    expect(await documentJobs()).toEqual(jobs);
    expect(await statusOf(venue, billId)).toBe("open");
  } finally {
    venue.db.run(sql`drop trigger block_cash_correction`);
  }
  const paid = await back();
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
  expect(await statusOf(venue, billId)).toBe("open");
  expect(await pressClose(venue, venue.cookie, billId)).toMatchObject({ status: 200 });
  expect(
    await refundAsManager(venue, billId, paymentId, "10.00", { overpaid: true }),
  ).toMatchObject({
    status: 409,
    json: { code: "advance.taken_off_final_invoice" },
  });
  expect((await back()).status).toBe(200);
  expect(await statusOf(venue, billId)).toBe("settled");
  expect(fiscalRecordCount(venue, billId)).toBe(1);
  expect(
    await inTx(venue, (tx) =>
      tx.select({ total: sales.total }).from(sales).where(eq(sales.workingOrderId, billId)),
    ),
  ).toEqual([{ total: 0 }]);
  expect(
    await inTx(venue, (tx) =>
      tx.select({ total: sales.total }).from(sales).where(eq(sales.correctsSaleId, saleId)),
    ),
  ).toEqual([{ total: -1000 }]);
  const deductions = await inTx(venue, (tx) =>
    tx
      .select({ advance: saleLines.deductsSaleId, gross: saleLines.lineGross })
      .from(saleLines)
      .innerJoin(sales, eq(sales.id, saleLines.saleId))
      .where(sql`${sales.workingOrderId} = ${billId} and ${saleLines.advanceRole} = 'deduction'`),
  );
  expect(deductions).toEqual([{ advance: saleId, gross: -4000 }]);
  expect(fiscalRecordCount(venue)).toBe(records + 2);
  await printSaleReceipt({ db: venue.db, backend: venue.backend }, venue.cfg, billId, "owed");
  const printed = await inTx(venue, (tx) =>
    tx
      .select({ total: sales.total, copy: printJobs.receiptCopy })
      .from(printJobs)
      .innerJoin(sales, eq(sales.id, printJobs.saleId))
      .where(sql`${sales.workingOrderId} = ${billId} or ${sales.correctsSaleId} = ${saleId}`)
      .orderBy(sales.total),
  );
  expect(printed).toEqual([
    { total: -1000, copy: false },
    { total: 0, copy: false },
  ]);
});

it("adds a held percentage discount after a part payment without issuing an invoice", async () => {
  const billId = await tabWith(venue, "Red wine bottle", "Octopus", "Croquettes");
  await contribute(billId, "cash", "50.00");
  const discount = { lineId: null, action: "discount_percent", percentBp: 2000 };
  const lines = await linesOf(billId);

  expect(await previewOf(billId, 1, discount)).toMatchObject({
    status: 200,
    json: { billTotal: { before: "60.00", after: "48.00" } },
  });
  const held = () => inTx(venue, (tx) => discountRowsHeldOn(tx, billId));
  expect(await held()).toEqual([]);
  expect(await adjust(billId, 1, discount)).toMatchObject({ status: 200 });
  expect(await held()).toMatchObject([{ percentBp: 2000 }]);
  expect(await linesOf(billId)).toEqual(lines);
  expect(
    await send(venue.app, venue.cookie, "GET", `/api/working-orders/${billId}/payments`),
  ).toMatchObject({ status: 200, json: { status: "open", total: "48.00", overpaid: "2.00" } });
  expect(fiscalRecordCount(venue, billId)).toBe(0);
});

describe("a discount that leaves a bill fully paid", () => {
  it("keeps the adjustment, and files nothing, when the button that closes the bill is refused", async () => {
    const billId = await tabWith(venue, "Red wine bottle", "Croquettes");
    await contribute(billId, "cash", "30.00");
    await expectStillOpen(
      venue,
      billId,
      await adjust(billId, 2, { action: "discount_amount", amount: "10.00" }),
    );
    const commands = await venue.db.select().from(serviceCommands);
    const adjustmentsBefore = await recordedOn(billId);
    const held = await inTx(venue, (tx) => discountRowsHeldOn(tx, billId));
    expect(held).toMatchObject([{ action: "discount_amount", amount: 1000 }]);
    const revision = await revisionOf(billId);
    const records = fiscalRecordCount(venue, billId);
    const probe = vi
      .spyOn(venue.backend, "recordSale")
      .mockRejectedValue(
        new AppError("clock.unusable", { clockAt: "2001-01-01T00:00:00.000Z", offsetMinutes: 0 }),
      );
    try {
      const answer = await pressClose(venue, venue.cookie, billId);
      expect(answer.json).toMatchObject({ code: "clock.unusable" });
      expect(await statusOf(venue, billId)).toBe("open");
      expect(await recordedOn(billId)).toEqual(adjustmentsBefore);
      expect(await inTx(venue, (tx) => discountRowsHeldOn(tx, billId))).toEqual(held);
      expect(await revisionOf(billId)).toBe(revision);
      expect(await venue.db.select().from(serviceCommands)).toEqual(commands);
      expect(fiscalRecordCount(venue, billId)).toBe(records);
    } finally {
      probe.mockRestore();
    }
  });

  it("rolls back the adjustment when caching it completed refuses", async () => {
    const billId = await tabWith(venue, "Red wine bottle", "Croquettes");
    await contribute(billId, "cash", "30.00");
    const before = await recordedOn(billId);
    const revision = await revisionOf(billId);
    const commands = await venue.db.select().from(serviceCommands);
    const records = fiscalRecordCount(venue, billId);
    await venue.db
      .execute(sql`create trigger refuse_completed_adjustment before insert on service_commands
      when new.kind = 'adjustment.apply'
      begin select raise(abort, 'completed adjustment probe'); end`);
    try {
      const answer = await adjust(billId, 2, { action: "discount_amount", amount: "10.00" });
      expect(answer.json).toMatchObject({ code: "server.internal" });
      expect(await recordedOn(billId)).toEqual(before);
      expect(await inTx(venue, (tx) => discountRowsHeldOn(tx, billId))).toEqual([]);
      expect(await revisionOf(billId)).toBe(revision);
      expect(await venue.db.select().from(serviceCommands)).toEqual(commands);
      expect(fiscalRecordCount(venue, billId)).toBe(records);
    } finally {
      await venue.db.execute(sql`drop trigger refuse_completed_adjustment`);
    }
  });

  it("stores the party's count read when the button closes the bill a discount left paid", async () => {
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

    expect(await adjust(billId, 2, command)).toEqual(discounted);
    const closed = await expectClosedByButton(venue, venue.cookie, billId, discounted);
    expect(closed.json).toMatchObject({ invoice: { total: "30.00" } });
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

async function overpaidCardAdvance() {
  const billId = await tabWith(venue, "Red wine bottle", "Octopus", "Croquettes");
  const paid = await pay(billId, {
    kind: "contribution",
    amount: "50.00",
    applied: "50.00",
    method: "card",
    entry: "reader",
    ownReceipt: true,
  });
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
  const paymentId = (paid.json.payment as { id: string }).id;
  expect(await adjust(billId, 2, { action: "comp" })).toMatchObject({ status: 200 });
  const back = () => refundAsManager(venue, billId, paymentId, "10.00", { overpaid: true });
  const recover = () =>
    recoverTenderRefunds({
      admission: testTradingAdmission(),
      db: venue.db,
      backend: venue.backend,
      clock: systemClock(),
      cfg: venue.cfg,
      refundProviderFor: (name) => venue.pool.get(name),
    });
  return { billId, back, recover };
}

it("blocks another payout while a completed card refund awaits filing", async () => {
  const { billId, back, recover } = await overpaidCardAdvance();
  venue.card.scriptNextRefund({ made: "completed", answer: "made" });
  venue.db.run(sql`create trigger block_card_correction before insert on sales
    when new.corrects_sale_id is not null begin select raise(abort,'correction blocked'); end`);
  try {
    expect((await back()).json).toMatchObject({ refund: { state: "completed" } });
    expect(await statusOf(venue, billId)).toBe("open");
    expect(await back()).toMatchObject({ status: 409, json: { code: "advance.correction_open" } });
  } finally {
    venue.db.run(sql`drop trigger block_card_correction`);
  }
  await recover();
  await recover();
  expect(await statusOf(venue, billId)).toBe("open");
  expect(await pressClose(venue, venue.cookie, billId)).toMatchObject({ status: 200 });
  expect(await statusOf(venue, billId)).toBe("settled");
  expect(fiscalRecordCount(venue, billId)).toBe(1);
});

it("issues the bill on Close after the card refund completes", async () => {
  const { billId, back } = await overpaidCardAdvance();
  venue.card.scriptNextRefund({ made: "completed", answer: "made" });
  expect((await back()).json).toMatchObject({ refund: { state: "completed" } });
  expect(await statusOf(venue, billId)).toBe("open");
  expect(await pressClose(venue, venue.cookie, billId)).toMatchObject({ status: 200 });
  expect(await statusOf(venue, billId)).toBe("settled");
  expect(fiscalRecordCount(venue, billId)).toBe(1);
});

it("releases a declined advance refund and issues once after recovering the second attempt", async () => {
  const { billId, back, recover } = await overpaidCardAdvance();
  venue.card.scriptNextRefund({ made: "failed", answer: "made" });
  const declined = await back();
  expect(declined.json).toMatchObject({ refund: { state: "failed" } });
  expect(fiscalRecordCount(venue, billId)).toBe(0);
  venue.card.scriptNextRefund({ made: "completed", answer: LOST });
  const pending = await back();
  expect(pending.json).toMatchObject({ refund: { state: "pending" } });
  expect(fiscalRecordCount(venue, billId)).toBe(0);
  await recover();
  await recover();
  expect(await statusOf(venue, billId)).toBe("open");
  expect(await pressClose(venue, venue.cookie, billId)).toMatchObject({ status: 200 });
  expect(await statusOf(venue, billId)).toBe("settled");
  expect(fiscalRecordCount(venue, billId)).toBe(1);
});

async function overpaidCashAdvance() {
  const billId = await tabWith(venue, "Red wine bottle", "Octopus", "Croquettes");
  const paid = await pay(billId, {
    kind: "contribution",
    amount: "50.00",
    applied: "50.00",
    method: "cash",
    tendered: "50.00",
    ownReceipt: true,
  });
  expect(paid.status).toBe(200);
  expect(await adjust(billId, 2, { action: "comp" })).toMatchObject({ status: 200 });
  const { id, saleId } = paid.json.payment as { id: string; saleId: string };
  return { billId, id, saleId };
}

it("leaves the first bill receipt for the till to email when refunding a guest advance", async () => {
  const { billId, id } = await overpaidCashAdvance();
  const refunded = await refundAsManager(venue, billId, id, "10.00", {
    overpaid: true,
  });
  expect(refunded.status, JSON.stringify(refunded.json)).toBe(200);
  expect(await statusOf(venue, billId)).toBe("open");
  expect(await pressClose(venue, venue.cookie, billId)).toMatchObject({ status: 200 });
  expect(await statusOf(venue, billId)).toBe("settled");
  expect(
    await inTx(venue, (tx) =>
      tx
        .select({ id: printJobs.id })
        .from(printJobs)
        .innerJoin(sales, eq(sales.id, printJobs.saleId))
        .where(eq(sales.workingOrderId, billId)),
    ),
  ).toEqual([]);
});

it("keeps the excess from a guest advance before first issue", async () => {
  const { billId, id, saleId } = await overpaidCashAdvance();
  const kept = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${billId}/overpaid/keep-as-tip`,
    {
      submissionId: randomUUID(),
      overpaid: "10.00",
    },
  );
  expect(kept.status, JSON.stringify(kept.json)).toBe(200);
  expect(
    await inTx(venue, (tx) =>
      tx.select({ total: sales.total }).from(sales).where(eq(sales.correctsSaleId, saleId)),
    ),
  ).toEqual([{ total: -1000 }]);
  expect(await statusOf(venue, billId)).toBe("open");
  expect(await pressClose(venue, venue.cookie, billId)).toMatchObject({ status: 200 });
  expect(
    await inTx(venue, (tx) =>
      tx.select({ total: sales.total }).from(sales).where(eq(sales.workingOrderId, billId)),
    ),
  ).toEqual([{ total: 0 }]);
  expect(await tendersOfBill(venue, billId)).toEqual([]);
  expect(kept.json).toMatchObject({
    tips: "10.00",
    overpaid: "0.00",
    keeps: [{ amount: "10.00" }],
  });
  expect(
    venue.db.all(sql`select amount from bill_kept_tips where bill_payment_id = ${id}`),
  ).toEqual([{ amount: 1000 }]);
  expect(await statusOf(venue, billId)).toBe("settled");
});
