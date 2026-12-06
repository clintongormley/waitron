import {
  invoiceSeries,
  nodes,
  saleReissues,
  sales,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import type { FiledReceipt, FiscalBackend } from "@waitron/fiscal";
import { FakeFiscalBackend } from "@waitron/fiscal/src/testing/fake-backend.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { saleId } from "@waitron/shared";
import { eq, inArray } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { expect, it, vi } from "vitest";
import { invoiceTypeSql, printsAsFullInvoice, readInvoiceTyping } from "./invoice-typing.js";
import { readReceiptIssuer } from "./receipt-issuer.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const filed = {
  verificationUrl: "https://fiscal-receipt.example/sale",
  vatBreakdown: [],
  issuer: { legalName: "Saved Venue", taxId: "B12345674" },
} satisfies FiledReceipt;
const evidence = {
  taxpayerId: "B12345674",
  environment: "preproduction",
  series: "F",
  invoiceNumber: "F/3",
  issuedDate: "2026-10-17",
  recordEvidence: "stored record evidence",
};
const customer = {
  counterpartyTaxId: "AB123456",
  counterpartyLegalName: "Saved Customer",
  counterpartyCountryCode: "FR",
  counterpartyIdentifierType: "passport",
  counterpartyIdentifierCountryCode: "GB",
  counterpartyAddress: "2 Main Street",
};

function backend(receipt: FiledReceipt | undefined): FiscalBackend {
  const fake = new FakeFiscalBackend(suite.db);
  vi.spyOn(fake, "filedReceiptFor").mockResolvedValue(receipt);
  return fake;
}

async function insertSales(tx: Transaction) {
  const [node] = await tx.insert(nodes).values({ name: "Receipt issuer" }).returning();
  const [full, standard, corrective] = await tx
    .insert(invoiceSeries)
    .values([
      { nodeId: node!.id, code: "F", purpose: "full" },
      { nodeId: node!.id, code: "T", purpose: "standard" },
      { nodeId: node!.id, code: "R", purpose: "corrective" },
    ])
    .returning();
  const header = {
    nodeId: node!.id,
    source: "operator_script" as const,
    issuedAt: "2026-10-16T23:30:00.000Z",
    issuedOffsetMinutes: 120,
    total: 1000,
    vatBreakdown: [],
    locale: "en",
    invoiceLocales: ["en"],
    fiscalBackend: "none",
    fiscalState: "not_applicable" as const,
  };
  const [invoice, ticket] = await tx
    .insert(sales)
    .values([
      {
        ...header,
        ...customer,
        seriesId: full!.id,
        invoiceNumber: 3,
        supplyDay: "2026-10-16",
        taxpayerDomicile: "8 Registered Street",
      },
      { ...header, seriesId: standard!.id, invoiceNumber: 4, supplyDay: "2026-10-17" },
    ])
    .returning();
  const correctiveHeader = {
    ...header,
    issuedAt: "2026-10-18T09:00:00.000Z",
    issuedOffsetMinutes: 60,
  };
  const [replacement, refund] = await tx
    .insert(sales)
    .values([
      {
        ...correctiveHeader,
        ...customer,
        seriesId: corrective!.id,
        invoiceNumber: 1,
        correctsSaleId: invoice!.id,
        replacesOriginal: true,
        correctionReason: "other",
        supplyDay: "2026-10-17",
        taxpayerDomicile: "9 Registered Street",
      },
      {
        ...correctiveHeader,
        seriesId: corrective!.id,
        invoiceNumber: 2,
        correctsSaleId: ticket!.id,
        correctionReason: "article_80",
        total: -1000,
      },
    ])
    .returning();
  return { invoice: invoice!, ticket: ticket!, replacement: replacement!, refund: refund! };
}

it("combines a preloaded full sale with the filed issuer and its evidence", async () => {
  const fiscal = backend(filed);
  await withTransaction(suite.db, async (tx) => {
    const { invoice } = await insertSales(tx);
    const id = saleId(invoice.id);
    fiscal.invoiceEvidenceFor = async (_tx, requested) => (requested === id ? evidence : undefined);
    expect(await readReceiptIssuer(fiscal, tx, id, invoice)).toEqual({
      invoiceEvidence: evidence,
      issuedOffsetMinutes: 120,
      invoiceType: "F1",
      saleDay: "2026-10-16",
      recipient: {
        taxId: "AB123456",
        legalName: "Saved Customer",
        countryCode: "FR",
        identifierType: "passport",
        identifierCountryCode: "GB",
        address: "2 Main Street",
      },
      issuer: { venueName: "Saved Venue", nif: "B12345674", domicile: "8 Registered Street" },
    });
    expect(fiscal.filedReceiptFor).toHaveBeenCalledWith(tx, id);
  });
});

