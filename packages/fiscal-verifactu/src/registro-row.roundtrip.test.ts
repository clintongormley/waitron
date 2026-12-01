import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { buildAltaRecord, buildAnulacionRecord, serializeEnvio } from "@waitron/verifactu";
import type { AltaInput, Cabecera, EnvioRegistro, RegistroAlta } from "@waitron/verifactu";
import { verifactuRecords } from "./schema/verifactu-records.js";
import {
  decodeRegistroRow,
  fromRegistroRow,
  toRegistroRow,
  type RegistroRow,
} from "./registro-row.js";
import { seedSale, seedNode, TEST_NIF, TEST_SISTEMA, type SeededNode } from "./testing/seed.js";
import { deviceOrigin } from "@waitron/shared";

// Record flattening, storage, rehydration and XML assembly, without concurrency: one writer
// against one venue database is all these cases need.
const suite = useVenueDb({ migrations: TEST_MIGRATIONS });

let node: SeededNode;

beforeEach(async () => {
  node = await seedNode(suite.db);
});

// Distinct invoice number per sale, so successive `seedSale` calls in one test never collide on the
// series' number — each `seedNode` mints its own series, but a test may seed more than one sale.
let invoiceSequence = 0;

/**
 * Flattens `record` through `toRegistroRow`, inserts it under a fresh sale on the shared till, and
 * returns the raw `select *` row — the snake_case `RegistroRow` shape `fromRegistroRow` reads.
 * `secuencia: 1` + a `PrimerRegistro` record keeps every stored row a first record, so the tests
 * need no chain bookkeeping at all.
 */
async function storeAndReadBack(record: RegistroAlta): Promise<RegistroRow> {
  invoiceSequence += 1;
  const saleId = await seedSale(suite.db, node, invoiceSequence);
  const row = toRegistroRow(record, {
    origin: deviceOrigin(node.deviceId),
    nodeId: node.nodeId,
    sifId: node.sifId,
    saleId,
    secuencia: 1,
    // Must equal the record's own offsetMinutes, so `fromRegistroRow` reproduces the exact
    // FechaHoraHusoGenRegistro literal that was hashed.
    offsetMinutes: 120,
    entorno: "production",
  });
  await suite.db.insert(verifactuRecords).values(row);
  const { rows } = await suite.db.execute<Record<string, unknown>>(
    sql`select * from verifactu_records where sale_id = ${saleId}`,
  );
  const raw = rows[0];
  if (raw === undefined) throw new Error(`storeAndReadBack: no row for sale ${saleId}`);
  return decodeRegistroRow(raw);
}

/** The reachable v1 case: an R5 rectificativa por diferencias — TipoRectificativa "I", one rectified
 * invoice, negative totals. PrimerRegistro so no predecessor is needed. */
function r5RectificativaInput(): AltaInput {
  return {
    IDEmisorFactura: TEST_NIF,
    NumSerieFactura: "R/1",
    FechaExpedicionFactura: new Date("2026-07-21T00:00:00+02:00"),
    NombreRazonEmisor: "Waitron SL",
    TipoFactura: "R5",
    TipoRectificativa: "I",
    FacturasRectificadas: [
      {
        IDEmisorFactura: TEST_NIF,
        NumSerieFactura: "A/7",
        FechaExpedicionFactura: new Date("2026-07-20T00:00:00+02:00"),
      },
    ],
    DescripcionOperacion: "Rectificacion por diferencias",
    Desglose: [
      {
        BaseImponibleOimporteNoSujeto: "-102.02",
        CuotaRepercutida: "-21.43",
        TipoImpositivo: "21",
        CalificacionOperacion: "S1",
      },
    ],
    CuotaTotal: "-21.43",
    ImporteTotal: "-123.45",
    SistemaInformatico: TEST_SISTEMA,
    generadoEn: new Date(Date.UTC(2026, 6, 21, 17, 20, 30)),
    offsetMinutes: 120,
    Encadenamiento: { PrimerRegistro: "S" },
  };
}

