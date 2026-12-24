import {
  invoiceSeries,
  nodes,
  saleLines,
  saleReissues,
  sales,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { expect, it } from "vitest";
import { readInvoiceTyping } from "./invoice-typing.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

type Sale = typeof sales.$inferSelect;
type NewSale = typeof sales.$inferInsert;
type NewLine = typeof saleLines.$inferInsert;

const customer = {
  counterpartyTaxId: "B12345674",
  counterpartyLegalName: "Acme SL",
  counterpartyCountryCode: "ES",
  counterpartyAddress: "Calle Mayor 1",
};

async function venue(tx: Transaction) {
  const [node] = await tx.insert(nodes).values({ name: "Backs out" }).returning();
  const [standard, full, corrective] = await tx
    .insert(invoiceSeries)
    .values([
      { nodeId: node!.id, code: "S", purpose: "standard" },
      { nodeId: node!.id, code: "F", purpose: "full" },
      { nodeId: node!.id, code: "SR", purpose: "corrective" },
    ])
    .returning();
  let number = 0;
  const insert = async (values: Partial<NewSale> & { total: number }): Promise<Sale> => {
    number += 1;
    const [sale] = await tx
      .insert(sales)
      .values({
        nodeId: node!.id,
        seriesId: standard!.id,
        invoiceNumber: number,
        source: "operator_script",
        issuedAt: "2026-03-20T20:58:00.000Z",
        issuedOffsetMinutes: 60,
        vatBreakdown: [],
        locale: "es-ES",
        invoiceLocales: ["es-ES"],
        fiscalBackend: "none",
        fiscalState: "not_applicable",
        ...values,
      })
      .returning();
    return sale!;
  };
  const line = (saleId: string, lineNo: number, gross: number, extra: Partial<NewLine> = {}) => ({
    saleId,
    lineNo,
    name: "Burger",
    descriptions: { "es-ES": "Burger" },
    quantity: 1000,
    unitPrice: gross,
    vatRate: 1000,
    lineTotal: gross,
    lineGross: gross,
    ...extra,
  });
  /** An advance's own ticket of `gross` cents. */
  const advance = async (gross: number): Promise<Sale> => {
    const sale = await insert({ total: gross });
    await tx
      .insert(saleLines)
      .values(line(sale.id, 1, gross, { advanceRole: "payment_on_account" as const }));
    return sale;
  };
  /** `advanceTicket` made a full invoice. */
  const reissue = async (advanceTicket: Sale): Promise<Sale> => {
    const cancelled = await insert({
      total: -advanceTicket.total,
      creditsSaleId: advanceTicket.id,
    });
    const invoice = await insert({ total: advanceTicket.total, ...customer, seriesId: full!.id });
    await tx.insert(saleReissues).values({
      originalSaleId: advanceTicket.id,
      creditSaleId: cancelled.id,
      invoiceSaleId: invoice.id,
    });
    return invoice;
  };
  /** The ticket of a €71.50 meal taking each of `advances` off. */
  const ticket = async (advances: readonly Sale[]) => {
    const taken = advances.reduce((sum, sale) => sum + sale.total, 0);
    const sale = await insert({ total: 7150 - taken });
    const [meal, ...deductions] = await tx
      .insert(saleLines)
      .values([
        line(sale.id, 1, 7150),
        ...advances.map((paid, i) =>
          line(sale.id, i + 2, -paid.total, {
            name: "Payment on account",
            advanceRole: "deduction" as const,
            deductsSaleId: paid.id,
          }),
        ),
      ])
      .returning();
    return { sale, meal: meal!, deductions };
  };
  /** A restatement of `target` taking `off` cents off its meal and, when `backOut`, reversing each
   * deduction line whole. */
  const restate = async (
    target: Awaited<ReturnType<typeof ticket>>,
    off: number,
    backOut: boolean,
    retained?: { advance: Sale; amount: number },
  ): Promise<Sale> => {
    const reversed = backOut ? target.deductions : [];
    const back = reversed.reduce((sum, row) => sum - row.lineGross!, 0);
    const restated = target.sale.total - off + back - (retained?.amount ?? 0);
    const sale = await insert({
      total: restated - target.sale.total,
      seriesId: corrective!.id,
      correctsSaleId: target.sale.id,
      correctionReason: "other",
      restatesSaleId: target.sale.id,
      restatedTotal: restated,
      restatedVatBreakdown: [],
    });
    await tx.insert(saleLines).values([
      line(sale.id, 1, -off, { correctsLineId: target.meal.id }),
      ...reversed.map((row, i) =>
        line(sale.id, i + 2, -row.lineGross!, {
          name: row.name,
          advanceRole: "deduction" as const,
          deductsSaleId: row.deductsSaleId,
          correctsLineId: row.id,
        }),
      ),
      ...(retained
        ? [
            line(sale.id, reversed.length + 2, -retained.amount, {
              name: "Payment on account",
              advanceRole: "deduction" as const,
              deductsSaleId: retained.advance.id,
            }),
          ]
        : []),
    ]);
    return sale;
  };
  return { advance, reissue, ticket, restate };
}

const backsOutOf = async (tx: Transaction, sale: Sale) =>
  (await readInvoiceTyping(tx, sale)).corrects?.backsOut;

it("parts a restatement issued again as the first one was, naming the first", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { advance, ticket, restate } = await venue(tx);
    const first = await restate(await ticket([await advance(2200)]), 5500, true);
    const [again] = await tx
      .insert(sales)
      .values({
        ...first,
        id: undefined,
        invoiceNumber: 900,
        total: 0,
        restatesSaleId: first.id,
        repeatsSaleId: first.id,
      })
      .returning();
    const { corrects } = await readInvoiceTyping(tx, again!);
    expect(corrects).toMatchObject({
      invoiceNumber: `SR/${first.invoiceNumber}`,
      rectificationAmount: "-33.00",
      backsOut: await backsOutOf(tx, first),
    });
    expect(corrects!.backsOut).toBeDefined();
  });
});