it("reads saved ticket and corrective types by sale id", async () => {
  const fiscal = backend(filed);
  await withTransaction(suite.db, async (tx) => {
    const { ticket, replacement, refund } = await insertSales(tx);
    const replacementId = saleId(replacement.id);
    const replacementEvidence = {
      ...evidence,
      series: "R",
      invoiceNumber: "R/1",
      issuedDate: "2026-10-18",
      recordEvidence: "stored corrective evidence",
    };
    fiscal.invoiceEvidenceFor = async (_tx, requested) =>
      requested === replacementId ? replacementEvidence : undefined;
    const issuer = { venueName: "Saved Venue", nif: "B12345674" };
    expect(await readReceiptIssuer(fiscal, tx, saleId(ticket.id))).toEqual({
      issuedOffsetMinutes: 120,
      invoiceType: "F2",
      issuer,
    });
    expect(await readReceiptIssuer(fiscal, tx, replacementId)).toEqual({
      issuedOffsetMinutes: 60,
      invoiceEvidence: replacementEvidence,
      invoiceType: "R4",
      saleDay: "2026-10-17",
      corrects: {
        invoiceNumber: "F/3",
        issuedAt: "2026-10-16T23:30:00.000Z",
        issuedOffsetMinutes: 120,
        inFull: true,
        rectificationAmount: "0.00",
        replacement: true,
      },
      recipient: {
        taxId: "AB123456",
        legalName: "Saved Customer",
        countryCode: "FR",
        identifierType: "passport",
        identifierCountryCode: "GB",
        address: "2 Main Street",
      },
      issuer: { ...issuer, domicile: "9 Registered Street" },
    });
    expect(await readReceiptIssuer(fiscal, tx, saleId(refund.id))).toEqual({
      issuedOffsetMinutes: 60,
      invoiceType: "R5",
      corrects: {
        invoiceNumber: "T/4",
        issuedAt: "2026-10-16T23:30:00.000Z",
        issuedOffsetMinutes: 120,
        oneLine: "service",
      },
      issuer,
    });
  });
});

it("returns the saved offset alone when the filing has no issuer", async () => {
  const fiscal = backend({ verificationUrl: "", vatBreakdown: [] });
  await withTransaction(suite.db, async (tx) => {
    const { ticket } = await insertSales(tx);
    expect(await readReceiptIssuer(fiscal, tx, saleId(ticket.id))).toEqual({
      issuedOffsetMinutes: 120,
    });
  });
});

it("returns no issuer facts when neither source has the sale", async () => {
  await withTransaction(suite.db, async (tx) => {
    const missing = saleId("00000000-0000-4000-8000-000000000001");
    expect(await readReceiptIssuer(backend(undefined), tx, missing)).toEqual({});
  });
});

it.each(["counterpartyLegalName", "counterpartyCountryCode", "counterpartyAddress"] as const)(
  "rejects a named recipient without %s",
  async (field) => {
    await withTransaction(suite.db, async (tx) => {
      const { invoice } = await insertSales(tx);
      await expect(readInvoiceTyping(tx, { ...invoice, [field]: null })).rejects.toThrow(
        "without their name, country or address",
      );
    });
  },
);

it.each([
  ["F1", true],
  ["F2", false],
  ["R4", true],
  ["R5", false],
  [undefined, false],
] as const)("selects full invoice layout for %s as %s", (type, expected) => {
  expect(printsAsFullInvoice(type)).toBe(expected);
});