describe("registro-row round-trip of the four AEAT rectificativa fields", () => {
  it("round-trips an R5 rectificativa including TipoRectificativa and FacturasRectificadas", async () => {
    // A stored rectificativa must rebuild into the SAME record it was flattened from, four AEAT
    // fields and all — otherwise the drainer files it stripped of its mandatory TipoRectificativa
    // and AEAT rejects it (error 1114). A full deep-equal is the strongest form: it fails if ANY
    // field the record carried fails to survive storage.
    const built = buildAltaRecord(r5RectificativaInput());
    const row = await storeAndReadBack(built);

    expect(fromRegistroRow(row)).toEqual(built);
    // Named, not only covered by the deep-equal, so a regression report points straight at the two
    // rectificativa fields.
    const rebuilt = fromRegistroRow(row) as RegistroAlta;
    expect(rebuilt.TipoRectificativa).toBe("I");
    expect(rebuilt.FacturasRectificadas).toEqual(built.FacturasRectificadas);
  });

  it("round-trips an R5 rectificativa in S mode — TipoRectificativa, FacturasRectificadas and ImporteRectificacion", async () => {
    // The rectificativa trio non-null on one R5 registro: proves ImporteRectificacion survives
    // storage (the S-mode field, absent from the I-mode case above) alongside TipoRectificativa and
    // FacturasRectificadas — the "present" arm of three of fromRegistroRow's conditional spreads.
    //
    // FacturasSustituidas — the F3 canje block — is deliberately NOT set here:
    // verifactu_records_facturas_sustituidas_f3_ck requires it to sit on an F3. The F3 case below covers it.
    const built = buildAltaRecord({
      ...r5RectificativaInput(),
      TipoRectificativa: "S",
      ImporteRectificacion: {
        BaseRectificada: "102.02",
        CuotaRectificada: "21.43",
        CuotaRecargoRectificado: "0.00",
      },
    });
    const row = await storeAndReadBack(built);

    expect(fromRegistroRow(row)).toEqual(built);
  });

  /** A restatement of a full invoice: an R1 by substitution naming its customer. */
  function r1RestatementInput(): AltaInput {
    return {
      ...r5RectificativaInput(),
      TipoFactura: "R1",
      TipoRectificativa: "S",
      Destinatarios: {
        IDDestinatario: [{ NombreRazon: "Cliente Empresarial SL", NIF: "B12345678" }],
      },
      FechaOperacion: new Date("2026-07-18T00:00:00+02:00"),
      Desglose: [
        {
          BaseImponibleOimporteNoSujeto: "5.45",
          CuotaRepercutida: "0.55",
          TipoImpositivo: "10",
          CalificacionOperacion: "S1",
        },
      ],
      CuotaTotal: "0.55",
      ImporteTotal: "6.00",
      ImporteRectificacion: { BaseRectificada: "8.18", CuotaRectificada: "0.82" },
    };
  }

  it("round-trips an R1 restatement with its operation date and non-zero rectified amounts", async () => {
    const built = buildAltaRecord(r1RestatementInput());
    const row = await storeAndReadBack(built);

    const rebuilt = fromRegistroRow(row);
    expect(rebuilt).toEqual(built);
    expect((rebuilt as RegistroAlta).ImporteRectificacion).toEqual(
      expect.objectContaining({ BaseRectificada: "8.18", CuotaRectificada: "0.82" }),
    );
    expect(row.fecha_operacion).not.toBeNull();
  });

  it("refuses an operation date on an R1 by differences", () => {
    const built = buildAltaRecord({
      ...r1RestatementInput(),
      TipoRectificativa: "I",
      ImporteRectificacion: undefined,
    });

    expect(() =>
      toRegistroRow(built, {
        origin: deviceOrigin(node.deviceId),
        nodeId: node.nodeId,
        sifId: node.sifId,
        saleId: "unused" as never,
        secuencia: 1,
        offsetMinutes: 120,
        entorno: "production",
      }),
    ).toThrow(
      expect.objectContaining({
        code: "fiscal.record_invalid",
        params: { fields: ["FechaOperacion"], codes: ["UNSUPPORTED_FIELD"] },
      }),
    );
  });

  it("round-trips an F3 canje carrying FacturasSustituidas and Destinatarios", async () => {
    // The fourth conditional-spread "present" arm, plus the recipient: FacturasSustituidas names
    // the substituted simplified tickets on an F3 canje, and Destinatarios carries the recipient an
    // F3 must always bear. An F3 is a full invoice with a POSITIVE total and carries none of the
    // three rectificativa fields; verifactu_records_facturas_sustituidas_f3_ck requires the block to sit on
    // an F3, so this is the one record shape that stores both.
    const built = buildAltaRecord({
      IDEmisorFactura: TEST_NIF,
      NumSerieFactura: "F3/1",
      FechaExpedicionFactura: new Date("2026-07-21T00:00:00+02:00"),
      NombreRazonEmisor: "Waitron SL",
      TipoFactura: "F3",
      FacturasSustituidas: [
        {
          IDEmisorFactura: TEST_NIF,
          NumSerieFactura: "A/8",
          FechaExpedicionFactura: new Date("2026-07-20T00:00:00+02:00"),
        },
      ],
      Destinatarios: {
        IDDestinatario: [{ NombreRazon: "Cliente Empresarial SL", NIF: "B12345678" }],
      },
      DescripcionOperacion: "Canje de tiques simplificados",
      Desglose: [
        {
          BaseImponibleOimporteNoSujeto: "102.02",
          CuotaRepercutida: "21.43",
          TipoImpositivo: "21",
          CalificacionOperacion: "S1",
        },
      ],
      CuotaTotal: "21.43",
      ImporteTotal: "123.45",
      SistemaInformatico: TEST_SISTEMA,
      generadoEn: new Date(Date.UTC(2026, 6, 21, 17, 20, 30)),
      offsetMinutes: 120,
      Encadenamiento: { PrimerRegistro: "S" },
    });
    const row = await storeAndReadBack(built);

    const rebuilt = fromRegistroRow(row) as RegistroAlta;
    expect(rebuilt).toEqual(built);
    // Named, not only covered by the deep-equal, so a regression report points straight at the two
    // fields the F3 canje record exists to carry.
    expect(rebuilt.FacturasSustituidas).toEqual(built.FacturasSustituidas);
    expect(rebuilt.Destinatarios).toEqual(built.Destinatarios);
  });

  it("round-trips an alta with none of the optional blocks, leaving all four fields absent (not null)", async () => {
    // The "absent" arm of every conditional spread: an alta carrying none of the four must have
    // them OMITTED when rehydrated, not set to null — buildAltaRecord itself omits an absent field,
    // so a `TipoRectificativa: null` on the rebuilt side would break the deep-equal against a record
    // that has no such key at all.
    //
    // F2, not F1: this record goes to the database only, never through `validate`, because it
    // calls `buildAltaRecord` directly. A missing `Destinatarios` on an F1 is the fault the chain
    // guard refuses, so building one here would leave a fixture describing a record production
    // code can no longer produce. The rate is written with its two decimals only so the literal
    // matches what `buildAltaRecord` emits — it runs every rate through `formatAmountExact`, so a
    // bare "21" would reach `validate` as "21.00" and raise nothing. The round-trip property this
    // case exists for is unaffected by either value.
    const built = buildAltaRecord({
      IDEmisorFactura: TEST_NIF,
      NumSerieFactura: "A/9",
      FechaExpedicionFactura: new Date("2026-07-20T00:00:00+02:00"),
      NombreRazonEmisor: "Waitron SL",
      TipoFactura: "F2",
      DescripcionOperacion: "Venta en establecimiento",
      Desglose: [
        {
          BaseImponibleOimporteNoSujeto: "102.02",
          CuotaRepercutida: "21.43",
          TipoImpositivo: "21.00",
          CalificacionOperacion: "S1",
        },
      ],
      CuotaTotal: "21.43",
      ImporteTotal: "123.45",
      SistemaInformatico: TEST_SISTEMA,
      generadoEn: new Date(Date.UTC(2026, 6, 20, 17, 20, 30)),
      offsetMinutes: 120,
      Encadenamiento: { PrimerRegistro: "S" },
    });
    const row = await storeAndReadBack(built);

    const rebuilt = fromRegistroRow(row) as RegistroAlta;
    expect(rebuilt).toEqual(built);
    expect("TipoRectificativa" in rebuilt).toBe(false);
    expect("FacturasRectificadas" in rebuilt).toBe(false);
    expect("FacturasSustituidas" in rebuilt).toBe(false);
    expect("ImporteRectificacion" in rebuilt).toBe(false);
    // The recipient's "absent" arm too: an alta with no recipient (and the R5 above) stores a NULL
    // `destinatarios`, and a rehydrated record must OMIT the key, never set it to null.
    expect("Destinatarios" in rebuilt).toBe(false);
  });
});

