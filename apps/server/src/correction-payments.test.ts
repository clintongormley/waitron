import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { billAdvances, refunds, tenders } from "@waitron/db";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { saleId as brandSaleId } from "@waitron/shared";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send } from "./testing/bill-venue.js";
import { openCorrection, previewedSplit } from "./testing/invoice-correction.js";
import { readCorrectableNow } from "./invoice-corrections.js";
import "./errors.js";

// The payments a correction of the table's ticket pays from: its own, then the deposit it took off
// (A1885 Route A plan, §1's example and DA7), against a venue that files real Veri*Factu records.
let advanceVenue: AdvanceVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    advanceVenue = await provisionAdvanceVenue(db);
  },
});

const venue = () => advanceVenue.venue;
const { seated, cash, advance, payRest, restId } = advanceBills(() => advanceVenue);
const supervisor = () => ({ personId: venue().adminId, pin: "1234" });

/** §1's table: €71.50 of dishes at 10%, a €22.00 deposit (S/90) taken off, €49.50 paid in cash on
 * the night (S/101); the deposit paid by hand-keyed card when `deposit` says so. */
async function table(deposit: "cash" | "card") {
  const billId = await seated("Burger", "Salad", "Bottle of wine", "Bottle of wine");
  let advanceId: string;
  if (deposit === "cash") advanceId = await advance(billId, "22.00");
  else {
    const paid = await cash(billId, "22.00", {
      ownReceipt: true,
      method: "card",
      entry: "manual",
      tendered: undefined,
    });
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const [row] = await inTx(venue(), (tx) =>
      tx.select().from(billAdvances).where(eq(billAdvances.workingOrderId, billId)),
    );
    advanceId = row!.advanceSaleId;
  }
  await payRest(billId, "49.50");
  return { saleId: await restId(billId), advanceId };
}

async function open(saleId: string, gross: string): Promise<string> {
  const [reason] = await inTx(venue(), (tx) => listAdjustmentReasons(tx));
  const opened = await openCorrection(
    venue(),
    saleId,
    {
      submissionId: randomUUID(),
      gross,
      reasonId: reason!.id,
      note: "Sent back",
      expectedSplit: await previewedSplit(venue(), saleId, { gross }),
      override: supervisor(),
    },
    venue().cookie,
  );
  expect(opened.json, JSON.stringify(opened.json)).toMatchObject({
    correction: { state: "open", gross },
  });
  return (opened.json.correction as { id: string }).id;
}

const giveCash = (correctionId: string, amount: string) =>
  send(venue().app, venue().cookie, "POST", `/api/invoice-corrections/${correctionId}/cash`, {
    submissionId: randomUUID(),
    amount,
    override: supervisor(),
  });

async function tenderOf(saleId: string): Promise<string> {
  const [row] = await inTx(venue(), (tx) =>
    tx.select({ id: tenders.id }).from(tenders).where(eq(tenders.saleId, saleId)),
  );
  return row!.id;
}

/** `amount` back on `saleId`'s hand-keyed card payment, as a leg of `correctionId`. */
async function cardLeg(saleId: string, correctionId: string, amount: string) {
  return send(venue().app, venue().cookie, "POST", `/api/transactions/${saleId}/refunds`, {
    submissionId: randomUUID(),
    tenderId: await tenderOf(saleId),
    appliedAmount: amount,
    tipAmount: "0.00",
    reason: "Sent back",
    manualConfirmed: true,
    invoiceCorrectionId: correctionId,
    override: supervisor(),
  });
}

describe("the payments a correction of the table's ticket pays from", () => {
  it("counts the deposit's payment and its deduction, so €55.00 of the €71.50 meal opens on a ticket paid €49.50", async () => {
    const { saleId } = await table("cash");
    const read = await inTx(venue(), (tx) =>
      readCorrectableNow(
        tx,
        venue().backend,
        venue().cfg,
        venue().clock.now(),
        brandSaleId(saleId),
        () => false,
      ),
    );
    expect(read.amounts).toEqual({ refundable: 7150, correctable: 7150 });

    await open(saleId, "55.00");
  });

  it("gives cash back from the ticket's own cash first, then the deposit's", async () => {
    const { saleId, advanceId } = await table("cash");
    const correctionId = await open(saleId, "60.00");

    const given = await giveCash(correctionId, "55.00");

    expect(given.status, JSON.stringify(given.json)).toBe(200);
    const legs = await inTx(venue(), (tx) =>
      tx
        .select({ saleId: refunds.saleId, amount: refunds.appliedAmount, state: refunds.state })
        .from(refunds)
        .orderBy(asc(refunds.appliedAmount)),
    );
    expect(legs.filter((leg) => leg.saleId === saleId || leg.saleId === advanceId)).toEqual([
      { saleId: advanceId, amount: 550, state: "completed" },
      { saleId, amount: 4950, state: "completed" },
    ]);
  });

  it("takes the deposit's card payment only once the ticket's own payments are all in the correction", async () => {
    const { saleId, advanceId } = await table("card");
    const correctionId = await open(saleId, "60.00");

    const early = await cardLeg(advanceId, correctionId, "5.50");
    expect(early).toEqual({
      status: 409,
      json: {
        code: "invoice_correction.own_money_left",
        params: { correctionId, money: "49.50" },
      },
    });

    expect((await giveCash(correctionId, "49.50")).status).toBe(200);
    const later = await cardLeg(advanceId, correctionId, "5.50");
    expect(later.status, JSON.stringify(later.json)).toBe(200);
    expect(later.json).toMatchObject({
      saleId: advanceId,
      appliedAmount: "5.50",
      state: "completed",
    });
  });

  it("refuses a refund on another table's deposit", async () => {
    const { saleId } = await table("cash");
    const other = await table("card");
    const correctionId = await open(saleId, "60.00");
    expect((await giveCash(correctionId, "49.50")).status).toBe(200);

    const refused = await cardLeg(other.advanceId, correctionId, "5.50");

    expect(refused).toEqual({
      status: 409,
      json: {
        code: "invoice_correction.not_open",
        params: { correctionId, state: "open" },
      },
    });
  });
});
