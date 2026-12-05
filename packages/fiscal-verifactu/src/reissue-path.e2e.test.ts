import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { asc, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { beforeEach, describe, expect, it } from "vitest";
import {
  previewCorrectionAmounts,
  recordCorrection,
  recordReissue,
  recordSale,
  type RecordSaleLine,
} from "@waitron/core";
import {
  captureError,
  correctivesOf,
  invoiceSeries,
  saleLines,
  sales,
  taxpayer,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { computeDailyClose, computeVatReturn } from "@waitron/reporting";
import type { TrustedClock } from "@waitron/fiscal";
import { hashPin, registerModulePermissions, startManagementSession } from "@waitron/identity";
import type { ModuleRouteContext } from "@waitron/module";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import {
  decimal,
  deviceOrigin,
  negateDecimal,
  seriesId as brandSeriesId,
  type SaleId,
  type SeriesId,
} from "@waitron/shared";
import { validate, type RegistroAlta } from "@waitron/verifactu";
import { setFreshManagementSignIn } from "../test/fresh-management-sign-in.js";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { refusedByAeat } from "../test/write-path-fixtures.js";
import { VerifactuBackend } from "./backend.js";
import { openFilingCase } from "./filing-cases.js";
import { readFilingOverview } from "./filing-overview.js";
import { FISCAL_PERMISSIONS } from "./permissions.js";
import { putRightFor } from "./put-right.js";
import type { RemedyPolicy } from "./record-remedy.js";
import { mountRecordRemedies } from "./record-remedy-routes.js";
import { decodeRegistroRow, fromRegistroRow } from "./registro-row.js";
import { verifactuRecords } from "./schema/verifactu-records.js";
import { verifactuSubmissions } from "./schema/verifactu-submissions.js";
import { seedNode, type SeededNode } from "./testing/seed.js";

/** Core's swap of a receipt for a full invoice, filed through the real Veri*Factu backend. */
const suite = useVenueDb({ migrations: TEST_MIGRATIONS });

function clockAt(iso: string): TrustedClock {
  return {
    now: () => ({
      instant: new Date(iso),
      offsetMinutes: 120,
      confident: true,
      confidence: "anchored",
      anchorAgeSeconds: 0,
    }),
    anchor: () => {
      throw new Error("not used");
    },
    currentAnchor: () => null,
  };
}

const SALE_DAY = clockAt("2026-09-30T11:05:00Z");
const BEER_BACK = clockAt("2026-10-01T09:00:00Z");
const SWAP_DAY = clockAt("2026-10-02T08:30:00Z");
const REPLACED_DAY = clockAt("2026-10-03T09:00:00Z");
const CHIPS_BACK = clockAt("2026-10-05T10:00:00Z");

const ACME = { taxId: "B12345674", legalName: "Acme SL", countryCode: "ES" };
const ACME_ADDRESS = "Calle Mayor 2, 28013 Madrid";

let node: SeededNode;
let backend: VerifactuBackend;
let correctiveSeriesId: SeriesId;
let fullSeriesId: SeriesId;
let fullCorrectiveSeriesId: SeriesId;
let personId: string;
let token: string;

beforeEach(async () => {
  registerModulePermissions(FISCAL_PERMISSIONS);
  node = await seedNode(suite.db);
  await withTransaction(suite.db, async (tx) => {
    const series = async (code: string, purpose: "corrective" | "full" | "full_corrective") => {
      const [row] = await tx
        .insert(invoiceSeries)
        .values({ nodeId: node.nodeId, code, purpose })
        .returning({ id: invoiceSeries.id });
      return brandSeriesId(row!.id);
    };
    correctiveSeriesId = await series("R", "corrective");
    fullSeriesId = await series("FF", "full");
    fullCorrectiveSeriesId = await series("RF", "full_corrective");
    await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, 28001 Madrid" });
    const [person] = await seedPersons(tx, {
      displayName: "Administrator",
      role: "admin",
      pinHash: hashPin("2468"),
    });
    personId = person!.id;
    token = (await startManagementSession(tx, { method: "password", personId })).token;
    await setFreshManagementSignIn(tx, token);
  });
  backend = new VerifactuBackend({
    db: suite.db,
    clock: SWAP_DAY,
    environment: "preproduction",
    deploymentEnvironment: "preproduction",
  });
});

/** §4's receipt FS/123 on 30/09: 1 beer 3.00 and 2 chips 6.00 at 10%, 9.00 paid in cash. */
async function sellFs123(): Promise<{ saleId: SaleId; beer: string }> {
  const lines: RecordSaleLine[] = [
    {
      lineNo: 1,
      name: "Beer",
      descriptions: { "es-ES": "Beer" },
      quantity: "1",
      unitPrice: "2.73",
      vatRate: "10.00",
      lineTotal: "2.73",
      lineGross: "3.00",
    },
    {
      lineNo: 2,
      name: "Chips",
      descriptions: { "es-ES": "Chips" },
      quantity: "2",
      unitPrice: "2.73",
      vatRate: "10.00",
      lineTotal: "5.45",
      lineGross: "6.00",
    },
  ];
  const { saleId } = await withTransaction(suite.db, (tx) =>
    recordSale(tx, backend, {
      operationDescription: "Sale on premises",
      origin: deviceOrigin(node.deviceId),
      nodeId: node.nodeId,
      seriesId: brandSeriesId(node.seriesId),
      locale: "es-ES",
      invoiceLocales: ["es-ES"],
      total: "9.00",
      lines,
      vatBreakdown: [{ rate: decimal("10.00"), base: decimal("8.18"), tax: decimal("0.82") }],
      settlement: {
        kind: "immediate",
        tenders: [
          { method: "cash", amount: "9.00", tipAmount: "0", settledAt: SALE_DAY.now().instant },
        ],
      },
      clock: SALE_DAY,
    }),
  );
  const [beer] = await suite.db
    .select({ id: saleLines.id })
    .from(saleLines)
    .where(eq(saleLines.saleId, saleId))
    .orderBy(saleLines.lineNo);
  return { saleId, beer: beer!.id };
}

/** Gives `gross` back from the sale a refund is opened from, as its regime admits the correction. */
async function giveBack(
  openedFrom: SaleId,
  gross: string,
  clock: TrustedClock,
  lineIds?: string[],
): Promise<SaleId> {
  return withTransaction(suite.db, async (tx) => {
    const preview = await previewCorrectionAmounts(
      tx,
      backend,
      openedFrom,
      node.nodeId,
      { gross: decimal(gross), ...(lineIds === undefined ? {} : { lineIds }) },
      { fullInvoice: "as_admitted" },
    );
    const { saleId } = await recordCorrection(tx, backend, {
      operationDescription: "Sale on premises",
      origin: deviceOrigin(node.deviceId),
      nodeId: node.nodeId,
      seriesId: preview.fullInvoice === true ? fullCorrectiveSeriesId : correctiveSeriesId,
      correctsSaleId: openedFrom,
      total: negateDecimal(preview.gross),
      lines: preview.lines,
      partialVatBreakdown: preview.vatBreakdown.map(({ rate, base, tax }) => ({
        rate,
        base: negateDecimal(base),
        tax: negateDecimal(tax),
      })),
      ...(preview.fullInvoice === true && { fullInvoice: true as const }),
      authz: { managementSessionId: token },
      clock,
    });
    return saleId;
  });
}

/** FS/123 with its beer given back on 01/10, made a full invoice for Acme SL on `clock`'s day. */
async function swappedFs123(clock: TrustedClock = SWAP_DAY) {
  const { saleId: fs123, beer } = await sellFs123();
  const beerBack = await giveBack(fs123, "3.00", BEER_BACK, [beer]);
  const swapped = await swap(fs123, clock);
  return { fs123, beerBack, ...swapped };
}

function swap(receiptSaleId: SaleId, clock: TrustedClock = SWAP_DAY) {
  return withTransaction(suite.db, (tx) =>
    recordReissue(tx, backend, {
      origin: deviceOrigin(node.deviceId),
      nodeId: node.nodeId,
      receiptSaleId,
      receiptSeriesId: brandSeriesId(node.seriesId),
      fullSeriesId,
      counterparty: ACME,
      recipientAddress: ACME_ADDRESS,
      operatorId: personId,
      clock,
      locale: "es-ES",
      invoiceLocales: ["es-ES"],
      operationDescription: "Sale on premises",
    }),
  );
}

/** Every record in chain order. */
function chain() {
  return suite.db.select().from(verifactuRecords).orderBy(asc(verifactuRecords.secuencia));
}

/** Every record's delivery state, in chain order. */
function submissionsInChainOrder() {
  return suite.db
    .select({ registroId: verifactuSubmissions.registroId, estado: verifactuSubmissions.estado })
    .from(verifactuSubmissions)
    .innerJoin(verifactuRecords, eq(verifactuRecords.id, verifactuSubmissions.registroId))
    .orderBy(asc(verifactuRecords.secuencia));
}

/** The alta of `saleId`, in the library's own shape. */
async function altaOf(saleId: string): Promise<RegistroAlta> {
  const { rows } = await suite.db.execute<Record<string, unknown>>(
    sql`select * from verifactu_records where sale_id = ${saleId} and tipo_registro = 'alta'`,
  );
  return fromRegistroRow(decodeRegistroRow(rows[0]!)) as RegistroAlta;
}

async function recordIdOf(saleId: string): Promise<string> {
  const [row] = await suite.db
    .select({ id: verifactuRecords.id })
    .from(verifactuRecords)
    .where(eq(verifactuRecords.saleId, saleId));
  return row!.id;
}

/** Leaves `saleId`'s record refused by AEAT with `codigo` and opens its filing case. */
async function refused(saleId: string, codigo = "1112"): Promise<string> {
  await refusedByAeat(suite.db, saleId, codigo);
  const registroId = await recordIdOf(saleId);
  await withTransaction(suite.db, (tx) =>
    openFilingCase(tx, {
      registroId,
      cause: "fiscal.registro_rechazado",
      evidence: { codigo: Number(codigo), mensaje: null, csv: null },
      now: SWAP_DAY.now().instant,
    }),
  );
  return registroId;
}

/** What the Fiscal filing page reads for the case of `registroId`. */
async function filingCase(registroId: string) {
  const overview = await withTransaction(suite.db, (tx) =>
    readFilingOverview(tx, { nodeId: node.nodeId, limit: null }),
  );
  return overview.cases.find((each) => each.registroId === registroId)!;
}

/** The Fiscal filing page's replacement of the refused record `registroId`. */
function replaceThroughFilingPage(registroId: string, enabledRemedies?: RemedyPolicy) {
  const generation: NonNullable<ModuleRouteContext["recordGeneration"]> = {
    nodeId: node.nodeId,
    environment: "preproduction",
    clock: REPLACED_DAY,
    requireClockConfirmed() {},
    requireWritable() {},
  };
  const app = new Hono();
  mountRecordRemedies(
    app,
    { db: suite.db, recordGeneration: generation },
    () => {},
    enabledRemedies,
  );
  return app.request("/management-api/fiscal-records/remedy", {
    method: "POST",
    headers: { cookie: `${MANAGEMENT_COOKIE}=${token}`, "content-type": "application/json" },
    body: JSON.stringify({
      kind: "replacement-invoice",
      caseRegistroId: registroId,
      registroId,
      actionKey: `replace-${registroId}`,
      reason: "AEAT refused the invoice for a future date",
      operationDate: "2026-09-30",
    }),
  });
}

/** The correctives `correctivesOf` counts against `saleId`, as sale id and total in cents. */
async function correctivesCounted(saleId: SaleId) {
  return suite.db
    .select({ id: sales.id, total: sales.total })
    .from(sales)
    .where(correctivesOf(sql`${sales}`, sql`${saleId}`))
    .orderBy(asc(sales.issuedAt));
}

describe("recordReissue against the real Veri*Factu backend", () => {
  it("queues after the receipt an F2 credit of −6.00 and an F1 of 6.00 naming Acme SL, both dated 30/09 and both valid", async () => {
    const { fs123, beerBack, creditSaleId, invoiceSaleId } = await swappedFs123();

    const rows = await chain();
    expect(
      rows.map((row) => ({
        saleId: row.saleId,
        tipoFactura: row.tipoFactura,
        importeTotal: row.importeTotal,
        fechaOperacion: row.fechaOperacion,
      })),
    ).toEqual([
      { saleId: fs123, tipoFactura: "F2", importeTotal: "9.00", fechaOperacion: null },
      // The beer given back restates the receipt as 6.00, on the receipt's day of operation.
      {
        saleId: beerBack,
        tipoFactura: "R5",
        importeTotal: "6.00",
        fechaOperacion: "2026-09-30",
      },
      {
        saleId: creditSaleId,
        tipoFactura: "F2",
        importeTotal: "-6.00",
        fechaOperacion: "2026-09-30",
      },
      {
        saleId: invoiceSaleId,
        tipoFactura: "F1",
        importeTotal: "6.00",
        fechaOperacion: "2026-09-30",
      },
    ]);
    for (let i = 1; i < rows.length; i++) expect(rows[i]!.anteriorHuella).toBe(rows[i - 1]!.huella);
    expect(rows[1]!.tipoRectificativa).toBe("S");

    const credit = await altaOf(creditSaleId);
    const invoice = await altaOf(invoiceSaleId);
    expect(credit.Destinatarios).toBeUndefined();
    expect(invoice.Destinatarios).toEqual({
      IDDestinatario: [{ NombreRazon: "Acme SL", NIF: "B12345674" }],
    });
    const tenPercent = { ClaveRegimen: "01", CalificacionOperacion: "S1", TipoImpositivo: "10.00" };
    expect(credit.Desglose).toEqual([
      { ...tenPercent, BaseImponibleOimporteNoSujeto: "-5.45", CuotaRepercutida: "-0.55" },
    ]);
    expect(invoice.Desglose).toEqual([
      { ...tenPercent, BaseImponibleOimporteNoSujeto: "5.45", CuotaRepercutida: "0.55" },
    ]);
    expect(validate(credit, { now: SWAP_DAY.now().instant })).toEqual([]);
    expect(validate(invoice, { now: SWAP_DAY.now().instant })).toEqual([]);

    const pending = await submissionsInChainOrder();
    expect(
      pending.filter(({ registroId }) => registroId === rows[2]!.id || registroId === rows[3]!.id),
    ).toEqual([
      { registroId: rows[2]!.id, estado: "pendiente" },
      { registroId: rows[3]!.id, estado: "pendiente" },
    ]);
  });

  it("files no FechaOperacion on either document when the swap is on the receipt's own day", async () => {
    const { saleId: fs123 } = await sellFs123();
    const { creditSaleId, invoiceSaleId } = await swap(fs123, clockAt("2026-09-30T15:00:00Z"));

    const credit = await altaOf(creditSaleId);
    const invoice = await altaOf(invoiceSaleId);
    expect(credit).not.toHaveProperty("FechaOperacion");
    expect(invoice).not.toHaveProperty("FechaOperacion");
    expect(credit.ImporteTotal).toBe("-9.00");
    expect(invoice.ImporteTotal).toBe("9.00");
  });

  it("swaps a receipt AEAT refused that no fix replaced, queuing its credit and full invoice", async () => {
    const { saleId: fs123 } = await sellFs123();
    await refused(fs123);

    const { creditSaleId, invoiceSaleId } = await swap(fs123);

    const rows = await chain();
    expect(rows.map((row) => [row.saleId, row.tipoFactura, row.importeTotal])).toEqual([
      [fs123, "F2", "9.00"],
      [creditSaleId, "F2", "-9.00"],
      [invoiceSaleId, "F1", "9.00"],
    ]);
    const states = await submissionsInChainOrder();
    expect(states.filter(({ estado }) => estado === "pendiente").map((s) => s.registroId)).toEqual([
      rows[1]!.id,
      rows[2]!.id,
    ]);
  });
});

describe("a refund after the swap", () => {
  it("switch off: offers no fix for FF/12 refused 1112, and a refund opened from FS/123 files one R1 on FF/12", async () => {
    const { fs123, beerBack, invoiceSaleId: ff12 } = await swappedFs123();
    const ff12Record = await refused(ff12);

    expect(putRightFor(await filingCase(ff12Record), { fullInvoiceReplacement: false })).toEqual({
      kind: "none",
      why: "reissued",
    });

    const chipsBack = await giveBack(fs123, "3.00", CHIPS_BACK);

    const r1 = await altaOf(chipsBack);
    expect(r1.TipoFactura).toBe("R1");
    expect(r1.ImporteTotal).toBe("-3.00");
    expect(r1.FacturasRectificadas?.IDFacturaRectificada[0]?.NumSerieFactura).toBe(
      (await altaOf(ff12)).IDFactura.NumSerieFactura,
    );
    expect(await correctivesCounted(fs123)).toEqual([
      { id: beerBack, total: -300 },
      { id: chipsBack, total: -300 },
    ]);
  });

  it("switch on: FF/12 refused 1112 is put right by its R4 through the Fiscal filing page, and a refund opened from FS/123 files an R1 naming the R4", async () => {
    const { fs123, beerBack, invoiceSaleId: ff12 } = await swappedFs123();
    const ff12Record = await refused(ff12);
    expect(putRightFor(await filingCase(ff12Record))).toEqual({
      kind: "replacement-invoice",
    });

    const answer = await replaceThroughFilingPage(ff12Record);
    const replaced = (await answer.json()) as { saleId: string };
    expect(answer.status, JSON.stringify(replaced)).toBe(200);
    const r4 = await altaOf(replaced.saleId);
    expect({ tipo: r4.TipoFactura, modo: r4.TipoRectificativa, total: r4.ImporteTotal }).toEqual({
      tipo: "R4",
      modo: "S",
      total: "6.00",
    });

    const chipsBack = await giveBack(fs123, "3.00", CHIPS_BACK);

    const [stored] = await suite.db
      .select({ correctsSaleId: sales.correctsSaleId })
      .from(sales)
      .where(eq(sales.id, chipsBack));
    expect(stored!.correctsSaleId).toBe(replaced.saleId);
    const r1 = await altaOf(chipsBack);
    expect(r1.TipoFactura).toBe("R1");
    expect(r1.FacturasRectificadas?.IDFacturaRectificada[0]?.NumSerieFactura).toBe(
      r4.IDFactura.NumSerieFactura,
    );
    expect(await correctivesCounted(fs123)).toEqual([
      { id: beerBack, total: -300 },
      { id: chipsBack, total: -300 },
    ]);
  });
});

describe("FF/12's filing case (N16)", () => {
  it("names the receipt FF/12 was made from by the number AEAT holds it under, and FS/123's names none", async () => {
    const { fs123, invoiceSaleId: ff12 } = await swappedFs123();
    const ff12Record = await refused(ff12);
    const fs123Record = await refused(fs123);

    expect((await filingCase(ff12Record)).madeFromReceipt).toBe(
      (await altaOf(fs123)).IDFactura.NumSerieFactura,
    );
    expect((await filingCase(fs123Record)).madeFromReceipt).toBeNull();
  });
});

describe("the receipt refused after the swap (N8)", () => {
  it("is offered the replacement any refused receipt gets, which the Fiscal filing page files, and a refund opened from FS/123 still files an R1 naming FF/12", async () => {
    const { fs123, beerBack, invoiceSaleId: ff12 } = await swappedFs123();
    const fs123Record = await refused(fs123);
    expect(putRightFor(await filingCase(fs123Record))).toEqual({ kind: "replacement-invoice" });

    const answer = await replaceThroughFilingPage(fs123Record);
    const replaced = (await answer.json()) as { saleId: string };
    expect(answer.status, JSON.stringify(replaced)).toBe(200);
    const r5 = await altaOf(replaced.saleId);
    expect({
      tipo: r5.TipoFactura,
      modo: r5.TipoRectificativa,
      total: r5.ImporteTotal,
      names: r5.FacturasRectificadas?.IDFacturaRectificada[0]?.NumSerieFactura,
    }).toEqual({
      tipo: "R5",
      modo: "S",
      total: "9.00",
      names: (await altaOf(fs123)).IDFactura.NumSerieFactura,
    });

    const chipsBack = await giveBack(fs123, "3.00", CHIPS_BACK);

    const [stored] = await suite.db
      .select({ correctsSaleId: sales.correctsSaleId })
      .from(sales)
      .where(eq(sales.id, chipsBack));
    expect(stored!.correctsSaleId).toBe(ff12);
    const r1 = await altaOf(chipsBack);
    expect(r1.TipoFactura).toBe("R1");
    expect(r1.FacturasRectificadas?.IDFacturaRectificada[0]?.NumSerieFactura).toBe(
      (await altaOf(ff12)).IDFactura.NumSerieFactura,
    );
    expect(await correctivesCounted(fs123)).toEqual([
      { id: beerBack, total: -300 },
      { id: chipsBack, total: -300 },
    ]);
  });
});

describe("a credit refused 1112 with its full invoice (N10)", () => {
  /** Every daily close the swap and the replacements could touch, and the year's VAT return. */
  async function totals() {
    return withTransaction(suite.db, async (tx) => {
      const closes = [];
      for (const businessDay of ["2026-09-30", "2026-10-02", "2026-10-03"]) {
        closes.push(
          await computeDailyClose(tx, {
            businessDay,
            timeZone: "Europe/Madrid",
            dayCutover: "05:00",
            cutoverChanges: [],
          }),
        );
      }
      const vatReturn = await computeVatReturn(tx, { year: 2026, period: { kind: "year" } });
      return { closes, vatReturn };
    });
  }

  it("replaces the credit only once AEAT holds the receipt and the full invoice's R4, with an R5 'S' of the credit's negative figures, and refuses correcting that R5", async () => {
    const { saleId: fs123 } = await sellFs123();
    const { creditSaleId: fs140, invoiceSaleId: ff12 } = await swap(fs123);
    await suite.db
      .update(verifactuSubmissions)
      .set({ estado: "aceptado" })
      .where(eq(verifactuSubmissions.registroId, await recordIdOf(fs123)));
    const fs140Record = await refused(fs140);
    const ff12Record = await refused(ff12);
    const before = await chain();
    const totalsBefore = await totals();
    expect(totalsBefore.vatReturn).toMatchObject({
      baseTotal: decimal("8.18"),
      taxTotal: decimal("0.82"),
    });

    expect(putRightFor(await filingCase(fs140Record))).toEqual({ kind: "none", why: "credit" });
    const early = await replaceThroughFilingPage(fs140Record);
    expect(await early.json()).toEqual({
      error: { code: "fiscal.remedy_invalid", params: { registroId: fs140Record } },
    });
    expect(await chain()).toEqual(before);

    const invoiceAnswer = await replaceThroughFilingPage(ff12Record);
    const invoiceReplaced = (await invoiceAnswer.json()) as { saleId: string; registroId: string };
    expect(invoiceAnswer.status, JSON.stringify(invoiceReplaced)).toBe(200);
    const r4 = await altaOf(invoiceReplaced.saleId);
    expect({ tipo: r4.TipoFactura, modo: r4.TipoRectificativa }).toEqual({ tipo: "R4", modo: "S" });
    expect(await totals()).toEqual(totalsBefore);
    expect(putRightFor(await filingCase(fs140Record))).toEqual({ kind: "none", why: "credit" });
    await suite.db
      .update(verifactuSubmissions)
      .set({ estado: "aceptado" })
      .where(eq(verifactuSubmissions.registroId, invoiceReplaced.registroId));

    expect(putRightFor(await filingCase(fs140Record))).toEqual({ kind: "replacement-invoice" });
    const creditAnswer = await replaceThroughFilingPage(fs140Record);
    const creditReplaced = (await creditAnswer.json()) as { saleId: SaleId };
    expect(creditAnswer.status, JSON.stringify(creditReplaced)).toBe(200);
    const credit = await altaOf(fs140);
    const r5 = await altaOf(creditReplaced.saleId);
    expect({
      tipo: r5.TipoFactura,
      modo: r5.TipoRectificativa,
      total: r5.ImporteTotal,
      cuota: r5.CuotaTotal,
      desglose: r5.Desglose,
      rectified: r5.ImporteRectificacion,
      operationDay: r5.FechaOperacion,
      destinatarios: r5.Destinatarios,
      names: r5.FacturasRectificadas?.IDFacturaRectificada[0]?.NumSerieFactura,
    }).toEqual({
      tipo: "R5",
      modo: "S",
      total: "-9.00",
      cuota: credit.CuotaTotal,
      desglose: credit.Desglose,
      rectified: { BaseRectificada: "0.00", CuotaRectificada: "0.00" },
      operationDay: "30-09-2026",
      destinatarios: undefined,
      names: credit.IDFactura.NumSerieFactura,
    });
    expect(validate(r5, { now: REPLACED_DAY.now().instant })).toEqual([]);
    const linesOf = async (saleId: string) =>
      await suite.db
        .select({
          name: saleLines.name,
          quantity: saleLines.quantity,
          vatRate: saleLines.vatRate,
          lineTotal: saleLines.lineTotal,
          lineGross: saleLines.lineGross,
        })
        .from(saleLines)
        .where(eq(saleLines.saleId, saleId))
        .orderBy(saleLines.lineNo);
    expect(await linesOf(creditReplaced.saleId)).toEqual(await linesOf(fs140));
    expect(await linesOf(fs140)).toHaveLength(2);

    expect(await totals()).toEqual(totalsBefore);

    const error = await captureError(() => giveBack(creditReplaced.saleId, "3.00", CHIPS_BACK));
    expect(error).toMatchObject({
      code: "sale.correction_not_admitted",
      params: { reason: "credit" },
    });
  });
});
