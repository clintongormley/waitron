import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { taxpayer } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { inTx, send, statusOf } from "./testing/bill-venue.js";
import {
  adminTillCookie,
  fullInvoice,
  makeFullInvoice,
  setReceiptContact,
} from "./testing/full-invoice-give-back.js";
import {
  provisionReopenedSettleVenue,
  reopenedSettleSteps,
  type ReopenedSettleVenue,
} from "./testing/reopened-settle-venue.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { reopenInPlace } from "./testing/split-after-print-fixture.js";
import "./errors.js";

// One refund window (plan Task 2c.3, spec O19): Change customer, Make it a full invoice and Record
// unpaid departure close a reopened bill first, then do their own job.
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
const { settledCardBill, reopenedWithDiscount, leaveUnpaid, departuresOf } =
  settledBillSteps(venue);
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
  send(venue().app, admin, "POST", `/api/transactions/${saleId}/customer-change`, {
    submissionId: randomUUID(),
    recipient: LIGHTHOUSE,
  });

/** The credit and the new invoice a move of `saleId` filed. */
const reissueOf = (saleId: string) =>
  venue().db.all<{ creditSaleId: string; invoiceSaleId: string }>(sql`
    select credit_sale_id as creditSaleId, invoice_sale_id as invoiceSaleId
    from sale_reissues where original_sale_id = ${saleId}`)[0]!;

describe("Make it a full invoice on a receipt reopened in place", () => {
  it("closes the bill first, filing the substitution, then credits the receipt as it stands and files the full invoice", async () => {
    const { tabId } = await settledCardBill();
    const saleId = await ownSale(tabId);
    await reopenedWithDiscount(tabId);
    const before = filed().length;

    const { creditSaleId, invoiceSaleId } = await makeFullInvoice(venue().app, admin, saleId);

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
  it("closes it unchanged, filing nothing for the dishes, then the credit to zero and the new invoice", async () => {
    const { billId, saleId } = await fullInvoice(venue(), { cash: "37.00" });
    ok(await reopenInPlace(venue(), billId));
    const before = filed().length;

    const answer = await changeCustomer(saleId);

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const { creditSaleId, invoiceSaleId } = reissueOf(saleId);
    expect(answer.json).toMatchObject({
      kind: "reissued",
      corrective: { saleId: creditSaleId },
      invoice: { saleId: invoiceSaleId, customer: LIGHTHOUSE.legalName },
    });
    expect(filed().slice(before)).toEqual([
      { saleId: creditSaleId, type: "R4", by: "I", restates: null, total: -3700 },
      { saleId: invoiceSaleId, type: "F1", by: null, restates: null, total: 3700 },
    ]);
    expect(await reopeningsOf(billId)).toEqual([
      { closedHow: "unchanged", correctiveSaleId: null },
    ]);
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
  it("prints the walk-out's correction though the bill's latest receipt was emailed and not printed", async () => {
    const { tabId, partyId } = await settledCardBill();
    const saleId = await ownSale(tabId);
    await email(saleId, "guest@example.test");
    ok(await reopenInPlace(venue(), tabId));
    await sendDish(partyId, tabId);

    ok(
      await leaveUnpaid(
        partyId,
        tabId,
        venue().appWith({ invoiceEmailAvailable: () => Promise.resolve(true) }),
      ),
    );

    const [corrective] = correctivesOf(saleId);
    expect(await reopeningsOf(tabId)).toEqual([
      { closedHow: "printed", correctiveSaleId: corrective!.id },
    ]);
    expect(printersOf(corrective!.id)).toEqual([{ printerId: v.printer1 }]);
    expect(await emailedTo(corrective!.id)).toEqual([]);
  });

  it("refuses bill.unsent_dishes while a dish waits to be sent, writing nothing", async () => {
    const { tabId, partyId } = await settledCardBill();
    const saleId = await ownSale(tabId);
    ok(await reopenInPlace(venue(), tabId));
    await draft(partyId, tabId, v.flan);
    const before = filed().length;

    expect(
      await send(venue().app, admin, "POST", `/api/transactions/${saleId}/full-invoice`, {
        recipient: LIGHTHOUSE,
      }),
    ).toEqual({ status: 409, json: { code: "bill.unsent_dishes", params: { billId: tabId } } });
    expect(filed().length).toBe(before);
    expect(await reopeningsOf(tabId)).toEqual([{ closedHow: null, correctiveSaleId: null }]);
  });
});
