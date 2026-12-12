import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { recordReplacement } from "@waitron/core";
import { invoiceDeliveries, readLiveSeriesIdTx } from "@waitron/db";
import {
  filedInvoiceOf,
  filedRecipientsOf,
} from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { refusedByAeat } from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { loginWithPin } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { saleId as brandSaleId, seriesId as brandSeriesId } from "@waitron/shared";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import type { Hono } from "hono";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send } from "./testing/bill-venue.js";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import { letTheTillPrintReceipts } from "./testing/receipt-printing-till.js";
import {
  adminTillCookie,
  CUSTOMER_TAX_ID,
  makeFullInvoice,
  markDelivered,
  setReceiptContact,
} from "./testing/full-invoice-give-back.js";
import { testTradingAdmission } from "./testing/trading-admission.js";

// The A1885 Route A plan's other filing cases (§2.2, §3 and §2.1's second row): a deposit or the
// table's ticket made a full invoice, a deposit's card refund failing before File now, and a second
// press after the table's ticket was filed for its own money only.
let advanceVenue: AdvanceVenue;
let adminCookie: string;
/** The same routes on a box that can send invoice email now. */
let mailApp: Hono;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    advanceVenue = await provisionAdvanceVenue(db);
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
    await inTx(advanceVenue.venue, async (tx) => {
      adminCookie = await adminTillCookie(tx, advanceVenue.venue);
      await setReceiptContact(tx, "dining@example.test");
    });
    mailApp = advanceVenue.venue.appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });
  },
});

const venue = () => advanceVenue.venue;
const {
  seated,
  seatedTakeaway,
  advance,
  cardDeposit,
  payRest,
  restId,
  giveBack,
  pressBody,
  press,
  viewOf,
  tenderOf,
  correctionsOf,
  correctivesAgainst,
  backOutFiled,
  numberOf,
  integrityIssues,
  sweep,
  readCorrection,
  fileNow,
} = advanceBills(() => advanceVenue);

/** The rate lines of `saleId`'s one filed record, as rate, base and VAT. */
const breakdownOf = (saleId: string) =>
  filedInvoiceOf(venue().db, saleId).breakdown.map(({ rate, base, vat }) => [rate, base, vat]);

const drawerJobs = () =>
  venue().db.all(sql`select id from print_jobs where kind = 'drawer'`).length;

const fullCorrectiveSeries = () =>
  inTx(venue(), (tx) => readLiveSeriesIdTx(tx, venue().cfg.nodeId, "full_corrective"));

