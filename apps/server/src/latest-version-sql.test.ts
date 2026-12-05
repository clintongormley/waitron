import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { latestVersionOf, replacementOrSelf } from "@waitron/core";
import { sales, taxpayer } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { loginWithPin } from "@waitron/identity";
import { refusedByAeat } from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { saleId as brandSaleId } from "@waitron/shared";
import { inTx, provisionBillVenue, type BillVenue } from "./testing/bill-venue.js";
import { correctCustomer, replaceRefused } from "./testing/customer-fix.js";
import { seedFullInvoiceCorrectionByDifferences } from "./testing/invoice-correction.js";
import { CUSTOMER_TAX_ID, fullInvoice } from "./testing/full-invoice-give-back.js";
import { latestVersionIdSql } from "./latest-version-sql.js";
import "./errors.js";

let venue: BillVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    await inTx(venue, (tx) =>
      tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" }),
    );
  },
});

const renamed = (legalName: string) =>
  ({ taxId: CUSTOMER_TAX_ID, legalName, countryCode: "ES" }) as const;

/** For each of `saleIds`: what `latestVersionIdSql` answers, and what core's
 * `latestVersionOf(replacementOrSelf(...))` answers. */
async function answers(saleIds: string[]) {
  return inTx(venue, async (tx) => {
    const found = new Map<string, { sql: string; core: string }>();
    for (const id of saleIds) {
      const [row] = await tx
        .select({ latest: sql<string>`${latestVersionIdSql(sql`s.id`)}` })
        .from(sql`${sales} s`)
        .where(sql`s.id = ${id}`);
      const core = await latestVersionOf(tx, await replacementOrSelf(tx, brandSaleId(id)));
      found.set(id, { sql: row!.latest, core });
    }
    return found;
  });
}

describe("latestVersionIdSql beside core's replacementOrSelf and latestVersionOf", () => {
  it("agrees on an uncorrected invoice", async () => {
    const { saleId } = await fullInvoice(venue, { cash: "37.00" });
    expect((await answers([saleId])).get(saleId)).toEqual({ sql: saleId, core: saleId });
  });

  it("agrees on an invoice and its newest restatement; asked about an earlier restatement, it answers that restatement where core follows to the newest", async () => {
    const { saleId } = await fullInvoice(venue, { cash: "37.00" });
    const first = await correctCustomer(venue, saleId, renamed("Quayside SL"), "4 Quay Street");
    const second = await correctCustomer(venue, saleId, renamed("Pier SL"), "6 Pier Road");

    const found = await answers([saleId, first, second]);

    expect(found.get(saleId)).toEqual({ sql: second, core: second });
    expect(found.get(second)).toEqual({ sql: second, core: second });
    expect(found.get(first)).toEqual({ sql: first, core: second });
  });

  it("agrees on a replaced invoice, its replacement and the replacement's newest restatement; an earlier restatement differs as above", async () => {
    const { saleId } = await fullInvoice(venue, { cash: "37.00" });
    const replacement = await replaceRefused(venue, saleId);
    expect((await answers([saleId, replacement])).get(saleId)).toEqual({
      sql: replacement,
      core: replacement,
    });

    const first = await correctCustomer(venue, saleId, renamed("Quayside SL"), "4 Quay Street");
    const second = await correctCustomer(venue, saleId, renamed("Pier SL"), "6 Pier Road");

    const found = await answers([saleId, replacement, first, second]);

    expect(found.get(saleId)).toEqual({ sql: second, core: second });
    expect(found.get(replacement)).toEqual({ sql: second, core: second });
    expect(found.get(second)).toEqual({ sql: second, core: second });
    expect(found.get(first)).toEqual({ sql: first, core: second });
  });

  it("agrees on an invoice whose restatement AEAT refused, and on that restatement", async () => {
    const { saleId } = await fullInvoice(venue, { cash: "37.00" });
    const fix = await correctCustomer(venue, saleId, renamed("Quayside SL"), "4 Quay Street");
    await refusedByAeat(venue.db, fix, "1105");

    const found = await answers([saleId, fix]);

    expect(found.get(saleId)).toEqual({ sql: fix, core: fix });
    expect(found.get(fix)).toEqual({ sql: fix, core: fix });
  });

  it("agrees on an invoice with a correction by differences, and on that correction", async () => {
    const { saleId } = await fullInvoice(venue, { cash: "37.00" });
    const session = await inTx(venue, (tx) =>
      loginWithPin(tx, { deviceId: venue.deviceId, personId: venue.adminId, pin: "1234" }),
    );
    await seedFullInvoiceCorrectionByDifferences(
      { ...venue, operator: { personId: venue.adminId, sessionId: session.id } },
      brandSaleId(saleId),
      "5.00",
    );
    const [{ id: correction, ...filed }] = await inTx(venue, (tx) =>
      tx
        .select({ id: sales.id, restatesSaleId: sales.restatesSaleId })
        .from(sales)
        .where(sql`${sales.correctsSaleId} = ${saleId}`),
    );
    expect(filed).toEqual({ restatesSaleId: null });

    const found = await answers([saleId, correction]);

    expect(found.get(saleId)).toEqual({ sql: saleId, core: saleId });
    expect(found.get(correction)).toEqual({ sql: correction, core: correction });
  });
});
