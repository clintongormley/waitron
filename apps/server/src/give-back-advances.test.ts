import { randomUUID } from "node:crypto";
import { asc, eq, inArray, sql } from "drizzle-orm";
import { describe, expect, it, vi, onTestFinished } from "vitest";
import {
  advanceOutcomes,
  devices,
  incidents,
  invoiceCorrections,
  printJobs,
  refunds,
  saleLines,
  sales,
  workingOrders,
} from "@waitron/db";
import { filedInvoiceOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { readPaymentsSettings, type PaymentProvider } from "@waitron/payments";
import { decimal, saleId as brandSaleId } from "@waitron/shared";
import {
  advanceBills,
  printed,
  provisionAdvanceVenue,
  spanish,
  type AdvanceVenue,
} from "./testing/advance-bills.js";
import { expectRepeated } from "./testing/give-back-repeat.js";
import { readRefundDrawers } from "./drawer-close-reminders.js";
import { readBillBalance } from "./bill-balance.js";
import {
  fiscalRecordCount,
  inTx,
  send,
  statusOf,
  withoutDrawerRight,
  type Answer,
} from "./testing/bill-venue.js";
import { applyBookingPayment, bookedParty } from "./testing/booked-party.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import { clockAt } from "./testing/deferred-close-fixture.js";
import { makeFullInvoice } from "./testing/full-invoice-give-back.js";
import { setTipsForTest } from "./testing/payment-settings.js";
import {
  adminSessionOf,
  fileBackOut,
  fileCorrectiveOf,
  openedCorrection,
  previewedSplit,
} from "./testing/invoice-correction.js";
import { printed as printBill, reopenInPlace } from "./testing/split-after-print-fixture.js";
import { issueOrderInvoice } from "./testing/issue-order.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { tillWithout } from "./testing/till-without.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { parkOrder } from "./working-order-open.js";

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
  pressBody,
  press,
  viewOf,
  tenderOf,
  correctionsOf,
  correctivesAgainst,
  filedAs,
  backOutFiled,
  numberOf,
  keptAndDeclared,
  integrityIssues,
  depositCardRefund,
  sweep,
  readCorrection,
  fileNow,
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

const drawerJobs = () =>
  venue().db.all<{ n: number }>(sql`select count(*) as n from print_jobs where kind = 'drawer'`)[0]!
    .n;

async function openFor(saleId: string, gross: string) {
  const [reason] = await inTx(venue(), (tx) => listAdjustmentReasons(tx));
  return openedCorrection(
    venue(),
    saleId,
    {
      submissionId: randomUUID(),
      gross,
      reasonId: reason!.id,
      note: "Cold",
      expectedSplit: await previewedSplit(venue(), saleId, { gross }),
      override: { personId: venue().adminId, pin: "1234" },
    },
    venue().cookie,
  );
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
        needs: ["sale.rectify"],
        manual: false,
      },
    });
  });

  it("charges one chosen drawer for both the cash and card deposit once across reassignment", async () => {
    const { saleId, advanceId } = await exampleTable("card", "cash");
    const device = eq(devices.id, venue().deviceId);
    const [row] = await venue().db.select().from(devices).where(device);
    const drawer = row!.cashDrawerPrinterId!;
    const jobs = drawerJobs();
    await venue().db.update(devices).set({ cashDrawerPrinterId: null }).where(device);
    const body = await pressBody(saleId, "71.50", "cash", { cashInstead: true });
    const chosen = { ...body, drawer };
    let paid;
    try {
      expect((await viewOf(saleId)).refundDestinations.goodwill[0]).toMatchObject({
        way: "cash",
        available: true,
        maximum: "71.50",
      });
      expect(await press(saleId, body)).toMatchObject({
        json: { code: "drawer.assignment_changed" },
      });
      expect(await refundsOf(saleId)).toEqual([]);
      paid = await press(saleId, chosen);
      expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    } finally {
      await venue().db.update(devices).set({ cashDrawerPrinterId: drawer }).where(device);
    }
    expectRepeated(await press(saleId, chosen), paid);
    expect(await press(saleId, { ...body, drawer: "none" })).toMatchObject({
      json: { code: "submission.id_reused" },
    });
    expect(await refundsOf(saleId)).toEqual([{ appliedAmount: 4950, state: "completed" }]);
    expect(await refundsOf(advanceId)).toEqual([{ appliedAmount: 2200, state: "completed" }]);
    expect(
      venue().db.all(sql`select d.printer_id, d.amount from drawer_entries d
      join refunds r on d.refund_id=r.id where r.sale_id in (${saleId},${advanceId}) order by d.amount`),
    ).toEqual([
      { printer_id: drawer, amount: -4950 },
      { printer_id: drawer, amount: -2200 },
    ]);
    expect(drawerJobs()).toBe(jobs + 1);
  });

  it.each(["resumed", "partial", "new"])(
    "returns the card deposit in cash on a %s refund",
    async (mode) => {
      const { saleId, advanceId } = await exampleTable("card");
      const resumed = mode !== "new";
      const body = await pressBody(saleId, resumed ? "71.50" : "49.50");
      const first = await press(saleId, body);
      expectRepeated(await press(saleId, body), first);
      expect(first.status, JSON.stringify(first.json)).toBe(200);
      if (resumed)
        expect(first.json).toMatchObject({ underWay: { left: "22.00", moneyBack: "49.50" } });
      expect(await refundsOf(saleId)).toEqual([{ appliedAmount: 4950, state: "completed" }]);
      expect(await refundsOf(advanceId)).toEqual([]);
      const partial = mode === "partial";
      if (partial) await depositCardRefund(saleId, advanceId, "5.50");
      const second = resumed
        ? await resumeCash((await openCorrectionOf(saleId)).id, partial ? "16.50" : "22.00")
        : await press(saleId, await pressBody(saleId, "22.00", "cash", { cashInstead: true }));
      expect(second.status, JSON.stringify(second.json)).toBe(200);
      const paid = [...(await refundsOf(saleId)), ...(await refundsOf(advanceId))];
      expect(paid.map((row) => row.appliedAmount).sort((a, b) => a - b)).toEqual(
        partial ? [550, 1650, 4950] : [2200, 4950],
      );
      expect(paid.every((row) => row.state === "completed")).toBe(true);
      expect(paid.reduce((sum, row) => sum + row.appliedAmount, 0)).toBe(7150);
    },
  );

  function resumeCash(id: string, amount: string) {
    return send(venue().app, venue().cookie, "POST", `/api/invoice-corrections/${id}/cash`, {
      amount,
      submissionId: randomUUID(),
      cashInstead: true,
      override: { personId: venue().adminId, pin: "1234" },
    });
  }

  async function refundAll(saleId: string) {
    const offer = { way: "cash", maximum: "71.50", available: true, reason: null };
    expect((await viewOf(saleId)).refundDestinations.goodwill[0]).toEqual(offer);
    const body = await pressBody(saleId, "71.50", "cash", { cashInstead: true });
    const before = drawerJobs();
    const first = await press(saleId, body);
    expect(first).toMatchObject({ status: 200, json: { underWay: null } });
    expectRepeated(await press(saleId, body), first);
    expect(drawerJobs()).toBe(before + 1);
  }

  it.each(["card", "cash"] as const)("includes the %s deposit in combined Cash", async (method) => {
    const { saleId, advanceId } = await exampleTable(method);
    await refundAll(saleId);
    expect(await refundsOf(advanceId)).toEqual([{ appliedAmount: 2200, state: "completed" }]);
    expect(await refundsOf(saleId)).toEqual([{ appliedAmount: 4950, state: "completed" }]);
  });

  it.each([
    ["71.50", "22.00"],
    ["55.00", "5.50"],
    ["49.51", "0.01"],
  ])(
    "files the same corrections in order for €%s in one or two presses",
    async (amount, balance) => {
      async function records(combined: boolean) {
        const { saleId, advanceId } = await exampleTable("card");
        const body = await pressBody(saleId, amount, "cash", combined ? { cashInstead: true } : {});
        expect((await press(saleId, body)).status).toBe(200);
        if (!combined) {
          const { id } = await openCorrectionOf(saleId);
          expect((await resumeCash(id, balance)).status).toBe(200);
        }
        const [deposit] = await correctivesAgainst(advanceId);
        const [receipt] = await correctivesAgainst(saleId);
        expect([receipt!.seriesId, receipt!.number]).toEqual([
          deposit!.seriesId,
          deposit!.number + 1,
        ]);
        return [deposit!, receipt!].map((row, index) => {
          const record = filedInvoiceOf(venue().db, row.id);
          const original = filedInvoiceOf(venue().db, index === 0 ? advanceId : saleId);
          expect(record.corrects).toEqual([
            {
              number: original.number,
              issuerTaxId: original.issuerTaxId,
              issuedOn: original.issuedOn,
            },
          ]);
          return {
            ...record,
            number: row.number - deposit!.number,
            corrects: record.corrects.map((ref) => ({ ...ref, number: index })),
          };
        });
      }
      expect(await records(true)).toEqual(await records(false));
    },
  );

  it("offers only receipt money while records need checking", async () => {
    const { saleId } = await exampleTable("card");
    const backend = venue().backend;
    const check = vi.spyOn(backend, "checkIntegrity").mockResolvedValue({
      ok: false,
      checked: 1,
      issues: [{ code: "predecessor-hash-mismatch", params: {} }],
    } as Awaited<ReturnType<typeof backend.checkIntegrity>>);
    onTestFinished(() => check.mockRestore());
    expect((await viewOf(saleId)).refundDestinations.goodwill[0]?.maximum).toBe("49.50");
    const request = { purpose: "goodwill", amount: "71.50", way: "cash", cashInstead: true };
    expect((await previewGiveBack(saleId, request)).status).toBe(400);
  });

  it("one Cash press crosses a reader deposit and a cash deposit once", async () => {
    const { saleId, depositIds } = await tableWith(
      [
        ["reader", "10.00"],
        ["cash", "12.00"],
      ],
      [
        ["cash", "20.00"],
        ["card", "29.50"],
      ],
    );
    await refundAll(saleId);
    expect(await refundsOf(depositIds[0]!)).toEqual([{ appliedAmount: 1000, state: "completed" }]);
    expect(await refundsOf(depositIds[1]!)).toEqual([{ appliedAmount: 1200, state: "completed" }]);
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

    expectRepeated(again, first);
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
    expectRepeated(await press(saleId, body), first);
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

  function returnedOutside(amount: string) {
    const reads: Partial<PaymentProvider> = Object.assign(venue().card, {
      existingRefundRefs: async () => ["outside"],
      lookupCompletedRefunds: async (processorRef: string) => ({
        kind: "known" as const,
        processorRef,
        captured: decimal(amount),
        refunds: [{ providerRefundRef: "outside", amount: decimal(amount) }],
      }),
    });
    onTestFinished(() => {
      delete reads.existingRefundRefs;
      delete reads.lookupCompletedRefunds;
    });
  }

  it.each(["returned", "pending"])(
    "stops Cash before a %s receipt card on resumption",
    async (state) => {
      const bill = await seated("Burger", "Salad", "Bottle of wine", "Bottle of wine");
      const deposit = await cardDeposit(bill, "22.00", "reader");
      expect((await cash(bill, "20.00")).status).toBe(200);
      expect(
        (await cash(bill, "29.50", { method: "card", entry: "reader", tendered: undefined }))
          .status,
      ).toBe(200);
      const saleId = await restId(bill);
      const card = (await viewOf(saleId)).ways.find(
        (row) => row.way !== "cash" && row.moneyLeft === "29.50",
      )!;
      if (state === "returned") returnedOutside("29.50");
      else venue().card.scriptNextRefund({ made: "pending", answer: "made" });
      const id = await openFor(saleId, "71.50");
      const first = await send(
        venue().app,
        venue().cookie,
        "POST",
        `/api/transactions/${saleId}/refunds`,
        {
          submissionId: randomUUID(),
          tenderId: card.way,
          appliedAmount: "29.50",
          tipAmount: "0.00",
          reason: "Sent back",
          invoiceCorrectionId: id,
          override: { personId: venue().adminId, pin: "1234" },
        },
      );
      expect(first.json).toMatchObject(
        state === "pending" ? { state: "pending" } : { state: "failed", returned: "29.50" },
      );
      const pay = (amount: string) => resumeCash(id, amount);
      expect((await pay("42.00")).json).toMatchObject({
        code: "invoice_correction.cash_short",
        params: { cashLeft: "20.00" },
      });
      expect((await pay("20.00")).status).toBe(200);
      expect((await pay("22.00")).status).not.toBe(200);
      expect(await refundsOf(deposit)).toEqual([]);
    },
  );

  it("says on the open refund that SumUp returned the deposit, once its card was tried", async () => {
    const { saleId, depositIds } = await tableWith([["reader", "22.00"]], [["cash", "49.50"]]);
    const advanceId = depositIds[0]!;
    await giveBack(saleId, "55.00");
    const { id } = await openCorrectionOf(saleId);
    const call = (method: "GET" | "POST", url: string, body?: object) =>
      send(venue().app, venue().cookie, method, url, body);
    const read = async () => (await call("GET", `/api/invoice-corrections/${id}`)).json;
    expect(await read()).toMatchObject({ state: "open", left: "5.50" });
    expect(await read()).not.toHaveProperty("returned");
    returnedOutside("22.00");

    const tried = await call("POST", `/api/transactions/${advanceId}/refunds`, {
      submissionId: randomUUID(),
      tenderId: await tenderOf(advanceId),
      appliedAmount: "5.50",
      tipAmount: "0.00",
      reason: "Sent back",
      invoiceCorrectionId: id,
      override: { personId: venue().adminId, pin: "1234" },
    });

    expect(tried.json).toMatchObject({ state: "failed", returned: "22.00" });
    expect(await read()).toMatchObject({ state: "open", left: "5.50", returned: "22.00" });
  });
});

