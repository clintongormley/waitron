import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { invoiceSeries, nodes, sales, type Database } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  decimal,
  deviceOrigin,
  nodeId as brandNodeId,
  saleId as brandSaleId,
  decimalToCents,
  type NodeId,
  type SaleId,
} from "@waitron/shared";
import { createFakeAeat } from "@waitron/verifactu/testing";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { seedTaxpayerWithSif } from "../test/fixtures.js";
import { staticResolver, steadyClock } from "../test/write-path-fixtures.js";
import { currentSif } from "./registro-sif.js";
import { seedFixtureSif as registerSif } from "../test/sif-fixture.js";
import { verifactuSubmissions } from "./schema/verifactu-submissions.js";
import { verifactuRecords } from "./schema/verifactu-records.js";
import { reconcile, type ReconcileDeps } from "./reconcile.js";
import { VerifactuBackend } from "./backend.js";

/**
 * Which calendar month `reconcile` audits, and what form the date reaches an incident in.
 *
 * Its own file because every seeding helper in `../test/drain-fixtures.ts` stamps a July 2026
 * expedition date, and a period filter tested against rows that all share a month would pass
 * whichever month it selected. This file seeds each row's date itself.
 *
 * A `pendiente` row AEAT has no trace of is in flight rather than a mismatch, so with an empty
 * authority `checked` counts exactly the rows `rowsForPeriod` selected.
 */

const CLOCK_INSTANT = steadyClock.now().instant;

const suite = useVenueDb({ migrations: TEST_MIGRATIONS });

let venue: Awaited<ReturnType<typeof seedTaxpayerWithSif>>;
let nif: string;
let sifId: string;
let sequence: number;

beforeEach(async () => {
  venue = await seedTaxpayerWithSif(suite.db);
  const sif = await suite.db.transaction((tx) => currentSif(tx, venue.nodeId));
  nif = sif.nif;
  sifId = sif.id;
  sequence = 0;
});

/**
 * One alta registro stamped with `fecha` (the stored `YYYY-MM-DD` form), plus its `verifactu_submissions` sidecar.
 * Not routed through `recordSale`, which derives the expedition date from the clock.
 */
async function seedAltaOn(
  db: Database,
  fecha: string,
  node: { nodeId: NodeId; sifId: string } = { nodeId: venue.nodeId, sifId },
): Promise<string> {
  sequence += 1;
  const [series] = await db
    .insert(invoiceSeries)
    .values({ nodeId: node.nodeId, code: `P${String(sequence)}` })
    .returning({ id: invoiceSeries.id });
  const [sale] = await db
    .insert(sales)
    .values({
      source: "device",
      deviceId: venue.deviceId,
      nodeId: node.nodeId,
      seriesId: series!.id,
      invoiceNumber: sequence,
      issuedAt: `${fecha}T19:20:30+01:00`,
      issuedOffsetMinutes: 60,
      total: 0,
      vatBreakdown: [],
      locale: "es",
      invoiceLocales: ["es"],
      fiscalBackend: "verifactu",
      fiscalState: "recorded",
    })
    .returning({ id: sales.id });
  const [registro] = await db
    .insert(verifactuRecords)
    .values({
      source: "device",
      deviceId: venue.deviceId,
      nodeId: node.nodeId,
      sifId: node.sifId,
      saleId: sale!.id,
      secuencia: sequence,
      tipoRegistro: "alta",
      idEmisorFactura: nif,
      numSerieFactura: `P${String(sequence)}/1`,
      fechaExpedicionFactura: fecha,
      nombreRazonEmisor: "Waitron SL",
      tipoFactura: "F2",
      descripcionOperacion: "Venta en establecimiento",
      desglose: [],
      cuotaTotal: "2.10",
      importeTotal: "12.10",
      primerRegistro: true,
      sistemaInformatico: {},
      fechaHoraHusoGenRegistro: new Date(`${fecha}T19:20:30+01:00`),
      offsetMinutos: 60,
      tipoHuella: "01",
      huella: String(sequence).padStart(64, "0"),
      entorno: "production",
    })
    .returning({ id: verifactuRecords.id });
  await db.insert(verifactuSubmissions).values({ registroId: registro!.id });
  return registro!.id;
}

/** An AEAT that holds nothing at all, so every seeded row reads as absent. */
function depsAgainstEmptyAeat(): ReconcileDeps {
  const aeat = createFakeAeat({ serverNow: new Date("2027-02-01T00:00:00Z") });
  return {
    db: suite.db,
    resolveClient: staticResolver(aeat.client()),
    clock: steadyClock,
  };
}

/** How many registros the engine's own prefix comparison matches, asked directly — the control
 * that says a period expression CAN select nothing, so a `checked: 0` above is a real answer. */
async function rowsMatchingPrefix(prefix: string): Promise<number> {
  const { rows } = await suite.db.execute<{ count: number }>(
    sql`select count(*) as count from verifactu_records
        where substr(fecha_expedicion_factura, 1, 7) = ${prefix}`,
  );
  return rows[0]!.count;
}

