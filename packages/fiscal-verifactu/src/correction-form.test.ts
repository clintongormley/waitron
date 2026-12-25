import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { recordCorrection, recordSale } from "@waitron/core";
import { buildCadena, serializeEnvio, validate } from "@waitron/verifactu";
import type { Cabecera, RegistroAlta } from "@waitron/verifactu";
import { createFakeAeat } from "@waitron/verifactu/testing";
import { invoiceSeries, newId, nowIso, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { hashPin, loginWithPin } from "@waitron/identity";
import { seriesId as brandSeriesId, deviceOrigin } from "@waitron/shared";
import type { DeviceId, NodeId, SaleId, SeriesId } from "@waitron/shared";
import type { TrustedClock } from "@waitron/fiscal";
import { clockAt, seedCorrectionByDifferences } from "@waitron/core/test/fixtures.js";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { seedTaxpayerWithSif } from "../test/fixtures.js";
import { saleInput, staticResolver, steadyClock } from "../test/write-path-fixtures.js";
import { VerifactuBackend } from "./backend.js";
import { reconcile } from "./reconcile.js";
import { decodeRegistroRow, fromRegistroRow } from "./registro-row.js";

/**
 * Pins, as literals, what a by-differences corrective files: the stored fields, the string its
 * fingerprint is computed over, and the XML AEAT receives, for a corrective issued on the
 * original's day and on a later one. The last pins what a receipt's restatement files through
 * `recordCorrection`.
 */
const suite = useVenueDb({ migrations: TEST_MIGRATIONS });

let backend: VerifactuBackend;
let deviceId: DeviceId;
let nodeId: NodeId;
let seriesId: SeriesId;
let rectSeriesId: SeriesId;
let rectifySessionId: string;

beforeEach(async () => {
  ({ deviceId, nodeId, seriesId } = await seedTaxpayerWithSif(suite.db, { nif: "20009999E" }));
  const [series] = await suite.db
    .insert(invoiceSeries)
    .values({ nodeId, code: "R", purpose: "corrective" })
    .returning({ id: invoiceSeries.id });
  rectSeriesId = brandSeriesId(series!.id);
  const rows = await seedPersons(suite.db, {
    id: newId(),
    createdAt: nowIso(),
    displayName: "P",
    pinHash: hashPin("1234"),
    role: "supervisor",
  });
  const session = await withTransaction(suite.db, (tx) =>
    loginWithPin(tx, { deviceId, personId: rows[0]!.id, pin: "1234" }),
  );
  rectifySessionId = session.id;
  backend = new VerifactuBackend({
    deploymentEnvironment: "production",
    clock: steadyClock,
    db: suite.db,
  });
});

/** Four days after the original, at another time of day. */
const laterDayClock: TrustedClock = {
  ...steadyClock,
  now: () => ({ ...steadyClock.now(), instant: new Date("2026-03-05T19:40:00+01:00") }),
};

async function correctedSale(correctionClock: TrustedClock = steadyClock): Promise<SaleId> {
  const { saleId: original } = await withTransaction(suite.db, (tx) =>
    recordSale(tx, backend, saleInput({ nodeId, seriesId })),
  );
  // A receipt's first partial correction is a restatement: one by differences follows another.
  await seedCorrectionByDifferences(suite.db, { deviceId, nodeId, seriesId }, original);
  const { saleId } = await withTransaction(suite.db, (tx) =>
    recordCorrection(tx, backend, {
      operationDescription: "Venta en establecimiento",
      origin: deviceOrigin(deviceId),
      nodeId,
      seriesId: rectSeriesId,
      correctsSaleId: original,
      total: "-2.31",
      lines: [
        {
          lineNo: 1,
          name: "Agua",
          descriptions: { "es-ES": "Agua" },
          quantity: "-1",
          unitPrice: "2.10",
          vatRate: "10.00",
          lineTotal: "-2.10",
        },
      ],
      authz: { sessionId: rectifySessionId },
      clock: correctionClock,
    }),
  );
  return saleId;
}

describe("a by-differences corrective's filed form", () => {
  it("files the pinned fields, fingerprint input and envelope", async () => {
    const saleId = await correctedSale();
    const { rows } = await suite.db.execute<Record<string, unknown>>(
      sql`select * from verifactu_records where sale_id = ${saleId}`,
    );
    const row = decodeRegistroRow(rows[0]!);

    expect({
      tipoFactura: row.tipo_factura,
      tipoRectificativa: row.tipo_rectificativa,
      importeRectificacion: row.importe_rectificacion,
      facturasRectificadas: row.facturas_rectificadas,
      desglose: row.desglose,
      cuotaTotal: row.cuota_total,
      importeTotal: row.importe_total,
    }).toMatchInlineSnapshot(`
      {
        "cuotaTotal": "-0.21",
        "desglose": [
          {
            "BaseImponibleOimporteNoSujeto": "-2.10",
            "CalificacionOperacion": "S1",
            "ClaveRegimen": "01",
            "CuotaRepercutida": "-0.21",
            "TipoImpositivo": "10.00",
          },
        ],
        "facturasRectificadas": {
          "IDFacturaRectificada": [
            {
              "FechaExpedicionFactura": "01-03-2026",
              "IDEmisorFactura": "20009999E",
              "NumSerieFactura": "A/1",
            },
          ],
        },
        "importeRectificacion": null,
        "importeTotal": "-2.31",
        "tipoFactura": "R5",
        "tipoRectificativa": "I",
      }
    `);

    const record = fromRegistroRow(row) as RegistroAlta;
    expect(buildCadena(record)).toMatchInlineSnapshot(
      `"IDEmisorFactura=20009999E&NumSerieFactura=R/1&FechaExpedicionFactura=01-03-2026&TipoFactura=R5&CuotaTotal=-0.21&ImporteTotal=-2.31&Huella=02C8C5E2AD26D065B73756D08302582743E373389C4AC6C426B1D53D14FF103B&FechaHoraHusoGenRegistro=2026-03-01T13:05:00+01:00"`,
    );

    const cabecera: Cabecera = {
      ObligadoEmision: { NombreRazon: row.nombre_razon_emisor, NIF: row.id_emisor_factura },
    };
    expect(
      serializeEnvio(cabecera, [{ RegistroAlta: { ...record, RefExterna: "ref-1" } }]),
    ).toMatchInlineSnapshot(
      `"<?xml version="1.0" encoding="UTF-8"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:sf="https://www2.agenciatributaria.gob.es/static_files/common/internet/dep/aplicaciones/es/aeat/tike/cont/ws/SuministroInformacion.xsd" xmlns:sfLR="https://www2.agenciatributaria.gob.es/static_files/common/internet/dep/aplicaciones/es/aeat/tike/cont/ws/SuministroLR.xsd"><soapenv:Body><sfLR:RegFactuSistemaFacturacion><sfLR:Cabecera><sf:ObligadoEmision><sf:NombreRazon>Waitron SL</sf:NombreRazon><sf:NIF>20009999E</sf:NIF></sf:ObligadoEmision></sfLR:Cabecera><sfLR:RegistroFactura><sf:RegistroAlta><sf:IDVersion>1.0</sf:IDVersion><sf:IDFactura><sf:IDEmisorFactura>20009999E</sf:IDEmisorFactura><sf:NumSerieFactura>R/1</sf:NumSerieFactura><sf:FechaExpedicionFactura>01-03-2026</sf:FechaExpedicionFactura></sf:IDFactura><sf:RefExterna>ref-1</sf:RefExterna><sf:NombreRazonEmisor>Waitron SL</sf:NombreRazonEmisor><sf:TipoFactura>R5</sf:TipoFactura><sf:TipoRectificativa>I</sf:TipoRectificativa><sf:FacturasRectificadas><sf:IDFacturaRectificada><sf:IDEmisorFactura>20009999E</sf:IDEmisorFactura><sf:NumSerieFactura>A/1</sf:NumSerieFactura><sf:FechaExpedicionFactura>01-03-2026</sf:FechaExpedicionFactura></sf:IDFacturaRectificada></sf:FacturasRectificadas><sf:DescripcionOperacion>Venta en establecimiento</sf:DescripcionOperacion><sf:Desglose><sf:DetalleDesglose><sf:ClaveRegimen>01</sf:ClaveRegimen><sf:CalificacionOperacion>S1</sf:CalificacionOperacion><sf:TipoImpositivo>10.00</sf:TipoImpositivo><sf:BaseImponibleOimporteNoSujeto>-2.10</sf:BaseImponibleOimporteNoSujeto><sf:CuotaRepercutida>-0.21</sf:CuotaRepercutida></sf:DetalleDesglose></sf:Desglose><sf:CuotaTotal>-0.21</sf:CuotaTotal><sf:ImporteTotal>-2.31</sf:ImporteTotal><sf:Encadenamiento><sf:RegistroAnterior><sf:IDEmisorFactura>20009999E</sf:IDEmisorFactura><sf:NumSerieFactura>A/1</sf:NumSerieFactura><sf:FechaExpedicionFactura>01-03-2026</sf:FechaExpedicionFactura><sf:Huella>02C8C5E2AD26D065B73756D08302582743E373389C4AC6C426B1D53D14FF103B</sf:Huella></sf:RegistroAnterior></sf:Encadenamiento><sf:SistemaInformatico><sf:NombreRazon>Waitron SL</sf:NombreRazon><sf:NIF>20009999E</sf:NIF><sf:NombreSistemaInformatico>Waitron</sf:NombreSistemaInformatico><sf:IdSistemaInformatico>WT</sf:IdSistemaInformatico><sf:Version>0.0.0-dev</sf:Version><sf:NumeroInstalacion>1</sf:NumeroInstalacion><sf:TipoUsoPosibleSoloVerifactu>S</sf:TipoUsoPosibleSoloVerifactu><sf:TipoUsoPosibleMultiOT>N</sf:TipoUsoPosibleMultiOT><sf:IndicadorMultiplesOT>N</sf:IndicadorMultiplesOT></sf:SistemaInformatico><sf:FechaHoraHusoGenRegistro>2026-03-01T13:05:00+01:00</sf:FechaHoraHusoGenRegistro><sf:TipoHuella>01</sf:TipoHuella><sf:Huella>A55D8FDCD2FB12B214742F5D94E7FC5A5441CE35F9C3D1257363DC32E6B807FC</sf:Huella></sf:RegistroAlta></sfLR:RegistroFactura></sfLR:RegFactuSistemaFacturacion></soapenv:Body></soapenv:Envelope>"`,
    );
  });

  it("files the pinned fields, fingerprint input and envelope when issued on a later day", async () => {
    const saleId = await correctedSale(laterDayClock);
    const { rows } = await suite.db.execute<Record<string, unknown>>(
      sql`select * from verifactu_records where sale_id = ${saleId}`,
    );
    const row = decodeRegistroRow(rows[0]!);

    expect({
      tipoFactura: row.tipo_factura,
      tipoRectificativa: row.tipo_rectificativa,
      importeRectificacion: row.importe_rectificacion,
      facturasRectificadas: row.facturas_rectificadas,
      desglose: row.desglose,
      cuotaTotal: row.cuota_total,
      importeTotal: row.importe_total,
    }).toMatchInlineSnapshot(`
      {
        "cuotaTotal": "-0.21",
        "desglose": [
          {
            "BaseImponibleOimporteNoSujeto": "-2.10",
            "CalificacionOperacion": "S1",
            "ClaveRegimen": "01",
            "CuotaRepercutida": "-0.21",
            "TipoImpositivo": "10.00",
          },
        ],
        "facturasRectificadas": {
          "IDFacturaRectificada": [
            {
              "FechaExpedicionFactura": "01-03-2026",
              "IDEmisorFactura": "20009999E",
              "NumSerieFactura": "A/1",
            },
          ],
        },
        "importeRectificacion": null,
        "importeTotal": "-2.31",
        "tipoFactura": "R5",
        "tipoRectificativa": "I",
      }
    `);

    const record = fromRegistroRow(row) as RegistroAlta;
    expect(buildCadena(record)).toMatchInlineSnapshot(
      `"IDEmisorFactura=20009999E&NumSerieFactura=R/1&FechaExpedicionFactura=05-03-2026&TipoFactura=R5&CuotaTotal=-0.21&ImporteTotal=-2.31&Huella=02C8C5E2AD26D065B73756D08302582743E373389C4AC6C426B1D53D14FF103B&FechaHoraHusoGenRegistro=2026-03-05T19:40:00+01:00"`,
    );

    const cabecera: Cabecera = {
      ObligadoEmision: { NombreRazon: row.nombre_razon_emisor, NIF: row.id_emisor_factura },
    };
    expect(
      serializeEnvio(cabecera, [{ RegistroAlta: { ...record, RefExterna: "ref-1" } }]),
    ).toMatchInlineSnapshot(
      `"<?xml version="1.0" encoding="UTF-8"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:sf="https://www2.agenciatributaria.gob.es/static_files/common/internet/dep/aplicaciones/es/aeat/tike/cont/ws/SuministroInformacion.xsd" xmlns:sfLR="https://www2.agenciatributaria.gob.es/static_files/common/internet/dep/aplicaciones/es/aeat/tike/cont/ws/SuministroLR.xsd"><soapenv:Body><sfLR:RegFactuSistemaFacturacion><sfLR:Cabecera><sf:ObligadoEmision><sf:NombreRazon>Waitron SL</sf:NombreRazon><sf:NIF>20009999E</sf:NIF></sf:ObligadoEmision></sfLR:Cabecera><sfLR:RegistroFactura><sf:RegistroAlta><sf:IDVersion>1.0</sf:IDVersion><sf:IDFactura><sf:IDEmisorFactura>20009999E</sf:IDEmisorFactura><sf:NumSerieFactura>R/1</sf:NumSerieFactura><sf:FechaExpedicionFactura>05-03-2026</sf:FechaExpedicionFactura></sf:IDFactura><sf:RefExterna>ref-1</sf:RefExterna><sf:NombreRazonEmisor>Waitron SL</sf:NombreRazonEmisor><sf:TipoFactura>R5</sf:TipoFactura><sf:TipoRectificativa>I</sf:TipoRectificativa><sf:FacturasRectificadas><sf:IDFacturaRectificada><sf:IDEmisorFactura>20009999E</sf:IDEmisorFactura><sf:NumSerieFactura>A/1</sf:NumSerieFactura><sf:FechaExpedicionFactura>01-03-2026</sf:FechaExpedicionFactura></sf:IDFacturaRectificada></sf:FacturasRectificadas><sf:FechaOperacion>01-03-2026</sf:FechaOperacion><sf:DescripcionOperacion>Venta en establecimiento</sf:DescripcionOperacion><sf:Desglose><sf:DetalleDesglose><sf:ClaveRegimen>01</sf:ClaveRegimen><sf:CalificacionOperacion>S1</sf:CalificacionOperacion><sf:TipoImpositivo>10.00</sf:TipoImpositivo><sf:BaseImponibleOimporteNoSujeto>-2.10</sf:BaseImponibleOimporteNoSujeto><sf:CuotaRepercutida>-0.21</sf:CuotaRepercutida></sf:DetalleDesglose></sf:Desglose><sf:CuotaTotal>-0.21</sf:CuotaTotal><sf:ImporteTotal>-2.31</sf:ImporteTotal><sf:Encadenamiento><sf:RegistroAnterior><sf:IDEmisorFactura>20009999E</sf:IDEmisorFactura><sf:NumSerieFactura>A/1</sf:NumSerieFactura><sf:FechaExpedicionFactura>01-03-2026</sf:FechaExpedicionFactura><sf:Huella>02C8C5E2AD26D065B73756D08302582743E373389C4AC6C426B1D53D14FF103B</sf:Huella></sf:RegistroAnterior></sf:Encadenamiento><sf:SistemaInformatico><sf:NombreRazon>Waitron SL</sf:NombreRazon><sf:NIF>20009999E</sf:NIF><sf:NombreSistemaInformatico>Waitron</sf:NombreSistemaInformatico><sf:IdSistemaInformatico>WT</sf:IdSistemaInformatico><sf:Version>0.0.0-dev</sf:Version><sf:NumeroInstalacion>1</sf:NumeroInstalacion><sf:TipoUsoPosibleSoloVerifactu>S</sf:TipoUsoPosibleSoloVerifactu><sf:TipoUsoPosibleMultiOT>N</sf:TipoUsoPosibleMultiOT><sf:IndicadorMultiplesOT>N</sf:IndicadorMultiplesOT></sf:SistemaInformatico><sf:FechaHoraHusoGenRegistro>2026-03-05T19:40:00+01:00</sf:FechaHoraHusoGenRegistro><sf:TipoHuella>01</sf:TipoHuella><sf:Huella>23FF6F9B329FF56BFBC46BA20D5D8A01C9E905C1C0F2A3D1DF6C2D8CF0E9BC32</sf:Huella></sf:RegistroAlta></sfLR:RegistroFactura></sfLR:RegFactuSistemaFacturacion></soapenv:Body></soapenv:Envelope>"`,
    );
  });

  it("is counted in its sale's month, not the month it was issued in, by the check against AEAT", async () => {
    await correctedSale(clockAt("2026-04-02T10:00:00+02:00", 120));
    const lookedUp = async (month: string) => {
      const aeat = createFakeAeat({ serverNow: new Date("2027-02-01T00:00:00Z") });
      const resolveClient = staticResolver(aeat.client());
      const deps = { db: suite.db, resolveClient, clock: steadyClock };
      return (await reconcile(deps, { year: "2026", month })).checked;
    };

    // The receipt of 1 March and its correction of 2 April.
    expect(await lookedUp("03")).toBe(2);
    expect(await lookedUp("04")).toBe(0);
  });
});

describe("a receipt's restatement's filed form", () => {
  /** Takes 1.00 off at 21% (0.83 and 0.17) from the 14.41 fixture receipt's latest version. */
  async function oneEuroOff(receipt: SaleId, clock: TrustedClock): Promise<SaleId> {
    const { saleId } = await withTransaction(suite.db, (tx) =>
      recordCorrection(tx, backend, {
        operationDescription: "Venta en establecimiento",
        origin: deviceOrigin(deviceId),
        nodeId,
        seriesId: rectSeriesId,
        correctsSaleId: receipt,
        total: "-1.00",
        lines: [
          {
            lineNo: 1,
            name: "Descuento",
            descriptions: { "es-ES": "Descuento" },
            quantity: "-1",
            unitPrice: "0.83",
            vatRate: "21.00",
            lineTotal: "-0.83",
          },
        ],
        authz: { sessionId: rectifySessionId },
        clock,
      }),
    );
    return saleId;
  }

  async function filed(saleId: SaleId) {
    const { rows } = await suite.db.execute<Record<string, unknown>>(
      sql`select * from verifactu_records where sale_id = ${saleId}`,
    );
    const row = decodeRegistroRow(rows[0]!);
    const record = fromRegistroRow(row) as RegistroAlta;
    expect(validate(record, { now: new Date("2026-03-05T19:40:00+01:00") })).toEqual([]);
    return { row, record };
  }

  it("files the receipt's restated figures, then names that restatement in the next, with the receipt's day on a later day", async () => {
    const { saleId: receipt } = await withTransaction(suite.db, (tx) =>
      recordSale(tx, backend, saleInput({ nodeId, seriesId })),
    );
    const first = await filed(await oneEuroOff(receipt, steadyClock));
    const second = await filed(await oneEuroOff(receipt, laterDayClock));

    // 14.41 (10.00 and 2.10 at 21%, 2.10 and 0.21 at 10%) restated as 13.41, the same day.
    expect({
      tipoFactura: first.record.TipoFactura,
      tipoRectificativa: first.record.TipoRectificativa,
      facturasRectificadas: first.record.FacturasRectificadas?.IDFacturaRectificada.map(
        (id) => id.NumSerieFactura,
      ),
      importeRectificacion: first.record.ImporteRectificacion,
      desglose: first.record.Desglose.map((d) => [
        d.TipoImpositivo,
        d.BaseImponibleOimporteNoSujeto,
        d.CuotaRepercutida,
      ]),
      cuotaTotal: first.record.CuotaTotal,
      importeTotal: first.record.ImporteTotal,
      fechaOperacion: first.record.FechaOperacion,
    }).toEqual({
      tipoFactura: "R5",
      tipoRectificativa: "S",
      facturasRectificadas: ["A/1"],
      importeRectificacion: { BaseRectificada: "12.10", CuotaRectificada: "2.31" },
      desglose: [
        ["21.00", "9.17", "1.93"],
        ["10.00", "2.10", "0.21"],
      ],
      cuotaTotal: "2.14",
      importeTotal: "13.41",
      fechaOperacion: undefined,
    });

    const cabecera: Cabecera = {
      ObligadoEmision: {
        NombreRazon: second.row.nombre_razon_emisor,
        NIF: second.row.id_emisor_factura,
      },
    };
    // 13.41 restated as 12.41 four days later, naming the first restatement, on the receipt's day.
    expect(
      serializeEnvio(cabecera, [{ RegistroAlta: { ...second.record, RefExterna: "ref-1" } }]),
    ).toMatchInlineSnapshot(
      `"<?xml version="1.0" encoding="UTF-8"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:sf="https://www2.agenciatributaria.gob.es/static_files/common/internet/dep/aplicaciones/es/aeat/tike/cont/ws/SuministroInformacion.xsd" xmlns:sfLR="https://www2.agenciatributaria.gob.es/static_files/common/internet/dep/aplicaciones/es/aeat/tike/cont/ws/SuministroLR.xsd"><soapenv:Body><sfLR:RegFactuSistemaFacturacion><sfLR:Cabecera><sf:ObligadoEmision><sf:NombreRazon>Waitron SL</sf:NombreRazon><sf:NIF>20009999E</sf:NIF></sf:ObligadoEmision></sfLR:Cabecera><sfLR:RegistroFactura><sf:RegistroAlta><sf:IDVersion>1.0</sf:IDVersion><sf:IDFactura><sf:IDEmisorFactura>20009999E</sf:IDEmisorFactura><sf:NumSerieFactura>R/2</sf:NumSerieFactura><sf:FechaExpedicionFactura>05-03-2026</sf:FechaExpedicionFactura></sf:IDFactura><sf:RefExterna>ref-1</sf:RefExterna><sf:NombreRazonEmisor>Waitron SL</sf:NombreRazonEmisor><sf:TipoFactura>R5</sf:TipoFactura><sf:TipoRectificativa>S</sf:TipoRectificativa><sf:FacturasRectificadas><sf:IDFacturaRectificada><sf:IDEmisorFactura>20009999E</sf:IDEmisorFactura><sf:NumSerieFactura>R/1</sf:NumSerieFactura><sf:FechaExpedicionFactura>01-03-2026</sf:FechaExpedicionFactura></sf:IDFacturaRectificada></sf:FacturasRectificadas><sf:ImporteRectificacion><sf:BaseRectificada>11.27</sf:BaseRectificada><sf:CuotaRectificada>2.14</sf:CuotaRectificada></sf:ImporteRectificacion><sf:FechaOperacion>01-03-2026</sf:FechaOperacion><sf:DescripcionOperacion>Venta en establecimiento</sf:DescripcionOperacion><sf:Desglose><sf:DetalleDesglose><sf:ClaveRegimen>01</sf:ClaveRegimen><sf:CalificacionOperacion>S1</sf:CalificacionOperacion><sf:TipoImpositivo>21.00</sf:TipoImpositivo><sf:BaseImponibleOimporteNoSujeto>8.34</sf:BaseImponibleOimporteNoSujeto><sf:CuotaRepercutida>1.76</sf:CuotaRepercutida></sf:DetalleDesglose><sf:DetalleDesglose><sf:ClaveRegimen>01</sf:ClaveRegimen><sf:CalificacionOperacion>S1</sf:CalificacionOperacion><sf:TipoImpositivo>10.00</sf:TipoImpositivo><sf:BaseImponibleOimporteNoSujeto>2.10</sf:BaseImponibleOimporteNoSujeto><sf:CuotaRepercutida>0.21</sf:CuotaRepercutida></sf:DetalleDesglose></sf:Desglose><sf:CuotaTotal>1.97</sf:CuotaTotal><sf:ImporteTotal>12.41</sf:ImporteTotal><sf:Encadenamiento><sf:RegistroAnterior><sf:IDEmisorFactura>20009999E</sf:IDEmisorFactura><sf:NumSerieFactura>R/1</sf:NumSerieFactura><sf:FechaExpedicionFactura>01-03-2026</sf:FechaExpedicionFactura><sf:Huella>B68B1BBDB64042B6820569D7FB24CDC94EA1AEE74FAF727DDE2C279FB9E4F6E4</sf:Huella></sf:RegistroAnterior></sf:Encadenamiento><sf:SistemaInformatico><sf:NombreRazon>Waitron SL</sf:NombreRazon><sf:NIF>20009999E</sf:NIF><sf:NombreSistemaInformatico>Waitron</sf:NombreSistemaInformatico><sf:IdSistemaInformatico>WT</sf:IdSistemaInformatico><sf:Version>0.0.0-dev</sf:Version><sf:NumeroInstalacion>1</sf:NumeroInstalacion><sf:TipoUsoPosibleSoloVerifactu>S</sf:TipoUsoPosibleSoloVerifactu><sf:TipoUsoPosibleMultiOT>N</sf:TipoUsoPosibleMultiOT><sf:IndicadorMultiplesOT>N</sf:IndicadorMultiplesOT></sf:SistemaInformatico><sf:FechaHoraHusoGenRegistro>2026-03-05T19:40:00+01:00</sf:FechaHoraHusoGenRegistro><sf:TipoHuella>01</sf:TipoHuella><sf:Huella>3B343BFC5F72F752E68B85D69E2771150FF35F5A67CCF24F09E5612DC2260A2C</sf:Huella></sf:RegistroAlta></sfLR:RegistroFactura></sfLR:RegFactuSistemaFacturacion></soapenv:Body></soapenv:Envelope>"`,
    );
  });
});