describe("drain serialisation files the mandatory rectificativa fields (the gap-closing test)", () => {
  it("produces AEAT XML carrying TipoRectificativa and FacturasRectificadas from a stored row", async () => {
    // A rectificativa registro is stored, then run through the path the drainer submits by
    // (drain.ts's `toEnvioRegistro` -> serializeEnvio). If the four fields did not survive
    // `fromRegistroRow`, the XML AEAT receives would omit the mandatory TipoRectificativa and be
    // rejected (error 1114). Built directly via `toRegistroRow`, NOT through `recordCorrection`, so
    // this isolates the storage round-trip and serialisation from the record-assembly path.
    const built = buildAltaRecord(r5RectificativaInput());
    const row = await storeAndReadBack(built);

    // Mirrors drain.ts's `toEnvioRegistro` and `cabeceraFor`, both module-private:
    // rebuild the record, stamp our registro id as RefExterna, and wrap it as the drainer does.
    const record = fromRegistroRow(row) as RegistroAlta;
    const envio: EnvioRegistro = { RegistroAlta: { ...record, RefExterna: row.id } };
    const cabecera: Cabecera = {
      ObligadoEmision: { NombreRazon: row.nombre_razon_emisor, NIF: row.id_emisor_factura },
    };

    const xml = serializeEnvio(cabecera, [envio]);

    expect(xml).toContain("<sf:TipoRectificativa>I</sf:TipoRectificativa>");
    expect(xml).toContain("<sf:FacturasRectificadas>");
    // The rectified invoice's identity reached the wire too, inside FacturasRectificadas.
    expect(xml).toContain("<sf:NumSerieFactura>A/7</sf:NumSerieFactura>");
  });
});

