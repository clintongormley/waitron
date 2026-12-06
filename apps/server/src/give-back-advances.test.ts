import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { invoiceCorrections, tenders } from "@waitron/db";
import { listAdjustmentReasons } from "@waitron/adjustments";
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
const {
  exampleTable,
  previewGiveBack,
  giveBack,
  refundsOf,
  seated,
  advance,
  cardDeposit,
  cash,
  payRest,
  restId,
  advanceFacts,
} = advanceBills(() => advanceVenue);

/** §1's dishes, €22.00 of deposits taken off as `deposits` pay them, in that order, and €49.50
 * paid on the night as `rest` pays it; the ticket's sale id and each deposit's. */
async function tableWith(
  deposits: readonly ["cash" | "card" | "reader", string][],
  rest: readonly ["cash" | "card", string][],
): Promise<{ saleId: string; depositIds: string[] }> {
  const billId = await seated("Burger", "Salad", "Bottle of wine", "Bottle of wine");
  const depositIds: string[] = [];
  for (const [method, amount] of deposits)
    depositIds.push(
      method === "cash"
        ? await advance(billId, amount)
        : await cardDeposit(billId, amount, method === "reader" ? "reader" : "manual"),
    );
  for (const [method, amount] of rest) {
    const paid = await cash(
      billId,
      amount,
      method === "cash" ? {} : { method: "card", entry: "manual", tendered: undefined },
    );
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
  }
  return { saleId: await restId(billId), depositIds };
}

/** The press `giveBack` sends for `amount` of `saleId` on `way`, as its preview answers it, to be
 * sent again as a till does after a timeout. */
async function pressBody(saleId: string, amount: string, way = "cash") {
  const request = { purpose: "goodwill", amount, extra: "0.00", way };
  const shown = await previewGiveBack(saleId, request);
  expect(shown.status, JSON.stringify(shown.json)).toBe(200);
  const [reason] = await inTx(venue(), (tx) => listAdjustmentReasons(tx));
  return {
    ...request,
    reasonId: reason!.id,
    note: "Money given back",
    expected: shown.json.parts,
    submissionIds: {
      refund: randomUUID(),
      extra: randomUUID(),
      correction: randomUUID(),
      leg: randomUUID(),
    },
    override: { personId: venue().adminId, pin: "1234" },
  };
}

const press = (saleId: string, body: Record<string, unknown>) =>
  send(venue().app, venue().cookie, "POST", `/api/transactions/${saleId}/give-back`, body);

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

  it("both paid in cash: one cash way holds both tickets' cash, and a €55.00 preview on it leaves nothing under way", async () => {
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

  it("a cash press sent again, as a till does after a timeout, answers its first result when its cash came from a deposit's cash too", async () => {
    // The €3.00 cash deposit is taken off before the €19.00 card one, so the cash press of €55.00
    // gives €49.50 and €3.00 and leaves €2.50 for the card deposit: the correction stays open.
    const { saleId, depositIds } = await tableWith(
      [
        ["cash", "3.00"],
        ["card", "19.00"],
      ],
      [["cash", "49.50"]],
    );
    const body = await pressBody(saleId, "55.00");
    const first = await press(saleId, body);
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    expect(first.json).toMatchObject({ underWay: { left: "2.50", moneyBack: "52.50" } });

    const again = await press(saleId, body);

    expect(again).toEqual(first);
    expect(await refundsOf(saleId)).toEqual([{ appliedAmount: 4950, state: "completed" }]);
    expect(await refundsOf(depositIds[0]!)).toEqual([{ appliedAmount: 300, state: "completed" }]);
  });

  it("the ticket paid partly by card and the deposit in cash: a cash press gives only the ticket's own cash, as its preview says, the deposit's cash waiting for the ticket's card", async () => {
    const { saleId, depositIds } = await tableWith(
      [["cash", "22.00"]],
      [
        ["cash", "10.00"],
        ["card", "39.50"],
      ],
    );
    expect((await viewOf(saleId)).ways.find((row) => row.way === "cash")).toMatchObject({
      moneyLeft: "32.00",
      reason: null,
    });
    expect(await previewGiveBack(saleId, { purpose: "goodwill", amount: "55.00" })).toMatchObject({
      status: 200,
      json: {
        parts: [{ kind: "correction", amount: "55.00", way: "cash" }],
        leftUnderWay: "45.00",
      },
    });

    const given = await press(saleId, await pressBody(saleId, "55.00"));

    expect(given.status, JSON.stringify(given.json)).toBe(200);
    expect(given.json).toMatchObject({ underWay: { left: "45.00", moneyBack: "10.00" } });
    expect(await refundsOf(saleId)).toEqual([{ appliedAmount: 1000, state: "completed" }]);
    expect(await refundsOf(depositIds[0]!)).toEqual([]);
  });

  it("does not offer cash instead on the deposit's card while the ticket's own payments hold money", async () => {
    const { saleId, advanceId } = await exampleTable("card", "cash");
    const card = await tenderOf(advanceId);
    const reason = { code: "invoice_correction.own_money_left", params: { money: "49.50" } };

    expect((await viewOf(saleId)).ways.find((row) => row.way === card)?.cashInstead).toEqual({
      available: false,
      reason,
    });
    expect(
      await previewGiveBack(saleId, {
        purpose: "goodwill",
        amount: "5.00",
        way: card,
        cashInstead: true,
      }),
    ).toEqual({ status: 409, json: reason });
  });

  it("the deposit paid on the card reader: once the ticket's own payments hold nothing, a press on that card refunds the deposit's capture and records it on the deposit", async () => {
    const { saleId, depositIds } = await tableWith([["reader", "22.00"]], [["cash", "49.50"]]);
    const depositId = depositIds[0]!;
    await giveBack(saleId, "49.50");
    const card = await tenderOf(depositId);
    expect((await viewOf(saleId)).ways).toMatchObject([
      { way: card, manual: false, moneyLeft: "22.00", reason: null },
    ]);
    const calls = venue().card.refundCalls.length;

    const given = await giveBack(saleId, "5.50", card);

    expect(given.json).toMatchObject({
      parts: [{ kind: "correction", amount: "5.50" }],
      underWay: { legs: [{ saleId: depositId, state: "completed", appliedAmount: "5.50" }] },
    });
    expect(
      venue()
        .card.refundCalls.slice(calls)
        .map((call) => String(call.amount)),
    ).toEqual(["5.50"]);
    expect(await refundsOf(depositId)).toEqual([{ appliedAmount: 550, state: "completed" }]);
    expect(await refundsOf(saleId)).toEqual([{ appliedAmount: 4950, state: "completed" }]);
  });
});