it("parts a restatement backing one advance out into the reduction and that advance", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { advance, ticket, restate } = await venue(tx);
    const paid = await advance(2200);
    const restatement = await restate(await ticket([paid]), 5500, true);
    expect(restatement.total).toBe(-3300);
    expect(await backsOutOf(tx, restatement)).toEqual({
      reduction: "-55.00",
      advances: [{ invoiceNumber: `S/${paid.invoiceNumber}`, amount: "22.00" }],
    });
  });
});

it("names two advances backed out in the order the ticket took them off", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { advance, ticket, restate } = await venue(tx);
    const first = await advance(700);
    const later = await advance(1500);
    // The ticket takes the later advance off first.
    const restatement = await restate(await ticket([later, first]), 5500, true);
    expect(await backsOutOf(tx, restatement)).toEqual({
      reduction: "-55.00",
      advances: [
        { invoiceNumber: `S/${later.invoiceNumber}`, amount: "15.00" },
        { invoiceNumber: `S/${first.invoiceNumber}`, amount: "7.00" },
      ],
    });
  });
});

it("names an advance made a full invoice by its full invoice", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { advance, reissue, ticket, restate } = await venue(tx);
    const paid = await advance(2200);
    const invoice = await reissue(paid);
    const restatement = await restate(await ticket([paid]), 5500, true);
    expect(await backsOutOf(tx, restatement)).toEqual({
      reduction: "-55.00",
      advances: [{ invoiceNumber: `F/${invoice.invoiceNumber}`, amount: "22.00" }],
    });
  });
});

it("parts nothing on a restatement that reverses no deduction line", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { advance, ticket, restate } = await venue(tx);
    const restatement = await restate(await ticket([await advance(2200)]), 1000, false);
    const corrects = (await readInvoiceTyping(tx, restatement)).corrects;
    expect(corrects).toMatchObject({ inFull: true, rectificationAmount: "-10.00" });
    expect(corrects).not.toHaveProperty("backsOut");
  });
});

it("omits the breakdown when one advance is removed and another is reduced", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { advance, ticket, restate } = await venue(tx);
    const partial = await advance(2000);
    const original = await ticket([partial, await advance(500)]);
    const correction = await restate(original, 900, true, { advance: partial, amount: 1600 });
    expect(correction.total).toBe(0);
    expect(await backsOutOf(tx, correction)).toBeUndefined();
  });
});
