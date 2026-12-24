import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { recordVoid } from "@waitron/core";
import {
  drawerOpens,
  invoiceSeries,
  printJobs,
  saleLines,
  saleSettlements,
  sales,
  saleVoids,
  refunds,
  tenders,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { registerModulePermissions, tillSessions } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { saleId as brandSaleId } from "@waitron/shared";
import { createFakeAeat } from "@waitron/verifactu/testing";
import { FISCAL_PERMISSIONS } from "@waitron/fiscal-verifactu/src/permissions.js";
import { readChainHead } from "@waitron/fiscal-verifactu/src/chain.js";
import { DEFAULT_SKIP_RETRY_MS, drain } from "@waitron/fiscal-verifactu/src/drain.js";
import { listFilingCases, openFilingCase } from "@waitron/fiscal-verifactu/src/filing-cases.js";
import { mountRecordRemedies } from "@waitron/fiscal-verifactu/src/record-remedy-routes.js";
import { REMEDY_KINDS, type RemedyKind } from "@waitron/fiscal-verifactu/src/record-remedy.js";
import { verifactuSubmissions } from "@waitron/fiscal-verifactu/src/schema/verifactu-submissions.js";
import { verifactuRecords } from "@waitron/fiscal-verifactu/src/schema/verifactu-records.js";
import { seedFixtureSif } from "@waitron/fiscal-verifactu/test/sif-fixture.js";
import { currentSif } from "@waitron/fiscal-verifactu/src/registro-sif.js";
import { verifyChain } from "@waitron/fiscal-verifactu/src/verify.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import { cashPayment, inTx, seatedWith, send } from "./testing/bill-venue.js";
import { refundableCancel } from "./testing/cancel-line.js";
import { provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";

const store = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const NOW = new Date("2026-11-02T12:00:00Z");
let venue: OrderVenue;
let billId: string;
let saleId: string;
let originalId: string;
let tenderId: string;

beforeEach(async () => {
  registerModulePermissions(FISCAL_PERMISSIONS);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  venue = await provisionOrderVenue(store.db);
  const { tabId } = await seatedWith(venue, "House salad");
  billId = tabId;
  expect(await cashPayment(venue, venue.cookie, billId, "12.00")).toMatchObject({ status: 200 });
  const [sale] = await store.db.select().from(sales).where(eq(sales.workingOrderId, billId));
  saleId = sale!.id;
  const [original] = await store.db
    .select()
    .from(verifactuRecords)
    .where(eq(verifactuRecords.saleId, saleId));
  originalId = original!.id;
  const [tender] = await store.db.select().from(tenders).where(eq(tenders.saleId, saleId));
  tenderId = tender!.id;
  await inTx(venue, (tx) => setFreshManagementSignIn(tx, venue.adminDashboard));
});

afterEach(() => vi.useRealTimers());

function remedy(
  body: Record<string, unknown>,
  enabled?: RemedyKind[],
  environment: "production" | "preproduction" = "preproduction",
) {
  const app = new Hono();
  mountRecordRemedies(
    app,
    {
      db: store.db,
      recordGeneration: {
        nodeId: venue.cfg.nodeId,
        environment,
        clock: venue.clock,
        requireClockConfirmed: () => {},
        requireWritable: () => {},
      },
    },
    () => {},
    enabled === undefined ? undefined : new Set(enabled),
  );
  return send(app, venue.adminDashboard, "POST", "/management-api/fiscal-records/remedy", body);
}

function refund(body: Record<string, unknown>) {
  return send(venue.app, venue.supervisorTill, "POST", `/api/transactions/${saleId}/refunds`, body);
}

async function accounting() {
  return inTx(venue, async (tx) => ({
    sales: await tx.select().from(sales).orderBy(sales.id),
    lines: await tx.select().from(saleLines).orderBy(saleLines.id),
    tenders: await tx.select().from(tenders).orderBy(tenders.id),
    settlements: await tx.select().from(saleSettlements).orderBy(saleSettlements.id),
    voids: await tx.select().from(saleVoids).orderBy(saleVoids.id),
    refunds: await tx.select().from(refunds).orderBy(refunds.id),
    drawers: await tx.select().from(drawerOpens).orderBy(drawerOpens.id),
    prints: await tx.select().from(printJobs).orderBy(printJobs.id),
    series: await tx.select().from(invoiceSeries).orderBy(invoiceSeries.id),
  }));
}

async function cancelAndRefund() {
  const [session] = await store.db
    .select()
    .from(tillSessions)
    .where(eq(tillSessions.personId, venue.supervisorId));
  const cancellationId = await refundableCancel(store.db, venue.cfg, billId, 1, venue.supervisorId);
  const refundBody = {
    submissionId: randomUUID(),
    tenderId,
    cancellationIds: [cancellationId],
    appliedAmount: "12.00",
    tipAmount: "0.00",
    reason: "Returned order",
  };
  const refunded = await refund(refundBody);
  expect(refunded).toMatchObject({
    status: 200,
    json: { state: "completed", appliedAmount: "12.00", tipAmount: "0.00" },
  });
  const cancelled = await inTx(venue, (tx) =>
    recordVoid(
      tx,
      venue.backend,
      brandSaleId(saleId),
      "Returned order",
      { sessionId: session!.id },
      venue.cfg.nodeId,
    ),
  );
  const facts = await accounting();
  expect(facts.voids).toMatchObject([
    { saleId, reason: "Returned order", voidedBy: venue.supervisorId },
  ]);
  expect(facts.refunds).toMatchObject([
    {
      saleId,
      tenderId,
      state: "completed",
      appliedAmount: 1200,
      tipAmount: 0,
      requestedBy: venue.supervisorId,
      authorizedBy: venue.supervisorId,
    },
  ]);
  expect(facts.drawers.map((row) => row.reason).sort()).toEqual(["bill_payment", "tender_refund"]);
  expect(facts.prints.filter((row) => row.kind === "drawer")).toHaveLength(2);
  return { cancellationId: cancelled.fiscal.recordId, refundBody, refunded, facts };
}

async function rejectOriginal(code = 1161) {
  await store.db
    .update(verifactuSubmissions)
    .set({ estado: "rechazado", codigoError: String(code) })
    .where(eq(verifactuSubmissions.registroId, originalId));
  return withTransaction(store.db, (tx) =>
    openFilingCase(tx, {
      registroId: originalId,
      cause: "fiscal.registro_rechazado",
      evidence: { codigo: code, mensaje: null, csv: null },
      now: NOW,
    }),
  );
}

async function fiscalFacts() {
  return withTransaction(store.db, async (tx) => ({
    records: await tx.select().from(verifactuRecords).orderBy(verifactuRecords.secuencia),
    deliveries: await tx
      .select()
      .from(verifactuSubmissions)
      .orderBy(verifactuSubmissions.registroId),
    cases: await listFilingCases(tx),
    head: await readChainHead(tx, venue.cfg.nodeId),
  }));
}

it("resolves a staff Cancel and refund followed by a test-built cancellation by filing the same held cancellation without returning money twice", async () => {
  const issued = await accounting();
  const { cancellationId, refundBody, refunded, facts } = await cancelAndRefund();
  const originalCase = await rejectOriginal();
  expect(facts.sales).toEqual(issued.sales);
  expect(facts.lines).toEqual(issued.lines);
  expect(facts.tenders).toEqual(issued.tenders);
  expect(facts.settlements).toEqual(issued.settlements);
  const aeat = createFakeAeat({ serverNow: NOW, tiempoEsperaInicial: 5 });
  const client = aeat.client();
  const submissions = vi.spyOn(client, "submit");
  const deps = {
    db: store.db,
    environment: "preproduction" as const,
    skipRetryMs: DEFAULT_SKIP_RETRY_MS,
    resolveClient: () => Promise.resolve(client),
  };
  expect((await drain(deps, NOW)).recordsAccepted).toBe(0);
  expect(aeat.stored()).toEqual([]);
  expect(submissions).not.toHaveBeenCalled();
  const [held] = await store.db
    .select()
    .from(verifactuSubmissions)
    .where(eq(verifactuSubmissions.registroId, cancellationId));
  expect(held).toMatchObject({ estado: "retenido", intentos: 1, enviadoEn: NOW });
  const cases = await withTransaction(store.db, (tx) => listFilingCases(tx));
  const heldCase = cases.find((row) => row.registroId === cancellationId)!;
  expect(heldCase).toMatchObject({ cause: "fiscal.anulacion_retenida", status: "open" });
  const corrected = await remedy(
    {
      kind: "record-correction",
      registroId: originalId,
      caseRegistroId: originalCase.registroId,
      actionKey: "correct-rejected-staff-sale",
      reason: "Synthetic correction before held cancellation",
      facts: { description: "Corrected restaurant service" },
    },
    ["record-correction", "release-held-cancellation"],
  );
  expect(corrected).toMatchObject({ status: 200 });
  expect((await drain(deps, NOW)).recordsAccepted).toBe(1);
  const immutable = await store.db
    .select()
    .from(verifactuRecords)
    .orderBy(verifactuRecords.secuencia);
  const head = await withTransaction(store.db, (tx) => readChainHead(tx, venue.cfg.nodeId));
  const request = {
    kind: "release-held-cancellation",
    registroId: cancellationId,
    caseRegistroId: heldCase.registroId,
    acceptedRegistroId: corrected.json.registroId,
    actionKey: "release-staff-cancellation",
    reason: "Accepted current original",
  };
  const [released, concurrent] = await Promise.all([
    remedy(request, ["release-held-cancellation"]),
    remedy(request, ["release-held-cancellation"]),
  ]);
  expect(concurrent).toEqual(released);
  expect(released).toMatchObject({ status: 200 });
  expect((await drain(deps, new Date(NOW.getTime() + 60_000))).recordsAccepted).toBe(1);
  expect(aeat.stored()).toMatchObject([{ tipo: "anulacion", estado: "Anulado" }]);
  expect(
    await remedy(Object.fromEntries(Object.entries(request).reverse()), [
      "release-held-cancellation",
    ]),
  ).toEqual(released);
  expect(await refund(refundBody)).toEqual(refunded);
  expect(await accounting()).toEqual(facts);
  expect(
    await store.db.select().from(verifactuRecords).orderBy(verifactuRecords.secuencia),
  ).toEqual(immutable);
  expect(await withTransaction(store.db, (tx) => readChainHead(tx, venue.cfg.nodeId))).toEqual(
    head,
  );
  const resolved = await withTransaction(store.db, (tx) => listFilingCases(tx));
  expect(resolved.find((row) => row.registroId === heldCase.registroId)).toMatchObject({
    status: "resolved",
    events: [{ kind: "resolved", remedyRegistroId: null }],
  });
  expect(
    (await withTransaction(store.db, (tx) => verifyChain(tx, venue.cfg.nodeId))).issues,
  ).toEqual([]);
});

it("preserves an unsuitable existing ordinary cancellation instead of generating an absent-original replacement or another refund", async () => {
  const { cancellationId, refundBody, refunded, facts } = await cancelAndRefund();
  const originalCase = await rejectOriginal();
  const aeat = createFakeAeat({ serverNow: NOW });
  await drain(
    {
      db: store.db,
      environment: "preproduction",
      skipRetryMs: DEFAULT_SKIP_RETRY_MS,
      resolveClient: () => Promise.resolve(aeat.client()),
    },
    NOW,
  );
  const before = await fiscalFacts();
  expect(before.deliveries.find((row) => row.registroId === cancellationId)).toMatchObject({
    estado: "retenido",
  });
  const refused = await remedy(
    {
      kind: "absent-original-cancellation",
      caseRegistroId: originalCase.registroId,
      registroId: originalId,
      actionKey: "unsuitable-existing-cancellation",
      reason: "Must not rewrite the held ordinary record",
    },
    ["absent-original-cancellation"],
  );
  expect(refused).toMatchObject({
    status: 400,
    json: { code: "fiscal.remedy_invalid" },
  });
  expect(await fiscalFacts()).toEqual(before);
  expect(await refund(refundBody)).toEqual(refunded);
  expect(await accounting()).toEqual(facts);
});

it.each(["pendiente", "enviando", "detenido"])(
  "keeps an existing staff refund and cancellation unchanged while the original outcome is unknown (%s)",
  async (state) => {
    const { cancellationId, refundBody, refunded, facts } = await cancelAndRefund();
    const originalCase = await rejectOriginal();
    await store.db
      .update(verifactuSubmissions)
      .set({ estado: state })
      .where(eq(verifactuSubmissions.registroId, originalId));
    const before = await fiscalFacts();
    for (const kind of ["record-correction", "absent-original-cancellation"] as const) {
      const refused = await remedy(
        {
          kind,
          caseRegistroId: originalCase.registroId,
          registroId: originalId,
          actionKey: `unknown-${kind}`,
          reason: "No known original outcome",
          ...(kind === "record-correction"
            ? { facts: { description: "Unproven correction" } }
            : {}),
        },
        [kind],
      );
      expect(refused).toMatchObject({
        status: 400,
        json: { code: "fiscal.remedy_invalid" },
      });
    }
    expect(before.records.find((row) => row.id === cancellationId)).toMatchObject({
      tipoRegistro: "anulacion",
    });
    expect(await fiscalFacts()).toEqual(before);
    expect(await refund(refundBody)).toEqual(refunded);
    expect(await accounting()).toEqual(facts);
  },
);

it.each(["fiscal.huella_divergente", "fiscal.duplicado_anulado"] as const)(
  "does not reinterpret %s as a known rejected invoice after a staff Cancel and refund and a test-built cancellation",
  async (cause) => {
    const { refundBody, refunded, facts } = await cancelAndRefund();
    await store.db
      .update(verifactuSubmissions)
      .set({ estado: "detenido", codigoError: "3000" })
      .where(eq(verifactuSubmissions.registroId, originalId));
    const filingCase = await withTransaction(store.db, (tx) =>
      openFilingCase(tx, {
        registroId: originalId,
        cause,
        evidence: { codigo: 3000, mensaje: null, csv: null },
        now: NOW,
      }),
    );
    const before = await fiscalFacts();
    for (const kind of ["record-correction", "absent-original-cancellation"] as const) {
      const refused = await remedy(
        {
          kind,
          caseRegistroId: filingCase.registroId,
          registroId: originalId,
          actionKey: `conflict-${kind}`,
          reason: "Ambiguous original identity",
          ...(kind === "record-correction" ? { facts: { description: "Unproven same sale" } } : {}),
        },
        [kind],
      );
      expect(refused).toMatchObject({
        status: 400,
        json: { code: "fiscal.remedy_invalid" },
      });
    }
    expect(await fiscalFacts()).toEqual(before);
    expect(await refund(refundBody)).toEqual(refunded);
    expect(await accounting()).toEqual(facts);
  },
);

it("releases the old chain's cancellation once a correction issued on another chain is accepted", async () => {
  const { cancellationId, refundBody, refunded, facts } = await cancelAndRefund();
  const originalCase = await rejectOriginal();
  const aeat = createFakeAeat({ serverNow: NOW });
  const deps = {
    db: store.db,
    environment: "preproduction" as const,
    skipRetryMs: DEFAULT_SKIP_RETRY_MS,
    resolveClient: () => Promise.resolve(aeat.client()),
  };
  await drain(deps, NOW);
  const heldCase = (await fiscalFacts()).cases.find((row) => row.registroId === cancellationId)!;
  await withTransaction(store.db, async (tx) => {
    const prior = await currentSif(tx, venue.cfg.nodeId);
    await seedFixtureSif(tx, {
      nodeId: venue.cfg.nodeId,
      nif: prior.nif,
      idSistemaInformatico: prior.idSistemaInformatico,
    });
  });
  const corrected = await remedy(
    {
      kind: "record-correction",
      caseRegistroId: originalCase.registroId,
      registroId: originalId,
      actionKey: "other-chain-correction",
      reason: "Synthetic new issuing chain",
      facts: { description: "Corrected restaurant service" },
    },
    ["record-correction", "release-held-cancellation"],
  );
  expect(corrected).toMatchObject({ status: 200 });
  expect((await drain(deps, NOW)).recordsAccepted).toBe(1);
  const before = await fiscalFacts();
  const held = before.records.find((row) => row.id === cancellationId)!;
  const correction = before.records.find((row) => row.id === corrected.json.registroId)!;
  expect(correction.sifId).not.toBe(held.sifId);
  expect(correction.saleId).toBe(held.saleId);
  expect(correction.numSerieFactura).toBe(held.numSerieFactura);
  expect(before.deliveries.find((row) => row.registroId === correction.id)).toMatchObject({
    estado: "aceptado",
  });
  const released = await remedy(
    {
      kind: "release-held-cancellation",
      caseRegistroId: heldCase.registroId,
      registroId: cancellationId,
      acceptedRegistroId: correction.id,
      actionKey: "other-chain-release",
      reason: "Correction accepted on the new issuing chain",
    },
    ["release-held-cancellation"],
  );
  expect(released).toMatchObject({ status: 200 });
  expect((await drain(deps, new Date(NOW.getTime() + 60_000))).recordsAccepted).toBe(1);
  expect(aeat.stored()).toMatchObject([{ tipo: "anulacion", estado: "Anulado" }]);
  const after = await fiscalFacts();
  expect(after.records).toEqual(before.records);
  expect(after.head).toEqual(before.head);
  expect(after.deliveries.find((row) => row.registroId === cancellationId)).toMatchObject({
    estado: "aceptado",
  });
  expect(after.cases.find((row) => row.registroId === heldCase.registroId)).toMatchObject({
    status: "resolved",
    events: [{ kind: "resolved", remedyRegistroId: null }],
  });
  expect(await refund(refundBody)).toEqual(refunded);
  expect(await accounting()).toEqual(facts);
});

it.each(["pendiente", "enviando", "aceptado", "aceptado_con_errores", "rechazado", "detenido"])(
  "refuses a record correction while its existing ordinary cancellation is %s",
  async (state) => {
    const { cancellationId, facts } = await cancelAndRefund();
    const originalCase = await rejectOriginal();
    await store.db
      .update(verifactuSubmissions)
      .set({ estado: state })
      .where(eq(verifactuSubmissions.registroId, cancellationId));
    const before = await fiscalFacts();
    const response = await remedy(
      {
        kind: "record-correction",
        caseRegistroId: originalCase.registroId,
        registroId: originalId,
        actionKey: "cancellation-not-held",
        reason: "Do not create a filing dependency cycle",
        facts: { description: "Corrected restaurant service" },
      },
      ["record-correction", "release-held-cancellation"],
    );
    expect(response).toMatchObject({ status: 400, json: { code: "fiscal.remedy_invalid" } });
    expect(await fiscalFacts()).toEqual(before);
    expect(await accounting()).toEqual(facts);
  },
);

it("allows the same correction decision after the filing queue has actually held the waiting cancellation", async () => {
  const { cancellationId, facts } = await cancelAndRefund();
  const originalCase = await rejectOriginal();
  const request = {
    kind: "record-correction",
    caseRegistroId: originalCase.registroId,
    registroId: originalId,
    actionKey: "wait-for-real-hold",
    reason: "Explicit correction of the rejected invoice",
    facts: { description: "Corrected restaurant service" },
  };
  const refused = await remedy(request, ["record-correction", "release-held-cancellation"]);
  expect(refused).toMatchObject({ status: 400, json: { code: "fiscal.remedy_invalid" } });
  const aeat = createFakeAeat({ serverNow: NOW });
  const deps = {
    db: store.db,
    environment: "preproduction" as const,
    skipRetryMs: DEFAULT_SKIP_RETRY_MS,
    resolveClient: () => Promise.resolve(aeat.client()),
  };
  expect((await drain(deps, NOW)).recordsAccepted).toBe(0);
  const heldCase = (await fiscalFacts()).cases.find((row) => row.registroId === cancellationId)!;
  expect(heldCase).toMatchObject({ cause: "fiscal.anulacion_retenida", status: "open" });
  const accepted = await remedy(request, ["record-correction", "release-held-cancellation"]);
  expect(accepted).toMatchObject({ status: 200 });
  expect((await drain(deps, NOW)).recordsAccepted).toBe(1);
  expect(
    await remedy(
      {
        kind: "release-held-cancellation",
        registroId: cancellationId,
        caseRegistroId: heldCase.registroId,
        acceptedRegistroId: accepted.json.registroId,
        actionKey: "release-after-real-hold",
        reason: "Accepted current original",
      },
      ["release-held-cancellation"],
    ),
  ).toMatchObject({ status: 200 });
  expect((await drain(deps, new Date(NOW.getTime() + 60_000))).recordsAccepted).toBe(1);
  expect(await accounting()).toEqual(facts);
});

it.each([3000, 1100, null])(
  "refuses synthetic duplicate or mismatched correction evidence %s",
  async (code) => {
    const originalCase = await rejectOriginal(code === 3000 ? 3000 : 1161);
    await store.db
      .update(verifactuSubmissions)
      .set({ codigoError: code === null ? null : String(code) })
      .where(eq(verifactuSubmissions.registroId, originalId));
    const before = await fiscalFacts();
    const response = await remedy(
      {
        kind: "record-correction",
        caseRegistroId: originalCase.registroId,
        registroId: originalId,
        actionKey: "unproven-rejection",
        reason: "Do not infer an absent original from a duplicate or stale case",
        facts: { description: "Unproven correction" },
      },
      ["record-correction"],
    );
    expect(response).toMatchObject({ status: 400, json: { code: "fiscal.remedy_invalid" } });
    expect(await fiscalFacts()).toEqual(before);
  },
);

it.each(["production", "preproduction"] as const)(
  "enables only record-correction, replacement-invoice and repeat-correction by default, and refuses a request's claimed enablement, with a complete %s host context",
  async (environment) => {
    const before = await fiscalFacts();
    for (const kind of REMEDY_KINDS) {
      const response = await remedy(
        {
          kind,
          registroId: originalId,
          caseRegistroId: "unneeded",
          actionKey: "closed-policy",
          reason: "A request cannot grant authority",
          enabledRemedies: [kind],
        },
        undefined,
        environment,
      );
      expect(response).toMatchObject(
        ["record-correction", "replacement-invoice", "repeat-correction"].includes(kind)
          ? { status: 400, json: { code: "fiscal.remedy_request_invalid", params: {} } }
          : { status: 409, json: { code: "fiscal.remedy_disabled", params: { kind } } },
      );
    }
    expect(await fiscalFacts()).toEqual(before);
  },
);

it("writes a correction record under the default policy for a refused invoice whose description alone changes", async () => {
  const originalCase = await rejectOriginal();
  const before = await fiscalFacts();
  const response = await remedy({
    kind: "record-correction",
    registroId: originalId,
    caseRegistroId: originalCase.registroId,
    actionKey: "default-policy-correction",
    reason: "Correct the description AEAT refused",
    facts: { description: "Corrected restaurant service" },
  });
  expect(response).toMatchObject({ status: 200 });
  const after = await fiscalFacts();
  expect(after.records.slice(0, before.records.length)).toEqual(before.records);
  expect(after.records).toHaveLength(before.records.length + 1);
  const original = before.records.find((row) => row.id === originalId)!;
  expect(after.records.at(-1)).toMatchObject({
    id: response.json.registroId,
    correctsRegistroId: originalId,
    numSerieFactura: original.numSerieFactura,
    descripcionOperacion: "Corrected restaurant service",
    importeTotal: original.importeTotal,
    subsanacion: "S",
    rechazoPrevio: "X",
  });
  expect(after.cases.find((row) => row.registroId === originalCase.registroId)).toMatchObject({
    status: "resolved",
  });
});