describe("Give money back's dishes on a ticket that took a deposit off", () => {
  const { seatedTakeaway } = advanceBills(() => advanceVenue);

  /** The advances plan's example 2, taken away: Salad bowl €20.00 at 10% and Wine case €80.00 at
   * 21%, a €50.00 advance at 10% taken off and €50.00 paid for the rest, both in cash. */
  async function example2() {
    const billId = await seatedTakeaway("Salad bowl", "Wine case");
    const advanceId = await advance(billId, "50.00");
    await payRest(billId, "50.00");
    return { saleId: await restId(billId), advanceId };
  }

  /** Why a dish the deposits paid for in full has nothing left to give back. */
  const paidBy = async (...advanceIds: string[]) => ({
    code: "give_back.paid_by_advance",
    params: {
      invoiceNumbers: await Promise.all(
        advanceIds.map(async (id) => (await advanceFacts(id)).invoiceNumber),
      ),
    },
  });

  const dishes = (saleId: string, lineId: string, amount: string) =>
    previewGiveBack(saleId, { purpose: "dishes", amount, lineIds: [lineId] });

  it("shows a dish only what a press on it can give back: the salad the advance covers has nothing left while the ticket's own payments cover any press on it", async () => {
    const { saleId, advanceId } = await example2();

    const { lines } = await viewOf(saleId);
    expect(lines.map(({ left, available, reason }) => ({ left, available, reason }))).toEqual([
      { left: "0.00", available: false, reason: await paidBy(advanceId) },
      { left: "80.00", available: true, reason: null },
    ]);
    expect((await dishes(saleId, lines[1]!.id, "30.00")).status).toBe(200);
    expect((await dishes(saleId, lines[1]!.id, "80.00")).status).toBe(200);
  });

  it("on §1's table, the dishes show what the ticket's own payments hold, the deposit's share off the last, and a press on each for what it shows answers", async () => {
    const { saleId, advanceId } = await exampleTable("cash");

    const { lines } = await viewOf(saleId);
    expect(lines.map(({ left, available, reason }) => ({ left, available, reason }))).toEqual([
      { left: "16.50", available: true, reason: null },
      { left: "11.00", available: true, reason: null },
      { left: "22.00", available: true, reason: null },
      { left: "0.00", available: false, reason: await paidBy(advanceId) },
    ]);
    for (const line of lines.slice(0, 3)) {
      const shown = await dishes(saleId, line.id, line.left);
      expect(shown.status, JSON.stringify(shown.json)).toBe(200);
    }
  });
});