describe("a deposit or the table's ticket made a full invoice", () => {
  it("the deposit made a full invoice to Acme SL: €55.00 back credits that full invoice to zero by an R4 in the full correctives' series, sent by email as it went, and restates the ticket at €16.50", async () => {
    const billId = await seated("Burger", "Salad", "Bottle of wine", "Bottle of wine");
    const advanceId = await advance(billId, "22.00");
    const { invoiceSaleId } = await makeFullInvoice(venue().app, adminCookie, advanceId);
    await markDelivered(venue(), invoiceSaleId, {
      medium: "email",
      recipient: "accounts@acme.example",
    });
    await payRest(billId, "49.50");
    const saleId = await restId(billId);

    const given = await send(
      mailApp,
      venue().cookie,
      "POST",
      `/api/transactions/${saleId}/give-back`,
      await pressBody(saleId, "55.00"),
    );

    expect(given.status, JSON.stringify(given.json)).toBe(200);
    expect(await backOutFiled(saleId, [invoiceSaleId])).toEqual({
      table: [{ kind: "R5 S", total: "16.50", names: [await numberOf(saleId)] }],
      advances: [[{ kind: "R4 I", total: "-22.00", names: [await numberOf(invoiceSaleId)] }]],
    });
    const [credit] = await correctivesAgainst(invoiceSaleId);
    expect(credit!.seriesId).toBe(await fullCorrectiveSeries());
    expect(filedRecipientsOf(venue().db, credit!.id)).toEqual([
      { name: "Acme SL", taxId: CUSTOMER_TAX_ID },
    ]);
    expect(
      await venue()
        .db.select({ medium: invoiceDeliveries.medium, recipient: invoiceDeliveries.recipient })
        .from(invoiceDeliveries)
        .where(eq(invoiceDeliveries.saleId, credit!.id)),
    ).toEqual([{ medium: "email", recipient: "accounts@acme.example" }]);
    expect(await integrityIssues()).toEqual([]);
  });

  it("the table's ticket made a full invoice to Acme SL: €55.00 back credits the deposit to zero and restates the full invoice at €16.50 by an R1 to Acme SL", async () => {
    const billId = await seated("Burger", "Salad", "Bottle of wine", "Bottle of wine");
    const advanceId = await advance(billId, "22.00");
    await payRest(billId, "49.50");
    const { invoiceSaleId } = await makeFullInvoice(venue().app, adminCookie, await restId(billId));

    await giveBack(invoiceSaleId, "55.00", "cash", adminCookie);

    expect(await backOutFiled(invoiceSaleId, [advanceId])).toEqual({
      table: [{ kind: "R1 S", total: "16.50", names: [await numberOf(invoiceSaleId)] }],
      advances: [[{ kind: "R5 I", total: "-22.00", names: [await numberOf(advanceId)] }]],
    });
    const [r1] = await correctivesAgainst(invoiceSaleId);
    expect(r1!.seriesId).toBe(await fullCorrectiveSeries());
    expect(filedRecipientsOf(venue().db, r1!.id)).toEqual([
      { name: "Acme SL", taxId: CUSTOMER_TAX_ID },
    ]);
    expect(await integrityIssues()).toEqual([]);
  });

  it("the table's ticket made a full invoice, with a deposit larger than the night's payment: €30.00 back credits the €100.00 deposit to zero and restates the full invoice up at €90.00", async () => {
    const billId = await seated("Tasting menu");
    const advanceId = await advance(billId, "100.00");
    await payRest(billId, "20.00");
    const { invoiceSaleId } = await makeFullInvoice(venue().app, adminCookie, await restId(billId));

    await giveBack(invoiceSaleId, "30.00", "cash", adminCookie);

    expect(await backOutFiled(invoiceSaleId, [advanceId])).toEqual({
      table: [{ kind: "R1 S", total: "90.00", names: [await numberOf(invoiceSaleId)] }],
      advances: [[{ kind: "R5 I", total: "-100.00", names: [await numberOf(advanceId)] }]],
    });
    const [r1] = await correctivesAgainst(invoiceSaleId);
    expect(filedInvoiceOf(venue().db, r1!.id)).toMatchObject({
      vatTotal: "8.18",
      rectifiedAmount: { base: "18.18", vat: "1.82" },
    });
    expect(await integrityIssues()).toEqual([]);
  });
});

