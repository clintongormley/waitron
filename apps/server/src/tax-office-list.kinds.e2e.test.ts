import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";
import { invoiceSeries, saleReissues, sales, withTransaction } from "@waitron/db";
import { correctionReasonFor } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import type { Counterparty, SaleForFiscalRecord } from "@waitron/fiscal";
import { VerifactuBackend } from "@waitron/fiscal-verifactu";
import { decodeRegistroRow } from "@waitron/fiscal-verifactu/src/registro-row.js";
import { seedTaxpayerWithSif } from "@waitron/fiscal-verifactu/test/fixtures.js";
import { filedKindsBySale, refuseRecord } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { steadyClock } from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { decimal, jobOrigin, saleId, stringToCents, type SaleId } from "@waitron/shared";
import { listTaxOfficeInvoices, type TaxOfficeFilter } from "./tax-office-list.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
let seeded: Awaited<ReturnType<typeof seedTaxpayerWithSif>>;
let seriesCode: string;
let backend: VerifactuBackend;

beforeEach(async () => {
  seeded = await seedTaxpayerWithSif(suite.db);
  const [series] = await suite.db
    .select({ code: invoiceSeries.code })
    .from(invoiceSeries)
    .where(eq(invoiceSeries.id, seeded.seriesId));
  seriesCode = series!.code;
  backend = new VerifactuBackend({
    db: suite.db,
    clock: steadyClock,
    deploymentEnvironment: "production",
  });
});

const customer: Counterparty = {
  taxId: "B12345674",
  legalName: "Harbour Foods",
  countryCode: "ES",
};
let nextNumber = 1;

/** Inserts a `sales` row and returns the input that files it through the Verifactu backend. */
async function sale(
  counterparty: Counterparty | null,
  total: string,
  correction?: { correctsSaleId: SaleId; replaces?: true; reason?: "article_80" | "other" },
  creditsSaleId?: SaleId,
): Promise<SaleForFiscalRecord> {
  const id = saleId(randomUUID());
  const invoiceNumber = nextNumber++;
  const issuedAt = new Date(Date.parse("2026-03-01T12:00:00.000Z") + invoiceNumber * 60_000);
  const base = decimal(total.startsWith("-") ? "-10.00" : "10.00");
  const tax = decimal(total.startsWith("-") ? "-2.10" : "2.10");
  await suite.db.insert(sales).values({
    id,
    ...jobOrigin("readiness_test"),
    nodeId: seeded.nodeId,
    seriesId: seeded.seriesId,
    invoiceNumber,
    issuedAt: issuedAt.toISOString(),
    issuedOffsetMinutes: 60,
    total: stringToCents(total),
    vatBreakdown: [{ rate: "21.00", base, tax }],
    locale: "en-GB",
    invoiceLocales: ["en-GB"],
    fiscalBackend: "verifactu",
    fiscalState: "recorded",
    counterpartyTaxId: counterparty?.taxId ?? null,
    counterpartyLegalName: counterparty?.legalName ?? null,
    counterpartyCountryCode: counterparty?.countryCode ?? null,
    correctsSaleId: correction?.correctsSaleId ?? null,
    replacesOriginal: correction?.replaces ?? false,
    correctionReason:
      correction?.reason ??
      correctionReasonFor({
        correctsSaleId: correction?.correctsSaleId,
        replacesOriginal: correction?.replaces,
      }),
    creditsSaleId: creditsSaleId ?? null,
  });
  return {
    origin: jobOrigin("readiness_test"),
    nodeId: seeded.nodeId,
    saleId: id,
    seriesId: seeded.seriesId,
    seriesCode,
    invoiceNumber,
    issuedAt,
    offsetMinutes: 60,
    descriptionOfOperation: "Restaurant meal",
    total: decimal(total),
    vatBreakdown: [{ rate: decimal("21.00"), base, tax }],
    counterparty,
  };
}

const file = <T>(fn: Parameters<typeof withTransaction<T>>[1]) => withTransaction(suite.db, fn);