it("types a corrective of a full invoice that does not replace it as R1", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { invoice } = await insertSales(tx);
    const [series] = await tx
      .insert(invoiceSeries)
      .values({ nodeId: invoice.nodeId, code: "RF", purpose: "full_corrective" })
      .returning();
    const [corrective] = await tx
      .insert(sales)
      .values({
        ...invoice,
        id: undefined,
        ...customer,
        seriesId: series!.id,
        invoiceNumber: 1,
        issuedAt: "2026-10-18T09:00:00.000Z",
        issuedOffsetMinutes: 60,
        supplyDay: null,
        total: -400,
        correctsSaleId: invoice.id,
        correctionReason: "article_80",
      })
      .returning();
    const typing = await readInvoiceTyping(tx, corrective!);
    expect(typing).toEqual({
      invoiceType: "R1",
      corrects: {
        invoiceNumber: "F/3",
        issuedAt: "2026-10-16T23:30:00.000Z",
        issuedOffsetMinutes: 120,
      },
      recipient: {
        taxId: "AB123456",
        legalName: "Saved Customer",
        countryCode: "FR",
        identifierType: "passport",
        identifierCountryCode: "GB",
        address: "2 Main Street",
      },
    });
    expect(printsAsFullInvoice(typing.invoiceType)).toBe(true);
  });
});

const recipientOfCustomer = {
  taxId: "AB123456",
  legalName: "Saved Customer",
  countryCode: "FR",
  identifierType: "passport",
  identifierCountryCode: "GB",
  address: "2 Main Street",
};

/** The ticket T/4 made a full invoice on a later day: credit T/5 and full invoice F/6. */
async function insertReissue(tx: Transaction, ticket: typeof sales.$inferSelect) {
  const [full] = await tx
    .select({ id: invoiceSeries.id })
    .from(invoiceSeries)
    .where(eq(invoiceSeries.code, "F"));
  const later = { issuedAt: "2026-10-20T10:00:00.000Z", issuedOffsetMinutes: 120 };
  const [credit, invoice] = await tx
    .insert(sales)
    .values([
      {
        ...ticket,
        ...later,
        id: undefined,
        invoiceNumber: 5,
        supplyDay: "2026-10-17",
        total: -1000,
        creditsSaleId: ticket.id,
      },
      {
        ...ticket,
        ...later,
        ...customer,
        id: undefined,
        seriesId: full!.id,
        invoiceNumber: 6,
        supplyDay: "2026-10-17",
      },
    ])
    .returning();
  await tx
    .insert(saleReissues)
    .values({ originalSaleId: ticket.id, creditSaleId: credit!.id, invoiceSaleId: invoice!.id });
  return { credit: credit!, invoice: invoice! };
}

it("names the receipt on the full invoice and on the credit a reissue made of it", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { ticket } = await insertSales(tx);
    const { credit, invoice } = await insertReissue(tx, ticket);
    const receipt = {
      invoiceNumber: "T/4",
      issuedAt: "2026-10-16T23:30:00.000Z",
      issuedOffsetMinutes: 120,
    };
    expect(await readInvoiceTyping(tx, invoice)).toEqual({
      invoiceType: "F1",
      replaces: receipt,
      saleDay: "2026-10-17",
      recipient: recipientOfCustomer,
    });
    expect(await readInvoiceTyping(tx, credit)).toEqual({
      invoiceType: "F2",
      credits: { ...receipt, oneLine: "service" },
      saleDay: "2026-10-17",
    });
  });
});

it("names the receipt's replacement, the document standing in its place", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { ticket, refund } = await insertSales(tx);
    const [replacement] = await tx
      .insert(sales)
      .values({
        ...refund,
        id: undefined,
        invoiceNumber: 3,
        issuedAt: "2026-10-19T08:00:00.000Z",
        issuedOffsetMinutes: 120,
        total: 1000,
        replacesOriginal: true,
      })
      .returning();
    const { credit, invoice } = await insertReissue(tx, ticket);
    const standing = {
      invoiceNumber: "R/3",
      issuedAt: replacement!.issuedAt,
      issuedOffsetMinutes: 120,
    };
    expect((await readInvoiceTyping(tx, invoice)).replaces).toEqual(standing);
    expect((await readInvoiceTyping(tx, credit)).credits).toEqual({
      ...standing,
      oneLine: "service",
    });
  });
});

