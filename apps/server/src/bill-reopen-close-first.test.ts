import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { printJobs, refunds, taxpayer } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillEditState } from "./bill-editing.js";
import { billRefundFields, seedPendingCardPayment } from "./testing/bill-payment-fixture.js";
import { inTx, partyRevisionOf, send, statusOf } from "./testing/bill-venue.js";
import { changeThenPress } from "./testing/exactly-paid-fixture.js";
import {
  adminTillCookie,
  fullInvoice,
  pressChange,
  setReceiptContact,
} from "./testing/full-invoice-give-back.js";
import {
  provisionReopenedSettleVenue,
  reopenedSettleSteps,
  type ReopenedSettleVenue,
} from "./testing/reopened-settle-venue.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { reopenInPlace } from "./testing/split-after-print-fixture.js";
import { alertsOf } from "./testing/undelivered-alerts.js";
import "./errors.js";

let v: ReopenedSettleVenue;
let admin: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    v = await provisionReopenedSettleVenue(db);
    admin = await inTx(v.venue, async (tx) => {
      await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, 28001 Madrid" });
      await setReceiptContact(tx, "dining@example.test");
      return adminTillCookie(tx, v.venue);
    });
  },
});

const venue = () => v.venue;
const {
  settledCardBill,
  closeReopenedByPrint,
  discountDish,
  reopenedWithDiscount,
  leaveUnpaid,
  departuresOf,
} = settledBillSteps(venue);
const { ok, draft, sendDish, ownSale, correctivesOf, reopeningsOf, printersOf, email, emailedTo } =
  reopenedSettleSteps(() => v);

/** Every fiscal record, in the order it was filed: the sale it files, its invoice type, whether it
 * replaces (S) or corrects by differences (I), the version a correction restates and the sale's
 * total in cents. */
const filed = () =>
  venue().db.all<{
    saleId: string;
    type: string;
    by: string | null;
    restates: string | null;
    total: number;
  }>(sql`
    select s.id as saleId, r.tipo_factura as type, r.tipo_rectificativa as by,
           s.restates_sale_id as restates, s.total as total
    from verifactu_records r join sales s on s.id = r.sale_id order by r.rowid`);

const LIGHTHOUSE = {
  taxId: "A58818501",
  legalName: "Lighthouse Supplies",
  address: "9 Quay Road, 28013 Madrid, Madrid",
  countryCode: "ES",
};

const changeCustomer = (saleId: string) =>
  pressChange(venue().app, admin, `/api/transactions/${saleId}/customer-change`, {
    submissionId: randomUUID(),
    recipient: LIGHTHOUSE,
  });

const preview = (saleId: string, cookie = admin, app = venue().app) =>
  send(app, cookie, "POST", `/api/transactions/${saleId}/full-invoice/preview`);

const writeFullInvoice = (saleId: string, cookie = admin, app = venue().app) =>
  send(app, cookie, "POST", `/api/transactions/${saleId}/full-invoice`, {
    recipient: LIGHTHOUSE,
  });

const emailingApp = () => venue().appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });

/** Runs `body` with the first till's receipt printer switched off. */
async function printerOff<T>(body: () => Promise<T>): Promise<T> {
  venue().db.run(sql`update printers set active = 0 where id = ${v.printer1}`);
  try {
    return await body();
  } finally {
    venue().db.run(sql`update printers set active = 1 where id = ${v.printer1}`);
  }
}

/** Runs `body` with the first till's profile unable to print receipts. */
async function withoutReceiptPrinting<T>(body: () => Promise<T>): Promise<T> {
  const profile = sql`(select device_profile_id from devices where id = ${venue().deviceId})`;
  venue().db.run(sql`update device_profiles set capabilities = (
      select json_group_array(value) from json_each(capabilities) where value <> 'print-receipt'
    ) where id = ${profile}`);
  try {
    return await body();
  } finally {
    venue().db.run(sql`update device_profiles
      set capabilities = json_insert(capabilities, '$[#]', 'print-receipt') where id = ${profile}`);
  }
}