it("lists each sale with the kind its fiscal record was filed as", async () => {
  const f1 = await sale(customer, "12.10");
  await file((tx) => backend.recordSale(tx, f1));
  const f2 = await sale(null, "12.10");
  await file((tx) => backend.recordSale(tx, f2));
  const r5 = await sale(null, "-12.10", { correctsSaleId: f2.saleId });
  await file((tx) =>
    backend.recordCorrection(tx, r5, { correctsSaleId: f2.saleId, reason: "article_80" }),
  );
  const r1 = await sale(customer, "-12.10", { correctsSaleId: f1.saleId });
  await file((tx) =>
    backend.recordCorrection(tx, r1, { correctsSaleId: f1.saleId, reason: "article_80" }),
  );

  // A full invoice is replaced only once AEAT has refused every record of it.
  const refused = await sale(customer, "12.10");
  const { recordId } = await file((tx) => backend.recordSale(tx, refused));
  await refuseRecord(suite.db, recordId, "1100");
  const r4 = await sale(customer, "12.10", { correctsSaleId: refused.saleId, replaces: true });
  await file((tx) =>
    backend.recordCorrection(tx, r4, {
      correctsSaleId: refused.saleId,
      reason: "other",
      replaces: true,
    }),
  );

  const page = await file((tx) =>
    listTaxOfficeInvoices(tx, {
      issued: { from: "2026-03-01", to: "2026-03-01", timeZone: "Europe/Madrid" },
      limit: 50,
    }),
  );
  const filed = await filedKindsBySale(
    suite.db,
    page.rows.map((row) => row.id),
  );
  expect(page.rows.map((row) => [row.kind, filed.get(row.id)])).toEqual(
    page.rows.map((row) => [row.kind, row.kind]),
  );
  expect(new Set(page.rows.map((row) => row.kind))).toEqual(
    new Set(["F1", "F2", "R1", "R4", "R5"]),
  );
  expect(page.rows).toHaveLength(6);
});

it("lists a full invoice's credit to zero R4 for another cause and R1 for article 80, as filed", async () => {
  const kinds = new Map<string, string>();
  for (const reason of ["other", "article_80"] as const) {
    const f1 = await sale(customer, "12.10");
    await file((tx) => backend.recordSale(tx, f1));
    const credit = await sale(customer, "-12.10", { correctsSaleId: f1.saleId, reason });
    await file((tx) => backend.recordCorrection(tx, credit, { correctsSaleId: f1.saleId, reason }));
    kinds.set(credit.saleId, reason === "other" ? "R4" : "R1");
  }

  const page = await file((tx) =>
    listTaxOfficeInvoices(tx, {
      issued: { from: "2026-03-01", to: "2026-03-01", timeZone: "Europe/Madrid" },
      limit: 50,
    }),
  );
  const filed = await filedKindsBySale(suite.db, [...kinds.keys()]);
  const credits = page.rows.filter((row) => kinds.has(row.id));
  expect(credits.map((row) => [row.kind, filed.get(row.id)])).toEqual(
    credits.map((row) => [kinds.get(row.id), kinds.get(row.id)]),
  );
  expect(credits).toHaveLength(2);
});

it("types a receipt's credit F2 and its full invoice F1, as filed, each naming the receipt", async () => {
  const receipt = await sale(null, "12.10");
  await file((tx) => backend.recordSale(tx, receipt));
  const credit = await sale(null, "-12.10", undefined, receipt.saleId);
  await file((tx) => backend.recordCredit(tx, credit, { creditedSaleId: receipt.saleId }));
  const invoice = await sale(customer, "12.10");
  await file((tx) => backend.recordSale(tx, invoice));
  await suite.db.insert(saleReissues).values({
    originalSaleId: receipt.saleId,
    creditSaleId: credit.saleId,
    invoiceSaleId: invoice.saleId,
  });

  const page = await file((tx) =>
    listTaxOfficeInvoices(tx, {
      issued: { from: "2026-03-01", to: "2026-03-01", timeZone: "Europe/Madrid" },
      limit: 50,
    }),
  );
  const filed = await filedKindsBySale(
    suite.db,
    page.rows.map((row) => row.id),
  );
  const byId = new Map(page.rows.map((row) => [row.id, row]));
  const receiptNumber = byId.get(receipt.saleId)!.number;
  expect(
    [receipt, credit, invoice].map(({ saleId }) => {
      const row = byId.get(saleId)!;
      return [row.kind, filed.get(saleId), row.reissueOf];
    }),
  ).toEqual([
    ["F2", "F2", null],
    ["F2", "F2", receiptNumber],
    ["F1", "F1", receiptNumber],
  ]);
});

