import { beforeEach, expect, it } from "vitest";
import { recordSale } from "@waitron/core";
import { readLiveSeriesIdTx, taxpayer } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { filedInvoiceOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { loginWithPin } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { decimal, decimalToCents, saleId, seriesId, type SaleId } from "@waitron/shared";
import { listTaxOfficeInvoices, type TaxOfficeFilter } from "./tax-office-list.js";
import { inTx, provisionBillVenue, type BillVenue } from "./testing/bill-venue.js";
import { expectCorrectionsAddUp } from "./testing/corrected-rows.js";
import { repeatRefused, replaceRefused } from "./testing/customer-fix.js";
import { fileCorrectiveOf } from "./testing/invoice-correction.js";
import { readTransactionReceipt } from "./transaction-receipt.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
let v: BillVenue;
let sessionId: string;
beforeEach(async () => {
  v = await provisionBillVenue(suite.db);
  await v.db.update(taxpayer).set({ taxpayerDomicile: "Calle Mayor 1, Madrid" });
  sessionId = await inTx(v, async (tx) => {
    const session = await loginWithPin(tx, {
      deviceId: v.deviceId,
      personId: v.adminId,
      pin: "1234",
    });
    return session.id;
  });
});

/** Soup 10.00 and Tart 15.95, both at 10 %, paid in cash: 25.95. */
async function issue(full: boolean): Promise<SaleId> {
  const line = (lineNo: number, name: string, lineTotal: string, lineGross: string) => ({
    lineNo,
    name,
    descriptions: { "en-GB": name },
    quantity: "1",
    unitPrice: lineTotal,
    vatRate: "10.00",
    lineTotal,
    lineGross,
  });
  const { saleId: id } = await inTx(v, async (tx) =>
    recordSale(tx, v.backend, {
      origin: v.cfg.origin,
      nodeId: v.cfg.nodeId,
      seriesId: full ? seriesId(await readLiveSeriesIdTx(tx, v.cfg.nodeId, "full")) : v.seriesId,
      ...(full && {
        counterparty: { taxId: "12345678Z", legalName: "Harbour Foods SL", countryCode: "ES" },
        recipientAddress: "2 Main Street, 28013 Madrid",
      }),
      locale: "en-GB",
      invoiceLocales: ["en-GB"],
      operationDescription: "Restaurant service",
      total: "25.95",
      lines: [line(1, "Soup", "9.09", "10.00"), line(2, "Tart", "14.50", "15.95")],
      settlement: {
        kind: "immediate",
        tenders: [{ method: "cash", amount: "25.95", tipAmount: "0.00", settledAt: new Date() }],
      },
      clock: v.clock,
    }),
  );
  return id;
}

const listed = (filter: Partial<TaxOfficeFilter> = {}) =>
  inTx(v, (tx) =>
    listTaxOfficeInvoices(tx, {
      issued: { from: "2020-01-01", to: "2099-12-31", timeZone: "Europe/Madrid" },
      limit: 50,
      ...filter,
    }),
  );

interface Case {
  name: string;
  /** Given back by the correction AEAT refuses. */
  back: string;
  /** Given back by later corrections AEAT accepts. */
  then?: string[];
  billRefusedToo?: true;
  refusedTwice?: true;
  total: string;
  /** The paper prints one line per VAT rate instead of the dishes. */
  oneLine?: true;
}

const CASES: Case[] = [
  { name: "10.00 back", back: "10.00", total: "15.95" },
  { name: "everything back", back: "25.95", total: "-25.95", oneLine: true },
  {
    name: "everything back, refused twice",
    back: "25.95",
    refusedTwice: true,
    total: "-25.95",
    oneLine: true,
  },
  {
    name: "10.00 back, its bill refused too and put right first",
    back: "10.00",
    billRefusedToo: true,
    total: "-10.00",
  },
  { name: "10.00 back, then 5.00 more", back: "10.00", then: ["5.00"], total: "10.95" },
  {
    name: "10.00 back, then 5.00 more and the rest",
    back: "10.00",
    then: ["5.00", "10.95"],
    total: "-10.00",
  },
];

it.each([false, true].flatMap((full) => CASES.map((each) => ({ full, ...each }))))(
  "lists and prints a correction issued again as it was filed (full invoice $full): $name",
  async ({ full, back, then, billRefusedToo, refusedTwice, total, oneLine }) => {
    const bill = await issue(full);
    let refused: string = await fileCorrectiveOf(v, bill, back, sessionId);
    for (const more of then ?? []) await fileCorrectiveOf(v, bill, more, sessionId);
    const replacement =
      billRefusedToo && (await replaceRefused(v, bill, full ? "full_corrective" : "corrective"));
    if (refusedTwice) refused = await repeatRefused(v, refused);
    const again = await repeatRefused(v, refused);

    const filed = filedInvoiceOf(v.db, again);
    const { number } = filedInvoiceOf(v.db, refused);
    expect(filed).toMatchObject({ total, corrects: [{ number }] });
    const vat = filed.breakdown.map(({ rate, base, vat: tax }) => ({ rate, base, tax }));

    const page = await listed();
    expect(page.rows.find(({ id }) => id === again)).toMatchObject({
      kind: filed.kind,
      total,
      vat,
      corrects: [number],
    });
    for (const amount of [total, vat[0]!.base, vat[0]!.tax!])
      expect(
        (await listed({ amount: decimalToCents(decimal(amount)), rate: 1000 })).rows.map(
          ({ id }) => id,
        ),
      ).toContain(again);

    const paper = await inTx(v, (tx) =>
      readTransactionReceipt(v.backend, tx, v.cfg, saleId(again)),
    );
    expect(paper).toMatchObject({ total, vatBreakdown: vat });
    const { invoiceNumber, oneLine: printed, rectificationAmount } = paper.corrects!;
    expect({ invoiceNumber, oneLine: printed !== undefined, rectificationAmount }).toEqual({
      invoiceNumber: number,
      oneLine: oneLine === true,
      rectificationAmount: total.startsWith("-") ? undefined : `-${back}`,
    });
    for (const corrected of [bill, replacement])
      if (corrected) await expectCorrectionsAddUp(v, corrected);
  },
);

it("prints a later give-back through the correction issued again, each dish once", async () => {
  const bill = await issue(false);
  await repeatRefused(v, await fileCorrectiveOf(v, bill, "10.00", sessionId));
  const later = await fileCorrectiveOf(v, bill, "2.00", sessionId);
  const paper = await inTx(v, (tx) => readTransactionReceipt(v.backend, tx, v.cfg, later));
  expect(paper.total).toBe("13.95");
  expect(paper.lines.map(({ descriptions }) => descriptions["en-GB"])).toEqual(["Soup", "Tart"]);
  await expectCorrectionsAddUp(v, bill);
});
