import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";
import { recordSale } from "@waitron/core";
import { invoiceSeries, taxpayer, withTransaction, type Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { hashPin, registerModulePermissions, startManagementSession } from "@waitron/identity";
import type { ModuleRouteContext, ReplacementDelivery } from "@waitron/module";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { AppError, deviceOrigin, seriesId } from "@waitron/shared";
import { setFreshManagementSignIn } from "../test/fresh-management-sign-in.js";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { saleInput, steadyClock } from "../test/write-path-fixtures.js";
import { VerifactuBackend } from "./backend.js";
import { caseEventByActionKey, openFilingCase, recordCaseEvent } from "./filing-cases.js";
import { FISCAL_PERMISSIONS } from "./permissions.js";
import { mountRecordRemedies } from "./record-remedy-routes.js";
import { verifactuRecords } from "./schema/verifactu-records.js";
import { verifactuSubmissions } from "./schema/verifactu-submissions.js";
import { seedNode, type SeededNode } from "./testing/seed.js";

const suite = useVenueDb({ migrations: TEST_MIGRATIONS });
const TODAY = new Date("2026-03-01T12:07:00Z");
const CUSTOMER = { taxId: "B12345674", legalName: "Cliente SL", countryCode: "ES" };
let token: string;
let personId: string;
let node: SeededNode;
let generation: NonNullable<ModuleRouteContext["recordGeneration"]>;
let sendCalls: { saleId: string; replacedSaleId: string; personId: string }[];
let sentCalls: string[];
let seenInTransaction: unknown[];
/** Sales the fake send finished handing over, which the fake read answers from. */
let delivered: string[];
let logs: { level: string; event: string; fields: unknown }[];
let seats: ReplacementDelivery | undefined;

const backend = () =>
  new VerifactuBackend({
    db: suite.db,
    clock: steadyClock,
    environment: "preproduction",
    deploymentEnvironment: "preproduction",
  });

/** A simplified invoice (or, naming `customer`, a full one) AEAT refused 1112, and its open case. */
function refusedOriginal(customer: typeof CUSTOMER | null) {
  const at = new Date("2026-03-01T12:05:00Z");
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
        operationDescription: "Food and drink",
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
    await tx
      .update(verifactuSubmissions)
      .set({ estado: "rechazado", codigoError: "1112" })
      .where(eq(verifactuSubmissions.registroId, original.fiscal.recordId));
    await openFilingCase(tx, {
      registroId: original.fiscal.recordId,
      cause: "fiscal.registro_rechazado",
      evidence: { codigo: 1112, mensaje: null, csv: null },
      now: at,
    });
    return original.fiscal.recordId;
  });
}

