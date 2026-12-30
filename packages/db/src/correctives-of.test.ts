import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  advanceGivenUp,
  advanceUsedElsewhereSql,
  cameBackSql,
  closedReopeningSql,
  correctivesOf,
  documentCancelledBy,
  earliestOfRepeats,
  firstOfRepeatsSql,
  linkFromReceipt,
  movedOn,
  ownCorrectivesOf,
  refundCameBackAt,
  refundedByReplacedBoxSql,
} from "./correctives-of.js";
import { withTransaction } from "./tenancy.js";
import { triggerRaised } from "./constraint-target.js";
import { COVERAGE_REFUSAL } from "./trigger-refusals.js";
import { captureError } from "./testing/errors.js";
import { CORE_MIGRATIONS } from "./migrations.js";
import { billReopenings } from "./schema/bill-reopenings.js";
import { handoverActivations, handoverReturnBatches } from "./schema/handover/index.js";
import { refunds } from "./schema/refunds.js";
import { returnedRows } from "./schema/returned-rows.js";
import { returnedSaleBills } from "./schema/returned-sale-bills.js";
import { saleLines, saleSettlements, sales, tenders } from "./schema/sales.js";
import { invoiceSeries } from "./schema/series.js";
import {
  correctionReasonFor,
  seedCashSale,
  seedCompletedCashRefund,
  seedDevice,
  seedNode,
  seedPerson,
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

describe("linkFromReceipt", () => {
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
            ${linkFromReceipt(sql`ri.credit_sale_id`)} as fromReceipt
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
    return { sell, receipt, first, second, third };
  }

  it("names the document each credit cancelled, for a replacement its invoice, and says only the first link was made from the receipt", async () => {
    const bill = await movedTwice();

    const { rows } = await suite.db.execute<Record<"id" | "cancelled" | "fromReceipt", unknown>>(
      sql`select link.invoice_sale_id as id, ${documentCancelledBy(sql`link.credit_sale_id`)} as cancelled,
            ${linkFromReceipt(sql`link.credit_sale_id`)} as fromReceipt
          from sale_reissues link order by link.rowid`,
    );

    expect(rows).toEqual([
      { id: bill.first, cancelled: bill.receipt, fromReceipt: 1 },
      { id: bill.second, cancelled: bill.first, fromReceipt: 0 },
      { id: bill.third, cancelled: bill.second, fromReceipt: 0 },
    ]);
  });

  it("says every document but the last was moved on, and none of an unmoved, corrected bill", async () => {
    const bill = await movedTwice();
    const unmoved = await bill.sell(900, CUSTOMER);
    const cancel = { correctsSaleId: unmoved, correctionReason: "other" as const };
    await bill.sell(-900, { ...CUSTOMER, ...cancel });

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

describe("advanceGivenUp", () => {
  /** An advance, and a way to sell bills whose receipts take it off. */
  async function anAdvance() {
    const sell = await seller();
    const line = async (saleId: string, lineGross: number, of: string, corrects?: string) => {
      const [stored] = await suite.db
        .insert(saleLines)
        .values({
          saleId,
          lineNo: 1,
          name: "Payment on account",
          descriptions: { es: "Payment on account" },
          quantity: corrects ? -1000 : 1000,
          unitPrice: -909,
          vatRate: 1000,
          lineTotal: lineGross < 0 ? -909 : 909,
          lineGross,
          advanceRole: "deduction",
          deductsSaleId: of,
          correctsLineId: corrects ?? null,
        })
        .returning({ id: saleLines.id });
      return stored!.id;
    };
    const advance = await sell(1000);
    const nodeId = suite.db.get<{ id: string }>(sql`select node_id as id from sales limit 1`)!.id;
    const placed = async () =>
      (await seedWorkingOrder(suite.db, { deviceId: null, nodeId, status: "placed" })).id;
    const taking = (receipt: string, deduction: string) => ({
      receipt,
      /** A correction that stops taking it off. */
      reverse: async () =>
        void (await line(await sell(1000, { correctsSaleId: receipt }), 1000, advance, deduction)),
      /** A later correction that takes it off again. */
      again: async () =>
        void (await line(await sell(-1000, { correctsSaleId: receipt }), -1000, advance)),
      /** Made a full invoice, as here or as it comes back: neither the credit nor the invoice names a bill. */
      invoiced: async () => {
        const credit = await sell(-500, { creditsSaleId: receipt });
        const invoice = await sell(500, CUSTOMER);
        await line(credit, 1000, advance, deduction);
        const taken = await line(invoice, -1000, advance);
        await reissue(receipt, credit, invoice);
        return taking(invoice, taken);
      },
    });
    const bill = async (of = advance) => {
      const id = await placed();
      const receipt = await sell(500, { workingOrderId: id });
      const reopen = async () =>
        void (await suite.db.insert(billReopenings).values({
          workingOrderId: id,
          reopenedAt: "2026-11-01T12:00:00.000Z",
          reopenedByClose: true,
          statusBefore: "placed",
          reopenedVersionId: receipt,
        }));
      const givenUp = () =>
        withTransaction(suite.db, async (tx) => advanceGivenUp(tx, advance, id));
      return { id, ...taking(receipt, await line(receipt, -1000, of)), reopen, givenUp };
    };
    /** A receipt from another box, naming `workingOrderId` where this box holds its bill. */
    const cameBack = async (workingOrderId?: string) => {
      const saleId = await sell(500);
      const deduction = await line(saleId, -1000, advance);
      if (workingOrderId)
        await suite.db.insert(returnedSaleBills).values({ saleId, workingOrderId });
      return taking(saleId, deduction);
    };
    return { sell, advance, nodeId, placed, bill, cameBack };
  }

  /** A box taken over from; the answer records one batch of its records as back. */
  async function returning(sourceNodeId: string) {
    const operationId = randomUUID();
    await suite.db.insert(handoverActivations).values({
      operationId,
      scenario: "emergency",
      sourceNodeId,
      destinationNodeId: await seedNode(suite.db),
      evidence: {} as never,
      personId: await seedPerson(suite.db, { displayName: operationId }),
      activatedAt: "2026-11-01T12:00:00.000Z",
    });
    return async (inventory: string, batchIndex: number, batchCount: number) => {
      const batch = { operationId, inventory, batchIndex, batchCount, batchDigest: "0" };
      await suite.db.insert(handoverReturnBatches).values(batch);
    };
  }

  it("holds for a bill reopened, or that no longer takes it off, while another's receipt does", async () => {
    const { bill } = await anAdvance();
    const [mine, other] = [await bill(), await bill()];
    expect([await mine.givenUp(), await other.givenUp()]).toEqual([false, false]);
    await mine.reopen();
    expect([await mine.givenUp(), await other.givenUp()]).toEqual([true, false]);
    await other.reverse();
    expect([await mine.givenUp(), await other.givenUp()]).toEqual([false, true]);
  });

  it("is over once the bill is closed with it still taken off", async () => {
    const { bill } = await anAdvance();
    const mine = await bill();
    await bill();
    await mine.reopen();
    expect(await mine.givenUp()).toBe(true);
    await suite.db
      .update(billReopenings)
      .set({ closedAt: "2026-11-01T13:00:00.000Z", closedHow: "day_close" });
    expect(await mine.givenUp()).toBe(false);
  });

  it("does not hold for a bill with no receipt", async () => {
    const { bill, placed, advance } = await anAdvance();
    await bill();
    const unpaid = await placed();
    expect(await withTransaction(suite.db, async (tx) => advanceGivenUp(tx, advance, unpaid))).toBe(
      false,
    );
  });

  it("does not count a receipt taking another advance off", async () => {
    const { bill, sell } = await anAdvance();
    const mine = await bill();
    await bill(await sell(1000));
    await mine.reopen();
    expect(await mine.givenUp()).toBe(false);
  });

  it.each(["another bill held here", "a bill not held here"])(
    "counts a receipt that came back of %s, until it stops taking it off",
    async (whose) => {
      const { bill, placed, cameBack } = await anAdvance();
      const mine = await bill();
      await mine.reopen();
      const back = await cameBack(whose.startsWith("another") ? await placed() : undefined);
      expect(await mine.givenUp()).toBe(true);
      await back.reverse();
      expect(await mine.givenUp()).toBe(false);
    },
  );

  it("counts a receipt of a bill not held here that was made a full invoice, until that stops", async () => {
    const { bill, cameBack } = await anAdvance();
    const mine = await bill();
    await mine.reopen();
    const invoice = await (await cameBack()).invoiced();
    expect(await mine.givenUp()).toBe(true);
    await invoice.reverse();
    expect(await mine.givenUp()).toBe(false);
  });

  it("does not count another box's receipt of the same bill, nor the full invoice made from it", async () => {
    const { bill, cameBack } = await anAdvance();
    const mine = await bill();
    await mine.reopen();
    const theirs = await cameBack(mine.id);
    expect(await mine.givenUp()).toBe(false);
    await theirs.invoiced();
    expect(await mine.givenUp()).toBe(false);
  });

  it("counts no receipt, naming a bill or none, once the other box's receipt of this bill came back", async () => {
    const { bill, placed, cameBack } = await anAdvance();
    const mine = await bill();
    await mine.reopen();
    await cameBack();
    expect(await mine.givenUp()).toBe(true);
    const theirs = await cameBack(mine.id);
    await theirs.reverse();
    expect(await mine.givenUp()).toBe(false);
    await cameBack(await placed());
    expect(await mine.givenUp()).toBe(false);
  });

  it("counts a receipt naming no bill where only a correction of this bill, or another's receipt, came back", async () => {
    const { bill, placed, sell, cameBack } = await anAdvance();
    const mine = await bill();
    await mine.reopen();
    await cameBack();
    const saleId = await sell(-100, { correctsSaleId: mine.receipt });
    await suite.db.insert(returnedSaleBills).values({ saleId, workingOrderId: mine.id });
    await (await cameBack(await placed())).reverse();
    expect(await mine.givenUp()).toBe(true);
  });

  it("does not count a receipt of a bill this box charged too, until that is given back", async () => {
    const { bill, placed, sell, cameBack } = await anAdvance();
    const mine = await bill();
    await mine.reopen();
    const theirs = await placed();
    await cameBack(theirs);
    expect(await mine.givenUp()).toBe(true);
    const correctsSaleId = await sell(1500, { workingOrderId: theirs });
    await sell(-500, { correctsSaleId });
    expect(await mine.givenUp()).toBe(false);
    await sell(-1000, { correctsSaleId });
    expect(await mine.givenUp()).toBe(true);
  });

  it("counts no receipt of a box whose records are only partly back, until one return is whole", async () => {
    const { bill, cameBack, nodeId } = await anAdvance();
    const mine = await bill();
    await mine.reopen();
    await cameBack();
    const theirs = await returning(nodeId);
    await (
      await returning(await seedNode(suite.db))
    )("another box's", 0, 1);
    expect(await mine.givenUp()).toBe(true);
    await theirs("stopped", 0, 2);
    expect(await mine.givenUp()).toBe(false);
    await theirs("sent again", 0, 2);
    expect(await mine.givenUp()).toBe(false);
    await theirs("sent again", 1, 2);
    expect(await mine.givenUp()).toBe(true);
  });

  it("counts no receipt of a box replaced again while only part of its latest return is back", async () => {
    const { bill, cameBack, nodeId } = await anAdvance();
    const mine = await bill();
    await mine.reopen();
    await cameBack();
    await (
      await returning(nodeId)
    )("first", 0, 1);
    expect(await mine.givenUp()).toBe(true);
    const again = await returning(nodeId);
    await again("second", 0, 2);
    expect(await mine.givenUp()).toBe(false);
    await again("second", 1, 2);
    expect(await mine.givenUp()).toBe(true);
  });

  it("counts a receipt of a box whose records are all back, another box's only partly", async () => {
    const { bill, cameBack, nodeId } = await anAdvance();
    const mine = await bill();
    await mine.reopen();
    await cameBack();
    await (
      await returning(nodeId)
    )("whole", 0, 1);
    await (
      await returning(await seedNode(suite.db))
    )("stopped", 0, 2);
    expect(await mine.givenUp()).toBe(true);
  });

  it("does not count the bill's own full invoice", async () => {
    const { bill } = await anAdvance();
    const mine = await bill();
    await mine.reopen();
    await mine.invoiced();
    expect(await mine.givenUp()).toBe(false);
  });

  it("does not count a bill's own correction that took it off again", async () => {
    const { bill } = await anAdvance();
    const mine = await bill();
    await mine.reverse();
    await mine.again();
    await mine.reopen();
    expect(await mine.givenUp()).toBe(false);
  });

  it("looks the other receipts up by the advance they take off", async () => {
    const { advance } = await anAdvance();
    const plan = suite.db.all<{ detail: string }>(
      sql`explain query plan select ${advanceUsedElsewhereSql(sql`${advance}`, sql`${randomUUID()}`)}`,
    );
    const steps = plan.map(({ detail }) => detail);
    expect(steps).toContain(
      "SEARCH tl USING INDEX sale_lines_deducts_sale_idx (deducts_sale_id=?)",
    );
    expect(steps.filter((step) => step.startsWith("SCAN t"))).toEqual([]);
  });
});

describe("refundedByReplacedBoxSql", () => {
  async function twoBoxes() {
    await seedVenue(suite.db, { name: "Fixture Venue" });
    const { saleId, tenderId, nodeId: old } = await seedCashSale(suite.db);
    const spare = await seedNode(suite.db);
    const personId = await seedPerson(suite.db, { displayName: "Operator" });
    const refund = (nodeId: string, appliedAmount: number) =>
      seedCompletedCashRefund(suite.db, { saleId, tenderId, nodeId, personId, appliedAmount });
    const switched = (from: string, to: string, day: number) =>
      suite.db.run(sql`insert into handover_activations values (${randomUUID()}, 'controlled',
        ${from}, ${to}, '{}', ${personId}, ${`2026-11-0${day}T10:00:00.000Z`})`);
    const refunded = (day: number) => {
      const before = sql`${`2026-11-0${day}T12:00:00.000Z`}`;
      return suite.db.get<{ sum: number }>(
        sql`select ${refundedByReplacedBoxSql(sql`${saleId}`, before)} as sum`,
      )!.sum;
    };
    return { saleId, tenderId, personId, old, spare, refund, switched, refunded };
  }

  it("counts each refund once, of a box replaced by then and not switched back to by then", async () => {
    const { old, spare, refund, switched, refunded } = await twoBoxes();
    await refund(old, 400);
    await refund(spare, 50);
    expect(refunded(9)).toBe(0);
    switched(old, spare, 2);
    expect([refunded(1), refunded(2)]).toEqual([0, 400]);
    switched(spare, old, 3);
    expect(refunded(9)).toBe(50);
    switched(old, spare, 4);
    expect([refunded(3), refunded(4)]).toEqual([50, 400]);
  });

  it("leaves out a refund that failed or is still waiting", async () => {
    const { saleId, tenderId, personId, old, spare, refund, switched, refunded } = await twoBoxes();
    await refund(old, 400);
    switched(old, spare, 2);
    const other = { saleId, tenderId, nodeId: old, authorizedBy: personId, requestedBy: personId };
    const cash = { source: "operator_script", method: "cash", reason: "Goodwill" } as const;
    for (const [appliedAmount, outcome] of [
      [30, { state: "pending" }],
      [7, { state: "failed", failedAt: "2026-11-01T10:00:00.000Z" }],
    ] as const)
      await suite.db.insert(refunds).values({
        ...other,
        ...cash,
        ...outcome,
        appliedAmount,
        submissionId: randomUUID(),
        fingerprint: "cash refund",
      });
    expect(refunded(9)).toBe(400);
  });

  it("goes on counting a refund when that box is switched back to after the moment", async () => {
    const { old, spare, refund, switched, refunded } = await twoBoxes();
    await refund(old, 400);
    switched(old, spare, 2);
    switched(spare, old, 4);
    expect([refunded(3), refunded(4)]).toEqual([400, 0]);
  });

  it("counts a refund when another box than that one was switched to since", async () => {
    const { old, spare, refund, switched, refunded } = await twoBoxes();
    const third = await seedNode(suite.db);
    await refund(old, 400);
    switched(old, spare, 2);
    switched(spare, third, 3);
    expect(refunded(9)).toBe(400);
  });

  it("counts, by when they came back, only completed refunds this box was not copied with", async () => {
    const { saleId, tenderId, personId, old, spare, switched } = await twoBoxes();
    switched(old, spare, 2);
    const at = (day: number) => `2026-11-0${day}T10:00:00.000Z`;
    const refund = async (appliedAmount: number, day: number, backOn?: number, state = {}) => {
      const [made] = await suite.db
        .insert(refunds)
        .values({
          saleId,
          tenderId,
          nodeId: old,
          appliedAmount,
          submissionId: randomUUID(),
          authorizedBy: personId,
          requestedBy: personId,
          source: "operator_script",
          method: "cash",
          state: "completed",
          fingerprint: "refund",
          reason: "Goodwill",
          createdAt: at(day),
          completedAt: at(5),
          ...state,
        })
        .returning({ id: refunds.id });
      if (backOn)
        await suite.db.insert(returnedRows).values({ rowId: made!.id, returnedAt: at(backOn) });
    };
    const counted = sql`select ${refundedByReplacedBoxSql(sql`${saleId}`, refundCameBackAt)} as sum`;
    const failed = { state: "failed", completedAt: null, failedAt: at(5) };
    // Asked for before the switch, and completed only here.
    await refund(1, 1);
    await refund(20, 3, undefined, failed);
    await refund(300, 3, undefined, { state: "pending", completedAt: null });
    expect(suite.db.get(counted)).toEqual({ sum: 1 });
    // Made after the last copy, before the switch.
    await refund(4000, 1, 4);
    // Came back waiting, and completed here.
    await refund(50000, 3);
    expect(suite.db.get(counted)).toEqual({ sum: 54001 });

    const plan = suite.db.all<{ detail: string }>(sql`explain query plan ${counted}`);
    const steps = plan.map(({ detail }) => detail);
    expect(steps.filter((step) => /^SCAN r[rt]/.test(step))).toEqual([]);
  });
});