// The replacement is dated before the swap, as a clock stepped back would date it, so only the
// order the rows were written in tells it came after.
it("keeps naming the receipt once a replacement of it is recorded after the reissue", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { ticket, refund } = await insertSales(tx);
    const { credit, invoice } = await insertReissue(tx, ticket);
    await tx.insert(sales).values({
      ...refund,
      id: undefined,
      invoiceNumber: 3,
      issuedAt: "2026-10-19T08:00:00.000Z",
      issuedOffsetMinutes: 120,
      total: 1000,
      replacesOriginal: true,
    });
    const receipt = {
      invoiceNumber: "T/4",
      issuedAt: "2026-10-16T23:30:00.000Z",
      issuedOffsetMinutes: 120,
    };
    expect((await readInvoiceTyping(tx, invoice)).replaces).toEqual(receipt);
    expect((await readInvoiceTyping(tx, credit)).credits).toEqual({
      ...receipt,
      oneLine: "service",
    });
  });
});

it("names no receipt on an ordinary full invoice or ticket", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { invoice, ticket } = await insertSales(tx);
    const typings = [await readInvoiceTyping(tx, invoice), await readInvoiceTyping(tx, ticket)];
    expect(typings.map((typing) => typing.invoiceType)).toEqual(["F1", "F2"]);
    for (const typing of typings) {
      expect(typing).not.toHaveProperty("replaces");
      expect(typing).not.toHaveProperty("credits");
    }
  });
});

it("types an R1 and an R4 of a receipt's full invoice as correcting it, naming no receipt", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { ticket } = await insertSales(tx);
    const { invoice } = await insertReissue(tx, ticket);
    const [series] = await tx
      .insert(invoiceSeries)
      .values({ nodeId: invoice.nodeId, code: "RF", purpose: "full_corrective" })
      .returning();
    const corrective = {
      ...invoice,
      id: undefined,
      seriesId: series!.id,
      issuedAt: "2026-10-21T09:00:00.000Z",
      issuedOffsetMinutes: 120,
      supplyDay: null,
      correctsSaleId: invoice.id,
    };
    const [r1, r4] = await tx
      .insert(sales)
      .values([
        { ...corrective, invoiceNumber: 1, total: -400, correctionReason: "article_80" },
        { ...corrective, invoiceNumber: 2, replacesOriginal: true, correctionReason: "other" },
      ])
      .returning();
    const fullInvoice = {
      invoiceNumber: "F/6",
      issuedAt: "2026-10-20T10:00:00.000Z",
      issuedOffsetMinutes: 120,
    };
    expect(await readInvoiceTyping(tx, r1!)).toEqual({
      invoiceType: "R1",
      corrects: fullInvoice,
      recipient: recipientOfCustomer,
    });
    expect(await readInvoiceTyping(tx, r4!)).toEqual({
      invoiceType: "R4",
      corrects: { ...fullInvoice, inFull: true, rectificationAmount: "0.00", replacement: true },
      recipient: recipientOfCustomer,
    });
  });
});

it("types a full invoice's credit to zero R4 for another cause and R1 for article 80, neither in full", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { invoice } = await insertSales(tx);
    const [series] = await tx
      .insert(invoiceSeries)
      .values({ nodeId: invoice.nodeId, code: "RF", purpose: "full_corrective" })
      .returning();
    const credit = {
      ...invoice,
      id: undefined,
      seriesId: series!.id,
      issuedAt: "2026-10-21T09:00:00.000Z",
      issuedOffsetMinutes: 120,
      supplyDay: null,
      total: -invoice.total,
      correctsSaleId: invoice.id,
    };
    const [other, article80] = await tx
      .insert(sales)
      .values([
        { ...credit, invoiceNumber: 1, correctionReason: "other" },
        { ...credit, invoiceNumber: 2, correctionReason: "article_80" },
      ])
      .returning();
    const corrects = {
      invoiceNumber: "F/3",
      issuedAt: "2026-10-16T23:30:00.000Z",
      issuedOffsetMinutes: 120,
    };
    const fiscal = backend(filed);
    expect(await readReceiptIssuer(fiscal, tx, saleId(other!.id))).toMatchObject({
      invoiceType: "R4",
      corrects,
      recipient: { taxId: "AB123456", legalName: "Saved Customer", address: "2 Main Street" },
    });
    expect(await readReceiptIssuer(fiscal, tx, saleId(article80!.id))).toMatchObject({
      invoiceType: "R1",
      corrects,
      recipient: { taxId: "AB123456", legalName: "Saved Customer", address: "2 Main Street" },
    });
    // Both credit the whole invoice; only the first, written while it still stood, takes it to zero.
    for (const [credited, toZero] of [
      [other!, { oneLine: "service" }],
      [article80!, {}],
    ] as const) {
      const typing = await readInvoiceTyping(tx, credited);
      expect(typing.corrects).toEqual({ ...corrects, ...toZero });
      expect(printsAsFullInvoice(typing.invoiceType)).toBe(true);
    }
  });
});