describe("the deposit's card refund failing, then File now", () => {
  /** §1's table, the €22.00 deposit on the card reader and €49.50 in cash; €55.00 pressed in cash,
   * the €5.50 left refused by the deposit's card, and the correction filed by File now for the
   * €49.50 back. The ticket's and the deposit's sale ids, and the deposit's card. */
  async function filedForOwnMoney() {
    const billId = await seated("Burger", "Salad", "Bottle of wine", "Bottle of wine");
    const advanceId = await cardDeposit(billId, "22.00", "reader");
    await payRest(billId, "49.50");
    const saleId = await restId(billId);
    expect((await press(saleId, await pressBody(saleId, "55.00"))).status).toBe(200);
    const [correction] = await correctionsOf(saleId);
    const card = await tenderOf(advanceId);
    venue().card.scriptNextRefund({ made: "failed", answer: "made" });
    const refused = await send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/transactions/${advanceId}/refunds`,
      {
        submissionId: randomUUID(),
        tenderId: card,
        appliedAmount: "5.50",
        tipAmount: "0.00",
        reason: "Sent back",
        invoiceCorrectionId: correction!.id,
        override: { personId: venue().adminId, pin: "1234" },
      },
    );
    expect(refused.json).toMatchObject({ state: "failed" });

    const shown = await readCorrection(correction!.id);
    const filed = await fileNow(
      correction!.id,
      (shown.json.fileNow as { vatBreakdown: unknown }).vatBreakdown,
    );
    expect(filed.status, JSON.stringify(filed.json)).toBe(200);
    await sweep();
    return { saleId, advanceId, card };
  }

  it("File now with the ticket's €49.50 back files the ticket to zero by differences and leaves the deposit alone", async () => {
    const { saleId, advanceId } = await filedForOwnMoney();

    expect(await backOutFiled(saleId, [advanceId])).toEqual({
      table: [{ kind: "R5 I", total: "-49.50", names: [await numberOf(saleId)] }],
      advances: [[]],
    });
    expect(await integrityIssues()).toEqual([]);
  });

  it("then €5.50 more on the deposit's card credits the deposit to zero and files the ticket +€16.50 by differences", async () => {
    const { saleId, advanceId, card } = await filedForOwnMoney();

    await giveBack(saleId, "5.50", card);

    expect(await backOutFiled(saleId, [advanceId])).toEqual({
      table: [
        { kind: "R5 I", total: "-49.50", names: [await numberOf(saleId)] },
        { kind: "R5 I", total: "16.50", names: [await numberOf(saleId)] },
      ],
      advances: [[{ kind: "R5 I", total: "-22.00", names: [await numberOf(advanceId)] }]],
    });
    expect(await integrityIssues()).toEqual([]);
  });

  it("then €5.50 more on the deposit's card prints the deposit's credit once on the till's receipt printer, as an original, opening no drawer, and a resend prints nothing more", async () => {
    const { saleId, advanceId, card } = await filedForOwnMoney();
    const printer = await letTheTillPrintReceipts(venue());
    const drawersBefore = drawerJobs();
    const body = { ...(await pressBody(saleId, "5.50", card)), manualConfirmed: true };

    const given = await press(saleId, body);
    expect(given.status, JSON.stringify(given.json)).toBe(200);

    const [credit] = await correctivesAgainst(advanceId);
    const creditJobs = () =>
      venue().db.all(
        sql`select kind, printer_id as printerId, receipt_copy as copy from print_jobs where sale_id = ${credit!.id}`,
      );
    expect(creditJobs()).toEqual([{ kind: "document", printerId: printer.id, copy: 0 }]);
    expect(await press(saleId, body)).toEqual(given);
    expect(creditJobs()).toHaveLength(1);
    expect(drawerJobs()).toBe(drawersBefore);
  });

  describe("the ticket and the deposit's receipt both emailed to a guest, on a box that can send email", () => {
    const printJobsOf = (saleId: string) =>
      venue().db.all(
        sql`select kind, printer_id as printerId, receipt_copy as copy from print_jobs where sale_id = ${saleId}`,
      );
    const printJobCount = () => venue().db.all(sql`select id from print_jobs`).length;
    const deliveriesOf = (saleId: string) =>
      venue().db.all(
        sql`select medium, recipient from invoice_deliveries where sale_id = ${saleId}`,
      );
    /** The box's background payment check, run to its end, able to send email. */
    const paymentCheck = () =>
      recoverTenderRefunds({
        db: venue().db,
        backend: venue().backend,
        clock: venue().clock,
        admission: testTradingAdmission(),
        cfg: venue().cfg,
        refundProviderFor: (name) => venue().pool.get(name),
        invoiceEmailAvailable: () => Promise.resolve(true),
      });

    /** {@link filedForOwnMoney}, both receipts emailed and the till printing receipts, then €5.50
     * more pressed on the deposit's card. */
    async function emailedThenPressed(
      beforePress: () => void = () => {},
      beforePreview: (advanceId: string) => Promise<void> = () => Promise.resolve(),
    ) {
      const { saleId, advanceId, card } = await filedForOwnMoney();
      venue().db.run(sql`update print_jobs set status = 'done' where status = 'queued'`);
      const printer = await letTheTillPrintReceipts(venue());
      await markDelivered(venue(), saleId, { medium: "email", recipient: "table@example.test" });
      await markDelivered(venue(), advanceId, {
        medium: "email",
        recipient: "deposit@example.test",
      });
      await beforePreview(advanceId);
      const body = { ...(await pressBody(saleId, "5.50", card)), manualConfirmed: true };
      const printedBefore = printJobCount();
      beforePress();
      const given = await send(
        mailApp,
        venue().cookie,
        "POST",
        `/api/transactions/${saleId}/give-back`,
        body,
      );
      expect(given.status, JSON.stringify(given.json)).toBe(200);
      return { saleId, advanceId, printer, printedBefore };
    }

    /** The deposit's card answers the next refund uncertainly, though it made it. */
    const leaveRefundUncertain = () =>
      venue().card.scriptNextRefund({
        made: "completed",
        answer: { kind: "uncertain", reason: "timeout" },
      });

    /** Records the replacement of the receipt `saleId` once AEAT has refused it, delivered to
     * nobody; the replacement's id. */
    function replace(saleId: string): Promise<string> {
      return inTx(venue(), async (tx) => {
        await refusedByAeat(tx, saleId);
        const session = await loginWithPin(tx, {
          deviceId: venue().deviceId,
          personId: venue().adminId,
          pin: "1234",
        });
        const replaced = await recordReplacement(tx, venue().backend, {
          operationDescription: "Restaurante",
          origin: venue().cfg.origin,
          nodeId: venue().cfg.nodeId,
          seriesId: brandSeriesId(await readLiveSeriesIdTx(tx, venue().cfg.nodeId, "corrective")),
          correctsSaleId: brandSaleId(saleId),
          authz: { sessionId: session.id },
          clock: venue().clock,
        });
        return replaced.saleId;
      });
    }

    it("prints the deposit's credit once, emailing nothing, when a person's press files it", async () => {
      const { saleId, advanceId, printer, printedBefore } = await emailedThenPressed();
      expect((await correctionsOf(saleId)).map(({ state }) => state)).toEqual(["filed", "filed"]);
      await paymentCheck();

      const credits = await correctivesAgainst(advanceId);
      expect(credits).toHaveLength(1);
      const [, change] = await correctivesAgainst(saleId);
      for (const { id } of [credits[0]!, change!]) {
        expect(printJobsOf(id)).toEqual([{ kind: "document", printerId: printer.id, copy: 0 }]);
        expect(deliveriesOf(id)).toEqual([]);
      }
      expect(printJobCount()).toBe(printedBefore + 2);
    });

    it("emails the deposit's credit once to where its receipt went, printing nothing, when the background check files it", async () => {
      const { saleId, advanceId, printedBefore } = await emailedThenPressed(leaveRefundUncertain);
      expect((await correctionsOf(saleId)).map(({ state }) => state)).toEqual(["filed", "open"]);
      expect(await correctivesAgainst(advanceId)).toEqual([]);

      await paymentCheck();
      expect((await correctionsOf(saleId)).map(({ state }) => state)).toEqual(["filed", "filed"]);
      await paymentCheck();

      const credits = await correctivesAgainst(advanceId);
      expect(credits).toHaveLength(1);
      expect(deliveriesOf(credits[0]!.id)).toEqual([
        { medium: "email", recipient: "deposit@example.test" },
      ]);
      const [, change] = await correctivesAgainst(saleId);
      expect(deliveriesOf(change!.id)).toEqual([
        { medium: "email", recipient: "table@example.test" },
      ]);
      expect(printJobCount()).toBe(printedBefore);
    });

    it("emails the credit of the deposit's replacement, itself never sent, to where the deposit's receipt went, printing nothing, when the background check files it", async () => {
      let replacementId = "";
      const { saleId, printedBefore } = await emailedThenPressed(
        leaveRefundUncertain,
        async (advanceId) => {
          replacementId = await replace(advanceId);
        },
      );
      expect(deliveriesOf(replacementId)).toEqual([]);
      expect(await correctivesAgainst(replacementId)).toEqual([]);

      await paymentCheck();
      expect((await correctionsOf(saleId)).map(({ state }) => state)).toEqual(["filed", "filed"]);

      const credits = await correctivesAgainst(replacementId);
      expect(credits).toHaveLength(1);
      expect(deliveriesOf(credits[0]!.id)).toEqual([
        { medium: "email", recipient: "deposit@example.test" },
      ]);
      expect(printJobsOf(credits[0]!.id)).toEqual([]);
      expect(printJobCount()).toBe(printedBefore);
    });
  });

  it("then all €22.00 of the deposit's card credits the deposit to zero and files the ticket's change of 0.00 (DA5)", async () => {
    const { saleId, advanceId, card } = await filedForOwnMoney();

    await giveBack(saleId, "22.00", card);

    expect(await backOutFiled(saleId, [advanceId])).toEqual({
      table: [
        { kind: "R5 I", total: "-49.50", names: [await numberOf(saleId)] },
        { kind: "R5 I", total: "0.00", names: [await numberOf(saleId)] },
      ],
      advances: [[{ kind: "R5 I", total: "-22.00", names: [await numberOf(advanceId)] }]],
    });
    const [, zero] = await correctivesAgainst(saleId);
    expect(breakdownOf(zero!.id)).toEqual([["10.00", "0.00", "0.00"]]);
    expect(await integrityIssues()).toEqual([]);
  });
});

describe("the mixed bill given back in two steps (§2.1's second row)", () => {
  it("€50.00 then €10.00 off the wine case: the ticket −50.00 at 21%, then the advance to zero and the ticket +40.00, 10% up and 21% down", async () => {
    const billId = await seatedTakeaway("Salad bowl", "Wine case");
    const advanceId = await advance(billId, "50.00");
    await payRest(billId, "50.00");
    const saleId = await restId(billId);
    const wine = (await viewOf(saleId)).lines[1]!;
    const offTheWine = async (amount: string) => {
      const given = await press(
        saleId,
        await pressBody(saleId, amount, "cash", { purpose: "dishes", lineIds: [wine.id] }),
      );
      expect(given.status, JSON.stringify(given.json)).toBe(200);
    };

    await offTheWine("50.00");
    await sweep();

    expect(await backOutFiled(saleId, [advanceId])).toEqual({
      table: [{ kind: "R5 I", total: "-50.00", names: [await numberOf(saleId)] }],
      advances: [[]],
    });
    const [first] = await correctivesAgainst(saleId);
    expect(breakdownOf(first!.id)).toEqual([["21.00", "-41.32", "-8.68"]]);

    await offTheWine("10.00");

    expect(await backOutFiled(saleId, [advanceId])).toEqual({
      table: [
        { kind: "R5 I", total: "-50.00", names: [await numberOf(saleId)] },
        { kind: "R5 I", total: "40.00", names: [await numberOf(saleId)] },
      ],
      advances: [[{ kind: "R5 I", total: "-50.00", names: [await numberOf(advanceId)] }]],
    });
    const [, second] = await correctivesAgainst(saleId);
    expect(breakdownOf(second!.id)).toEqual([
      ["10.00", "45.45", "4.55"],
      ["21.00", "-8.27", "-1.73"],
    ]);
    expect(await integrityIssues()).toEqual([]);
  });
});
