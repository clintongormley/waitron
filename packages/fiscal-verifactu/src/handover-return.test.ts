import { seedPerson as seedResolutionAuthor } from "@waitron/db/testing/seed.js";
import { deliveryColumns } from "../test/drain-fixtures.js";
import type { CanonicalValue } from "@waitron/membership";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  insertInChunks,
  billPayments,
  billReopenings,
  parties,
  departments,
  diningTables,
  type Database,
  sales,
  saleLines,
  saleReissues,
  saleSettlements,
  saleVoids,
  tenders,
  refunds,
  copiedBillAnswers,
  returnedSaleBills,
  triggerRaised,
  withTransaction,
} from "@waitron/db";
import { recordIncident } from "@waitron/core";
import { AppError, jobOrigin, saleId } from "@waitron/shared";
import { seedPerson, seedWorkingOrder, seedZone } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { archiveTo, openBackupQuery } from "@waitron/store";
import { createFakeAeat } from "@waitron/verifactu/testing";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { DEFAULT_SKIP_RETRY_MS, drain } from "./drain.js";
import { cancelOn, openSuccessorInstallation, recordTakeover } from "../test/takeover-fixture.js";
import { withoutIdentityTriggers } from "../test/sif-fixture.js";
import { listFilingCases, openFilingCase, recordCaseEvent } from "./filing-cases.js";
import { appendToChain, readChainHead } from "./chain.js";
import type { ChainRange } from "./handover-unreturned.js";
import { currentSif } from "./registro-sif.js";
import { checkFiscalChains } from "./handover-chain-check.js";
import { fiscalSubmissionSource } from "./submission-alerts.js";
import {
  makeReturnedBatches,
  readReturnedOriginals,
  readReturnedBatch,
  receiveReturnedOriginals,
  type ReturnedOriginals,
  type ReturnRow,
} from "./handover-return.js";
import {
  addDeviceToNode,
  altaFor,
  anulacionFor,
  seedNode,
  seedSale,
  type SeededNode,
} from "./testing/seed.js";

const suite = useVenueDb({ migrations: TEST_MIGRATIONS });
const receiver = useVenueDb({ migrations: TEST_MIGRATIONS });