it("lists a full invoice moved to another customer: its R4 corrects it, and the new F1 names no receipt", async () => {
  const original = await sale(customer, "12.10");
  await file((tx) => backend.recordSale(tx, original));
  const credit = await sale(customer, "-12.10", {
    correctsSaleId: original.saleId,
    reason: "other",
  });
  await file((tx) =>
    backend.recordCorrection(tx, credit, { correctsSaleId: original.saleId, reason: "other" }),
  );
  const invoice = await sale(
    { taxId: "A58818501", legalName: "Lighthouse Supplies SA", countryCode: "ES" },
    "12.10",
  );
  await file((tx) => backend.recordSale(tx, invoice));
  await suite.db.insert(saleReissues).values({
    originalSaleId: original.saleId,
    creditSaleId: credit.saleId,
    invoiceSaleId: invoice.saleId,
  });

  const page = await file((tx) =>
    listTaxOfficeInvoices(tx, {
      issued: { from: "2026-03-01", to: "2026-03-01", timeZone: "Europe/Madrid" },
      limit: 50,
    }),
  );
  const byId = new Map(page.rows.map((row) => [row.id, row]));
  const originalNumber = byId.get(original.saleId)!.number;
  expect(
    [original, credit, invoice].map(({ saleId }) => {
      const row = byId.get(saleId)!;
      return [row.kind, row.corrects, row.reissueOf];
    }),
  ).toEqual([
    ["F1", [], null],
    ["R4", [originalNumber], null],
    ["F1", [], null],
  ]);
});

type Split = [rate: string, base: string, tax: string][];
const asFiled = (split: Split) =>
  split.map(([rate, base, tax]) => ({
    rate: decimal(rate),
    base: decimal(base),
    tax: decimal(tax),
  }));
const sum = (split: Split) =>
  decimal(
    (
      split.reduce((cents, [, base, tax]) => cents + stringToCents(base) + stringToCents(tax), 0) /
      100
    ).toFixed(2),
  );

/**
 * Files the versions of one receipt through the Veri*Factu backend as core stores them: first the
 * receipt, then each corrective of it, by differences, by `restated` figures (restating the latest
 * version) or, with `replaces`, Q37's replacement repeating `change` in full. `recordOf` holds each
 * one's record id.
 */
function invoiceLine() {
  let previous: { saleId: SaleId; split: Split } | null = null;
  let target: SaleId | undefined;
  const recordOf = new Map<SaleId, string>();
  const corrective = async (
    issuedAt: string,
    change: Split,
    how: { restated?: Split; supplyDay?: string; replaces?: true } = {},
  ) => {
    const { restated, supplyDay, replaces } = how;
    const id = saleId(randomUUID());
    const invoiceNumber = nextNumber++;
    await suite.db.insert(sales).values({
      id,
      ...jobOrigin("readiness_test"),
      nodeId: seeded.nodeId,
      seriesId: seeded.seriesId,
      invoiceNumber,
      issuedAt,
      issuedOffsetMinutes: 60,
      total: stringToCents(sum(change)),
      vatBreakdown: asFiled(change),
      locale: "en-GB",
      invoiceLocales: ["en-GB"],
      fiscalBackend: "verifactu",
      fiscalState: "recorded",
      supplyDay: supplyDay ?? null,
      ...(target !== undefined && {
        correctsSaleId: target,
        correctionReason: replaces === true ? ("other" as const) : ("article_80" as const),
        replacesOriginal: replaces === true,
      }),
      ...(restated !== undefined && {
        restatesSaleId: previous!.saleId,
        restatedTotal: stringToCents(sum(restated)),
        restatedVatBreakdown: asFiled(restated),
      }),
    });
    const filed: SaleForFiscalRecord = {
      origin: jobOrigin("readiness_test"),
      nodeId: seeded.nodeId,
      saleId: id,
      seriesId: seeded.seriesId,
      seriesCode,
      invoiceNumber,
      issuedAt: new Date(issuedAt),
      offsetMinutes: 60,
      descriptionOfOperation: "Restaurant meal",
      total: sum(change),
      vatBreakdown: asFiled(change),
      counterparty: null,
    };
    const corrected = target;
    const { recordId } = await file((tx) =>
      corrected === undefined
        ? backend.recordSale(tx, filed)
        : replaces === true
          ? backend.recordCorrection(tx, filed, {
              correctsSaleId: corrected,
              reason: "other",
              replaces: true,
            })
          : backend.recordCorrection(
              tx,
              filed,
              restated === undefined
                ? {
                    correctsSaleId: corrected,
                    reason: "article_80",
                    rectifiesSaleId: previous!.saleId,
                  }
                : {
                    correctsSaleId: corrected,
                    reason: "article_80",
                    rectifiesSaleId: previous!.saleId,
                    operationDate: "2026-03-01",
                    restatement: {
                      replaced: {
                        total: sum(previous!.split),
                        vatBreakdown: asFiled(previous!.split),
                      },
                      restated: { total: sum(restated), vatBreakdown: asFiled(restated) },
                    },
                  },
            ),
    );
    recordOf.set(id, recordId);
    if (corrected === undefined) target = id;
    if (restated !== undefined || corrected === undefined)
      previous = { saleId: id, split: restated ?? change };
    return id;
  };
  return { corrective, recordOf };
}