/** Asserts `saleId` was neither printed nor emailed, and is listed under Alerts. */
async function expectListed(saleId: string) {
  expect(printersOf(saleId)).toEqual([]);
  expect(await emailedTo(saleId)).toEqual([]);
  expect(await alertsOf(venue(), saleId)).toEqual(["failed"]);
}

/** The credit and the new invoice a move of `saleId` filed. */
const reissueOf = (saleId: string) =>
  venue().db.all<{ creditSaleId: string; invoiceSaleId: string }>(sql`
    select credit_sale_id as creditSaleId, invoice_sale_id as invoiceSaleId
    from sale_reissues where original_sale_id = ${saleId}`)[0]!;

/** Presses `change`, which must answer that the customer waits, and leave the bill open with nothing
 * filed. */
async function leavesWaiting(billId: string, change: () => ReturnType<typeof send>) {
  const before = filed().length;
  const answer = await change();
  ok(answer);
  expect(answer.json).toEqual({ kind: "waiting" });
  expect(filed().length).toBe(before);
  expect(await statusOf(venue(), billId)).toBe("open");
  expect(await reopeningsOf(billId)).toEqual([{ closedHow: null, correctiveSaleId: null }]);
}

const keepAsTipAndClose = async (billId: string, overpaid: string, app = venue().app) =>
  changeThenPress({ ...venue(), app }, billId, async () =>
    ok(
      await send(
        app,
        venue().cookie,
        "POST",
        `/api/working-orders/${billId}/overpaid/keep-as-tip`,
        {
          submissionId: randomUUID(),
          overpaid,
        },
      ),
    ),
  );

describe("Make it a full invoice on a receipt reopened in place", () => {
  it("files nothing until the bill closes, which files the substitution, then credits the receipt as it stands and files the full invoice", async () => {
    const { tabId } = await settledCardBill();
    const saleId = await ownSale(tabId);
    await reopenedWithDiscount(tabId);
    const before = filed().length;

    await leavesWaiting(tabId, () => writeFullInvoice(saleId));
    await closeReopenedByPrint(tabId);

    const { creditSaleId, invoiceSaleId } = reissueOf(saleId);
    const [substitution] = correctivesOf(saleId);
    expect(substitution).toMatchObject({ restatesSaleId: saleId, restated: 2050 });
    expect(filed().slice(before)).toEqual([
      { saleId: substitution!.id, type: "R5", by: "S", restates: saleId, total: -950 },
      { saleId: creditSaleId, type: "F2", by: null, restates: null, total: -2050 },
      { saleId: invoiceSaleId, type: "F1", by: null, restates: null, total: 2050 },
    ]);
    expect(await reopeningsOf(tabId)).toEqual([
      { closedHow: "printed", correctiveSaleId: substitution!.id },
    ]);
    expect(printersOf(substitution!.id)).toEqual([{ printerId: v.printer1 }]);
    expect(await statusOf(venue(), tabId)).toBe("settled");
  });
});

describe("Change customer on a paid full invoice reopened in place", () => {
  it("files nothing until the press, which files nothing for the dishes, then the credit to zero and the new invoice", async () => {
    const { billId, saleId } = await fullInvoice(venue(), { cash: "37.00" });
    ok(await reopenInPlace(venue(), billId));
    const before = filed().length;

    await changeThenPress(venue(), billId, () =>
      leavesWaiting(billId, () => changeCustomer(saleId)),
    );

    const { creditSaleId, invoiceSaleId } = reissueOf(saleId);
    expect(
      venue().db.get(sql`select counterparty_legal_name as name from sales
        where id = ${invoiceSaleId}`),
    ).toEqual({ name: LIGHTHOUSE.legalName });
    expect(filed().slice(before)).toEqual([
      { saleId: creditSaleId, type: "R4", by: "I", restates: null, total: -3700 },
      { saleId: invoiceSaleId, type: "F1", by: null, restates: null, total: 3700 },
    ]);
    expect(await reopeningsOf(billId)).toEqual([{ closedHow: "printed", correctiveSaleId: null }]);
    expect(await statusOf(venue(), billId)).toBe("settled");
  });
});

