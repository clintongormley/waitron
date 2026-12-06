import { randomUUID } from "node:crypto";
import { asc, eq, inArray, sql } from "drizzle-orm";
import { describe, expect, it, onTestFinished } from "vitest";
import {
  incidents,
  invoiceCorrections,
  refunds,
  saleLines,
  sales,
  tenders,
  workingOrders,
} from "@waitron/db";
import { filedInvoiceOf, filedInvoicesOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { readPaymentsSettings } from "@waitron/payments";
import { centsToDecimal, decimal, decimalToCents, saleId as brandSaleId } from "@waitron/shared";
import { sweepInvoiceCorrections } from "./invoice-correction-alerts.js";
import type { GiveBackView } from "./give-back-read.js";
import {
  advanceBills,
  printed,
  provisionAdvanceVenue,
  spanish,
  type AdvanceVenue,
} from "./testing/advance-bills.js";
import { inTx, send } from "./testing/bill-venue.js";
import { setTipsForTest } from "./testing/payment-settings.js";
import { adminSessionOf, fileBackOut, fileCorrectiveOf } from "./testing/invoice-correction.js";
import * as afterPrint from "./testing/split-after-print-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";

// Give money back on the table's ticket that took a deposit off (A1885 Route A plan, §1's example
// and DA7), and the correction that backs the deposits out filed (§2's filing), against a venue
// that files real Veri*Factu records.
let advanceVenue: AdvanceVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    advanceVenue = await provisionAdvanceVenue(db);
    // Print the bill prints on the till's receipt printer, which the venue's till profile allows.
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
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
  readTicket,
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
async function pressBody(
  saleId: string,
  amount: string,
  way = "cash",
  ask: Record<string, unknown> = {},
) {
  const request = { purpose: "goodwill", amount, extra: "0.00", way, ...ask };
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

async function correctionsOf(saleId: string) {
  return inTx(venue(), (tx) =>
    tx
      .select({
        id: invoiceCorrections.id,
        state: invoiceCorrections.state,
        correctiveSaleId: invoiceCorrections.correctiveSaleId,
      })
      .from(invoiceCorrections)
      .where(eq(invoiceCorrections.originalSaleId, saleId))
      .orderBy(asc(invoiceCorrections.createdAt)),
  );
}

/** The correctives filed against `saleId`, in number order. */
function correctivesAgainst(saleId: string) {
  return inTx(venue(), (tx) =>
    tx
      .select({ id: sales.id, number: sales.invoiceNumber, seriesId: sales.seriesId })
      .from(sales)
      .where(eq(sales.correctsSaleId, saleId))
      .orderBy(asc(sales.invoiceNumber)),
  );
}

/** The filed record of `saleId` as kind, kind of correction, total and the numbers it names,
 * once `@waitron/verifactu`'s `validate` finds no error in it. */
async function filedAs(saleId: string) {
  expect(filedInvoicesOf(venue().db, saleId, new Date()).map((record) => record.errors)).toEqual([
    [],
  ]);
  const record = filedInvoiceOf(venue().db, saleId);
  return {
    kind: `${record.kind} ${record.correctionKind}`,
    total: record.total,
    names: record.corrects.map((invoice) => invoice.number),
  };
}

/** What the correctives of `saleId` and of each of `advanceIds` file, as {@link filedAs}. */
async function backOutFiled(saleId: string, advanceIds: readonly string[]) {
  const filed = async (id: string) =>
    Promise.all((await correctivesAgainst(id)).map((corrective) => filedAs(corrective.id)));
  return {
    table: await filed(saleId),
    advances: await Promise.all(advanceIds.map(filed)),
  };
}

const numberOf = async (saleId: string) => (await advanceFacts(saleId)).invoiceNumber;

async function integrityIssues() {
  return (await inTx(venue(), (tx) => venue().backend.checkIntegrity(tx, venue().cfg.nodeId)))
    .issues;
}

/** The till's refund of `amount` on the deposit `advanceId`'s card toward the open correction of
 * `saleId`, confirmed as hand-keyed. */
async function depositCardRefund(saleId: string, advanceId: string, amount: string) {
  const answer = await send(
    venue().app,
    venue().cookie,
    "POST",
    `/api/transactions/${advanceId}/refunds`,
    {
      submissionId: randomUUID(),
      tenderId: await tenderOf(advanceId),
      appliedAmount: amount,
      tipAmount: "0.00",
      reason: "Sent back",
      manualConfirmed: true,
      invoiceCorrectionId: (await correctionsOf(saleId)).find((row) => row.state === "open")!.id,
      override: { personId: venue().adminId, pin: "1234" },
    },
  );
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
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

  it("once the ticket's own payments hold nothing, a press on the deposit's card gives back from that card, and automatic filing once all the money is back credits the deposit to zero and files the ticket +€16.50", async () => {
    const { saleId, advanceId } = await exampleTable("card", "cash");
    await giveBack(saleId, "49.50");
    const card = await tenderOf(advanceId);
    expect((await viewOf(saleId)).ways).toMatchObject([
      { way: card, moneyLeft: "22.00", reason: null },
    ]);

    await giveBack(saleId, "5.50", card);

    expect(await refundsOf(advanceId)).toEqual([{ appliedAmount: 550, state: "completed" }]);
    expect((await correctionsOf(saleId)).map((row) => row.state)).toEqual(["filed", "filed"]);
    const [table, deposit] = [await numberOf(saleId), await numberOf(advanceId)];
    expect(await backOutFiled(saleId, [advanceId])).toEqual({
      table: [
        { kind: "R5 I", total: "-49.50", names: [table] },
        { kind: "R5 I", total: "16.50", names: [table] },
      ],
      advances: [[{ kind: "R5 I", total: "-22.00", names: [deposit] }]],
    });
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

    await depositCardRefund(saleId, depositIds[1]!, "2.50");

    expect(await refundsOf(depositIds[1]!)).toEqual([{ appliedAmount: 250, state: "completed" }]);
    const table = await numberOf(saleId);
    expect(await backOutFiled(saleId, depositIds)).toEqual({
      table: [{ kind: "R5 S", total: "16.50", names: [table] }],
      advances: [
        [{ kind: "R5 I", total: "-3.00", names: [await numberOf(depositIds[0]!)] }],
        [{ kind: "R5 I", total: "-19.00", names: [await numberOf(depositIds[1]!)] }],
      ],
    });
  });

  it("both paid in cash: one €55.00 press gives the ticket's cash before the deposit's, files both records in the same step, and sent again answers its first result", async () => {
    const { saleId, advanceId } = await exampleTable("cash");
    const body = await pressBody(saleId, "55.00");

    const first = await press(saleId, body);

    expect(first.status, JSON.stringify(first.json)).toBe(200);
    expect(first.json).toMatchObject({ underWay: null });
    expect(await press(saleId, body)).toEqual(first);
    expect(
      await inTx(venue(), (tx) =>
        tx
          .select({ saleId: refunds.saleId, appliedAmount: refunds.appliedAmount })
          .from(refunds)
          .where(inArray(refunds.saleId, [saleId, advanceId]))
          .orderBy(asc(refunds.createdAt), asc(refunds.id)),
      ),
    ).toEqual([
      { saleId, appliedAmount: 4950 },
      { saleId: advanceId, appliedAmount: 550 },
    ]);
    expect((await correctionsOf(saleId)).map((row) => row.state)).toEqual(["filed"]);
    expect(await backOutFiled(saleId, [advanceId])).toEqual({
      table: [{ kind: "R5 S", total: "16.50", names: [await numberOf(saleId)] }],
      advances: [[{ kind: "R5 I", total: "-22.00", names: [await numberOf(advanceId)] }]],
    });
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
      underWay: null,
    });
    expect((await correctionsOf(saleId)).map((row) => row.state)).toEqual(["filed", "filed"]);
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

describe("Filing a correction of the table's ticket that gave a deposit's money back", () => {
  const { seatedTakeaway } = advanceBills(() => advanceVenue);
  const override = () => ({ personId: venue().adminId, pin: "1234" });

  /** Runs every automatic filing and alert to its end, as the box's sweep does. */
  const sweep = () =>
    sweepInvoiceCorrections(
      {
        db: venue().db,
        backend: venue().backend,
        clock: venue().clock,
        admission: testTradingAdmission(),
        cfg: venue().cfg,
      },
      venue().clock.now().instant,
    );

  const readCorrection = (id: string) =>
    send(venue().app, venue().cookie, "GET", `/api/invoice-corrections/${id}`);

  const fileNow = (id: string, expectedSplit: unknown) =>
    send(venue().app, venue().cookie, "POST", `/api/invoice-corrections/${id}/file`, {
      expectedSplit,
      override: override(),
    });

  /** §1's two records, exactly: SR/7 one line crediting S/90 to zero, then SR/8 restating S/101 at
   * €16.50; and what the box shows and prints afterwards. */
  async function expectExampleFiled(saleId: string, advanceId: string) {
    const [deposit, table] = [await numberOf(advanceId), await numberOf(saleId)];
    expect(await backOutFiled(saleId, [advanceId])).toEqual({
      table: [{ kind: "R5 S", total: "16.50", names: [table] }],
      advances: [[{ kind: "R5 I", total: "-22.00", names: [deposit] }]],
    });
    const [sr7] = await correctivesAgainst(advanceId);
    const [sr8] = await correctivesAgainst(saleId);
    expect(filedInvoiceOf(venue().db, sr7!.id)).toMatchObject({
      vatTotal: "-2.00",
      breakdown: [{ base: "-20.00", vat: "-2.00" }],
    });
    expect(filedInvoiceOf(venue().db, sr7!.id).breakdown).toHaveLength(1);
    expect(
      await inTx(venue(), (tx) => tx.select().from(saleLines).where(eq(saleLines.saleId, sr7!.id))),
    ).toHaveLength(1);
    expect(filedInvoiceOf(venue().db, sr8!.id)).toMatchObject({
      vatTotal: "1.50",
      breakdown: [{ base: "15.00", vat: "1.50" }],
      rectifiedAmount: { base: "45.00", vat: "4.50" },
    });
    expect(filedInvoiceOf(venue().db, sr8!.id).breakdown).toHaveLength(1);
    expect([sr8!.seriesId, sr8!.number]).toEqual([sr7!.seriesId, sr7!.number + 1]);
    expect(await integrityIssues()).toEqual([]);

    const left = (await viewOf(saleId)).ways.reduce(
      (sum, way) => sum + Math.round(Number(way.moneyLeft) * 100),
      0,
    );
    expect(left).toBe(1650);
    const paper = printed(await readTicket(sr8!.id));
    expect(paper).toContain("TOTAL 16,50 €");
    expect(paper.filter((entry) => entry.includes(spanish.paymentOnAccount))).toEqual([]);

    const onDeposit = await viewOf(advanceId);
    expect(Object.values(onDeposit.choices).filter((choice) => choice.available)).toEqual([]);
    const plain = await send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/transactions/${advanceId}/refunds`,
      {
        submissionId: randomUUID(),
        tenderId: await tenderOf(advanceId),
        appliedAmount: "1.00",
        tipAmount: "0.00",
        reason: "Sent back",
        manualConfirmed: true,
        override: override(),
      },
    );
    expect(plain).toMatchObject({ status: 409, json: { code: "tender.refund_of_advance" } });
  }

  it("§1's example, filed by automatic filing once all the money is back: SR/7 credits S/90 to zero, then SR/8 restates S/101 at €16.50", async () => {
    const { saleId, advanceId } = await exampleTable("card", "cash");
    await giveBack(saleId, "55.00");

    await depositCardRefund(saleId, advanceId, "5.50");

    expect((await correctionsOf(saleId)).map((row) => row.state)).toEqual(["filed"]);
    expect(
      await inTx(venue(), (tx) =>
        tx.select({ code: incidents.code }).from(incidents).where(eq(incidents.saleId, saleId)),
      ),
    ).toEqual([]);
    await expectExampleFiled(saleId, advanceId);
  });

  it("§1's example again by File now, after a confirmation showing the change's split; a split shown without the back-out is refused, and a second filing of the same back-out is refused with nothing more written", async () => {
    const { saleId, advanceId } = await exampleTable("card", "cash");
    expect((await press(saleId, await pressBody(saleId, "60.00"))).status).toBe(200);
    await depositCardRefund(saleId, advanceId, "5.50");
    const [correction] = await correctionsOf(saleId);
    await sweep();
    expect(await correctivesAgainst(advanceId)).toEqual([]);

    const shown = await readCorrection(correction!.id);
    expect(shown.json.fileNow).toEqual({
      gross: "55.00",
      vatBreakdown: [{ rate: "10.00", base: "30.00", tax: "3.00" }],
    });
    expect(await fileNow(correction!.id, [{ rate: "10.00", base: "50.00", tax: "5.00" }])).toEqual({
      status: 409,
      json: {
        code: "invoice_correction.split_changed",
        params: {
          saleId,
          gross: "55.00",
          vatBreakdown: [{ rate: "10.00", base: "30.00", tax: "3.00" }],
          moneyRefundable: "16.50",
        },
      },
    });

    const filed = await fileNow(
      correction!.id,
      (shown.json.fileNow as { vatBreakdown: unknown }).vatBreakdown,
    );

    expect(filed.status, JSON.stringify(filed.json)).toBe(200);
    await expectExampleFiled(saleId, advanceId);
    const records = await backOutFiled(saleId, [advanceId]);
    expect(
      await fileNow(correction!.id, [{ rate: "10.00", base: "30.00", tax: "3.00" }]),
    ).toMatchObject({ status: 409, json: { code: "invoice_correction.not_open" } });
    expect(await backOutFiled(saleId, [advanceId])).toEqual(records);
    await expect(
      fileBackOut(venue(), brandSaleId(saleId), "1.00", await adminSessionOf(venue())),
    ).rejects.toMatchObject({
      code: "sale.correction_scope_invalid",
      params: { reason: "nothing_to_reverse" },
    });
    expect(await backOutFiled(saleId, [advanceId])).toEqual(records);
    expect(await integrityIssues()).toEqual([]);
  });

  /** The Pay window's figures for the bill whose ticket is `saleId`, as the till reads them. */
  async function payWindowOf(saleId: string) {
    const [sale] = await inTx(venue(), (tx) =>
      tx.select({ billId: sales.workingOrderId }).from(sales).where(eq(sales.id, saleId)),
    );
    const read = await send(
      venue().app,
      venue().cookie,
      "GET",
      `/api/working-orders/${sale!.billId}/payments`,
    );
    expect(read.status, JSON.stringify(read.json)).toBe(200);
    return read.json as {
      total: string;
      received: string;
      outstanding: string;
      overpaid: string;
      payments: { saleId?: string; left?: string; applied: string }[];
    };
  }

  it("after §1's back-out, the Pay window reads €16.50 received on S/101, the €16.50 left on S/90's payment counted, and nothing owed", async () => {
    const { saleId, advanceId } = await exampleTable("card", "cash");
    await giveBack(saleId, "55.00");
    await depositCardRefund(saleId, advanceId, "5.50");
    expect((await correctionsOf(saleId)).map((row) => row.state)).toEqual(["filed"]);

    const shown = await payWindowOf(saleId);

    expect(shown).toMatchObject({ received: "16.50", outstanding: "0.00", overpaid: "0.00" });
    expect(shown.payments.find((payment) => payment.saleId === advanceId)).toMatchObject({
      left: "16.50",
    });
  });

  it("a give-back S/101's own payments cover leaves the deposit taken off, and the Pay window reads it as before", async () => {
    const { saleId, advanceId } = await exampleTable("card", "cash");
    await giveBack(saleId, "10.00");
    expect((await correctionsOf(saleId)).map((row) => row.state)).toEqual(["filed"]);

    const shown = await payWindowOf(saleId);

    expect(shown).toMatchObject({ received: "61.50", outstanding: "0.00", overpaid: "0.00" });
    expect(shown.payments.find((payment) => payment.saleId === advanceId)).toMatchObject({
      left: "22.00",
    });
  });

  it("a second give-back after the back-out leaves what one deposit's cash gave back counted until its correction files", async () => {
    const { saleId, depositIds } = await tableWith(
      [
        ["cash", "11.00"],
        ["card", "11.00"],
      ],
      [["cash", "49.50"]],
    );
    await giveBack(saleId, "55.00");
    expect((await correctionsOf(saleId)).map((row) => row.state)).toEqual(["filed"]);

    await giveBack(saleId, "10.00");

    expect((await correctionsOf(saleId)).map((row) => row.state)).toEqual(["filed", "open"]);
    expect(await refundsOf(depositIds[0]!)).toEqual([
      { appliedAmount: 550, state: "completed" },
      { appliedAmount: 550, state: "completed" },
    ]);
    const shown = await payWindowOf(saleId);
    expect(shown).toMatchObject({ total: "16.50", received: "16.50", outstanding: "0.00" });
    expect(shown.payments.find((payment) => payment.saleId === depositIds[0])).toMatchObject({
      left: "5.50",
    });
  });

  it("money Refund a payment gave back from the deposit while its printed ticket was left unpaid stays in the deposit's left after the back-out, and is given back once", async () => {
    const billId = await seated("Burger", "Salad", "Bottle of wine", "Bottle of wine");
    const advanceId = await advance(billId, "22.00");
    const [bill] = await inTx(venue(), (tx) =>
      tx
        .select({ partyId: workingOrders.partyId })
        .from(workingOrders)
        .where(eq(workingOrders.id, billId)),
    );
    const partyId = bill!.partyId!;
    await afterPrint.printed(venue(), { partyId, tabId: billId });
    const departed = await send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/parties/${partyId}/unpaid-departure`,
      {
        billId,
        expectedPartyRevision: afterPrint.revisionOf(venue(), partyId),
        reason: "Left without paying",
        override: override(),
      },
    );
    expect(departed.status, JSON.stringify(departed.json)).toBe(200);
    const plain = await send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/transactions/${advanceId}/refunds`,
      {
        submissionId: randomUUID(),
        tenderId: await tenderOf(advanceId),
        appliedAmount: "5.00",
        tipAmount: "0.00",
        reason: "Paid too much",
        override: override(),
      },
    );
    expect(plain.status, JSON.stringify(plain.json)).toBe(200);
    expect((await cash(billId, "49.50")).status).toBe(200);
    const saleId = await restId(billId);

    await giveBack(saleId, "55.00");

    expect((await correctionsOf(saleId)).map((row) => row.state)).toEqual(["filed"]);
    expect(
      (await refundsOf(advanceId)).sort((one, other) => one.appliedAmount - other.appliedAmount),
    ).toEqual([
      { appliedAmount: 500, state: "completed" },
      { appliedAmount: 550, state: "completed" },
    ]);
    const shown = await payWindowOf(saleId);
    expect(shown).toMatchObject({ total: "16.50", received: "16.50", outstanding: "0.00" });
    expect(shown.payments.find((payment) => payment.saleId === advanceId)).toMatchObject({
      left: "16.50",
      givenBack: "5.00",
    });
  });

  it("refuses filing, with nothing filed, when the deposit no longer stands at its deduction line", async () => {
    const { saleId, advanceId } = await exampleTable("card", "cash");
    expect((await press(saleId, await pressBody(saleId, "60.00"))).status).toBe(200);
    await depositCardRefund(saleId, advanceId, "5.50");
    const [correction] = await correctionsOf(saleId);
    const split = ((await readCorrection(correction!.id)).json.fileNow as { vatBreakdown: unknown })
      .vatBreakdown;
    const ownCorrective = await fileCorrectiveOf(
      venue(),
      brandSaleId(advanceId),
      "5.00",
      await adminSessionOf(venue()),
    );

    const read = await readCorrection(correction!.id);
    expect(read.status, JSON.stringify(read.json)).toBe(200);
    expect(read.json.fileNow).toBeNull();
    expect(await fileNow(correction!.id, split)).toEqual({
      status: 500,
      json: { code: "server.internal" },
    });

    await sweep();
    expect(await correctivesAgainst(saleId)).toEqual([]);
    expect((await correctivesAgainst(advanceId)).map((row) => row.id)).toEqual([ownCorrective]);
    expect((await correctionsOf(saleId)).map((row) => row.state)).toEqual(["open"]);
  });

  it("a deposit partly given back on its own ticket before the table's ticket took it off: €55.00 back credits what is left of it, €17.00, and restates the ticket at €16.50", async () => {
    const billId = await seated("Burger", "Salad", "Bottle of wine", "Bottle of wine");
    const advanceId = await advance(billId, "22.00");
    await giveBack(advanceId, "5.00");
    await payRest(billId, "54.50");
    const saleId = await restId(billId);

    const given = await press(saleId, await pressBody(saleId, "55.00"));

    expect(given.status, JSON.stringify(given.json)).toBe(200);
    const [deposit, table] = [await numberOf(advanceId), await numberOf(saleId)];
    expect((await backOutFiled(saleId, [advanceId])).table).toEqual([
      { kind: "R5 S", total: "16.50", names: [table] },
    ]);
    const [own, backOut] = await correctivesAgainst(advanceId);
    expect(await filedAs(own!.id)).toEqual({ kind: "R5 S", total: "17.00", names: [deposit] });
    expect(await filedAs(backOut!.id)).toEqual({
      kind: "R5 I",
      total: "-17.00",
      names: [await numberOf(own!.id)],
    });
    expect(filedInvoiceOf(venue().db, backOut!.id).breakdown).toEqual([
      expect.objectContaining({ base: "-15.45", vat: "-1.55" }),
    ]);
    const [restated] = await correctivesAgainst(saleId);
    expect(filedInvoiceOf(venue().db, restated!.id)).toMatchObject({
      vatTotal: "1.50",
      breakdown: [{ base: "15.00", vat: "1.50" }],
    });
    const left = (await viewOf(saleId)).ways.reduce(
      (sum, way) => sum + Math.round(Number(way.moneyLeft) * 100),
      0,
    );
    expect(left).toBe(1650);
    expect(await integrityIssues()).toEqual([]);
  });

  it("two deposits, money given back from the first only, filed by automatic filing once all the money is back: both are credited to zero and the ticket restated at €19.00", async () => {
    const { saleId, depositIds } = await tableWith(
      [
        ["card", "3.00"],
        ["card", "19.00"],
      ],
      [["cash", "49.50"]],
    );
    expect((await press(saleId, await pressBody(saleId, "52.50"))).status).toBe(200);

    await depositCardRefund(saleId, depositIds[0]!, "3.00");

    expect((await correctionsOf(saleId)).map((row) => row.state)).toEqual(["filed"]);
    expect(await refundsOf(depositIds[1]!)).toEqual([]);
    expect(await backOutFiled(saleId, depositIds)).toEqual({
      table: [{ kind: "R5 S", total: "19.00", names: [await numberOf(saleId)] }],
      advances: [
        [{ kind: "R5 I", total: "-3.00", names: [await numberOf(depositIds[0]!)] }],
        [{ kind: "R5 I", total: "-19.00", names: [await numberOf(depositIds[1]!)] }],
      ],
    });
    expect(await integrityIssues()).toEqual([]);
  });

  it("a deposit given back on its own ticket after the table's ticket took it off is not offered on the table's ticket: its view, preview and press agree", async () => {
    const { saleId, advanceId } = await exampleTable("cash");
    await giveBack(saleId, "49.50");
    await giveBack(advanceId, "5.00");

    const view = await viewOf(saleId);
    expect(view.ways.map((way) => way.moneyLeft)).toEqual(view.ways.map(() => "0.00"));
    const request = { purpose: "goodwill", amount: "5.00", extra: "0.00", way: "cash" };
    const shown = await previewGiveBack(saleId, request);
    expect(shown.status).not.toBe(200);
    const [reason] = await inTx(venue(), (tx) => listAdjustmentReasons(tx));
    const pressed = await press(saleId, {
      ...request,
      reasonId: reason!.id,
      note: "Money given back",
      expected: [{ kind: "correction", amount: "5.00", way: "cash", lineIds: [] }],
      submissionIds: {
        refund: randomUUID(),
        extra: randomUUID(),
        correction: randomUUID(),
        leg: randomUUID(),
      },
      override: override(),
    });
    expect(pressed).toEqual(shown);
    expect(await correctionsOf(saleId)).toHaveLength(1);
    expect(await refundsOf(advanceId)).toEqual([{ appliedAmount: 500, state: "completed" }]);
  });

  it("mixed rates, one press: €60.00 off the wine case credits the €50.00 advance to zero and restates the takeaway ticket at €40.00", async () => {
    const billId = await seatedTakeaway("Salad bowl", "Wine case");
    const advanceId = await advance(billId, "50.00");
    await payRest(billId, "50.00");
    const saleId = await restId(billId);
    const wine = (await viewOf(saleId)).lines[1]!;

    const given = await press(
      saleId,
      await pressBody(saleId, "60.00", "cash", { purpose: "dishes", lineIds: [wine.id] }),
    );

    expect(given.status, JSON.stringify(given.json)).toBe(200);
    expect(await backOutFiled(saleId, [advanceId])).toEqual({
      table: [{ kind: "R5 S", total: "40.00", names: [await numberOf(saleId)] }],
      advances: [[{ kind: "R5 I", total: "-50.00", names: [await numberOf(advanceId)] }]],
    });
    const [restated] = await correctivesAgainst(saleId);
    expect(filedInvoiceOf(venue().db, restated!.id).vatTotal).toBe("5.29");
    expect(await integrityIssues()).toEqual([]);
  });

  it("a deposit larger than the night's payment: €30.00 back credits the €100.00 deposit to zero and restates the ticket up at €90.00", async () => {
    const billId = await seated("Tasting menu");
    const advanceId = await advance(billId, "100.00");
    await payRest(billId, "20.00");
    const saleId = await restId(billId);

    expect((await press(saleId, await pressBody(saleId, "30.00"))).status).toBe(200);

    expect(await backOutFiled(saleId, [advanceId])).toEqual({
      table: [{ kind: "R5 S", total: "90.00", names: [await numberOf(saleId)] }],
      advances: [[{ kind: "R5 I", total: "-100.00", names: [await numberOf(advanceId)] }]],
    });
    expect(await integrityIssues()).toEqual([]);
  });

  it("a deposit larger than the night's payment, by File now: the change's split shown is money added, and confirming it files the same two records", async () => {
    const billId = await seated("Tasting menu");
    const advanceId = await cardDeposit(billId, "100.00");
    await payRest(billId, "20.00");
    const saleId = await restId(billId);
    expect((await press(saleId, await pressBody(saleId, "40.00"))).status).toBe(200);
    await depositCardRefund(saleId, advanceId, "10.00");
    const [correction] = await correctionsOf(saleId);

    const shown = await readCorrection(correction!.id);
    expect(shown.json.fileNow).toEqual({
      gross: "30.00",
      vatBreakdown: [{ rate: "10.00", base: "-63.64", tax: "-6.36" }],
    });
    const filed = await fileNow(correction!.id, [{ rate: "10.00", base: "-63.64", tax: "-6.36" }]);

    expect(filed.status, JSON.stringify(filed.json)).toBe(200);
    expect(await backOutFiled(saleId, [advanceId])).toEqual({
      table: [{ kind: "R5 S", total: "90.00", names: [await numberOf(saleId)] }],
      advances: [[{ kind: "R5 I", total: "-100.00", names: [await numberOf(advanceId)] }]],
    });
  });
});

describe("a tip on the deposit's payment", () => {
  /** Tips switched on for the case, and back as they were after it. */
  async function withTips() {
    const { doc } = await inTx(venue(), (tx) => readPaymentsSettings(tx));
    await setTipsForTest(venue().db, true);
    onTestFinished(() => setTipsForTest(venue().db, doc.tipsEnabled));
  }

  /** §1's table, its €22.00 cash deposit carrying `depositTip` and its €49.50 cash on the night
   * `ownTip`; the ticket's sale id and the deposit's. */
  async function tippedTable(depositTip: string, ownTip: string) {
    const billId = await seated("Burger", "Salad", "Bottle of wine", "Bottle of wine");
    const tipped = (amount: string, tip: string) => ({
      addedTip: tip,
      tip,
      tendered: centsToDecimal(decimalToCents(decimal(amount)) + decimalToCents(decimal(tip))),
    });
    const deposit = await cash(billId, "22.00", {
      ownReceipt: true,
      ...tipped("22.00", depositTip),
    });
    expect(deposit.status, JSON.stringify(deposit.json)).toBe(200);
    const own = await cash(billId, "49.50", tipped("49.50", ownTip));
    expect(own.status, JSON.stringify(own.json)).toBe(200);
    const [depositId] = await advanceBills(() => advanceVenue).advancesOf(billId);
    return { saleId: await restId(billId), depositId: depositId! };
  }

  it("offers no extra from the deposit's tip, and the preview and the press refuse it alike, giving nothing back", async () => {
    await withTips();
    const { saleId, depositId } = await tippedTable("2.00", "0.00");

    const view = await viewOf(saleId);
    expect(view.ways.find((way) => way.way === "cash")?.extraLeft).toBe("0.00");
    expect(view.choices.extra.available).toBe(false);
    const ask = { purpose: "extra", amount: "2.00", extra: "0.00", way: "cash" };
    const shown = await previewGiveBack(saleId, ask);
    const [reason] = await inTx(venue(), (tx) => listAdjustmentReasons(tx));
    const pressed = await press(saleId, {
      ...ask,
      reasonId: reason!.id,
      note: "Money given back",
      expected: [{ kind: "extra", amount: "2.00", way: "cash" }],
      submissionIds: {
        refund: randomUUID(),
        extra: randomUUID(),
        correction: randomUUID(),
        leg: randomUUID(),
      },
      override: { personId: venue().adminId, pin: "1234" },
    });

    const refusal = {
      status: 400,
      json: { code: "management.request_invalid", params: { field: "amount" } },
    };
    expect(shown).toMatchObject(refusal);
    expect(pressed).toMatchObject(refusal);
    expect([await refundsOf(saleId), await refundsOf(depositId)]).toEqual([[], []]);
  });

  it("still offers and gives back the tip on the ticket's own payment", async () => {
    await withTips();
    const { saleId, depositId } = await tippedTable("2.00", "1.00");

    expect((await viewOf(saleId)).ways.find((way) => way.way === "cash")?.extraLeft).toBe("1.00");
    const pressed = await press(
      saleId,
      await pressBody(saleId, "1.00", "cash", { purpose: "extra" }),
    );

    expect(pressed.status, JSON.stringify(pressed.json)).toBe(200);
    const tips = (saleId: string) =>
      inTx(venue(), (tx) =>
        tx.select({ tipAmount: refunds.tipAmount }).from(refunds).where(eq(refunds.saleId, saleId)),
      );
    expect([await tips(saleId), await tips(depositId)]).toEqual([[{ tipAmount: 100 }], []]);
  });
});
