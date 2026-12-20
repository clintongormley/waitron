import { randomUUID } from "node:crypto";
import { asc, eq, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { latestVersionOf } from "@waitron/core";
import {
  billPayments,
  billReopenings,
  correctivesOf,
  printJobs,
  saleLineDishes,
  saleLines,
  sales,
  workingOrderLines,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { insertCapturedPayment } from "@waitron/payments";
import {
  AppError,
  centsToDecimal,
  saleId as brandSaleId,
  workingOrderId as brandWorkingOrderId,
} from "@waitron/shared";
import { completeBillPayment } from "./bill-payment-settlement.js";
import { transferItems } from "./testing/bill-action-fixture.js";
import { takeBillPayment } from "./testing/bill-payment-fixture.js";
import { alertsOf } from "./testing/undelivered-alerts.js";
import { commandFor, split } from "./testing/party-venue.js";
import { reopenBills, setupReopenVenue, type ReopenVenue } from "./testing/reopened-bill-venue.js";
import { specDeps } from "./testing/set-menu-spec-fixture.js";
import "./errors.js";

let current: ReopenVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    current = await setupReopenVenue(db);
  },
});

const { add, corrective, discount, linesOfBill, print, reopen, run, taken, close } = reopenBills(
  () => current,
);
const venue = () => current.spec.venue;

/** The bill's dish lines named `names`, by line number. */
async function lineNosOf(billId: string, ...names: string[]): Promise<number[]> {
  const rows = await linesOfBill(billId);
  return names.map((name) => rows.find((row) => row.name === name)!.lineNo);
}

/** Moves the named dishes off `billId` onto a new bill of its party; answers the new bill. */
async function moveToNewBill(partyId: string, billId: string, ...names: string[]) {
  return split(venue(), partyId, billId, await lineNosOf(billId, ...names));
}

/** Moves the named dishes off `from` onto the party's bill `into`. */
async function moveTo(partyId: string, from: string, into: string, ...names: string[]) {
  const command = await commandFor(venue(), partyId);
  const transfers = (await lineNosOf(from, ...names)).map((lineNo) => ({ lineNo }));
  await run((tx) => transferItems(tx, venue().cfg, from, into, transfers, command));
}

/** Every sale filed after `rowid`, oldest first: whose bill it is, or which receipt it corrects. */
async function salesSince(rowid: number) {
  return run((tx) =>
    tx
      .select({
        id: sales.id,
        workingOrderId: sales.workingOrderId,
        correctsSaleId: sales.correctsSaleId,
        total: sales.total,
      })
      .from(sales)
      .where(sql`${sales}.rowid > ${rowid}`)
      .orderBy(sql`${sales}.rowid`),
  );
}

async function lastSaleRowid(): Promise<number> {
  return run(async (tx) => {
    const [row] = await tx
      .select({ rowid: sql<number>`coalesce(max(${sales}.rowid), 0)` })
      .from(sales);
    return row!.rowid;
  });
}

async function reopeningOf(billId: string) {
  return run(async (tx) => {
    const rows = await tx
      .select({ closedHow: billReopenings.closedHow, corrective: billReopenings.correctiveSaleId })
      .from(billReopenings)
      .where(eq(billReopenings.workingOrderId, billId))
      .orderBy(asc(billReopenings.reopenedAt));
    return rows.at(-1)!;
  });
}

/**
 * For each dish line, which of the receipts of `billIds` still charge it: a receipt, read at its
 * latest version, charges a dish when a row of the receipt or of its correctives links it and the
 * rows correcting that row have not taken all of it back.
 */
async function liveReceiptsByDish(billIds: string[]): Promise<Map<string, string[]>> {
  return run(async (tx) => {
    const receipts = await tx
      .select({ id: sales.id })
      .from(sales)
      .where(
        sql`${sales.workingOrderId} in (select value from json_each(${JSON.stringify(billIds)}))`,
      );
    const live = new Map<string, string[]>();
    for (const { id } of receipts) {
      const latest = await latestVersionOf(tx, brandSaleId(id));
      const family = await tx
        .select({ id: sales.id })
        .from(sales)
        .where(sql`${sales}.id = ${id} or ${correctivesOf(sql`${sales}`, sql`${id}`)}`);
      const ids = family.map((row) => row.id);
      expect(ids).toContain(latest);
      const rows = await tx
        .select({ id: saleLines.id, gross: saleLines.lineGross, of: saleLines.correctsLineId })
        .from(saleLines)
        .where(sql`${saleLines.saleId} in (select value from json_each(${JSON.stringify(ids)}))`);
      const left = new Map<string, number>();
      for (const row of rows) if (row.of === null) left.set(row.id, row.gross ?? 0);
      for (const row of rows)
        if (row.of !== null && left.has(row.of))
          left.set(row.of, left.get(row.of)! + (row.gross ?? 0));
      const charging = [...left].filter(([, gross]) => gross > 0).map(([row]) => row);
      const links = await tx
        .select({ dish: saleLineDishes.dishLineId })
        .from(saleLineDishes)
        .where(
          sql`${saleLineDishes.saleLineId} in (select value from json_each(${JSON.stringify(charging)}))`,
        );
      for (const { dish } of links) live.set(dish, [...new Set([...(live.get(dish) ?? []), id])]);
    }
    return live;
  });
}

