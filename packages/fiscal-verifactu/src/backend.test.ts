import { eq, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { StatementSync } from "node:sqlite";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { observeSubmissionChanges } from "../test/submission-changes.js";
import { recordSale } from "@waitron/core";
import {
  captureError,
  invoiceSeries,
  sales,
  withTransaction,
  writeNodeMembership,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import type {
  CorrectionRequest,
  Counterparty,
  SaleForFiscalRecord,
  TrustedClock,
} from "@waitron/fiscal";
import { AppError, deviceOrigin, jobOrigin } from "@waitron/shared";
import type { DeviceId, NodeId, SaleId, SeriesId } from "@waitron/shared";
import {
  MONEY_SCALE,
  decimal,
  decimalToCents,
  divideDecimal,
  multiplyDecimal,
  nodeId as brandNodeId,
  saleId as brandSaleId,
  seriesId as brandSeriesId,
  sumDecimals,
} from "@waitron/shared";
import { computeHuella, serializeEnvio, validate } from "@waitron/verifactu";
import type { RegistroAlta } from "@waitron/verifactu";
import { VerifactuBackend } from "./backend.js";
import { appendToChain } from "./chain.js";
import { decodeRegistroRow, fromRegistroRow } from "./registro-row.js";
import { currentSif } from "./registro-sif.js";
import { PRODUCER_PENDING, SOFTWARE_IDENTITY } from "./software-identity.js";
import { verifactuSubmissions } from "./schema/verifactu-submissions.js";
import { verifactuRecords } from "./schema/verifactu-records.js";
import { seedTaxpayerWithSif } from "../test/fixtures.js";
import { seedFixtureSif } from "../test/sif-fixture.js";
import {
  fixedVersionOf,
  refusedByAeat,
  saleInput,
  steadyClock,
} from "../test/write-path-fixtures.js";

let backend: VerifactuBackend;
let deviceId: DeviceId;
let nodeId: NodeId;
let seriesId: SeriesId;

const suite = useVenueDb({ migrations: TEST_MIGRATIONS });

beforeEach(async () => {
  ({ deviceId, nodeId, seriesId } = await seedTaxpayerWithSif(suite.db));
  backend = new VerifactuBackend({
    deploymentEnvironment: "production",
    clock: steadyClock,
    db: suite.db,
  });
});

async function sell(overrides: Partial<Parameters<typeof saleInput>[0]> = {}) {
  return withTransaction(suite.db, async (tx) => {
    return recordSale(tx, backend, saleInput({ nodeId, seriesId, ...overrides }));
  });
}

/** Each record's stored source and device, by record type. */
async function storedOrigins(saleId: string) {
  const { rows } = await suite.db.execute<{
    tipo_registro: string;
    source: string | null;
    device_id: string | null;
  }>(sql`
    select tipo_registro, source, device_id from verifactu_records
    where sale_id = ${saleId} order by secuencia
  `);
  return rows;
}

describe("id", () => {
  it("identifies itself as the verifactu backend", () => {
    expect(backend.id).toBe("verifactu");
  });
});

describe("receiptQrText", () => {
  it("supplies AEAT's caption above the QR and the Veri*Factu legend under it, untranslated", () => {
    expect(backend.receiptQrText).toEqual({ caption: "QR tributario:", legend: "VERI*FACTU" });
  });
});

describe("zero-rate sales", () => {
  it("files the existing zero-rate product treatment as S1 with a zero cuota", async () => {
    const { saleId } = await withTransaction(suite.db, async (tx) => {
      return recordSale(
        tx,
        backend,
        saleInput({
          origin: deviceOrigin(deviceId),
          nodeId,
          seriesId,
          total: "5.00",
          lines: [
            {
              lineNo: 1,
              name: "Producto sin impuestos",
              descriptions: { "es-ES": "Producto sin impuestos" },
              quantity: "1",
              unitPrice: "5.00",
              vatRate: "0.00",
              lineTotal: "5.00",
            },
          ],
          settlement: {
            kind: "immediate",
            tenders: [
              {
                method: "cash",
                amount: "5.00",
                tipAmount: "0.00",
                settledAt: new Date("2026-03-01T12:05:00.000Z"),
              },
            ],
          },
        }),
      );
    });

    const [row] = await suite.db
      .select({
        desglose: verifactuRecords.desglose,
        cuotaTotal: verifactuRecords.cuotaTotal,
      })
      .from(verifactuRecords)
      .where(eq(verifactuRecords.saleId, saleId));
    expect(row).toEqual({
      cuotaTotal: "0.00",
      desglose: [
        expect.objectContaining({
          CalificacionOperacion: "S1",
          BaseImponibleOimporteNoSujeto: "5.00",
          TipoImpositivo: "0.00",
          CuotaRepercutida: "0.00",
        }),
      ],
    });
  });
});

describe("the VAT regime on each filed line", () => {
  it("files every line of a sale under the general regime, ClaveRegimen 01", async () => {
    const { saleId } = await sell();
    const [row] = await suite.db
      .select({ desglose: verifactuRecords.desglose })
      .from(verifactuRecords)
      .where(eq(verifactuRecords.saleId, saleId));
    const desglose = row!.desglose as { ClaveRegimen?: string }[];
    expect(desglose.map((line) => line.ClaveRegimen)).toEqual(["01", "01"]);
  });
});

describe("registerNode", () => {
  it("reports the node's live SIF registration", async () => {
    const registration = await withTransaction(suite.db, (tx) => backend.registerNode(tx, nodeId));
    expect(registration.backend).toBe("verifactu");
    expect(registration.nodeId).toBe(nodeId);
    expect(registration.registrationId).toContain("WT");
  });

  it("throws the structured sif.not_registered error for a node with no live SIF", async () => {
    const neverProvisioned = brandNodeId("00000000-0000-4000-8000-000000000000");
    await expect(
      withTransaction(suite.db, (tx) => backend.registerNode(tx, neverProvisioned)),
    ).rejects.toMatchObject({ code: "sif.not_registered" });
  });
});

describe("the taxpayer every record is filed as", () => {
  it("refuses to file when the taxpayer table is empty, loudly and without a domain code", async () => {
    // Filing under a blank or guessed issuer name is unrepairable, so it must fail — as a plain
    // `Error`, since nothing an operator does at a till can fix it.
    await suite.db.execute(sql`delete from taxpayer`);
    const error = await captureError(() =>
      withTransaction(suite.db, async (tx) => {
        return recordSale(tx, backend, saleInput({ nodeId, seriesId }));
      }),
    );
    expect(error).not.toBeInstanceOf(AppError);
    expect((error as Error).message).toContain("taxpayer is empty");
  });
});

describe("the software block", () => {
  async function storedRecord(saleId: string) {
    const [row] = await suite.db
      .select({
        sistemaInformatico: verifactuRecords.sistemaInformatico,
        idEmisorFactura: verifactuRecords.idEmisorFactura,
        nombreRazonEmisor: verifactuRecords.nombreRazonEmisor,
      })
      .from(verifactuRecords)
      .where(eq(verifactuRecords.saleId, saleId));
    return row!;
  }

  it("files the owner's answers and the build's version", async () => {
    const { saleId } = await sell();
    const row = await storedRecord(saleId);
    expect(row.sistemaInformatico).toMatchObject({
      NombreSistemaInformatico: "Waitron",
      Version: "0.0.0-dev",
      TipoUsoPosibleSoloVerifactu: "S",
      TipoUsoPosibleMultiOT: "N",
      IndicadorMultiplesOT: "N",
      NombreRazon: "Waitron SL",
      NIF: row.idEmisorFactura,
    });
  });

  it("names the producer, and only in the software block", async () => {
    backend = new VerifactuBackend({
      deploymentEnvironment: "production",
      clock: steadyClock,
      db: suite.db,
      identity: {
        ...SOFTWARE_IDENTITY,
        onlyVerifactu: "N",
        multipleTaxpayersPossible: "S",
        multipleTaxpayersNow: "N",
        producer: { name: "Producer Person", nif: "12345678Z" },
      },
    });
    const { saleId } = await sell();
    const row = await storedRecord(saleId);
    expect(row.sistemaInformatico).toMatchObject({
      NombreRazon: "Producer Person",
      NIF: "12345678Z",
      TipoUsoPosibleSoloVerifactu: "N",
      TipoUsoPosibleMultiOT: "S",
      IndicadorMultiplesOT: "N",
    });
    const sif = await withTransaction(suite.db, (tx) => currentSif(tx, nodeId));
    expect(row.idEmisorFactura).toBe(sif.nif);
    expect(row.idEmisorFactura).not.toBe("12345678Z");
    expect(row.nombreRazonEmisor).toBe("Waitron SL");
  });

  it("files several taxpayers now when the software says so", async () => {
    backend = new VerifactuBackend({
      deploymentEnvironment: "production",
      clock: steadyClock,
      db: suite.db,
      identity: {
        ...SOFTWARE_IDENTITY,
        multipleTaxpayersPossible: "S",
        multipleTaxpayersNow: "S",
        producer: PRODUCER_PENDING,
      },
    });
    const { saleId } = await sell();
    const row = await storedRecord(saleId);
    expect(row.sistemaInformatico).toMatchObject({
      TipoUsoPosibleMultiOT: "S",
      IndicadorMultiplesOT: "S",
    });
  });
});

describe("the source and device on each record", () => {
  it("files a sale's alta with the sale's source and device", async () => {
    const { saleId } = await sell({ origin: deviceOrigin(deviceId) });
    expect(await storedOrigins(saleId)).toEqual([
      { tipo_registro: "alta", source: "device", device_id: deviceId },
    ]);
  });

  it("files a demo seed sale's alta with no device", async () => {
    const { saleId } = await sell({ origin: jobOrigin("demo_seed") });
    expect(await storedOrigins(saleId)).toEqual([
      { tipo_registro: "alta", source: "demo_seed", device_id: null },
    ]);
  });

  it("copies the original alta's source and device onto a void's anulación", async () => {
    const { saleId } = await sell({ origin: deviceOrigin(deviceId) });
    await withTransaction(suite.db, (tx) => backend.recordVoid(tx, saleId, "staff error", nodeId));
    expect(await storedOrigins(saleId)).toEqual([
      { tipo_registro: "alta", source: "device", device_id: deviceId },
      { tipo_registro: "anulacion", source: "device", device_id: deviceId },
    ]);
  });

  it("copies a job-origin alta's source, with no device, onto its anulación", async () => {
    const { saleId } = await sell({ origin: jobOrigin("readiness_test") });
    await withTransaction(suite.db, (tx) => backend.recordVoid(tx, saleId, "staff error", nodeId));
    expect(await storedOrigins(saleId)).toEqual([
      { tipo_registro: "alta", source: "readiness_test", device_id: null },
      { tipo_registro: "anulacion", source: "readiness_test", device_id: null },
    ]);
  });
});

it("notifies the drain when a sale queues a record, but not when the sale rolls back", async () => {
  const changes = await observeSubmissionChanges(suite.db);
  await expect(
    withTransaction(suite.db, async (tx) => {
      await recordSale(tx, backend, saleInput({ nodeId, seriesId }));
      expect(changes).toEqual([]);
      throw new Error("deliberate rollback");
    }),
  ).rejects.toThrow("deliberate rollback");
  expect(changes).toEqual([]);

  await sell();
  expect(changes).toEqual(["sales", "fiscal_submission_queued"]);
});

describe("recordVoid", () => {
  it("throws fiscal.sale_not_recorded for a sale with no prior alta", async () => {
    await expect(
      withTransaction(suite.db, (tx) =>
        backend.recordVoid(
          tx,
          "00000000-0000-4000-8000-000000000000" as never,
          "staff error",
          nodeId,
        ),
      ),
    ).rejects.toMatchObject({ code: "fiscal.sale_not_recorded" });
  });

  it("appends an anulación referencing the original alta's own identity", async () => {
    const { saleId } = await sell();
    const changes = await observeSubmissionChanges(suite.db);
    const ref = await withTransaction(suite.db, (tx) =>
      backend.recordVoid(tx, saleId, "staff error", nodeId),
    );
    expect(ref.backend).toBe("verifactu");
    expect(ref.state).toBe("pending");
    expect(changes).toEqual(["fiscal_submission_queued"]);

    const rows = await suite.db.select().from(verifactuRecords);
    const alta = rows.find((row) => row.tipoRegistro === "alta");
    const anulacion = rows.find((row) => row.tipoRegistro === "anulacion");
    expect(anulacion?.idEmisorFactura).toBe(alta?.idEmisorFactura);
    expect(anulacion?.numSerieFactura).toBe("A/1");
    expect(anulacion?.secuencia).toBe(2);
    // A `RegistroAnulacion` has no amounts, so the row carries NULL, never "0.00".
    expect(anulacion?.cuotaTotal).toBeNull();
    expect(anulacion?.importeTotal).toBeNull();

    const [sidecar] = await suite.db
      .select()
      .from(verifactuSubmissions)
      .where(eq(verifactuSubmissions.registroId, anulacion!.id));
    expect(sidecar?.estado).toBe("pendiente");
  });

  it("a cancellation of another box's sale is chained on the issuing box, citing the original", async () => {
    const { saleId } = await sell({ origin: deviceOrigin(deviceId) });
    await answer(saleId, "aceptado");
    const m2 = await seedTaxpayerWithSif(suite.db);
    const m2Sif = await withTransaction(suite.db, (tx) => currentSif(tx, m2.nodeId));

    await withTransaction(suite.db, (tx) =>
      backend.recordVoid(tx, saleId, "staff error", m2.nodeId),
    );

    const rows = await suite.db
      .select()
      .from(verifactuRecords)
      .where(eq(verifactuRecords.saleId, saleId));
    const alta = rows.find((row) => row.tipoRegistro === "alta")!;
    const anulacion = rows.find((row) => row.tipoRegistro === "anulacion")!;
    expect(alta.nodeId).toBe(nodeId);
    expect({
      nodeId: anulacion.nodeId,
      sifId: anulacion.sifId,
      secuencia: anulacion.secuencia,
    }).toEqual({ nodeId: m2.nodeId, sifId: m2Sif.id, secuencia: 1 });
    expect({
      idEmisorFactura: anulacion.idEmisorFactura,
      numSerieFactura: anulacion.numSerieFactura,
      fechaExpedicionFactura: anulacion.fechaExpedicionFactura,
      source: anulacion.source,
      deviceId: anulacion.deviceId,
    }).toEqual({
      idEmisorFactura: alta.idEmisorFactura,
      numSerieFactura: alta.numSerieFactura,
      fechaExpedicionFactura: alta.fechaExpedicionFactura,
      source: alta.source,
      deviceId: alta.deviceId,
    });
    // The two boxes carry different NIFs here, so the cited issuer is the original's, not M2's.
    expect(alta.idEmisorFactura).not.toBe(m2Sif.nif);
  });

  /** Everything a cancellation would write. */
  const written = () =>
    suite.db.all(sql`select (select count(*) from verifactu_records) as records,
      (select count(*) from verifactu_submissions) as submissions`)[0];

  async function answer(saleId: string, estado: string) {
    await suite.db.run(sql`update verifactu_submissions set estado = ${estado}
      where registro_id in (select id from verifactu_records where sale_id = ${saleId})`);
  }

  it("refuses another box's receipt AEAT has not answered, writing nothing", async () => {
    const { saleId } = await sell();
    const m2 = await seedTaxpayerWithSif(suite.db);
    const before = written();

    await expect(
      withTransaction(suite.db, (tx) => backend.recordVoid(tx, saleId, "staff error", m2.nodeId)),
    ).rejects.toMatchObject({ code: "fiscal.original_unanswered", params: { saleId } });
    expect(written()).toEqual(before);
  });

  it.each(["aceptado", "aceptado_con_errores"])(
    "cancels another box's receipt once AEAT has answered it (%s)",
    async (estado) => {
      const { saleId } = await sell();
      const m2 = await seedTaxpayerWithSif(suite.db);
      await answer(saleId, estado);

      const ref = await withTransaction(suite.db, (tx) =>
        backend.recordVoid(tx, saleId, "staff error", m2.nodeId),
      );
      expect(ref.state).toBe("pending");
    },
  );

  /** Opens a new installation on this same box, as a producer change does. */
  async function openNewInstallation() {
    await withTransaction(suite.db, async (tx) => {
      const { nif, idSistemaInformatico } = await currentSif(tx, nodeId);
      await seedFixtureSif(tx, { nodeId, nif, idSistemaInformatico });
    });
  }

  it.each(["pendiente", "enviando", "retenido", "detenido"])(
    "refuses this box's receipt from an earlier installation AEAT has not answered (%s), writing nothing",
    async (estado) => {
      const { saleId } = await sell();
      await answer(saleId, estado);
      await openNewInstallation();
      const before = written();

      await expect(
        withTransaction(suite.db, (tx) => backend.recordVoid(tx, saleId, "staff error", nodeId)),
      ).rejects.toMatchObject({ code: "fiscal.original_unanswered", params: { saleId } });
      expect(written()).toEqual(before);
    },
  );

  async function refuse(saleId: string, codigo: string | null) {
    await suite.db
      .run(sql`update verifactu_submissions set estado = 'rechazado', codigo_error = ${codigo}
      where registro_id in (select id from verifactu_records where sale_id = ${saleId})`);
  }

  it.each(["1112", "1100", "3000", null])(
    "refuses this box's own receipt AEAT refused (%s), writing nothing",
    async (codigo) => {
      const { saleId } = await sell();
      await refuse(saleId, codigo);
      const before = written();

      await expect(
        withTransaction(suite.db, (tx) => backend.recordVoid(tx, saleId, "staff error", nodeId)),
      ).rejects.toMatchObject({ code: "fiscal.original_refused", params: { saleId } });
      expect(written()).toEqual(before);
    },
  );

  it("refuses another box's receipt AEAT refused, writing nothing", async () => {
    const { saleId } = await sell();
    await refuse(saleId, "1112");
    const m2 = await seedTaxpayerWithSif(suite.db);
    const before = written();

    await expect(
      withTransaction(suite.db, (tx) => backend.recordVoid(tx, saleId, "staff error", m2.nodeId)),
    ).rejects.toMatchObject({ code: "fiscal.original_refused", params: { saleId } });
    expect(written()).toEqual(before);
  });

  it("refuses this box's receipt from an earlier installation AEAT refused, writing nothing", async () => {
    const { saleId } = await sell();
    await refuse(saleId, "1112");
    await openNewInstallation();
    const before = written();

    await expect(
      withTransaction(suite.db, (tx) => backend.recordVoid(tx, saleId, "staff error", nodeId)),
    ).rejects.toMatchObject({ code: "fiscal.original_refused", params: { saleId } });
    expect(written()).toEqual(before);
  });

  it.each(["aceptado", "aceptado_con_errores"])(
    "cancels this box's own receipt AEAT answered %s",
    async (estado) => {
      const { saleId } = await sell();
      await answer(saleId, estado);

      const ref = await withTransaction(suite.db, (tx) =>
        backend.recordVoid(tx, saleId, "staff error", nodeId),
      );
      expect(ref.state).toBe("pending");
    },
  );

  it.each([
    ["accepted", "aceptado", null],
    ["not yet submitted", null, null],
  ])(
    "cancels this box's own receipt AEAT refused while a fixed version of it is %s",
    async (_, estado, codigo) => {
      const { saleId } = await sell();
      await refuse(saleId, "1100");
      await fixedVersionOf(suite.db, nodeId, saleId, estado, codigo);

      const ref = await withTransaction(suite.db, (tx) =>
        backend.recordVoid(tx, saleId, "staff error", nodeId),
      );
      expect(ref.state).toBe("pending");
    },
  );

  it.each([
    ["refused", "rechazado", "1100", "1100"],
    ["refused", "rechazado", "1100", "3000"],
    ["accepted", "aceptado", null, "1100"],
    ["accepted with errors", "aceptado_con_errores", null, "1100"],
    ["refused as a duplicate", "rechazado", "3000", "1100"],
  ])(
    "refuses this box's own receipt %s and then refused once fixed (%s %s, fixed %s)",
    async (_, estado, codigo, fixedCodigo) => {
      const { saleId } = await sell();
      await suite.db
        .run(sql`update verifactu_submissions set estado = ${estado}, codigo_error = ${codigo}
        where registro_id in (select id from verifactu_records where sale_id = ${saleId})`);
      await fixedVersionOf(suite.db, nodeId, saleId, "rechazado", fixedCodigo);

      await expect(
        withTransaction(suite.db, (tx) => backend.recordVoid(tx, saleId, "staff error", nodeId)),
      ).rejects.toMatchObject({ code: "fiscal.original_refused", params: { saleId } });
    },
  );

  it("cancels this box's receipt from an earlier installation once AEAT has answered it", async () => {
    const { saleId } = await sell();
    await answer(saleId, "aceptado");
    await openNewInstallation();

    const ref = await withTransaction(suite.db, (tx) =>
      backend.recordVoid(tx, saleId, "staff error", nodeId),
    );
    expect(ref.state).toBe("pending");
  });

  it.each(["pendiente", "enviando", "retenido", "detenido"])(
    "cancels this box's own receipt AEAT has not answered (%s)",
    async (estado) => {
      const { saleId } = await sell();
      await answer(saleId, estado);

      const ref = await withTransaction(suite.db, (tx) =>
        backend.recordVoid(tx, saleId, "staff error", nodeId),
      );
      expect(ref.state).toBe("pending");
    },
  );
});

/**
 * `FechaExpedicionFacturaAnulada` must come back as the stored calendar day for any offset. +13:00
 * crosses midnight from a noon-UTC anchor. -12:00 only reaches midnight from noon, so it catches a
 * midnight-UTC anchor with no offset taken off. The sale is recorded at the fixture's +01:00 and the
 * venue's zone is changed before the void, so only the void reads the extreme offset.
 */
describe("recordVoid — date reconstruction", () => {
  function utcClock(): TrustedClock {
    return {
      now: () => ({
        instant: new Date("2026-03-01T13:05:00Z"),
        offsetMinutes: 0,
        confident: true,
        confidence: "anchored",
        anchorAgeSeconds: 0,
      }),
      anchor: () => {
        throw new Error("utcClock: anchor() is not used by recordVoid");
      },
      currentAnchor: () => null,
    };
  }

  async function setVenueZone(timeZone: string): Promise<void> {
    await suite.db.execute(
      sql`update settings set doc = json_set(doc, '$.timeZone', ${timeZone}) where module = 'business_day'`,
    );
  }

  it("reconstructs the annulled invoice's calendar day exactly at +13:00", async () => {
    const { saleId } = await sell();
    await setVenueZone("Pacific/Tongatapu");
    const voidBackend = new VerifactuBackend({
      deploymentEnvironment: "production",
      clock: utcClock(),
      db: suite.db,
    });
    await withTransaction(suite.db, (tx) =>
      voidBackend.recordVoid(tx, saleId, "staff error", nodeId),
    );

    const rows = await suite.db
      .select()
      .from(verifactuRecords)
      .where(eq(verifactuRecords.saleId, saleId));
    const alta = rows.find((row) => row.tipoRegistro === "alta");
    const anulacion = rows.find((row) => row.tipoRegistro === "anulacion");
    expect(anulacion?.fechaExpedicionFactura).toBe(alta?.fechaExpedicionFactura);
  });

  it("reconstructs the annulled invoice's calendar day exactly at -12:00", async () => {
    const { saleId } = await sell();
    await setVenueZone("Etc/GMT+12");
    const voidBackend = new VerifactuBackend({
      deploymentEnvironment: "production",
      clock: utcClock(),
      db: suite.db,
    });
    await withTransaction(suite.db, (tx) =>
      voidBackend.recordVoid(tx, saleId, "staff error", nodeId),
    );

    const rows = await suite.db
      .select()
      .from(verifactuRecords)
      .where(eq(verifactuRecords.saleId, saleId));
    const alta = rows.find((row) => row.tipoRegistro === "alta");
    const anulacion = rows.find((row) => row.tipoRegistro === "anulacion");
    expect(anulacion?.fechaExpedicionFactura).toBe(alta?.fechaExpedicionFactura);
  });
});

describe("recordCorrection — refusals", () => {
  // Both cases assert a REFUSAL that happens before `appendToChain` runs at all — the
  // original-registro lookup and the F2 gate — so neither exercises the chain append. That path,
  // and the five-callers-started-together case, are `correction-path.e2e.test.ts`'s.

  /** A minimal corrective `SaleForFiscalRecord`. Its own fields are never read on the refusal
   * paths below (both throw before assembling anything from `sale`), but a well-formed value keeps
   * the call type-correct. */
  function correctiveSale(): SaleForFiscalRecord {
    return {
      origin: deviceOrigin(deviceId),
      nodeId,
      saleId: brandSaleId("33333333-3333-4333-8333-333333333333"),
      seriesId,
      seriesCode: "R",
      invoiceNumber: 1,
      issuedAt: new Date("2026-03-02T12:05:00.000Z"),
      offsetMinutes: 60,
      descriptionOfOperation: "Rectificacion por diferencias",
      total: decimal("-12.10"),
      vatBreakdown: [{ rate: decimal("21.00"), base: decimal("-10.00"), tax: decimal("-2.10") }],
      counterparty: null,
    };
  }

  it("throws fiscal.sale_not_recorded when the sale being corrected has no prior alta", async () => {
    const neverRecorded = brandSaleId("00000000-0000-4000-8000-000000000000");
    await expect(
      withTransaction(suite.db, (tx) =>
        backend.recordCorrection(tx, correctiveSale(), {
          correctsSaleId: neverRecorded,
          reason: "article_80",
        }),
      ),
    ).rejects.toMatchObject({
      code: "fiscal.sale_not_recorded",
      params: { saleId: neverRecorded },
    });
  });

  it("refuses to correct a full invoice (F1) when the corrective names no customer", async () => {
    const original = brandSaleId("44444444-4444-4444-8444-444444444444");
    await withTransaction(suite.db, async (tx) => {
      await tx.insert(sales).values({
        id: original,
        source: "device",
        deviceId,
        nodeId,
        seriesId,
        invoiceNumber: 500,
        issuedAt: "2026-03-01T12:05:00.000Z",
        issuedOffsetMinutes: 60,
        total: 0,
        // `[]`: this suite asserts against the registro, not the sales row's breakdown.
        vatBreakdown: [],
        locale: "es-ES",
        invoiceLocales: ["es-ES"],
        fiscalBackend: "verifactu",
        fiscalState: "recorded",
      });
      await backend.recordSale(tx, {
        origin: deviceOrigin(deviceId),
        nodeId,
        saleId: original,
        seriesId,
        seriesCode: "A",
        invoiceNumber: 500,
        issuedAt: new Date("2026-03-01T12:05:00.000Z"),
        offsetMinutes: 60,
        descriptionOfOperation: "Venta en establecimiento",
        total: decimal("12.10"),
        vatBreakdown: [{ rate: decimal("21.00"), base: decimal("10.00"), tax: decimal("2.10") }],
        counterparty: { taxId: "B12345674", legalName: "Cliente SL", countryCode: "ES" },
      });
    });

    await expect(
      withTransaction(suite.db, (tx) =>
        backend.recordCorrection(tx, correctiveSale(), {
          correctsSaleId: original,
          reason: "article_80",
        }),
      ),
    ).rejects.toMatchObject({
      code: "fiscal.correction_unsupported",
      params: { saleId: original, tipoFactura: "F1" },
    });
  });
  it("refuses a replacement corrective, which it cannot file yet, and records nothing", async () => {
    const { saleId: original } = await withTransaction(suite.db, (tx) =>
      recordSale(tx, backend, saleInput({ nodeId, seriesId })),
    );
    const replacement = correctiveSale();

    await expect(
      withTransaction(suite.db, (tx) =>
        backend.recordCorrection(tx, replacement, {
          correctsSaleId: original,
          reason: "other",
          replaces: true,
        }),
      ),
    ).rejects.toMatchObject({
      code: "fiscal.correction_unsupported",
      params: { saleId: original, tipoFactura: "F2" },
    });
    const filed = await suite.db
      .select({ id: verifactuRecords.id })
      .from(verifactuRecords)
      .where(eq(verifactuRecords.saleId, replacement.saleId));
    expect(filed).toEqual([]);
  });
  it("says a refused replacement was refused for being a replacement, not for its original's type", async () => {
    const { saleId: original } = await withTransaction(suite.db, (tx) =>
      recordSale(tx, backend, saleInput({ nodeId, seriesId })),
    );

    const refusal = await withTransaction(suite.db, (tx) =>
      backend.recordCorrection(tx, correctiveSale(), {
        correctsSaleId: original,
        reason: "other",
        replaces: true,
      }),
    ).catch((error: unknown) => error);

    expect((refusal as AppError).params).toEqual({
      saleId: original,
      tipoFactura: "F2",
      replaces: true,
    });
  });
});

describe("recordCorrection — a replacement of a refused simplified invoice", () => {
  const replacementId = brandSaleId("77777777-7777-4777-8777-777777777777");

  /** The original sale's own figures (`saleInput`'s 14.41 ticket), under the replacement's number. */
  function replacementSale(
    issuedAt: Date,
    counterparty: Counterparty | null = null,
  ): SaleForFiscalRecord {
    return {
      origin: deviceOrigin(deviceId),
      nodeId,
      saleId: replacementId,
      seriesId,
      seriesCode: "R",
      invoiceNumber: 1,
      issuedAt,
      offsetMinutes: 60,
      descriptionOfOperation: "Venta en establecimiento",
      total: decimal("14.41"),
      vatBreakdown: [
        { rate: decimal("21.00"), base: decimal("10.00"), tax: decimal("2.10") },
        { rate: decimal("10.00"), base: decimal("2.10"), tax: decimal("0.21") },
      ],
      counterparty,
    };
  }

  /** The original's alta, given the delivery state and code AEAT's last answer left it in. */
  async function originalWithDelivery(
    estado: string,
    codigoError: string | null = estado === "rechazado" ? "1112" : null,
  ) {
    const { saleId } = await sell({ origin: deviceOrigin(deviceId) });
    await suite.db.execute(sql`
      update verifactu_submissions set estado = ${estado}, codigo_error = ${codigoError}
      where registro_id = (select id from verifactu_records where sale_id = ${saleId})
    `);
    return saleId;
  }

  async function replace(
    original: ReturnType<typeof brandSaleId>,
    issuedAt: Date,
    operationDate?: string,
    counterparty: Counterparty | null = null,
    customerChange = false,
  ) {
    return withTransaction(suite.db, async (tx) => {
      await tx.insert(sales).values({
        id: replacementId,
        source: "device",
        deviceId,
        nodeId,
        seriesId,
        invoiceNumber: 900,
        issuedAt: issuedAt.toISOString(),
        issuedOffsetMinutes: 60,
        total: 1441,
        vatBreakdown: [],
        locale: "es-ES",
        invoiceLocales: ["es-ES"],
        fiscalBackend: "verifactu",
        fiscalState: "recorded",
        correctsSaleId: original,
        replacesOriginal: true,
        correctionReason: "other",
      });
      return backend.recordCorrection(tx, replacementSale(issuedAt, counterparty), {
        correctsSaleId: original,
        reason: "other",
        replaces: true,
        ...(operationDate === undefined ? {} : { operationDate }),
        ...(customerChange && { customerChange: true as const }),
      });
    });
  }

  async function storedReplacement() {
    const { rows } = await suite.db.execute<Record<string, unknown>>(
      sql`select * from verifactu_records where sale_id = ${replacementId}`,
    );
    return rows.map((row) => decodeRegistroRow(row));
  }

  const laterDay = new Date("2026-03-05T19:40:00+01:00");

  it("files one R5 by replacement with the original's figures and rectified amounts of zero", async () => {
    const original = await originalWithDelivery("rechazado");
    const [originalRow] = await suite.db
      .select()
      .from(verifactuRecords)
      .where(eq(verifactuRecords.saleId, original));

    const ref = await replace(original, laterDay, "2026-03-01");

    const rows = await storedReplacement();
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect(ref.recordId).toBe(row.id);
    expect({
      tipoFactura: row.tipo_factura,
      tipoRectificativa: row.tipo_rectificativa,
      importeRectificacion: row.importe_rectificacion,
      facturasRectificadas: row.facturas_rectificadas,
      numSerieFactura: row.num_serie_factura,
      fechaExpedicionFactura: row.fecha_expedicion_factura,
      fechaOperacion: row.fecha_operacion,
      desglose: row.desglose,
      cuotaTotal: row.cuota_total,
      importeTotal: row.importe_total,
    }).toEqual({
      tipoFactura: "R5",
      tipoRectificativa: "S",
      importeRectificacion: { BaseRectificada: "0.00", CuotaRectificada: "0.00" },
      facturasRectificadas: {
        IDFacturaRectificada: [
          {
            IDEmisorFactura: originalRow!.idEmisorFactura,
            NumSerieFactura: "A/1",
            FechaExpedicionFactura: "01-03-2026",
          },
        ],
      },
      numSerieFactura: "R/1",
      fechaExpedicionFactura: "2026-03-05",
      fechaOperacion: "2026-03-01",
      desglose: originalRow!.desglose,
      cuotaTotal: originalRow!.cuotaTotal,
      importeTotal: originalRow!.importeTotal,
    });
    const [sidecar] = await suite.db
      .select()
      .from(verifactuSubmissions)
      .where(eq(verifactuSubmissions.registroId, row.id));
    expect(sidecar?.estado).toBe("pendiente");

    const record = fromRegistroRow(row) as RegistroAlta;
    expect(validate(record, { now: laterDay })).toEqual([]);
    const xml = serializeEnvio(
      { ObligadoEmision: { NombreRazon: row.nombre_razon_emisor, NIF: row.id_emisor_factura } },
      [{ RegistroAlta: { ...record, RefExterna: "ref-1" } }],
    );
    expect(xml).toContain(
      "<sf:TipoRectificativa>S</sf:TipoRectificativa><sf:FacturasRectificadas><sf:IDFacturaRectificada>" +
        `<sf:IDEmisorFactura>${originalRow!.idEmisorFactura}</sf:IDEmisorFactura>` +
        "<sf:NumSerieFactura>A/1</sf:NumSerieFactura><sf:FechaExpedicionFactura>01-03-2026</sf:FechaExpedicionFactura>" +
        "</sf:IDFacturaRectificada></sf:FacturasRectificadas><sf:ImporteRectificacion>" +
        "<sf:BaseRectificada>0.00</sf:BaseRectificada><sf:CuotaRectificada>0.00</sf:CuotaRectificada>" +
        "</sf:ImporteRectificacion><sf:FechaOperacion>01-03-2026</sf:FechaOperacion>",
    );
  });

  it("leaves the operation date out when it is the replacement's own issue date", async () => {
    const original = await originalWithDelivery("rechazado");
    const sameDay = new Date("2026-03-01T21:00:00+01:00");

    await replace(original, sameDay, "2026-03-01");

    const [row] = await storedReplacement();
    expect(row!.fecha_operacion).toBeNull();
    const record = fromRegistroRow(row!) as RegistroAlta;
    expect(record).not.toHaveProperty("FechaOperacion");
    expect(validate(record, { now: sameDay })).toEqual([]);
    const xml = serializeEnvio(
      { ObligadoEmision: { NombreRazon: row!.nombre_razon_emisor, NIF: row!.id_emisor_factura } },
      [{ RegistroAlta: record }],
    );
    expect(xml).toContain("<sf:TipoRectificativa>S</sf:TipoRectificativa>");
    expect(xml).not.toContain("FechaOperacion");
  });

  it("does not hash the operation date into the fingerprint", async () => {
    const original = await originalWithDelivery("rechazado");
    await replace(original, laterDay, "2026-03-01");
    const [row] = await storedReplacement();

    const withDate = fromRegistroRow(row!) as RegistroAlta;
    const withoutDate = fromRegistroRow({ ...row!, fecha_operacion: null }) as RegistroAlta;

    expect(withDate.FechaOperacion).toBe("01-03-2026");
    expect(withoutDate).not.toHaveProperty("FechaOperacion");
    expect(computeHuella(withDate)).toBe(row!.huella);
    expect(computeHuella(withoutDate)).toBe(row!.huella);
  });

  it("refuses a replacement of an original AEAT accepted, and records nothing", async () => {
    const original = await originalWithDelivery("aceptado");

    await expect(replace(original, laterDay, "2026-03-01")).rejects.toMatchObject({
      code: "fiscal.correction_unsupported",
      params: { saleId: original, tipoFactura: "F2", replaces: true },
    });
    expect(await storedReplacement()).toEqual([]);
  });

  it("files the replacement when AEAT refused the original and the correction record of it", async () => {
    const original = await originalWithDelivery("rechazado");
    await fixedVersionOf(suite.db, nodeId, original, "rechazado", "1112");

    await replace(original, laterDay, "2026-03-01");

    expect(await storedReplacement()).toHaveLength(1);
  });

  it("refuses a replacement while AEAT holds the original it accepted with errors, though a correction record of it was refused, and records nothing", async () => {
    const original = await originalWithDelivery("aceptado_con_errores");
    await fixedVersionOf(suite.db, nodeId, original, "rechazado", "1112");

    await expect(replace(original, laterDay, "2026-03-01")).rejects.toMatchObject({
      code: "fiscal.correction_unsupported",
      params: { saleId: original, tipoFactura: "F2", replaces: true },
    });
    expect(await storedReplacement()).toEqual([]);
  });

  it("refuses a replacement of an original AEAT refused for already holding a record of that invoice (3000), and records nothing", async () => {
    const original = await originalWithDelivery("rechazado", "3000");

    await expect(replace(original, laterDay, "2026-03-01")).rejects.toMatchObject({
      code: "fiscal.correction_unsupported",
      params: { saleId: original, tipoFactura: "F2", replaces: true },
    });
    expect(await storedReplacement()).toEqual([]);
  });

  it("refuses a replacement of an original whose refusal carries no code, and records nothing", async () => {
    const original = await originalWithDelivery("rechazado", null);

    await expect(replace(original, laterDay, "2026-03-01")).rejects.toMatchObject({
      code: "fiscal.correction_unsupported",
    });
    expect(await storedReplacement()).toEqual([]);
  });

  it.each(["2026-3-1", "2026-02-30", "2026-13-01", "01-03-2026"])(
    "refuses an operation date of %s as a malformed record field, and records nothing",
    async (operationDate) => {
      const original = await originalWithDelivery("rechazado");

      await expect(replace(original, laterDay, operationDate)).rejects.toMatchObject({
        code: "fiscal.record_invalid",
        params: { fields: ["FechaOperacion"], codes: ["FECHA_FORMAT"] },
      });
      expect(await storedReplacement()).toEqual([]);
    },
  );

  const customer: Counterparty = {
    taxId: "B12345674",
    legalName: "Cliente SL",
    countryCode: "ES",
  };

  /** A full invoice (F1) naming `customer`, in the delivery state given. */
  async function fullOriginalWithDelivery(estado = "rechazado") {
    const original = brandSaleId("88888888-8888-4888-8888-888888888888");
    await withTransaction(suite.db, async (tx) => {
      await tx.insert(sales).values({
        id: original,
        source: "device",
        deviceId,
        nodeId,
        seriesId,
        invoiceNumber: 800,
        issuedAt: "2026-03-01T12:05:00.000Z",
        issuedOffsetMinutes: 60,
        total: 0,
        vatBreakdown: [],
        locale: "es-ES",
        invoiceLocales: ["es-ES"],
        fiscalBackend: "verifactu",
        fiscalState: "recorded",
      });
      await backend.recordSale(tx, {
        origin: deviceOrigin(deviceId),
        nodeId,
        saleId: original,
        seriesId,
        seriesCode: "A",
        invoiceNumber: 800,
        issuedAt: new Date("2026-03-01T12:05:00.000Z"),
        offsetMinutes: 60,
        descriptionOfOperation: "Venta en establecimiento",
        total: decimal("12.10"),
        vatBreakdown: [{ rate: decimal("21.00"), base: decimal("10.00"), tax: decimal("2.10") }],
        counterparty: customer,
      });
    });
    if (estado === "rechazado") {
      await refusedByAeat(suite.db, original);
    } else {
      await suite.db.execute(sql`
        update verifactu_submissions set estado = ${estado}
        where registro_id in (select id from verifactu_records where sale_id = ${original})
      `);
    }
    return original;
  }

  async function registroCount() {
    const { rows } = await suite.db.execute<{ n: number }>(
      sql`select count(*) as n from verifactu_records`,
    );
    return rows[0]!.n;
  }

  it("files one R4 by replacement naming the original's customer", async () => {
    const original = await fullOriginalWithDelivery();
    const [originalRow] = await suite.db
      .select()
      .from(verifactuRecords)
      .where(eq(verifactuRecords.saleId, original));

    await replace(original, laterDay, "2026-03-01", customer);

    const rows = await storedReplacement();
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect({
      tipoFactura: row.tipo_factura,
      tipoRectificativa: row.tipo_rectificativa,
      importeRectificacion: row.importe_rectificacion,
      fechaOperacion: row.fecha_operacion,
      facturasRectificadas: row.facturas_rectificadas,
      destinatarios: row.destinatarios,
    }).toEqual({
      tipoFactura: "R4",
      tipoRectificativa: "S",
      importeRectificacion: { BaseRectificada: "0.00", CuotaRectificada: "0.00" },
      fechaOperacion: "2026-03-01",
      facturasRectificadas: {
        IDFacturaRectificada: [
          {
            IDEmisorFactura: originalRow!.idEmisorFactura,
            NumSerieFactura: "A/800",
            FechaExpedicionFactura: "01-03-2026",
          },
        ],
      },
      destinatarios: originalRow!.destinatarios,
    });
    expect(originalRow!.destinatarios).not.toBeNull();

    const record = fromRegistroRow(row) as RegistroAlta;
    expect(validate(record, { now: laterDay })).toEqual([]);
    const xml = serializeEnvio(
      { ObligadoEmision: { NombreRazon: row.nombre_razon_emisor, NIF: row.id_emisor_factura } },
      [{ RegistroAlta: { ...record, RefExterna: "ref-1" } }],
    );
    expect(xml).toContain("<sf:TipoFactura>R4</sf:TipoFactura>");
    expect(xml).toContain("<sf:NIF>B12345674</sf:NIF>");
  });

  it("names the customer the original record was filed with, not the one it is handed", async () => {
    const original = await fullOriginalWithDelivery();
    const [originalRow] = await suite.db
      .select({ destinatarios: verifactuRecords.destinatarios })
      .from(verifactuRecords)
      .where(eq(verifactuRecords.saleId, original));

    await replace(original, laterDay, "2026-03-01", { ...customer, legalName: "Otro Nombre SL" });

    const [row] = await storedReplacement();
    expect(row!.destinatarios).toEqual(originalRow!.destinatarios);
    expect(JSON.stringify(row!.destinatarios)).toContain("Cliente SL");
  });

  it("names the customer it is handed when told the customer was corrected", async () => {
    const original = await fullOriginalWithDelivery();

    await replace(
      original,
      laterDay,
      "2026-03-01",
      { ...customer, legalName: "Otro Nombre SL" },
      true,
    );

    const [row] = await storedReplacement();
    expect(row!.destinatarios).toEqual({
      IDDestinatario: [{ NombreRazon: "Otro Nombre SL", NIF: customer.taxId }],
    });
    expect(validate(fromRegistroRow(row!) as RegistroAlta, { now: laterDay })).toEqual([]);
  });

  it("refuses an F1 replacement handed no customer, and an F2 replacement handed one, recording nothing", async () => {
    const full = await fullOriginalWithDelivery();
    const simplified = await originalWithDelivery("rechazado");
    const before = await registroCount();

    await expect(replace(full, laterDay, "2026-03-01")).rejects.toMatchObject({
      code: "fiscal.correction_unsupported",
      params: { saleId: full, tipoFactura: "F1", replaces: true },
    });
    await expect(replace(simplified, laterDay, "2026-03-01", customer)).rejects.toMatchObject({
      code: "fiscal.correction_unsupported",
      params: { saleId: simplified, tipoFactura: "F2", replaces: true },
    });
    expect(await storedReplacement()).toEqual([]);
    expect(await registroCount()).toBe(before);
  });

  it("refuses an R4 replacement of a full invoice AEAT accepted, and records nothing", async () => {
    const original = await fullOriginalWithDelivery("aceptado");

    await expect(replace(original, laterDay, "2026-03-01", customer)).rejects.toMatchObject({
      code: "fiscal.correction_unsupported",
      params: { saleId: original, tipoFactura: "F1", replaces: true },
    });
    expect(await storedReplacement()).toEqual([]);
  });

  it("files an R1 by differences of an R4 by replacement, naming the customer it was filed with", async () => {
    const original = await fullOriginalWithDelivery();
    await replace(original, laterDay, "2026-03-01", customer);
    const correctiveId = brandSaleId("66666666-6666-4666-8666-666666666666");
    await withTransaction(suite.db, (tx) =>
      tx.insert(sales).values({
        id: correctiveId,
        source: "device",
        deviceId,
        nodeId,
        seriesId,
        invoiceNumber: 901,
        issuedAt: laterDay.toISOString(),
        issuedOffsetMinutes: 60,
        total: 0,
        vatBreakdown: [],
        locale: "es-ES",
        invoiceLocales: ["es-ES"],
        fiscalBackend: "verifactu",
        fiscalState: "recorded",
        correctsSaleId: replacementId,
        correctionReason: "article_80",
      }),
    );

    await withTransaction(suite.db, (tx) =>
      backend.recordCorrection(
        tx,
        {
          ...replacementSale(laterDay, { ...customer, legalName: "Otro Nombre SL" }),
          saleId: correctiveId,
          invoiceNumber: 2,
          total: decimal("-12.10"),
          vatBreakdown: [
            { rate: decimal("21.00"), base: decimal("-10.00"), tax: decimal("-2.10") },
          ],
        },
        { correctsSaleId: replacementId, reason: "article_80" },
      ),
    );

    const [replacementRow] = await storedReplacement();
    const { rows } = await suite.db.execute<Record<string, unknown>>(
      sql`select * from verifactu_records where sale_id = ${correctiveId}`,
    );
    expect(rows).toHaveLength(1);
    const row = decodeRegistroRow(rows[0]!);
    expect({
      tipoFactura: row.tipo_factura,
      tipoRectificativa: row.tipo_rectificativa,
      importeRectificacion: row.importe_rectificacion,
      facturasRectificadas: row.facturas_rectificadas,
      destinatarios: row.destinatarios,
    }).toEqual({
      tipoFactura: "R1",
      tipoRectificativa: "I",
      importeRectificacion: null,
      facturasRectificadas: {
        IDFacturaRectificada: [
          {
            IDEmisorFactura: replacementRow!.id_emisor_factura,
            NumSerieFactura: "R/1",
            FechaExpedicionFactura: "05-03-2026",
          },
        ],
      },
      destinatarios: replacementRow!.destinatarios,
    });
    expect(JSON.stringify(row.destinatarios)).toContain("Cliente SL");
    expect(validate(fromRegistroRow(row) as RegistroAlta, { now: laterDay })).toEqual([]);
  });

  it.each([
    ["article_80", "other"],
    ["other", "article_80"],
  ] as const)(
    "refuses a corrective whose sale stores %s but asks to file %s, recording nothing",
    async (stored, requested) => {
      const original = await fullOriginalWithDelivery();
      await replace(original, laterDay, "2026-03-01", customer);
      const correctiveId = brandSaleId("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
      const before = await registroCount();

      await expect(
        withTransaction(suite.db, async (tx) => {
          await tx.insert(sales).values({
            id: correctiveId,
            source: "device",
            deviceId,
            nodeId,
            seriesId,
            invoiceNumber: 902,
            issuedAt: laterDay.toISOString(),
            issuedOffsetMinutes: 60,
            total: -1441,
            vatBreakdown: [],
            locale: "es-ES",
            invoiceLocales: ["es-ES"],
            fiscalBackend: "verifactu",
            fiscalState: "recorded",
            correctsSaleId: replacementId,
            correctionReason: stored,
          });
          return backend.recordCorrection(
            tx,
            {
              ...replacementSale(laterDay, customer),
              saleId: correctiveId,
              invoiceNumber: 2,
              total: decimal("-14.41"),
              vatBreakdown: [
                { rate: decimal("21.00"), base: decimal("-11.91"), tax: decimal("-2.50") },
              ],
            },
            { correctsSaleId: replacementId, reason: requested },
          );
        }),
      ).rejects.toMatchObject({
        code: "fiscal.correction_unsupported",
        params: { saleId: replacementId, tipoFactura: "R4", reason: "reason_differs_from_sale" },
      });
      const { rows } = await suite.db.execute<Record<string, unknown>>(
        sql`select * from verifactu_records where sale_id = ${correctiveId}`,
      );
      expect(rows).toEqual([]);
      expect(await registroCount()).toBe(before);
    },
  );
});

describe("recordCorrection — a restatement", () => {
  const laterDay = new Date("2026-03-05T19:40:00+01:00");
  const at = (rate: string, base: string, tax: string) => ({
    rate: decimal(rate),
    base: decimal(base),
    tax: decimal(tax),
  });
  const figures = (total: string, ...vatBreakdown: ReturnType<typeof at>[]) => ({
    total: decimal(total),
    vatBreakdown,
  });
  const nine = figures("9.00", at("10.00", "8.18", "0.82"));
  const six = figures("6.00", at("10.00", "5.45", "0.55"));
  const three = figures("3.00", at("10.00", "2.72", "0.28"));
  const lessThree = figures("-3.00", at("10.00", "-2.73", "-0.27"));
  const customer: Counterparty = {
    taxId: "B12345674",
    legalName: "Cliente SL",
    countryCode: "ES",
  };
  let invoiceNumber = 0;

  beforeEach(() => {
    invoiceNumber = 0;
  });

  /** A simplified invoice (F2) of 9.00, all at 10 %. */
  async function ticketOfNine() {
    const { saleId } = await sell({
      origin: deviceOrigin(deviceId),
      total: "9.00",
      lines: [
        {
          lineNo: 1,
          name: "Agua",
          descriptions: { "es-ES": "Agua" },
          quantity: "1",
          unitPrice: "8.18",
          vatRate: "10.00",
          lineTotal: "8.18",
        },
      ],
      settlement: {
        kind: "immediate",
        tenders: [
          {
            method: "cash",
            amount: "9.00",
            tipAmount: "0.00",
            settledAt: new Date("2026-03-01T12:05:00.000Z"),
          },
        ],
      },
    });
    return saleId;
  }

  /**
   * Files a corrective carrying `change`, under the next corrective number, issued `issuedAt`. Its
   * sale corrects `correctsSaleId`, replaces it with `replaces`, and, with `restatement`, restates
   * `rectifiesSaleId`, as core stores one; `linked: false` stores none of these.
   */
  async function file(
    correction: CorrectionRequest,
    change: { total: ReturnType<typeof decimal>; vatBreakdown: ReturnType<typeof at>[] },
    options: { issuedAt?: Date; counterparty?: Counterparty | null; linked?: false } = {},
  ) {
    const issuedAt = options.issuedAt ?? laterDay;
    const saleId = brandSaleId(randomUUID());
    const number = ++invoiceNumber;
    const { restatement } = correction;
    const links =
      options.linked === false
        ? {}
        : {
            correctsSaleId: correction.correctsSaleId,
            correctionReason: correction.reason,
            ...(correction.replaces === true && { replacesOriginal: true }),
            ...(restatement !== undefined && {
              restatesSaleId: correction.rectifiesSaleId ?? correction.correctsSaleId,
              restatedTotal: decimalToCents(restatement.restated.total),
              restatedVatBreakdown: restatement.restated.vatBreakdown,
            }),
          };
    await withTransaction(suite.db, async (tx) => {
      await tx.insert(sales).values({
        id: saleId,
        source: "device",
        deviceId,
        nodeId,
        seriesId,
        invoiceNumber: 900 + number,
        issuedAt: issuedAt.toISOString(),
        issuedOffsetMinutes: 60,
        total: 0,
        vatBreakdown: [],
        locale: "es-ES",
        invoiceLocales: ["es-ES"],
        fiscalBackend: "verifactu",
        fiscalState: "recorded",
        ...links,
      });
      await backend.recordCorrection(
        tx,
        {
          origin: deviceOrigin(deviceId),
          nodeId,
          saleId,
          seriesId,
          seriesCode: "R",
          invoiceNumber: number,
          issuedAt,
          offsetMinutes: 60,
          descriptionOfOperation: "Venta en establecimiento",
          ...change,
          counterparty: options.counterparty ?? null,
        },
        correction,
      );
    });
    return saleId;
  }

  async function stored(saleId: SaleId) {
    const { rows } = await suite.db.execute<Record<string, unknown>>(
      sql`select * from verifactu_records where sale_id = ${saleId} order by secuencia`,
    );
    return rows.map((row) => decodeRegistroRow(row));
  }

  async function registroCount() {
    const { rows } = await suite.db.execute<{ n: number }>(
      sql`select count(*) as n from verifactu_records`,
    );
    return rows[0]!.n;
  }

  const detail = (rate: string, base: string, tax: string) => ({
    ClaveRegimen: "01",
    CalificacionOperacion: "S1",
    TipoImpositivo: rate,
    BaseImponibleOimporteNoSujeto: base,
    CuotaRepercutida: tax,
  });

  /** The invoice reference a corrective names, as stored. */
  function names(row: { id_emisor_factura: string; num_serie_factura: string }, date: string) {
    return {
      IDFacturaRectificada: [
        {
          IDEmisorFactura: row.id_emisor_factura,
          NumSerieFactura: row.num_serie_factura,
          FechaExpedicionFactura: date,
        },
      ],
    };
  }

  it("files an R5 by substitution of a simplified invoice, with its restated figures and the replaced ones rectified", async () => {
    const ticket = await ticketOfNine();
    const [ticketRow] = await stored(ticket);

    const restatement = await file(
      {
        correctsSaleId: ticket,
        reason: "article_80",
        rectifiesSaleId: ticket,
        operationDate: "2026-03-01",
        restatement: { replaced: nine, restated: six },
      },
      lessThree,
    );

    const rows = await stored(restatement);
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect({
      tipoFactura: row.tipo_factura,
      tipoRectificativa: row.tipo_rectificativa,
      numSerieFactura: row.num_serie_factura,
      facturasRectificadas: row.facturas_rectificadas,
      importeRectificacion: row.importe_rectificacion,
      desglose: row.desglose,
      cuotaTotal: row.cuota_total,
      importeTotal: row.importe_total,
      fechaOperacion: row.fecha_operacion,
      destinatarios: row.destinatarios,
    }).toEqual({
      tipoFactura: "R5",
      tipoRectificativa: "S",
      numSerieFactura: "R/1",
      facturasRectificadas: names(ticketRow!, "01-03-2026"),
      importeRectificacion: { BaseRectificada: "8.18", CuotaRectificada: "0.82" },
      desglose: [detail("10.00", "5.45", "0.55")],
      cuotaTotal: "0.55",
      importeTotal: "6.00",
      fechaOperacion: "2026-03-01",
      destinatarios: null,
    });
    expect(validate(fromRegistroRow(row) as RegistroAlta, { now: laterDay })).toEqual([]);
  });

  it("names the restatement it restates again, and a correction by differences names the newest", async () => {
    const ticket = await ticketOfNine();
    const first = await file(
      {
        correctsSaleId: ticket,
        reason: "article_80",
        rectifiesSaleId: ticket,
        restatement: { replaced: nine, restated: six },
      },
      lessThree,
    );
    const [firstRow] = await stored(first);

    const second = await file(
      {
        correctsSaleId: ticket,
        reason: "article_80",
        rectifiesSaleId: first,
        restatement: { replaced: six, restated: three },
      },
      lessThree,
    );
    const [secondRow] = await stored(second);
    expect({
      tipoFactura: secondRow!.tipo_factura,
      tipoRectificativa: secondRow!.tipo_rectificativa,
      facturasRectificadas: secondRow!.facturas_rectificadas,
      importeRectificacion: secondRow!.importe_rectificacion,
      importeTotal: secondRow!.importe_total,
    }).toEqual({
      tipoFactura: "R5",
      tipoRectificativa: "S",
      facturasRectificadas: names(firstRow!, "05-03-2026"),
      importeRectificacion: { BaseRectificada: "5.45", CuotaRectificada: "0.55" },
      importeTotal: "3.00",
    });

    const byDifferences = await file(
      { correctsSaleId: ticket, reason: "article_80", rectifiesSaleId: second },
      figures("-1.10", at("10.00", "-1.00", "-0.10")),
    );
    const [row] = await stored(byDifferences);
    expect({
      tipoFactura: row!.tipo_factura,
      tipoRectificativa: row!.tipo_rectificativa,
      facturasRectificadas: row!.facturas_rectificadas,
      importeRectificacion: row!.importe_rectificacion,
      importeTotal: row!.importe_total,
    }).toEqual({
      tipoFactura: "R5",
      tipoRectificativa: "I",
      facturasRectificadas: names(secondRow!, "05-03-2026"),
      importeRectificacion: null,
      importeTotal: "-1.10",
    });
    expect(validate(fromRegistroRow(row!) as RegistroAlta, { now: laterDay })).toEqual([]);
  });

  /** A full invoice (F1) of 12.10, all at 21 %, naming `customer`, issued on 1 March. */
  function fullInvoice() {
    return invoiceOf(figures("12.10", at("21.00", "10.00", "2.10")), customer);
  }

  /** An invoice filing `filed`, naming `counterparty`, issued on 1 March. */
  async function invoiceOf(filed: ReturnType<typeof figures>, counterparty: Counterparty | null) {
    const original = brandSaleId(randomUUID());
    await withTransaction(suite.db, async (tx) => {
      await tx.insert(sales).values({
        id: original,
        source: "device",
        deviceId,
        nodeId,
        seriesId,
        invoiceNumber: 800,
        issuedAt: "2026-03-01T12:05:00.000Z",
        issuedOffsetMinutes: 60,
        total: 0,
        vatBreakdown: [],
        locale: "es-ES",
        invoiceLocales: ["es-ES"],
        fiscalBackend: "verifactu",
        fiscalState: "recorded",
      });
      await backend.recordSale(tx, {
        origin: deviceOrigin(deviceId),
        nodeId,
        saleId: original,
        seriesId,
        seriesCode: "A",
        invoiceNumber: 800,
        issuedAt: new Date("2026-03-01T12:05:00.000Z"),
        offsetMinutes: 60,
        descriptionOfOperation: "Venta en establecimiento",
        ...filed,
        counterparty,
      });
    });
    return original;
  }

  it("files an R1 by substitution of a full invoice, naming the customer it was filed with", async () => {
    const original = await fullInvoice();
    const [originalRow] = await stored(original);

    const restatement = await file(
      {
        correctsSaleId: original,
        reason: "article_80",
        rectifiesSaleId: original,
        operationDate: "2026-03-01",
        restatement: {
          replaced: figures("12.10", at("21.00", "10.00", "2.10")),
          restated: figures("6.05", at("21.00", "5.00", "1.05")),
        },
      },
      figures("-6.05", at("21.00", "-5.00", "-1.05")),
      { counterparty: { ...customer, legalName: "Otro Nombre SL" } },
    );

    const [row] = await stored(restatement);
    expect({
      tipoFactura: row!.tipo_factura,
      tipoRectificativa: row!.tipo_rectificativa,
      facturasRectificadas: row!.facturas_rectificadas,
      importeRectificacion: row!.importe_rectificacion,
      importeTotal: row!.importe_total,
      fechaOperacion: row!.fecha_operacion,
      destinatarios: row!.destinatarios,
    }).toEqual({
      tipoFactura: "R1",
      tipoRectificativa: "S",
      facturasRectificadas: names(originalRow!, "01-03-2026"),
      importeRectificacion: { BaseRectificada: "10.00", CuotaRectificada: "2.10" },
      importeTotal: "6.05",
      fechaOperacion: "2026-03-01",
      destinatarios: originalRow!.destinatarios,
    });
    expect(JSON.stringify(row!.destinatarios)).toContain("Cliente SL");
    expect(validate(fromRegistroRow(row!) as RegistroAlta, { now: laterDay })).toEqual([]);
  });

  describe("a correction of the customer's details", () => {
    const twoRates = figures("36.30", at("21.00", "20.00", "4.20"), at("10.00", "11.00", "1.10"));
    const renamed: Counterparty = { ...customer, legalName: "Cliente Corregido SL" };
    const nothing = figures("0.00");

    /** Restates `version` of `original` unchanged, naming `counterparty`, as core files one. */
    function customerFix(
      original: SaleId,
      version: SaleId,
      standsAt: ReturnType<typeof figures>,
      counterparty: Counterparty,
    ) {
      return file(
        {
          correctsSaleId: original,
          reason: "other",
          rectifiesSaleId: version,
          operationDate: "2026-03-01",
          restatement: { replaced: standsAt, restated: standsAt },
          customerChange: true,
        },
        nothing,
        { counterparty },
      );
    }

    it("files an R4 by substitution of the latest version's figures, naming the customer as corrected", async () => {
      const original = await invoiceOf(twoRates, customer);
      const [originalRow] = await stored(original);

      const fix = await customerFix(original, original, twoRates, renamed);

      const [row] = await stored(fix);
      expect({
        tipoFactura: row!.tipo_factura,
        tipoRectificativa: row!.tipo_rectificativa,
        facturasRectificadas: row!.facturas_rectificadas,
        desglose: row!.desglose,
        cuotaTotal: row!.cuota_total,
        importeTotal: row!.importe_total,
        importeRectificacion: row!.importe_rectificacion,
        destinatarios: row!.destinatarios,
      }).toEqual({
        tipoFactura: "R4",
        tipoRectificativa: "S",
        facturasRectificadas: names(originalRow!, "01-03-2026"),
        desglose: originalRow!.desglose,
        cuotaTotal: originalRow!.cuota_total,
        importeTotal: originalRow!.importe_total,
        importeRectificacion: { BaseRectificada: "31.00", CuotaRectificada: "5.30" },
        destinatarios: {
          IDDestinatario: [{ NombreRazon: "Cliente Corregido SL", NIF: "B12345674" }],
        },
      });
      expect(originalRow!.importe_total).toBe("36.30");
      expect(validate(fromRegistroRow(row!) as RegistroAlta, { now: laterDay })).toEqual([]);
    });

    it("restates an R1 by substitution's figures when it corrects the customer after one", async () => {
      const original = await invoiceOf(twoRates, customer);
      const lessened = figures("33.88", at("21.00", "18.00", "3.78"), at("10.00", "11.00", "1.10"));
      const giveBack = await file(
        {
          correctsSaleId: original,
          reason: "article_80",
          rectifiesSaleId: original,
          operationDate: "2026-03-01",
          restatement: { replaced: twoRates, restated: lessened },
        },
        figures("-2.42", at("21.00", "-2.00", "-0.42")),
        { counterparty: customer },
      );
      const [giveBackRow] = await stored(giveBack);

      const fix = await customerFix(original, giveBack, lessened, renamed);

      const [row] = await stored(fix);
      expect({
        tipoFactura: row!.tipo_factura,
        tipoRectificativa: row!.tipo_rectificativa,
        facturasRectificadas: row!.facturas_rectificadas,
        desglose: row!.desglose,
        importeTotal: row!.importe_total,
        importeRectificacion: row!.importe_rectificacion,
        destinatarios: row!.destinatarios,
      }).toEqual({
        tipoFactura: "R4",
        tipoRectificativa: "S",
        facturasRectificadas: names(giveBackRow!, "05-03-2026"),
        desglose: giveBackRow!.desglose,
        importeTotal: "33.88",
        importeRectificacion: { BaseRectificada: "29.00", CuotaRectificada: "4.88" },
        destinatarios: {
          IDDestinatario: [{ NombreRazon: "Cliente Corregido SL", NIF: "B12345674" }],
        },
      });
      expect(giveBackRow!.importe_total).toBe("33.88");
      expect(validate(fromRegistroRow(row!) as RegistroAlta, { now: laterDay })).toEqual([]);
    });

    it("files the original's customer block unchanged when only the address was corrected, the tax number spelt another way", async () => {
      const original = await invoiceOf(twoRates, customer);
      const [originalRow] = await stored(original);

      const fix = await customerFix(original, original, twoRates, {
        ...customer,
        taxId: " b12345674 ",
      });

      const [row] = await stored(fix);
      expect(row!.tipo_factura).toBe("R4");
      expect(row!.tipo_rectificativa).toBe("S");
      expect(row!.destinatarios).toEqual(originalRow!.destinatarios);
      expect(validate(fromRegistroRow(row!) as RegistroAlta, { now: laterDay })).toEqual([]);
    });

    it("names the corrected customer on a later give-back's R1 by substitution, whatever customer it is handed", async () => {
      const original = await invoiceOf(twoRates, customer);
      const fix = await customerFix(original, original, twoRates, renamed);
      const [fixRow] = await stored(fix);

      const giveBack = await file(
        {
          correctsSaleId: original,
          reason: "article_80",
          rectifiesSaleId: fix,
          operationDate: "2026-03-01",
          restatement: {
            replaced: twoRates,
            restated: figures("33.88", at("21.00", "18.00", "3.78"), at("10.00", "11.00", "1.10")),
          },
        },
        figures("-2.42", at("21.00", "-2.00", "-0.42")),
        { counterparty: customer },
      );

      const [row] = await stored(giveBack);
      expect({
        tipoFactura: row!.tipo_factura,
        tipoRectificativa: row!.tipo_rectificativa,
        facturasRectificadas: row!.facturas_rectificadas,
        destinatarios: row!.destinatarios,
      }).toEqual({
        tipoFactura: "R1",
        tipoRectificativa: "S",
        facturasRectificadas: names(fixRow!, "05-03-2026"),
        destinatarios: {
          IDDestinatario: [{ NombreRazon: "Cliente Corregido SL", NIF: "B12345674" }],
        },
      });
      expect(validate(fromRegistroRow(row!) as RegistroAlta, { now: laterDay })).toEqual([]);
    });

    it("names the corrected customer on an R4 by differences to zero of the customer's fix", async () => {
      const original = await invoiceOf(twoRates, customer);
      const fix = await customerFix(original, original, twoRates, renamed);
      const [fixRow] = await stored(fix);

      const toZero = await file(
        { correctsSaleId: original, reason: "other", rectifiesSaleId: fix },
        figures("-36.30", at("21.00", "-20.00", "-4.20"), at("10.00", "-11.00", "-1.10")),
        { counterparty: customer },
      );

      const [row] = await stored(toZero);
      expect({
        tipoFactura: row!.tipo_factura,
        tipoRectificativa: row!.tipo_rectificativa,
        facturasRectificadas: row!.facturas_rectificadas,
        destinatarios: row!.destinatarios,
      }).toEqual({
        tipoFactura: "R4",
        tipoRectificativa: "I",
        facturasRectificadas: names(fixRow!, "05-03-2026"),
        destinatarios: fixRow!.destinatarios,
      });
      expect(JSON.stringify(row!.destinatarios)).toContain("Cliente Corregido SL");
      expect(validate(fromRegistroRow(row!) as RegistroAlta, { now: laterDay })).toEqual([]);
    });
  });

  it("leaves the operation date out when it is the restatement's own issue date", async () => {
    const ticket = await ticketOfNine();
    const sameDay = new Date("2026-03-01T21:00:00+01:00");

    const restatement = await file(
      {
        correctsSaleId: ticket,
        reason: "article_80",
        rectifiesSaleId: ticket,
        operationDate: "2026-03-01",
        restatement: { replaced: nine, restated: six },
      },
      lessThree,
      { issuedAt: sameDay },
    );

    const [row] = await stored(restatement);
    expect(row!.tipo_rectificativa).toBe("S");
    expect(row!.fecha_operacion).toBeNull();
    expect(fromRegistroRow(row!)).not.toHaveProperty("FechaOperacion");
  });

  it("names a version AEAT refused, with its figures", async () => {
    const ticket = await ticketOfNine();
    await refusedByAeat(suite.db, ticket);
    const [ticketRow] = await stored(ticket);

    const restatement = await file(
      {
        correctsSaleId: ticket,
        reason: "article_80",
        rectifiesSaleId: ticket,
        restatement: { replaced: nine, restated: six },
      },
      lessThree,
    );

    const [row] = await stored(restatement);
    expect(row!.facturas_rectificadas).toEqual(names(ticketRow!, "01-03-2026"));
    expect(row!.importe_rectificacion).toEqual({
      BaseRectificada: "8.18",
      CuotaRectificada: "0.82",
    });
  });

  it("names a fixed version by its newest version, with that version's figures", async () => {
    const ticket = await ticketOfNine();
    await refusedByAeat(suite.db, ticket);
    const [ticketRow] = await stored(ticket);
    // A fix filing other figures than the version it fixes, so the figures tell the two apart.
    await withTransaction(suite.db, async (tx) => {
      const previous = fromRegistroRow(ticketRow!) as RegistroAlta;
      await appendToChain(tx, nodeId, {
        tipo: "alta",
        saleId: ticket,
        origin: jobOrigin("operator_script"),
        entorno: "production",
        correctsRegistroId: ticketRow!.id,
        input: {
          IDEmisorFactura: previous.IDFactura.IDEmisorFactura,
          NumSerieFactura: previous.IDFactura.NumSerieFactura,
          FechaExpedicionFactura: new Date("2026-03-01T00:00:00+01:00"),
          NombreRazonEmisor: previous.NombreRazonEmisor,
          TipoFactura: "F2",
          DescripcionOperacion: previous.DescripcionOperacion,
          Desglose: [detail("21.00", "7.44", "1.56")],
          CuotaTotal: "1.56",
          ImporteTotal: "9.00",
          Subsanacion: "S",
          RechazoPrevio: "X",
          SistemaInformatico: previous.SistemaInformatico,
          generadoEn: new Date("2026-03-02T10:00:00+01:00"),
          offsetMinutes: 60,
        },
      });
    });
    const fixedNine = figures("9.00", at("21.00", "7.44", "1.56"));
    const before = await registroCount();

    await expect(
      file(
        {
          correctsSaleId: ticket,
          reason: "article_80",
          rectifiesSaleId: ticket,
          restatement: { replaced: nine, restated: six },
        },
        lessThree,
      ),
    ).rejects.toMatchObject({
      code: "fiscal.correction_unsupported",
      params: { saleId: ticket, tipoFactura: "F2", reason: "replaced_figures_differ" },
    });
    expect(await registroCount()).toBe(before);

    const restatement = await file(
      {
        correctsSaleId: ticket,
        reason: "article_80",
        rectifiesSaleId: ticket,
        restatement: {
          replaced: fixedNine,
          restated: figures("6.00", at("21.00", "4.96", "1.04")),
        },
      },
      figures("-3.00", at("21.00", "-2.48", "-0.52")),
    );

    const [row] = await stored(restatement);
    expect(row!.facturas_rectificadas).toEqual(names(ticketRow!, "01-03-2026"));
    expect(row!.importe_rectificacion).toEqual({
      BaseRectificada: "7.44",
      CuotaRectificada: "1.56",
    });
  });

  /** The code and params `filing` refused with, compared whole. */
  async function refusalOf(filing: Promise<unknown>) {
    const error = await filing.then(
      () => undefined,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(AppError);
    return { code: (error as AppError).code, params: (error as AppError).params };
  }

  // The rate's last line is the filed one, so a comparison keyed by rate alone sees the newest.
  it.each([
    ["moving a cent from VAT to base", at("10.00", "0.01", "-0.01"), "5.46", "0.54"],
    ["netting to zero", at("10.00", "0.10", "-0.10"), "5.55", "0.45"],
  ])(
    "refuses replaced figures naming the filed rate twice, a second line %s, and records nothing",
    async (_name, extra, restatedBase, restatedTax) => {
      const ticket = await ticketOfNine();
      const before = await registroCount();

      const refusal = await refusalOf(
        file(
          {
            correctsSaleId: ticket,
            reason: "article_80",
            rectifiesSaleId: ticket,
            restatement: {
              replaced: figures("9.00", extra, at("10.00", "8.18", "0.82")),
              restated: figures("6.00", at("10.00", restatedBase, restatedTax)),
            },
          },
          lessThree,
        ),
      );

      expect(refusal).toEqual({
        code: "fiscal.correction_unsupported",
        params: { saleId: ticket, tipoFactura: "F2", reason: "replaced_figures_differ" },
      });
      expect(await registroCount()).toBe(before);
    },
  );

  // Each line rounds to the filed cent, and their sums round to a cent more.
  it("rectifies the filed figures, not the caller's copy of them at a finer scale", async () => {
    const receipt = await invoiceOf(
      figures("9.63", at("10.00", "5.45", "0.55"), at("21.00", "3.00", "0.63")),
      null,
    );

    const restatement = await file(
      {
        correctsSaleId: receipt,
        reason: "article_80",
        rectifiesSaleId: receipt,
        restatement: {
          replaced: figures("9.63", at("10.00", "5.454", "0.554"), at("21.00", "3.004", "0.634")),
          restated: figures("6.00", at("10.00", "5.45", "0.55")),
        },
      },
      figures("-3.63", at("21.00", "-3.00", "-0.63")),
    );

    const [row] = await stored(restatement);
    expect(row!.importe_rectificacion).toEqual({
      BaseRectificada: "8.45",
      CuotaRectificada: "1.18",
    });
  });

  it("refuses replaced figures that are not the named version's newest, and records nothing", async () => {
    const ticket = await ticketOfNine();
    const first = await file(
      {
        correctsSaleId: ticket,
        reason: "article_80",
        rectifiesSaleId: ticket,
        restatement: { replaced: nine, restated: six },
      },
      lessThree,
    );
    const before = await registroCount();

    const refusal = await file(
      {
        correctsSaleId: ticket,
        reason: "article_80",
        rectifiesSaleId: first,
        restatement: { replaced: nine, restated: six },
      },
      figures("-3.00", at("10.00", "-2.73", "-0.27")),
    ).catch((error: unknown) => error);

    expect(refusal).toBeInstanceOf(AppError);
    expect(refusal).toMatchObject({
      code: "fiscal.correction_unsupported",
      params: { saleId: ticket, tipoFactura: "F2", reason: "replaced_figures_differ" },
    });
    expect(await registroCount()).toBe(before);
  });

  /** Files a fix (subsanación) of the ticket version `fixes`, of 9.00 split as `desglose`. */
  async function fixOf(
    fixes: Awaited<ReturnType<typeof stored>>[number],
    desglose: ReturnType<typeof detail>[],
    generadoEn: Date,
  ) {
    return withTransaction(suite.db, async (tx) => {
      const previous = fromRegistroRow(fixes) as RegistroAlta;
      return appendToChain(tx, nodeId, {
        tipo: "alta",
        saleId: fixes.sale_id as SaleId,
        origin: jobOrigin("operator_script"),
        entorno: "production",
        correctsRegistroId: fixes.id,
        input: {
          IDEmisorFactura: previous.IDFactura.IDEmisorFactura,
          NumSerieFactura: previous.IDFactura.NumSerieFactura,
          FechaExpedicionFactura: new Date("2026-03-01T00:00:00+01:00"),
          NombreRazonEmisor: previous.NombreRazonEmisor,
          TipoFactura: "F2",
          DescripcionOperacion: previous.DescripcionOperacion,
          Desglose: desglose,
          CuotaTotal: sumDecimals(desglose.map((line) => decimal(line.CuotaRepercutida))),
          ImporteTotal: "9.00",
          Subsanacion: "S",
          RechazoPrevio: "N",
          SistemaInformatico: previous.SistemaInformatico,
          generadoEn,
          offsetMinutes: 60,
        },
      });
    });
  }

  // One rate on two lines: `newestFiguresFor` answers undefined for such a version.
  const oneRateTwice = [detail("10.00", "4.09", "0.41"), detail("10.00", "4.09", "0.41")];

  it("refuses when the named version's figures are not a split it files, and records nothing", async () => {
    const ticket = await ticketOfNine();
    const [ticketRow] = await stored(ticket);
    await fixOf(ticketRow!, oneRateTwice, new Date("2026-03-02T10:00:00+01:00"));
    const before = await registroCount();

    await expect(
      file(
        {
          correctsSaleId: ticket,
          reason: "article_80",
          rectifiesSaleId: ticket,
          restatement: {
            replaced: figures("9.00", at("10.00", "8.18", "0.82")),
            restated: six,
          },
        },
        lessThree,
      ),
    ).rejects.toMatchObject({
      code: "fiscal.correction_unsupported",
      params: { saleId: ticket, tipoFactura: "F2", reason: "filed_figures_unreadable" },
    });
    expect(await registroCount()).toBe(before);
  });

  it("files against a readable newest version whose accepted predecessor is unreadable", async () => {
    const ticket = await ticketOfNine();
    const [ticketRow] = await stored(ticket);
    const unreadable = await fixOf(ticketRow!, oneRateTwice, new Date("2026-03-02T10:00:00+01:00"));
    await suite.db.insert(verifactuSubmissions).values({
      registroId: unreadable.id,
      estado: "aceptado",
    });
    const [, unreadableRow] = await stored(ticket);
    await fixOf(
      unreadableRow!,
      [detail("21.00", "7.44", "1.56")],
      new Date("2026-03-03T10:00:00+01:00"),
    );

    const restatement = await file(
      {
        correctsSaleId: ticket,
        reason: "article_80",
        rectifiesSaleId: ticket,
        restatement: {
          replaced: figures("9.00", at("21.00", "7.44", "1.56")),
          restated: figures("6.00", at("21.00", "4.96", "1.04")),
        },
      },
      figures("-3.00", at("21.00", "-2.48", "-0.52")),
    );

    const [row] = await stored(restatement);
    expect(row!.importe_rectificacion).toEqual({
      BaseRectificada: "7.44",
      CuotaRectificada: "1.56",
    });
  });

  it.each([
    ["another receipt", "receipt"],
    ["a restatement of another receipt", "restatement"],
  ] as const)(
    "refuses a correction by differences naming %s as its version, and records nothing",
    async (_name, kind) => {
      const ticket = await ticketOfNine();
      const other = await ticketOfNine();
      const unrelated =
        kind === "receipt"
          ? other
          : await file(
              {
                correctsSaleId: other,
                reason: "article_80",
                rectifiesSaleId: other,
                restatement: { replaced: nine, restated: six },
              },
              lessThree,
            );
      const before = await registroCount();

      const refusal = await file(
        { correctsSaleId: ticket, reason: "article_80", rectifiesSaleId: unrelated },
        figures("-1.10", at("10.00", "-1.00", "-0.10")),
        { linked: false },
      ).catch((error: unknown) => error);

      expect(refusal).toBeInstanceOf(AppError);
      expect(refusal).toMatchObject({
        code: "fiscal.correction_unsupported",
        params: { saleId: ticket, tipoFactura: "F2", reason: "named_version_unrelated" },
      });
      expect(await registroCount()).toBe(before);
    },
  );

  it.each([
    ["the restatement a later one restates", "first"],
    ["the invoice a restatement restates", "ticket"],
  ] as const)("refuses a corrective naming %s, and records nothing", async (_name, superseded) => {
    const ticket = await ticketOfNine();
    const first = await file(
      {
        correctsSaleId: ticket,
        reason: "article_80",
        rectifiesSaleId: ticket,
        restatement: { replaced: nine, restated: six },
      },
      lessThree,
    );
    await file(
      {
        correctsSaleId: ticket,
        reason: "article_80",
        rectifiesSaleId: first,
        restatement: { replaced: six, restated: three },
      },
      lessThree,
    );
    const named = superseded === "first" ? first : ticket;
    const before = await registroCount();

    const refusal = await refusalOf(
      file(
        { correctsSaleId: ticket, reason: "article_80", rectifiesSaleId: named },
        figures("-1.10", at("10.00", "-1.00", "-0.10")),
      ),
    );

    expect(refusal).toEqual({
      code: "fiscal.correction_unsupported",
      params: { saleId: ticket, tipoFactura: "F2", reason: "named_version_superseded" },
    });
    expect(await registroCount()).toBe(before);
  });

  it("files a replacement of a refused receipt a restatement restates, naming the receipt", async () => {
    const ticket = await ticketOfNine();
    await suite.db.run(sql`
      update verifactu_submissions set estado = 'rechazado', codigo_error = '1112'
      where registro_id in (select id from verifactu_records where sale_id = ${ticket})
    `);
    await file(
      {
        correctsSaleId: ticket,
        reason: "article_80",
        rectifiesSaleId: ticket,
        restatement: { replaced: nine, restated: six },
      },
      lessThree,
    );
    const [ticketRow] = await stored(ticket);

    const replacement = await file(
      { correctsSaleId: ticket, reason: "other", replaces: true },
      nine,
    );

    const [row] = await stored(replacement);
    expect({
      tipoFactura: row!.tipo_factura,
      tipoRectificativa: row!.tipo_rectificativa,
      facturasRectificadas: row!.facturas_rectificadas,
    }).toEqual({
      tipoFactura: "R5",
      tipoRectificativa: "S",
      facturasRectificadas: {
        IDFacturaRectificada: [
          {
            IDEmisorFactura: ticketRow!.id_emisor_factura,
            NumSerieFactura: ticketRow!.num_serie_factura,
            FechaExpedicionFactura: "01-03-2026",
          },
        ],
      },
    });
  });

  it("refuses a replacement of a refused receipt naming a restatement a later one restates, and records nothing", async () => {
    const ticket = await ticketOfNine();
    await suite.db.run(sql`
      update verifactu_submissions set estado = 'rechazado', codigo_error = '1112'
      where registro_id in (select id from verifactu_records where sale_id = ${ticket})
    `);
    const first = await file(
      {
        correctsSaleId: ticket,
        reason: "article_80",
        rectifiesSaleId: ticket,
        restatement: { replaced: nine, restated: six },
      },
      lessThree,
    );
    await file(
      {
        correctsSaleId: ticket,
        reason: "article_80",
        rectifiesSaleId: first,
        restatement: { replaced: six, restated: three },
      },
      lessThree,
    );
    const before = await registroCount();

    const refusal = await refusalOf(
      file(
        { correctsSaleId: ticket, reason: "other", rectifiesSaleId: first, replaces: true },
        nine,
      ),
    );

    expect(refusal).toEqual({
      code: "fiscal.correction_unsupported",
      params: { saleId: ticket, tipoFactura: "F2", reason: "named_version_superseded" },
    });
    expect(await registroCount()).toBe(before);
  });

  it("refuses a named version it holds no record of", async () => {
    const ticket = await ticketOfNine();
    const unrecorded = brandSaleId("00000000-0000-4000-8000-000000000000");

    await expect(
      file(
        {
          correctsSaleId: ticket,
          reason: "article_80",
          rectifiesSaleId: unrecorded,
          restatement: { replaced: nine, restated: six },
        },
        lessThree,
        { linked: false },
      ),
    ).rejects.toMatchObject({
      code: "fiscal.sale_not_recorded",
      params: { saleId: unrecorded },
    });
  });
});

describe("recordSale — invoice type selection", () => {
  it("uses F1 (factura completa) once a real counterparty is supplied", async () => {
    const freshSaleId = brandSaleId("22222222-2222-4222-8222-222222222222");
    await withTransaction(suite.db, async (tx) => {
      // The sales row's own total is irrelevant here: only the registro's is asserted.
      await tx.insert(sales).values({
        id: freshSaleId,
        source: "device",
        deviceId,
        nodeId,
        seriesId,
        invoiceNumber: 999,
        issuedAt: "2026-03-01T12:05:00.000Z",
        issuedOffsetMinutes: 60,
        total: 0,
        // The filed per-rate desglose; `[]` — see the invoiceNumber 500 insert above.
        vatBreakdown: [],
        locale: "es-ES",
        invoiceLocales: ["es-ES"],
        fiscalBackend: "verifactu",
        fiscalState: "recorded",
      });
      await backend.recordSale(tx, {
        origin: deviceOrigin(deviceId),
        nodeId,
        saleId: freshSaleId,
        seriesId,
        seriesCode: "A",
        invoiceNumber: 999,
        issuedAt: new Date("2026-03-01T12:05:00.000Z"),
        offsetMinutes: 60,
        descriptionOfOperation: "Venta en establecimiento",
        total: decimal("12.10"),
        vatBreakdown: [{ rate: decimal("21.00"), base: decimal("10.00"), tax: decimal("2.10") }],
        counterparty: { taxId: "B12345674", legalName: "Cliente SL", countryCode: "ES" },
      });
    });
    const [row] = await suite.db
      .select()
      .from(verifactuRecords)
      .where(eq(verifactuRecords.numSerieFactura, "A/999"));
    expect(row?.tipoFactura).toBe("F1");
  });

  /** Records one recipient-identified sale directly through the backend. */
  async function sellWithRecipient(
    saleId: string,
    invoiceNumber: number,
    counterparty: Counterparty,
  ): Promise<void> {
    await withTransaction(suite.db, async (tx) => {
      await tx.insert(sales).values({
        id: saleId,
        source: "device",
        deviceId,
        nodeId,
        seriesId,
        invoiceNumber,
        issuedAt: "2026-03-01T12:05:00.000Z",
        issuedOffsetMinutes: 60,
        total: 0,
        vatBreakdown: [],
        locale: "es-ES",
        invoiceLocales: ["es-ES"],
        fiscalBackend: "verifactu",
        fiscalState: "recorded",
      });
      await backend.recordSale(tx, {
        origin: deviceOrigin(deviceId),
        nodeId,
        saleId: brandSaleId(saleId),
        seriesId,
        seriesCode: "A",
        invoiceNumber,
        issuedAt: new Date("2026-03-01T12:05:00.000Z"),
        offsetMinutes: 60,
        descriptionOfOperation: "Venta en establecimiento",
        total: decimal("12.10"),
        vatBreakdown: [{ rate: decimal("21.00"), base: decimal("10.00"), tax: decimal("2.10") }],
        counterparty,
      });
    });
  }

  it("names a Spanish recipient on the stored F1 record", async () => {
    await sellWithRecipient("88888888-8888-4888-8888-888888888888", 998, {
      taxId: "B12345674",
      legalName: "Cliente SL",
      countryCode: "ES",
    });

    const [row] = await suite.db
      .select()
      .from(verifactuRecords)
      .where(eq(verifactuRecords.numSerieFactura, "A/998"));
    expect(row?.destinatarios).toEqual({
      IDDestinatario: [{ NombreRazon: "Cliente SL", NIF: "B12345674" }],
    });
  });

  /**
   * Pins a DECISION: a foreign recipient that names no identifier type is refused rather than
   * guessed at, because a guessed AEAT identifier type would be filed into an append-only table and
   * could never be unfiled.
   */
  it("refuses a non-Spanish recipient rather than guessing an identifier type", async () => {
    await expect(
      sellWithRecipient("99999999-9999-4999-8999-999999999999", 997, {
        taxId: "FR12345678901",
        legalName: "Client SARL",
        countryCode: "FR",
      }),
    ).rejects.toMatchObject({
      code: "fiscal.foreign_recipient_unsupported",
      params: { countryCode: "FR" },
    });

    const rows = await suite.db
      .select()
      .from(verifactuRecords)
      .where(eq(verifactuRecords.numSerieFactura, "A/997"));
    expect(rows).toEqual([]);
  });

  it.each([
    { identifierType: "vat-number", idType: "02", id: "FR12345678901", invoiceNumber: 996 },
    { identifierType: "passport", idType: "03", id: "X1234567", invoiceNumber: 995 },
    { identifierType: "residence-country-id", idType: "04", id: "X1234567", invoiceNumber: 994 },
  ] as const)(
    "names a foreign recipient's $identifierType by AEAT identifier type $idType",
    async ({ identifierType, idType, id, invoiceNumber }) => {
      await sellWithRecipient(`77777777-7777-4777-8777-77777777${invoiceNumber}0`, invoiceNumber, {
        taxId: id,
        legalName: "Client SARL",
        countryCode: "BE",
        identifierType,
        identifierCountryCode: "fr",
      });

      const [row] = await suite.db
        .select()
        .from(verifactuRecords)
        .where(eq(verifactuRecords.numSerieFactura, `A/${invoiceNumber}`));
      expect(row?.destinatarios).toEqual({
        IDDestinatario: [
          { NombreRazon: "Client SARL", IDOtro: { CodigoPais: "FR", IDType: idType, ID: id } },
        ],
      });
    },
  );

  it("refuses a recipient whose identifier type does not fit its issuing country", async () => {
    await expect(
      sellWithRecipient("66666666-6666-4666-8666-666666666666", 993, {
        taxId: "X1234567",
        legalName: "Client SARL",
        countryCode: "FR",
        identifierType: "tax-number",
        identifierCountryCode: "FR",
      }),
    ).rejects.toMatchObject({
      code: "fiscal.record_invalid",
      params: { fields: ["identifierType"], codes: ["RECIPIENT_IDENTIFIER_INVALID"] },
    });

    const rows = await suite.db
      .select()
      .from(verifactuRecords)
      .where(eq(verifactuRecords.numSerieFactura, "A/993"));
    expect(rows).toEqual([]);
  });
});

describe("recordSale — an invoice issued on a later day than the sale", () => {
  /** Records one sale directly through the backend, issued at `issuedAt` at +01:00. */
  async function fileSale(
    saleId: string,
    invoiceNumber: number,
    issuedAt: Date,
    filing?: { operationDate?: string },
    counterparty: Counterparty | null = null,
  ) {
    await withTransaction(suite.db, async (tx) => {
      await tx.insert(sales).values({
        id: saleId,
        source: "device",
        deviceId,
        nodeId,
        seriesId,
        invoiceNumber,
        issuedAt: issuedAt.toISOString(),
        issuedOffsetMinutes: 60,
        total: 0,
        vatBreakdown: [],
        locale: "es-ES",
        invoiceLocales: ["es-ES"],
        fiscalBackend: "verifactu",
        fiscalState: "recorded",
      });
      await backend.recordSale(
        tx,
        {
          origin: deviceOrigin(deviceId),
          nodeId,
          saleId: brandSaleId(saleId),
          seriesId,
          seriesCode: "A",
          invoiceNumber,
          issuedAt,
          offsetMinutes: 60,
          descriptionOfOperation: "Venta en establecimiento",
          total: decimal("12.10"),
          vatBreakdown: [{ rate: decimal("21.00"), base: decimal("10.00"), tax: decimal("2.10") }],
          counterparty,
        },
        filing,
      );
    });
    const { rows } = await suite.db.execute<Record<string, unknown>>(
      sql`select * from verifactu_records where sale_id = ${saleId}`,
    );
    const row = decodeRegistroRow(rows[0]!);
    return { row, record: fromRegistroRow(row) as RegistroAlta };
  }

  const issuedNextMorning = new Date("2026-03-15T08:10:00Z");

  it("files the earlier sale day as FechaOperacion on a simplified invoice", async () => {
    const { row, record } = await fileSale(
      "a1111111-1111-4111-8111-111111111111",
      801,
      issuedNextMorning,
      { operationDate: "2026-03-14" },
    );

    expect(record.TipoFactura).toBe("F2");
    expect(record.FechaOperacion).toBe("14-03-2026");
    expect(record.IDFactura.FechaExpedicionFactura).toBe("15-03-2026");
    expect(row.fecha_operacion).toBe("2026-03-14");
    expect(validate(record, { now: issuedNextMorning })).toEqual([]);
  });

  it("files the earlier sale day as FechaOperacion on a full invoice", async () => {
    const { row, record } = await fileSale(
      "a2222222-2222-4222-8222-222222222222",
      802,
      issuedNextMorning,
      { operationDate: "2026-03-14" },
      { taxId: "B12345674", legalName: "Cliente SL", countryCode: "ES" },
    );

    expect(record.TipoFactura).toBe("F1");
    expect(record.FechaOperacion).toBe("14-03-2026");
    expect(row.fecha_operacion).toBe("2026-03-14");
    expect(validate(record, { now: issuedNextMorning })).toEqual([]);
  });

  it("files the last day of the year when the invoice is issued on New Year's Day", async () => {
    // 00:10 on 1 January at +01:00.
    const newYear = new Date("2026-12-31T23:10:00Z");
    const { row, record } = await fileSale("a3333333-3333-4333-8333-333333333333", 803, newYear, {
      operationDate: "2026-12-31",
    });

    expect(record.FechaOperacion).toBe("31-12-2026");
    expect(record.IDFactura.FechaExpedicionFactura).toBe("01-01-2027");
    expect(row.fecha_operacion).toBe("2026-12-31");
  });

  it("files no FechaOperacion when handed no sale day", async () => {
    const { row, record } = await fileSale(
      "a4444444-4444-4444-8444-444444444444",
      804,
      issuedNextMorning,
    );

    expect(record).not.toHaveProperty("FechaOperacion");
    expect(row.fecha_operacion).toBeNull();
  });

  it.each([
    {
      name: "the issue day itself",
      operationDate: "2026-03-15",
      saleId: "a6666666-6666-4666-8666-666666666666",
      invoiceNumber: 806,
    },
    {
      name: "a later day",
      operationDate: "2026-03-16",
      saleId: "a7777777-7777-4777-8777-777777777777",
      invoiceNumber: 807,
    },
    {
      name: "a malformed day",
      operationDate: "2026-3-14",
      saleId: "a8888888-8888-4888-8888-888888888888",
      invoiceNumber: 808,
    },
  ])(
    "records the sale with no FechaOperacion when handed $name",
    async ({ operationDate, saleId, invoiceNumber }) => {
      const { row, record } = await fileSale(saleId, invoiceNumber, issuedNextMorning, {
        operationDate,
      });

      expect(record).not.toHaveProperty("FechaOperacion");
      expect(row.fecha_operacion).toBeNull();
      expect(record.IDFactura.FechaExpedicionFactura).toBe("15-03-2026");
    },
  );

  it("leaves the fingerprint unchanged by the sale day", async () => {
    const { row, record } = await fileSale(
      "a5555555-5555-4555-8555-555555555555",
      805,
      issuedNextMorning,
      { operationDate: "2026-03-14" },
    );
    const withoutDate = fromRegistroRow({ ...row, fecha_operacion: null }) as RegistroAlta;

    expect(record.FechaOperacion).toBe("14-03-2026");
    expect(withoutDate).not.toHaveProperty("FechaOperacion");
    expect(computeHuella(withoutDate)).toBe(row.huella);
    // The control: a field the fingerprint does cover moves it.
    expect(computeHuella({ ...withoutDate, TipoFactura: "F1" })).not.toBe(row.huella);
  });
});

describe("the membership chart on each record", () => {
  /** The statements that read the held chart while `body` runs. */
  async function chartReads<T>(body: () => Promise<T>): Promise<number> {
    let reads = 0;
    const count = (method: "all" | "get") => {
      const original = StatementSync.prototype[method];
      return vi.spyOn(StatementSync.prototype, method).mockImplementation(function (
        this: StatementSync,
        ...args
      ) {
        if (/\bfrom\s+"node_membership"/i.test(this.sourceSQL)) reads++;
        return Reflect.apply(original, this, args) as never;
      });
    };
    const spies = [count("all"), count("get")];
    try {
      await body();
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
    return reads;
  }

  beforeEach(async () => {
    await writeNodeMembership(suite.db, {
      body: {
        term: 2,
        nodes: [{ nodeId, contactUrl: "https://primary", standing: "serving-primary" }],
      },
      signerNodeId: nodeId,
      signature: "sig-2",
      endorsements: [],
    });
  });

  it("reads the chart once to record a sale", async () => {
    expect(await chartReads(() => sell())).toBe(1);
  });

  it("reads the chart once to record a cancellation", async () => {
    const { saleId } = await sell();
    expect(
      await chartReads(() =>
        withTransaction(suite.db, (tx) => backend.recordVoid(tx, saleId, "staff error", nodeId)),
      ),
    ).toBe(1);
  });

  it("reads the chart once to record a correction", async () => {
    const { saleId: correctsSaleId } = await sell();
    const changes = await observeSubmissionChanges(suite.db);
    const reads = await chartReads(() =>
      withTransaction(suite.db, async (tx) => {
        const [series] = await tx
          .insert(invoiceSeries)
          .values({ nodeId, code: "R", purpose: "corrective" })
          .returning({ id: invoiceSeries.id });
        const issuedAt = steadyClock.now().instant;
        const [corrective] = await tx
          .insert(sales)
          .values({
            source: "device",
            deviceId,
            nodeId,
            seriesId: series!.id,
            invoiceNumber: 1,
            issuedAt: issuedAt.toISOString(),
            issuedOffsetMinutes: 60,
            total: -1441,
            vatBreakdown: [],
            correctsSaleId,
            correctionReason: "article_80",
            locale: "es",
            invoiceLocales: ["es"],
            fiscalBackend: "verifactu",
            fiscalState: "recorded",
          })
          .returning({ id: sales.id });
        await backend.recordCorrection(
          tx,
          {
            origin: deviceOrigin(deviceId),
            nodeId,
            saleId: brandSaleId(corrective!.id),
            seriesId: brandSeriesId(series!.id),
            seriesCode: "R",
            invoiceNumber: 1,
            issuedAt,
            offsetMinutes: 60,
            descriptionOfOperation: "Rectificacion por diferencias",
            total: decimal("-14.41"),
            vatBreakdown: [
              { rate: decimal("21.00"), base: decimal("-10.00"), tax: decimal("-2.10") },
              { rate: decimal("10.00"), base: decimal("-2.10"), tax: decimal("-0.21") },
            ],
            counterparty: null,
          },
          { correctsSaleId, reason: "article_80" },
        );
      }),
    );
    expect(reads).toBe(1);
    expect(changes).toEqual(["sales", "fiscal_submission_queued"]);
  });
});

describe("checkIntegrity", () => {
  it("reports nothing checked on a node that has never sold", async () => {
    const report = await withTransaction(suite.db, (tx) => backend.checkIntegrity(tx, nodeId));
    expect(report).toEqual({ ok: true, checked: 0, issues: [] });
  });

  it("verifies against the chain the same node actually has after a sale", async () => {
    await sell();
    const report = await withTransaction(suite.db, (tx) => backend.checkIntegrity(tx, nodeId));
    expect(report.ok).toBe(true);
  });
});

describe("pendingCount", () => {
  it("counts the pending verifactu_submissions row a sale just created", async () => {
    await sell();
    expect(await backend.pendingCount(nodeId)).toBe(1);
  });

  it("does not count another node's pending records", async () => {
    await sell();
    const other = await seedTaxpayerWithSif(suite.db);
    expect(await backend.pendingCount(other.nodeId)).toBe(0);
  });

  it("drops once the sidecar row is no longer pendiente", async () => {
    await sell();
    await suite.db.execute(sql`update verifactu_submissions set estado = 'aceptado'`);
    expect(await backend.pendingCount(nodeId)).toBe(0);
  });
});

/**
 * Idempotent replay returns the filed desglose and derives its QR from the stored record. The
 * server's working-order.pay-and-dispatch.test.ts and till-api.fiscal-sale-paths.test.ts suites
 * exercise replay through the backend.
 */
describe("filedReceiptFor", () => {
  it("returns the filed issuer after the taxpayer's own identity changes", async () => {
    // The assertion concerns persisted values: the issuer as FILED, not the taxpayer's current one.
    const { saleId } = await sell();
    const original = await suite.db.execute<{ legal_name: string; tax_id: string }>(
      sql`select legal_name, tax_id from taxpayer limit 1`,
    );
    const issuer = { legalName: original.rows[0]!.legal_name, taxId: original.rows[0]!.tax_id };
    await suite.db.execute(
      sql`update taxpayer set legal_name = 'New venue identity', tax_id = 'changed-tax-id'`,
    );
    const filed = await withTransaction(suite.db, (tx) => backend.filedReceiptFor(tx, saleId));
    expect(filed).toHaveProperty("issuer", issuer);
    const current = await suite.db.execute<{ legal_name: string; tax_id: string }>(
      sql`select legal_name, tax_id from taxpayer limit 1`,
    );
    expect(current.rows[0]).toEqual({
      legal_name: "New venue identity",
      tax_id: "changed-tax-id",
    });
  });

  it("returns the exact filed difference-method desglose, not a recompute", async () => {
    // A basket whose FILED figures are the difference method (tax = gross − base) and DIVERGE from a
    // naive base×rate recompute — the whole reason a replay must READ the filed record. For the 21%
    // group, gross 100.00 → base round(100×100/121) = 82.64, filed tax 100.00 − 82.64 = 17.36; the
    // normal method round(82.64 × 0.21) = 17.35 (asserted as the control below). A recomputing
    // implementation would return 17.35; `filedReceiptFor` returns the stored 17.36.
    const freshSaleId = brandSaleId("77777777-7777-4777-8777-777777777777");
    const vatBreakdown = [
      { rate: decimal("21.00"), base: decimal("82.64"), tax: decimal("17.36") },
      { rate: decimal("10.00"), base: decimal("9.09"), tax: decimal("0.91") },
    ];
    // The sale row must exist first (`verifactu_records.sale_id` references it).
    const ref = await withTransaction(suite.db, async (tx) => {
      await tx.insert(sales).values({
        id: freshSaleId,
        source: "device",
        deviceId,
        nodeId,
        seriesId,
        invoiceNumber: 700,
        issuedAt: "2026-03-01T12:05:00.000Z",
        issuedOffsetMinutes: 60,
        total: 11000,
        // The filed per-rate desglose; `[]` — see the invoiceNumber 500 insert above.
        vatBreakdown: [],
        locale: "es-ES",
        invoiceLocales: ["es-ES"],
        fiscalBackend: "verifactu",
        fiscalState: "recorded",
      });
      return backend.recordSale(tx, {
        origin: deviceOrigin(deviceId),
        nodeId,
        saleId: freshSaleId,
        seriesId,
        seriesCode: "A",
        invoiceNumber: 700,
        issuedAt: new Date("2026-03-01T12:05:00.000Z"),
        offsetMinutes: 60,
        descriptionOfOperation: "Venta en establecimiento",
        total: decimal("110.00"),
        vatBreakdown,
        counterparty: null,
      });
    });
    expect(ref.verificationUrl).toBeTruthy();

    const filed = await withTransaction(suite.db, (tx) => backend.filedReceiptFor(tx, freshSaleId));
    expect(filed).toBeDefined();
    // The QR re-derived from the stored record equals the one `recordSale` returned at filing time.
    expect(filed!.verificationUrl).toBe(ref.verificationUrl);
    // The EXACT filed difference-method figures round-trip, element for element and in order.
    expect(filed!.vatBreakdown).toEqual([
      { rate: "21.00", base: "82.64", tax: "17.36" },
      { rate: "10.00", base: "9.09", tax: "0.91" },
    ]);
    // Control: the normal method gives 17.35 for the 21% group, so a recomputing implementation
    // fails the assertion above.
    const normalTax = divideDecimal(
      multiplyDecimal(decimal("82.64"), decimal("21.00")),
      decimal("100"),
      MONEY_SCALE,
    );
    expect(normalTax).toBe("17.35");
    expect(filed!.vatBreakdown[0]!.tax).toBe("17.36");
  });

  it("returns undefined for a sale with no filed alta", async () => {
    const neverFiled = brandSaleId("00000000-0000-4000-8000-000000000000");
    const filed = await withTransaction(suite.db, (tx) => backend.filedReceiptFor(tx, neverFiled));
    expect(filed).toBeUndefined();
  });
});