describe("Record unpaid departure on a bill reopened in place", () => {
  it("closes it, filing one correction and printing it, then records the €6.50 it owes", async () => {
    const { tabId, partyId } = await settledCardBill();
    const saleId = await ownSale(tabId);
    ok(await reopenInPlace(venue(), tabId));
    await sendDish(partyId, tabId);
    const before = filed().length;

    ok(await leaveUnpaid(partyId, tabId));

    const correctives = correctivesOf(saleId);
    expect(correctives).toEqual([
      expect.objectContaining({ restatesSaleId: saleId, restated: 3650 }),
    ]);
    expect(
      filed()
        .slice(before)
        .map((row) => row.saleId),
    ).toEqual([correctives[0]!.id]);
    expect(await reopeningsOf(tabId)).toEqual([
      { closedHow: "printed", correctiveSaleId: correctives[0]!.id },
    ]);
    expect(printersOf(correctives[0]!.id)).toEqual([{ printerId: v.printer1 }]);
    expect(await departuresOf(tabId)).toMatchObject([{ saleId, amount: 650 }]);
  });
});

describe("closing a reopened bill first", () => {
  it("emails the walk-out's correction where the bill's latest receipt was emailed, its printer switched off", async () => {
    const { tabId, partyId } = await settledCardBill();
    const saleId = await ownSale(tabId);
    await email(saleId, "guest@example.test");
    ok(await reopenInPlace(venue(), tabId));
    await sendDish(partyId, tabId);

    const answer = await printerOff(() => leaveUnpaid(partyId, tabId, emailingApp()));

    ok(answer);
    const [corrective] = correctivesOf(saleId);
    expect(await reopeningsOf(tabId)).toEqual([
      { closedHow: "emailed", correctiveSaleId: corrective!.id },
    ]);
    expect(await emailedTo(corrective!.id)).toEqual([{ recipient: "guest@example.test" }]);
    expect(printersOf(corrective!.id)).toEqual([]);
    expect(await departuresOf(tabId)).toMatchObject([{ saleId }]);
  });

  it("records a walk-out whose correction can be neither emailed nor printed, listing the correction as not delivered", async () => {
    const { tabId, partyId } = await settledCardBill();
    const saleId = await ownSale(tabId);
    ok(await reopenInPlace(venue(), tabId));
    await sendDish(partyId, tabId);
    const before = filed().length;

    ok(await printerOff(() => leaveUnpaid(partyId, tabId, emailingApp())));

    const correctives = correctivesOf(saleId);
    expect(correctives).toMatchObject([{ restatesSaleId: saleId, restated: 3650 }]);
    const corrective = correctives[0]!.id;
    expect(
      filed()
        .slice(before)
        .map((row) => row.saleId),
    ).toEqual([corrective]);
    expect(await reopeningsOf(tabId)).toEqual([
      { closedHow: "printed", correctiveSaleId: corrective },
    ]);
    await expectListed(corrective);
    expect(await departuresOf(tabId)).toMatchObject([{ saleId, amount: 650 }]);
  });

  it("records a walk-out whose correction's print job cannot be written, listing the correction as not delivered", async () => {
    const { tabId, partyId } = await settledCardBill();
    const saleId = await ownSale(tabId);
    ok(await reopenInPlace(venue(), tabId));
    await sendDish(partyId, tabId);
    const before = filed().length;

    venue().db.run(sql`create trigger no_correction_print before insert on print_jobs
      when new.sale_id in (select id from sales where restates_sale_id is not null)
      begin select raise(abort, 'injected print fault'); end`);
    try {
      ok(await leaveUnpaid(partyId, tabId));
    } finally {
      venue().db.run(sql`drop trigger no_correction_print`);
    }

    const [corrective] = correctivesOf(saleId);
    expect(
      filed()
        .slice(before)
        .map((row) => row.saleId),
    ).toEqual([corrective!.id]);
    expect(await reopeningsOf(tabId)).toEqual([
      { closedHow: "printed", correctiveSaleId: corrective!.id },
    ]);
    await expectListed(corrective!.id);
    expect(await departuresOf(tabId)).toMatchObject([{ saleId, amount: 650 }]);
  });

  it("makes it a full invoice, preview and write, on a till whose profile may not print receipts when the correction cannot be emailed, listing the correction until a till with a printer prints it", async () => {
    const { tabId } = await settledCardBill();
    const saleId = await ownSale(tabId);
    await reopenedWithDiscount(tabId);
    const before = filed().length;

    await withoutReceiptPrinting(async () => {
      ok(await preview(saleId));
      expect(filed().length).toBe(before);
      await leavesWaiting(tabId, () => writeFullInvoice(saleId));
      await keepAsTipAndClose(tabId, "9.50");
    });

    const { creditSaleId, invoiceSaleId } = reissueOf(saleId);

    const correctives = correctivesOf(saleId);
    expect(correctives).toMatchObject([{ restatesSaleId: saleId, restated: 2050 }]);
    const corrective = correctives[0]!.id;
    expect(
      filed()
        .slice(before)
        .map((row) => row.saleId),
    ).toEqual([corrective, creditSaleId, invoiceSaleId]);
    expect(await reopeningsOf(tabId)).toEqual([
      { closedHow: "printed", correctiveSaleId: corrective },
    ]);
    await expectListed(corrective);

    const secondTill = await inTx(venue(), (tx) => adminTillCookie(tx, venue(), true));
    ok(await send(venue().app, secondTill, "POST", `/api/transactions/${corrective}/reprint`, {}));
    expect(printersOf(corrective)).toEqual([{ printerId: v.printer2 }]);
    await venue()
      .db.update(printJobs)
      .set({ status: "done", deliveredAt: new Date().toISOString() })
      .where(eq(printJobs.saleId, corrective));
    expect(await alertsOf(venue(), corrective)).toEqual([]);
  });

  it("changes the customer of a reopened, changed full invoice with no printer and no email, listing everything it files", async () => {
    const { billId, saleId } = await fullInvoice(venue(), { cash: "37.00" });
    ok(await reopenInPlace(venue(), billId));
    ok(await discountDish(billId, "Steak", "5.00"));
    const before = filed().length;

    await printerOff(async () => {
      await leavesWaiting(billId, () => changeCustomer(saleId));
      await keepAsTipAndClose(billId, "5.00");
    });

    const [reopening] = await reopeningsOf(billId);
    const corrective = reopening!.correctiveSaleId!;
    expect(reopening).toEqual({ closedHow: "printed", correctiveSaleId: corrective });
    const { creditSaleId, invoiceSaleId } = reissueOf(saleId);
    expect(filed().slice(before)).toEqual([
      { saleId: corrective, type: "R1", by: "S", restates: saleId, total: -500 },
      { saleId: creditSaleId, type: "R4", by: "I", restates: null, total: -3200 },
      { saleId: invoiceSaleId, type: "F1", by: null, restates: null, total: 3200 },
    ]);
    for (const id of [corrective, creditSaleId, invoiceSaleId]) await expectListed(id);
  });

  it("emails the correction of Make it a full invoice on a till whose profile may not print receipts, where the latest receipt was emailed", async () => {
    const { tabId } = await settledCardBill();
    const saleId = await ownSale(tabId);
    await email(saleId, "guest@example.test");
    await reopenedWithDiscount(tabId);

    await withoutReceiptPrinting(async () => {
      ok(await preview(saleId, admin, emailingApp()));
      await leavesWaiting(tabId, () => writeFullInvoice(saleId, admin, emailingApp()));
      await keepAsTipAndClose(tabId, "9.50", emailingApp());
    });

    const [corrective] = correctivesOf(saleId);
    expect(await reopeningsOf(tabId)).toEqual([
      { closedHow: "emailed", correctiveSaleId: corrective!.id },
    ]);
    expect(await emailedTo(corrective!.id)).toEqual([{ recipient: "guest@example.test" }]);
    expect(printersOf(corrective!.id)).toEqual([]);
  });

  it("closes a bill whose customer alone changed with no printer and no email, listing what it files", async () => {
    const { billId, saleId } = await fullInvoice(venue(), { cash: "37.00" });
    ok(await reopenInPlace(venue(), billId));

    await printerOff(() =>
      changeThenPress(venue(), billId, () => leavesWaiting(billId, () => changeCustomer(saleId))),
    );

    expect(await reopeningsOf(billId)).toEqual([{ closedHow: "printed", correctiveSaleId: null }]);
    const { creditSaleId, invoiceSaleId } = reissueOf(saleId);
    for (const id of [creditSaleId, invoiceSaleId]) await expectListed(id);
  });

  it("refuses bill.unsent_dishes while a dish waits to be sent, in the preview and the presses, writing nothing", async () => {
    const { tabId, partyId } = await settledCardBill();
    const saleId = await ownSale(tabId);
    ok(await reopenInPlace(venue(), tabId));
    await draft(partyId, tabId, v.flan);
    const before = filed().length;
    const refusal = {
      status: 409,
      json: { code: "bill.unsent_dishes", params: { billId: tabId } },
    };

    // The dish's own waiter, who is editing the bill.
    expect(await preview(saleId, venue().cookie)).toEqual(refusal);
    expect(await writeFullInvoice(saleId, venue().cookie)).toEqual(refusal);
    expect(await leaveUnpaid(partyId, tabId)).toEqual(refusal);
    expect(filed().length).toBe(before);
    expect(await reopeningsOf(tabId)).toEqual([{ closedHow: null, correctiveSaleId: null }]);
  });

  it("refuses draft.taken_over while another person is editing the bill, in the preview and the write, writing nothing", async () => {
    const { tabId, partyId } = await settledCardBill();
    const saleId = await ownSale(tabId);
    ok(await reopenInPlace(venue(), tabId));
    await draft(partyId, tabId, v.flan);
    const before = filed().length;

    for (const answer of [await preview(saleId), await writeFullInvoice(saleId)])
      expect(answer).toMatchObject({ status: 409, json: { code: "draft.taken_over" } });
    expect(filed().length).toBe(before);
    expect(await reopeningsOf(tabId)).toEqual([{ closedHow: null, correctiveSaleId: null }]);
  });

  it("refuses order.payment_in_flight while a card payment is pending, in the preview and every press, writing nothing", async () => {
    const { tabId, partyId } = await settledCardBill();
    const saleId = await ownSale(tabId);
    ok(await reopenInPlace(venue(), tabId));
    await sendDish(partyId, tabId);
    await inTx(venue(), (tx) => seedPendingCardPayment(tx, tabId));
    const before = filed().length;
    const refusal = {
      status: 409,
      json: { code: "order.payment_in_flight", params: { workingOrderId: tabId } },
    };

    expect(await preview(saleId)).toEqual(refusal);
    expect(await writeFullInvoice(saleId)).toEqual(refusal);
    expect(await leaveUnpaid(partyId, tabId)).toEqual(refusal);
    expect(filed().length).toBe(before);
    expect(await reopeningsOf(tabId)).toEqual([{ closedHow: null, correctiveSaleId: null }]);
    expect(await departuresOf(tabId)).toEqual([]);
  });

  it("refuses Change customer with order.payment_in_flight while a card payment is pending, writing nothing", async () => {
    const { billId, saleId } = await fullInvoice(venue(), { cash: "37.00" });
    ok(await reopenInPlace(venue(), billId));
    await inTx(venue(), (tx) => seedPendingCardPayment(tx, billId));
    const before = filed().length;

    expect(await changeCustomer(saleId)).toEqual({
      status: 409,
      json: { code: "order.payment_in_flight", params: { workingOrderId: billId } },
    });
    expect(filed().length).toBe(before);
    expect(await reopeningsOf(billId)).toEqual([{ closedHow: null, correctiveSaleId: null }]);
  });

  it("refuses bill.refund_in_progress while a card refund is pending, in the full invoice's preview and write and the walk-out, writing nothing", async () => {
    const { tabId, partyId, cardId } = await settledCardBill();
    const saleId = await ownSale(tabId);
    ok(await reopenInPlace(venue(), tabId));
    await sendDish(partyId, tabId);
    await inTx(venue(), (tx) =>
      tx.insert(refunds).values({
        billPaymentId: cardId,
        ...billRefundFields(tx, venue().cfg.nodeId, cardId),
        submissionId: randomUUID(),
        fingerprint: "pending refund",
        appliedAmount: 500,
        reason: "error",
        authorizedBy: venue().adminId,
        requestedBy: venue().adminId,
        source: venue().cfg.origin.source,
        deviceId: venue().cfg.origin.deviceId,
        state: "pending",
      }),
    );
    const before = filed().length;
    const refusal = {
      status: 409,
      json: { code: "bill.refund_in_progress", params: { workingOrderId: tabId } },
    };

    expect(await preview(saleId)).toEqual(refusal);
    expect(await writeFullInvoice(saleId)).toEqual(refusal);
    expect(await leaveUnpaid(partyId, tabId)).toEqual(refusal);
    expect(filed().length).toBe(before);
    expect(await reopeningsOf(tabId)).toEqual([{ closedHow: null, correctiveSaleId: null }]);
  });

  it("refuses a walk-out whose bill edit is not the one the till showed before closing, writing nothing", async () => {
    const { tabId, partyId } = await settledCardBill();
    const saleId = await ownSale(tabId);
    ok(await reopenInPlace(venue(), tabId));
    await sendDish(partyId, tabId);
    const shown = await inTx(venue(), (tx) => readBillEditState(tx, tabId));
    const before = filed().length;

    const answer = await leaveUnpaid(partyId, tabId, venue().app, {
      expectedEdits: [{ ...shown, editorVersion: shown.editorVersion + 1 }],
    });

    expect(answer).toMatchObject({ status: 409, json: { code: "draft.out_of_date" } });
    expect(filed().length).toBe(before);
    expect(correctivesOf(saleId)).toEqual([]);
    expect(await reopeningsOf(tabId)).toEqual([{ closedHow: null, correctiveSaleId: null }]);
    expect(await departuresOf(tabId)).toEqual([]);
  });

  it("refuses a walk-out sent with a stale party revision, party.out_of_date, writing nothing", async () => {
    const { tabId, partyId } = await settledCardBill();
    ok(await reopenInPlace(venue(), tabId));
    await sendDish(partyId, tabId);
    const before = filed().length;

    const answer = await leaveUnpaid(partyId, tabId, venue().app, {
      expectedPartyRevision: (await partyRevisionOf(venue(), tabId)) - 1,
    });

    expect(answer).toMatchObject({ status: 409, json: { code: "party.out_of_date" } });
    expect(filed().length).toBe(before);
    expect(await reopeningsOf(tabId)).toEqual([{ closedHow: null, correctiveSaleId: null }]);
    expect(await departuresOf(tabId)).toEqual([]);
  });
});