it("types every kind of sale in SQL as readInvoiceTyping does, on the table or an alias of it", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { invoice, ticket, replacement, refund } = await insertSales(tx);
    const [series] = await tx
      .insert(invoiceSeries)
      .values({ nodeId: invoice.nodeId, code: "RF", purpose: "full_corrective" })
      .returning();
    const credit = {
      ...invoice,
      id: undefined,
      seriesId: series!.id,
      supplyDay: null,
      total: -invoice.total,
      correctsSaleId: invoice.id,
    };
    const [other, article80] = await tx
      .insert(sales)
      .values([
        { ...credit, invoiceNumber: 1, correctionReason: "other" },
        { ...credit, invoiceNumber: 2, correctionReason: "article_80" },
      ])
      .returning();
    const all = [invoice, ticket, replacement, refund, other!, article80!];
    const typed = new Map<string, string | undefined>();
    for (const sale of all) typed.set(sale.id, (await readInvoiceTyping(tx, sale)).invoiceType);
    expect(all.map(({ id }) => typed.get(id))).toEqual(["F1", "F2", "R4", "R5", "R4", "R1"]);
    const ids = all.map(({ id }) => id);
    const s = alias(sales, "s");
    for (const [table, kind] of [
      [sales, invoiceTypeSql()],
      [s, invoiceTypeSql(s)],
    ] as const) {
      const rows = await tx
        .select({ id: table.id, kind: kind.mapWith(String) })
        .from(table)
        .where(inArray(table.id, ids));
      expect(new Map(rows.map(({ id, kind }) => [id, kind]))).toEqual(typed);
    }
  });
});

it("names the version a restatement replaces, in full with its change, and the latest version on a correction after it", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { ticket, refund } = await insertSales(tx);
    const [receipt] = await tx
      .insert(sales)
      .values({ ...ticket, id: undefined, invoiceNumber: 7 })
      .returning();
    const corrective = {
      ...refund,
      id: undefined,
      correctsSaleId: receipt!.id,
      total: -300,
      vatBreakdown: [{ rate: "21.00", base: "-2.48", tax: "-0.52" }],
    };
    const [first] = await tx
      .insert(sales)
      .values({
        ...corrective,
        invoiceNumber: 3,
        restatesSaleId: receipt!.id,
        restatedTotal: 700,
        restatedVatBreakdown: [{ rate: "21.00", base: "5.79", tax: "1.21" }],
        supplyDay: "2026-10-17",
      })
      .returning();
    const [second] = await tx
      .insert(sales)
      .values({
        ...corrective,
        invoiceNumber: 4,
        restatesSaleId: first!.id,
        restatedTotal: 400,
        restatedVatBreakdown: [{ rate: "21.00", base: "3.31", tax: "0.69" }],
        supplyDay: "2026-10-17",
      })
      .returning();
    const [byDifferences] = await tx
      .insert(sales)
      .values({ ...corrective, invoiceNumber: 5, total: -150 })
      .returning();
    const restatementOf = (invoiceNumber: string) => ({
      invoiceType: "R5",
      corrects: {
        invoiceNumber,
        issuedAt: "2026-10-18T09:00:00.000Z",
        issuedOffsetMinutes: 60,
        inFull: true,
        rectificationAmount: "-3.00",
      },
      saleDay: "2026-10-17",
    });
    expect(await readInvoiceTyping(tx, first!)).toEqual({
      ...restatementOf("T/7"),
      corrects: {
        ...restatementOf("T/7").corrects,
        issuedAt: "2026-10-16T23:30:00.000Z",
        issuedOffsetMinutes: 120,
      },
    });
    expect(await readInvoiceTyping(tx, second!)).toEqual(restatementOf("R/3"));
    expect(await readInvoiceTyping(tx, byDifferences!)).toEqual({
      invoiceType: "R5",
      corrects: {
        invoiceNumber: "R/4",
        issuedAt: "2026-10-18T09:00:00.000Z",
        issuedOffsetMinutes: 60,
      },
    });
  });
});