beforeEach(async () => {
  registerModulePermissions(FISCAL_PERMISSIONS);
  node = await seedNode(suite.db);
  generation = {
    nodeId: node.nodeId,
    environment: "preproduction",
    clock: { ...steadyClock, now: () => ({ ...steadyClock.now(), instant: TODAY }) },
    requireClockConfirmed() {},
    requireWritable() {},
  };
  sendCalls = [];
  sentCalls = [];
  seenInTransaction = [];
  delivered = [];
  logs = [];
  seats = {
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
  await withTransaction(suite.db, async (tx) => {
    const [person] = await seedPersons(tx, {
      displayName: "Administrator",
      role: "admin",
      pinHash: hashPin("2468"),
    });
    personId = person!.id;
    token = (await startManagementSession(tx, { method: "password", personId })).token;
    await setFreshManagementSignIn(tx, token);
    await tx
      .insert(invoiceSeries)
      .values({ nodeId: node.nodeId, code: "R", purpose: "corrective" });
    await tx
      .insert(invoiceSeries)
      .values({ nodeId: node.nodeId, code: "RF", purpose: "full_corrective" });
  });
});

/** The sale whose record is `registroId`. */
async function saleOfRecord(registroId: string) {
  const [record] = await suite.db
    .select({ saleId: verifactuRecords.saleId })
    .from(verifactuRecords)
    .where(eq(verifactuRecords.id, registroId));
  return record!.saleId;
}

function send(registroId: string, actionKey = "replace-1") {
  const app = new Hono();
  mountRecordRemedies(
    app,
    { db: suite.db, recordGeneration: generation, replacementDelivery: seats },
    (level, event, fields) => logs.push({ level, event, fields }),
  );
  return app.request("/management-api/fiscal-records/remedy", {
    method: "POST",
    headers: { cookie: `${MANAGEMENT_COOKIE}=${token}`, "content-type": "application/json" },
    body: JSON.stringify({
      kind: "replacement-invoice",
      caseRegistroId: registroId,
      registroId,
      actionKey,
      reason: "AEAT refused the invoice for a future date",
      operationDate: "2026-02-28",
    }),
  });
}

it("hands a full invoice's replacement to the host once, with the person, and answers what the host says was sent", async () => {
  const registroId = await refusedOriginal(CUSTOMER);
  const res = await send(registroId);
  expect(res.status).toBe(200);
  const result = (await res.json()) as { saleId: string; registroId: string; sent: unknown };
  const [record] = await suite.db
    .select({ tipoFactura: verifactuRecords.tipoFactura })
    .from(verifactuRecords)
    .where(eq(verifactuRecords.id, result.registroId));
  expect(record).toEqual({ tipoFactura: "R4" });
  expect(sendCalls).toEqual([
    { saleId: result.saleId, replacedSaleId: await saleOfRecord(registroId), personId },
  ]);
  expect(seenInTransaction).toEqual([
    { tipoFactura: "R4", resolvedBy: result.registroId, recordId: result.registroId },
  ]);
  expect(sentCalls).toEqual([result.saleId]);
  expect(result.sent).toBe("email");
});

it("answers a first request with what the host says, even when that is nothing", async () => {
  seats!.replacementSent = async (_tx, saleId) => {
    sentCalls.push(saleId);
    return null;
  };
  const registroId = await refusedOriginal(CUSTOMER);
  const res = await send(registroId);
  expect(res.status).toBe(200);
  const result = (await res.json()) as { saleId: string; sent: unknown };
  expect(sendCalls).toHaveLength(1);
  expect(sentCalls).toEqual([result.saleId]);
  expect(result.sent).toBeNull();
});

it("answers a repeat from the host's record without handing the replacement over again", async () => {
  const registroId = await refusedOriginal(CUSTOMER);
  const first = (await (await send(registroId)).json()) as { saleId: string };
  let answer: "email" | null = null;
  seats!.replacementSent = async (_tx, saleId) => {
    sentCalls.push(saleId);
    return answer;
  };
  const replay = await send(registroId);
  expect(replay.status).toBe(200);
  expect(await replay.json()).toEqual({ ...first, sent: null });
  answer = "email";
  expect(await (await send(registroId)).json()).toEqual({ ...first, sent: "email" });
  expect(sendCalls).toHaveLength(1);
  expect(sentCalls).toEqual([first.saleId, first.saleId, first.saleId]);
});

it("hands a receipt's replacement to nobody and answers that nothing was sent, first time and on a repeat", async () => {
  const registroId = await refusedOriginal(null);
  const first = await send(registroId);
  expect(first.status).toBe(200);
  const result = (await first.json()) as { sent: unknown };
  expect(result.sent).toBeNull();
  expect(await (await send(registroId)).json()).toEqual(result);
  expect(sendCalls).toEqual([]);
  expect(sentCalls).toEqual([]);
});

it("answers that nothing was sent when the host has no seats", async () => {
  seats = undefined;
  const registroId = await refusedOriginal(CUSTOMER);
  const res = await send(registroId);
  expect(res.status).toBe(200);
  expect(((await res.json()) as { sent: unknown }).sent).toBeNull();
});

it("keeps the replacement and the case's resolution when the host's send throws, undoing only what the send wrote", async () => {
  const registroId = await refusedOriginal(CUSTOMER);
  seats!.sendReplacement = async (tx, input) => {
    sendCalls.push(input);
    await recordCaseEvent(tx, {
      caseRegistroId: registroId,
      actionKey: "written-by-the-send",
      kind: "note",
      personId: input.personId,
      action: "written before the send failed",
      now: TODAY,
    });
    throw new AppError("fiscal.remedy_invalid", { registroId });
  };
  const res = await send(registroId);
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
    { saleId: result.saleId, replacedSaleId: await saleOfRecord(registroId), personId },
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
  const registroId = await refusedOriginal(CUSTOMER);
  seats!.replacementSent = async (tx, saleId) => {
    sentCalls.push(saleId);
    await recordCaseEvent(tx, {
      caseRegistroId: registroId,
      actionKey: `written-by-the-read-${String(sentCalls.length)}`,
      kind: "note",
      personId,
      action: "written before the read failed",
      now: TODAY,
    });
    throw new Error("the host's record could not be read");
  };
  const first = await send(registroId);
  expect(first.status).toBe(200);
  const result = (await first.json()) as { saleId: string; registroId: string; sent: unknown };
  expect(result.sent).toBeNull();
  const replay = await send(registroId);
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