describe("reconcile — which calendar month the audit selects", () => {
  it("separates a December period from the January that follows it", async () => {
    await seedAltaOn(suite.db, "2026-12-31");
    await seedAltaOn(suite.db, "2027-01-01");

    // Each period finds its own row and only its own.
    expect((await reconcile(depsAgainstEmptyAeat(), { year: "2026", month: "12" })).checked).toBe(
      1,
    );
    expect((await reconcile(depsAgainstEmptyAeat(), { year: "2027", month: "01" })).checked).toBe(
      1,
    );

    // The control in the other direction, and the one that matters: a filter that compared the
    // MONTH alone would answer 1 here, because January 2027 is in the table.
    expect((await reconcile(depsAgainstEmptyAeat(), { year: "2026", month: "01" })).checked).toBe(
      0,
    );
    // …and a filter that compared the YEAR alone would answer 1 here, because December 2026 is.
    expect((await reconcile(depsAgainstEmptyAeat(), { year: "2026", month: "11" })).checked).toBe(
      0,
    );
  });

  it("finds a single-digit month through the caller's unpadded spelling and the padded one alike", async () => {
    await seedAltaOn(suite.db, "2026-07-05");

    // The stored month is zero-padded, so the unpadded caller spelling only works because
    // `reconcile` normalizes it before building the filter.
    expect((await reconcile(depsAgainstEmptyAeat(), { year: "2026", month: "07" })).checked).toBe(
      1,
    );
    expect((await reconcile(depsAgainstEmptyAeat(), { year: "2026", month: "7" })).checked).toBe(1);

    // The control that says the normalization is what did that work, asked of the engine directly:
    // the unpadded prefix matches nothing, the padded one matches the row.
    expect(await rowsMatchingPrefix("2026-7")).toBe(0);
    expect(await rowsMatchingPrefix("2026-07")).toBe(1);
  });

  it("finds a January row through a two-digit month that starts with a zero", async () => {
    await seedAltaOn(suite.db, "2026-01-09");
    expect((await reconcile(depsAgainstEmptyAeat(), { year: "2026", month: "01" })).checked).toBe(
      1,
    );
    expect((await reconcile(depsAgainstEmptyAeat(), { year: "2026", month: "1" })).checked).toBe(1);
  });
});

describe("reconcile — a sale filed with an earlier sale day", () => {
  it("audits the invoice under the sale day's month, not the issue day's", async () => {
    const backend = new VerifactuBackend({
      deploymentEnvironment: "production",
      clock: steadyClock,
      db: suite.db,
    });
    const saleId = brandSaleId("b1111111-1111-4111-8111-111111111111");
    // 09:10 on 1 April at +01:00, for a sale on 31 March.
    const issuedAt = new Date("2026-04-01T08:10:00Z");
    await suite.db.transaction(async (tx) => {
      await tx.insert(sales).values({
        id: saleId,
        source: "device",
        deviceId: venue.deviceId,
        nodeId: venue.nodeId,
        seriesId: venue.seriesId,
        invoiceNumber: 1,
        issuedAt: issuedAt.toISOString(),
        issuedOffsetMinutes: 60,
        total: 0,
        vatBreakdown: [],
        locale: "es",
        invoiceLocales: ["es"],
        fiscalBackend: "verifactu",
        fiscalState: "recorded",
      });
      await backend.recordSale(
        tx,
        {
          origin: deviceOrigin(venue.deviceId),
          nodeId: venue.nodeId,
          saleId,
          seriesId: venue.seriesId,
          seriesCode: "A",
          invoiceNumber: 1,
          issuedAt,
          offsetMinutes: 60,
          descriptionOfOperation: "Venta en establecimiento",
          total: decimal("12.10"),
          vatBreakdown: [{ rate: decimal("21.00"), base: decimal("10.00"), tax: decimal("2.10") }],
          counterparty: null,
        },
        { operationDate: "2026-03-31" },
      );
    });

    expect((await reconcile(depsAgainstEmptyAeat(), { year: "2026", month: "03" })).checked).toBe(
      1,
    );
    // The control: the issue day's month, which the record's own issue date names.
    expect(await rowsMatchingPrefix("2026-04")).toBe(1);
    expect((await reconcile(depsAgainstEmptyAeat(), { year: "2026", month: "04" })).checked).toBe(
      0,
    );
  });
});