async function checkFixture() {
  const directory = await mkdtemp(join(tmpdir(), "waitron-return-fixture-"));
  try {
    const file = join(directory, "copy.db");
    await archiveTo(suite.db, file);
    const opened = await openBackupQuery(file);
    try {
      expect(await checkFiscalChains(opened.query)).toBe("ok");
    } finally {
      await opened.close();
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function original(
  label: string,
  invoice: number,
  beforeRecord?: (node: SeededNode) => Promise<void>,
) {
  const node = await seedNode(suite.db, label);
  await beforeRecord?.(node);
  return appendOriginal(node, label, invoice);
}

async function appendOriginal(
  node: SeededNode,
  label: string,
  invoice: number,
  existingSaleId?: ReturnType<typeof saleId>,
) {
  const [identity] = suite.db.all<{ nif: string; numero_instalacion: string }>(
    sql`select nif, numero_instalacion from verifactu_identities where id = ${node.sifId}`,
  );
  const saleId = existingSaleId ?? (await seedSale(suite.db, node, invoice));
  const pending = altaFor(node, saleId, invoice, invoice);
  pending.input.IDEmisorFactura = identity!.nif;
  pending.input.SistemaInformatico.NumeroInstalacion = identity!.numero_instalacion;
  pending.input.NumSerieFactura = `${label}/${invoice}`;
  await withTransaction(suite.db, (tx) => appendToChain(tx, node.nodeId, pending));
  await checkFixture();
  const [record] = suite.db.all<{ id: string }>(
    sql`select id from verifactu_records where sale_id = ${saleId}`,
  );
  return {
    ...node,
    saleId,
    recordId: record!.id,
    issuerTaxId: identity!.nif,
    installation: identity!.numero_instalacion,
  };
}

it("selects only the returning node's originals and keeps their stored bytes", async () => {
  const source = await original("Source", 1);
  await original("Other", 2);

  const returned = await withTransaction(suite.db, (tx) =>
    readReturnedOriginals(tx, source.nodeId),
  );

  expect(returned.records.map((row) => row.id)).toEqual([source.recordId]);
  expect(returned.records[0]).toMatchObject({
    node_id: source.nodeId,
    sale_id: source.saleId,
    secuencia: 1,
    offset_minutos: 120,
    cuota_total: "21.43",
    importe_total: "123.45",
    num_serie_factura: "Source/1",
  });
  expect(returned.sales.map((row) => row.id)).toEqual([source.saleId]);
  expect(returned.devices.map((row) => row.id)).toEqual([source.deviceId]);
  const [batch] = makeReturnedBatches(returned);
  const payload = JSON.parse(JSON.stringify(batch)) as CanonicalValue;
  expect(payload).not.toHaveProperty("heads");
  expect(readReturnedBatch(payload)).toEqual(returned);
  expect(JSON.parse(JSON.stringify(returned))).toEqual(returned);
});

it("re-enumerates late payment facts even when the original inventory has no new record", async () => {
  const source = await original("Source", 1);
  const before = await withTransaction(suite.db, (tx) => readReturnedOriginals(tx, source.nodeId));
  await suite.db.insert(tenders).values({
    id: "late-tender",
    saleId: source.saleId,
    method: "cash",
    amount: 200,
    tipAmount: 200,
    settledAt: "2026-07-20T17:21:00.000Z",
  });
  const afterTender = await withTransaction(suite.db, (tx) =>
    readReturnedOriginals(tx, source.nodeId),
  );
  expect(makeReturnedBatches(afterTender).flatMap((batch) => batch.tenders)).toHaveLength(1);
  expect(makeReturnedBatches(before).flatMap((batch) => batch.tenders)).toEqual([]);
  await suite.db.insert(saleSettlements).values({
    id: "late-settlement",
    saleId: source.saleId,
    settledAt: "2026-07-20T17:21:00.000Z",
  });

  const after = await withTransaction(suite.db, (tx) => readReturnedOriginals(tx, source.nodeId));

  expect(after.records).toEqual(before.records);
  expect(after.tenders).toEqual([
    {
      id: "late-tender",
      sale_id: source.saleId,
      method: "cash",
      amount: 200,
      cash_tendered: null,
      tip_amount: 200,
      settled_at: "2026-07-20T17:21:00.000Z",
      bill_payment_id: null,
    },
  ]);
  expect(after.settlements).toEqual([
    { id: "late-settlement", sale_id: source.saleId, settled_at: "2026-07-20T17:21:00.000Z" },
  ]);
  expect(makeReturnedBatches(after).flatMap((batch) => batch.settlements)).toEqual(
    after.settlements,
  );
  expect(makeReturnedBatches(afterTender).flatMap((batch) => batch.settlements)).toEqual([]);
});

it("reads a later delivery verdict without changing the original bytes", async () => {
  const source = await original("Source", 1);
  const before = await withTransaction(suite.db, (tx) => readReturnedOriginals(tx, source.nodeId));
  await suite.db.execute(sql`insert into verifactu_submissions
    (registro_id, estado, proximo_intento_en, csv, confirmado_en)
    values (${source.recordId}, 'aceptado', '2026-07-20T17:21:00.000Z',
      'kept-csv', '2026-07-20T17:21:00.000Z')`);

  const after = await withTransaction(suite.db, (tx) => readReturnedOriginals(tx, source.nodeId));

  expect(after.records).toEqual(before.records);
  expect(after.deliveries).toEqual([
    expect.objectContaining({ registro_id: source.recordId, estado: "aceptado", csv: "kept-csv" }),
  ]);
});

it.each([false, true])(
  "includes the cancellation and its filing case when retained=%s",
  async (retained) => {
    const source = await original("Source", 1, copyBase);
    const before = await withTransaction(suite.db, (tx) =>
      readReturnedOriginals(tx, source.nodeId),
    );
    await withTransaction(suite.db, async (tx) => {
      await tx.insert(saleVoids).values({
        id: "returned-void",
        saleId: source.saleId,
        reason: "Incorrect invoice",
        voidedAt: "2026-07-20T17:20:03.000Z",
      });
      const pending = anulacionFor(source, source.saleId, 1, 3);
      pending.input.IDEmisorFacturaAnulada = source.issuerTaxId;
      pending.input.SistemaInformatico.NumeroInstalacion = source.installation;
      pending.input.NumSerieFacturaAnulada = "Source/1";
      await appendToChain(tx, source.nodeId, pending);
    });
    await checkFixture();
    if (retained)
      await suite.db
        .execute(sql`insert into verifactu_submissions (registro_id, estado, proximo_intento_en)
    select id, case when tipo_registro = 'alta' then 'rechazado' else 'retenido' end,
      '2026-07-20T17:21:00.000Z' from verifactu_records where node_id = ${source.nodeId}`);

    const returned = await withTransaction(suite.db, (tx) =>
      readReturnedOriginals(tx, source.nodeId),
    );

    expect(returned.records.map((row) => row.tipo_registro)).toEqual(["alta", "anulacion"]);
    expect(returned.voids).toEqual([
      {
        id: "returned-void",
        sale_id: source.saleId,
        reason: "Incorrect invoice",
        voided_at: "2026-07-20T17:20:03.000Z",
        voided_by: null,
      },
    ]);
    expect(returned.records).toHaveLength(before.records.length + 1);
    expect(
      await withTransaction(receiver.db, (tx) =>
        receiveReturnedOriginals(tx, source.nodeId, returned, new Date("2026-07-20T17:22:00.000Z")),
      ),
    ).toEqual({ complete: true });
    expect(receiver.db.all<ReturnRow>(sql`select * from sale_voids`)).toEqual(returned.voids);
    const cases = await withTransaction(receiver.db, listFilingCases);
    expect(cases.map((row) => row.cause).sort()).toEqual(
      retained ? ["fiscal.anulacion_retenida", "fiscal.registro_rechazado"] : [],
    );
    const conflicting = structuredClone(returned);
    conflicting.voids[0]!.id = "conflicting-fact";
    expect(
      await withTransaction(receiver.db, (tx) =>
        receiveReturnedOriginals(
          tx,
          source.nodeId,
          conflicting,
          new Date("2026-07-20T17:22:00.000Z"),
        ),
      ),
    ).toEqual({ complete: false });
    expect(receiver.db.all<ReturnRow>(sql`select * from sale_voids`)).toEqual(returned.voids);
    expect(await withTransaction(receiver.db, listFilingCases)).toEqual(cases);
  },
);

const REISSUED_AT = "2026-07-20T19:20:30+02:00";

/**
 * The receipt `receiptId` made a full invoice on the box `on`: its credit (numbered `first`) and
 * the full invoice (`first + 1`), each filed there, and their row. The credit's id is given, and
 * sorts before any random id, so a receipt issued in the same second is not ahead of it by chance.
 */
async function reissue(receiptId: ReturnType<typeof saleId>, on: SeededNode, first: number) {
  const [identity] = suite.db.all<{ nif: string; numero_instalacion: string }>(
    sql`select nif, numero_instalacion from verifactu_identities where id = ${on.sifId}`,
  );
  const sale = async (invoiceNumber: number, values: Partial<typeof sales.$inferInsert>) => {
    const [row] = await suite.db
      .insert(sales)
      .values({
        source: "device",
        deviceId: on.deviceId,
        nodeId: on.nodeId,
        seriesId: on.seriesId,
        invoiceNumber,
        issuedAt: REISSUED_AT,
        issuedOffsetMinutes: 120,
        total: 0,
        vatBreakdown: [],
        locale: "es",
        invoiceLocales: ["es"],
        fiscalBackend: "verifactu",
        fiscalState: "recorded",
        ...values,
      })
      .returning({ id: sales.id });
    return saleId(row!.id);
  };
  const creditId = await sale(first, {
    id: "00000000-0000-4000-8000-000000000001",
    total: -600,
    creditsSaleId: receiptId,
  });
  const invoiceId = await sale(first + 1, {
    total: 600,
    counterpartyTaxId: "89890001K",
    counterpartyLegalName: "Customer",
    counterpartyCountryCode: "ES",
    counterpartyAddress: "Calle Mayor 2, 28013 Madrid",
  });
  await withTransaction(suite.db, async (tx) => {
    for (const [id, invoice] of [
      [creditId, first],
      [invoiceId, first + 1],
    ] as const) {
      const pending = altaFor(on, id, invoice, invoice + 1);
      pending.input.IDEmisorFactura = identity!.nif;
      pending.input.SistemaInformatico.NumeroInstalacion = identity!.numero_instalacion;
      pending.input.NumSerieFactura = `${on.nodeId}/${invoice}`;
      await appendToChain(tx, on.nodeId, pending);
    }
    await tx.insert(saleReissues).values({
      id: "returned-reissue",
      originalSaleId: receiptId,
      creditSaleId: creditId,
      invoiceSaleId: invoiceId,
      createdAt: REISSUED_AT,
    });
  });
  await checkFixture();
  const row = {
    id: "returned-reissue",
    original_sale_id: receiptId,
    credit_sale_id: creditId,
    invoice_sale_id: invoiceId,
    created_at: REISSUED_AT,
  };
  return { creditId, invoiceId, row };
}

const receiveAt = new Date("2026-07-20T17:22:00.000Z");
const receive = (returned: ReturnedOriginals) =>
  withTransaction(receiver.db, (tx) =>
    receiveReturnedOriginals(tx, String(returned.records[0]!.node_id), returned, receiveAt),
  );

it.each([
  ["sales", "only a taken-over box can return another issue"],
  ["sale_reissues", "only a taken-over box can return another reissue"],
])("leaves a refused %s batch incomplete without storing part of it", async (table, reason) => {
  const source = await original("Source", 1, copyBase);
  await reissue(source.saleId, source, 2);
  const returned = await withTransaction(suite.db, (tx) =>
    readReturnedOriginals(tx, source.nodeId),
  );
  await receiver.db.run(
    sql.raw(`create temp trigger refuse_issue before insert on ${table}
    ${table === "sales" ? "when new.credits_sale_id is not null" : ""}
    begin select raise(abort, '${reason}'); end`),
  );
  try {
    expect(await receive(returned)).toEqual({ complete: false });
    expect(receiver.db.all(sql`select id from sales`)).toEqual([]);
    expect(receiver.db.all(sql`select id from verifactu_records`)).toEqual([]);
  } finally {
    await receiver.db.run(sql`drop trigger temp.refuse_issue`);
  }
});

it("returns a receipt made a full invoice with its credit, its full invoice and their row", async () => {
  const source = await original("Source", 1, copyBase);
  const { invoiceId, row } = await reissue(source.saleId, source, 2);

  const returned = await withTransaction(suite.db, (tx) =>
    readReturnedOriginals(tx, source.nodeId),
  );
  expect(returned.reissues).toEqual([row]);
  const onlyInvoice = await withTransaction(suite.db, (tx) =>
    readReturnedOriginals(tx, [{ nodeId: source.nodeId, sifId: source.sifId, after: 2 }]),
  );
  expect(onlyInvoice.records.map((record) => record.sale_id)).toEqual([invoiceId]);
  expect(onlyInvoice.sales.map((sale) => sale.id)).toEqual([invoiceId]);
  expect(onlyInvoice.reissues).toEqual([row]);
  const batches = makeReturnedBatches(returned);
  expect(batches.flatMap((batch) => batch.reissues)).toEqual([row]);
  expect(
    batches.map((batch) => readReturnedBatch(JSON.parse(JSON.stringify(batch)) as CanonicalValue)),
  ).toEqual(batches);

  expect(await receive(returned)).toEqual({ complete: true });
  expect(receiver.db.all<ReturnRow>(sql`select * from sale_reissues`)).toEqual([row]);
  expect(await receive(returned)).toEqual({ complete: true });
  expect(receiver.db.all<ReturnRow>(sql`select * from sale_reissues`)).toEqual([row]);

  const anotherId = structuredClone(returned);
  anotherId.reissues[0]!.id = "conflicting-reissue";
  expect(await receive(anotherId)).toEqual({ complete: false });
  const sameIdChanged = structuredClone(returned);
  sameIdChanged.reissues[0]!.created_at = "2026-07-20T19:21:00+02:00";
  expect(await receive(sameIdChanged)).toEqual({ complete: false });
  expect(receiver.db.all<ReturnRow>(sql`select * from sale_reissues`)).toEqual([row]);
  expect(await withTransaction(receiver.db, listFilingCases)).toEqual([]);
});

it("refuses a returned reissue row whose ids or time are not text, writing no row", async () => {
  const source = await original("Source", 1, copyBase);
  await reissue(source.saleId, source, 2);
  const returned = await withTransaction(suite.db, (tx) =>
    readReturnedOriginals(tx, source.nodeId),
  );
  for (const [key, value] of [
    ["id", 7],
    ["original_sale_id", null],
    ["credit_sale_id", null],
    ["created_at", null],
  ] as const) {
    const batch = structuredClone(returned);
    batch.reissues[0]![key] = value;
    await expect(receive(batch)).rejects.toMatchObject({ code: "fiscal.return_invalid" });
    expect(receiver.db.all<ReturnRow>(sql`select * from sale_reissues`)).toEqual([]);
  }
});

it("returns a full invoice made on this box from a receipt another box sold, to a box without the receipt", async () => {
  const parent = await original("Parent", 1);
  const source = await seedNode(suite.db, "Source");
  await copyBase();
  const { creditId, invoiceId, row } = await reissue(parent.saleId, source, 1);
  const all = [parent.saleId, creditId, invoiceId].sort();

  const returned = await withTransaction(suite.db, (tx) =>
    readReturnedOriginals(tx, source.nodeId),
  );
  expect(returned.records.map((record) => record.sale_id)).toEqual([creditId, invoiceId]);
  // A receiver that already has the credit still needs the invoice and its link.
  const [creditUnit, ...afterCredit] = makeReturnedBatches({
    ...returned,
    records: returned.records.filter((record) => record.sale_id === creditId),
  });
  expect(afterCredit).toEqual([]);
  expect(creditUnit!.sales.map((sale) => sale.id).sort()).toEqual([parent.saleId, creditId].sort());
  expect(creditUnit!.reissues).toEqual([]);
  const batches = makeReturnedBatches(returned);
  expect(batches.flatMap((batch) => batch.sales.map((sale) => sale.id)).sort()).toEqual(all);
  expect(batches.flatMap((batch) => batch.reissues)).toEqual([row]);

  expect(held(receiver.db, parent.saleId)).toBe(false);
  expect(await receive(creditUnit!)).toEqual({ complete: true });
  expect(held(receiver.db, parent.saleId)).toBe(true);
  const answers = [];
  for (const batch of batches) answers.push(await receive(batch));
  expect(answers.at(-1)).toEqual({ complete: true });
  expect(
    receiver.db
      .all<{ id: string }>(sql`select id from sales order by id`)
      .map((sale) => sale.id)
      .sort(),
  ).toEqual(all);
  expect(receiver.db.all<ReturnRow>(sql`select * from sale_reissues`)).toEqual([row]);
});

function held(db: Database, id: string) {
  return db.all(sql`select 1 from sales where id = ${id}`).length === 1;
}

it("includes a corrective sale's parent from another node and its payment facts", async () => {
  const parent = await original("Parent", 1);
  const source = await seedNode(suite.db, "Source");
  const [parentSale] = await suite.db.select().from(sales).where(eq(sales.id, parent.saleId));
  const correctionId = saleId("10000000-0000-4000-8000-000000000001");
  await suite.db.insert(sales).values({
    ...parentSale!,
    id: correctionId,
    nodeId: source.nodeId,
    deviceId: source.deviceId,
    seriesId: source.seriesId,
    correctsSaleId: parent.saleId,
    correctionReason: "article_80",
  });
  await suite.db.insert(tenders).values({
    id: "parent-payment",
    saleId: parent.saleId,
    method: "cash",
    amount: 100,
    tipAmount: 100,
    settledAt: "2026-07-20T17:20:31.000Z",
  });
  await suite.db.insert(saleSettlements).values({
    id: "parent-settlement",
    saleId: parent.saleId,
    settledAt: "2026-07-20T17:20:31.000Z",
  });
  await withTransaction(suite.db, async (tx) => {
    const [identity] = tx.all<{ nif: string; numero_instalacion: string }>(
      sql`select nif, numero_instalacion from verifactu_identities where id = ${source.sifId}`,
    );
    const pending = altaFor(source, correctionId, 1, 35);
    pending.input.IDEmisorFactura = identity!.nif;
    pending.input.SistemaInformatico.NumeroInstalacion = identity!.numero_instalacion;
    pending.input.NumSerieFactura = "Source/1";
    pending.input.TipoFactura = "R1";
    pending.input.TipoRectificativa = "I";
    pending.input.Destinatarios = {
      IDDestinatario: [{ NombreRazon: "Customer", NIF: "89890001K" }],
    };
    pending.input.FacturasRectificadas = [
      {
        IDEmisorFactura: parent.issuerTaxId,
        NumSerieFactura: "Parent/1",
        FechaExpedicionFactura: pending.input.FechaExpedicionFactura,
      },
    ];
    await appendToChain(tx, source.nodeId, pending);
  });
  await checkFixture();

  const returned = await withTransaction(suite.db, (tx) =>
    readReturnedOriginals(tx, source.nodeId),
  );

  expect(returned.sales.map((row) => row.id).sort()).toEqual([parent.saleId, correctionId].sort());
  expect(returned.tenders.map((row) => row.id)).toEqual(["parent-payment"]);
  expect(returned.settlements.map((row) => row.id)).toEqual(["parent-settlement"]);
  expect(returned.devices.map((row) => row.id).sort()).toEqual(
    [parent.deviceId, source.deviceId].sort(),
  );
  expect(returned.records).toHaveLength(1);
  expect(returned.records[0]!.node_id).toBe(source.nodeId);
  const [batch, ...more] = makeReturnedBatches(returned);
  expect(more).toEqual([]);
  expect(batch!.sales.map((row) => row.id).sort()).toEqual([parent.saleId, correctionId].sort());
  expect(batch!.tenders.map((row) => row.id)).toEqual(["parent-payment"]);
});

it("reads only the named tail of an earlier box's chain, with its delivery state", async () => {
  const first = await original("Earlier", 1);
  const second = await appendOriginal(first, "Earlier", 2);
  const third = await appendOriginal(first, "Earlier", 3);
  await original("Sender", 4);
  await suite.db.execute(sql`insert into verifactu_submissions
    (registro_id, estado, proximo_intento_en, csv, confirmado_en)
    values (${third.recordId}, 'aceptado', '2026-07-20T17:21:00.000Z',
      'kept-csv', '2026-07-20T17:21:00.000Z')`);
  await suite.db.execute(sql`insert into verifactu_submissions (registro_id, estado,
    proximo_intento_en) values (${first.recordId}, 'aceptado', '2026-07-20T17:21:00.000Z')`);

  const returned = await withTransaction(suite.db, (tx) =>
    readReturnedOriginals(tx, [{ nodeId: first.nodeId, sifId: first.sifId, after: 1 }]),
  );

  expect(returned.records.map((row) => row.id)).toEqual([second.recordId, third.recordId]);
  expect(returned.sales.map((row) => row.id).sort()).toEqual([second.saleId, third.saleId].sort());
  expect(returned.deliveries).toEqual([
    expect.objectContaining({ registro_id: third.recordId, estado: "aceptado", csv: "kept-csv" }),
  ]);
});

it("reads two earlier boxes' records in the order their installations were opened", async () => {
  const one = await seedNode(suite.db, "One");
  const two = await seedNode(suite.db, "Two");
  const appended = [
    await appendOriginal(one, "One", 1),
    await appendOriginal(two, "Two", 2),
    await appendOriginal(one, "One", 3),
    await appendOriginal(two, "Two", 4),
  ];

  const returned = await withTransaction(suite.db, (tx) =>
    readReturnedOriginals(tx, [
      { nodeId: two.nodeId, sifId: two.sifId, after: 0 },
      { nodeId: one.nodeId, sifId: one.sifId, after: 0 },
    ]),
  );

  const [one1, two1, one2, two2] = appended.map((record) => record.recordId);
  expect(returned.records.map((row) => row.id)).toEqual([one1, one2, two1, two2]);
});

it("reads a whole earlier chain with its corrective's parent sale and payments", async () => {
  const parent = await original("Parent", 1);
  const earlier = await seedNode(suite.db, "Earlier");
  const [parentSale] = await suite.db.select().from(sales).where(eq(sales.id, parent.saleId));
  const correctionId = saleId("10000000-0000-4000-8000-000000000002");
  await suite.db.insert(sales).values({
    ...parentSale!,
    id: correctionId,
    nodeId: earlier.nodeId,
    deviceId: earlier.deviceId,
    seriesId: earlier.seriesId,
    correctsSaleId: parent.saleId,
    correctionReason: "article_80",
  });
  await suite.db.insert(tenders).values({
    id: "parent-payment",
    saleId: parent.saleId,
    method: "cash",
    amount: 100,
    tipAmount: 100,
    settledAt: "2026-07-20T17:20:31.000Z",
  });
  await suite.db.insert(saleSettlements).values({
    id: "parent-settlement",
    saleId: parent.saleId,
    settledAt: "2026-07-20T17:20:31.000Z",
  });
  await withTransaction(suite.db, async (tx) => {
    const [identity] = tx.all<{ nif: string; numero_instalacion: string }>(
      sql`select nif, numero_instalacion from verifactu_identities where id = ${earlier.sifId}`,
    );
    const pending = altaFor(earlier, correctionId, 1, 35);
    pending.input.IDEmisorFactura = identity!.nif;
    pending.input.SistemaInformatico.NumeroInstalacion = identity!.numero_instalacion;
    pending.input.NumSerieFactura = "Earlier/1";
    pending.input.TipoFactura = "R1";
    pending.input.TipoRectificativa = "I";
    pending.input.Destinatarios = {
      IDDestinatario: [{ NombreRazon: "Customer", NIF: "89890001K" }],
    };
    pending.input.FacturasRectificadas = [
      {
        IDEmisorFactura: parent.issuerTaxId,
        NumSerieFactura: "Parent/1",
        FechaExpedicionFactura: pending.input.FechaExpedicionFactura,
      },
    ];
    await appendToChain(tx, earlier.nodeId, pending);
  });
  await checkFixture();

  const returned = await withTransaction(suite.db, (tx) =>
    readReturnedOriginals(tx, [{ nodeId: earlier.nodeId, sifId: earlier.sifId, after: 0 }]),
  );

  expect(returned.records.map((row) => row.node_id)).toEqual([earlier.nodeId]);
  expect(returned.sales.map((row) => row.id).sort()).toEqual([parent.saleId, correctionId].sort());
  expect(returned.tenders.map((row) => row.id)).toEqual(["parent-payment"]);
  expect(returned.settlements.map((row) => row.id)).toEqual(["parent-settlement"]);
  expect(returned.devices.map((row) => row.id).sort()).toEqual(
    [parent.deviceId, earlier.deviceId].sort(),
  );
});

async function copyBase() {
  await copyBaseTo(receiver.db);
}

async function copyBaseTo(target: Database) {
  await withTransaction(target, async (tx) => {
    for (const table of [
      "taxpayer",
      "settings",
      "device_profiles",
      "nodes",
      "invoice_series",
      "verifactu_identities",
      "devices",
    ]) {
      for (const row of suite.db.all<ReturnRow>(sql`select * from ${sql.identifier(table)}`)) {
        const entries = Object.entries(row);
        await tx.execute(sql`insert into ${sql.identifier(table)}
          (${sql.join(
            entries.map(([key]) => sql.identifier(key)),
            sql`, `,
          )})
          values (${sql.join(
            entries.map(([, value]) => sql`${value}`),
            sql`, `,
          )})`);
      }
    }
  });
}

it("returns originals with named staff and a department added after the copy", async () => {
  const node = await seedNode(suite.db, "Source");
  await copyBase();
  const operatorId = await seedPerson(suite.db, { displayName: "Ana Rivera" });
  const authoriserId = await seedPerson(suite.db, { displayName: "Sam Greene" });
  await seedPerson(receiver.db, { id: authoriserId, displayName: "Sam at receiver" });
  const voiderId = await seedPerson(suite.db, { displayName: "Jo Costa" });
  const [department] = await suite.db
    .insert(departments)
    .values({ name: "Terrace", tradingName: "Terrace current" })
    .returning({ id: departments.id });
  const [commercial] = await suite.db
    .insert(sales)
    .values({
      source: "device",
      deviceId: node.deviceId,
      nodeId: node.nodeId,
      seriesId: node.seriesId,
      invoiceNumber: 1,
      issuedAt: "2026-07-20T19:20:30+02:00",
      issuedOffsetMinutes: 120,
      total: 0,
      vatBreakdown: [],
      locale: "es",
      invoiceLocales: ["es"],
      fiscalBackend: "verifactu",
      fiscalState: "recorded",
      operatorId,
      authorizedBy: authoriserId,
      receiptDepartmentId: department!.id,
      receiptTradingName: "Terrace at sale",
      receiptPrintsTradingName: true,
    })
    .returning({ id: sales.id });
  const source = await appendOriginal(node, "Source", 1, saleId(commercial!.id));
  await withTransaction(suite.db, async (tx) => {
    await tx.insert(saleVoids).values({
      saleId: source.saleId,
      reason: "Incorrect invoice",
      voidedAt: "2026-07-20T17:20:03.000Z",
      voidedBy: voiderId,
    });
    const pending = anulacionFor(source, source.saleId, 1, 3);
    pending.input.IDEmisorFacturaAnulada = source.issuerTaxId;
    pending.input.SistemaInformatico.NumeroInstalacion = source.installation;
    pending.input.NumSerieFacturaAnulada = "Source/1";
    await appendToChain(tx, source.nodeId, pending);
  });
  const originals = await withTransaction(suite.db, (tx) =>
    readReturnedOriginals(tx, source.nodeId),
  );
  const [batch, ...rest] = makeReturnedBatches(originals);
  expect(rest).toEqual([]);
  const received = readReturnedBatch(JSON.parse(JSON.stringify(batch)));
  const now = new Date("2026-07-20T17:22:00.000Z");
  const receive = (payload = received) =>
    withTransaction(receiver.db, (tx) => receiveReturnedOriginals(tx, source.nodeId, payload, now));

  for (let attempt = 0; attempt < 2; attempt++) {
    expect(await receive()).toEqual({ complete: true });
    expect(
      receiver.db.all(sql`
      select id, display_name, display_name_folded, status, email, pin_hash from persons
      order by display_name
    `),
    ).toEqual([
      {
        id: operatorId,
        display_name: "Ana Rivera",
        display_name_folded: "ana rivera",
        status: "suspended",
        email: null,
        pin_hash: null,
      },
      {
        id: voiderId,
        display_name: "Jo Costa",
        display_name_folded: "jo costa",
        status: "suspended",
        email: null,
        pin_hash: null,
      },
      {
        id: authoriserId,
        display_name: "Sam at receiver",
        display_name_folded: "sam at receiver",
        status: "active",
        email: null,
        pin_hash: null,
      },
    ]);
    expect(
      receiver.db.all(sql`select id, name, trading_name, active, is_default from departments`),
    ).toEqual([
      {
        id: department!.id,
        name: "Terrace",
        trading_name: "Terrace at sale",
        active: 0,
        is_default: 0,
      },
    ]);
    expect(
      receiver.db.all(sql`select id, huella from verifactu_records order by secuencia`),
    ).toEqual(originals.records.map(({ id, huella }) => ({ id, huella })));
    expect(receiver.db.all(sql`select voided_by from sale_voids`)).toEqual([
      { voided_by: voiderId },
    ]);
  }

  const conflictingPersonId = await seedPerson(suite.db, { displayName: "Conflicting voider" });
  const conflicting = {
    ...received,
    staff: [{ id: conflictingPersonId, displayName: "Conflicting voider" }],
    voids: [{ ...received.voids[0]!, id: "conflicting-void", voided_by: conflictingPersonId }],
  };
  expect(await receive(conflicting)).toEqual({ complete: false });
  expect(receiver.db.all(sql`select id from persons where id = ${conflictingPersonId}`)).toEqual(
    [],
  );
  expect(receiver.db.all(sql`select voided_by from sale_voids`)).toEqual([{ voided_by: voiderId }]);
});

it("receives original bytes and delivery evidence once, and advances only the source head", async () => {
  const source = await original("Source", 1, copyBase);
  await suite.db.execute(sql`insert into verifactu_submissions
    (registro_id, estado, proximo_intento_en, csv, confirmado_en)
    values (${source.recordId}, 'aceptado', '2026-07-20T17:21:00.000Z',
      'original-csv', '2026-07-20T17:21:00.000Z')`);
  const returned = await withTransaction(suite.db, (tx) =>
    readReturnedOriginals(tx, source.nodeId),
  );
  const now = new Date("2026-07-20T17:22:00.000Z");

  expect(
    await withTransaction(receiver.db, (tx) =>
      receiveReturnedOriginals(tx, source.nodeId, returned, now),
    ),
  ).toEqual({ complete: true });
  expect(receiver.db.all<ReturnRow>(sql`select * from verifactu_records`)).toEqual(
    returned.records,
  );
  expect(await withTransaction(receiver.db, (tx) => readChainHead(tx, source.nodeId))).toEqual({
    secuencia: 1,
    ultimoRegistroId: source.recordId,
    ultimaHuella: returned.records[0]!.huella,
  });
  expect(
    receiver.db.all<ReturnRow>(
      sql`select ${sql.join(Object.values(deliveryColumns), sql`, `)} from verifactu_submissions`,
    ),
  ).toEqual(returned.deliveries);
  await receiver.db.execute(
    sql`update verifactu_submissions set csv = 'receiver-csv' where registro_id = ${source.recordId}`,
  );
  expect(
    await withTransaction(receiver.db, (tx) =>
      receiveReturnedOriginals(tx, source.nodeId, returned, now),
    ),
  ).toEqual({ complete: true });
  expect(receiver.db.all<{ csv: string }>(sql`select csv from verifactu_submissions`)).toEqual([
    { csv: "receiver-csv" },
  ]);
  expect(receiver.db.all<{ n: number }>(sql`select count(*) n from sales`)).toEqual([{ n: 1 }]);
});

it("creates only a dead missing device and clears the order link on an imported sale", async () => {
  const source = await original("Source", 1, async (node) => {
    await copyBase();
    node.deviceId = (await addDeviceToNode(suite.db, node)).deviceId;
  });
  const returned = await withTransaction(suite.db, (tx) =>
    readReturnedOriginals(tx, source.nodeId),
  );
  returned.sales[0]!.working_order_id = "unavailable-order";
  const existing = receiver.db.all<ReturnRow>(sql`select * from devices`);
  const now = new Date("2026-07-20T17:22:00.000Z");

  expect(
    await withTransaction(receiver.db, (tx) =>
      receiveReturnedOriginals(tx, source.nodeId, returned, now),
    ),
  ).toEqual({ complete: true });

  expect(
    receiver.db.all<ReturnRow>(sql`select * from devices where id = ${source.deviceId}`),
  ).toEqual([
    expect.objectContaining({
      id: source.deviceId,
      token_hash: "",
      active: 0,
      deleted_at: now.toISOString(),
      device_profile_id: existing[0]!.device_profile_id,
    }),
  ]);
  expect(
    receiver.db.all<ReturnRow>(sql`select * from devices where id = ${existing[0]!.id}`),
  ).toEqual(existing);
  expect(
    receiver.db.all<{ working_order_id: null }>(sql`select working_order_id from sales`),
  ).toEqual([{ working_order_id: null }]);
});

it("returns late tender and settlement facts even for an already-held original", async () => {
  const source = await original("Source", 1, copyBase);
  const first = await withTransaction(suite.db, (tx) => readReturnedOriginals(tx, source.nodeId));
  const now = new Date("2026-07-20T17:22:00.000Z");
  await withTransaction(receiver.db, (tx) =>
    receiveReturnedOriginals(tx, source.nodeId, first, now),
  );
  await suite.db.insert(tenders).values({
    id: "late-tender",
    saleId: source.saleId,
    method: "cash",
    amount: 200,
    tipAmount: 200,
    settledAt: "2026-07-20T17:21:00.000Z",
  });
  await suite.db.insert(saleSettlements).values({
    id: "late-settlement",
    saleId: source.saleId,
    settledAt: "2026-07-20T17:21:00.000Z",
  });
  const returned = await withTransaction(suite.db, (tx) =>
    readReturnedOriginals(tx, source.nodeId),
  );

  expect(
    await withTransaction(receiver.db, (tx) =>
      receiveReturnedOriginals(tx, source.nodeId, returned, now),
    ),
  ).toEqual({ complete: true });
  expect(receiver.db.all<ReturnRow>(sql`select * from tenders`)).toEqual(returned.tenders);
  expect(receiver.db.all<ReturnRow>(sql`select * from sale_settlements`)).toEqual(
    returned.settlements,
  );
  expect(
    await withTransaction(receiver.db, (tx) =>
      receiveReturnedOriginals(tx, source.nodeId, returned, now),
    ),
  ).toEqual({ complete: true });
});

it("stores a late void sent with its sale's held record but not the sale", async () => {
  const source = await original("Source", 1, copyBase);
  await receiveOwn(source);
  await suite.db.insert(saleVoids).values({
    id: "late-void",
    saleId: source.saleId,
    reason: "Incorrect invoice",
    voidedAt: "2026-07-20T17:21:00.000Z",
  });
  const returned = await withTransaction(suite.db, (tx) =>
    readReturnedOriginals(tx, source.nodeId),
  );
  expect(returned.voids.map((row) => row.id)).toEqual(["late-void"]);
  returned.sales = [];

  expect(await receiveOwnBatch(source, returned)).toEqual({ complete: true });
  expect(receiver.db.all<ReturnRow>(sql`select * from sale_voids`)).toEqual(returned.voids);
});

it.each(["node", "series", "sif"])(
  "refuses missing %s metadata before copying any sale",
  async (field) => {
    const source = await original("Source", 1, copyBase);
    const returned = await withTransaction(suite.db, (tx) =>
      readReturnedOriginals(tx, source.nodeId),
    );
    if (field === "sif") returned.records[0]!.sif_id = "absent";
    else returned.sales[0]![field === "node" ? "node_id" : "series_id"] = "absent";

    await expect(
      withTransaction(receiver.db, (tx) =>
        receiveReturnedOriginals(tx, source.nodeId, returned, new Date("2026-07-20T17:22:00.000Z")),
      ),
    ).rejects.toMatchObject({ code: "fiscal.return_invalid" });
    expect(receiver.db.all<{ n: number }>(sql`select count(*) n from sales`)).toEqual([{ n: 0 }]);
  },
);

it("inserts an earlier sale's settlement before its later corrective sale", () =>
  earlierSettlement(false));
it("keeps a settlement before a credit on an emergency return", () => earlierSettlement(true));

async function earlierSettlement(emergency: boolean) {
  const node = await seedNode(suite.db, "Source");
  await copyBase();
  const parent = await appendOriginal(node, "Source", 1);
  await suite.db.insert(tenders).values({
    id: "earlier-payment",
    saleId: parent.saleId,
    method: "cash",
    amount: 100,
    tipAmount: 100,
    settledAt: "2026-07-20T17:20:31.000Z",
  });
  await suite.db.insert(saleSettlements).values({
    id: "earlier-settlement",
    saleId: parent.saleId,
    settledAt: "2026-07-20T17:20:31.000Z",
  });
  const [parentSale] = await suite.db.select().from(sales).where(eq(sales.id, parent.saleId));
  const correctionId = saleId("10000000-0000-4000-8000-000000000002");
  await suite.db.insert(sales).values({
    ...parentSale!,
    id: correctionId,
    invoiceNumber: 2,
    issuedAt: "2026-07-20T17:20:32.000Z",
    correctsSaleId: parent.saleId,
    correctionReason: "article_80",
    total: -100,
  });
  const pending = altaFor(node, correctionId, 2, 35);
  pending.input.IDEmisorFactura = parent.issuerTaxId;
  pending.input.SistemaInformatico.NumeroInstalacion = parent.installation;
  pending.input.NumSerieFactura = "Source/2";
  await withTransaction(suite.db, (tx) => appendToChain(tx, node.nodeId, pending));
  const returned = await withTransaction(suite.db, (tx) => readReturnedOriginals(tx, node.nodeId));
  returned.sales.sort((a, b) => (a.id === correctionId ? -1 : b.id === correctionId ? 1 : 0));

  const differences: unknown[] = [];
  expect(
    await withTransaction(receiver.db, (tx) =>
      receiveReturnedOriginals(
        tx,
        node.nodeId,
        returned,
        new Date("2026-07-20T17:22:00.000Z"),
        emergency
          ? {
              own: {
                recordDifference: async (row) => {
                  differences.push(row);
                },
              },
            }
          : undefined,
      ),
    ),
  ).toEqual({ complete: true });
  if (emergency) expect(differences).toEqual([]);
  expect(receiver.db.all<ReturnRow>(sql`select * from sale_settlements`)).toEqual(
    returned.settlements,
  );
  expect(receiver.db.all<ReturnRow>(sql`select * from tenders`)).toEqual(returned.tenders);
  expect(
    receiver.db.all<{ total: number }>(sql`select total from sales where id = ${correctionId}`),
  ).toEqual([{ total: -100 }]);
}

async function billPayment(db: Database, id: string) {
  const order = await seedWorkingOrder(db);
  await db.insert(billPayments).values({
    id,
    workingOrderId: order.id,
    submissionId: id,
    fingerprint: id,
    kind: "contribution",
    method: "cash",
    applied: 200,
    tendered: 200,
    state: "received",
    requestedBy: await seedPerson(db, { id: "operator" }),
    source: "device",
    deviceId: db.all<{ id: string }>(sql`select id from devices limit 1`)[0]!.id,
    receivedAt: "2026-07-20T17:21:00.000Z",
  });
}

it("clears a bill-payment link whose payment the receiver does not hold", async () => {
  const source = await original("Source", 1, copyBase);
  await billPayment(suite.db, "source-payment");
  await suite.db.insert(tenders).values({
    id: "payment-tender",
    saleId: source.saleId,
    method: "cash",
    amount: 200,
    tipAmount: 200,
    settledAt: "2026-07-20T17:21:00.000Z",
    billPaymentId: "source-payment",
  });
  const returned = await withTransaction(suite.db, (tx) =>
    readReturnedOriginals(tx, source.nodeId),
  );
  const now = new Date("2026-07-20T17:22:00.000Z");

  expect(
    await withTransaction(receiver.db, (tx) =>
      receiveReturnedOriginals(tx, source.nodeId, returned, now),
    ),
  ).toEqual({ complete: true });
  expect(receiver.db.all<ReturnRow>(sql`select * from tenders`)).toEqual([
    { ...returned.tenders[0], bill_payment_id: null },
  ]);
});

it("rolls back both incoming payment facts on a named payment clash without opening a fiscal case", async () => {
  const source = await original("Source", 1, copyBase);
  const now = new Date("2026-07-20T17:22:00.000Z");
  const first = await withTransaction(suite.db, (tx) => readReturnedOriginals(tx, source.nodeId));
  await withTransaction(receiver.db, (tx) =>
    receiveReturnedOriginals(tx, source.nodeId, first, now),
  );
  await billPayment(suite.db, "shared-payment");
  await billPayment(receiver.db, "shared-payment");
  await receiver.db.insert(tenders).values({
    id: "receiver-tender",
    saleId: source.saleId,
    method: "cash",
    amount: 200,
    tipAmount: 200,
    settledAt: "2026-07-20T17:21:00.000Z",
    billPaymentId: "shared-payment",
  });
  await suite.db.insert(tenders).values([
    {
      id: "a-earlier-tender",
      saleId: source.saleId,
      method: "cash",
      amount: 100,
      tipAmount: 100,
      settledAt: "2026-07-20T17:21:00.000Z",
    },
    {
      id: "z-clashing-tender",
      saleId: source.saleId,
      method: "cash",
      amount: 200,
      tipAmount: 200,
      settledAt: "2026-07-20T17:21:00.000Z",
      billPaymentId: "shared-payment",
    },
  ]);
  await suite.db.insert(saleSettlements).values({
    id: "incoming-settlement",
    saleId: source.saleId,
    settledAt: "2026-07-20T17:21:00.000Z",
  });
  const returned = await withTransaction(suite.db, (tx) =>
    readReturnedOriginals(tx, source.nodeId),
  );

  expect(
    await withTransaction(receiver.db, (tx) =>
      receiveReturnedOriginals(tx, source.nodeId, returned, now),
    ),
  ).toEqual({ complete: false });
  expect(receiver.db.all<{ id: string }>(sql`select id from tenders`)).toEqual([
    { id: "receiver-tender" },
  ]);
  expect(receiver.db.all<ReturnRow>(sql`select * from sale_settlements`)).toEqual([]);
  expect(await withTransaction(receiver.db, listFilingCases)).toEqual([]);
});

it("stops when both boxes independently settled the same sale", async () => {
  const source = await original("Source", 1, copyBase);
  const now = new Date("2026-07-20T17:22:00.000Z");
  const first = await withTransaction(suite.db, (tx) => readReturnedOriginals(tx, source.nodeId));
  await withTransaction(receiver.db, (tx) =>
    receiveReturnedOriginals(tx, source.nodeId, first, now),
  );
  for (const [db, label] of [
    [suite.db, "source"],
    [receiver.db, "receiver"],
  ] as const) {
    await db.insert(tenders).values({
      id: `${label}-tender`,
      saleId: source.saleId,
      method: "cash",
      amount: 200,
      tipAmount: 200,
      settledAt: now.toISOString(),
    });
    await db.insert(saleSettlements).values({
      id: `${label}-settlement`,
      saleId: source.saleId,
      settledAt: now.toISOString(),
    });
  }
  const returned = await withTransaction(suite.db, (tx) =>
    readReturnedOriginals(tx, source.nodeId),
  );
  expect(
    await withTransaction(receiver.db, (tx) =>
      receiveReturnedOriginals(tx, source.nodeId, returned, now),
    ),
  ).toEqual({ complete: false });
  expect(receiver.db.all<{ id: string }>(sql`select id from tenders`)).toEqual([
    { id: "receiver-tender" },
  ]);
  expect(receiver.db.all<{ id: string }>(sql`select id from sale_settlements`)).toEqual([
    { id: "receiver-settlement" },
  ]);
  expect(await withTransaction(receiver.db, listFilingCases)).toEqual([]);

  const differences: unknown[] = [];
  const receive = (batch = returned) =>
    withTransaction(receiver.db, (tx) =>
      receiveReturnedOriginals(tx, source.nodeId, batch, now, {
        own: {
          recordDifference: async (row) => {
            differences.push(row);
          },
        },
      }),
    );
  expect(await receive()).toEqual({ complete: true });
  expect(receiver.db.all<{ id: string }>(sql`select id from tenders`)).toEqual([
    { id: "receiver-tender" },
  ]);
  expect(receiver.db.all<{ id: string }>(sql`select id from sale_settlements`)).toEqual([
    { id: "receiver-settlement" },
  ]);
  expect(differences).toMatchObject([
    { saleId: source.saleId, oldBox: [{ tip: 200 }], newBox: [{ tip: 200 }] },
  ]);
  const changed = structuredClone(returned);
  changed.tenders[0]!.amount = 201;
  expect(await receive(changed)).toEqual({ complete: true });
  const unrelated = structuredClone(returned);
  unrelated.voids.push({ id: "missing-void", sale_id: "missing-sale" });
  expect(await receive(unrelated)).toEqual({ complete: false });
  const changedSale = structuredClone(returned);
  changedSale.sales[0]!.total = 999;
  expect(await receive(changedSale)).toEqual({ complete: false });
  const changedRecord = structuredClone(returned);
  changedRecord.records[0]!.offset_minutos = 60;
  expect(await receive(changedRecord)).toEqual({
    complete: false,
    refusal: "fiscal.return_record_clash",
  });
  const pending = structuredClone(returned);
  pending.refunds.push({ id: "pending", sale_id: source.saleId, state: "pending" });
  expect(await receive(pending)).toEqual({ complete: false });
  const withCapture = structuredClone(returned);
  withCapture.captures.push({ id: "capture", sale_id: source.saleId });
  expect(await receive(withCapture)).toEqual({ complete: false });
  await seedRefundActors(receiver.db);
  await receiver.db.insert(refunds).values({
    id: "new-held-refund",
    saleId: source.saleId,
    tenderId: "receiver-tender",
    submissionId: "new-refund",
    fingerprint: "new-refund",
    appliedAmount: 0,
    tipAmount: 1,
    reason: "Returned tip",
    authorizedBy: "manager",
    requestedBy: "operator",
    source: "device",
    deviceId: source.deviceId,
    nodeId: source.nodeId,
    method: "cash",
    state: "pending",
    createdAt: now.toISOString(),
  });
  expect(await receive()).toEqual({ complete: false });
  Object.assign(pending.refunds[0]!, {
    tender_id: "source-tender",
    applied_amount: 0,
    tip_amount: 100,
  });
  expect(await receive(pending)).toEqual({ complete: true });
  expect(receiver.db.all(sql`select id from tenders`)).toEqual([{ id: "receiver-tender" }]);
  expect(await withTransaction(receiver.db, listFilingCases)).toEqual([]);
});

it("preflights a different-id record clash before importing its orphan sale", async () => {
  const source = await original("Source", 1, copyBase);
  const returned = await withTransaction(suite.db, (tx) =>
    readReturnedOriginals(tx, source.nodeId),
  );
  const existing = structuredClone(returned);
  existing.records[0]!.id = "receiver-original";
  existing.records[0]!.sale_id = "receiver-sale";
  existing.sales[0]!.id = "receiver-sale";
  const now = new Date("2026-07-20T17:22:00.000Z");
  await withTransaction(receiver.db, (tx) =>
    receiveReturnedOriginals(tx, source.nodeId, existing, now),
  );

  const later = await appendOriginal(source, "Source", 2);
  await suite.db.insert(saleVoids).values({
    id: "later-void",
    saleId: later.saleId,
    reason: "Incorrect invoice",
    voidedAt: now.toISOString(),
  });
  const suffix = await withTransaction(suite.db, (tx) => readReturnedOriginals(tx, source.nodeId));

  expect(
    await withTransaction(receiver.db, (tx) =>
      receiveReturnedOriginals(tx, source.nodeId, suffix, now),
    ),
  ).toEqual({ complete: false, refusal: "fiscal.return_record_clash" });
  expect(receiver.db.all<{ id: string }>(sql`select id from sales`)).toEqual([
    { id: "receiver-sale" },
  ]);
  expect(receiver.db.all<ReturnRow>(sql`select * from verifactu_records`)).toEqual(
    existing.records,
  );
  expect(await withTransaction(receiver.db, listFilingCases)).toEqual([]);
  expect(receiver.db.all<ReturnRow>(sql`select * from sale_voids`)).toEqual([]);
  expect(receiver.db.all<ReturnRow>(sql`select * from verifactu_submissions`)).toEqual([
    expect.objectContaining({ registro_id: "receiver-original" }),
  ]);
});

it("rolls back every imported fact when an original's hash does not verify", async () => {
  const source = await original("Source", 1, copyBase);
  const returned = await withTransaction(suite.db, (tx) =>
    readReturnedOriginals(tx, source.nodeId),
  );
  returned.records[0]!.importe_total = "123.46";

  await expect(
    withTransaction(receiver.db, (tx) =>
      receiveReturnedOriginals(tx, source.nodeId, returned, new Date("2026-07-20T17:22:00.000Z")),
    ),
  ).rejects.toMatchObject({ code: "fiscal.return_invalid" });
  expect(receiver.db.all<{ n: number }>(sql`select count(*) n from sales`)).toEqual([{ n: 0 }]);
  expect(receiver.db.all<{ n: number }>(sql`select count(*) n from verifactu_records`)).toEqual([
    { n: 0 },
  ]);
  expect(await withTransaction(receiver.db, (tx) => readChainHead(tx, source.nodeId))).toEqual({
    secuencia: 0,
    ultimoRegistroId: null,
    ultimaHuella: null,
  });
});

it("withholds confirmation when a held id has different immutable bytes", async () => {
  const source = await original("Source", 1, copyBase);
  const returned = await withTransaction(suite.db, (tx) =>
    readReturnedOriginals(tx, source.nodeId),
  );
  const now = new Date("2026-07-20T17:22:00.000Z");
  await withTransaction(receiver.db, (tx) =>
    receiveReturnedOriginals(tx, source.nodeId, returned, now),
  );
  const different = structuredClone(returned);
  different.records[0]!.offset_minutos = 60;

  expect(
    await withTransaction(receiver.db, (tx) =>
      receiveReturnedOriginals(tx, source.nodeId, different, now),
    ),
  ).toEqual({ complete: false, refusal: "fiscal.return_record_clash" });
  expect(receiver.db.all<ReturnRow>(sql`select * from verifactu_records`)).toEqual(
    returned.records,
  );
  expect(await withTransaction(receiver.db, listFilingCases)).toEqual([]);
});

it.each([
  ["rechazado", "fiscal.registro_rechazado"],
  ["aceptado_con_errores", "fiscal.aceptado_con_errores"],
] as const)("recreates the case for a newly returned %s record", async (state, cause) => {
  const source = await original("Source", 1, copyBase);
  await suite.db
    .execute(sql`insert into verifactu_submissions (registro_id, estado, codigo_error, mensaje_error,
    proximo_intento_en) values (${source.recordId}, ${state}, '1161', 'Wrong detail',
      '2026-07-20T17:21:00.000Z')`);
  await withTransaction(suite.db, async (tx) => {
    await openFilingCase(tx, {
      registroId: source.recordId,
      cause,
      evidence: { codigo: 1161, mensaje: "Wrong detail", csv: null },
      now: new Date("2026-07-20T17:21:00.000Z"),
    });
    await recordCaseEvent(tx, {
      caseRegistroId: source.recordId,
      actionKey: "source-decision",
      kind: "resolved",
      personId: await seedResolutionAuthor(tx),
      action: "Recognised on source",
      now: new Date("2026-07-20T17:21:30.000Z"),
    });
  });
  const returned = await withTransaction(suite.db, (tx) =>
    readReturnedOriginals(tx, source.nodeId),
  );

  await withTransaction(receiver.db, (tx) =>
    receiveReturnedOriginals(tx, source.nodeId, returned, new Date("2026-07-20T17:22:00.000Z")),
  );
  expect(await withTransaction(receiver.db, listFilingCases)).toEqual([
    expect.objectContaining({
      registroId: source.recordId,
      cause,
      evidence: { codigo: 1161, mensaje: "Wrong detail", csv: null },
      status: "open",
      openedAt: new Date("2026-07-20T17:22:00.000Z"),
    }),
  ]);
});

it("withholds confirmation for changed commercial facts even when the record is identical", async () => {
  const source = await original("Source", 1, copyBase);
  const returned = await withTransaction(suite.db, (tx) =>
    readReturnedOriginals(tx, source.nodeId),
  );
  const now = new Date("2026-07-20T17:22:00.000Z");
  await withTransaction(receiver.db, (tx) =>
    receiveReturnedOriginals(tx, source.nodeId, returned, now),
  );
  const different = structuredClone(returned);
  different.sales[0]!.total = 1;

  expect(
    await withTransaction(receiver.db, (tx) =>
      receiveReturnedOriginals(tx, source.nodeId, different, now),
    ),
  ).toEqual({ complete: false });
  expect(receiver.db.all<{ total: number }>(sql`select total from sales`)).toEqual([{ total: 0 }]);
  expect(await withTransaction(receiver.db, listFilingCases)).toEqual([]);
});

it("batches real originals within the row and byte bounds without splitting payment facts", async () => {
  const node = await seedNode(suite.db, "Source");
  await copyBase();
  for (let number = 1; number <= 51; number++) await appendOriginal(node, "Source", number);
  const [last] = suite.db.all<{ sale_id: string }>(
    sql`select sale_id from verifactu_records order by secuencia desc limit 1`,
  );
  await suite.db.insert(tenders).values({
    id: "batch-payment",
    saleId: last!.sale_id,
    method: "cash",
    amount: 200,
    tipAmount: 200,
    settledAt: "2026-07-20T17:21:00.000Z",
  });
  await suite.db.insert(saleSettlements).values({
    id: "batch-settlement",
    saleId: last!.sale_id,
    settledAt: "2026-07-20T17:21:00.000Z",
  });
  const returned = await withTransaction(suite.db, (tx) => readReturnedOriginals(tx, node.nodeId));
  const batches = makeReturnedBatches(returned);

  expect(batches.length).toBeGreaterThan(1);
  expect(batches.flatMap((batch) => batch.records)).toEqual(returned.records);
  const paidBatch = batches.find((batch) => batch.sales.some((row) => row.id === last!.sale_id))!;
  expect(paidBatch.tenders.map((row) => row.id)).toEqual(["batch-payment"]);
  expect(paidBatch.settlements.map((row) => row.id)).toEqual(["batch-settlement"]);
  for (const batch of batches) {
    expect(
      Object.values(batch).reduce((n, rows) => n + (Array.isArray(rows) ? rows.length : 0), 0),
    ).toBeLessThanOrEqual(100);
    expect(Buffer.byteLength(JSON.stringify(batch))).toBeLessThanOrEqual(256 * 1024);
    expect(
      await withTransaction(receiver.db, (tx) =>
        receiveReturnedOriginals(tx, node.nodeId, batch, new Date("2026-07-20T17:22:00.000Z")),
      ),
    ).toEqual({ complete: true });
  }
  expect(
    receiver.db
      .all<{ id: string }>(sql`select id from verifactu_records order by secuencia`)
      .map((row) => row.id),
  ).toEqual(returned.records.map((row) => row.id));
});

it("returns all 101 cash payments and the next invoice within the batch bounds", async () => {
  const node = await seedNode(suite.db, "Source");
  await copyBase();
  const paid = await seedSale(suite.db, node, 1, { total: 12345 });
  const source = await appendOriginal(node, "Source", 1, paid);
  const next = await appendOriginal(node, "Source", 2);
  await insertInChunks(
    suite.db,
    tenders,
    Array.from({ length: 101 }, (_, index) => ({
      id: `payment-${index}`,
      saleId: source.saleId,
      method: "cash" as const,
      amount: index === 100 ? 145 : 122,
      tipAmount: 0,
      settledAt: "2026-07-20T17:21:00.000Z",
    })),
  );
  const returned = await withTransaction(suite.db, (tx) =>
    readReturnedOriginals(tx, source.nodeId),
  );
  await expect(
    withTransaction(receiver.db, (tx) =>
      receiveReturnedOriginals(tx, source.nodeId, returned, new Date("2026-07-20T17:22:00.000Z")),
    ),
  ).rejects.toMatchObject({
    code: "fiscal.return_invalid",
    params: { reason: "batch exceeds bounds" },
  });
  const batches = makeReturnedBatches(returned);
  const large = structuredClone(returned);
  large.sales[0]!.lines = "x".repeat(300000);
  large.tenders = large.tenders.slice(0, 2);
  expect(makeReturnedBatches(large)[0]!.tenders).toEqual(large.tenders);
  for (const money of ["{", JSON.stringify([{ sale_id: next.saleId }]), "mixed"]) {
    const bad = structuredClone(batches[0]!);
    if (money === "mixed") bad.tenders.push(returned.tenders[0]!);
    else bad.sales.find((row) => row.id === source.saleId)!.money = money;
    await expect(
      withTransaction(receiver.db, (tx) =>
        receiveReturnedOriginals(tx, source.nodeId, bad, new Date()),
      ),
    ).rejects.toMatchObject({
      code: "fiscal.return_invalid",
      params: { reason: "invalid packed payments" },
    });
  }
  for (const raw of batches) {
    const batch = readReturnedBatch(JSON.parse(JSON.stringify(raw)) as CanonicalValue);
    expect(
      await withTransaction(receiver.db, (tx) =>
        receiveReturnedOriginals(tx, source.nodeId, batch, new Date("2026-07-20T17:22:00.000Z")),
      ),
    ).toEqual({ complete: true });
  }
  expect(receiver.db.all(sql`select id from verifactu_records order by secuencia`)).toEqual([
    { id: source.recordId },
    { id: next.recordId },
  ]);
  const payments = sql`select * from tenders where sale_id = ${source.saleId} order by id`;
  expect(receiver.db.all(payments)).toHaveLength(101);
  expect(receiver.db.all(payments)).toEqual(suite.db.all(payments));
});

it("refuses a single oversized byte payload before inserting it", async () => {
  const source = await original("Source", 1, copyBase);
  const returned = await withTransaction(suite.db, (tx) =>
    readReturnedOriginals(tx, source.nodeId),
  );
  returned.sales[0]!.counterparty_legal_name = "x".repeat(256 * 1024);
  expect(() => makeReturnedBatches(returned)).toThrowError(
    expect.objectContaining({ code: "fiscal.return_invalid" }),
  );
  await expect(
    withTransaction(receiver.db, (tx) =>
      receiveReturnedOriginals(tx, source.nodeId, returned, new Date("2026-07-20T17:22:00.000Z")),
    ),
  ).rejects.toMatchObject({
    code: "fiscal.return_invalid",
    params: { reason: "batch exceeds bounds" },
  });
  expect(receiver.db.all<{ n: number }>(sql`select count(*) n from sales`)).toEqual([{ n: 0 }]);
});

it("stops when both boxes have corrected the same original", async () => {
  const main = await seedNode(suite.db, "Main");
  const source = await original("Source", 1, copyBase);
  const now = new Date("2026-07-20T17:22:00.000Z");
  const first = await withTransaction(suite.db, (tx) => readReturnedOriginals(tx, source.nodeId));
  await withTransaction(receiver.db, (tx) =>
    receiveReturnedOriginals(tx, source.nodeId, first, now),
  );
  await recordTakeover(receiver.db, source.nodeId, main.nodeId);
  for (const [db, node] of [
    [suite.db, source],
    [receiver.db, main],
  ] as const) {
    const pending = altaFor(node, source.saleId, 1, 3);
    pending.input.IDEmisorFactura = source.issuerTaxId;
    pending.input.NumSerieFactura = "Source/1";
    pending.input.Subsanacion = "S";
    await withTransaction(db, (tx) =>
      appendToChain(tx, node.nodeId, { ...pending, correctsRegistroId: source.recordId }),
    );
  }
  const returned = await withTransaction(suite.db, (tx) =>
    readReturnedOriginals(tx, source.nodeId),
  );
  const before = receiver.db.all<ReturnRow>(sql`select * from verifactu_records order by id`);
  expect(
    await withTransaction(receiver.db, (tx) =>
      receiveReturnedOriginals(tx, source.nodeId, returned, now),
    ),
  ).toEqual({ complete: false, refusal: "fiscal.return_record_clash" });
  expect(receiver.db.all<ReturnRow>(sql`select * from verifactu_records order by id`)).toEqual(
    before,
  );
});

it.each(["chain position", "invoice identity"])(
  "stops a record clashing only on %s",
  async (field) => {
    const source = await original("Source", 1, copyBase);
    const returned = await withTransaction(suite.db, (tx) =>
      readReturnedOriginals(tx, source.nodeId),
    );
    const now = new Date("2026-07-20T17:22:00.000Z");
    await withTransaction(receiver.db, (tx) =>
      receiveReturnedOriginals(tx, source.nodeId, returned, now),
    );
    const conflicting = structuredClone(returned);
    conflicting.records[0]!.id = "different-record";
    if (field === "chain position") conflicting.records[0]!.num_serie_factura = "Other/1";
    else conflicting.records[0]!.secuencia = 2;
    expect(
      await withTransaction(receiver.db, (tx) =>
        receiveReturnedOriginals(tx, source.nodeId, conflicting, now),
      ),
    ).toEqual({ complete: false, refusal: "fiscal.return_record_clash" });
    expect(receiver.db.all<ReturnRow>(sql`select * from verifactu_records`)).toEqual(
      returned.records,
    );
  },
);

it.each([60000, 60001])(
  "admits a returned clock lead only through the one-minute margin: %s ms",
  async (lead) => {
    const source = await original("Source", 1, copyBase);
    const returned = await withTransaction(suite.db, (tx) =>
      readReturnedOriginals(tx, source.nodeId),
    );
    const at = Date.parse(String(returned.records[0]!.fecha_hora_huso_gen_registro));
    const now = new Date(at - lead);
    const receive = () =>
      withTransaction(receiver.db, (tx) =>
        receiveReturnedOriginals(tx, source.nodeId, returned, now),
      );
    if (lead === 60000) expect(await receive()).toEqual({ complete: true });
    else {
      await expect(receive()).rejects.toMatchObject({ code: "fiscal.return_clock_ahead" });
      expect(receiver.db.all<ReturnRow>(sql`select * from verifactu_records`)).toEqual([]);
      expect(receiver.db.all<ReturnRow>(sql`select * from sales`)).toEqual([]);
    }
  },
);

async function seedRefundActors(db: typeof suite.db) {
  await seedPerson(db, { id: "manager", displayName: "Refund manager" });
  await seedPerson(db, { id: "operator", displayName: "Refund cashier" });
}

it("selects a pending refund and preserves its completed outcome on return", async () => {
  const source = await original("Source", 1, copyBase);
  const device = await addDeviceToNode(suite.db, source);
  await seedRefundActors(suite.db);
  await suite.db.insert(tenders).values({
    id: "refunded-tender",
    saleId: source.saleId,
    method: "card",
    amount: 12345,
    settledAt: "2026-07-20T17:21:00.000Z",
  });
  const [refund] = await suite.db
    .insert(refunds)
    .values({
      id: "finished-refund",
      saleId: source.saleId,
      tenderId: "refunded-tender",
      submissionId: "refund-submission",
      fingerprint: "refund-fingerprint",
      appliedAmount: 12345,
      reason: "Service returned",
      authorizedBy: "manager",
      requestedBy: "operator",
      source: "device",
      deviceId: device.deviceId,
      nodeId: source.nodeId,
      method: "card",
      provider: "recorded-provider",
      providerPaymentRef: "recorded-charge",
      state: "pending",
      createdAt: "2026-07-20T17:21:01.000Z",
    })
    .returning();
  const inProgress = await withTransaction(suite.db, (tx) =>
    readReturnedOriginals(tx, source.nodeId),
  );
  expect(inProgress.refunds).toEqual(suite.db.all<ReturnRow>(sql`select * from refunds`));
  await suite.db
    .update(refunds)
    .set({ state: "completed", completedAt: "2026-07-20T17:21:02.000Z" })
    .where(eq(refunds.id, refund!.id));
  const returned = await withTransaction(suite.db, (tx) =>
    readReturnedOriginals(tx, source.nodeId),
  );
  const batch = makeReturnedBatches(returned).find((row) => row.tenders.length > 0)!;
  const stored = suite.db.all<ReturnRow>(sql`select * from refunds`);
  expect(batch.refunds).toEqual(stored);
  expect(batch.staff).toEqual(
    expect.arrayContaining([
      { id: "manager", displayName: "Refund manager" },
      { id: "operator", displayName: "Refund cashier" },
    ]),
  );
  expect(batch.devices.map((row) => row.id)).toContain(device.deviceId);
  const now = new Date("2026-07-20T17:22:00.000Z");
  for (let pass = 0; pass < 2; pass++) {
    expect(
      await withTransaction(receiver.db, (tx) =>
        receiveReturnedOriginals(tx, source.nodeId, batch, now),
      ),
    ).toEqual({ complete: true });
    expect(receiver.db.all<ReturnRow>(sql`select * from refunds`)).toEqual(stored);
  }
  const changed = structuredClone(batch);
  changed.refunds[0]!.reason = "Different refund";
  expect(
    await withTransaction(receiver.db, (tx) =>
      receiveReturnedOriginals(tx, source.nodeId, changed, now),
    ),
  ).toEqual({ complete: false });
  expect(receiver.db.all<ReturnRow>(sql`select * from refunds`)).toEqual(stored);
  changed.refunds[0]!.id = "same-submission-another-id";
  changed.refunds[0]!.reason = returned.refunds[0]!.reason!;
  expect(
    await withTransaction(receiver.db, (tx) =>
      receiveReturnedOriginals(tx, source.nodeId, changed, now),
    ),
  ).toEqual({ complete: false });
  expect(receiver.db.all<ReturnRow>(sql`select * from refunds`)).toEqual(stored);
  changed.refunds[0]!.state = "failed";
  await expect(
    withTransaction(receiver.db, (tx) => receiveReturnedOriginals(tx, source.nodeId, changed, now)),
  ).rejects.toMatchObject({ code: "fiscal.return_invalid" });
});

it.each([
  { applied: 7345, tip: 145 },
  { applied: 7346, tip: 145 },
  { applied: 7345, tip: 146 },
])(
  "stores both boxes' refunds even at or above the payment ($applied plus $tip)",
  async ({ applied, tip }) => {
    const sourceNode = await seedNode(suite.db, "Source");
    const currentNode = await seedNode(suite.db, "Receiver");
    await copyBase();
    const [sale] = await suite.db
      .insert(sales)
      .values({
        source: "device",
        deviceId: sourceNode.deviceId,
        nodeId: sourceNode.nodeId,
        seriesId: sourceNode.seriesId,
        invoiceNumber: 1,
        issuedAt: "2026-07-20T17:20:30.000Z",
        issuedOffsetMinutes: 120,
        total: 12345,
        vatBreakdown: [{ rate: "21.00", base: "102.02", tax: "21.43" }],
        locale: "es",
        invoiceLocales: ["es"],
        fiscalBackend: "verifactu",
        fiscalState: "recorded",
      })
      .returning();
    const source = { ...sourceNode, saleId: sale!.id };
    const [identity] = suite.db.all<{ nif: string; numero_instalacion: string }>(
      sql`select nif, numero_instalacion from verifactu_identities where id = ${source.sifId}`,
    );
    const pending = altaFor(source, saleId(sale!.id), 1, 1);
    pending.input.IDEmisorFactura = identity!.nif;
    pending.input.SistemaInformatico.NumeroInstalacion = identity!.numero_instalacion;
    pending.input.NumSerieFactura = "Source/1";
    await withTransaction(suite.db, (tx) => appendToChain(tx, source.nodeId, pending));
    await suite.db.insert(tenders).values({
      id: "shared-payment",
      saleId: source.saleId,
      method: "cash",
      amount: 12690,
      tipAmount: 345,
      settledAt: "2026-07-20T17:21:00.000Z",
    });
    await suite.db
      .insert(saleSettlements)
      .values({ saleId: source.saleId, settledAt: "2026-07-20T17:21:00.000Z" });
    const refund = {
      id: "source-refund",
      saleId: source.saleId,
      tenderId: "shared-payment",
      submissionId: "source-submission",
      fingerprint: "source-fingerprint",
      appliedAmount: applied,
      tipAmount: tip,
      reason: "Service returned",
      authorizedBy: "manager",
      requestedBy: "operator",
      source: "device" as const,
      deviceId: source.deviceId,
      nodeId: source.nodeId,
      method: "cash" as const,
      state: "completed" as const,
      createdAt: "2026-07-20T17:21:01.000Z",
      completedAt: "2026-07-20T17:21:02.000Z",
    };
    await seedRefundActors(suite.db);
    await suite.db.insert(refunds).values(refund);
    const returned = await withTransaction(suite.db, (tx) =>
      readReturnedOriginals(tx, source.nodeId),
    );
    const now = new Date("2026-07-20T17:22:00.000Z");
    await withTransaction(receiver.db, (tx) =>
      receiveReturnedOriginals(tx, source.nodeId, { ...returned, refunds: [] }, now),
    );
    await seedRefundActors(receiver.db);
    await receiver.db.insert(refunds).values({
      ...refund,
      id: "receiver-refund",
      submissionId: "receiver-submission",
      appliedAmount: 5000,
      tipAmount: 200,
      deviceId: currentNode.deviceId,
      nodeId: currentNode.nodeId,
    });
    expect(
      await withTransaction(receiver.db, (tx) =>
        receiveReturnedOriginals(tx, source.nodeId, returned, now),
      ),
    ).toEqual({ complete: true });
    expect(receiver.db.all(sql`select id from refunds order by id`)).toEqual([
      { id: "receiver-refund" },
      { id: "source-refund" },
    ]);
  },
);

it.each([null, [], {}, { extra: [] }, { records: [false] }])(
  "refuses a malformed return batch %j before using its rows",
  (raw) => {
    expect(() => readReturnedBatch(raw as CanonicalValue)).toThrowError(
      expect.objectContaining({
        code: "fiscal.return_invalid",
        params: { reason: "malformed batch" },
      }),
    );
  },
);

it.each(["open", "placed", "settled", "abandoned", "paid", null])(
  "takes a batch whose bill was %s on the old box only when a bill can be so",
  async (status) => {
    const source = await original("Source", 1, copyBase);
    const returned = await withTransaction(suite.db, (tx) =>
      readReturnedOriginals(tx, source.nodeId),
    );
    returned.orders = [{ id: "bill", status }];
    const received = withTransaction(receiver.db, (tx) =>
      receiveReturnedOriginals(tx, source.nodeId, returned, new Date("2026-07-20T17:22:00.000Z")),
    );
    if (status !== null && status !== "paid")
      return expect(await received).toEqual({ complete: true });
    await expect(received).rejects.toMatchObject({ code: "fiscal.return_invalid" });
    expect(receiver.db.all(sql`select id from verifactu_records`)).toEqual([]);
  },
);

it("batches pending refund recovery anchors and preserves receiver progress on replay", async () => {
  const source = await original("Source", 1, copyBase);
  const order = await seedWorkingOrder(suite.db, {
    nodeId: source.nodeId,
    status: "settled",
    settledAt: "2026-07-20T17:21:30.000Z",
    kitchenTicketed: true,
  });
  await suite.db.insert(tenders).values({
    id: "pending-tender",
    saleId: source.saleId,
    method: "card",
    amount: 100,
    tipAmount: 100,
    settledAt: "2026-07-20T17:21:00.000Z",
  });
  await suite.db.execute(sql`insert into payments
    (id, working_order_id, source, device_id, node_id, sale_id, provider, payment_ref,
      amount, state, settled_at, created_at, updated_at)
    values ('capture', ${order.id}, 'device', ${source.deviceId}, ${source.nodeId}, ${source.saleId},
      'recorded-provider', 'recorded-charge', 100, 'captured',
      '2026-07-20T17:21:00.000Z', '2026-07-20T17:21:00.000Z', '2026-07-20T17:21:00.000Z')`);
  await seedRefundActors(suite.db);
  await suite.db.insert(refunds).values({
    id: "pending-refund",
    saleId: source.saleId,
    tenderId: "pending-tender",
    submissionId: "pending-submission",
    fingerprint: "pending-fingerprint",
    appliedAmount: 0,
    tipAmount: 40,
    reason: "Goodwill",
    authorizedBy: "manager",
    requestedBy: "operator",
    source: "device",
    deviceId: source.deviceId,
    nodeId: source.nodeId,
    method: "card",
    provider: "recorded-provider",
    providerPaymentRef: "recorded-charge",
    state: "pending",
    createdAt: "2026-07-20T17:21:01.000Z",
  });
  const returned = await withTransaction(suite.db, (tx) =>
    readReturnedOriginals(tx, source.nodeId),
  );
  const [batch] = makeReturnedBatches(returned);
  expect(batch!.captures.map((row) => row.id)).toEqual(["capture"]);
  expect(batch!.orders.map((row) => row.id)).toEqual([order.id]);
  expect(batch!.devices.map((row) => row.id)).toContain(source.deviceId);
  const now = new Date("2026-07-20T17:22:00.000Z");
  const receive = (payload = batch!) =>
    withTransaction(receiver.db, (tx) => receiveReturnedOriginals(tx, source.nodeId, payload, now));
  const invalidOrder = structuredClone(batch!);
  invalidOrder.orders[0]!.status = "held";
  await expect(receive(invalidOrder)).rejects.toMatchObject({ code: "fiscal.return_invalid" });
  expect(await receive()).toEqual({ complete: true });
  expect(receiver.db.all<ReturnRow>(sql`select * from payments`)).toEqual(batch!.captures);
  expect(batch!.orders[0]!.kitchen_ticketed).toBe(1);
  expect(receiver.db.all<ReturnRow>(sql`select * from working_orders`)).toEqual([
    { ...batch!.orders[0], kitchen_ticketed: 0 },
  ]);
  const conflicting = structuredClone(batch!);
  conflicting.refunds[0]!.id = "another-refund";
  conflicting.refunds[0]!.submission_id = "another-submission";
  await expect(receive(conflicting)).rejects.toThrow(
    "UNIQUE constraint failed: refunds.provider, refunds.provider_payment_ref",
  );
  await receiver.db.execute(sql`update refunds set state = 'completed',
    completed_at = '2026-07-20T17:22:00.000Z' where id = 'pending-refund'`);
  await receiver.db.execute(sql`update payments set state = 'refunded',
    updated_at = '2026-07-20T17:22:00.000Z' where id = 'capture'`);
  expect(await receive()).toEqual({ complete: true });
  expect(receiver.db.all<{ state: string }>(sql`select state from refunds`)).toEqual([
    { state: "completed" },
  ]);
  expect(receiver.db.all<{ state: string }>(sql`select state from payments`)).toEqual([
    { state: "refunded" },
  ]);
});

/** A charge of 1.00 both boxes hold, with a refund of it waiting on the box that returns, which
 * finished the charge after the copy. `online` is a guest's own checkout page. */
async function finishedAfterTheCopy(online = false) {
  const source = await original("Source", 1, copyBase);
  const at = "2026-07-20T17:21:00.000Z";
  const settled = { nodeId: source.nodeId, status: "settled" as const, settledAt: at };
  const order = await seedWorkingOrder(suite.db, settled);
  await seedRefundActors(suite.db);
  const card = { saleId: source.saleId, method: "card" as const };
  await suite.db.insert(tenders).values({ ...card, id: "tender", amount: 100, settledAt: at });
  await suite.db.execute(sql`insert into payments (id, working_order_id, source, device_id, node_id,
      sale_id, provider, payment_ref, external_ref, amount, requested_amount, state, settled_at,
      card_auth_code, created_at, updated_at, checkout_id)
    values ('capture', ${order.id}, ${online ? "customer" : "device"},
      ${online ? null : source.deviceId}, ${source.nodeId},
      ${source.saleId}, 'recorded', 'attempt', 'charge', 100, 90, 'captured', ${at},
      '012345', ${at}, ${at}, ${online ? "checkout" : null})`);
  await suite.db.insert(refunds).values({
    ...card,
    id: "refund",
    tenderId: "tender",
    submissionId: "submission",
    fingerprint: "fingerprint",
    appliedAmount: 40,
    reason: "Goodwill",
    authorizedBy: "manager",
    requestedBy: "operator",
    source: "device",
    deviceId: source.deviceId,
    nodeId: source.nodeId,
    provider: "recorded",
    providerPaymentRef: "attempt",
    state: "pending",
    createdAt: at,
  });
  const returned = await withTransaction(suite.db, (tx) =>
    readReturnedOriginals(tx, source.nodeId),
  );
  const other = await seedWorkingOrder(receiver.db, { id: "other", ...settled });
  await seedWorkingOrder(receiver.db, { id: order.id, ...settled });
  const held = { ...returned.captures[0]!, sale_id: null, settled_at: null, card_auth_code: null };
  /** What this box holds of the charge, and what it answers to the other box's records. */
  const receive = async (own: ReturnRow, ...others: ReturnRow[]) => {
    const row: ReturnRow = { ...held, ...own };
    for (const payment of [row, ...others.map((another) => ({ ...held, ...another }))])
      await receiver.db.execute(sql`insert into payments
        (${sql.raw(Object.keys(payment).join(", "))}) values (${sql.join(
          Object.values(payment).map((value) => sql`${value}`),
          sql`, `,
        )})`);
    const { complete } = await withTransaction(receiver.db, (tx) =>
      receiveReturnedOriginals(tx, source.nodeId, returned, new Date("2026-07-20T17:22:00.000Z")),
    );
    const [after] = receiver.db.all<ReturnRow>(sql`select * from payments where id = 'capture'`);
    return { complete, before: row, after: after! };
  };
  return { receive, capture: returned.captures[0]!, other: other.id, recordId: source.recordId };
}

const underWay = { state: "attempting", amount: 90, requested_amount: null };

it.each<[string, ReturnRow, ReturnRow?]>([
  ["never stamped", { external_ref: null }],
  ["waiting under the reader's own number", { external_ref: "poll-key" }],
  [
    "waiting for its page to be paid, which the guest stopped",
    { external_ref: null, state: "initiated" },
    { cancel_requested_at: "2026-07-20T17:20:30.000Z" },
  ],
])("finishes a charge still under way here as the other box did, %s", async (_, own, stop = {}) => {
  const { receive, capture } = await finishedAfterTheCopy(own.state === "initiated");
  const { complete, after } = await receive({ ...underWay, ...own, ...stop });
  expect(complete).toBe(true);
  expect(after).toEqual({ ...capture, sale_id: null, ...stop });
});

it("finishes a charge the other box's manager settled, whom this box does not know", async () => {
  const { receive, capture, recordId } = await finishedAfterTheCopy();
  Object.assign(capture, {
    resolution_outcome: "captured",
    resolution_cancelled_at_provider: 0,
    resolved_by: "hired-after-the-copy",
    resolved_at: "2026-07-20T17:21:30.000Z",
  });
  const { complete, after } = await receive({ ...underWay, external_ref: null });
  expect(complete).toBe(true);
  expect(after).toEqual({ ...capture, sale_id: null, resolved_by: null });
  expect(receiver.db.all(sql`select id from verifactu_records`)).toEqual([{ id: recordId }]);
});

it("stores the other box's records where another payment here holds its charge's number", async () => {
  const { receive, recordId } = await finishedAfterTheCopy();
  const { complete, before, after } = await receive(
    { ...underWay, external_ref: null },
    { id: "another", payment_ref: "another-attempt" },
  );
  expect(complete).toBe(false);
  expect(after).toEqual(before);
  expect(receiver.db.all(sql`select id from verifactu_records`)).toEqual([{ id: recordId }]);
  expect(receiver.db.all(sql`select id, state from refunds`)).toEqual([
    { id: "refund", state: "pending" },
  ]);
});

it("keeps what this box heard itself of a charge the other box finished too", async () => {
  const { receive } = await finishedAfterTheCopy();
  const heard = { settled_at: "2026-07-20T17:21:45.000Z", card_auth_code: "12345" };
  const { complete, before, after } = await receive(heard);
  expect(complete).toBe(true);
  expect(after).toEqual(before);
});

it.each([
  ["another amount, under way", { ...underWay, amount: 80 }],
  ["another bill, under way", { ...underWay, working_order_id: "other" }],
  ["another amount", { amount: 110 }],
  ["another number at the company", { external_ref: "another-charge" }],
  ["another bill", { working_order_id: "other" }],
  ["a charge that failed here", { state: "failed" }],
])("keeps the return unfinished, and the charge here as it was: %s", async (_, own) => {
  const { receive } = await finishedAfterTheCopy();
  const { complete, before, after } = await receive(own);
  expect(complete).toBe(false);
  expect(after).toEqual(before);
});

const cleared = (...columns: string[]) =>
  Object.fromEntries(columns.map((column) => [column, null]));

it.each(
  [
    { kind: "merged", holds: [], changed: cleared("merged_into_bill_id") },
    { kind: "merged", holds: ["merged_into_bill_id"], changed: {} },
    { kind: "table", holds: [], changed: cleared("party_id", "bill_number") },
    { kind: "table", holds: ["party_id"], changed: {} },
    {
      kind: "table",
      holds: ["party_id"],
      taken: "bill_number",
      changed: cleared("party_id", "bill_number"),
    },
    {
      kind: "reopened",
      holds: [],
      changed: cleared("party_id", "bill_number", "reopened_from"),
    },
    { kind: "reopened", holds: ["party_id", "reopened_from"], changed: cleared("reopened_from") },
    { kind: "pay-for-items", holds: [], changed: cleared("items_paid_from") },
    { kind: "pay-for-items", holds: ["items_paid_from"], changed: {} },
    { kind: "delivery", holds: [], changed: cleared("delivery_table_id") },
    { kind: "delivery", holds: ["delivery_table_id"], changed: {} },
    { kind: "edited", holds: [], changed: cleared("editor_id") },
    { kind: "edited", holds: ["editor_id"], changed: {} },
    {
      kind: "service",
      holds: ["department_id"],
      changed: cleared("zone_id", "department_id", "service_mode"),
    },
    {
      kind: "service",
      holds: ["zone_id"],
      changed: cleared("zone_id", "department_id", "service_mode"),
    },
    { kind: "service", holds: ["department_id", "zone_id"], changed: {} },
    { kind: "counter", holds: [], taken: "order_number", changed: { order_number: 51 } },
  ].map((anchor) => ({ taken: "none", ...anchor })),
)(
  "returns a pending card refund of a $kind bill, the receiver holding $holds, number taken: $taken",
  async ({ kind, holds, taken, changed }) => {
    const source = await original("Source", 1, copyBase);
    await seedRefundActors(suite.db);
    const settledAt = "2026-07-20T17:21:00.000Z";
    const settled = {
      nodeId: source.nodeId,
      status: "settled" as const,
      settledAt,
      orderNumber: 7,
    };
    const party = async () =>
      (await suite.db.insert(parties).values({ openedBy: "manager" }).returning())[0]!.id;
    let order: { id: string };
    if (kind === "counter") order = await seedWorkingOrder(suite.db, settled);
    else if (kind === "merged") {
      const target = await seedWorkingOrder(suite.db, { nodeId: source.nodeId });
      order = await seedWorkingOrder(suite.db, { ...settled, mergedIntoBillId: target.id });
    } else if (kind === "table")
      order = await seedWorkingOrder(suite.db, {
        ...settled,
        partyId: await party(),
        billNumber: 1,
      });
    else if (kind === "delivery") {
      const zone = await seedZone(suite.db, { name: "Terrace" });
      const [table] = await suite.db
        .insert(diningTables)
        .values({ label: "Table 4", zoneId: zone.id })
        .returning();
      order = await seedWorkingOrder(suite.db, {
        ...settled,
        deliveryTableId: table!.id,
      });
    } else if (kind === "edited") {
      await seedPerson(suite.db, { id: "editor", displayName: "Bill editor" });
      order = await seedWorkingOrder(suite.db, { ...settled, editorId: "editor" });
    } else if (kind === "service") {
      const zone = await seedZone(suite.db, { name: "Terrace" });
      order = await seedWorkingOrder(suite.db, {
        ...settled,
        zoneId: zone.id,
        departmentId: zone.departmentId,
        serviceMode: "table_tab",
      });
    } else if (kind === "pay-for-items") {
      const earlier = await seedWorkingOrder(suite.db, { nodeId: source.nodeId, status: "placed" });
      order = await seedWorkingOrder(suite.db, { ...settled, itemsPaidFrom: earlier.id });
    } else {
      const partyId = await party();
      const earlier = await seedWorkingOrder(suite.db, {
        nodeId: source.nodeId,
        status: "placed",
        partyId,
        billNumber: 1,
      });
      order = await seedWorkingOrder(suite.db, {
        nodeId: source.nodeId,
        orderNumber: 7,
        partyId,
        billNumber: 2,
      });
      await suite.db.execute(
        sql`update working_orders set reopened_from = ${earlier.id} where id = ${order.id}`,
      );
      await suite.db.execute(sql`update working_orders set status = 'settled',
        settled_at = ${settledAt} where id = ${order.id}`);
    }
    await suite.db.insert(tenders).values({
      id: "pending-tender",
      saleId: source.saleId,
      method: "card",
      amount: 100,
      settledAt,
    });
    await suite.db.execute(sql`insert into payments
    (id, working_order_id, source, device_id, node_id, sale_id, provider, payment_ref,
      amount, state, settled_at, created_at, updated_at)
    values ('capture', ${order.id}, 'device', ${source.deviceId}, ${source.nodeId}, ${source.saleId},
      'recorded-provider', 'recorded-charge', 100, 'captured', ${settledAt}, ${settledAt}, ${settledAt})`);
    await suite.db.insert(refunds).values({
      id: "pending-refund",
      saleId: source.saleId,
      tenderId: "pending-tender",
      submissionId: "pending-submission",
      fingerprint: "pending-fingerprint",
      appliedAmount: 100,
      reason: "Goodwill",
      authorizedBy: "manager",
      requestedBy: "operator",
      source: "device",
      deviceId: source.deviceId,
      nodeId: source.nodeId,
      method: "card",
      provider: "recorded-provider",
      providerPaymentRef: "recorded-charge",
      state: "pending",
      createdAt: "2026-07-20T17:21:01.000Z",
    });
    const returned = await withTransaction(suite.db, (tx) =>
      readReturnedOriginals(tx, source.nodeId),
    );
    const [stored] = suite.db.all<ReturnRow>(
      sql`select * from working_orders where id = ${order.id}`,
    );
    for (const column of [...holds, ...Object.keys(changed)])
      expect(stored![column]).not.toBeNull();
    const hold: Record<string, (id: string) => Promise<unknown>> = {
      merged_into_bill_id: (id) =>
        seedWorkingOrder(receiver.db, { id, nodeId: source.nodeId, status: "placed" }),
      party_id: (id) => receiver.db.insert(parties).values({ id, openedBy: "manager" }),
      reopened_from: (id) =>
        seedWorkingOrder(receiver.db, { id, nodeId: source.nodeId, status: "placed" }),
      items_paid_from: (id) =>
        seedWorkingOrder(receiver.db, { id, nodeId: source.nodeId, status: "placed" }),
      editor_id: (id) => seedPerson(receiver.db, { id, displayName: "Bill editor" }),
      department_id: (id) =>
        receiver.db.insert(departments).values({ id, name: "Terrace", tradingName: "Terrace" }),
      zone_id: (id) => seedZone(receiver.db, { id, name: "Terrace" }),
      delivery_table_id: async (id) => {
        const zone = await seedZone(receiver.db, { name: "Hall" });
        await receiver.db.insert(diningTables).values({ id, label: "Table 4", zoneId: zone.id });
      },
    };
    if (holds.length > 0 || taken !== "none") await seedRefundActors(receiver.db);
    for (const column of holds) await hold[column]!(String(stored![column]));
    if (taken === "order_number")
      for (const orderNumber of [7, 50])
        await seedWorkingOrder(receiver.db, { nodeId: source.nodeId, orderNumber });
    if (taken === "bill_number")
      await seedWorkingOrder(receiver.db, {
        nodeId: source.nodeId,
        partyId: String(stored!.party_id),
        billNumber: Number(stored!.bill_number),
      });
    expect(
      await withTransaction(receiver.db, (tx) =>
        receiveReturnedOriginals(tx, source.nodeId, returned, new Date("2026-07-20T17:22:00.000Z")),
      ),
    ).toEqual({ complete: true });
    expect(receiver.db.all<ReturnRow>(sql`select * from payments`)).toEqual(
      suite.db.all<ReturnRow>(sql`select * from payments`),
    );
    expect(receiver.db.all<ReturnRow>(sql`select * from refunds`)).toEqual(
      suite.db.all<ReturnRow>(sql`select * from refunds`),
    );
    expect(
      receiver.db.all<ReturnRow>(sql`select * from working_orders where id = ${order.id}`),
    ).toEqual([{ ...stored, ...changed }]);
  },
);

const returnedAt = new Date("2026-07-20T17:22:00.000Z");

async function boxesWithAnEarlierOne() {
  const main = await seedNode(suite.db, "Main");
  const sender = await seedNode(suite.db, "Sender");
  const earlier = await seedNode(suite.db, "Earlier");
  const other = await seedNode(suite.db, "Other");
  await copyBase();
  return { main, sender, earlier, other };
}

function receiveOthers(source: string, returned: ReturnedOriginals, destinationNodeId: string) {
  return withTransaction(receiver.db, (tx) =>
    receiveReturnedOriginals(tx, source, returned, returnedAt, { others: { destinationNodeId } }),
  );
}

function readTail(node: SeededNode, after: number) {
  return withTransaction(suite.db, (tx) =>
    readReturnedOriginals(tx, [{ nodeId: node.nodeId, sifId: node.sifId, after }]),
  );
}

async function receiveOwn(node: SeededNode) {
  const own = await withTransaction(suite.db, (tx) => readReturnedOriginals(tx, node.nodeId));
  await receiveOwnBatch(node, own);
}

function receiveOwnBatch(node: SeededNode, batch: ReturnedOriginals) {
  return withTransaction(receiver.db, (tx) =>
    receiveReturnedOriginals(tx, node.nodeId, batch, returnedAt),
  );
}

function heldRecordIds() {
  return receiver.db
    .all<{ id: string }>(sql`select id from verifactu_records order by node_id, secuencia`)
    .map((row) => row.id);
}

it("takes an earlier box's tail that extends the receiver's prefix, with a pending submission for the receiver's outbox", async () => {
  const { main, sender, earlier } = await boxesWithAnEarlierOne();
  const first = await appendOriginal(earlier, "Earlier", 1);
  await receiveOwn(earlier);
  const second = await appendOriginal(earlier, "Earlier", 2);

  expect(await receiveOthers(sender.nodeId, await readTail(earlier, 1), main.nodeId)).toEqual({
    complete: true,
  });
  expect(heldRecordIds()).toEqual([first.recordId, second.recordId]);
  expect(
    receiver.db.all(sql`select estado, proximo_intento_en from verifactu_submissions
      where registro_id = ${second.recordId}`),
  ).toEqual([{ estado: "pendiente", proximo_intento_en: returnedAt.toISOString() }]);
});

it("takes a whole earlier chain when the receiver holds its identity", async () => {
  const { main, sender, earlier } = await boxesWithAnEarlierOne();
  const first = await appendOriginal(earlier, "Earlier", 1);
  const second = await appendOriginal(earlier, "Earlier", 2);

  expect(await receiveOthers(sender.nodeId, await readTail(earlier, 0), main.nodeId)).toEqual({
    complete: true,
  });
  expect(heldRecordIds()).toEqual([first.recordId, second.recordId]);
  expect(await withTransaction(receiver.db, (tx) => readChainHead(tx, earlier.nodeId))).toEqual(
    expect.objectContaining({ secuencia: 2, ultimoRegistroId: second.recordId }),
  );
});

it("refuses the sender's own record sent as another box's", async () => {
  const { main, sender } = await boxesWithAnEarlierOne();
  await appendOriginal(sender, "Sender", 1);

  await expect(
    receiveOthers(sender.nodeId, await readTail(sender, 0), main.nodeId),
  ).rejects.toMatchObject({
    code: "fiscal.return_invalid",
    params: { reason: "another box's record metadata" },
  });
  expect(heldRecordIds()).toEqual([]);
});

it("refuses a record of the receiver's own box", async () => {
  const { main, sender } = await boxesWithAnEarlierOne();
  await appendOriginal(main, "Main", 1);

  await expect(
    receiveOthers(sender.nodeId, await readTail(main, 0), main.nodeId),
  ).rejects.toMatchObject({
    code: "fiscal.return_invalid",
    params: { reason: "another box's record metadata" },
  });
  expect(heldRecordIds()).toEqual([]);
});

it("refuses a record whose identity belongs to another box", async () => {
  const { main, sender, earlier } = await boxesWithAnEarlierOne();
  await appendOriginal(earlier, "Earlier", 1);
  const returned = await readTail(earlier, 0);
  returned.records[0]!.sif_id = sender.sifId;

  await expect(receiveOthers(sender.nodeId, returned, main.nodeId)).rejects.toMatchObject({
    code: "fiscal.return_invalid",
    params: { reason: "another box's record metadata" },
  });
  expect(heldRecordIds()).toEqual([]);
});

it("refuses a changed tail on the chain check", async () => {
  const { main, sender, earlier } = await boxesWithAnEarlierOne();
  const first = await appendOriginal(earlier, "Earlier", 1);
  await receiveOwn(earlier);
  await appendOriginal(earlier, "Earlier", 2);
  const tail = await readTail(earlier, 1);
  tail.records[0]!.importe_total = "123.46";

  await expect(receiveOthers(sender.nodeId, tail, main.nodeId)).rejects.toMatchObject({
    code: "fiscal.return_invalid",
    params: { reason: "chain verification failed" },
  });
  expect(heldRecordIds()).toEqual([first.recordId]);
});

it("keeps the earlier box's accepted delivery state rather than queueing it again", async () => {
  const { main, sender, earlier } = await boxesWithAnEarlierOne();
  const first = await appendOriginal(earlier, "Earlier", 1);
  await suite.db.execute(sql`insert into verifactu_submissions
    (registro_id, estado, proximo_intento_en, csv, confirmado_en)
    values (${first.recordId}, 'aceptado', '2026-07-20T17:21:00.000Z',
      'earlier-csv', '2026-07-20T17:21:00.000Z')`);

  expect(await receiveOthers(sender.nodeId, await readTail(earlier, 0), main.nodeId)).toEqual({
    complete: true,
  });
  expect(receiver.db.all(sql`select registro_id, estado, csv from verifactu_submissions`)).toEqual([
    { registro_id: first.recordId, estado: "aceptado", csv: "earlier-csv" },
  ]);
});

it.each([
  ["arriving with it", false, null],
  ["held here before", true, null],
  ["held here before and decided here", true, "decided-here"],
] as const)(
  "a refusal the old box sent again, %s, has its case closed, and another refusal stays open",
  async (_, heldBefore, decidedKey) => {
    const { earlier } = await boxesWithAnEarlierOne();
    const refused = await appendOriginal(earlier, "Earlier", 1);
    const undecided = await appendOriginal(earlier, "Earlier", 2);
    await suite.db.execute(sql`insert into verifactu_submissions
      (registro_id, estado, codigo_error, proximo_intento_en)
      select id, 'rechazado', '1179', ${returnedAt.toISOString()} from verifactu_records`);
    if (heldBefore) await receiveOwn(earlier);
    await withTransaction(receiver.db, async (tx) => {
      if (!heldBefore) return;
      const params = { registroId: refused.recordId, codigo: 1179, mensaje: null };
      await recordIncident(tx, {
        origin: jobOrigin("fiscal_filing"),
        severity: "error",
        detectedAt: returnedAt,
        error: new AppError("fiscal.registro_rechazado", params),
      });
      if (decidedKey !== null)
        await recordCaseEvent(tx, {
          caseRegistroId: refused.recordId,
          actionKey: decidedKey,
          kind: "resolved",
          personId: await seedResolutionAuthor(tx),
          action: "Decided here",
          now: returnedAt,
        });
    });
    const again = altaFor(earlier, refused.saleId, 1, 3);
    again.input.IDEmisorFactura = refused.issuerTaxId;
    again.input.SistemaInformatico.NumeroInstalacion = refused.installation;
    again.input.NumSerieFactura = "Earlier/1";
    again.input.Subsanacion = "S";
    await withTransaction(suite.db, (tx) =>
      appendToChain(tx, earlier.nodeId, { ...again, correctsRegistroId: refused.recordId }),
    );

    await receiveOwn(earlier);

    const { cases, alerts } = await withTransaction(receiver.db, async (tx) => ({
      cases: await listFilingCases(tx),
      alerts: await fiscalSubmissionSource.read({ tx, now: returnedAt }),
    }));
    expect(cases.map((row) => [row.registroId, row.status, row.events[0]?.actionKey])).toEqual([
      [refused.recordId, "resolved", decidedKey ?? `automatic:${refused.recordId}`],
      [undecided.recordId, "open", undefined],
    ]);
    expect(alerts.map((alert) => alert.params.count)).toEqual([1]);
    const unhandled = receiver.db.all(sql`select 1 from incidents where acknowledged_at is null`);
    expect(unhandled).toHaveLength(decidedKey === null ? 0 : 1);
  },
);

const replacing = (BaseRectificada: string, CuotaRectificada: string) => ({
  TipoFactura: "R5" as const,
  TipoRectificativa: "S" as const,
  ImporteRectificacion: { BaseRectificada, CuotaRectificada },
});
const nothing = replacing("0.00", "0.00");
const restating = { restatedTotal: 12345, restatedVatBreakdown: [] };

type Receipt = Awaited<ReturnType<typeof appendOriginal>>;
const appendFix = (receipt: Receipt, sale: Receipt["saleId"], number: number, input: object) => {
  const fix = altaFor(receipt, sale, number, number + 3);
  const { issuerTaxId: IDEmisorFactura, installation, recordId } = receipt;
  Object.assign(fix.input, { IDEmisorFactura, NumSerieFactura: `Earlier/${number}` }, input);
  fix.input.SistemaInformatico.NumeroInstalacion = installation;
  if (sale === receipt.saleId) fix.correctsRegistroId = recordId;
  return withTransaction(suite.db, (tx) => appendToChain(tx, receipt.nodeId, fix));
};
const answered = (db: typeof suite.db, estado: unknown, code: string, where = sql`true`) =>
  db.execute(sql`insert into verifactu_submissions
    (registro_id, estado, codigo_error, proximo_intento_en)
    select id, ${estado}, ${code}, ${returnedAt.toISOString()} from verifactu_records where ${where}`);
const fileOn = (db: typeof suite.db, aeat: ReturnType<typeof createFakeAeat>, at = returnedAt) => {
  const seat = { db, environment: "production" as const, skipRetryMs: DEFAULT_SKIP_RETRY_MS };
  return drain({ ...seat, resolveClient: async () => aeat.client() }, at);
};
const refuseHere = (...invoices: string[]) => {
  const aeat = createFakeAeat({ serverNow: returnedAt });
  for (const invoice of invoices) aeat.reject(`${invoice}|20-07-2026`, 1179, "");
  return fileOn(receiver.db, aeat);
};
const shown = async () => {
  const cases = await withTransaction(receiver.db, listFilingCases);
  const alerts = receiver.db.all<{ id: string }>(
    sql`select params ->> '$.registroId' as id from incidents where acknowledged_at is null`,
  );
  const status = Object.fromEntries(cases.map((row) => [row.registroId, row.status]));
  return { status, cause: cases[0]?.cause, alerts: alerts.map((alert) => alert.id) };
};

describe.each([false, true])("a record refused by the old box, or here: %s", (here) => {
  it.each([
    ["receipt", "sent again as a new record", "resolved", null, { Subsanacion: "S" }],
    ["receipt", "replaced", "resolved", { replacesOriginal: true }, nothing],
    ["receipt", "given another customer", "resolved", restating, nothing],
    ["receipt", "partly refunded", "open", {}, {}],
    ["receipt", "restated over what AEAT holds", "open", restating, replacing("102.02", "21.43")],
    ["receipt", "restated after standing at zero", "open", { ...restating, total: 12345 }, nothing],
    ["correction", "issued again", "resolved", { repeats: true }, {}],
    ["correction", "given another customer", "resolved", restating, nothing],
    ["correction", "of a replaced receipt", "open", { replacesOriginal: true }, nothing],
  ] as const)("a %s %s: its case is then %s", async (kind, _, status, columns, input) => {
    const { earlier } = await boxesWithAnEarlierOne();
    const receipt = await appendOriginal(earlier, "Earlier", 1);
    const corrects = { correctsSaleId: receipt.saleId };
    const restates = columns !== null && "restatedTotal" in columns;
    let target = receipt;
    if (kind === "correction") {
      const version = restates ? { ...restating, restatesSaleId: receipt.saleId } : {};
      const sale = await seedSale(suite.db, earlier, 2, { ...corrects, ...version });
      target = await appendOriginal(earlier, "Earlier", 2, sale);
    }
    const undecided = await appendOriginal(earlier, "Earlier", 3);
    if (here) await receiveOwn(earlier);
    const { repeats, ...own } = { repeats: false, ...columns };
    const restatesSaleId = restates ? target.saleId : null;
    const links = { ...corrects, restatesSaleId, repeatsSaleId: repeats ? target.saleId : null };
    let sale = receipt.saleId;
    if (columns !== null) sale = await seedSale(suite.db, earlier, 4, { ...links, ...own });
    const { id: remedyId } = await appendFix(receipt, sale, columns === null ? 1 : 4, input);
    // AEAT refused the remedy too, so its own case is left for a person.
    await answered(suite.db, "rechazado", "1179");
    await receiveOwn(earlier);
    const invoices = [1, 2, 3].map((number) => `${receipt.issuerTaxId}|Earlier/${number}`);
    if (here) await refuseHere(...invoices);
    const { status: cases, alerts } = await shown();
    const ids = [target.recordId, undecided.recordId, remedyId];
    expect(ids.map((id) => cases[id])).toEqual([status, "open", "open"]);
    expect(alerts).toEqual([]);
  });
});

it.each([
  ["refused and sent again", "fiscal.huella_divergente", "resolved"],
  ["cancelled", "fiscal.duplicado_anulado", "resolved"],
  ["refused, sent again and annulled by neither box", "fiscal.duplicado_anulado", "open"],
  ["accepted with an error", "fiscal.aceptado_con_errores", "resolved"],
])("the old box's receipt, %s, filed here too: %s, %s", async (how, cause, status) => {
  const { earlier } = await boxesWithAnEarlierOne();
  const receipt = await appendOriginal(earlier, "Earlier", 1);
  await receiveOwn(earlier);
  const refused = how.startsWith("refused");
  const again = { Subsanacion: "S", ...(refused && { RechazoPrevio: "X" }) };
  if (refused) await appendFix(receipt, receipt.saleId, 1, again);
  const { saleId: other } = await appendOriginal(earlier, "Earlier", 2);
  await cancelOn(suite.db, earlier, other, "Earlier/2");
  if (how === "cancelled") await cancelOn(suite.db, earlier, receipt.saleId, "Earlier/1");
  const sent = sql`iif(id = ${refused ? receipt.recordId : ""}, 'rechazado', 'pendiente')`;
  await answered(suite.db, sent, "1179");
  const aeat = createFakeAeat({ serverNow: returnedAt });
  await fileOn(suite.db, aeat);
  await fileOn(suite.db, aeat, new Date(returnedAt.getTime() + 60_000));
  const key = `${receipt.issuerTaxId}|Earlier/1|20-07-2026`;
  if (how.endsWith("neither box")) aeat.annul(key);
  if (how.endsWith("error")) aeat.setConsultaState(key, "AceptadoConErrores");
  if (how.endsWith("error")) await appendFix(receipt, receipt.saleId, 1, again);
  aeat.reject(key, 1179, "The correction");
  await receiveOwn(earlier);
  await fileOn(receiver.db, aeat);
  const found = await shown();
  expect(found).toMatchObject({ status: { [receipt.recordId]: status }, cause });
  expect(found.alerts.includes(receipt.recordId)).toBe(status === "open");
});

it.each(["rechazado 1179", "rechazado 3000", "aceptado_con_errores 1179"])(
  "a new customer on a full invoice made from a receipt puts right only what was plainly refused before it: %s",
  async (answer) => {
    const { main, earlier } = await boxesWithAnEarlierOne();
    const receipt = await appendOriginal(earlier, "Earlier", 1);
    const { invoiceId } = await reissue(receipt.saleId, earlier, 2);
    await cancelOn(suite.db, earlier, saleId(invoiceId), `${earlier.nodeId}/3`);
    const links = { correctsSaleId: saleId(invoiceId), ...restating };
    let restatesSaleId = saleId(invoiceId);
    for (const [number, input] of [nothing, replacing("102.02", "21.43")].entries()) {
      restatesSaleId = await seedSale(suite.db, earlier, 4 + number, { ...links, restatesSaleId });
      await appendFix(receipt, restatesSaleId, 4 + number, input);
    }
    await answered(suite.db, ...(answer.split(" ") as [string, string]));
    await receiveOwn(earlier);
    const cases = Object.values((await shown()).status);
    const before = answer === "rechazado 1179" ? "resolved" : "open";
    expect(cases).toEqual([before, before, before, "open", "open", "open"]);
    // This box's own later correction, first on its own chain.
    const later = await seedSale(receiver.db, main, 1, { ...links, restatesSaleId });
    const own = altaFor(main, later, 1, 1);
    const { id } = await withTransaction(receiver.db, (tx) => appendToChain(tx, main.nodeId, own));
    await answered(receiver.db, "pendiente", "", sql`id = ${id}`);
    await refuseHere(`${own.input.IDEmisorFactura}|A/1`);
    expect((await shown()).status[id]).toBe("open");
  },
);

it("a clash on one earlier chain leaves another chain's records accepted", async () => {
  const { main, sender, earlier, other } = await boxesWithAnEarlierOne();
  const a1 = await appendOriginal(earlier, "Earlier", 1);
  const x1 = await appendOriginal(other, "Other", 2);
  const a2 = await appendOriginal(earlier, "Earlier", 3);
  const clashing = await readTail(other, 0);
  clashing.records[0]!.id = "receiver-original";
  clashing.records[0]!.sale_id = "receiver-sale";
  clashing.sales[0]!.id = "receiver-sale";
  await withTransaction(receiver.db, (tx) =>
    receiveReturnedOriginals(tx, other.nodeId, clashing, returnedAt),
  );
  const both = await withTransaction(suite.db, (tx) =>
    readReturnedOriginals(tx, [
      { nodeId: earlier.nodeId, sifId: earlier.sifId, after: 0 },
      { nodeId: other.nodeId, sifId: other.sifId, after: 0 },
    ]),
  );
  const byId = (id: string) => both.records.find((row) => row.id === id)!;
  both.records = [byId(a1.recordId), byId(x1.recordId), byId(a2.recordId)];

  expect(await receiveOthers(sender.nodeId, both, main.nodeId)).toEqual({
    complete: false,
    refusal: "fiscal.return_record_clash",
  });
  expect(
    receiver.db
      .all<{ id: string }>(
        sql`select id from verifactu_records
        where node_id = ${earlier.nodeId} order by secuencia`,
      )
      .map((row) => row.id),
  ).toEqual([a1.recordId, a2.recordId]);
  expect(receiver.db.all(sql`select id from verifactu_records where id = ${x1.recordId}`)).toEqual(
    [],
  );
});

it("answers a record clash for the rest of an earlier chain whose clashing record a previous batch held back", async () => {
  const { main, sender, earlier, other } = await boxesWithAnEarlierOne();
  const a1 = await appendOriginal(earlier, "Earlier", 1);
  const a2 = await appendOriginal(earlier, "Earlier", 2);
  await appendOriginal(earlier, "Earlier", 3);
  // The receiver holds another box's record under the id of the earlier box's second record.
  await appendOriginal(other, "Other", 9);
  const clashing = await readTail(other, 0);
  clashing.records[0]!.id = a2.recordId;
  await withTransaction(receiver.db, (tx) =>
    receiveReturnedOriginals(tx, other.nodeId, clashing, returnedAt),
  );
  const x2 = await appendOriginal(other, "Other", 10);
  const first = await readTail(earlier, 0);
  first.records = first.records.filter((row) => Number(row.secuencia) <= 2);
  const second = await withTransaction(suite.db, (tx) =>
    readReturnedOriginals(tx, [
      { nodeId: earlier.nodeId, sifId: earlier.sifId, after: 2 },
      { nodeId: other.nodeId, sifId: other.sifId, after: 1 },
    ]),
  );

  expect(await receiveOthers(sender.nodeId, first, main.nodeId)).toEqual({
    complete: false,
    refusal: "fiscal.return_record_clash",
  });
  expect(await receiveOthers(sender.nodeId, second, main.nodeId)).toEqual({
    complete: false,
    refusal: "fiscal.return_record_clash",
  });
  expect(
    receiver.db
      .all<{ id: string }>(
        sql`select id from verifactu_records where node_id = ${earlier.nodeId} order by secuencia`,
      )
      .map((row) => row.id),
  ).toEqual([a1.recordId]);
  expect(
    receiver.db
      .all<{ id: string }>(
        sql`select id from verifactu_records where node_id = ${other.nodeId} order by secuencia`,
      )
      .map((row) => row.id),
  ).toEqual([a2.recordId, x2.recordId]);
});

it("counts an earlier box's batch complete when its records went in but a payment row differs", async () => {
  const { main, sender, earlier } = await boxesWithAnEarlierOne();
  const first = await appendOriginal(earlier, "Earlier", 1);
  await suite.db.insert(tenders).values({
    id: "earlier-payment",
    saleId: first.saleId,
    method: "cash",
    amount: 200,
    tipAmount: 200,
    settledAt: "2026-07-20T17:21:00.000Z",
  });
  const [sale] = await suite.db.select().from(sales).where(eq(sales.id, first.saleId));
  await receiver.db.insert(sales).values(sale!);
  await receiver.db.insert(tenders).values({
    id: "earlier-payment",
    saleId: first.saleId,
    method: "cash",
    amount: 300,
    tipAmount: 300,
    settledAt: "2026-07-20T17:21:30.000Z",
  });

  expect(await receiveOthers(sender.nodeId, await readTail(earlier, 0), main.nodeId)).toEqual({
    complete: true,
  });
  expect(heldRecordIds()).toEqual([first.recordId]);
  expect(receiver.db.all(sql`select id, amount from tenders`)).toEqual([
    { id: "earlier-payment", amount: 300 },
  ]);
});

it("counts an earlier box's batch complete when both hold its record and settle its sale differently", async () => {
  const { main, sender, earlier } = await boxesWithAnEarlierOne();
  const first = await appendOriginal(earlier, "Earlier", 1);
  await receiveOwn(earlier);
  for (const [db, label] of [
    [suite.db, "sender"],
    [receiver.db, "receiver"],
  ] as const)
    await db.insert(saleSettlements).values({
      id: `${label}-settlement`,
      saleId: first.saleId,
      settledAt: returnedAt.toISOString(),
    });

  expect(await receiveOthers(sender.nodeId, await readTail(earlier, 0), main.nodeId)).toEqual({
    complete: true,
  });
  expect(heldRecordIds()).toEqual([first.recordId]);
  expect(receiver.db.all(sql`select id from sale_settlements`)).toEqual([
    { id: "receiver-settlement" },
  ]);
});

it("counts an earlier box's batch complete when both hold its record and void its sale differently", async () => {
  const { main, sender, earlier } = await boxesWithAnEarlierOne();
  const first = await appendOriginal(earlier, "Earlier", 1);
  await receiveOwn(earlier);
  for (const [db, label] of [
    [suite.db, "sender"],
    [receiver.db, "receiver"],
  ] as const)
    await db.insert(saleVoids).values({
      id: `${label}-void`,
      saleId: first.saleId,
      reason: "Incorrect invoice",
      voidedAt: returnedAt.toISOString(),
    });

  expect(await receiveOthers(sender.nodeId, await readTail(earlier, 0), main.nodeId)).toEqual({
    complete: true,
  });
  expect(heldRecordIds()).toEqual([first.recordId]);
  expect(receiver.db.all(sql`select id from sale_voids`)).toEqual([{ id: "receiver-void" }]);
});

it.each(["sent back by that box", "passed on by another"])(
  "keeps both boxes' cancellations of one receipt, the old box's %s",
  async (how) => {
    const { main, sender, earlier } = await boxesWithAnEarlierOne();
    const receipt = await appendOriginal(earlier, "Earlier", 1);
    await receiveOwn(earlier);
    await recordTakeover(receiver.db, earlier.nodeId, main.nodeId);
    await withoutIdentityTriggers(receiver.db, (tx) =>
      openSuccessorInstallation(tx, earlier.nodeId, main.nodeId),
    );
    // The mark travels with the receipt, so these put the old box's cancellation in a later batch.
    for (let invoice = 2; invoice <= 23; invoice++) {
      const saleId = await seedSale(suite.db, earlier, invoice, { total: 12345 });
      await appendOriginal(earlier, "Earlier", invoice, saleId);
      const settledAt = returnedAt.toISOString();
      await suite.db.insert(tenders).values({ saleId, method: "cash", amount: 12345, settledAt });
      await suite.db.insert(saleSettlements).values({ saleId, settledAt });
    }
    await cancelOn(suite.db, earlier, receipt.saleId, "Earlier/1");
    await cancelOn(receiver.db, main, receipt.saleId, "Earlier/1");
    await suite.db.execute(sql`insert into verifactu_submissions
      (registro_id, estado, proximo_intento_en)
      select id, 'pendiente', ${returnedAt.toISOString()} from verifactu_records`);
    const batches = makeReturnedBatches(await readTail(earlier, 0));
    expect(batches.map((batch) => batch.voids.length)).toEqual([1, 0]);
    expect(batches[1]!.records.at(-1)!.tipo_registro).toBe("anulacion");

    const send = (batch: ReturnedOriginals) =>
      how === "sent back by that box"
        ? receiveOwnBatch(earlier, batch)
        : receiveOthers(sender.nodeId, batch, main.nodeId);
    const answers = [];
    for (const batch of [...batches, ...batches]) answers.push(await send(batch));
    expect(answers).toEqual(answers.map(() => ({ complete: true })));
    const cancelled = sql`select node_id as id from verifactu_records
      where tipo_registro = 'anulacion' order by node_id = ${main.nodeId}`;
    const both = [{ id: earlier.nodeId }, { id: main.nodeId }];
    expect(receiver.db.all(cancelled)).toEqual(both);
    expect(receiver.db.all(sql`select reason from sale_voids`)).toEqual([{ reason: main.nodeId }]);

    const again = structuredClone(batches[1]!);
    again.records = [{ ...again.records.at(-1)!, id: "second-cancellation", secuencia: 25 }];
    expect(await send(again)).toMatchObject({ refusal: "fiscal.return_record_clash" });
    expect(receiver.db.all(cancelled)).toEqual(both);
  },
);

/**
 * Two earlier boxes, the first to open its installation having corrected the other's last record,
 * so that the order the installations opened puts the correction first.
 */
async function correctionOfAnEarlierBox(records = 1) {
  const main = await seedNode(suite.db, "Main");
  const sender = await seedNode(suite.db, "Sender");
  const corrector = await seedNode(suite.db, "One");
  const corrected = await seedNode(suite.db, "Two");
  await withoutIdentityTriggers(suite.db, async (tx) => {
    await tx.execute(sql`update verifactu_identities set numero_instalacion = 'corrector',
      nif = (select nif from verifactu_identities where id = ${corrected.sifId})
      where id = ${corrector.sifId}`);
  });
  await copyBase();
  const targets = [];
  for (let invoice = 1; invoice <= records; invoice++)
    targets.push(await appendOriginal(corrected, "Corrected", invoice));
  const target = targets.at(-1)!;
  await recordTakeover(suite.db, corrected.nodeId, corrector.nodeId);
  const [identity] = suite.db.all<{ numero_instalacion: string }>(
    sql`select numero_instalacion from verifactu_identities where id = ${corrector.sifId}`,
  );
  const pending = altaFor(corrector, target.saleId, records, records + 1);
  pending.input.IDEmisorFactura = target.issuerTaxId;
  pending.input.SistemaInformatico.NumeroInstalacion = identity!.numero_instalacion;
  pending.input.NumSerieFactura = `Corrected/${records}`;
  pending.input.Subsanacion = "S";
  await withTransaction(suite.db, (tx) =>
    appendToChain(tx, corrector.nodeId, { ...pending, correctsRegistroId: target.recordId }),
  );
  await checkFixture();
  const [correction] = suite.db.all<{ id: string }>(
    sql`select id from verifactu_records where corrects_registro_id = ${target.recordId}`,
  );
  const both = () =>
    withTransaction(suite.db, (tx) =>
      readReturnedOriginals(tx, [
        { nodeId: corrector.nodeId, sifId: corrector.sifId, after: 0 },
        { nodeId: corrected.nodeId, sifId: corrected.sifId, after: 0 },
      ]),
    );
  return { main, sender, corrected, targets, correctionId: correction!.id, both };
}

it("takes a correction of another earlier box's record sent before that record in one batch", async () => {
  const { main, sender, targets, correctionId, both } = await correctionOfAnEarlierBox();
  const returned = await both();
  returned.records.reverse();
  expect(returned.records.map((row) => row.id)).toEqual([correctionId, targets[0]!.recordId]);

  expect(await receiveOthers(sender.nodeId, returned, main.nodeId)).toEqual({ complete: true });
  expect(heldRecordIds().sort()).toEqual([correctionId, targets[0]!.recordId].sort());
});

it("reads and batches a correction after the earlier box's record it corrects, across batches", async () => {
  const { main, sender, corrected, targets, correctionId, both } =
    await correctionOfAnEarlierBox(51);
  const returned = await both();
  const ids = returned.records.map((row) => row.id);
  expect(ids.indexOf(correctionId)).toBeGreaterThan(ids.indexOf(targets.at(-1)!.recordId));
  expect(
    returned.records.filter((row) => row.node_id === corrected.nodeId).map((row) => row.secuencia),
  ).toEqual(targets.map((_, index) => index + 1));

  const batches = makeReturnedBatches(returned);
  expect(batches.length).toBeGreaterThan(1);
  expect(batches.flatMap((batch) => batch.records)).toEqual(returned.records);
  for (const batch of batches)
    expect(await receiveOthers(sender.nodeId, batch, main.nodeId)).toEqual({ complete: true });
  expect(heldRecordIds()).toHaveLength(targets.length + 1);
});

it("holds back a correction whose earlier record's box clashes, without a database error", async () => {
  const { main, sender, corrected, both } = await correctionOfAnEarlierBox();
  const clashing = await readTail(corrected, 0);
  clashing.records[0]!.id = "receiver-original";
  clashing.records[0]!.sale_id = "receiver-sale";
  clashing.sales[0]!.id = "receiver-sale";
  await withTransaction(receiver.db, (tx) =>
    receiveReturnedOriginals(tx, corrected.nodeId, clashing, returnedAt),
  );

  expect(await receiveOthers(sender.nodeId, await both(), main.nodeId)).toEqual({
    complete: false,
    refusal: "fiscal.return_record_clash",
  });
  expect(heldRecordIds()).toEqual(["receiver-original"]);
});

it("refuses records that correct each other rather than looping", async () => {
  const { main, sender, targets, correctionId, both } = await correctionOfAnEarlierBox();
  const returned = await both();
  returned.records.find((row) => row.id === targets[0]!.recordId)!.corrects_registro_id =
    correctionId;

  await expect(receiveOthers(sender.nodeId, returned, main.nodeId)).rejects.toMatchObject({
    code: "fiscal.return_invalid",
    params: { reason: "correction cycle" },
  });
  expect(heldRecordIds()).toEqual([]);
});

/** A sale in the order it was filed; a sale by the other box opens that box's next installation. */
interface Filed {
  box: "first" | "second";
  at: string;
  /** Which earlier sale it corrects, by place in the list. */
  corrects?: number;
  /** Which earlier sale it restates; without it a correction is by differences. */
  restates?: number;
  /** Which refused correction it issues again. */
  repeats?: number;
}

/**
 * Files `filed` on two earlier boxes that take over from each other, then gives the receiver every
 * installation. The first box's node id and the first installation's id sort last, so an order by
 * either is not the filing order.
 */
async function fileAcrossTakeovers(filed: readonly Filed[]) {
  const main = await seedNode(suite.db, "Main");
  const sender = await seedNode(suite.db, "Sender");
  const [second, first] = [await seedNode(suite.db, "One"), await seedNode(suite.db, "Two")].sort(
    (a, b) => (a.nodeId < b.nodeId ? -1 : 1),
  );
  const boxes = { first: first!, second: second! };
  const ranges: ChainRange[] = [];
  const saleIds: ReturnType<typeof saleId>[] = [];
  let filing: Filed["box"] | undefined;
  for (const [index, { box, at, corrects, restates, repeats }] of filed.entries()) {
    if (box !== filing) {
      const node = boxes[box];
      const from = filing === undefined ? node : boxes[filing];
      node.sifId = `installation-${9 - ranges.length}`;
      await withoutIdentityTriggers(suite.db, async (tx) => {
        await openSuccessorInstallation(tx, from.nodeId, node.nodeId);
        await tx.execute(sql`update verifactu_identities set id = ${node.sifId}
          where id = ${(await currentSif(tx, node.nodeId)).id}`);
      });
      ranges.push({ nodeId: node.nodeId, sifId: node.sifId, after: 0 });
      filing = box;
    }
    const sale = await seedSale(suite.db, boxes[box], index + 1, {
      issuedAt: `2026-07-20T${at}:00+02:00`,
      ...(corrects === undefined ? {} : { correctsSaleId: saleIds[corrects]! }),
      ...(restates === undefined
        ? {}
        : { restatesSaleId: saleIds[restates]!, restatedTotal: 100, restatedVatBreakdown: [] }),
      ...(repeats === undefined ? {} : { repeatsSaleId: saleIds[repeats]! }),
    });
    await appendOriginal(boxes[box], box, index + 1, sale);
    saleIds.push(sale);
  }
  await copyBase();
  const batches = async (select: string | readonly ChainRange[] = ranges) =>
    makeReturnedBatches(await withTransaction(suite.db, (tx) => readReturnedOriginals(tx, select)));
  return { main, sender, ...boxes, saleIds, batches };
}

/** The sales the receiver holds, in the order it stored them, as places in `saleIds`. */
function storedOrder(saleIds: readonly string[]) {
  return receiver.db
    .all<{ id: string }>(sql`select id from sales order by rowid`)
    .map((row) => saleIds.indexOf(row.id));
}

describe("the order returned sales are stored in", () => {
  it.each<[string, Filed[]]>([
    [
      "one box's, after its clock went back",
      [
        { box: "first", at: "12:00" },
        { box: "first", at: "12:30", corrects: 0 },
        { box: "first", at: "12:10", corrects: 0 },
      ],
    ],
    [
      "a first box whose clock went back before its correction, then a second box's correction",
      [
        { box: "first", at: "12:00" },
        { box: "first", at: "12:45" },
        { box: "first", at: "12:20", corrects: 0, restates: 0 },
        { box: "second", at: "12:30", corrects: 0 },
      ],
    ],
    [
      "a second box's restatement of a first box's, filed after another sale",
      [
        { box: "first", at: "12:00" },
        { box: "first", at: "12:40" },
        { box: "first", at: "12:41", corrects: 0, restates: 0 },
        { box: "second", at: "12:10", corrects: 0, restates: 2 },
      ],
    ],
    [
      "a restatement, then a correction by a second box whose clock was behind",
      [
        { box: "first", at: "12:00" },
        { box: "first", at: "12:30", corrects: 0, restates: 0 },
        { box: "second", at: "12:10", corrects: 0 },
      ],
    ],
    [
      "a second box's between two installations of the first",
      [
        { box: "first", at: "12:00" },
        { box: "first", at: "12:30", corrects: 0 },
        { box: "second", at: "12:20", corrects: 0 },
        { box: "first", at: "12:10", corrects: 0 },
      ],
    ],
  ])("is the order they were filed in: %s", async (_name, filed) => {
    const { main, sender, saleIds, batches } = await fileAcrossTakeovers(filed);
    const [batch, ...more] = await batches();
    expect(more).toEqual([]);
    batch!.sales = [...saleIds].reverse().map((id) => batch!.sales.find((row) => row.id === id)!);
    batch!.records.reverse();
    expect(await receiveOthers(sender.nodeId, batch!, main.nodeId)).toEqual({ complete: true });
    expect(storedOrder(saleIds)).toEqual(filed.map((_, index) => index));
  });

  it("places a cancelled sale by its invoice, not by its cancellation", async () => {
    const { main, sender, earlier } = await boxesWithAnEarlierOne();
    const cancelled = await appendOriginal(earlier, "Earlier", 1);
    const later = await appendOriginal(earlier, "Earlier", 2);
    const cancellation = anulacionFor(earlier, cancelled.saleId, 1, 35);
    cancellation.input.IDEmisorFacturaAnulada = cancelled.issuerTaxId;
    cancellation.input.NumSerieFacturaAnulada = "Earlier/1";
    cancellation.input.SistemaInformatico.NumeroInstalacion = cancelled.installation;
    await withTransaction(suite.db, (tx) => appendToChain(tx, earlier.nodeId, cancellation));

    expect(await receiveOthers(sender.nodeId, await readTail(earlier, 0), main.nodeId)).toEqual({
      complete: true,
    });
    expect(storedOrder([cancelled.saleId, later.saleId])).toEqual([0, 1]);
  });

  it("is the order they were filed in when the boxes' sales take more than one batch", async () => {
    const filed: Filed[] = [
      { box: "first", at: "12:00" },
      ...Array.from({ length: 50 }, (): Filed => ({ box: "first", at: "12:05" })),
      { box: "first", at: "12:20", corrects: 0, restates: 0 },
      { box: "second", at: "12:30", corrects: 0 },
    ];
    const { main, sender, saleIds, batches } = await fileAcrossTakeovers(filed);
    const sent = await batches();
    expect(sent.length).toBeGreaterThan(1);
    for (const batch of sent)
      expect(await receiveOthers(sender.nodeId, batch, main.nodeId)).toEqual({ complete: true });
    expect(storedOrder(saleIds)).toEqual(filed.map((_, index) => index));
  });

  it("puts a corrected sale with no record in the batch before the sale that corrects it", async () => {
    const { second, saleIds, batches } = await fileAcrossTakeovers([
      { box: "first", at: "12:00" },
      { box: "second", at: "12:10", corrects: 0, restates: 0 },
    ]);
    const [own] = await batches(second.nodeId);
    expect(own!.records).toHaveLength(1);
    expect(await receiveOwnBatch(second, own!)).toEqual({ complete: true });
    expect(storedOrder(saleIds)).toEqual([0, 1]);
  });

  it("puts a refused correction with no record in the batch before the one issuing it again", async () => {
    const { second, saleIds, batches } = await fileAcrossTakeovers([
      { box: "first", at: "12:00" },
      { box: "first", at: "12:30", corrects: 0 },
      { box: "second", at: "12:10", corrects: 0, repeats: 1 },
    ]);
    const [own] = await batches(second.nodeId);
    expect(own!.records).toHaveLength(1);
    expect(await receiveOwnBatch(second, own!)).toEqual({ complete: true });
    expect(storedOrder(saleIds)).toEqual([0, 1, 2]);
  });

  it("takes a box's restatement of an earlier box's once that box's records are held", async () => {
    const { main, first, second, saleIds, batches } = await fileAcrossTakeovers([
      { box: "first", at: "12:00" },
      { box: "first", at: "12:30", corrects: 0, restates: 0 },
      { box: "second", at: "12:10", corrects: 0, restates: 1 },
    ]);
    const [own] = await batches(second.nodeId);
    await expect(receiveOwnBatch(second, own!)).rejects.toSatisfy((error) =>
      triggerRaised(error, "a restatement names its invoice or a restatement of it"),
    );
    expect(storedOrder(saleIds)).toEqual([]);

    const [earlier] = await batches([{ nodeId: first.nodeId, sifId: first.sifId, after: 0 }]);
    expect(await receiveOthers(second.nodeId, earlier!, main.nodeId)).toEqual({ complete: true });
    expect(await receiveOwnBatch(second, own!)).toEqual({ complete: true });
    expect(storedOrder(saleIds)).toEqual([0, 1, 2]);
  });
});

it("packs a receipt's latest restatement without the ones it replaced", async () => {
  const node = await seedNode(suite.db, "Source");
  const receipt = await seedSale(suite.db, node, 1);
  let latest = receipt;
  for (let invoice = 2; invoice <= 102; invoice++)
    latest = await seedSale(suite.db, node, invoice, {
      correctsSaleId: receipt,
      restatesSaleId: latest,
      restatedTotal: 100,
      restatedVatBreakdown: [],
    });
  await appendOriginal(node, "Source", 102, latest);

  const [batch, ...more] = makeReturnedBatches(
    await withTransaction(suite.db, (tx) => readReturnedOriginals(tx, node.nodeId)),
  );
  expect(more).toEqual([]);
  expect(batch!.sales.map((row) => row.id).sort()).toEqual([receipt, latest].sort());
});

async function returnedLinks() {
  return receiver.db.select().from(returnedSaleBills);
}

async function originalOnBill() {
  const node = await seedNode(suite.db, "Source");
  await copyBase();
  const bill = await seedWorkingOrder(suite.db, { nodeId: node.nodeId, status: "placed" });
  const receipt = await seedSale(suite.db, node, 1, { workingOrderId: bill.id });
  const source = await appendOriginal(node, "Source", 1, receipt);
  const returned = await withTransaction(suite.db, (tx) =>
    readReturnedOriginals(tx, source.nodeId),
  );
  return { source, returned, billId: bill.id };
}

it("links a returned sale to the bill it was sold on", async () => {
  const { source, returned, billId } = await originalOnBill();
  const bill = await seedWorkingOrder(receiver.db, {
    id: billId,
    nodeId: source.nodeId,
    status: "placed",
    beforeRestore: true,
  });

  expect(
    await withTransaction(receiver.db, (tx) =>
      receiveReturnedOriginals(tx, source.nodeId, returned, returnedAt),
    ),
  ).toEqual({ complete: true });

  expect(await returnedLinks()).toEqual([{ saleId: source.saleId, workingOrderId: bill.id }]);
  expect(
    receiver.db.all<ReturnRow>(sql`select working_order_id from sales where id = ${source.saleId}`),
  ).toEqual([{ working_order_id: null }]);
});

it("writes no link for a bill this box never held", async () => {
  const { source, returned } = await originalOnBill();

  expect(
    await withTransaction(receiver.db, (tx) =>
      receiveReturnedOriginals(tx, source.nodeId, returned, returnedAt),
    ),
  ).toEqual({ complete: true });

  expect(await returnedLinks()).toEqual([]);
  expect(receiver.db.all<{ n: number }>(sql`select count(*) n from sales`)).toEqual([{ n: 1 }]);
});

it("links a sale to a bill staff already closed as paid on the old box", async () => {
  const { source, returned, billId } = await originalOnBill();
  await seedRefundActors(receiver.db);
  const bill = await seedWorkingOrder(receiver.db, {
    id: billId,
    nodeId: source.nodeId,
    status: "abandoned",
    beforeRestore: true,
  });
  await receiver.db.insert(copiedBillAnswers).values({
    workingOrderId: bill.id,
    billRevision: 0,
    answer: "paid_on_old_box",
    oldInvoiceNumber: "Source/1",
    personId: "manager",
    answeredAt: "2026-07-20T17:21:30.000Z",
  });

  expect(
    await withTransaction(receiver.db, (tx) =>
      receiveReturnedOriginals(tx, source.nodeId, returned, returnedAt),
    ),
  ).toEqual({ complete: true });

  expect(await returnedLinks()).toEqual([{ saleId: source.saleId, workingOrderId: bill.id }]);
});

it("adds the old box's payment to a receipt this box already held, on a placed marked bill", async () => {
  const node = await seedNode(suite.db, "Source");
  await copyBase();
  const bill = await seedWorkingOrder(suite.db, { nodeId: node.nodeId, status: "placed" });
  const receipt = await seedSale(suite.db, node, 1, { workingOrderId: bill.id });
  const source = await appendOriginal(node, "Source", 1, receipt);
  await seedWorkingOrder(receiver.db, {
    id: bill.id,
    nodeId: node.nodeId,
    status: "placed",
    beforeRestore: true,
  });
  await withTransaction(receiver.db, async (tx) => {
    const [row] = suite.db.all<ReturnRow>(sql`select * from sales where id = ${receipt}`);
    const entries = Object.entries(row!);
    await tx.execute(sql`insert into sales
      (${sql.join(
        entries.map(([key]) => sql.identifier(key)),
        sql`, `,
      )})
      values (${sql.join(
        entries.map(([, value]) => sql`${value}`),
        sql`, `,
      )})`);
  });
  await suite.db.insert(tenders).values({
    id: "old-box-tender",
    saleId: receipt,
    method: "cash",
    amount: 200,
    tipAmount: 200,
    settledAt: "2026-07-20T17:21:00.000Z",
  });
  await suite.db.insert(saleSettlements).values({
    id: "old-box-settlement",
    saleId: receipt,
    settledAt: "2026-07-20T17:21:00.000Z",
  });
  const returned = await withTransaction(suite.db, (tx) =>
    readReturnedOriginals(tx, source.nodeId),
  );

  expect(
    await withTransaction(receiver.db, (tx) =>
      receiveReturnedOriginals(tx, source.nodeId, returned, returnedAt),
    ),
  ).toEqual({ complete: true });

  expect(
    receiver.db.all<ReturnRow>(sql`select id from tenders where sale_id = ${receipt}`),
  ).toEqual([{ id: "old-box-tender" }]);
  expect(
    receiver.db.all<ReturnRow>(sql`select id from sale_settlements where sale_id = ${receipt}`),
  ).toEqual([{ id: "old-box-settlement" }]);
  expect(await returnedLinks()).toEqual([]);
});

it("a resent batch writes no second link", async () => {
  const { source, returned, billId } = await originalOnBill();
  const bill = await seedWorkingOrder(receiver.db, {
    id: billId,
    nodeId: source.nodeId,
    status: "placed",
    beforeRestore: true,
  });
  for (let sent = 0; sent < 2; sent++)
    expect(
      await withTransaction(receiver.db, (tx) =>
        receiveReturnedOriginals(tx, source.nodeId, returned, returnedAt),
      ),
    ).toEqual({ complete: true });

  expect(await returnedLinks()).toEqual([{ saleId: source.saleId, workingOrderId: bill.id }]);
});

describe("a sale handed on by a box that received it from an earlier box", () => {
  const finalBox = useVenueDb({ migrations: TEST_MIGRATIONS });

  it("keeps its bill, so the final box links it too", async () => {
    const { main, sender, earlier } = await boxesWithAnEarlierOne();
    await copyBaseTo(finalBox.db);
    const bill = await seedWorkingOrder(suite.db, { nodeId: earlier.nodeId, status: "placed" });
    const receipt = await seedSale(suite.db, earlier, 1, { workingOrderId: bill.id });
    await appendOriginal(earlier, "Earlier", 1, receipt);
    for (const db of [receiver.db, finalBox.db])
      await seedWorkingOrder(db, {
        id: bill.id,
        nodeId: earlier.nodeId,
        status: "placed",
        beforeRestore: true,
      });
    await receiveOwn(earlier);
    expect(await returnedLinks()).toEqual([{ saleId: receipt, workingOrderId: bill.id }]);

    const handedOn = makeReturnedBatches(
      await withTransaction(receiver.db, (tx) =>
        readReturnedOriginals(tx, [{ nodeId: earlier.nodeId, sifId: earlier.sifId, after: 0 }]),
      ),
    );
    for (const batch of handedOn)
      expect(
        await withTransaction(finalBox.db, (tx) =>
          receiveReturnedOriginals(
            tx,
            sender.nodeId,
            readReturnedBatch(JSON.parse(JSON.stringify(batch)) as CanonicalValue),
            returnedAt,
            { others: { destinationNodeId: main.nodeId } },
          ),
        ),
      ).toEqual({ complete: true });

    expect(await finalBox.db.select().from(returnedSaleBills)).toEqual([
      { saleId: receipt, workingOrderId: bill.id },
    ]);
  });
});

async function keptReturn(originalTip = 0, method: "card" | "cash" = "card") {
  const source = await original("Source", 1, copyBase);
  await seedRefundActors(suite.db);
  const createdAt = "2026-07-20T17:21:02.000Z";
  await suite.db.insert(tenders).values({
    id: "payment",
    saleId: source.saleId,
    method,
    amount: 2000 + originalTip,
    tipAmount: originalTip,
    settledAt: createdAt,
  });
  const refund = {
    id: "kept",
    submissionId: "kept",
    fingerprint: "kept",
    saleId: source.saleId,
    tenderId: "payment",
    appliedAmount: 0,
    tipAmount: 1000,
    keptTipAmount: 1000,
    reason: "Tip returned",
    authorizedBy: "manager",
    requestedBy: "operator",
    source: "device",
    deviceId: source.deviceId,
    nodeId: source.nodeId,
    method,
    provider: method === "cash" ? null : "recorded-provider",
    providerPaymentRef: method === "cash" ? null : "charge",
    state: "completed",
    createdAt,
    completedAt: createdAt,
  } as const;
  const read = () => withTransaction(suite.db, (tx) => readReturnedOriginals(tx, source.nodeId));
  const send = async (batch: Awaited<ReturnType<typeof read>>) =>
    withTransaction(receiver.db, (tx) =>
      receiveReturnedOriginals(tx, source.nodeId, batch, new Date(createdAt)),
    );
  return { source, refund, read, send };
}

it.each([true, false])(
  "stores a returned kept tip once with the payment already present: %s",
  async (present) => {
    const { refund, read, send } = await keptReturn();
    if (present) expect(await send(await read())).toEqual({ complete: true });
    await suite.db.insert(refunds).values(refund);
    const batch = await read();
    for (let pass = 0; pass < 2; pass++) {
      expect(await send(batch)).toEqual({ complete: true });
      expect(receiver.db.all(sql`select kept_tip_amount from refunds`)).toEqual([
        { kept_tip_amount: 1000 },
      ]);
    }
  },
);

it("uses the local failure when a pending refund is resent after a replacement", async () => {
  const { refund, read, send } = await keptReturn();
  await suite.db.insert(refunds).values([
    { ...refund, tipAmount: 400, keptTipAmount: 400 },
    {
      ...refund,
      id: "waiting",
      submissionId: "waiting",
      state: "pending",
      completedAt: null,
      tipAmount: 600,
      keptTipAmount: 600,
    },
    {
      ...refund,
      id: "failed",
      submissionId: "failed",
      state: "failed",
      completedAt: null,
      failedAt: refund.createdAt,
    },
  ]);
  const batch = await read();
  expect(batch.refunds.map((row) => row.id).sort()).toEqual(["kept", "waiting"]);
  expect(await send(batch)).toEqual({ complete: true });
  await receiver.db
    .update(refunds)
    .set({ state: "failed", failedAt: refund.createdAt })
    .where(eq(refunds.id, "waiting"));
  await receiver.db.insert(refunds).values({
    ...refund,
    id: "replacement",
    submissionId: "replacement",
    tipAmount: 600,
    keptTipAmount: 600,
    appliedAmount: 1000,
  });
  expect(await send(batch)).toEqual({ complete: true });
  expect(receiver.db.all(sql`select state from refunds where id='waiting'`)).toEqual([
    { state: "failed" },
  ]);
});

it("reports a failed copy completed on the sending box", async () => {
  const { source, refund, read, send } = await keptReturn();
  await suite.db.insert(refunds).values({ ...refund, state: "pending", completedAt: null });
  expect(await send(await read())).toEqual({ complete: true });
  await receiver.db.update(refunds).set({ state: "failed", failedAt: refund.createdAt });
  await suite.db.update(refunds).set({ state: "completed", completedAt: refund.createdAt });
  const batch = await read();
  expect(await send(batch)).toEqual({ complete: false });
  const differences: unknown[] = [];
  expect(
    await withTransaction(receiver.db, (tx) =>
      receiveReturnedOriginals(tx, source.nodeId, batch, new Date(refund.createdAt), {
        own: {
          recordDifference: async (row) => {
            differences.push(row);
          },
        },
      }),
    ),
  ).toEqual({ complete: true });
  expect(differences).toMatchObject([
    { oldBox: [{ outcome: "completed" }], newBox: [{ outcome: "failed" }] },
  ]);
  expect(receiver.db.all(sql`select state from refunds`)).toEqual([{ state: "failed" }]);
});

it.each([
  ["completed", true],
  ["pending", true],
  ["completed", false],
] as const)(
  "matches a %s refund the sending box sent after its copy, amount unchanged: %s",
  async (state, same) => {
    const { refund, read, send } = await keptReturn();
    await suite.db.insert(refunds).values({ ...refund, state: "pending", completedAt: null });
    expect(await send(await read())).toEqual({ complete: true });
    const sentAt = refund.createdAt;
    const completedAt = state === "completed" ? sentAt : null;
    const sent = { sentAt, sendCount: 1, refsBeforeSend: ["earlier"] };
    await suite.db.update(refunds).set({ state, completedAt, ...sent });
    await receiver.db.update(refunds).set({ state: "completed", completedAt: sentAt });
    const batch = await read();
    if (!same) batch.refunds[0]!.tip_amount = 900;
    expect(await send(batch)).toEqual({ complete: same });
  },
);

it("keeps local completion and lookup times for the same completed refund", async () => {
  const { refund, read, send } = await keptReturn();
  await suite.db.insert(refunds).values(refund);
  const batch = await read();
  expect(await send(batch)).toEqual({ complete: true });
  const later = "2026-07-20T17:22:00.000Z";
  batch.refunds[0]!.completed_at = later;
  batch.refunds[0]!.last_lookup_at = later;
  expect(await send(batch)).toEqual({ complete: true });
  expect(receiver.db.all(sql`select completed_at from refunds`)).toEqual([
    { completed_at: refund.createdAt },
  ]);
});

it("counts a completed cash request once across boxes only with the same fingerprint", async () => {
  const current = await seedNode(suite.db, "Receiver");
  const { refund, read, send } = await keptReturn(1000, "cash");
  await suite.db.insert(refunds).values(refund);
  const batch = await read();
  expect(await send({ ...batch, refunds: [] })).toEqual({ complete: true });
  await seedRefundActors(receiver.db);
  const later = "2026-07-20T17:25:02.000Z";
  await receiver.db.insert(refunds).values({
    ...refund,
    id: "retry",
    nodeId: current.nodeId,
    deviceId: current.deviceId,
    createdAt: later,
    completedAt: later,
  });
  const changed = structuredClone(batch);
  changed.refunds[0]!.fingerprint = "different";
  expect(await send(changed)).toEqual({ complete: false });
  for (let pass = 0; pass < 2; pass++) {
    expect(await send(batch)).toEqual({ complete: true });
    expect(receiver.db.all(sql`select id from refunds`)).toEqual([{ id: "retry" }]);
  }
});

it("accounts for a rejected payment on the first return of its invoice", async () => {
  const source = await original("Source", 1, copyBase);
  const localSale = await seedSale(receiver.db, source, 2);
  const settledAt = "2026-07-20T17:21:00.000Z";
  for (const [db, saleId, id] of [
    [suite.db, source.saleId, "old"],
    [receiver.db, localSale, "new"],
  ] as const) {
    await billPayment(db, "shared");
    await db.insert(tenders).values({
      id,
      saleId,
      method: "cash",
      amount: 200,
      tipAmount: 0,
      settledAt,
      billPaymentId: "shared",
    });
  }
  await suite.db.insert(refunds).values({
    id: "returned",
    saleId: source.saleId,
    tenderId: "old",
    submissionId: "request",
    fingerprint: "request",
    appliedAmount: 50,
    reason: "Overpayment",
    authorizedBy: "operator",
    requestedBy: "operator",
    source: "device",
    deviceId: source.deviceId,
    nodeId: source.nodeId,
    method: "cash",
    state: "completed",
    createdAt: settledAt,
    completedAt: settledAt,
  });
  await appendOriginal(source, "Source", 3);
  const correction = altaFor(source, source.saleId, 1, 4);
  correction.input.IDEmisorFactura = source.issuerTaxId;
  correction.input.NumSerieFactura = "Source/1";
  correction.input.Subsanacion = "S";
  await withTransaction(suite.db, (tx) =>
    appendToChain(tx, source.nodeId, { ...correction, correctsRegistroId: source.recordId }),
  );
  const batch = await withTransaction(suite.db, (tx) => readReturnedOriginals(tx, source.nodeId));
  const differences: unknown[] = [];
  expect(
    await withTransaction(receiver.db, (tx) =>
      receiveReturnedOriginals(tx, source.nodeId, batch, new Date(settledAt), {
        own: {
          recordDifference: async (difference) => {
            differences.push(difference);
          },
        },
      }),
    ),
  ).toEqual({ complete: true });
  expect(differences).toEqual([
    {
      saleId: source.saleId,
      differenceKey: "payment",
      oldBox: [
        { method: "cash", amount: 200, tip: 0, at: settledAt, outcome: null },
        { method: "cash", amount: 50, tip: 0, at: settledAt, outcome: "completed" },
      ],
      newBox: [],
    },
  ]);
  expect(receiver.db.all(sql`select id from refunds`)).toEqual([]);
  expect(receiver.db.all(sql`select id from tenders`)).toEqual([{ id: "new" }]);
  expect(batch.records).toHaveLength(3);
  expect(receiver.db.all(sql`select * from verifactu_records order by secuencia`)).toEqual(
    batch.records,
  );
});

async function repeatedRefund(method: "cash" | "outside_waitron") {
  const current = await seedNode(suite.db, "Receiver");
  const { source, refund, read, send } = await keptReturn(1000, "cash");
  await suite.db.insert(refunds).values({ ...refund, method });
  const batch = await read();
  expect(await send({ ...batch, refunds: [] })).toEqual({ complete: true });
  await seedRefundActors(receiver.db);
  const later = "2026-07-20T17:25:02.000Z";
  await receiver.db.insert(refunds).values({
    ...refund,
    method,
    id: "retry",
    nodeId: current.nodeId,
    deviceId: current.deviceId,
    createdAt: later,
    completedAt: later,
  });
  const resend = async () => {
    const differences: unknown[] = [];
    expect(
      await withTransaction(receiver.db, (tx) =>
        receiveReturnedOriginals(tx, source.nodeId, batch, new Date(later), {
          own: {
            recordDifference: async (row) => {
              differences.push(row);
            },
          },
        }),
      ),
    ).toEqual({ complete: true });
    return differences;
  };
  if (method === "outside_waitron") {
    expect(await resend()).toEqual([]);
    batch.refunds[0]!.method = "cash";
    expect(await resend()).toMatchObject([{ differenceKey: "refund:kept" }]);
    return;
  }
  const figure = { method: "cash", amount: 0, tip: 1000, outcome: "completed" };
  for (const local of [false, true]) {
    if (local) receiver.db.run(sql`update refunds set drawer_opened_at = ${later}`);
    for (const remote of [false, true]) {
      batch.refunds[0]!.drawer_opened_at = remote ? refund.createdAt : null;
      expect(await resend()).toEqual(
        local && remote
          ? [
              {
                saleId: source.saleId,
                differenceKey: "refund:kept",
                oldBox: [{ ...figure, at: refund.createdAt }],
                newBox: [{ ...figure, at: later }],
              },
            ]
          : [],
      );
      expect(receiver.db.all(sql`select id from refunds`)).toEqual([{ id: "retry" }]);
    }
  }
  await suite.db.insert(tenders).values({
    id: "card",
    saleId: source.saleId,
    method: "card",
    amount: 100,
    tipAmount: 0,
    settledAt: later,
  });
  await suite.db.insert(refunds).values({
    ...refund,
    id: "pending",
    submissionId: "pending",
    method: "card",
    tenderId: "card",
    provider: "recorded-provider",
    providerPaymentRef: "charge",
    appliedAmount: 100,
    tipAmount: 0,
    keptTipAmount: 0,
    state: "pending",
    completedAt: null,
  });
  const pending = await read();
  pending.refunds.find((row) => row.id === "kept")!.drawer_opened_at = refund.createdAt;
  const reported: unknown[] = [];
  await withTransaction(receiver.db, (tx) =>
    receiveReturnedOriginals(tx, source.nodeId, pending, new Date(later), {
      own: {
        recordDifference: async (row) => {
          reported.push(row);
        },
      },
    }),
  );
  expect(reported).toMatchObject([{ differenceKey: "refund:kept" }]);
  await receiver.db.insert(refunds).values({
    ...refund,
    id: "failed",
    submissionId: "other",
    state: "failed",
    completedAt: null,
    failedAt: later,
  });
  expect(await resend()).toMatchObject([{ differenceKey: "refund:kept" }]);
}

it.each([
  ["reports a repeated cash refund only when both boxes opened a drawer", "cash"],
  [
    "accepts the same Outside Waitron refund from both boxes, and reports it when one says cash",
    "outside_waitron",
  ],
] as const)("%s", (_, method) => repeatedRefund(method));

it.each(["failed", "completed"] as const)(
  "reports only the disputed refund alongside a separate return and keeps the %s copy",
  async (state) => {
    const { source, refund, read, send } = await keptReturn(1000);
    await suite.db.insert(refunds).values([
      { ...refund, tipAmount: 400, keptTipAmount: 400 },
      { ...refund, id: "other", submissionId: "other", tipAmount: 600, keptTipAmount: 600 },
    ]);
    const batch = await read();
    expect(await send({ ...batch, refunds: [] })).toEqual({ complete: true });
    await seedRefundActors(receiver.db);
    const later = "2026-07-20T17:25:02.000Z";
    const failed = state === "failed";
    await receiver.db.insert(refunds).values({
      ...refund,
      id: failed ? "kept" : "another-card-request",
      state,
      completedAt: failed ? null : later,
      failedAt: failed ? later : null,
      tipAmount: 400,
      keptTipAmount: 400,
    });
    const figure = { method: "card", amount: 0, tip: 400 };
    for (let pass = 0; pass < 2; pass++) {
      const differences: unknown[] = [];
      expect(
        await withTransaction(receiver.db, (tx) =>
          receiveReturnedOriginals(tx, source.nodeId, batch, new Date(later), {
            own: {
              recordDifference: async (row) => {
                differences.push(row);
              },
            },
          }),
        ),
      ).toEqual({ complete: true });
      expect(differences).toEqual([
        {
          saleId: source.saleId,
          differenceKey: "refund:kept",
          oldBox: [{ ...figure, outcome: "completed", at: refund.createdAt }],
          newBox: [{ ...figure, outcome: state, at: later }],
        },
      ]);
      expect(
        receiver.db.all(sql`select submission_id, state from refunds order by submission_id`),
      ).toEqual([
        { submission_id: "kept", state },
        { submission_id: "other", state: "completed" },
      ]);
    }
  },
);

it("imports a compatible refund on a shared tender beside a rejected payment group", async () => {
  const { source, refund, read, send } = await keptReturn(1000);
  expect(await send(await read())).toEqual({ complete: true });
  for (const [db, amount] of [
    [suite.db, 200],
    [receiver.db, 300],
  ] as const)
    await db.insert(tenders).values({
      id: "extra",
      saleId: source.saleId,
      method: "cash",
      amount,
      tipAmount: 0,
      settledAt: refund.createdAt,
    });
  await suite.db.insert(refunds).values(refund);
  await seedRefundActors(receiver.db);
  await receiver.db.insert(refunds).values({
    ...refund,
    id: "local",
    method: "cash",
    provider: null,
    providerPaymentRef: null,
    submissionId: "local",
    tenderId: "extra",
    appliedAmount: 100,
    tipAmount: 0,
    keptTipAmount: 0,
  });
  const batch = await read();
  const differences: unknown[] = [];
  expect(
    await withTransaction(receiver.db, (tx) =>
      receiveReturnedOriginals(tx, source.nodeId, batch, new Date(refund.createdAt), {
        own: {
          recordDifference: async (row) => {
            differences.push(row);
          },
        },
      }),
    ),
  ).toEqual({ complete: true });
  expect(receiver.db.all(sql`select id from refunds order by id`)).toEqual([
    { id: "kept" },
    { id: "local" },
  ]);
  expect(differences).toMatchObject([
    {
      oldBox: [{ method: "cash", amount: 200 }],
      newBox: [
        { method: "cash", amount: 300 },
        { amount: 100, outcome: "completed" },
      ],
    },
  ]);
});

it("accounts for two empty settlements without reporting a payment difference", async () => {
  const source = await original("Source", 1, copyBase);
  const now = new Date("2026-07-20T17:22:00.000Z");
  const read = () => withTransaction(suite.db, (tx) => readReturnedOriginals(tx, source.nodeId));
  const initial = await read();
  await withTransaction(receiver.db, (tx) =>
    receiveReturnedOriginals(tx, source.nodeId, initial, now),
  );
  for (const [db, id] of [
    [suite.db, "old"],
    [receiver.db, "new"],
  ] as const)
    await db
      .insert(saleSettlements)
      .values({ id, saleId: source.saleId, settledAt: now.toISOString() });
  const batch = await read();
  const differences: unknown[] = [];
  expect(
    await withTransaction(receiver.db, (tx) =>
      receiveReturnedOriginals(tx, source.nodeId, batch, now, {
        own: {
          recordDifference: async (row) => {
            differences.push(row);
          },
        },
      }),
    ),
  ).toEqual({ complete: true });
  expect(differences).toEqual([]);
});

it.each([900, 0, 800])(
  "stores a settlement made after a credit with %i cents left to pay",
  async (amount) => {
    const node = await seedNode(suite.db, "Source");
    await copyBase();
    const id = await seedSale(suite.db, node, 1, { total: 1000 });
    await appendOriginal(node, "Source", 1, id);
    const credit = await seedSale(suite.db, node, 2, {
      total: amount - 1000,
      correctsSaleId: id,
      correctionReason: "article_80",
    });
    await appendOriginal(node, "Source", 2, credit);
    const settledAt = "2026-07-20T17:21:02.000Z";
    if (amount)
      await suite.db
        .insert(tenders)
        .values({ id: "net", saleId: id, method: "cash", amount, tipAmount: 0, settledAt });
    await suite.db.insert(saleSettlements).values({ id: "paid", saleId: id, settledAt });
    const batch = await withTransaction(suite.db, (tx) => readReturnedOriginals(tx, node.nodeId));
    const differences: unknown[] = [];
    if (amount === 800) {
      batch.records = batch.records.slice(0, 1);
      batch.sales = batch.sales.filter((row) => row.id === id);
      expect(
        await withTransaction(receiver.db, (tx) =>
          receiveReturnedOriginals(tx, node.nodeId, batch, new Date(settledAt), {
            own: {
              recordDifference: async (row) => {
                differences.push(row);
              },
            },
          }),
        ),
      ).toEqual({ complete: false });
      expect(differences).toEqual([]);
      return;
    }
    expect(
      await withTransaction(receiver.db, (tx) =>
        receiveReturnedOriginals(tx, node.nodeId, batch, new Date(settledAt), {
          own: {
            recordDifference: async (row) => {
              differences.push(row);
            },
          },
        }),
      ),
    ).toEqual({ complete: true });
    expect(receiver.db.all(sql`select * from sale_settlements`)).toEqual(batch.settlements);
    expect(receiver.db.all(sql`select * from tenders`)).toEqual(batch.tenders);
    expect(differences).toEqual([]);
  },
);

it.each([100, 300])(
  "returns all %i dish lines in issue order or just the records above 256 KiB",
  async (count) => {
    const source = await original("Source", 1, copyBase);
    await insertInChunks(
      suite.db,
      saleLines,
      Array.from({ length: count }, (_, i) => ({
        saleId: source.saleId,
        lineNo: count - i,
        name: "Lunch",
        descriptions: { en: "Lunch special ".repeat(20) },
        quantity: 1000,
        unitPrice: 0,
        vatRate: 1000,
        lineTotal: 0,
      })),
    );
    const rows = suite.db.all(
      sql`select * from sale_lines where sale_id = ${source.saleId} order by line_no`,
    );
    const snapshot = await withTransaction(suite.db, (tx) =>
      readReturnedOriginals(tx, source.nodeId),
    );
    const lines = JSON.stringify(rows);
    expect(snapshot.sales[0]!.lines === lines).toBe(true);
    expect(Buffer.byteLength(JSON.stringify(snapshot)) > 256 * 1024).toBe(count === 300);
    const batches = makeReturnedBatches(snapshot);
    expect(batches).toHaveLength(1);
    expect(batches[0]!.records).toEqual(snapshot.records);
    expect(batches[0]!.sales[0]!.lines === (count === 100 ? lines : undefined)).toBe(true);
    expect(Buffer.byteLength(JSON.stringify(batches[0]))).toBeLessThanOrEqual(256 * 1024);
  },
);

it("keeps issued lines together across omissions, invalid returns and retries", async () => {
  const source = await original("Source", 1, copyBase);
  const dish = {
    saleId: source.saleId,
    name: "Lunch",
    descriptions: { en: "Lunch" },
    quantity: 1000,
    unitPrice: 100,
    vatRate: 1000,
    lineTotal: 100,
  };
  const [parent] = await suite.db
    .insert(saleLines)
    .values({ ...dish, lineNo: 2 })
    .returning();
  await suite.db.insert(saleLines).values({ ...dish, lineNo: 1, parentLineId: parent!.id });
  const batch = await withTransaction(suite.db, (tx) => readReturnedOriginals(tx, source.nodeId));
  const row = batch.sales[0]!;
  const issued = row.lines!;
  const read = sql`select * from sale_lines order by line_no`;
  const [extra, main] = suite.db.all<ReturnRow>(read);
  const warnings: string[] = [];
  async function deliver(lines?: typeof issued) {
    if (lines === undefined) delete row.lines;
    else row.lines = lines;
    expect(
      await withTransaction(receiver.db, (tx) =>
        receiveReturnedOriginals(tx, source.nodeId, batch, receiveAt, {
          own: {},
          skippedLines: (id, reason) => {
            expect(id).toBe(source.saleId);
            warnings.push(reason);
          },
        }),
      ),
    ).toEqual({ complete: true });
  }
  await deliver();
  const different = structuredClone(batch);
  different.sales[0]!.lines = issued;
  different.sales[0]!.total = Number(row.total) + 1;
  expect(
    await withTransaction(receiver.db, (tx) =>
      receiveReturnedOriginals(tx, source.nodeId, different, receiveAt),
    ),
  ).toEqual({ complete: false });
  expect(receiver.db.all(read)).toEqual([]);
  for (const change of [
    { parent_line_id: "missing" },
    { deducts_sale_id: "missing", advance_role: "deduction" },
    { corrects_line_id: parent!.id },
    { sale_id: "other" },
    { unknown: 1 },
    { quantity: 0 },
  ]) {
    await deliver(JSON.stringify([{ ...extra, ...change }, main]));
    expect(receiver.db.all(read)).toEqual([]);
  }
  await deliver("{");
  expect(warnings).toHaveLength(7);
  await deliver(issued);
  await deliver(issued);
  await deliver();
  expect(warnings).toHaveLength(7);
  await deliver(JSON.stringify([extra, { ...main, line_total: 99 }]));
  expect(warnings).toHaveLength(8);
  expect(receiver.db.all(read)).toEqual([extra, main]);
});

async function reopenedBill(receiverHoldsIt = true) {
  const node = await seedNode(suite.db, "Source");
  await copyBase();
  const bill = { status: "settled" as const, settledAt: receiveAt.toISOString() };
  const { id: workingOrderId } = await seedWorkingOrder(suite.db, { nodeId: node.nodeId, ...bill });
  if (receiverHoldsIt)
    await seedWorkingOrder(receiver.db, { id: workingOrderId, nodeId: node.nodeId, ...bill });
  const dish = { name: "Lunch", descriptions: { en: "Lunch" }, unitPrice: 100, vatRate: 1000 };
  const sell = async (invoice: number, corrects: Partial<Parameters<typeof seedSale>[3]>) => {
    const id = await seedSale(suite.db, node, invoice, corrects);
    const quantity = invoice === 1 ? 1000 : -1000;
    await suite.db
      .insert(saleLines)
      .values({ ...dish, saleId: id, lineNo: 1, quantity, lineTotal: quantity / 10 });
    await appendOriginal(node, "Source", invoice, id);
    return id;
  };
  const receipt = await sell(1, { workingOrderId });
  const correction = { correctsSaleId: receipt, correctionReason: "article_80" as const };
  const at = receiveAt.toISOString();
  await suite.db.insert(billReopenings).values({
    ...{ workingOrderId, reopenedVersionId: receipt, reopenedAt: at, reopenedByClose: true },
    ...{ statusBefore: "settled", settledAtBefore: at },
  });
  const closing = await sell(2, correction);
  await suite.db
    .update(billReopenings)
    .set({ closedAt: at, closedHow: "day_close", correctiveSaleId: closing });
  await sell(3, correction); // A give-back's, which goes without its lines.

  const batch = await withTransaction(suite.db, (tx) => readReturnedOriginals(tx, node.nodeId));
  return { batch, receipt, closing };
}

it("returns the lines of the correction that closed a reopened bill, with its bill, and of no other", async () => {
  const { batch, receipt, closing } = await reopenedBill();
  expect(await receive(batch)).toEqual({ complete: true });

  const withLines = [receipt, closing].sort();
  expect(batch.sales.flatMap(({ id, lines }) => (lines ? [id] : [])).sort()).toEqual(withLines);
  const kept = receiver.db.all<{ id: string }>(sql`select sale_id as id from sale_lines`);
  expect(kept.map(({ id }) => id).sort()).toEqual(withLines);
  expect((await returnedLinks()).map(({ saleId }) => saleId).sort()).toEqual(withLines);
});

it("keeps a correction without its lines when this box never held the bill it closed", async () => {
  const { batch, receipt, closing } = await reopenedBill(false);
  const skipped: string[][] = [];
  expect(
    await withTransaction(receiver.db, (tx) =>
      receiveReturnedOriginals(tx, String(batch.records[0]!.node_id), batch, receiveAt, {
        own: {},
        skippedLines: (...line) => skipped.push(line),
      }),
    ),
  ).toEqual({ complete: true });
  expect(skipped).toEqual([[closing, "missing bill"]]);
  expect(receiver.db.all(sql`select distinct sale_id as id from sale_lines`)).toEqual([
    { id: receipt },
  ]);
  expect(receiver.db.all(sql`select id from sales where id = ${closing}`)).toHaveLength(1);
});

it.each(["unchanged", "time", "answer", "manager", "till"])(
  "accepts a repeated waiting refund after local progress: %s",
  async (step) => {
    const { source, refund, read, send } = await keptReturn();
    await suite.db.insert(refunds).values({
      ...refund,
      state: "pending",
      completedAt: null,
      sentAt: refund.createdAt,
      sendCount: 1,
    });
    const batch = await read();
    expect(await send(batch)).toEqual({ complete: true });
    const at = "2026-07-20T17:30:00.000Z";
    if (step === "time" || step === "answer")
      await receiver.db
        .update(refunds)
        .set({ lastLookupAt: at, lastLookupAnswer: step === "answer" ? "none" : null });
    if (step === "manager" || step === "till")
      await receiver.db.update(refunds).set({
        state: "failed",
        failedAt: at,
        attestedBy: "manager",
        counted: step === "till",
        attestationNote: step === "manager" ? "Checked" : null,
      });
    const differences: unknown[] = [];
    const own = await withTransaction(receiver.db, (tx) =>
      receiveReturnedOriginals(tx, source.nodeId, batch, new Date(refund.createdAt), {
        own: {
          recordDifference: async (row) => {
            differences.push(row);
          },
        },
      }),
    );
    expect([await send(batch), own, differences]).toEqual([
      { complete: true },
      { complete: true },
      [],
    ]);
  },
);