async function expectNoDishOnTwoLiveReceipts(...billIds: string[]): Promise<void> {
  const twice = [...(await liveReceiptsByDish(billIds))].filter(
    ([, receipts]) => receipts.length > 1,
  );
  expect(twice).toEqual([]);
}

/** The sales queued to print, oldest first, among `saleIds`. */
async function printedOf(...saleIds: string[]): Promise<string[]> {
  return run(async (tx) =>
    (
      await tx
        .select({ saleId: printJobs.saleId })
        .from(printJobs)
        .where(
          sql`${printJobs.saleId} in (select value from json_each(${JSON.stringify(saleIds)}))`,
        )
        .orderBy(sql`${printJobs}.rowid`)
    ).map(({ saleId }) => saleId!),
  );
}

/** The bill's dish lines by name, and the dish names a sale's rows link. */
async function dishNamesLinkedBy(saleId: string): Promise<string[]> {
  return run(async (tx) =>
    (
      await tx
        .select({ name: workingOrderLines.name })
        .from(saleLineDishes)
        .innerJoin(saleLines, eq(saleLines.id, saleLineDishes.saleLineId))
        .innerJoin(workingOrderLines, eq(workingOrderLines.id, saleLineDishes.dishLineId))
        .where(eq(saleLines.saleId, saleId))
        .orderBy(saleLines.lineNo)
    ).map(({ name }) => name),
  );
}

/** A reopened takeaway bill of a Rice pot (11.00) and a House wine (5.50), printed unpaid. */
async function reopenedRiceAndWine() {
  const { partyId, billId } = await taken("Rice pot", "House wine");
  const receiptId = await print(billId);
  await reopen(billId);
  return { partyId, billId, receiptId };
}

/** Pays the whole of the bill in cash. */
async function payInFull(billId: string, amount: string) {
  await takeBillPayment(
    specDeps(current.spec),
    venue().cfg,
    billId,
    {
      submissionId: randomUUID(),
      kind: "contribution",
      amount,
      method: "cash",
      tendered: amount,
      applied: amount,
      tip: "0.00",
    },
    venue().operator,
  );
}

