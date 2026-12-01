import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { correctivesOf, ownCorrectivesOf } from "./correctives-of.js";
import { CORE_MIGRATIONS } from "./migrations.js";
import { sales } from "./schema/sales.js";
import { invoiceSeries } from "./schema/series.js";
import { correctionReasonFor, seedDevice, seedNode, seedVenue } from "./testing/seed.js";
import { useVenueDb } from "./testing/venue-db.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

async function seller() {
  await seedVenue(suite.db, { name: "Fixture Venue" });
  const nodeId = await seedNode(suite.db);
  const [series] = await suite.db
    .insert(invoiceSeries)
    .values({ nodeId, code: "A", purpose: "standard" })
    .returning({ id: invoiceSeries.id });
  const { deviceId } = await seedDevice(suite.db);
  let next = 0;
  return async (
    total: number,
    correction: {
      correctsSaleId?: string;
      replacesOriginal?: boolean;
      creditsSaleId?: string;
      counterpartyTaxId?: string;
      counterpartyLegalName?: string;
      counterpartyCountryCode?: string;
    } = {},
  ): Promise<string> => {
    next += 1;
    const [row] = await suite.db
      .insert(sales)
      .values({
        source: "device",
        deviceId,
        nodeId,
        seriesId: series!.id,
        invoiceNumber: next,
        issuedAt: "2026-11-01T12:00:00.000Z",
        issuedOffsetMinutes: 60,
        total,
        vatBreakdown: [],
        locale: "es",
        invoiceLocales: ["es"],
        fiscalBackend: "fake",
        fiscalState: "recorded",
        correctionReason: correctionReasonFor(correction),
        ...correction,
      })
      .returning({ id: sales.id });
    return row!.id;
  };
}

const CUSTOMER = {
  counterpartyTaxId: "B99999999",
  counterpartyLegalName: "Acme Corp SL",
  counterpartyCountryCode: "ES",
};

async function reissue(receipt: string, credit: string, invoice: string): Promise<void> {
  await suite.db.run(
    sql`insert into sale_reissues (id, original_sale_id, credit_sale_id, invoice_sale_id, created_at)
          values (${randomUUID()}, ${receipt}, ${credit}, ${invoice}, '2026-11-02T12:00:00.000Z')`,
  );
}

async function correctives(saleId: string, of = correctivesOf): Promise<string[]> {
  const result = await suite.db.execute<{ id: string }>(
    sql`select k.id from sales k where ${of(sql`k`, sql`${saleId}`)} order by k.invoice_number`,
  );
  return result.rows.map((row) => row.id);
}

describe("correctivesOf", () => {
  it("lists a sale's own correctives and its replacement's, leaving the replacement out", async () => {
    const sell = await seller();
    const original = await sell(1210);
    const refund = await sell(-110, { correctsSaleId: original });
    const replacement = await sell(1210, { correctsSaleId: original, replacesOriginal: true });
    const refundOfReplacement = await sell(-330, { correctsSaleId: replacement });
    const other = await sell(500);
    await sell(-100, { correctsSaleId: other });

    expect(await correctives(original)).toEqual([refund, refundOfReplacement]);
  });

  it("reads the caller's sale even when the caller's alias is one a helper might use", async () => {
    const sell = await seller();
    const original = await sell(1210);
    const replacement = await sell(1210, { correctsSaleId: original, replacesOriginal: true });
    await sell(-300, { correctsSaleId: replacement });

    const owed = await suite.db.execute<{ owed: number }>(
      sql`select coalesce((select sum(c.total) from sales c
            where ${correctivesOf(sql`c`, sql`r.id`)}), 0) as owed
          from sales r where r.id = ${original}`,
    );
    const owedK = await suite.db.execute<{ owed: number }>(
      sql`select coalesce((select sum(c.total) from sales c
            where ${correctivesOf(sql`c`, sql`k.id`)}), 0) as owed
          from sales k where k.id = ${original}`,
    );

    expect([owed.rows[0]!.owed, owedK.rows[0]!.owed]).toEqual([-300, -300]);
  });

  it("lists every corrective of a sale with no replacement", async () => {
    const sell = await seller();
    const original = await sell(1210);
    const first = await sell(-110, { correctsSaleId: original });
    const second = await sell(220, { correctsSaleId: original });

    expect(await correctives(original)).toEqual([first, second]);
  });

  it("counts a correction of a reissued receipt's full invoice, but neither the credit nor the full invoice", async () => {
    const sell = await seller();
    const receipt = await sell(900);
    const credit = await sell(-900, { creditsSaleId: receipt });
    const invoice = await sell(900, CUSTOMER);
    await reissue(receipt, credit, invoice);
    const refundOfInvoice = await sell(-300, { correctsSaleId: invoice });

    expect(await correctives(receipt)).toEqual([refundOfInvoice]);
  });

  it("counts the replacement's correction and the full invoice's when a replaced receipt is reissued", async () => {
    const sell = await seller();
    const receipt = await sell(900);
    const replacement = await sell(900, { correctsSaleId: receipt, replacesOriginal: true });
    const refundOfReplacement = await sell(-300, { correctsSaleId: replacement });
    const credit = await sell(-600, { creditsSaleId: receipt });
    const invoice = await sell(600, CUSTOMER);
    await reissue(receipt, credit, invoice);
    const refundOfInvoice = await sell(-300, { correctsSaleId: invoice });

    expect(await correctives(receipt)).toEqual([refundOfReplacement, refundOfInvoice]);
  });

  it("leaves the full invoice's replacement out and counts that replacement's correction", async () => {
    const sell = await seller();
    const receipt = await sell(900);
    const credit = await sell(-900, { creditsSaleId: receipt });
    const invoice = await sell(900, CUSTOMER);
    await reissue(receipt, credit, invoice);
    const invoiceReplacement = await sell(900, {
      correctsSaleId: invoice,
      replacesOriginal: true,
    });
    const refundOfInvoiceReplacement = await sell(-300, { correctsSaleId: invoiceReplacement });

    expect(await correctives(receipt)).toEqual([refundOfInvoiceReplacement]);
  });
});

describe("ownCorrectivesOf", () => {
  it("lists a reissued receipt's own correctives and its replacement's, but none of its full invoice's", async () => {
    const sell = await seller();
    const receipt = await sell(1200);
    const refund = await sell(-100, { correctsSaleId: receipt });
    const replacement = await sell(1100, { correctsSaleId: receipt, replacesOriginal: true });
    const refundOfReplacement = await sell(-200, { correctsSaleId: replacement });
    const credit = await sell(-900, { creditsSaleId: receipt });
    const invoice = await sell(900, CUSTOMER);
    await reissue(receipt, credit, invoice);
    await sell(-300, { correctsSaleId: invoice });
    const invoiceReplacement = await sell(600, { correctsSaleId: invoice, replacesOriginal: true });
    await sell(-100, { correctsSaleId: invoiceReplacement });

    expect(await correctives(receipt, ownCorrectivesOf)).toEqual([refund, refundOfReplacement]);
  });
});