describe("Give money back in cash when the cash deposit was taken on an earlier day", () => {
  /** §1's table, its €22.00 cash deposit taken three days before tonight's €49.50 in cash. */
  async function depositThreeDaysEarlier() {
    const billId = await seated("Burger", "Salad", "Bottle of wine", "Bottle of wine");
    await advance(billId, "22.00", venue().appAt(clockAt(Date.now() - 3 * 86_400_000)));
    await payRest(billId, "49.50");
    return restId(billId);
  }

  it("asks a person who takes payments only for sale.rectify when tonight's cash holds the €5.00", async () => {
    const saleId = await depositThreeDaysEarlier();

    expect(await previewGiveBack(saleId, { purpose: "goodwill", amount: "5.00" })).toEqual({
      status: 200,
      json: {
        parts: [{ kind: "correction", amount: "5.00", way: "cash", lineIds: [] }],
        leftUnderWay: "0.00",
        needs: ["sale.rectify"],
        manual: false,
      },
    });
  });

  /** Gives `amount` of a correction of `gross` opened on `saleId` in cash through Correct invoice,
   * as the venue's person who takes payments, with no PIN. */
  async function correctionCash(
    saleId: string,
    gross: string,
    amount: string,
    cashInstead = false,
  ) {
    const correctionId = await openFor(saleId, gross);
    return send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/invoice-corrections/${correctionId}/cash`,
      { submissionId: randomUUID(), amount, ...(cashInstead && { cashInstead }) },
    );
  }

  it("requires sale.refund for the first cent of an earlier day's deposit on resumed Cash", async () => {
    const saleId = await depositThreeDaysEarlier();
    expect(await correctionCash(saleId, "55.00", "49.51", true)).toEqual({
      status: 403,
      json: { code: "authorization.not_permitted", params: { permission: "sale.refund" } },
    });
    const url = `/api/invoice-corrections/${(await openCorrectionOf(saleId)).id}/cash`;
    const body = {
      submissionId: randomUUID(),
      amount: "49.51",
      cashInstead: true,
      override: { personId: venue().adminId, pin: "1234" },
    };
    const pay = () => send(venue().app, venue().cookie, "POST", url, body);
    const first = await pay();
    expect(first.json).toMatchObject({ correction: { left: "5.49" } });
    expectRepeated(await pay(), first);
  });

  it("gives a correction's €5.00 from tonight's cash to a person who takes payments, with no PIN", async () => {
    const saleId = await depositThreeDaysEarlier();

    const given = await correctionCash(saleId, "10.00", "5.00");

    expect(given.status, JSON.stringify(given.json)).toBe(200);
    expect(await refundsOf(saleId)).toEqual([{ appliedAmount: 500, state: "completed" }]);
  });

  it("refuses a correction's €50.00, €0.50 of it from the earlier day's deposit, to that person, naming sale.refund", async () => {
    const saleId = await depositThreeDaysEarlier();

    expect(await correctionCash(saleId, "55.00", "50.00")).toEqual({
      status: 403,
      json: { code: "authorization.not_permitted", params: { permission: "sale.refund" } },
    });
    expect(await refundsOf(saleId)).toEqual([]);
  });

  it("asks for sale.refund too when €5.50 of the €55.00 comes from the earlier day's deposit", async () => {
    const saleId = await depositThreeDaysEarlier();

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
    expect(plain).toMatchObject({
      status: 409,
      json: {
        code: "advance.taken_off_final_invoice",
        params: { saleId: advanceId, finalSaleId: saleId },
      },
    });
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

  it("a deposit refunded after its Counter order's ticket printed files its own correction, so a later refund of 55.00 takes the bill's own 54.50 first and only 0.50 from the deposit", async () => {
    const billId = randomUUID();
    const v = venue();
    const deps = {
      db: v.db,
      backend: v.backend,
      clock: v.clock,
      admission: testTradingAdmission(),
    };
    await parkOrder(deps, v.cfg, {
      id: billId,
      lines: ["Burger", "Salad", "Bottle of wine", "Bottle of wine"].map((name) => ({
        menuItemId: advanceVenue.offerFor(name),
        quantity: "1",
      })),
      zoneId: v.zoneId,
      operatorId: v.operatorId,
    });
    await placeOrder(deps, v.cfg, billId, v.operatorId);
    const advanceId = await advance(billId, "22.00");
    await issueOrderInvoice(deps, v.cfg, billId, v.operatorId);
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
    expect({ status: plain.status, code: plain.json.code }).toEqual({
      status: 409,
      code: "advance.taken_off_final_invoice",
    });
    await giveBack(advanceId, "5.00");
    expect((await cash(billId, "54.50")).status).toBe(200);
    const saleId = await restId(billId);

    await giveBack(saleId, "55.00");

    expect((await correctionsOf(saleId)).map((row) => row.state)).toEqual(["filed"]);
    expect(
      (await refundsOf(advanceId)).sort((one, other) => one.appliedAmount - other.appliedAmount),
    ).toEqual([
      { appliedAmount: 50, state: "completed" },
      { appliedAmount: 500, state: "completed" },
    ]);
    const shown = await payWindowOf(saleId);
    expect(shown).toMatchObject({ total: "16.50", received: "16.50", outstanding: "0.00" });
    expect(shown.payments.find((payment) => payment.saleId === advanceId)).toMatchObject({
      left: "16.50",
      givenBack: "0.00",
    });
    expect((await reopenInPlace(venue(), billId)).status).toBe(200);
    expect(await payWindowOf(saleId)).toMatchObject({ outstanding: "0.00" });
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

  it("a deposit with a corrective of its own after the table's ticket took it off is not offered on the table's ticket: its view, preview and press agree", async () => {
    const { saleId, advanceId } = await exampleTable("cash");
    await giveBack(saleId, "49.50");
    // No route files a corrective giving money back on the deposit's own ticket once the table's
    // ticket took it off.
    await fileCorrectiveOf(venue(), brandSaleId(advanceId), "5.00", await adminSessionOf(venue()));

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
      refundsSeen: view.refundIds,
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
    expect(await refundsOf(advanceId)).toEqual([]);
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

  /** §1's table, its €22.00 reader deposit carrying `depositTip` and its €49.50 on a reader on the
   * night `ownTip`; the ticket's sale id and the deposit's. */
  async function tippedTable(depositTip: string, ownTip: string) {
    const billId = await seated("Burger", "Salad", "Bottle of wine", "Bottle of wine");
    const tipped = (tip: string) => ({
      method: "card",
      entry: "reader",
      tendered: undefined,
      addedTip: tip,
      tip,
    });
    const deposit = await cash(billId, "22.00", { ownReceipt: true, ...tipped(depositTip) });
    expect(deposit.status, JSON.stringify(deposit.json)).toBe(200);
    const own = await cash(billId, "49.50", tipped(ownTip));
    expect(own.status, JSON.stringify(own.json)).toBe(200);
    const [depositId] = await advanceBills(() => advanceVenue).advancesOf(billId);
    return { saleId: await restId(billId), depositId: depositId! };
  }

  it("offers no extra from the deposit's tip, and the preview and the press refuse it alike, giving nothing back", async () => {
    await withTips();
    const { saleId, depositId } = await tippedTable("2.00", "0.00");

    const card = await tenderOf(depositId);
    const view = await viewOf(saleId);
    expect(view.ways.find((way) => way.way === card)?.extraLeft).toBe("0.00");
    expect(view.choices.extra.available).toBe(false);
    const ask = { purpose: "extra", amount: "2.00", extra: "0.00", way: card };
    const shown = await previewGiveBack(saleId, ask);
    const [reason] = await inTx(venue(), (tx) => listAdjustmentReasons(tx));
    const pressed = await press(saleId, {
      ...ask,
      reasonId: reason!.id,
      note: "Money given back",
      expected: [{ kind: "extra", amount: "2.00", way: card }],
      refundsSeen: view.refundIds,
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

    const card = await tenderOf(saleId);
    expect((await viewOf(saleId)).ways.find((way) => way.way === card)?.extraLeft).toBe("1.00");
    const pressed = await press(
      saleId,
      await pressBody(saleId, "1.00", card, { purpose: "extra" }),
    );

    expect(pressed.status, JSON.stringify(pressed.json)).toBe(200);
    const tips = (saleId: string) =>
      inTx(venue(), (tx) =>
        tx.select({ tipAmount: refunds.tipAmount }).from(refunds).where(eq(refunds.saleId, saleId)),
      );
    expect([await tips(saleId), await tips(depositId)]).toEqual([[{ tipAmount: 100 }], []]);
  });
});

describe("a small first give-back on a ticket whose deposit the invoice re-split", () => {
  // Twelve €5.00 plates at 10% (54.60 and 5.40) less a €59.50 deposit (54.09 and 5.41)
  // would leave 0.51 and −0.01, so the ticket files the €0.50 left as 0.45 and 0.05, and its
  // deduction takes 54.15 and 5.35 off the meal.
  async function smallRest() {
    const billId = await seated(...Array.from({ length: 12 }, () => "Small plate"));
    await advance(billId, "59.50");
    await payRest(billId, "0.50");
    return restId(billId);
  }

  it.each([
    ["0.01", "0.04"],
    ["0.02", "0.03"],
    ["0.03", "0.02"],
    ["0.04", "0.01"],
  ])("gives back €%s as VAT alone, restating the ticket at 0.45 and %s", async (back, leftTax) => {
    const saleId = await smallRest();
    expect(filedInvoiceOf(venue().db, saleId)).toMatchObject({
      kind: "F2",
      total: "0.50",
      breakdown: [expect.objectContaining({ rate: "10.00", base: "0.45", vat: "0.05" })],
    });
    expect(
      await inTx(venue(), (tx) =>
        tx
          .select({ lineTotal: saleLines.lineTotal, lineGross: saleLines.lineGross })
          .from(saleLines)
          .where(eq(saleLines.saleId, saleId))
          .orderBy(asc(saleLines.lineNo)),
      ),
    ).toEqual([
      ...Array.from({ length: 12 }, () => ({ lineTotal: 455, lineGross: 500 })),
      { lineTotal: -5415, lineGross: -5950 },
    ]);

    await giveBack(saleId, back);

    const [corrective] = await correctivesAgainst(saleId);
    const [stored] = await inTx(venue(), (tx) =>
      tx
        .select({
          total: sales.total,
          vatBreakdown: sales.vatBreakdown,
          restatesSaleId: sales.restatesSaleId,
          restatedTotal: sales.restatedTotal,
          restatedVatBreakdown: sales.restatedVatBreakdown,
        })
        .from(sales)
        .where(eq(sales.id, corrective!.id)),
    );
    const cents = Math.round(Number(back) * 100);
    expect(stored).toEqual({
      total: -cents,
      vatBreakdown: [{ rate: "10.00", base: "0.00", tax: `-${back}` }],
      restatesSaleId: saleId,
      restatedTotal: 50 - cents,
      restatedVatBreakdown: [{ rate: "10.00", base: "0.45", tax: leftTax }],
    });
    expect(filedInvoiceOf(venue().db, corrective!.id)).toMatchObject({
      kind: "R5",
      correctionKind: "S",
      total: (0.5 - Number(back)).toFixed(2),
      breakdown: [expect.objectContaining({ rate: "10.00", base: "0.45", vat: leftTax })],
      rectifiedAmount: { base: "0.45", vat: "0.05" },
    });
  });
});

describe("two refund windows and an advance's payment (A2349)", () => {
  /** Presses `amount` of `saleId` on `way` from two windows open together: the second is refused. */
  async function pressedTwice(saleId: string, amount: string, way: string) {
    const bodies = [await pressBody(saleId, amount, way), await pressBody(saleId, amount, way)];
    const before = { asked: venue().card.refundCalls.length, drawers: drawerJobs() };
    expect((await press(saleId, bodies[0]!)).status).toBe(200);
    expect(await press(saleId, bodies[1]!)).toEqual({
      status: 409,
      json: { code: "give_back.changed", params: { saleId } },
    });
    return {
      asked: venue().card.refundCalls.length - before.asked,
      drawers: drawerJobs() - before.drawers,
    };
  }

  it.each([
    ["cash", { asked: 0, drawers: 1 }],
    ["reader", { asked: 1, drawers: 0 }],
  ] as const)("gives 5.00 of an advance paid by %s back once", async (method, once) => {
    const billId = await seated("Burger", "Salad");
    const advanceId =
      method === "cash"
        ? await advance(billId, "22.00")
        : await cardDeposit(billId, "22.00", "reader");
    const way = method === "cash" ? "cash" : await tenderOf(advanceId);
    expect(await pressedTwice(advanceId, "5.00", way)).toEqual(once);
    expect(await refundsOf(advanceId)).toEqual([{ appliedAmount: 500, state: "completed" }]);
  });

  it("counts a refund the ticket's own window made from its deposit's card", async () => {
    const { saleId, depositIds } = await tableWith([["reader", "22.00"]], [["cash", "49.50"]]);
    await giveBack(saleId, "49.50");
    const card = await tenderOf(depositIds[0]!);
    expect(await pressedTwice(saleId, "2.00", card)).toEqual({ asked: 1, drawers: 0 });
    expect(await refundsOf(depositIds[0]!)).toEqual([{ appliedAmount: 200, state: "completed" }]);
    expect((await viewOf(saleId)).refundIds).toHaveLength(2);
  });
});

describe.each([
  { stored: "as a receipt alone", inCash: false, oneRecord: false },
  { stored: "as one payment outside Waitron", inCash: false, oneRecord: true },
  { stored: "as one cash payment", inCash: true, oneRecord: true },
])("Refund from a booking's payment's own receipt, stored $stored", ({ inCash, oneRecord }) => {
  const booked = async (opts: Parameters<typeof bookedParty>[2]) => {
    const [drawer] = await inTx(venue(), readRefundDrawers);
    const place = inCash ? drawer!.id : undefined;
    return bookedParty(advanceVenue, "Set dinner", { ...opts, place, oneRecord });
  };
  const ok = ({ status, json }: Answer) => expect(status, JSON.stringify(json)).toBe(200);
  const written = async () => ({
    drawers: await venue().db.$count(printJobs, eq(printJobs.kind, "drawer")),
    records: fiscalRecordCount(venue()),
    refunds: await venue().db.$count(refunds),
    corrections: await venue().db.$count(invoiceCorrections),
  });

  /** A 22.50 bill, printed or still open, that took off a booking's 10.00 after a guest's 5.00 on
   * their own receipt; `documentId` is what the payer holds, the ticket's full invoice once it is
   * made one. */
  async function bookedBill(state = "printed", invoice = "full", guestBy = "cash") {
    const { billId, advanceSaleId } = await booked({
      dishes: ["Burger", "Side"],
      amount: "10.00",
      invoice: invoice === "full" ? "full" : "ticket",
    });
    let documentId = advanceSaleId;
    if (invoice === "ticket made full")
      documentId = (await makeFullInvoice(venue().app, venue().cookie, documentId)).invoiceSaleId;
    const guestId = await (guestBy === "cash" ? advance : cardDeposit)(billId, "5.00");
    ok(await applyBookingPayment(venue(), billId, advanceSaleId));
    if (state === "printed") {
      const bill = eq(workingOrders.id, billId);
      const [order] = await venue().db.select().from(workingOrders).where(bill);
      await printBill(venue(), { partyId: order!.partyId!, tabId: billId });
    }
    const status = state === "printed" ? "placed" : "open";
    expect(await statusOf(venue(), billId)).toBe(status);
    return { billId, bookingId: advanceSaleId, guestId, documentId, status };
  }

  /** Pays the `owed` left of the bill, which then holds what its documents declare. */
  async function paidOff(billId: string, owed: string) {
    ok(await cash(billId, owed));
    expect(await statusOf(venue(), billId)).toBe("settled");
    expect(keptAndDeclared(billId)).toEqual({ kept: 2250, declared: 2250 });
    expect(await integrityIssues()).toEqual([]);
  }

  const OUTSIDE = "outside_waitron";
  const NOTE = "Transfer 28 Dec";
  // The till names Cash with `cashInstead` when the window lists it as a destination.
  it.each`
    state        | invoice               | way        | back       | ask                      | filed     | total
    ${"printed"} | ${"full"}             | ${"cash"}  | ${"8.00"}  | ${{ cashInstead: true }} | ${"R1 S"} | ${"2.00"}
    ${"printed"} | ${"ticket"}           | ${"cash"}  | ${"8.00"}  | ${{ cashInstead: true }} | ${"R5 S"} | ${"2.00"}
    ${"printed"} | ${"ticket made full"} | ${"cash"}  | ${"8.00"}  | ${{ cashInstead: true }} | ${"R1 S"} | ${"2.00"}
    ${"printed"} | ${"full"}             | ${"cash"}  | ${"10.00"} | ${{ cashInstead: true }} | ${"R1 I"} | ${"-10.00"}
    ${"printed"} | ${"ticket"}           | ${"cash"}  | ${"10.00"} | ${{}}                    | ${"R5 I"} | ${"-10.00"}
    ${"printed"} | ${"full"}             | ${"cash"}  | ${"8.00"}  | ${{}}                    | ${"R1 S"} | ${"2.00"}
    ${"open"}    | ${"full"}             | ${"cash"}  | ${"8.00"}  | ${{}}                    | ${"R1 S"} | ${"2.00"}
    ${"printed"} | ${"full"}             | ${OUTSIDE} | ${"8.00"}  | ${{}}                    | ${"R1 S"} | ${"2.00"}
    ${"printed"} | ${"ticket"}           | ${OUTSIDE} | ${"10.00"} | ${{}}                    | ${"R5 I"} | ${"-10.00"}
  `(
    "on a bill that is $state gives $back of a $invoice document's 10.00 back by $way once ($ask) and corrects each receipt issued",
    async ({ state, invoice, way, back, ask, filed, total }) => {
      const { billId, bookingId, documentId, status } = await bookedBill(state, invoice);
      expect(await viewOf(bookingId)).toMatchObject({
        ways: ["cash", OUTSIDE].map((way) => ({
          way,
          moneyLeft: "10.00",
          allowedHere: true,
          reason: null,
        })),
        refundDestinations: {
          goodwill: ["cash", OUTSIDE].map((way) => ({
            way,
            maximum: "10.00",
            available: true,
            reason: null,
          })),
        },
        choices: { goodwill: { available: true, reason: null } },
      });
      const body = {
        ...(await pressBody(bookingId, back, way, ask)),
        outsideNote: ` ${NOTE} `,
      };
      const before = await written();
      expect(await press(bookingId, { ...body, override: undefined })).toMatchObject({
        status: 403,
        json: { code: "authorization.not_permitted", params: { permission: "sale.refund" } },
      });
      expect(await written()).toEqual(before);

      const given = await press(bookingId, body);

      ok(given);
      const after = await written();
      expect(after).toEqual({
        drawers: before.drawers + (way === "cash" ? 1 : 0),
        records: before.records + (state === "printed" ? 2 : 1),
        refunds: before.refunds + 1,
        corrections: before.corrections + 1,
      });
      const cents = Number(back) * 100;
      const { db } = venue();
      expect(await db.select().from(refunds).where(eq(refunds.saleId, bookingId))).toMatchObject([
        {
          method: way,
          appliedAmount: cents,
          note: way === OUTSIDE ? NOTE : null,
          reason: expect.not.stringContaining(NOTE),
        },
      ]);
      expect(
        await db.select().from(advanceOutcomes).where(eq(advanceOutcomes.advanceSaleId, bookingId)),
      ).toMatchObject([{ outcome: "given_back", amount: cents }]);
      const owed = (7.5 + Number(back)).toFixed(2);
      const own = state === "printed" ? await restId(billId) : null;
      if (own !== null)
        expect((await backOutFiled(own, [])).table).toMatchObject([{ kind: "R5 S", total: owed }]);
      expect((await backOutFiled(documentId, [])).table).toMatchObject([{ kind: filed, total }]);
      expect(
        await inTx(venue(), (tx) => readBillBalance(tx, billId, { now: new Date() })),
      ).toMatchObject({ status, outstanding: owed });

      expectRepeated(await press(bookingId, body), given);
      if (way === OUTSIDE)
        for (const outsideNote of ["Transfer 29 Dec", undefined])
          expect(await press(bookingId, { ...body, outsideNote })).toMatchObject({
            status: 409,
            json: { code: "submission.id_reused" },
          });
      const other = way === "cash" ? OUTSIDE : "cash";
      const expected = (body.expected as object[]).map((part) => ({ ...part, way: other }));
      expect(
        await press(bookingId, { ...body, way: other, cashInstead: undefined, expected }),
      ).toMatchObject({ status: 409, json: { code: "submission.id_reused" } });
      expect(await written()).toEqual(after);
      // The helper does not read a remade ticket's full invoice.
      if (documentId === bookingId) await paidOff(billId, owed);
      else expect(await integrityIssues()).toEqual([]);
    },
  );

  it("offers nothing and gives nothing back once the bill is closed", async () => {
    const { billId, bookingId } = await bookedBill();
    const body = await pressBody(bookingId, "8.00", "cash", { cashInstead: true });
    await paidOff(billId, "7.50");
    const before = await written();

    const none = { available: false, reason: null };
    expect(await viewOf(bookingId)).toMatchObject({
      ways: [],
      refundDestinations: { dishes: [], goodwill: [], extra: [] },
      choices: { dishes: none, goodwill: none, extra: none },
    });
    expect(await press(bookingId, body)).toMatchObject({
      status: 400,
      json: { code: "management.request_invalid" },
    });
    // The bill's own receipt gives back its own payments alone.
    expect((await viewOf(await restId(billId))).ways).toMatchObject([
      { way: "cash", moneyLeft: "7.50" },
    ]);
    expect(await written()).toEqual(before);
  });

  it("offers no tip kept from it, which goes back through its bill", async () => {
    const { billId, advanceSaleId } = await booked({ dishes: ["Side"], amount: "10.00" });
    ok(await applyBookingPayment(venue(), billId, advanceSaleId));
    const keep = `/api/working-orders/${billId}/overpaid/keep-as-tip`;
    const ask = { submissionId: randomUUID(), overpaid: "4.00" };
    ok(await send(venue().app, venue().cookie, "POST", keep, ask));

    const { ways, choices } = await viewOf(advanceSaleId);

    expect(ways).toMatchObject([{ moneyLeft: "6.00" }, { moneyLeft: "6.00" }]);
    expect(choices.extra).toEqual({ available: false, reason: null });

    ok(await pressClose(venue(), venue().cookie, billId));
    const left = `/api/transactions/${advanceSaleId}/refundable-tenders`;
    expect(await statusOf(venue(), billId)).toBe("settled");
    expect(await send(venue().app, venue().cookie, "GET", left)).toEqual({ status: 200, json: [] });
  });

  it("names the booking's payment on the closed bill's dishes it paid for, and refuses a press on one", async () => {
    const { billId, advanceSaleId } = await booked({
      dishes: ["Wine", "Side", "Snack"],
      dining: "takeaway",
      amount: "10.00",
    });
    ok(await applyBookingPayment(venue(), billId, advanceSaleId));
    await payRest(billId, "10.00");
    const saleId = await restId(billId);
    const { invoiceNumber } = await advanceFacts(advanceSaleId);
    const reason = {
      code: "give_back.paid_by_advance",
      params: { invoiceNumbers: [invoiceNumber] },
    };

    const { lines, ways } = await viewOf(saleId);

    expect(lines).toMatchObject([
      { left: "10.00", available: true, reason: null },
      { left: "0.00", available: false, reason },
      { left: "0.00", available: false, reason },
    ]);
    expect(ways).toMatchObject([{ way: "cash", moneyLeft: "10.00" }]);
    const lineIds = [lines[1]!.id];
    const body = await pressBody(saleId, "4.00");
    const before = await written();
    const pressed = await press(saleId, { ...body, purpose: "dishes", lineIds });
    expect(pressed).toEqual({ status: 400, json: reason });
    expect(await written()).toEqual(before);
  });

  it("refuses Outside Waitron for a guest's payment, a waiting one, more than the payment, or as cash instead", async () => {
    const { bookingId, guestId } = await bookedBill();
    const { advanceSaleId: waitingId } = await booked({
      dishes: ["Burger"],
      amount: "10.00",
      invoice: "full",
    });
    for (const [saleId, ask, field] of [
      [guestId, {}, "way"],
      [waitingId, {}, "amount"],
      [bookingId, { amount: "10.01" }, "amount"],
      [bookingId, { amount: "10.01", way: "cash" }, "amount"],
      [bookingId, { cashInstead: true }, "cashInstead"],
    ] as const)
      expect(
        await previewGiveBack(saleId, {
          purpose: "goodwill",
          amount: "4.00",
          extra: "0.00",
          way: OUTSIDE,
          ...ask,
        }),
        JSON.stringify([saleId, ask]),
      ).toMatchObject({ status: 400, json: { params: { field } } });
  });

  it("without a cash source or the right to take cash, is refused in cash and given back outside Waitron", async () => {
    const { bookingId } = await bookedBill();
    const asks = [{ cashInstead: true }, {}];
    const bodies = await Promise.all(asks.map((ask) => pressBody(bookingId, "8.00", "cash", ask)));
    const before = await written();
    const refusedWith = async (status: number, code: string) => {
      for (const body of bodies)
        expect(await press(bookingId, body)).toMatchObject({ status, json: { code } });
    };
    await tillWithout(venue(), "drawer", async () => {
      expect(await viewOf(bookingId)).toMatchObject({
        refundDestinations: {
          goodwill: [
            { way: "cash", available: true, reason: null },
            { way: OUTSIDE, available: true, reason: null },
          ],
        },
        choices: { goodwill: { available: true, reason: null } },
      });
      await refusedWith(409, "drawer.assignment_changed");
    });
    await tillWithout(venue(), "cash", () => refusedWith(403, "device.cash_not_allowed"));
    expect(await written()).toEqual(before);

    const unseen = {
      ...(await pressBody(bookingId, "2.00", OUTSIDE)),
      manualConfirmed: true,
    };
    const outside = async () =>
      ok(await press(bookingId, await pressBody(bookingId, "4.00", OUTSIDE)));
    await tillWithout(venue(), "drawer", outside);
    await tillWithout(venue(), "cash", outside);
    expect(await press(bookingId, unseen)).toMatchObject({
      status: 409,
      json: { code: "give_back.changed" },
    });
    expect(await written()).toMatchObject({
      drawers: before.drawers,
      refunds: before.refunds + 2,
      corrections: before.corrections + 2,
    });
    expect(await integrityIssues()).toEqual([]);
  });

  it("refuses cash on a till with no drawer that may not open one", async () => {
    const { bookingId } = await bookedBill();
    const [till] = await venue()
      .db.select({ profileId: devices.deviceProfileId })
      .from(devices)
      .where(eq(devices.id, venue().deviceId));
    const bare = (check: () => Promise<void>) =>
      tillWithout(venue(), "drawer", () => withoutDrawerRight(venue(), till!.profileId!, check));
    const code = "drawer.no_printer";
    await bare(async () => {
      const { ways, refundDestinations } = await viewOf(bookingId);
      for (const offered of [ways, refundDestinations!.goodwill])
        expect(offered).toMatchObject([
          { way: "cash", reason: { code } },
          { way: OUTSIDE, reason: null },
        ]);
    });
    const override = { personId: venue().adminId, pin: "1234" };
    const correctionId = await openedCorrection(
      venue(),
      bookingId,
      {
        submissionId: randomUUID(),
        gross: "8.00",
        reasonId: (await inTx(venue(), (tx) => listAdjustmentReasons(tx)))[0]!.id,
        note: "Dish never came",
        expectedSplit: await previewedSplit(venue(), bookingId, { gross: "8.00" }),
        override,
      },
      venue().cookie,
    );
    const before = await written();

    await bare(async () => {
      const path = `/api/invoice-corrections/${correctionId}/cash`;
      const ask = { submissionId: randomUUID(), amount: "8.00", override };
      expect(await send(venue().app, venue().cookie, "POST", path, ask)).toMatchObject({
        status: 400,
        json: { code },
      });
    });
    expect(await written()).toEqual(before);
  });

  it("refunds a booking receipt once without a drawer", async () => {
    const { bookingId } = await bookedBill();
    const ask = await pressBody(bookingId, "8.00", "cash", { cashInstead: true });
    const body = { ...ask, drawer: "none" };
    const before = await written();
    await tillWithout(venue(), "drawer", async () => {
      ok(await press(bookingId, body));
      const after = await written();
      expect(after).toMatchObject({ drawers: before.drawers, refunds: before.refunds + 1 });
      ok(await press(bookingId, body));
      expect(await written()).toEqual(after);
    });
  });

  it("stays with the booking when one Cash press gives back all the guests' money on the closed bill", async () => {
    const { billId, bookingId } = await bookedBill();
    await paidOff(billId, "7.50");
    const saleId = await restId(billId);
    expect((await viewOf(saleId)).refundDestinations).toMatchObject({
      goodwill: [{ way: "cash", maximum: "7.50", available: true }],
    });
    const before = await written();
    const body = await pressBody(saleId, "7.50", "cash", { cashInstead: true });

    const given = await press(saleId, body);

    ok(given);
    expect(await written()).toMatchObject({
      drawers: before.drawers + 1,
      refunds: before.refunds + 1,
      corrections: before.corrections + 1,
    });
    expect(await venue().db.$count(refunds, eq(refunds.saleId, bookingId))).toBe(0);
    expect(keptAndDeclared(billId)).toEqual({ kept: 1500, declared: 1500 });
    expect(await backOutFiled(saleId, [bookingId])).toMatchObject({ advances: [[]] });
    expect(await integrityIssues()).toEqual([]);
  });

  it.each([
    ["printed", {}],
    ["open", {}],
    ["printed", { cashInstead: true }],
    ["printed", { drawer: "none" }],
  ])(
    "finishes a correction opened directly on it while its bill is %s (%j), and the bill can then be paid",
    async (state, more) => {
      const { billId, bookingId } = await bookedBill(state);
      const [reason] = await inTx(venue(), (tx) => listAdjustmentReasons(tx));
      const override = { personId: venue().adminId, pin: "1234" };
      const correctionId = await openedCorrection(
        venue(),
        bookingId,
        {
          submissionId: randomUUID(),
          gross: "8.00",
          reasonId: reason!.id,
          note: "Dish never came",
          expectedSplit: await previewedSplit(venue(), bookingId, { gross: "8.00" }),
          override,
        },
        venue().cookie,
      );
      const before = await written();
      const ask = { submissionId: randomUUID(), amount: "8.00", override, ...more };
      const giveCash = (body: object) =>
        send(
          venue().app,
          venue().cookie,
          "POST",
          `/api/invoice-corrections/${correctionId}/cash`,
          body,
        );
      expect(await giveCash({ ...ask, override: undefined })).toMatchObject({
        status: 403,
        json: { params: { permission: "sale.refund" } },
      });
      if ("drawer" in more) {
        await tillWithout(venue(), "drawer", async () => {
          const paid = await giveCash(ask);
          ok(paid);
          expect(paid.json).toMatchObject({ correction: { state: "filed" } });
          expect(await written()).toMatchObject({
            drawers: before.drawers,
            refunds: before.refunds + 1,
          });
          expect((await giveCash(ask)).json).toMatchObject({ replayed: true });
        });
        await paidOff(billId, "15.50");
        return;
      }
      await tillWithout(venue(), "drawer", async () =>
        expect(await giveCash(ask)).toMatchObject({
          status: 409,
          json: { code: "drawer.assignment_changed" },
        }),
      );
      expect(await written()).toEqual(before);

      const given = await giveCash(ask);

      ok(given);
      expect(given.json).toMatchObject({ correction: { state: "filed" } });
      const after = await written();
      expect(after).toMatchObject({ drawers: before.drawers + 1, refunds: before.refunds + 1 });
      const again = await giveCash(ask);
      expect(again.json).toMatchObject({ refunds: given.json.refunds, replayed: true });
      expect(await written()).toEqual(after);
      expect((await backOutFiled(bookingId, [])).table).toMatchObject([
        { kind: "R1 S", total: "2.00" },
      ]);
      await paidOff(billId, "15.50");
    },
  );

  it.each`
    invoice               | by
    ${"full"}             | ${"cash"}
    ${"full"}             | ${"card"}
    ${"ticket"}           | ${"cash"}
    ${"ticket"}           | ${"card"}
    ${"ticket made full"} | ${"cash"}
  `(
    "gives back a closed bill's own 7.50 by $by and no more, leaving the booking's $invoice document alone",
    async ({ invoice, by }) => {
      const { billId, documentId, guestId } = await bookedBill("open", invoice, by);
      const card = { method: "card", entry: "manual", tendered: undefined };
      ok(await cash(billId, "7.50", by === "cash" ? {} : card));
      const saleId = await restId(billId);
      const way = by === "cash" ? "cash" : await tenderOf(saleId);
      expect((await viewOf(saleId)).ways).toMatchObject([{ way, moneyLeft: "7.50" }]);
      expect(
        await previewGiveBack(saleId, { purpose: "goodwill", amount: "7.51", way }),
      ).toMatchObject({ status: 400, json: { params: { field: "amount" } } });

      await giveBack(saleId, "7.50", way);

      expect(await backOutFiled(saleId, [documentId, guestId])).toMatchObject({
        table: [{ kind: "R5 I", total: "-7.50" }],
        advances: [[], []],
      });
      expect(await integrityIssues()).toEqual([]);
    },
  );
});
