import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { invoiceCorrections, tenders } from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import type { GiveBackView } from "./give-back-read.js";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send } from "./testing/bill-venue.js";

// Give money back on the table's ticket that took a deposit off (A1885 Route A plan, §1's example
// and DA7), against a venue that files real Veri*Factu records. The money goes back here; filing
// the correction that backs the deposit out is Task 4a's.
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
const { exampleTable, previewGiveBack, giveBack, refundsOf } = advanceBills(() => advanceVenue);

async function viewOf(saleId: string): Promise<GiveBackView> {
  const read = await send(
    venue().app,
    venue().cookie,
    "GET",
    `/api/transactions/${saleId}/give-back`,
  );
  expect(read.status, JSON.stringify(read.json)).toBe(200);
  return read.json as unknown as GiveBackView;
}

async function tenderOf(saleId: string): Promise<string> {
  const [row] = await inTx(venue(), (tx) =>
    tx.select({ id: tenders.id }).from(tenders).where(eq(tenders.saleId, saleId)),
  );
  return row!.id;
}

async function openCorrectionOf(saleId: string) {
  const [row] = await inTx(venue(), (tx) =>
    tx
      .select({ id: invoiceCorrections.id, state: invoiceCorrections.state })
      .from(invoiceCorrections)
      .where(eq(invoiceCorrections.originalSaleId, saleId)),
  );
  return row!;
}