/**
 * A receipt of 9.00 sold on 1 March, food 6.00 at 10 % and a drink 3.00 at 21 %, then, on 2 March,
 * a restatement taking the drink off (6.00, the 21 % rate netting to zero), a restatement taking
 * 1.00 of food off (5.00), and a correction by differences taking the rest (−5.00).
 */
async function restatedReceipt() {
  const { corrective } = invoiceLine();
  const receipt = await corrective("2026-03-01T12:00:00.000Z", [
    ["10.00", "5.45", "0.55"],
    ["21.00", "2.48", "0.52"],
  ]);
  const lessDrink = await corrective("2026-03-02T12:00:00.000Z", [["21.00", "-2.48", "-0.52"]], {
    restated: [["10.00", "5.45", "0.55"]],
    supplyDay: "2026-03-01",
  });
  const lessFood = await corrective("2026-03-02T12:01:00.000Z", [["10.00", "-0.90", "-0.10"]], {
    restated: [["10.00", "4.55", "0.45"]],
    supplyDay: "2026-03-01",
  });
  const toZero = await corrective("2026-03-02T12:02:00.000Z", [["10.00", "-4.55", "-0.45"]], {
    supplyDay: "2026-03-01",
  });
  return { receipt, lessDrink, lessFood, toZero };
}

/** Each sale's stored record: the number it names as corrected, its total and its VAT split. */
async function filedFigures(saleIds: readonly SaleId[]) {
  const { rows } = await suite.db.execute<Record<string, unknown>>(
    sql`select * from verifactu_records where sale_id in (${sql.join(
      saleIds.map((id) => sql`${id}`),
      sql`, `,
    )})`,
  );
  return new Map(
    rows.map((raw) => {
      const row = decodeRegistroRow(raw);
      return [
        row.sale_id,
        {
          corrects: (row.facturas_rectificadas?.IDFacturaRectificada ?? []).map(
            (named) => named.NumSerieFactura,
          ),
          total: row.importe_total,
          vat: (row.desglose ?? []).map((line) => ({
            rate: line.TipoImpositivo,
            base: line.BaseImponibleOimporteNoSujeto,
            tax: line.CuotaRepercutida,
          })),
        },
      ];
    }),
  );
}

const listed = (filter: Partial<TaxOfficeFilter> = {}) =>
  file((tx) =>
    listTaxOfficeInvoices(tx, {
      issued: { from: "2026-03-01", to: "2026-03-02", timeZone: "Europe/Madrid" },
      limit: 50,
      ...filter,
    }),
  );

