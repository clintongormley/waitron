import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { invoiceDeliveries, readLiveSeriesIdTx } from "@waitron/db";
import {
  filedInvoiceOf,
  filedRecipientsOf,
} from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import type { Hono } from "hono";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { expectRepeated } from "./testing/give-back-repeat.js";
import { inTx, send } from "./testing/bill-venue.js";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import { replaceRefused } from "./testing/customer-fix.js";
import {
  giveTheSecondTillAPrinter,
  letTheTillPrintReceipts,
  takeTheTillsPrinter,
} from "./testing/receipt-printing-till.js";
import {
  adminTillCookie,
  CUSTOMER_TAX_ID,
  makeFullInvoice,
  markDelivered,
  setReceiptContact,
} from "./testing/full-invoice-give-back.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { alertsOf } from "./testing/undelivered-alerts.js";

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

it("refuses a second terminal payout on a deposit while the bill is open", async () => {
  const billId = await seated("Burger", "Salad", "Bottle of wine", "Bottle of wine");
  const saleId = await cardDeposit(billId, "22.00");
  const way = await tenderOf(saleId);
  const prepare = async () => ({
    ...(await pressBody(saleId, "15.00", way)),
    manualConfirmed: true,
  });
  const first = await prepare();
  const second = await prepare();
  expect((await press(saleId, first)).status).toBe(200);
  expect(await press(saleId, second)).toMatchObject({
    status: 409,
    json: { code: "tender.refund_of_advance" },
  });
});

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
    const body = await pressBody(saleId, "5.50", card);

    const given = await press(saleId, body);
    expect(given.status, JSON.stringify(given.json)).toBe(200);

    const [credit] = await correctivesAgainst(advanceId);
    const creditJobs = () =>
      venue().db.all(
        sql`select kind, printer_id as printerId, receipt_copy as copy from print_jobs where sale_id = ${credit!.id}`,
      );
    expect(creditJobs()).toEqual([{ kind: "document", printerId: printer.id, copy: 0 }]);
    expectRepeated(await press(saleId, body), given);
    expect(creditJobs()).toHaveLength(1);
    expect(drawerJobs()).toBe(drawersBefore);
  });

  it("answers not_queued when the deposit's credit cannot be queued though the ticket's correction printed", async () => {
    const { saleId, advanceId, card } = await filedForOwnMoney();
    await letTheTillPrintReceipts(venue());
    const body = await pressBody(saleId, "5.50", card);
    venue().db.run(
      sql.raw(`create trigger test_no_credit_print before insert on print_jobs
               when new.kind = 'document' and new.sale_id in
                 (select id from sales where corrects_sale_id = '${advanceId}')
               begin select raise(abort, 'refused'); end`),
    );
    try {
      const given = await press(saleId, body);
      expect(given.status, JSON.stringify(given.json)).toBe(200);
      const [credit] = await correctivesAgainst(advanceId);
      const ticket = (await correctivesAgainst(saleId)).at(-1)!;
      const documentsOf = (id: string) =>
        venue().db.all(sql`select id from print_jobs where sale_id = ${id} and kind = 'document'`);
      expect(documentsOf(ticket.id)).toHaveLength(1);
      expect(documentsOf(credit!.id)).toEqual([]);
      expect(given.json).toMatchObject({
        parts: [{ kind: "correction", receiptPrint: { status: "not_queued", thisDevice: true } }],
      });
    } finally {
      venue().db.run(sql`drop trigger test_no_credit_print`);
    }
  });

  it("answers how the deposit's newest credit printed, not a credit it had before the ticket's correction", async () => {
    await letTheTillPrintReceipts(venue());
    const billId = await seated("Burger", "Salad", "Bottle of wine", "Bottle of wine");
    const advanceId = await advance(billId, "22.00");
    await giveBack(advanceId, "5.00");
    const [older] = await correctivesAgainst(advanceId);
    venue().db.run(sql`update print_jobs set status = 'done' where sale_id = ${older!.id}`);
    await payRest(billId, "54.50");
    const saleId = await restId(billId);
    const body = await pressBody(saleId, "55.00");

    expect((await press(saleId, body)).status).toBe(200);
    const [, newer] = await correctivesAgainst(advanceId);
    const ticket = (await correctivesAgainst(saleId)).at(-1)!;
    venue().db.run(sql`update print_jobs set status = 'done' where sale_id = ${ticket.id}`);
    venue().db.run(sql`update print_jobs set status = 'failed' where sale_id = ${newer!.id}`);
    expect(
      venue().db.all(
        sql`select status from print_jobs where sale_id in (${older!.id}, ${newer!.id}, ${ticket.id})
            order by status`,
      ),
    ).toEqual([{ status: "done" }, { status: "done" }, { status: "failed" }]);

    expect((await press(saleId, body)).json).toMatchObject({
      parts: [{ kind: "correction", receiptPrint: { status: "failed" } }],
    });
  });

  it("answers failed when the deposit's credit failed to print though the ticket's correction is still queued", async () => {
    const { saleId, advanceId, card } = await filedForOwnMoney();
    await letTheTillPrintReceipts(venue());
    const body = await pressBody(saleId, "5.50", card);
    expect((await press(saleId, body)).status).toBe(200);
    const [credit] = await correctivesAgainst(advanceId);
    const ticket = (await correctivesAgainst(saleId)).at(-1)!;
    venue().db.run(sql`update print_jobs set status = 'failed' where sale_id = ${credit!.id}`);
    const statuses = venue().db.all(
      sql`select status from print_jobs where sale_id in (${credit!.id}, ${ticket.id}) order by sale_id = ${credit!.id}`,
    );
    expect(statuses).toEqual([{ status: "queued" }, { status: "failed" }]);

    expect((await press(saleId, body)).json).toMatchObject({
      parts: [{ kind: "correction", receiptPrint: { status: "failed", thisDevice: true } }],
    });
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
      const body = await pressBody(saleId, "5.50", card);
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
      for (const { id } of [credits[0]!, change!]) expect(await alertsOf(venue(), id)).toEqual([]);
      expect(printJobCount()).toBe(printedBefore);
    });

    it.each([true, false])(
      "on a till with no receipt printer, emails the ticket's correction and, its receipt emailed too (%s), the deposit's credit, else lists it, the press again adding nothing",
      async (depositEmailed) => {
        const { saleId, advanceId, card } = await filedForOwnMoney();
        venue().db.run(sql`update print_jobs set status = 'done' where status = 'queued'`);
        await letTheTillPrintReceipts(venue());
        await takeTheTillsPrinter(venue());
        await markDelivered(venue(), saleId, { medium: "email", recipient: "table@example.test" });
        const deposit = { medium: "email", recipient: "deposit@example.test" } as const;
        if (depositEmailed) await markDelivered(venue(), advanceId, deposit);
        const body = await pressBody(saleId, "5.50", card);
        const printedBefore = printJobCount();
        const pressIt = () =>
          send(mailApp, venue().cookie, "POST", `/api/transactions/${saleId}/give-back`, body);

        const given = await pressIt();
        expect(given.status, JSON.stringify(given.json)).toBe(200);
        const part = (given.json.parts as Record<string, unknown>[]).find(
          ({ kind }) => kind === "correction",
        );
        expect(part!.receiptPrint).toEqual(
          depositEmailed ? undefined : { status: "not_queued", thisDevice: true },
        );
        const went = async () => {
          const credits = await correctivesAgainst(advanceId);
          const [, change] = await correctivesAgainst(saleId);
          expect(credits).toHaveLength(1);
          return {
            change: deliveriesOf(change!.id),
            changeAlerts: await alertsOf(venue(), change!.id),
            credit: deliveriesOf(credits[0]!.id),
            creditAlerts: await alertsOf(venue(), credits[0]!.id),
          };
        };
        const expected = {
          change: [{ medium: "email", recipient: "table@example.test" }],
          changeAlerts: [],
          credit: depositEmailed ? [deposit] : [{ medium: "receipt", recipient: null }],
          creditAlerts: depositEmailed ? [] : ["failed"],
        };
        expect(await went()).toEqual(expected);
        expect((await pressIt()).status).toBe(200);
        await paymentCheck();
        expect(await went()).toEqual(expected);
        expect(printJobCount()).toBe(printedBefore);
      },
    );

    it("prints the deposit's credit on the till whose Check again files it, not the till that opened the correction, emailing nothing", async () => {
      const { saleId, advanceId, printer } = await emailedThenPressed(leaveRefundUncertain);
      const second = await giveTheSecondTillAPrinter(venue());
      const [leg] = venue().db.all<{ id: string }>(
        sql`select id from refunds where state = 'pending'`,
      );
      venue().card.scriptLookups({
        kind: "match",
        providerRefundRef: `confirmed-${leg!.id}`,
        outcome: "completed",
        providerStatus: "succeeded",
      });
      const cookie = await inTx(venue(), (tx) => adminTillCookie(tx, venue(), true));

      const retried = await send(
        mailApp,
        cookie,
        "POST",
        `/api/tender-refunds/${leg!.id}/retry`,
        {},
      );
      expect(retried).toMatchObject({ status: 200, json: { filedCorrection: true } });

      const credits = await correctivesAgainst(advanceId);
      expect(credits).toHaveLength(1);
      expect(second.id).not.toBe(printer.id);
      const [, change] = await correctivesAgainst(saleId);
      for (const { id } of [credits[0]!, change!]) {
        expect(printJobsOf(id)).toEqual([{ kind: "document", printerId: second.id, copy: 0 }]);
        expect(deliveriesOf(id)).toEqual([]);
      }
      const [, filed] = await correctionsOf(saleId);
      for (const asking of [venue().cookie, cookie]) {
        const read = await send(mailApp, asking, "GET", `/api/invoice-corrections/${filed!.id}`);
        expect(read).toMatchObject({ status: 200, json: { receiptPrint: { status: "queued" } } });
      }
    });

    it("emails the credit of the deposit's replacement, itself never sent, to where the deposit's receipt went, printing nothing, when the background check files it", async () => {
      let replacementId = "";
      const { saleId, printedBefore } = await emailedThenPressed(
        leaveRefundUncertain,
        async (advanceId) => {
          replacementId = await replaceRefused(venue(), advanceId, "corrective");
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
