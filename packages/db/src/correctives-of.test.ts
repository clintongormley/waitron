import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  cameBackSql,
  closedReopeningSql,
  correctivesOf,
  documentCancelledBy,
  earliestOfRepeats,
  firstOfRepeatsSql,
  linkFromReceipt,
  movedOn,
  originalIsReceipt,
  ownCorrectivesOf,
} from "./correctives-of.js";
import { triggerRaised } from "./constraint-target.js";
import { COVERAGE_REFUSAL } from "./trigger-refusals.js";
import { captureError } from "./testing/errors.js";
import { CORE_MIGRATIONS } from "./migrations.js";
import { billReopenings } from "./schema/bill-reopenings.js";
import { returnedSaleBills } from "./schema/returned-sale-bills.js";
import { saleLines, saleSettlements, sales, tenders } from "./schema/sales.js";
import { invoiceSeries } from "./schema/series.js";
import {
  correctionReasonFor,
  seedDevice,
  seedNode,
  seedVenue,
  seedWorkingOrder,
} from "./testing/seed.js";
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
      correctionReason?: "article_80" | "other";
      creditsSaleId?: string;
      repeatsSaleId?: string;
      issuedAt?: string;
      issuedOffsetMinutes?: number;
      counterpartyTaxId?: string;
      counterpartyLegalName?: string;
      counterpartyCountryCode?: string;
      workingOrderId?: string;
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