describe("decodeRegistroRow", () => {
  it("hands back exactly what drizzle's own typed select hands back", async () => {
    // The drift guard for `decodeRegistroRow`, and the reason that function derives its work from
    // `getTableColumns` rather than from a list of column names somebody wrote down: the property
    // asserted here is "a decoded raw row IS drizzle's typed select, renamed", so a column added
    // to `verifactu_records` later is covered without either side being touched.
    //
    // The record is an F3 canje because it is the storable shape that leaves the most JSON columns
    // non-null at once — `facturas_sustituidas`, `destinatarios`, `desglose` and
    // `sistema_informatico` — and `verifactu_records_facturas_sustituidas_f3_ck` refuses the block on any
    // other `tipo_factura`. A null column proves nothing here: `decodeRegistroRow` skips nulls, so
    // a row whose JSON columns were all null would pass this case with the decoding deleted.
    const built = buildAltaRecord({
      IDEmisorFactura: TEST_NIF,
      NumSerieFactura: "F3/2",
      FechaExpedicionFactura: new Date("2026-07-21T00:00:00+02:00"),
      NombreRazonEmisor: "Waitron SL",
      TipoFactura: "F3",
      FacturasSustituidas: [
        {
          IDEmisorFactura: TEST_NIF,
          NumSerieFactura: "A/8",
          FechaExpedicionFactura: new Date("2026-07-20T00:00:00+02:00"),
        },
      ],
      Destinatarios: {
        IDDestinatario: [{ NombreRazon: "Cliente Empresarial SL", NIF: "B12345678" }],
      },
      DescripcionOperacion: "Canje de tiques simplificados",
      Desglose: [
        {
          BaseImponibleOimporteNoSujeto: "102.02",
          CuotaRepercutida: "21.43",
          TipoImpositivo: "21",
          CalificacionOperacion: "S1",
        },
      ],
      CuotaTotal: "21.43",
      ImporteTotal: "123.45",
      SistemaInformatico: TEST_SISTEMA,
      generadoEn: new Date(Date.UTC(2026, 6, 21, 17, 20, 30)),
      offsetMinutes: 120,
      Encadenamiento: { PrimerRegistro: "S" },
    });
    const decoded = await storeAndReadBack(built);

    const [typed] = await suite.db
      .select()
      .from(verifactuRecords)
      .where(eq(verifactuRecords.id, decoded.id));

    // Compared by VALUE under the snake_case names, not key by key: `toEqual` on the whole object
    // is what makes a column nobody thought about part of the assertion.
    const renamed = Object.fromEntries(
      Object.entries(typed as Record<string, unknown>).map(([key, value]) => [
        key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`),
        value,
      ]),
    );
    expect(decoded).toEqual(renamed);
    // Named as well, because the deep-equal above would also hold if BOTH sides were text.
    expect(Array.isArray(decoded.desglose)).toBe(true);
    expect(typeof decoded.facturas_sustituidas).toBe("object");
    expect(typeof decoded.destinatarios).toBe("object");
    expect(decoded.primer_registro).toBe(true);
  });
});

describe("toRegistroRow — an anulación's issuer name", () => {
  it("refuses an anulación with no issuer name in its context", () => {
    const record = buildAnulacionRecord({
      IDEmisorFacturaAnulada: TEST_NIF,
      NumSerieFacturaAnulada: "A/1",
      FechaExpedicionFacturaAnulada: new Date("2026-07-20T00:00:00+02:00"),
      SistemaInformatico: TEST_SISTEMA,
      Encadenamiento: { PrimerRegistro: "S" },
      generadoEn: new Date("2026-07-20T17:20:30+02:00"),
      offsetMinutes: 120,
    });
    expect(() =>
      toRegistroRow(record, {
        origin: deviceOrigin(node.deviceId),
        nodeId: node.nodeId,
        sifId: node.sifId,
        saleId: "s",
        secuencia: 1,
        offsetMinutes: 120,
        entorno: "production",
      }),
    ).toThrow("an anulación needs nombreRazonEmisor");
  });
});
