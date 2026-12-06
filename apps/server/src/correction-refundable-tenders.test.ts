import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { invoiceCorrections, refunds, tenders } from "@waitron/db";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send } from "./testing/bill-venue.js";
import { openCorrection, previewedSplit } from "./testing/invoice-correction.js";
import "./errors.js";

// Finishing an open correction of the table's ticket (S/101) on the deposit it took off (S/90),
// through S/101's own refundable-payments list and refund address (A1885 Route A plan, §1's
// example, DA7 and PR 2a Task 3c), against a venue that files real Veri*Factu records.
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
const { exampleTable, giveBack, refundsOf } = advanceBills(() => advanceVenue);
const supervisor = () => ({ personId: venue().adminId, pin: "1234" });

async function tenderOf(saleId: string): Promise<string> {
  const [row] = await inTx(venue(), (tx) =>
    tx.select({ id: tenders.id }).from(tenders).where(eq(tenders.saleId, saleId)),
  );
  return row!.id;
}

async function openCorrectionId(saleId: string): Promise<string> {
  const [row] = await inTx(venue(), (tx) =>
    tx
      .select({ id: invoiceCorrections.id })
      .from(invoiceCorrections)
      .where(eq(invoiceCorrections.originalSaleId, saleId)),
  );
  return row!.id;
}

/** Opens a correction of `gross` on `saleId` through Correct invoice, with no money back yet. */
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
  expect(opened.json, JSON.stringify(opened.json)).toMatchObject({ correction: { state: "open" } });
  return (opened.json.correction as { id: string }).id;
}

const listOf = (saleId: string) =>
  send(venue().app, venue().cookie, "GET", `/api/transactions/${saleId}/refundable-tenders`);

/** A hand-keyed card refund of `amount` on `tenderId`, sent to `saleId`'s refund address. */
function cardRefund(
  saleId: string,
  tenderId: string,
  amount: string,
  correctionId?: string,
  submissionId = randomUUID(),
) {
  return send(venue().app, venue().cookie, "POST", `/api/transactions/${saleId}/refunds`, {
    submissionId,
    tenderId,
    appliedAmount: amount,
    tipAmount: "0.00",
    reason: "Sent back",
    manualConfirmed: true,
    ...(correctionId === undefined ? {} : { invoiceCorrectionId: correctionId }),
    override: supervisor(),
  });
}

function refundRowsOf(saleId: string) {
  return inTx(venue(), (tx) =>
    tx
      .select({ id: refunds.id, submissionId: refunds.submissionId })
      .from(refunds)
      .where(eq(refunds.saleId, saleId)),
  );
}

describe("finishing a correction of the table's ticket on the deposit it took off", () => {
  it("lists only the ticket's own payments while no correction is open", async () => {
    const { saleId } = await exampleTable("card", "cash");

    const list = await listOf(saleId);

    expect(list.status).toBe(200);
    expect((list.json as unknown as { tenderId: string }[]).map((row) => row.tenderId)).toEqual([
      await tenderOf(saleId),
    ]);
  });

  it("after the cash press leaves €5.50, lists the deposit's card holding €22.00, and a €5.50 refund on it at the ticket's address is recorded on the deposit", async () => {
    const { saleId, advanceId } = await exampleTable("card", "cash");
    const card = await tenderOf(advanceId);
    await giveBack(saleId, "55.00");
    const correctionId = await openCorrectionId(saleId);

    const list = await listOf(saleId);

    expect(list.status).toBe(200);
    // The ticket's own cash, all given back, is no longer listed.
    expect(list.json).toEqual([
      {
        tenderId: card,
        method: "card",
        last4: null,
        appliedRemaining: "22.00",
        tipRemaining: "0.00",
        pendingRefundId: null,
        manual: true,
        saleId: advanceId,
        waiting: null,
      },
    ]);

    const submissionId = randomUUID();
    const refunded = await cardRefund(saleId, card, "5.50", correctionId, submissionId);

    expect(refunded.status, JSON.stringify(refunded.json)).toBe(200);
    expect(refunded.json).toMatchObject({
      saleId: advanceId,
      tenderId: card,
      state: "completed",
      appliedAmount: "5.50",
    });
    expect(await refundsOf(advanceId)).toEqual([{ appliedAmount: 550, state: "completed" }]);
    expect(await refundsOf(saleId)).toEqual([{ appliedAmount: 4950, state: "completed" }]);

    // The same request sent again, as a till resuming its saved refund does, answers that refund.
    const again = await cardRefund(saleId, card, "5.50", correctionId, submissionId);
    expect(again.status, JSON.stringify(again.json)).toBe(200);
    expect(again.json).toMatchObject({ id: refunded.json.id, saleId: advanceId });
    expect(await refundRowsOf(advanceId)).toEqual([{ id: refunded.json.id, submissionId }]);
    const read = await send(
      venue().app,
      venue().cookie,
      "GET",
      `/api/tender-refunds/${refunded.json.id as string}`,
    );
    expect(read.status).toBe(200);
    expect(read.json).toMatchObject({ saleId: advanceId, state: "completed" });
  });

  it("while the ticket's own payments still hold money, lists the deposit's card waiting with what they hold, and refuses a refund on it", async () => {
    const { saleId, advanceId } = await exampleTable("card", "cash");
    const card = await tenderOf(advanceId);
    const correctionId = await open(saleId, "55.00");

    const list = await listOf(saleId);

    expect(list.status).toBe(200);
    expect((list.json as unknown as Record<string, unknown>[])[1]).toMatchObject({
      tenderId: card,
      appliedRemaining: "22.00",
      saleId: advanceId,
      waiting: { code: "invoice_correction.own_money_left", params: { money: "49.50" } },
    });
    expect(await cardRefund(saleId, card, "5.00", correctionId)).toEqual({
      status: 409,
      json: {
        code: "invoice_correction.own_money_left",
        params: { correctionId, money: "49.50" },
      },
    });
    expect(await refundsOf(advanceId)).toEqual([]);
  });

  it("refuses a refund at the ticket's address on its deposit's card that names no correction, or another ticket's correction", async () => {
    const { saleId, advanceId } = await exampleTable("card", "cash");
    const other = await exampleTable("card", "cash");
    const card = await tenderOf(advanceId);
    await giveBack(saleId, "55.00");
    await giveBack(other.saleId, "55.00");

    expect(await cardRefund(saleId, card, "5.50")).toEqual({
      status: 409,
      json: { code: "tender.refund_unavailable", params: { tenderId: card } },
    });
    expect(await cardRefund(saleId, card, "5.50", await openCorrectionId(other.saleId))).toEqual({
      status: 409,
      json: { code: "tender.refund_unavailable", params: { tenderId: card } },
    });
    expect(await refundsOf(advanceId)).toEqual([]);
  });

  it("refuses a refund at the ticket's address on another ticket's deposit, naming the ticket's own open correction", async () => {
    const { saleId } = await exampleTable("card", "cash");
    const other = await exampleTable("card", "cash");
    const otherCard = await tenderOf(other.advanceId);
    await giveBack(saleId, "55.00");

    expect((await listOf(saleId)).json as unknown as { tenderId: string }[]).not.toContainEqual(
      expect.objectContaining({ tenderId: otherCard }),
    );
    expect(await cardRefund(saleId, otherCard, "5.50", await openCorrectionId(saleId))).toEqual({
      status: 409,
      json: { code: "tender.refund_unavailable", params: { tenderId: otherCard } },
    });
    expect(await refundsOf(other.advanceId)).toEqual([]);
  });
});