const OTHER_CUSTOMER = {
  counterpartyTaxId: "B88888888",
  counterpartyLegalName: "Beta Foods SL",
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

describe("correctivesOf — a full invoice moved to another customer", () => {
  /** A paid full invoice of 36.30 €, credited to zero (R4 "I") naming its customer and reissued to another. */
  async function movedInvoice() {
    const sell = await seller();
    const original = await sell(3630, CUSTOMER);
    const credit = await sell(-3630, {
      ...CUSTOMER,
      correctsSaleId: original,
      correctionReason: "other",
    });
    const invoice = await sell(3630, OTHER_CUSTOMER);
    await reissue(original, credit, invoice);
    return { sell, original, credit, invoice };
  }

  async function owed(saleId: string): Promise<number> {
    const result = await suite.db.execute<{ owed: number }>(
      sql`select s.total + coalesce((select sum(c.total) from sales c
            where ${correctivesOf(sql`c`, sql`s.id`)}), 0) as owed
          from sales s where s.id = ${saleId}`,
    );
    return result.rows[0]!.owed;
  }

  async function settle(saleId: string, tendered: number): Promise<void> {
    await suite.db
      .insert(tenders)
      .values({ saleId, method: "card", amount: tendered, settledAt: "2026-11-01T12:00:00.000Z" });
    await suite.db
      .insert(saleSettlements)
      .values({ saleId, settledAt: "2026-11-01T12:00:00.000Z" });
  }

  it("leaves the credit out, so the original still owes 36.30 €", async () => {
    const { original } = await movedInvoice();

    expect(await correctives(original)).toEqual([]);
    expect(await owed(original)).toBe(3630);
  });

  it("counts a later R1 of −5 € on the new invoice against the original: 31.30 €", async () => {
    const { sell, original, invoice } = await movedInvoice();
    const r1 = await sell(-500, { ...OTHER_CUSTOMER, correctsSaleId: invoice });

    expect(await correctives(original)).toEqual([r1]);
    expect(await owed(original)).toBe(3130);
  });

  it("leaves out a credit of the original's replacement, so the original still owes 36.30 €", async () => {
    const sell = await seller();
    const original = await sell(3630, CUSTOMER);
    const replacement = await sell(3630, {
      ...CUSTOMER,
      correctsSaleId: original,
      replacesOriginal: true,
    });
    const credit = await sell(-3630, {
      ...CUSTOMER,
      correctsSaleId: replacement,
      correctionReason: "other",
    });
    const invoice = await sell(3630, OTHER_CUSTOMER);
    await reissue(original, credit, invoice);

    expect(await correctives(original)).toEqual([]);
    expect(await owed(original)).toBe(3630);
  });

  it('still counts an R4 "I" credit that no link names', async () => {
    const sell = await seller();
    const original = await sell(3630, CUSTOMER);
    const credit = await sell(-3630, {
      ...CUSTOMER,
      correctsSaleId: original,
      correctionReason: "other",
    });

    expect(await correctives(original)).toEqual([credit]);
    expect(await owed(original)).toBe(0);
  });

  it("agrees with the coverage trigger: 36.30 € of tenders settles the moved invoice", async () => {
    const { original } = await movedInvoice();
    await settle(original, 3630);
  });

  it("agrees with the coverage trigger: after the R1, 31.30 € settles", async () => {
    const { sell, original, invoice } = await movedInvoice();
    await sell(-500, { ...OTHER_CUSTOMER, correctsSaleId: invoice });
    await settle(original, 3130);
  });

  it("agrees with the coverage trigger: after the R1, 36.30 € does not settle", async () => {
    const { sell, original, invoice } = await movedInvoice();
    await sell(-500, { ...OTHER_CUSTOMER, correctsSaleId: invoice });
    const refused = await captureError(() => settle(original, 3630));
    expect(triggerRaised(refused, COVERAGE_REFUSAL)).toBe(true);
  });

  it('agrees with the coverage trigger on an unlinked R4 "I": 31.30 € settles after −5 €', async () => {
    const sell = await seller();
    const original = await sell(3630, CUSTOMER);
    await sell(-500, { ...CUSTOMER, correctsSaleId: original, correctionReason: "other" });
    await settle(original, 3130);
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

describe("originalIsReceipt", () => {
  it("holds for a receipt made a full invoice, never for a full invoice moved to another customer", async () => {
    const sell = await seller();
    const receipt = await sell(900);
    const receiptCredit = await sell(-900, { creditsSaleId: receipt });
    const fromReceipt = await sell(900, CUSTOMER);
    await reissue(receipt, receiptCredit, fromReceipt);
    const original = await sell(3630, CUSTOMER);
    const credit = await sell(-3630, {
      ...CUSTOMER,
      correctsSaleId: original,
      correctionReason: "other",
    });
    const moved = await sell(3630, OTHER_CUSTOMER);
    await reissue(original, credit, moved);

    const result = await suite.db.execute<{ id: string; fromReceipt: number }>(
      sql`select ri.invoice_sale_id as id,
            ${originalIsReceipt(sql`ri.original_sale_id`)} as fromReceipt
          from sale_reissues ri`,
    );

    expect(Object.fromEntries(result.rows.map((row) => [row.id, row.fromReceipt]))).toEqual({
      [fromReceipt]: 1,
      [moved]: 0,
    });
  });
});

describe("a receipt made a full invoice, replaced, and moved to another customer twice", () => {
  async function movedTwice() {
    const sell = await seller();
    const cancel = (correctsSaleId: string, customer: typeof CUSTOMER) =>
      sell(-900, { ...customer, correctsSaleId, correctionReason: "other" });
    const receipt = await sell(900);
    const receiptCredit = await sell(-900, { creditsSaleId: receipt });
    const first = await sell(900, CUSTOMER);
    await reissue(receipt, receiptCredit, first);
    const replacement = await sell(900, {
      ...CUSTOMER,
      correctsSaleId: first,
      replacesOriginal: true,
    });
    const firstCredit = await cancel(replacement, CUSTOMER);
    const second = await sell(900, OTHER_CUSTOMER);
    await reissue(receipt, firstCredit, second);
    const secondCredit = await cancel(second, OTHER_CUSTOMER);
    const third = await sell(900, CUSTOMER);
    await reissue(receipt, secondCredit, third);
    const credits = { receiptCredit, firstCredit, secondCredit };
    return { sell, receipt, first, second, third, ...credits };
  }

  it("names the document each credit cancelled, the invoice where the credit names its replacement", async () => {
    const bill = await movedTwice();

    const { rows } = await suite.db.execute<{ id: string; cancelled: string }>(
      sql`select k.id, ${documentCancelledBy(sql`k.id`)} as cancelled
          from sales k join sale_reissues link on link.credit_sale_id = k.id`,
    );

    expect(Object.fromEntries(rows.map((row) => [row.id, row.cancelled]))).toEqual({
      [bill.receiptCredit]: bill.receipt,
      [bill.firstCredit]: bill.first,
      [bill.secondCredit]: bill.second,
    });
  });

  it("says only the first link was made from the receipt", async () => {
    const bill = await movedTwice();

    const { rows } = await suite.db.execute<{ id: string; fromReceipt: number }>(
      sql`select link.invoice_sale_id as id, ${linkFromReceipt(sql`link.credit_sale_id`)} as fromReceipt
          from sale_reissues link`,
    );

    expect(Object.fromEntries(rows.map((row) => [row.id, row.fromReceipt]))).toEqual({
      [bill.first]: 1,
      [bill.second]: 0,
      [bill.third]: 0,
    });
  });

  it("says every document but the last was moved on, and none of an unmoved, corrected bill", async () => {
    const bill = await movedTwice();
    const unmoved = await bill.sell(900, CUSTOMER);
    await bill.sell(-900, {
      ...CUSTOMER,
      correctsSaleId: unmoved,
      correctionReason: "other",
    });

    const { rows } = await suite.db.execute<{ id: string; moved: number }>(
      sql`select s.id, ${movedOn(sql`s.id`)} as moved from sales s
          where s.corrects_sale_id is null and s.credits_sale_id is null`,
    );

    expect(Object.fromEntries(rows.map((row) => [row.id, row.moved]))).toEqual({
      [bill.receipt]: 1,
      [bill.first]: 1,
      [bill.second]: 1,
      [bill.third]: 0,
      [unmoved]: 0,
    });
  });

  it("counts a give-back on each invoice against the receipt, and none of the credits", async () => {
    const bill = await movedTwice();
    const middle = await bill.sell(-200, { ...OTHER_CUSTOMER, correctsSaleId: bill.second });
    const last = await bill.sell(-300, { ...CUSTOMER, correctsSaleId: bill.third });

    expect(await correctives(bill.receipt)).toEqual([middle, last]);
  });
});

describe("a correction's line of repeats", () => {
  it("answers its earliest sale by local time, and the first one, which carries the change", async () => {
    const sell = await seller();
    const bill = await sell(900);
    const correct = (total: number, issuedAt: string, offset: number, repeatsSaleId?: string) =>
      sell(total, {
        correctsSaleId: bill,
        issuedAt: `2026-03-${issuedAt}:00.000Z`,
        issuedOffsetMinutes: offset,
        repeatsSaleId,
      });
    const refused = await correct(-200, "31T23:10", 120);
    const kept = await correct(-100, "31T23:15", 0);
    const again = await correct(0, "31T23:20", 0, refused);
    const last = await correct(0, "31T23:30", 60, again);

    const { rows } = await suite.db.execute<{ id: string; earliest: string; first: string }>(
      sql`select s.id, ${earliestOfRepeats(sql`s.id`)} as earliest,
        ${firstOfRepeatsSql(sql`s.id`)} as first from sales s`,
    );

    expect(Object.fromEntries(rows.map((row) => [row.id, [row.earliest, row.first]]))).toEqual({
      [bill]: [bill, bill],
      [refused]: [again, refused],
      [kept]: [kept, kept],
      [again]: [again, refused],
      [last]: [last, refused],
    });
  });
});

it("came back when it has no lines or its return named its bill, and is only a copy otherwise", async () => {
  const sell = await seller();
  const at = "2026-11-17T09:00:00.000Z";
  const bill = { status: "settled", settledAt: at } as const;
  const { id: workingOrderId } = await seedWorkingOrder(suite.db, bill);
  const receipt = await sell(3700, { workingOrderId });
  const correct = { correctsSaleId: receipt };
  const copied = await sell(-1200, correct);
  const correctiveSaleId = await sell(-1200, correct);
  const saleId = await sell(-1200, correct);
  await sell(-1200, correct);
  const dish = { name: "Salad", descriptions: { en: "Salad" }, unitPrice: 1200, vatRate: 0 };
  const line = { ...dish, lineNo: 1, quantity: -1000, lineTotal: -1200 };
  const listed = [copied, correctiveSaleId, saleId].map((id) => ({ ...line, saleId: id }));
  await suite.db.insert(saleLines).values(listed);
  await suite.db.insert(returnedSaleBills).values({ saleId, workingOrderId });
  await suite.db.insert(billReopenings).values({
    ...{ workingOrderId, reopenedVersionId: receipt, reopenedAt: at, reopenedByClose: true },
    ...{ statusBefore: "settled", settledAtBefore: at },
  });
  await suite.db
    .update(billReopenings)
    .set({ closedAt: at, closedHow: "day_close", correctiveSaleId });

  expect(
    suite.db.all(sql`select ${cameBackSql(sql`c`)} as back, ${closedReopeningSql(sql`c`)} as closed
      from sales c where c.corrects_sale_id is not null order by c.rowid`),
  ).toEqual([
    { back: 0, closed: 0 },
    { back: 0, closed: 1 },
    { back: 1, closed: 1 },
    { back: 1, closed: 1 },
  ]);
});