describe("a dish moved off a reopened bill", () => {
  it("files the reopened bill's correction before the receipt of the bill it went to", async () => {
    const { partyId, billId, receiptId } = await reopenedRiceAndWine();
    const other = await moveToNewBill(partyId, billId, "House wine");
    const before = await lastSaleRowid();

    const otherReceipt = await print(other);

    const filed = await salesSince(before);
    expect(filed.map((sale) => [sale.workingOrderId, sale.correctsSaleId])).toEqual([
      [null, receiptId],
      [other, null],
    ]);
    expect(filed[1]!.id).toBe(otherReceipt);
    expect(await corrective(filed[0]!.id)).toMatchObject({
      corrects: receiptId,
      total: "-5.50",
      lines: [expect.objectContaining({ name: "House wine", quantity: "-1", of: "House wine" })],
      restated: { total: "11.00" },
    });
    expect(await dishNamesLinkedBy(otherReceipt)).toEqual(["House wine"]);
    expect(await reopeningOf(billId)).toEqual({ closedHow: "split", corrective: filed[0]!.id });
    expect(await printedOf(filed[0]!.id)).toEqual([filed[0]!.id]);
    await expectNoDishOnTwoLiveReceipts(billId, other);
  });

  it("credits the reopened bill to zero before the other bill's receipt when every dish went", async () => {
    const { partyId, billId, receiptId } = await reopenedRiceAndWine();
    const other = await moveToNewBill(partyId, billId, "Rice pot", "House wine");
    const before = await lastSaleRowid();

    const otherReceipt = await print(other);

    const filed = await salesSince(before);
    expect(filed.map((sale) => [sale.workingOrderId, sale.correctsSaleId, sale.total])).toEqual([
      [null, receiptId, -1650],
      [other, null, 1650],
    ]);
    expect(filed[1]!.id).toBe(otherReceipt);
    expect(await dishNamesLinkedBy(otherReceipt)).toEqual(["Rice pot", "House wine"]);
    expect(await reopeningOf(billId)).toEqual({ closedHow: "split", corrective: filed[0]!.id });
    expect(await printedOf(filed[0]!.id)).toEqual([filed[0]!.id]);
    await expectNoDishOnTwoLiveReceipts(billId, other);
  });

  it("does the same when the other bill is paid in full, never printed", async () => {
    const { partyId, billId, receiptId } = await reopenedRiceAndWine();
    const other = await moveToNewBill(partyId, billId, "House wine");
    const before = await lastSaleRowid();

    await payInFull(other, "5.50");

    const filed = await salesSince(before);
    expect(filed.map((sale) => [sale.workingOrderId, sale.correctsSaleId, sale.total])).toEqual([
      [null, receiptId, -550],
      [other, null, 550],
    ]);
    expect(await reopeningOf(billId)).toEqual({ closedHow: "split", corrective: filed[0]!.id });
    await expectNoDishOnTwoLiveReceipts(billId, other);
  });

  it("lists the reopened bill's correction as not delivered when no receipt printer is on", async () => {
    const { partyId, billId, receiptId } = await reopenedRiceAndWine();
    const other = await moveToNewBill(partyId, billId, "House wine");
    const before = await lastSaleRowid();
    const switchedOff = venue()
      .db.all<{ id: string }>(sql`select id from printers where active = 1`)
      .map(({ id }) => id);
    venue().db.run(sql`update printers set active = 0`);
    try {
      await payInFull(other, "5.50");
    } finally {
      venue().db.run(
        sql`update printers set active = 1 where id in (select value from json_each(${JSON.stringify(switchedOff)}))`,
      );
    }

    const filed = await salesSince(before);
    expect(filed.map((sale) => [sale.workingOrderId, sale.correctsSaleId])).toEqual([
      [null, receiptId],
      [other, null],
    ]);
    expect(await reopeningOf(billId)).toEqual({ closedHow: "split", corrective: filed[0]!.id });
    expect(await printedOf(filed[0]!.id)).toEqual([]);
    expect(await alertsOf(venue(), filed[0]!.id)).toEqual(["failed"]);
  });

  it("closes the bill the dish came from first when both are reopened and the other is closed", async () => {
    const { partyId, billId } = await taken("Rice pot", "House wine", "Toast");
    const other = await moveToNewBill(partyId, billId, "Toast");
    const receiptId = await print(billId);
    const otherReceipt = await print(other);
    await reopen(billId);
    await reopen(other);
    await moveTo(partyId, billId, other, "House wine");
    const before = await lastSaleRowid();

    const closed = await close(other);

    const filed = await salesSince(before);
    expect(filed.map((sale) => [sale.correctsSaleId, sale.total])).toEqual([
      [receiptId, -550],
      [otherReceipt, 550],
    ]);
    expect(closed.saleId).toBe(filed[1]!.id);
    expect(await reopeningOf(billId)).toEqual({ closedHow: "split", corrective: filed[0]!.id });
    expect(await reopeningOf(other)).toEqual({ closedHow: "printed", corrective: filed[1]!.id });
    await expectNoDishOnTwoLiveReceipts(billId, other);
  });

  it(
    "closes two reopened bills that each took a dish of the other, each once",
    async () => {
      const { partyId, billId } = await taken("Rice pot", "House wine", "Toast");
      const other = await moveToNewBill(partyId, billId, "Toast");
      const receiptId = await print(billId);
      const otherReceipt = await print(other);
      await reopen(billId);
      await reopen(other);
      await moveTo(partyId, billId, other, "House wine");
      await moveTo(partyId, other, billId, "Toast");
      const before = await lastSaleRowid();

      await close(other);

      const filed = await salesSince(before);
      expect(filed.map((sale) => sale.correctsSaleId)).toEqual([receiptId, otherReceipt]);
      expect(await reopeningOf(billId)).toEqual({ closedHow: "split", corrective: filed[0]!.id });
      expect(await reopeningOf(other)).toEqual({ closedHow: "printed", corrective: filed[1]!.id });
      await expectNoDishOnTwoLiveReceipts(billId, other);
    },
    // Bounds a slow loop. Two closes calling each other never yield, so no timer fires: the
    // venue's frozen-holder watchdog ends that run instead, as a failure.
    15_000,
  );

  it("leaves a bill reopened again alone when an earlier close already took the dish off it", async () => {
    const { partyId, billId } = await reopenedRiceAndWine();
    const other = await moveToNewBill(partyId, billId, "House wine");
    await close(billId);
    await reopen(billId);
    await discount(billId, null);
    const before = await lastSaleRowid();

    const otherReceipt = await print(other);

    const filed = await salesSince(before);
    expect(filed.map((sale) => [sale.id, sale.workingOrderId, sale.correctsSaleId])).toEqual([
      [otherReceipt, other, null],
    ]);
    expect(await reopeningOf(billId)).toEqual({ closedHow: null, corrective: null });
    await expectNoDishOnTwoLiveReceipts(billId, other);
  });

  it("files the correction first for a dish an earlier close added, moved off the bill reopened again", async () => {
    const { partyId, billId, receiptId } = await reopenedRiceAndWine();
    await add(billId, "Nibble");
    const added = (await close(billId)).saleId;
    expect(await dishNamesLinkedBy(added!)).toEqual(["Nibble"]);
    await reopen(billId);
    const other = await moveToNewBill(partyId, billId, "Nibble");
    const before = await lastSaleRowid();

    const otherReceipt = await print(other);

    const filed = await salesSince(before);
    expect(filed.map((sale) => [sale.workingOrderId, sale.correctsSaleId, sale.total])).toEqual([
      [null, receiptId, -125],
      [other, null, 125],
    ]);
    expect(filed[1]!.id).toBe(otherReceipt);
    expect(await dishNamesLinkedBy(otherReceipt)).toEqual(["Nibble"]);
    expect(await reopeningOf(billId)).toEqual({ closedHow: "split", corrective: filed[0]!.id });
    await expectNoDishOnTwoLiveReceipts(billId, other);
  });

  it("keeps a captured card payment and leaves the other bill unissued when the correction is refused", async () => {
    const { partyId, billId, receiptId } = await reopenedRiceAndWine();
    const other = await moveToNewBill(partyId, billId, "House wine");
    const paymentId = await capturedCard(other, 550);
    const before = await lastSaleRowid();
    const deps = specDeps(current.spec);
    const refuse = vi
      .spyOn(deps.backend, "refuseUntilRecordable")
      .mockRejectedValue(new AppError("clock.unconfirmed", {}));
    try {
      await expect(
        run((tx) => completeBillPayment(tx, deps, venue().cfg, paymentId, new Date())),
      ).rejects.toMatchObject({ code: "clock.unconfirmed" });
    } finally {
      refuse.mockRestore();
    }

    expect(await salesSince(before)).toEqual([]);
    expect(await paymentState(paymentId)).toBe("pending");
    expect(await reopeningOf(billId)).toEqual({ closedHow: null, corrective: null });

    await run((tx) => completeBillPayment(tx, deps, venue().cfg, paymentId, new Date()));

    const filed = await salesSince(before);
    expect(filed.map((sale) => [sale.workingOrderId, sale.correctsSaleId])).toEqual([
      [null, receiptId],
      [other, null],
    ]);
    expect(await paymentState(paymentId)).toBe("received");
    await expectNoDishOnTwoLiveReceipts(billId, other);
  });
});

/** A pending card payment of `cents` on the bill whose provider row captured it. */
async function capturedCard(billId: string, cents: number): Promise<string> {
  const { cfg, operator } = venue();
  return run(async (tx) => {
    const [row] = await tx
      .insert(billPayments)
      .values({
        workingOrderId: billId,
        submissionId: randomUUID(),
        fingerprint: "captured",
        kind: "contribution",
        method: "card",
        applied: cents,
        tip: 0,
        state: "pending",
        requestedBy: operator.personId,
        source: "device",
        deviceId: cfg.origin.deviceId,
      })
      .returning({ id: billPayments.id });
    await insertCapturedPayment(tx, {
      origin: cfg.origin,
      nodeId: cfg.nodeId,
      workingOrderId: brandWorkingOrderId(billId),
      provider: "fake",
      paymentRef: `captured-${randomUUID()}`,
      amount: centsToDecimal(cents),
      settledAt: new Date(),
      billPaymentId: row!.id,
    });
    return row!.id;
  });
}

async function paymentState(paymentId: string) {
  return run(async (tx) => {
    const [row] = await tx
      .select({ state: billPayments.state })
      .from(billPayments)
      .where(eq(billPayments.id, paymentId));
    return row!.state;
  });
}