describe("reconcile — a refund by differences issued in a later month than its sale", () => {
  it("looks the refund up under the sale's month, beside the sale", async () => {
    const backend = new VerifactuBackend({
      deploymentEnvironment: "production",
      clock: steadyClock,
      db: suite.db,
    });
    const receiptId = brandSaleId("b2222222-2222-4222-8222-222222222222");
    const refundId = brandSaleId("b3333333-3333-4333-8333-333333333333");
    const onOneRate = (sign: "" | "-") => ({
      total: decimal(`${sign}12.10`),
      vatBreakdown: [
        { rate: decimal("21.00"), base: decimal(`${sign}10.00`), tax: decimal(`${sign}2.10`) },
      ],
    });
    const issue = async (
      id: SaleId,
      invoiceNumber: number,
      issuedAt: Date,
      amounts: ReturnType<typeof onOneRate>,
      correction?: { correctsSaleId: SaleId; operationDate: string },
    ) =>
      suite.db.transaction(async (tx) => {
        await tx.insert(sales).values({
          id,
          source: "device",
          deviceId: venue.deviceId,
          nodeId: venue.nodeId,
          seriesId: venue.seriesId,
          invoiceNumber,
          issuedAt: issuedAt.toISOString(),
          issuedOffsetMinutes: 60,
          total: decimalToCents(amounts.total),
          vatBreakdown: amounts.vatBreakdown,
          locale: "es",
          invoiceLocales: ["es"],
          fiscalBackend: "verifactu",
          fiscalState: "recorded",
          ...(correction !== undefined && {
            correctsSaleId: correction.correctsSaleId,
            correctionReason: "article_80" as const,
          }),
        });
        const sale = {
          origin: deviceOrigin(venue.deviceId),
          nodeId: venue.nodeId,
          saleId: id,
          seriesId: venue.seriesId,
          seriesCode: "A",
          invoiceNumber,
          issuedAt,
          offsetMinutes: 60,
          descriptionOfOperation: "Venta en establecimiento",
          ...amounts,
          counterparty: null,
        };
        if (correction === undefined) await backend.recordSale(tx, sale);
        else await backend.recordCorrection(tx, sale, { ...correction, reason: "article_80" });
      });
    await issue(receiptId, 1, new Date("2026-11-30T20:00:00Z"), onOneRate(""));
    await issue(refundId, 2, new Date("2026-12-01T10:00:00Z"), onOneRate("-"), {
      correctsSaleId: receiptId,
      operationDate: "2026-11-30",
    });

    const checked = async (month: string) =>
      (await reconcile(depsAgainstEmptyAeat(), { year: "2026", month })).checked;
    expect(await checked("11")).toBe(2);
    // The control: the refund's own issue date does name December.
    expect(await rowsMatchingPrefix("2026-12")).toBe(1);
    expect(await checked("12")).toBe(0);
  });
});

describe("reconcile — the boxes a period's check covers", () => {
  it("a period's check includes the records of the box this one took over from", async () => {
    const [inserted] = await suite.db
      .insert(nodes)
      .values({ name: "Spare" })
      .returning({ id: nodes.id });
    const node = { id: brandNodeId(inserted!.id) };
    const spare = await suite.db.transaction((tx) =>
      registerSif(tx, { nodeId: node.id, nif, idSistemaInformatico: "WT" }),
    );
    await seedAltaOn(suite.db, "2026-06-30");
    await seedAltaOn(suite.db, "2026-07-01");
    await seedAltaOn(suite.db, "2026-07-02", { nodeId: node.id, sifId: spare.id });
    const scoped = (historyNodeIds: readonly string[]): ReconcileDeps => ({
      ...depsAgainstEmptyAeat(),
      scope: { nodeId: node.id, taxpayerId: nif, environment: "production", historyNodeIds },
    });

    const taken = scoped([node.id, venue.nodeId]);
    expect((await reconcile(taken, { year: "2026", month: "07" })).checked).toBe(2);
    expect((await reconcile(taken, { year: "2026", month: "06" })).checked).toBe(1);

    // The control: the same box, its own records alone.
    const own = scoped([node.id]);
    expect((await reconcile(own, { year: "2026", month: "07" })).checked).toBe(1);
    expect((await reconcile(own, { year: "2026", month: "06" })).checked).toBe(0);
  });
});

describe("reconcile — the date form an incident carries", () => {
  it("reports the expedition date in AEAT's own DD-MM-YYYY, not the stored YYYY-MM-DD", async () => {
    const registroId = await seedAltaOn(suite.db, "2026-07-05");
    // Already re-submitted once by an earlier sweep, so this `noTrace` escalates to an incident
    // carrying the `IDFactura` triple.
    await suite.db.execute(sql`
      update verifactu_submissions set estado = 'aceptado', reconciled_resubmit_at = ${CLOCK_INSTANT.toISOString()}
      where registro_id = ${registroId}
    `);

    const result = await reconcile(depsAgainstEmptyAeat(), { year: "2026", month: "07" });
    expect(result.noTrace.map((m) => m.recordId)).toEqual([registroId]);
    expect(result.incidentsRaised).toBe(1);

    const { rows } = await suite.db.execute<{ code: string; params: unknown }>(
      sql`select code, params from incidents`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.code).toBe("fiscal.reconcile_no_trace");
    const params = (
      typeof rows[0]!.params === "string"
        ? (JSON.parse(rows[0]!.params) as Record<string, unknown>)
        : (rows[0]!.params as Record<string, unknown>)
    ).fechaExpedicionFactura;
    // AEAT's own `DD-MM-YYYY`, not our storage spelling.
    expect(params).toBe("05-07-2026");
  });
});