describe("Give money back on the table's ticket that took a deposit off", () => {
  it("previews €55.00 of a ticket paid €49.50 as one correction of €55.00", async () => {
    const { saleId } = await exampleTable("cash");

    expect(await previewGiveBack(saleId, { purpose: "goodwill", amount: "55.00" })).toEqual({
      status: 200,
      json: {
        parts: [{ kind: "correction", amount: "55.00", way: "cash", lineIds: [] }],
        leftUnderWay: "0.00",
        needs: ["sale.refund", "sale.rectify"],
        manual: false,
      },
    });
  });

  it("both paid in cash: one cash way holds both tickets' cash, so one press takes €55.00 with nothing left for a second step", async () => {
    const { saleId } = await exampleTable("cash");

    expect((await viewOf(saleId)).ways).toMatchObject([
      { way: "cash", moneyLeft: "71.50", reason: null },
    ]);
    expect(await previewGiveBack(saleId, { purpose: "goodwill", amount: "55.00" })).toMatchObject({
      status: 200,
      json: { leftUnderWay: "0.00" },
    });
  });

  it("once the ticket's own payments hold nothing, a press on the deposit's card gives back from that card", async () => {
    const { saleId, advanceId } = await exampleTable("card", "cash");
    await giveBack(saleId, "49.50");
    const card = await tenderOf(advanceId);
    expect((await viewOf(saleId)).ways).toMatchObject([
      { way: card, moneyLeft: "22.00", reason: null },
    ]);

    await giveBack(saleId, "5.50", card);

    expect(await refundsOf(advanceId)).toEqual([{ appliedAmount: 550, state: "completed" }]);
  });

  it("deposit by card, the rest in cash: the card is held while the ticket's cash holds money, and offered once the cash press leaves €5.50 on the correction", async () => {
    const { saleId, advanceId } = await exampleTable("card", "cash");
    const card = await tenderOf(advanceId);

    const before = await viewOf(saleId);
    expect(before.ways.map(({ way, moneyLeft, reason }) => ({ way, moneyLeft, reason }))).toEqual([
      { way: "cash", moneyLeft: "49.50", reason: null },
      {
        way: card,
        moneyLeft: "22.00",
        reason: { code: "invoice_correction.own_money_left", params: { money: "49.50" } },
      },
    ]);
    expect(
      await previewGiveBack(saleId, { purpose: "goodwill", amount: "5.00", way: card }),
    ).toEqual({
      status: 409,
      json: { code: "invoice_correction.own_money_left", params: { money: "49.50" } },
    });

    const given = await giveBack(saleId, "55.00");

    expect(given.json).toMatchObject({ underWay: { left: "5.50", moneyBack: "49.50" } });
    expect(await refundsOf(saleId)).toEqual([{ appliedAmount: 4950, state: "completed" }]);
    expect(await refundsOf(advanceId)).toEqual([]);
    const after = await viewOf(saleId);
    expect(after.underWay).toMatchObject({ left: "5.50", state: "open" });
    expect(after.ways.find((row) => row.way === card)).toMatchObject({
      moneyLeft: "22.00",
      reason: null,
    });
  });

  it("both by card: the ticket's card press leaves €5.50 on the correction, and the deposit's card then takes it", async () => {
    const { saleId, advanceId } = await exampleTable("card", "card");
    const card = await tenderOf(advanceId);

    const given = await giveBack(saleId, "55.00", await tenderOf(saleId));

    expect(given.json).toMatchObject({ underWay: { left: "5.50", moneyBack: "49.50" } });
    expect(await refundsOf(saleId)).toEqual([{ appliedAmount: 4950, state: "completed" }]);
    expect((await viewOf(saleId)).ways.find((row) => row.way === card)).toMatchObject({
      moneyLeft: "22.00",
      reason: null,
    });

    const correction = await openCorrectionOf(saleId);
    const second = await send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/transactions/${advanceId}/refunds`,
      {
        submissionId: randomUUID(),
        tenderId: card,
        appliedAmount: "5.00",
        tipAmount: "0.00",
        reason: "Sent back",
        manualConfirmed: true,
        invoiceCorrectionId: correction.id,
        override: { personId: venue().adminId, pin: "1234" },
      },
    );
    expect(second.status, JSON.stringify(second.json)).toBe(200);
    expect(await refundsOf(advanceId)).toEqual([{ appliedAmount: 500, state: "completed" }]);
  });
});

describe("Give money back's dishes on a ticket that took a deposit off", () => {
  const { seatedTakeaway, advance, payRest, restId } = advanceBills(() => advanceVenue);

  /** The advances plan's example 2, taken away: Salad bowl €20.00 at 10% and Wine case €80.00 at
   * 21%, a €50.00 advance at 10% taken off and €50.00 paid for the rest, both in cash. */
  async function example2() {
    const billId = await seatedTakeaway("Salad bowl", "Wine case");
    await advance(billId, "50.00");
    await payRest(billId, "50.00");
    return restId(billId);
  }

  const dishes = (saleId: string, lineId: string, amount: string) =>
    previewGiveBack(saleId, { purpose: "dishes", amount, lineIds: [lineId] });

  it("shows a dish only what a press on it can give back: the salad the advance covers has nothing left while the ticket's own payments cover any press on it", async () => {
    const saleId = await example2();

    const { lines } = await viewOf(saleId);
    expect(lines.map(({ left, available }) => ({ left, available }))).toEqual([
      { left: "0.00", available: false },
      { left: "80.00", available: true },
    ]);
    expect((await dishes(saleId, lines[1]!.id, "30.00")).status).toBe(200);
    expect((await dishes(saleId, lines[1]!.id, "80.00")).status).toBe(200);
  });

  it("on §1's table, the dishes show what the ticket's own payments hold, the deposit's share off the last, and a press on each for what it shows answers", async () => {
    const { saleId } = await exampleTable("cash");

    const { lines } = await viewOf(saleId);
    expect(lines.map(({ left, available }) => ({ left, available }))).toEqual([
      { left: "16.50", available: true },
      { left: "11.00", available: true },
      { left: "22.00", available: true },
      { left: "0.00", available: false },
    ]);
    for (const line of lines.slice(0, 3)) {
      const shown = await dishes(saleId, line.id, line.left);
      expect(shown.status, JSON.stringify(shown.json)).toBe(200);
    }
  });
});
