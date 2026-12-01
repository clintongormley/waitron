import { seriesWithNextNumber } from "@waitron/db/testing/seed.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";
import { recordSale } from "@waitron/core";
import { invoiceSeries, sales, taxpayer, withTransaction, type Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { hashPin, registerModulePermissions, startManagementSession } from "@waitron/identity";
import type { ModuleRouteContext } from "@waitron/module";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { AppError, deviceOrigin, seriesId } from "@waitron/shared";
import { setFreshManagementSignIn } from "../test/fresh-management-sign-in.js";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { saleInput, steadyClock } from "../test/write-path-fixtures.js";
import { VerifactuBackend } from "./backend.js";
import { listFilingCases, openFilingCase } from "./filing-cases.js";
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
let sendCalls: { saleId: string; personId: string }[];
let sentCalls: string[];
let seats: Pick<ModuleRouteContext, "sendReplacement" | "replacementSent">;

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
  seats = {
    async sendReplacement(tx: Transaction, input) {
      expect(tx).toBeDefined();
      sendCalls.push(input);
    },
    async replacementSent(_tx, saleId) {
      sentCalls.push(saleId);
      return "email";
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

function send(registroId: string, actionKey = "replace-1") {
  const app = new Hono();
  mountRecordRemedies(app, { db: suite.db, recordGeneration: generation, ...seats }, () => {});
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
  expect(sendCalls).toEqual([{ saleId: result.saleId, personId }]);
  expect(sentCalls).toEqual([result.saleId]);
  expect(result.sent).toBe("email");
});

it("answers a repeat from the host's record without handing the replacement over again", async () => {
  const registroId = await refusedOriginal(CUSTOMER);
  const first = (await (await send(registroId)).json()) as { saleId: string };
  let answer: "email" | null = null;
  seats.replacementSent = async (_tx, saleId) => {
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
  seats = {};
  const registroId = await refusedOriginal(CUSTOMER);
  const res = await send(registroId);
  expect(res.status).toBe(200);
  expect(((await res.json()) as { sent: unknown }).sent).toBeNull();
});

it("undoes the whole put-right when the host's send throws, so a host's send must contain its own failures", async () => {
  const registroId = await refusedOriginal(CUSTOMER);
  seats.sendReplacement = () =>
    Promise.reject(new AppError("fiscal.remedy_invalid", { registroId }));
  const snapshot = async () => ({
    records: await suite.db.select().from(verifactuRecords),
    sales: await suite.db.select().from(sales),
    series: await suite.db.select(seriesWithNextNumber).from(invoiceSeries),
    events: await withTransaction(suite.db, async (tx) =>
      (await listFilingCases(tx)).flatMap((item) => item.events),
    ),
  });
  const before = await snapshot();
  const res = await send(registroId);
  expect(res.status).toBe(400);
  expect(await snapshot()).toEqual(before);
});
