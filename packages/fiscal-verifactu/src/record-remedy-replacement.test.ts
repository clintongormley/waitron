import { seriesWithNextNumber } from "@waitron/db/testing/seed.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { recordCorrection, recordCustomerCorrection, recordSale } from "@waitron/core";
import { validate } from "@waitron/verifactu";
import {
  invoiceSeries,
  saleLines,
  sales,
  saleVoids,
  taxpayer,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { hashPin, registerModulePermissions, startManagementSession } from "@waitron/identity";
import type { ModuleRouteContext, ReplacementDelivery } from "@waitron/module";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import {
  AppError,
  deviceOrigin,
  jobOrigin,
  saleId as brandSaleId,
  seriesId,
} from "@waitron/shared";
import { setFreshManagementSignIn } from "../test/fresh-management-sign-in.js";
import { appendCancellation, appendCorrection } from "../test/drain-fixtures.js";
import { refusedReceiptCredit } from "../test/refused-credit-fixture.js";
import { placedBill, reopenBill } from "./testing/reopened-bill-fixture.js";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { saleInput, steadyClock } from "../test/write-path-fixtures.js";
import { VerifactuBackend } from "./backend.js";
import { appendToChain, readChainHead } from "./chain.js";
import {
  caseEventByActionKey,
  listFilingCases,
  openFilingCase,
  recordCaseEvent,
} from "./filing-cases.js";
import { readFilingOverview } from "./filing-overview.js";
import { decodeRegistroRow, fromRegistroRow } from "./registro-row.js";
import { FISCAL_PERMISSIONS } from "./permissions.js";
import { putRightFor } from "./put-right.js";
import type { RemedyPolicy } from "./record-remedy.js";
import { mountRecordRemedies } from "./record-remedy-routes.js";
import { verifactuSubmissions } from "./schema/verifactu-submissions.js";
import { verifactuRecords } from "./schema/verifactu-records.js";
import { altaFor, seedNode, seedSale, type SeededNode } from "./testing/seed.js";
import { verifyChain } from "./verify.js";

const suite = useVenueDb({ migrations: TEST_MIGRATIONS });
// 13:07 in Madrid on 1 March 2026: "today" for the replacement.
const TODAY = new Date("2026-03-01T12:07:00Z");
let token: string;
let personId: string;
let node: SeededNode;
let generation: NonNullable<ModuleRouteContext["recordGeneration"]>;
let instant: Date;
let confirmed: boolean;
let correctiveId: string;
let fullCorrectiveId: string;
let body: Record<string, unknown>;
let enabledRemedies: RemedyPolicy | undefined;
/** The host's replacement email, absent unless a case gives it one. */
let delivery: ReplacementDelivery | undefined;
let logs: { level: string; event: string; fields: unknown }[];
const CUSTOMER = { taxId: "B12345674", legalName: "Cliente SL", countryCode: "ES" };

const backend = () =>
  new VerifactuBackend({
    db: suite.db,
    clock: steadyClock,
    environment: "preproduction",
    deploymentEnvironment: "preproduction",
  });

/** A simplified invoice (or, naming `customer`, a full one) AEAT refused with `codigo`, and its open case. */
async function refusedOriginal(
  at = new Date("2026-03-01T12:05:00Z"),
  {
    codigo = "1112",
    estado = "rechazado" as "rechazado" | "aceptado_con_errores",
    customer = null as typeof CUSTOMER | null,
    operationDescription = "Food and drink",
  } = {},
) {
  const original = await pendingOriginal(at, { customer, operationDescription });
  const caseRegistroId = await answerOriginal(original.registroId, at, { codigo, estado });
  return { ...original, caseRegistroId };
}

/** AEAT's answer `estado` with `codigo` to the record `registroId`, and the case it opens. */
async function answerOriginal(
  registroId: string,
  at: Date,
  { codigo = "1112", estado = "rechazado" as "rechazado" | "aceptado_con_errores" } = {},
) {
  return withTransaction(suite.db, async (tx) => {
    await tx
      .update(verifactuSubmissions)
      .set({ estado, codigoError: codigo })
      .where(eq(verifactuSubmissions.registroId, registroId));
    const filingCase = await openFilingCase(tx, {
      registroId,
      cause: estado === "rechazado" ? "fiscal.registro_rechazado" : "fiscal.aceptado_con_errores",
      evidence: { codigo: Number(codigo), mensaje: null, csv: null },
      now: at,
    });
    return filingCase.registroId;
  });
}

/** A simplified invoice (or, naming `customer`, a full one) AEAT has not answered yet. */
async function pendingOriginal(
  at = new Date("2026-03-01T12:05:00Z"),
  { customer = null as typeof CUSTOMER | null, operationDescription = "Food and drink" } = {},
) {
  return withTransaction(suite.db, async (tx) => {
    let series = node.seriesId;
    if (customer !== null) {
      const [full] = await tx
        .insert(invoiceSeries)
        .values({ nodeId: node.nodeId, code: "F", purpose: "full" })
        .returning({ id: invoiceSeries.id });
      series = full!.id;
      await tx.update(taxpayer).set({ taxpayerDomicile: "8 Tax Street, 28001 Madrid" });
    }
    const original = await recordSale(
      tx,
      backend(),
      saleInput({
        nodeId: node.nodeId,
        seriesId: seriesId(series),
        ...(customer !== null && {
          counterparty: customer,
          recipientAddress: "2 Main Street, 28013 Madrid, Spain",
        }),
        origin: deviceOrigin(node.deviceId),
        operationDescription,
        locale: "en",
        invoiceLocales: ["en"],
        total: "12.10",
        lines: [
          {
            lineNo: 1,
            name: "Coffee",
            descriptions: { en: "Coffee" },
            quantity: "2",
            unitPrice: "5.00",
            vatRate: "21.00",
            lineTotal: "10.00",
          },
        ],
        settlement: {
          kind: "immediate",
          tenders: [{ method: "cash", amount: "12.10", tipAmount: "0.00", settledAt: at }],
        },
        clock: { ...steadyClock, now: () => ({ ...steadyClock.now(), instant: at }) },
      }),
    );
    return { saleId: original.saleId, registroId: original.fiscal.recordId };
  });
}

beforeEach(async () => {
  registerModulePermissions(FISCAL_PERMISSIONS);
  node = await seedNode(suite.db);
  instant = TODAY;
  confirmed = true;
  enabledRemedies = undefined;
  delivery = undefined;
  logs = [];
  generation = {
    nodeId: node.nodeId,
    environment: "preproduction",
    clock: { ...steadyClock, now: () => ({ ...steadyClock.now(), instant }) },
    requireClockConfirmed: () => {
      if (!confirmed) throw new AppError("clock.unconfirmed" as never, {} as never);
    },
    requireWritable() {},
  };
  await withTransaction(suite.db, async (tx) => {
    const [person] = await seedPersons(tx, {
      displayName: "Administrator",
      role: "admin",
      pinHash: hashPin("2468"),
    });
    personId = person!.id;
    token = (await startManagementSession(tx, { method: "password", personId })).token;
    await setFreshManagementSignIn(tx, token);
    const [series] = await tx
      .insert(invoiceSeries)
      .values({ nodeId: node.nodeId, code: "R", purpose: "corrective" })
      .returning();
    correctiveId = series!.id;
    const [fullSeries] = await tx
      .insert(invoiceSeries)
      .values({ nodeId: node.nodeId, code: "RF", purpose: "full_corrective" })
      .returning();
    fullCorrectiveId = fullSeries!.id;
  });
  const original = await refusedOriginal();
  body = {
    kind: "replacement-invoice",
    caseRegistroId: original.caseRegistroId,
    registroId: original.registroId,
    actionKey: "replace-1",
    reason: "AEAT refused the invoice for a future date",
    operationDate: "2026-02-28",
  };
});

function send(value: unknown = body) {
  const app = new Hono();
  mountRecordRemedies(
    app,
    { db: suite.db, recordGeneration: generation, replacementDelivery: delivery },
    (level, event, fields) => logs.push({ level, event, fields }),
    enabledRemedies,
  );
  return app.request("/management-api/fiscal-records/remedy", {
    method: "POST",
    headers: { cookie: `${MANAGEMENT_COOKIE}=${token}`, "content-type": "application/json" },
    body: JSON.stringify(value),
  });
}
async function snapshot() {
  return {
    records: await suite.db.select().from(verifactuRecords).orderBy(verifactuRecords.secuencia),
    sales: await suite.db.select().from(sales),
    series: await suite.db.select(seriesWithNextNumber).from(invoiceSeries),
    events: await withTransaction(suite.db, async (tx) =>
      (await listFilingCases(tx)).flatMap((item) => item.events),
    ),
    head: await withTransaction(suite.db, (tx) => readChainHead(tx, node.nodeId)),
  };
}
async function refuses(value: unknown, code: string, status = 400) {
  const before = await snapshot();
  const res = await send(value);
  expect(await res.json()).toMatchObject({ error: { code } });
  expect(res.status).toBe(status);
  expect(await snapshot()).toEqual(before);
}

it("issues one R5 'S' naming the refused invoice, with the day the sale really happened, and resolves the case", async () => {
  const before = await snapshot();
  const res = await send();
  expect(res.status).toBe(200);
  const result = (await res.json()) as { saleId: string; registroId: string; actionKey: string };
  const after = await snapshot();
  expect(after.records).toHaveLength(2);
  expect(after.records[0]).toEqual(before.records[0]);
  expect(after.records[1]).toMatchObject({
    id: result.registroId,
    saleId: result.saleId,
    nodeId: node.nodeId,
    entorno: "preproduction",
    tipoFactura: "R5",
    tipoRectificativa: "S",
    numSerieFactura: "R/1",
    fechaExpedicionFactura: "2026-03-01",
    fechaOperacion: "2026-02-28",
    importeTotal: "12.10",
    importeRectificacion: { BaseRectificada: "0.00", CuotaRectificada: "0.00" },
    descripcionOperacion: "Food and drink",
    anteriorHuella: before.records[0]!.huella,
    facturasRectificadas: {
      IDFacturaRectificada: [
        {
          IDEmisorFactura: before.records[0]!.idEmisorFactura,
          NumSerieFactura: before.records[0]!.numSerieFactura,
          FechaExpedicionFactura: "01-03-2026",
        },
      ],
    },
  });
  expect(after.sales.find((row) => row.id === result.saleId)).toMatchObject({
    correctsSaleId: before.sales[0]!.id,
    replacesOriginal: true,
    supplyDay: "2026-02-28",
    authorizedBy: personId,
    total: 1210,
  });
  expect(after.events).toMatchObject([
    {
      actionKey: result.actionKey,
      personId,
      registroId: body.caseRegistroId,
      kind: "resolved",
      remedyRegistroId: result.registroId,
    },
  ]);
  expect(after.head.ultimoRegistroId).toBe(result.registroId);
  expect((await withTransaction(suite.db, (tx) => verifyChain(tx, node.nodeId))).issues).toEqual(
    [],
  );
});

it("copies the target's operation description byte for byte into the replacement", async () => {
  const original = await refusedOriginal(new Date("2026-03-01T12:05:00Z"), {
    operationDescription: "  Meals\tand drinks\n ",
  });
  const response = await send({
    ...body,
    caseRegistroId: original.caseRegistroId,
    registroId: original.registroId,
  });
  expect(response.status).toBe(200);
  const result = (await response.json()) as { registroId: string };
  const [replacement] = await suite.db
    .select({ description: verifactuRecords.descripcionOperacion })
    .from(verifactuRecords)
    .where(eq(verifactuRecords.id, result.registroId));
  expect(replacement).toEqual({ description: "  Meals\tand drinks\n " });
});

it("sends no operation date when the day given is the replacement's own day", async () => {
  const original = await refusedOriginal(new Date("2026-03-01T20:00:00Z"));
  const res = await send({
    ...body,
    caseRegistroId: original.caseRegistroId,
    registroId: original.registroId,
    operationDate: "2026-03-01",
  });
  expect(res.status).toBe(200);
  const { registroId } = (await res.json()) as { registroId: string };
  const [record] = await suite.db
    .select()
    .from(verifactuRecords)
    .where(eq(verifactuRecords.id, registroId));
  expect(record).toMatchObject({ tipoRectificativa: "S", fechaOperacion: null });
});

it("names the case by its record when the body sends no caseRegistroId", async () => {
  const { caseRegistroId, ...withoutCase } = body;
  const res = await send(withoutCase);
  expect(res.status).toBe(200);
  const { actionKey } = (await res.json()) as { actionKey: string };
  expect(await withTransaction(suite.db, (tx) => listFilingCases(tx))).toMatchObject([
    { registroId: caseRegistroId, events: [{ actionKey }] },
  ]);
});

it("answers a repeat with the same action key from the saved decision", async () => {
  const first = await send();
  expect(first.status).toBe(200);
  const result = await first.json();
  instant = new Date("2026-03-01T15:00:00Z");
  const before = await snapshot();
  const replay = await send();
  expect(replay.status).toBe(200);
  expect(await replay.json()).toEqual(result);
  expect(await snapshot()).toEqual(before);
});

it("refuses a repeat with the same action key and a different day", async () => {
  expect((await send()).status).toBe(200);
  await refuses({ ...body, operationDate: "2026-02-27" }, "filing_case.action_mismatch", 409);
});

it.each([
  ["correction", { total: "12.10" }],
  ["total", "12.10"],
  ["lines", []],
  ["seriesId", "anything"],
])("refuses a body carrying %s", async (key, value) => {
  await refuses({ ...body, [key]: value }, "fiscal.remedy_request_invalid");
});

it.each(["registroId", "actionKey", "reason"])("requires a nonblank %s", async (key) => {
  await refuses({ ...body, [key]: " " }, "fiscal.remedy_request_invalid");
});

it("refuses a case AEAT refused with another code", async () => {
  const original = await refusedOriginal(undefined, { codigo: "1100" });
  await refuses(
    { ...body, caseRegistroId: original.caseRegistroId, registroId: original.registroId },
    "fiscal.remedy_invalid",
  );
});

it("refuses a case whose code changed since it opened", async () => {
  await suite.db
    .update(verifactuSubmissions)
    .set({ codigoError: "1100" })
    .where(eq(verifactuSubmissions.registroId, body.registroId as string));
  await refuses(body, "fiscal.remedy_invalid");
});

it("refuses a case AEAT accepted with errors", async () => {
  const original = await refusedOriginal(undefined, {
    codigo: "1112",
    estado: "aceptado_con_errores",
  });
  await refuses(
    { ...body, caseRegistroId: original.caseRegistroId, registroId: original.registroId },
    "fiscal.remedy_invalid",
  );
});

it("offers no replacement for an invoice whose earlier version AEAT accepted with errors and whose later version it refused 1112", async () => {
  const caseOf = async (registroId: string) =>
    (
      await withTransaction(suite.db, (tx) => readFilingOverview(tx, { nodeId: null, limit: null }))
    ).cases.find((each) => each.registroId === registroId)!;
  expect((await caseOf(body.registroId as string)).everyFilingRefused).toBe(true);
  const earlier = await refusedOriginal(undefined, {
    codigo: "1100",
    estado: "aceptado_con_errores",
  });
  const records = await suite.db.select().from(verifactuRecords);
  const later = await appendCorrection(
    suite.db,
    earlier.registroId,
    Math.max(...records.map((row) => row.secuencia)) + 1,
  );
  await withTransaction(suite.db, async (tx) => {
    await tx
      .update(verifactuSubmissions)
      .set({ estado: "rechazado", codigoError: "1112" })
      .where(eq(verifactuSubmissions.registroId, later));
    await openFilingCase(tx, {
      registroId: later,
      cause: "fiscal.registro_rechazado",
      evidence: { codigo: 1112, mensaje: null, csv: null },
      now: TODAY,
    });
  });
  const found = await caseOf(later);
  expect(found.everyFilingRefused).toBe(false);
  expect(putRightFor(found)).toEqual({ kind: "none", why: "not-yet" });
  await refuses(
    { ...body, caseRegistroId: later, registroId: later, actionKey: "replace-later" },
    "fiscal.correction_unsupported",
    409,
  );
});

it("refuses to replace an invoice cancelled in Waitron while AEAT had not answered it, writing nothing", async () => {
  await withTransaction(suite.db, async (tx) => {
    const registroId = body.registroId as string;
    const [record] = await tx
      .select({ saleId: verifactuRecords.saleId })
      .from(verifactuRecords)
      .where(eq(verifactuRecords.id, registroId));
    const saleId = brandSaleId(record!.saleId);
    const answered = (estado: string, codigoError: string | null) =>
      tx
        .update(verifactuSubmissions)
        .set({ estado, codigoError })
        .where(eq(verifactuSubmissions.registroId, registroId));
    await answered("pendiente", null);
    await tx
      .insert(saleVoids)
      .values({ saleId, reason: "Nothing was served", voidedAt: TODAY.toISOString() });
    await backend().recordVoid(tx, saleId, "Nothing was served", node.nodeId);
    await answered("rechazado", "1112");
  });
  await refuses(body, "fiscal.remedy_invalid");
});

it("refuses a full invoice while full-invoice replacement is switched off", async () => {
  enabledRemedies = new Set(["record-correction", "replacement-invoice"]);
  const original = await refusedOriginal(undefined, { customer: CUSTOMER });
  await refuses(
    { ...body, caseRegistroId: original.caseRegistroId, registroId: original.registroId },
    "fiscal.remedy_invalid",
  );
});

it("replaces a full invoice with an R4 'S' naming the same customer by default, and resolves the case", async () => {
  const original = await refusedOriginal(undefined, { customer: CUSTOMER });
  const before = await snapshot();
  const res = await send({
    ...body,
    caseRegistroId: original.caseRegistroId,
    registroId: original.registroId,
  });
  expect(res.status).toBe(200);
  const result = (await res.json()) as { saleId: string; registroId: string; actionKey: string };
  const after = await snapshot();
  const refused = before.records.find((row) => row.id === original.registroId)!;
  expect(refused.tipoFactura).toBe("F1");
  expect(refused.destinatarios).not.toBeNull();
  expect(after.records).toHaveLength(before.records.length + 1);
  expect(after.records.at(-1)).toMatchObject({
    id: result.registroId,
    saleId: result.saleId,
    tipoFactura: "R4",
    tipoRectificativa: "S",
    numSerieFactura: "RF/1",
    fechaExpedicionFactura: "2026-03-01",
    fechaOperacion: "2026-02-28",
    importeRectificacion: { BaseRectificada: "0.00", CuotaRectificada: "0.00" },
    destinatarios: refused.destinatarios,
    anteriorHuella: before.records.at(-1)!.huella,
    facturasRectificadas: {
      IDFacturaRectificada: [
        {
          IDEmisorFactura: refused.idEmisorFactura,
          NumSerieFactura: refused.numSerieFactura,
          FechaExpedicionFactura: "01-03-2026",
        },
      ],
    },
  });
  const nextNumber = (rows: typeof before.series, id: string) =>
    rows.find((row) => row.id === id)!.nextNumber;
  expect(nextNumber(after.series, fullCorrectiveId)).toBe(
    nextNumber(before.series, fullCorrectiveId) + 1,
  );
  expect(nextNumber(after.series, correctiveId)).toBe(nextNumber(before.series, correctiveId));
  expect(after.sales.find((row) => row.id === result.saleId)).toMatchObject({
    correctsSaleId: original.saleId,
    replacesOriginal: true,
    supplyDay: "2026-02-28",
    counterpartyTaxId: CUSTOMER.taxId,
  });
  expect(after.events).toMatchObject([
    {
      actionKey: result.actionKey,
      registroId: original.caseRegistroId,
      kind: "resolved",
      remedyRegistroId: result.registroId,
    },
  ]);
  expect((await withTransaction(suite.db, (tx) => verifyChain(tx, node.nodeId))).issues).toEqual(
    [],
  );
});

it("replaces a full invoice whose customer was corrected after the refusal, naming the corrected customer", async () => {
  const original = await refusedOriginal(undefined, { customer: CUSTOMER });
  const corrected = { ...CUSTOMER, legalName: "Cliente Corregido SL" };
  await withTransaction(suite.db, (tx) =>
    recordCustomerCorrection(tx, backend(), {
      origin: deviceOrigin(node.deviceId),
      operationDescription: "Food and drink",
      nodeId: node.nodeId,
      seriesId: seriesId(fullCorrectiveId),
      correctsSaleId: original.saleId,
      counterparty: corrected,
      recipientAddress: "4 Main Street, 28013 Madrid, Spain",
      authz: { managementSessionId: token },
      clock: generation.clock,
    }),
  );
  const res = await send({
    ...body,
    caseRegistroId: original.caseRegistroId,
    registroId: original.registroId,
  });
  expect(res.status).toBe(200);
  const result = (await res.json()) as { saleId: string; registroId: string };
  const after = await snapshot();
  const replacement = after.records.at(-1)!;
  expect(replacement).toMatchObject({
    id: result.registroId,
    tipoFactura: "R4",
    tipoRectificativa: "S",
    destinatarios: {
      IDDestinatario: [{ NombreRazon: "Cliente Corregido SL", NIF: CUSTOMER.taxId }],
    },
  });
  expect(after.sales.find((row) => row.id === result.saleId)).toMatchObject({
    correctsSaleId: original.saleId,
    replacesOriginal: true,
    counterpartyLegalName: "Cliente Corregido SL",
    counterpartyAddress: "4 Main Street, 28013 Madrid, Spain",
  });
  const { rows } = await suite.db.execute<Record<string, unknown>>(
    sql`select * from verifactu_records where id = ${result.registroId}`,
  );
  expect(validate(fromRegistroRow(decodeRegistroRow(rows[0]!)), { now: TODAY })).toEqual([]);
  expect((await withTransaction(suite.db, (tx) => verifyChain(tx, node.nodeId))).issues).toEqual(
    [],
  );
});

describe("a full invoice whose customer was corrected while AEAT had not answered it, then refused 1112", () => {
  it.each([
    { fix: "pendiente", codigo: null },
    { fix: "aceptado", codigo: null },
    { fix: "rechazado", codigo: "1100" },
  ])("replaces it naming the corrected customer, the correction $fix", async ({ fix, codigo }) => {
    const at = new Date("2026-03-01T12:05:00Z");
    const original = await pendingOriginal(at, { customer: CUSTOMER });
    const corrected = { ...CUSTOMER, legalName: "Cliente Corregido SL" };
    const correction = await withTransaction(suite.db, (tx) =>
      recordCustomerCorrection(tx, backend(), {
        origin: deviceOrigin(node.deviceId),
        operationDescription: "Food and drink",
        nodeId: node.nodeId,
        seriesId: seriesId(fullCorrectiveId),
        correctsSaleId: original.saleId,
        counterparty: corrected,
        recipientAddress: "4 Main Street, 28013 Madrid, Spain",
        authz: { managementSessionId: token },
        clock: { ...steadyClock, now: () => ({ ...steadyClock.now(), instant: at }) },
      }),
    );
    await suite.db
      .update(verifactuSubmissions)
      .set({ estado: fix, codigoError: codigo })
      .where(eq(verifactuSubmissions.registroId, correction.fiscal.recordId));
    const caseRegistroId = await answerOriginal(original.registroId, at);

    const res = await send({ ...body, caseRegistroId, registroId: original.registroId });
    expect(res.status).toBe(200);
    const result = (await res.json()) as { saleId: string; registroId: string };
    const after = await snapshot();
    expect(after.records.at(-1)).toMatchObject({
      id: result.registroId,
      tipoFactura: "R4",
      tipoRectificativa: "S",
      destinatarios: {
        IDDestinatario: [{ NombreRazon: "Cliente Corregido SL", NIF: CUSTOMER.taxId }],
      },
    });
    expect(after.sales.find((row) => row.id === result.saleId)).toMatchObject({
      correctsSaleId: original.saleId,
      replacesOriginal: true,
      counterpartyLegalName: "Cliente Corregido SL",
      counterpartyAddress: "4 Main Street, 28013 Madrid, Spain",
    });
    const { rows } = await suite.db.execute<Record<string, unknown>>(
      sql`select * from verifactu_records where id = ${result.registroId}`,
    );
    expect(validate(fromRegistroRow(decodeRegistroRow(rows[0]!)), { now: TODAY })).toEqual([]);
    expect((await withTransaction(suite.db, (tx) => verifyChain(tx, node.nodeId))).issues).toEqual(
      [],
    );
  });
});

it("refuses a full invoice when the business has no registered address, using no number", async () => {
  const original = await refusedOriginal(undefined, { customer: CUSTOMER });
  await suite.db.update(taxpayer).set({ taxpayerDomicile: " " });
  await refuses(
    { ...body, caseRegistroId: original.caseRegistroId, registroId: original.registroId },
    "fiscal.taxpayer_domicile_missing",
    409,
  );
});

it("refuses an exchanged ticket (F3) with full-invoice replacement switched on", async () => {
  const ticket = await refusedOriginal(undefined, { codigo: "1100" });
  const id = await seedSale(suite.db, node, 501);
  const exchanged = await withTransaction(suite.db, async (tx) => {
    const [substituted] = await tx
      .select()
      .from(verifactuRecords)
      .where(eq(verifactuRecords.id, ticket.registroId));
    const pending = altaFor(node, id, 501, 6, "preproduction");
    const appended = await appendToChain(tx, node.nodeId, {
      ...pending,
      input: {
        ...pending.input,
        TipoFactura: "F3",
        FacturasSustituidas: [
          {
            IDEmisorFactura: substituted!.idEmisorFactura,
            NumSerieFactura: substituted!.numSerieFactura,
            FechaExpedicionFactura: new Date("2026-03-01T00:00:00+01:00"),
          },
        ],
        Destinatarios: {
          IDDestinatario: [{ NombreRazon: CUSTOMER.legalName, NIF: CUSTOMER.taxId }],
        },
      },
    });
    const recorded = { recordId: appended.id };
    await tx
      .insert(verifactuSubmissions)
      .values({ registroId: recorded.recordId, estado: "rechazado", codigoError: "1112" });
    const filingCase = await openFilingCase(tx, {
      registroId: recorded.recordId,
      cause: "fiscal.registro_rechazado",
      evidence: { codigo: 1112, mensaje: null, csv: null },
      now: TODAY,
    });
    return { registroId: recorded.recordId, caseRegistroId: filingCase.registroId };
  });
  const [record] = await suite.db
    .select({ tipoFactura: verifactuRecords.tipoFactura })
    .from(verifactuRecords)
    .where(eq(verifactuRecords.id, exchanged.registroId));
  expect(record).toEqual({ tipoFactura: "F3" });
  await refuses({ ...body, ...exchanged }, "fiscal.remedy_invalid");
});

it("refuses while the start's time check holds", async () => {
  confirmed = false;
  await refuses(body, "clock.unconfirmed", 409);
});

it("replaces an original that already has a partial refund at its whole amount, leaving that refund's record as it was", async () => {
  const refund = await withTransaction(suite.db, async (tx) => {
    const [original] = await tx
      .select({ saleId: verifactuRecords.saleId })
      .from(verifactuRecords)
      .where(eq(verifactuRecords.id, body.registroId as string));
    return recordCorrection(tx, backend(), {
      origin: jobOrigin("operator_script"),
      nodeId: node.nodeId,
      seriesId: seriesId(correctiveId),
      correctsSaleId: brandSaleId(original!.saleId),
      total: "-6.05",
      operationDescription: "Refund one coffee",
      lines: [
        {
          lineNo: 1,
          name: "Coffee",
          descriptions: { en: "Coffee" },
          quantity: "-1",
          unitPrice: "5.00",
          vatRate: "21.00",
          lineTotal: "-5.00",
        },
      ],
      authz: { managementSessionId: token },
      clock: generation.clock,
    });
  });
  const before = await snapshot();
  const refused = before.records.find((row) => row.id === body.registroId)!;
  const earlier = before.records.find((row) => row.id === refund.fiscal.recordId)!;
  // The refund restates the original as 6.05.
  expect(earlier).toMatchObject({
    tipoFactura: "R5",
    tipoRectificativa: "S",
    numSerieFactura: "R/1",
    importeTotal: "6.05",
    importeRectificacion: { BaseRectificada: "10.00", CuotaRectificada: "2.10" },
    facturasRectificadas: {
      IDFacturaRectificada: [expect.objectContaining({ NumSerieFactura: refused.numSerieFactura })],
    },
  });
  const res = await send();
  expect(res.status).toBe(200);
  const result = (await res.json()) as { saleId: string; registroId: string };
  const after = await snapshot();
  expect(after.records).toHaveLength(before.records.length + 1);
  expect(after.records.find((row) => row.id === earlier.id)).toEqual(earlier);
  expect(after.records.find((row) => row.id === refused.id)).toEqual(refused);
  expect(after.records.at(-1)).toMatchObject({
    id: result.registroId,
    saleId: result.saleId,
    tipoFactura: "R5",
    tipoRectificativa: "S",
    numSerieFactura: "R/2",
    importeTotal: "12.10",
    importeRectificacion: { BaseRectificada: "0.00", CuotaRectificada: "0.00" },
    anteriorHuella: earlier.huella,
    facturasRectificadas: {
      IDFacturaRectificada: [
        {
          IDEmisorFactura: refused.idEmisorFactura,
          NumSerieFactura: refused.numSerieFactura,
          FechaExpedicionFactura: "01-03-2026",
        },
      ],
    },
  });
  expect(after.sales.find((row) => row.id === result.saleId)).toMatchObject({
    correctsSaleId: refused.saleId,
    replacesOriginal: true,
    total: 1210,
  });
  expect((await withTransaction(suite.db, (tx) => verifyChain(tx, node.nodeId))).issues).toEqual(
    [],
  );
});

it("replaces a full invoice a give-back restated at the original's figures with nothing rectified, and files the next give-back by differences naming the replacement", async () => {
  const original = await refusedOriginal(undefined, { customer: CUSTOMER });
  const giveBack = (total: string, name: string, unitPrice: string) =>
    withTransaction(suite.db, (tx) =>
      recordCorrection(tx, backend(), {
        origin: jobOrigin("operator_script"),
        nodeId: node.nodeId,
        seriesId: seriesId(fullCorrectiveId),
        correctsSaleId: brandSaleId(original.saleId),
        fullInvoice: true,
        total,
        operationDescription: "Give-back",
        lines: [
          {
            lineNo: 1,
            name,
            descriptions: { en: name },
            quantity: "-1",
            unitPrice,
            vatRate: "21.00",
            lineTotal: `-${unitPrice}`,
          },
        ],
        authz: { managementSessionId: token },
        clock: generation.clock,
      }),
    );
  const restated = await giveBack("-6.05", "Coffee", "5.00");
  const before = await snapshot();
  const refused = before.records.find((row) => row.id === original.registroId)!;
  const naming = (numSerieFactura: string) => ({
    IDFacturaRectificada: [
      {
        IDEmisorFactura: refused.idEmisorFactura,
        NumSerieFactura: numSerieFactura,
        FechaExpedicionFactura: "01-03-2026",
      },
    ],
  });
  const restatement = before.records.find((row) => row.id === restated.fiscal.recordId)!;
  expect(restatement).toMatchObject({
    tipoFactura: "R1",
    tipoRectificativa: "S",
    numSerieFactura: "RF/1",
    importeTotal: "6.05",
    importeRectificacion: { BaseRectificada: "10.00", CuotaRectificada: "2.10" },
    facturasRectificadas: naming(refused.numSerieFactura),
  });

  const res = await send({
    ...body,
    caseRegistroId: original.caseRegistroId,
    registroId: original.registroId,
  });
  expect(res.status).toBe(200);
  const result = (await res.json()) as { saleId: string; registroId: string };
  const after = await snapshot();
  expect(after.records).toHaveLength(before.records.length + 1);
  expect(after.records.find((row) => row.id === restatement.id)).toEqual(restatement);
  // AEAT never counted the refused F1: the restatement adds 6.05 - 12.10 and the replacement
  // 12.10 - 0.00, so, if AEAT accepted the restatement, it holds the restated 6.05.
  expect(after.records.at(-1)).toMatchObject({
    id: result.registroId,
    tipoFactura: "R4",
    tipoRectificativa: "S",
    numSerieFactura: "RF/2",
    importeTotal: "12.10",
    cuotaTotal: "2.10",
    importeRectificacion: { BaseRectificada: "0.00", CuotaRectificada: "0.00" },
    destinatarios: refused.destinatarios,
    facturasRectificadas: naming(refused.numSerieFactura),
  });

  const later = await giveBack("-1.21", "Goodwill", "1.00");
  const filed = (await snapshot()).records.find((row) => row.id === later.fiscal.recordId)!;
  expect(filed).toMatchObject({
    tipoFactura: "R1",
    tipoRectificativa: "I",
    numSerieFactura: "RF/3",
    importeTotal: "-1.21",
    importeRectificacion: null,
    destinatarios: refused.destinatarios,
    facturasRectificadas: naming("RF/2"),
  });
  // 6.05 - 1.21 left, as AEAT counts it: a give-back of more is refused.
  await expect(giveBack("-6.05", "Coffee", "5.00")).rejects.toMatchObject({
    code: "sale.correction_exceeds_total",
    params: { remaining: "4.84", correction: "-6.05" },
  });
  expect((await withTransaction(suite.db, (tx) => verifyChain(tx, node.nodeId))).issues).toEqual(
    [],
  );
});

it("refuses when this node has no live corrective series", async () => {
  await suite.db
    .update(invoiceSeries)
    .set({ retiredAt: TODAY })
    .where(eq(invoiceSeries.id, correctiveId));
  await refuses(body, "series.no_corrective_for_node", 409);
});

it("refuses a full invoice when this node has no live full-invoice corrective series", async () => {
  const original = await refusedOriginal(undefined, { customer: CUSTOMER });
  await suite.db
    .update(invoiceSeries)
    .set({ retiredAt: TODAY })
    .where(eq(invoiceSeries.id, fullCorrectiveId));
  await refuses(
    { ...body, caseRegistroId: original.caseRegistroId, registroId: original.registroId },
    "series.no_full_corrective_for_node",
    409,
  );
});

it.each([
  ["missing", undefined],
  ["not a string", 20260228],
  ["blank", ""],
  ["in another format", "28-02-2026"],
  ["with a time", "2026-02-28T00:00:00Z"],
  ["not a calendar day", "2026-02-30"],
  ["after today", "2026-03-02"],
  ["many years back", "1999-01-01"],
  ["one day more than twenty years before today", "2006-02-28"],
])("refuses an operation date %s, using no number", async (_label, operationDate) => {
  const before = await snapshot();
  const res = await send({ ...body, operationDate });
  expect(res.status).toBe(400);
  expect(await res.json()).toEqual({
    error: { code: "fiscal.operation_date_invalid", params: { field: "operationDate" } },
  });
  expect(await snapshot()).toEqual(before);
});

it("refuses an operation date after the refused invoice's own date, though not after today", async () => {
  instant = new Date("2026-03-03T12:00:00Z");
  await refuses({ ...body, operationDate: "2026-03-02" }, "fiscal.operation_date_invalid");
  // Control: the refused invoice's own date is accepted.
  const res = await send({ ...body, operationDate: "2026-03-01" });
  expect(res.status).toBe(200);
});

it("accepts an operation date exactly twenty years before today", async () => {
  const res = await send({ ...body, operationDate: "2006-03-01" });
  expect(res.status).toBe(200);
  const { registroId } = (await res.json()) as { registroId: string };
  const [record] = await suite.db
    .select()
    .from(verifactuRecords)
    .where(eq(verifactuRecords.id, registroId));
  expect(record).toMatchObject({ fechaOperacion: "2006-03-01" });
});

it("measures today in the venue's zone, from the clock reading that dates the replacement", async () => {
  // 23:30 UTC on 28 February is 00:30 on 1 March in Madrid.
  instant = new Date("2026-02-28T23:30:00Z");
  const original = await refusedOriginal(new Date("2026-02-28T23:20:00Z"));
  const res = await send({
    ...body,
    caseRegistroId: original.caseRegistroId,
    registroId: original.registroId,
    operationDate: "2026-03-01",
  });
  expect(res.status).toBe(200);
});

it("chains the replacement after a refused original stamped tomorrow, the newest record in the chain", async () => {
  const tomorrow = await refusedOriginal(new Date("2026-03-02T09:00:00Z"));
  const before = await snapshot();
  expect(before.head.ultimoRegistroId).toBe(tomorrow.registroId);
  // The refused invoice's own day, which is after today.
  await refuses(
    {
      ...body,
      caseRegistroId: tomorrow.caseRegistroId,
      registroId: tomorrow.registroId,
      actionKey: "replace-tomorrow",
      operationDate: "2026-03-02",
    },
    "fiscal.operation_date_invalid",
  );
  const res = await send({
    ...body,
    caseRegistroId: tomorrow.caseRegistroId,
    registroId: tomorrow.registroId,
    actionKey: "replace-tomorrow",
  });
  expect(res.status).toBe(200);
  const { registroId } = (await res.json()) as { registroId: string };
  const after = await snapshot();
  expect(after.records).toHaveLength(before.records.length + 1);
  expect(after.records.at(-1)).toMatchObject({
    id: registroId,
    tipoFactura: "R5",
    tipoRectificativa: "S",
    fechaExpedicionFactura: "2026-03-01",
    fechaOperacion: "2026-02-28",
    anteriorHuella: before.records.at(-1)!.huella,
    facturasRectificadas: {
      IDFacturaRectificada: [expect.objectContaining({ FechaExpedicionFactura: "02-03-2026" })],
    },
  });
  expect((await withTransaction(suite.db, (tx) => verifyChain(tx, node.nodeId))).issues).toEqual(
    [],
  );
});

describe("a receipt's credit refused 1112", () => {
  const SALE_DAY = new Date("2026-02-28T12:00:00Z");

  /** A receipt of 28 February made a full invoice today; its credit refused 1112 with its case open,
   * and its full invoice and the receipt left as `invoiceEstado` and `receiptEstado` say. */
  async function refusedCredit(
    invoiceEstado: "pendiente" | "rechazado" | "aceptado" | "aceptado_con_errores",
    {
      receiptEstado = "aceptado" as "rechazado" | "aceptado",
      workingOrderId = undefined as string | undefined,
    } = {},
  ) {
    const found = await withTransaction(suite.db, (tx) =>
      refusedReceiptCredit(tx, {
        backend: backend(),
        node,
        operatorId: personId,
        reissueClock: generation.clock,
        soldAt: SALE_DAY,
        caseOpenedAt: TODAY,
        invoiceEstado,
        receiptEstado,
        workingOrderId,
      }),
    );
    return { ...found, receiptNumber: found.receiptRecord.numSerieFactura };
  }

  const replaceCredit = (registroId: string) =>
    send({ ...body, caseRegistroId: registroId, registroId, actionKey: "replace-credit" });

  const refusesCreditReplacement = (registroId: string) =>
    refuses(
      { ...body, caseRegistroId: registroId, registroId, actionKey: "replace-credit" },
      "fiscal.remedy_invalid",
    );

  const accept = (registroId: string) =>
    suite.db
      .update(verifactuSubmissions)
      .set({ estado: "aceptado" })
      .where(eq(verifactuSubmissions.registroId, registroId));

  /** Opens the refused full invoice's case and replaces it; the replacement's record id, left
   * pending. */
  async function replaceInvoice(invoiceId: string) {
    await withTransaction(suite.db, (tx) =>
      openFilingCase(tx, {
        registroId: invoiceId,
        cause: "fiscal.registro_rechazado",
        evidence: { codigo: 1112, mensaje: null, csv: null },
        now: TODAY,
      }),
    );
    const fixed = await send({
      ...body,
      caseRegistroId: invoiceId,
      registroId: invoiceId,
      actionKey: "replace-invoice",
    });
    expect(fixed.status).toBe(200);
    return ((await fixed.json()) as { registroId: string }).registroId;
  }

  /** Appends a cancellation of `registroId` after every record and leaves it accepted. */
  async function acceptedCancellationOf(registroId: string) {
    const records = await suite.db.select().from(verifactuRecords);
    const cancellation = await appendCancellation(
      suite.db,
      registroId,
      Math.max(...records.map((row) => row.secuencia)) + 1,
    );
    await accept(cancellation);
  }

  async function caseOf(registroId: string) {
    const overview = await withTransaction(suite.db, (tx) =>
      readFilingOverview(tx, { nodeId: null, limit: null }),
    );
    return overview.cases.find((each) => each.registroId === registroId)!;
  }

  it.each(["rechazado", "pendiente"] as const)(
    "offers no fix and refuses the replacement while the full invoice is %s, writing nothing",
    async (invoiceEstado) => {
      const { credit, invoice, receiptNumber } = await refusedCredit(invoiceEstado);
      const found = await caseOf(credit.id);
      expect(found.receiptCredit).toBe(true);
      expect(found.receiptAndInvoiceHeld).toBe(false);
      expect(found.creditOf).toEqual({
        receipt: receiptNumber,
        invoice: invoice.numSerieFactura,
      });
      expect(putRightFor(found)).toEqual({ kind: "none", why: "credit" });
      await refusesCreditReplacement(credit.id);
    },
  );

  it.each(["aceptado", "aceptado_con_errores"] as const)(
    "replaces the credit with an R5 'S' of its own negative figures and lines once the full invoice is %s",
    async (invoiceEstado) => {
      const { credit, creditSaleId } = await refusedCredit(invoiceEstado);
      const found = await caseOf(credit.id);
      expect(found.receiptAndInvoiceHeld).toBe(true);
      expect(putRightFor(found)).toEqual({ kind: "replacement-invoice" });

      const res = await replaceCredit(credit.id);
      expect(res.status).toBe(200);
      const result = (await res.json()) as { saleId: string; registroId: string };
      const [record] = await suite.db
        .select()
        .from(verifactuRecords)
        .where(eq(verifactuRecords.id, result.registroId));
      expect(record).toMatchObject({
        tipoFactura: "R5",
        tipoRectificativa: "S",
        fechaOperacion: "2026-02-28",
        importeTotal: "-12.10",
        cuotaTotal: credit.cuotaTotal,
        desglose: credit.desglose,
        importeRectificacion: { BaseRectificada: "0.00", CuotaRectificada: "0.00" },
        destinatarios: null,
        facturasRectificadas: {
          IDFacturaRectificada: [
            expect.objectContaining({ NumSerieFactura: credit.numSerieFactura }),
          ],
        },
      });
      expect(credit.importeTotal).toBe("-12.10");
      const [replacement] = await suite.db.select().from(sales).where(eq(sales.id, result.saleId));
      expect(replacement).toMatchObject({
        correctsSaleId: creditSaleId,
        replacesOriginal: true,
        supplyDay: "2026-02-28",
        total: -1210,
      });
      const linesOf = async (id: string) =>
        (await suite.db.select().from(saleLines).where(eq(saleLines.saleId, id))).map(
          ({ name, quantity, unitPrice, vatRate, lineTotal, lineGross }) => ({
            name,
            quantity,
            unitPrice,
            vatRate,
            lineTotal,
            lineGross,
          }),
        );
      expect(await linesOf(result.saleId)).toEqual(await linesOf(creditSaleId));
      expect(await linesOf(creditSaleId)).toHaveLength(1);
    },
  );

  it("replaces the credit once the full invoice is accepted, with full-invoice replacement switched off", async () => {
    enabledRemedies = new Set(["record-correction", "replacement-invoice"]);
    const { credit } = await refusedCredit("aceptado");
    expect((await replaceCredit(credit.id)).status).toBe(200);
  });

  it("replaces the credit once the full invoice's own replacement is accepted", async () => {
    const { credit, invoice } = await refusedCredit("rechazado");
    const invoiceReplacement = await replaceInvoice(invoice.id);
    expect((await caseOf(credit.id)).receiptAndInvoiceHeld).toBe(false);

    await accept(invoiceReplacement);
    const found = await caseOf(credit.id);
    expect(found.receiptAndInvoiceHeld).toBe(true);
    expect(putRightFor(found)).toEqual({ kind: "replacement-invoice" });
    expect((await replaceCredit(credit.id)).status).toBe(200);
  });

  it("refuses replacing the credit while the bill of the receipt it was made from is reopened, writing nothing", async () => {
    const billId = await placedBill(suite.db, node);
    const { credit, invoiceSaleId } = await refusedCredit("aceptado", { workingOrderId: billId });
    await reopenBill(suite.db, { billId, versionId: invoiceSaleId, staffId: personId });
    const before = await snapshot();
    const res = await replaceCredit(credit.id);
    expect({ status: res.status, json: await res.json() }).toMatchObject({
      status: 409,
      json: { error: { code: "bill.reopened", params: { workingOrderId: billId } } },
    });
    expect(await snapshot()).toEqual(before);
    const cases = await withTransaction(suite.db, (tx) => listFilingCases(tx));
    expect(cases.find((each) => each.registroId === credit.id)?.status).toBe("open");
  });

  it("refuses replacing the full invoice while the bill of the receipt it was made from is reopened, writing nothing", async () => {
    const billId = await placedBill(suite.db, node);
    const { invoice, invoiceSaleId } = await refusedCredit("rechazado", { workingOrderId: billId });
    await reopenBill(suite.db, { billId, versionId: invoiceSaleId, staffId: personId });
    await withTransaction(suite.db, (tx) =>
      openFilingCase(tx, {
        registroId: invoice.id,
        cause: "fiscal.registro_rechazado",
        evidence: { codigo: 1112, mensaje: null, csv: null },
        now: TODAY,
      }),
    );
    const before = await snapshot();
    const res = await send({
      ...body,
      caseRegistroId: invoice.id,
      registroId: invoice.id,
      actionKey: "replace-invoice",
    });
    expect({ status: res.status, json: await res.json() }).toMatchObject({
      status: 409,
      json: { error: { code: "bill.reopened", params: { workingOrderId: billId } } },
    });
    expect(await snapshot()).toEqual(before);
  });

  it("offers no fix and refuses the replacement while the receipt is refused, though the full invoice is accepted", async () => {
    const { credit } = await refusedCredit("aceptado", { receiptEstado: "rechazado" });
    const found = await caseOf(credit.id);
    expect(found.receiptAndInvoiceHeld).toBe(false);
    expect(putRightFor(found)).toEqual({ kind: "none", why: "credit" });
    await refusesCreditReplacement(credit.id);
  });

  it("replaces the credit once the refused receipt's own replacement is accepted", async () => {
    const { credit, receiptRecord } = await refusedCredit("aceptado", {
      receiptEstado: "rechazado",
    });
    await withTransaction(suite.db, (tx) =>
      openFilingCase(tx, {
        registroId: receiptRecord.id,
        cause: "fiscal.registro_rechazado",
        evidence: { codigo: 1112, mensaje: null, csv: null },
        now: TODAY,
      }),
    );
    const fixed = await send({
      ...body,
      caseRegistroId: receiptRecord.id,
      registroId: receiptRecord.id,
      actionKey: "replace-receipt",
    });
    expect(fixed.status).toBe(200);
    const { registroId: receiptReplacement } = (await fixed.json()) as { registroId: string };
    expect((await caseOf(credit.id)).receiptAndInvoiceHeld).toBe(false);

    await accept(receiptReplacement);
    const found = await caseOf(credit.id);
    expect(found.receiptAndInvoiceHeld).toBe(true);
    expect(putRightFor(found)).toEqual({ kind: "replacement-invoice" });
    expect((await replaceCredit(credit.id)).status).toBe(200);
  });

  it("refuses the replacement once the accepted full invoice has a cancellation", async () => {
    const { credit, invoice } = await refusedCredit("aceptado");
    await acceptedCancellationOf(invoice.id);
    const found = await caseOf(credit.id);
    expect(found.receiptAndInvoiceHeld).toBe(false);
    expect(putRightFor(found)).toEqual({ kind: "none", why: "credit" });
    await refusesCreditReplacement(credit.id);
  });

  it("refuses the replacement once the full invoice's accepted replacement has a cancellation", async () => {
    const { credit, invoice } = await refusedCredit("rechazado");
    const invoiceReplacement = await replaceInvoice(invoice.id);
    await accept(invoiceReplacement);
    expect((await caseOf(credit.id)).receiptAndInvoiceHeld).toBe(true);

    await acceptedCancellationOf(invoiceReplacement);
    const found = await caseOf(credit.id);
    expect(found.receiptAndInvoiceHeld).toBe(false);
    expect(putRightFor(found)).toEqual({ kind: "none", why: "credit" });
    await refusesCreditReplacement(credit.id);
  });

  it("refuses the replacement while the full invoice's newest version is pending, though an earlier one was accepted", async () => {
    const { credit, invoice } = await refusedCredit("aceptado");
    const records = await suite.db.select().from(verifactuRecords);
    await appendCorrection(
      suite.db,
      invoice.id,
      Math.max(...records.map((row) => row.secuencia)) + 1,
    );
    expect((await caseOf(credit.id)).receiptAndInvoiceHeld).toBe(false);
    await refusesCreditReplacement(credit.id);
  });
});

describe("the host's replacement email", () => {
  let sendCalls: { saleId: string; replacedSaleId: string; personId: string | null }[];
  let sentCalls: string[];
  let seenInTransaction: unknown[];
  /** Sales the fake send finished handing over, which the fake read answers from. */
  let delivered: string[];

  beforeEach(() => {
    sendCalls = [];
    sentCalls = [];
    seenInTransaction = [];
    delivered = [];
    delivery = {
      async sendReplacement(tx: Transaction, input) {
        sendCalls.push(input);
        const [record] = await tx
          .select({ id: verifactuRecords.id, tipoFactura: verifactuRecords.tipoFactura })
          .from(verifactuRecords)
          .where(eq(verifactuRecords.saleId, input.saleId));
        const event = await caseEventByActionKey(tx, "replace-1");
        seenInTransaction.push({
          tipoFactura: record?.tipoFactura,
          resolvedBy: event?.kind === "resolved" ? event.remedyRegistroId : undefined,
          recordId: record?.id,
        });
        delivered.push(input.saleId);
      },
      async replacementSent(_tx, saleId) {
        sentCalls.push(saleId);
        return delivered.includes(saleId) ? "email" : null;
      },
    };
  });

  /** A full invoice AEAT refused 1112, with its case open. */
  const refusedFullInvoice = () => refusedOriginal(undefined, { customer: CUSTOMER });

  const sendFor = (original: { registroId: string; caseRegistroId: string }) =>
    send({ ...body, caseRegistroId: original.caseRegistroId, registroId: original.registroId });

  it("hands a full invoice's replacement to the host once, with the person, and answers what the host says was sent", async () => {
    const original = await refusedFullInvoice();
    const res = await sendFor(original);
    expect(res.status).toBe(200);
    const result = (await res.json()) as { saleId: string; registroId: string; sent: unknown };
    const [record] = await suite.db
      .select({ tipoFactura: verifactuRecords.tipoFactura })
      .from(verifactuRecords)
      .where(eq(verifactuRecords.id, result.registroId));
    expect(record).toEqual({ tipoFactura: "R4" });
    expect(sendCalls).toEqual([
      { saleId: result.saleId, replacedSaleId: original.saleId, personId },
    ]);
    expect(seenInTransaction).toEqual([
      { tipoFactura: "R4", resolvedBy: result.registroId, recordId: result.registroId },
    ]);
    expect(sentCalls).toEqual([result.saleId]);
    expect(result.sent).toBe("email");
  });

  it("answers a first request with what the host says, even when that is nothing", async () => {
    delivery!.replacementSent = async (_tx, saleId) => {
      sentCalls.push(saleId);
      return null;
    };
    const res = await sendFor(await refusedFullInvoice());
    expect(res.status).toBe(200);
    const result = (await res.json()) as { saleId: string; sent: unknown };
    expect(sendCalls).toHaveLength(1);
    expect(sentCalls).toEqual([result.saleId]);
    expect(result.sent).toBeNull();
  });

  it("answers a repeat from the host's record without handing the replacement over again", async () => {
    const original = await refusedFullInvoice();
    const first = (await (await sendFor(original)).json()) as { saleId: string };
    let answer: "email" | null = null;
    delivery!.replacementSent = async (_tx, saleId) => {
      sentCalls.push(saleId);
      return answer;
    };
    const replay = await sendFor(original);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual({ ...first, sent: null });
    answer = "email";
    expect(await (await sendFor(original)).json()).toEqual({ ...first, sent: "email" });
    expect(sendCalls).toHaveLength(1);
    expect(sentCalls).toEqual([first.saleId, first.saleId, first.saleId]);
  });

  it("hands a receipt's replacement to the host once too, and answers what it says was sent, first time and on a repeat", async () => {
    const [receipt] = await suite.db
      .select({ saleId: verifactuRecords.saleId })
      .from(verifactuRecords)
      .where(eq(verifactuRecords.id, body.registroId as string));
    const first = await send();
    expect(first.status).toBe(200);
    const result = (await first.json()) as { saleId: string; sent: unknown };
    expect(result.sent).toBe("email");
    expect(await (await send()).json()).toEqual(result);
    expect(sendCalls).toEqual([
      { saleId: result.saleId, replacedSaleId: receipt!.saleId, personId },
    ]);
    expect(sentCalls).toEqual([result.saleId, result.saleId]);
  });

  it("answers that nothing was sent when the host has no replacement email", async () => {
    delivery = undefined;
    const res = await sendFor(await refusedFullInvoice());
    expect(res.status).toBe(200);
    expect(((await res.json()) as { sent: unknown }).sent).toBeNull();
  });

  it("keeps the replacement and the case's resolution when the host's send throws, undoing only what the send wrote", async () => {
    const original = await refusedFullInvoice();
    delivery!.sendReplacement = async (tx, input) => {
      sendCalls.push(input);
      await recordCaseEvent(tx, {
        caseRegistroId: original.caseRegistroId,
        actionKey: "written-by-the-send",
        kind: "note",
        personId: input.personId!,
        action: "written before the send failed",
        now: TODAY,
      });
      throw new AppError("fiscal.remedy_invalid", { registroId: original.registroId });
    };
    const res = await sendFor(original);
    expect(res.status).toBe(200);
    const result = (await res.json()) as { saleId: string; registroId: string; sent: unknown };
    expect(result.sent).toBeNull();
    const [record] = await suite.db
      .select({ tipoFactura: verifactuRecords.tipoFactura })
      .from(verifactuRecords)
      .where(eq(verifactuRecords.id, result.registroId));
    expect(record).toEqual({ tipoFactura: "R4" });
    await withTransaction(suite.db, async (tx) => {
      expect(await caseEventByActionKey(tx, "replace-1")).toMatchObject({
        kind: "resolved",
        remedyRegistroId: result.registroId,
      });
      expect(await caseEventByActionKey(tx, "written-by-the-send")).toBeUndefined();
    });
    expect(sendCalls).toEqual([
      { saleId: result.saleId, replacedSaleId: original.saleId, personId },
    ]);
    expect(logs).toEqual([
      {
        level: "warn",
        event: "fiscal.replacement_send_failed",
        fields: { saleId: result.saleId, errorCode: "fiscal.remedy_invalid" },
      },
    ]);
  });

  it("answers that nothing was sent when reading how the replacement went throws, first time and on a repeat", async () => {
    const original = await refusedFullInvoice();
    delivery!.replacementSent = async (tx, saleId) => {
      sentCalls.push(saleId);
      await recordCaseEvent(tx, {
        caseRegistroId: original.caseRegistroId,
        actionKey: `written-by-the-read-${String(sentCalls.length)}`,
        kind: "note",
        personId,
        action: "written before the read failed",
        now: TODAY,
      });
      throw new Error("the host's record could not be read");
    };
    const first = await sendFor(original);
    expect(first.status).toBe(200);
    const result = (await first.json()) as { saleId: string; registroId: string; sent: unknown };
    expect(result.sent).toBeNull();
    const replay = await sendFor(original);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(result);
    await withTransaction(suite.db, async (tx) => {
      expect(await caseEventByActionKey(tx, "replace-1")).toMatchObject({
        kind: "resolved",
        remedyRegistroId: result.registroId,
      });
      expect(await caseEventByActionKey(tx, "written-by-the-read-1")).toBeUndefined();
      expect(await caseEventByActionKey(tx, "written-by-the-read-2")).toBeUndefined();
    });
    expect(sendCalls).toHaveLength(1);
    expect(logs).toEqual([
      {
        level: "warn",
        event: "fiscal.replacement_sent_unread",
        fields: { saleId: result.saleId, errorCode: "unknown" },
      },
      {
        level: "warn",
        event: "fiscal.replacement_sent_unread",
        fields: { saleId: result.saleId, errorCode: "unknown" },
      },
    ]);
  });
});