it("lists a restatement as filed: R5, its restated total and split, naming the version it replaces", async () => {
  const { receipt, lessDrink, lessFood, toZero } = await restatedReceipt();

  const page = await listed();
  const byId = new Map(page.rows.map((row) => [row.id, row]));
  const numberOf = (id: SaleId) => byId.get(id)!.number;
  expect(
    [lessDrink, lessFood, toZero].map((id) => {
      const { kind, total, vat, corrects } = byId.get(id)!;
      return { kind, total, vat, corrects };
    }),
  ).toEqual([
    {
      kind: "R5",
      total: "6.00",
      vat: [{ rate: "10.00", base: "5.45", tax: "0.55" }],
      corrects: [numberOf(receipt)],
    },
    {
      kind: "R5",
      total: "5.00",
      vat: [{ rate: "10.00", base: "4.55", tax: "0.45" }],
      corrects: [numberOf(lessDrink)],
    },
    // A correction by differences names the latest version of the receipt.
    {
      kind: "R5",
      total: "-5.00",
      vat: [{ rate: "10.00", base: "-4.55", tax: "-0.45" }],
      corrects: [numberOf(lessFood)],
    },
  ]);
  const filed = await filedKindsBySale(suite.db, [lessDrink, lessFood, toZero]);
  expect([lessDrink, lessFood, toZero].map((id) => filed.get(id))).toEqual(["R5", "R5", "R5"]);
  const records = await filedFigures([lessDrink, lessFood, toZero]);
  expect(
    [lessDrink, lessFood, toZero].map((id) => {
      const { corrects, total, vat } = byId.get(id)!;
      return { corrects, total, vat };
    }),
  ).toEqual([lessDrink, lessFood, toZero].map((id) => records.get(id)));
});

it("names the original on its replacement, as its record does, though a restatement replaced the original first", async () => {
  const { corrective, recordOf } = invoiceLine();
  const receipt = await corrective("2026-03-01T12:00:00.000Z", [["10.00", "8.18", "0.82"]]);
  await refuseRecord(suite.db, recordOf.get(receipt)!, "1112");
  const restatement = await corrective("2026-03-02T12:00:00.000Z", [["10.00", "-2.73", "-0.27"]], {
    restated: [["10.00", "5.45", "0.55"]],
    supplyDay: "2026-03-01",
  });
  const replacement = await corrective("2026-03-02T12:01:00.000Z", [["10.00", "8.18", "0.82"]], {
    replaces: true,
    supplyDay: "2026-03-01",
  });

  const byId = new Map((await listed()).rows.map((row) => [row.id, row]));
  const records = await filedFigures([restatement, replacement]);
  expect(byId.get(replacement)!.corrects).toEqual([byId.get(receipt)!.number]);
  expect(byId.get(replacement)!.corrects).toEqual(records.get(replacement)!.corrects);
  expect(byId.get(restatement)!.corrects).toEqual(records.get(restatement)!.corrects);
});

it("finds a restatement by the amounts and rates it filed, not by its change", async () => {
  const { receipt, lessDrink } = await restatedReceipt();

  const found = async (filter: Partial<TaxOfficeFilter>) =>
    (await listed(filter)).rows.map((row) => row.id);
  expect(await found({ amount: 600 })).toEqual([lessDrink]);
  expect(await found({ amount: 545 })).toEqual([receipt, lessDrink].reverse());
  expect(await found({ amount: -300 })).toEqual([]);
  expect(await found({ amount: -248 })).toEqual([]);
  expect(await found({ rate: 2100 })).toEqual([receipt]);
});

it("pages through the receipt and its restatement found by one filed amount, one to a page", async () => {
  const { receipt, lessDrink } = await restatedReceipt();

  const first = await listed({ amount: 545, limit: 1 });
  expect(first.rows.map((row) => row.id)).toEqual([lessDrink]);
  expect(first.next).not.toBeNull();
  const second = await listed({ amount: 545, limit: 1, after: first.next! });
  expect(second.rows.map((row) => row.id)).toEqual([receipt]);
  expect(second.next).toBeNull();
});

it("finds each correction of yesterday's receipt, restating it or by differences, by yesterday's operation date", async () => {
  const { receipt, lessDrink, lessFood, toZero } = await restatedReceipt();

  const page = await listed();
  const operationDates = new Map(page.rows.map((row) => [row.id, row.operationDate]));
  expect([lessDrink, lessFood, toZero].map((id) => operationDates.get(id))).toEqual([
    "2026-03-01",
    "2026-03-01",
    "2026-03-01",
  ]);
  const onDay = async (day: string) =>
    (await listed({ operation: { from: day, to: day } })).rows.map((row) => row.id);
  expect(await onDay("2026-03-01")).toEqual([toZero, lessFood, lessDrink, receipt]);
  expect(await onDay("2026-03-02")).toEqual([]);
});
