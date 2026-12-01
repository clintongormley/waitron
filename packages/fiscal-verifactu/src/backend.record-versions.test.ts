import { eq, sql } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";
import { withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import type { SaleForFiscalRecord } from "@waitron/fiscal";
import { decimal, deviceOrigin, jobOrigin, seriesId, type SaleId } from "@waitron/shared";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { steadyClock } from "../test/write-path-fixtures.js";
import { VerifactuBackend } from "./backend.js";
import { appendToChain } from "./chain.js";
import { verifactuRecords } from "./schema/verifactu-records.js";
import { altaFor, seedNode, seedSale, type SeededNode } from "./testing/seed.js";

const suite = useVenueDb({ migrations: TEST_MIGRATIONS });
let node: SeededNode;
let originalSaleId: SaleId;
let backend: VerifactuBackend;
const AT = new Date("2026-07-20T17:20:40Z");
const recipient = { NombreRazon: "Customer SL", NIF: "B12345674" };

beforeEach(async () => {
  node = await seedNode(suite.db);
  originalSaleId = await seedSale(suite.db, node, 1);
  backend = new VerifactuBackend({
    deploymentEnvironment: "preproduction",
    db: suite.db,
    clock: {
      ...steadyClock,
      now: () => ({ ...steadyClock.now(), instant: AT, offsetMinutes: 120 }),
    },
  });
});

async function versions(originalType: "F1" | "F2", currentType: "F1" | "F2") {
  let previous: string | undefined;
  for (const [index, tipo] of [originalType, originalType, currentType].entries()) {
    const pending = altaFor(node, originalSaleId, 1, index + 1, "preproduction");
    const record = await withTransaction(suite.db, (tx) =>
      appendToChain(tx, node.nodeId, {
        ...pending,
        origin: index === 0 ? deviceOrigin(node.deviceId) : jobOrigin("operator_script"),
        ...(previous === undefined ? {} : { correctsRegistroId: previous }),
        input: {
          ...pending.input,
          TipoFactura: tipo,
          ...(tipo === "F1" ? { Destinatarios: { IDDestinatario: [recipient] } } : {}),
          ...(previous === undefined ? {} : { Subsanacion: "S", RechazoPrevio: "X" }),
        },
      }),
    );
    previous = record.id;
  }
}

async function creditSale(correctsSaleId: SaleId): Promise<SaleForFiscalRecord> {
  return {
    origin: deviceOrigin(node.deviceId),
    nodeId: node.nodeId,
    saleId: await seedSale(suite.db, node, 2, { correctsSaleId }),
    seriesId: seriesId(node.seriesId),
    seriesCode: "R",
    invoiceNumber: 2,
    issuedAt: AT,
    offsetMinutes: 120,
    descriptionOfOperation: "Restaurant adjustment",
    total: decimal("-121.00"),
    vatBreakdown: [
      {
        rate: decimal("21.00"),
        base: decimal("-100.00"),
        tax: decimal("-21.00"),
      },
    ],
    counterparty: null,
  };
}

it("credit admission uses the current corrected invoice type in either query order", async () => {
  await versions("F2", "F1");
  const sale = await creditSale(originalSaleId);
  const before = await suite.db.select().from(verifactuRecords).orderBy(verifactuRecords.secuencia);
  for (const reverse of [false, true]) {
    await expect(
      withTransaction(suite.db, async (tx) => {
        await tx.execute(
          reverse
            ? sql`pragma reverse_unordered_selects = on`
            : sql`pragma reverse_unordered_selects = off`,
        );
        try {
          return await backend.recordCorrection(tx, sale, {
            correctsSaleId: originalSaleId,
            reason: "article_80",
          });
        } finally {
          await tx.execute(sql`pragma reverse_unordered_selects = off`);
        }
      }),
    ).rejects.toMatchObject({
      code: "fiscal.correction_unsupported",
      params: { saleId: originalSaleId, tipoFactura: "F1" },
    });
  }
  expect(
    await suite.db.select().from(verifactuRecords).orderBy(verifactuRecords.secuencia),
  ).toEqual(before);
});

it("credit remains available after correcting the stored invoice type to F2", async () => {
  await versions("F1", "F2");
  const sale = await creditSale(originalSaleId);
  const before = await suite.db.select().from(verifactuRecords).orderBy(verifactuRecords.secuencia);
  const result = await withTransaction(suite.db, (tx) =>
    backend.recordCorrection(tx, sale, { correctsSaleId: originalSaleId, reason: "article_80" }),
  );
  const stored = await suite.db.select().from(verifactuRecords).orderBy(verifactuRecords.secuencia);
  expect(stored.slice(0, 3)).toEqual(before);
  expect(stored[3]).toMatchObject({
    id: result.recordId,
    tipoFactura: "R5",
    anteriorHuella: before[2]!.huella,
  });
  expect(stored[3]!.facturasRectificadas).toEqual({
    IDFacturaRectificada: [
      {
        IDEmisorFactura: "89890001K",
        NumSerieFactura: "A/1",
        FechaExpedicionFactura: "20-07-2026",
      },
    ],
  });
});

it("a void retains the issued sale's origin after corrections from another origin", async () => {
  await versions("F2", "F2");
  const before = await suite.db.select().from(verifactuRecords).orderBy(verifactuRecords.secuencia);
  const result = await withTransaction(suite.db, async (tx) => {
    await tx.execute(sql`pragma reverse_unordered_selects = on`);
    try {
      return await backend.recordVoid(tx, originalSaleId, "Operator error", node.nodeId);
    } finally {
      await tx.execute(sql`pragma reverse_unordered_selects = off`);
    }
  });
  const [stored] = await suite.db
    .select()
    .from(verifactuRecords)
    .where(eq(verifactuRecords.id, result.recordId));
  expect(stored).toMatchObject({
    source: "device",
    deviceId: node.deviceId,
    nodeId: node.nodeId,
    idEmisorFactura: "89890001K",
    numSerieFactura: "A/1",
    fechaExpedicionFactura: "2026-07-20",
    anteriorHuella: before[2]!.huella,
  });
  expect(
    (await suite.db.select().from(verifactuRecords).orderBy(verifactuRecords.secuencia)).slice(
      0,
      3,
    ),
  ).toEqual(before);
});

/** The original's F2 and a corrective of it, an R5 written straight to the chain: by replacement
 * ("S", with the 0.00 rectified amounts AEAT takes for a refused original) or by differences. */
async function correctiveOfOriginal(tipoRectificativa: "S" | "I"): Promise<SaleId> {
  const correctiveId = await seedSale(
    suite.db,
    node,
    3,
    tipoRectificativa === "S" ? { correctsSaleId: originalSaleId, replacesOriginal: true } : {},
  );
  await withTransaction(suite.db, async (tx) => {
    await appendToChain(tx, node.nodeId, altaFor(node, originalSaleId, 1, 1, "preproduction"));
    const pending = altaFor(node, correctiveId, 3, 2, "preproduction");
    await appendToChain(tx, node.nodeId, {
      ...pending,
      input: {
        ...pending.input,
        TipoFactura: "R5",
        TipoRectificativa: tipoRectificativa,
        ...(tipoRectificativa === "S"
          ? { ImporteRectificacion: { BaseRectificada: "0.00", CuotaRectificada: "0.00" } }
          : {}),
        FacturasRectificadas: [
          {
            IDEmisorFactura: "89890001K",
            NumSerieFactura: "A/1",
            FechaExpedicionFactura: new Date("2026-07-20T00:00:00+02:00"),
          },
        ],
      },
    });
  });
  return correctiveId;
}

it("corrects a replacement by differences, naming the replacement in an R5 'I'", async () => {
  const replacementId = await correctiveOfOriginal("S");
  const sale = await creditSale(replacementId);

  const result = await withTransaction(suite.db, (tx) =>
    backend.recordCorrection(tx, sale, { correctsSaleId: replacementId, reason: "article_80" }),
  );

  const [stored] = await suite.db
    .select()
    .from(verifactuRecords)
    .where(eq(verifactuRecords.id, result.recordId));
  expect(stored).toMatchObject({ tipoFactura: "R5", tipoRectificativa: "I" });
  expect(stored!.facturasRectificadas).toEqual({
    IDFacturaRectificada: [
      {
        IDEmisorFactura: "89890001K",
        NumSerieFactura: "A/3",
        FechaExpedicionFactura: "20-07-2026",
      },
    ],
  });
});

it("still refuses to correct an R5 by differences", async () => {
  const correctiveId = await correctiveOfOriginal("I");
  const sale = await creditSale(correctiveId);

  await expect(
    withTransaction(suite.db, (tx) =>
      backend.recordCorrection(tx, sale, { correctsSaleId: correctiveId, reason: "article_80" }),
    ),
  ).rejects.toMatchObject({
    code: "fiscal.correction_unsupported",
    params: { saleId: correctiveId, tipoFactura: "R5" },
  });
});
