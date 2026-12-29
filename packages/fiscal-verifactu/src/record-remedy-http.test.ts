import { deliveryColumns } from "../test/drain-fixtures.js";
import { seedPersons, setBuiltInRoleForTest } from "@waitron/identity/test/person-rows.js";
import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { StatementSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { recordIncident } from "@waitron/core";
import { incidents, withTransaction, writeNodeMembership } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import type { TrustedClock } from "@waitron/fiscal";
import {
  hashPin,
  hashSessionToken,
  dashboardSessions,
  registerModulePermissions,
  startManagementSession,
} from "@waitron/identity";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { AppError, jobOrigin, saleId as brandSaleId } from "@waitron/shared";
import type { AltaInput } from "@waitron/verifactu";
import { createFakeAeat } from "@waitron/verifactu/testing";
import { setFreshManagementSignIn } from "../test/fresh-management-sign-in.js";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { recordTakeover } from "../test/takeover-fixture.js";
import { staticResolver } from "../test/write-path-fixtures.js";
import { VerifactuBackend } from "./backend.js";
import { appendToChain, readChainHead } from "./chain.js";
import { drain } from "./drain.js";
import { listFilingCases, openFilingCase, recordCaseEvent } from "./filing-cases.js";
import { readFilingOverview } from "./filing-overview.js";
import { retainLookupConflict } from "./reconcile-conflicts.js";
import { FISCAL_PERMISSIONS } from "./permissions.js";
import { ACCEPTED_WITH_ERRORS_CORRECTION, type RemedyPolicy } from "./record-remedy.js";
import { mountRecordRemedies } from "./record-remedy-routes.js";
import { verifactuSubmissions } from "./schema/verifactu-submissions.js";
import { verifactuRecords } from "./schema/verifactu-records.js";
import { altaFor, seedNode, seedSale, type SeededNode } from "./testing/seed.js";

afterEach(() => {
  vi.unstubAllEnvs();
});

const suite = useVenueDb({ migrations: TEST_MIGRATIONS });
const NOW = new Date("2026-07-20T17:20:35Z");
let instant: Date;
let writable: boolean;
let tradingReady: boolean;
let environment: "production" | "preproduction";
let token: string;
let personId: string;
let node: SeededNode;
let generationNode: SeededNode["nodeId"];
let body: Record<string, unknown>;
const clock: TrustedClock = {
  now: () => ({
    instant,
    offsetMinutes: -300,
    confidence: "anchored",
    confident: true,
    anchorAgeSeconds: 0,
  }),
  anchor: (trusted) => ({
    trustedAtMs: trusted.instant.getTime(),
    offsetMinutes: trusted.offsetMinutes,
    monotonicMs: 0,
    wallClockMs: trusted.instant.getTime(),
    source: trusted.source,
  }),
  currentAnchor: () => null,
};

beforeEach(async () => {
  instant = NOW;
  writable = true;
  tradingReady = true;
  environment = "preproduction";
  registerModulePermissions(FISCAL_PERMISSIONS);
  node = await seedNode(suite.db);
  generationNode = node.nodeId;
  const saleId = await seedSale(suite.db, node, 1);
  await withTransaction(suite.db, async (tx) => {
    const [person] = await seedPersons(tx, {
      displayName: "Administrator",
      role: "admin",
      pinHash: hashPin("2468"),
    });
    personId = person!.id;
    token = (await startManagementSession(tx, { method: "password", personId })).token;
    await setFreshManagementSignIn(tx, token);
    const original = await appendToChain(
      tx,
      node.nodeId,
      altaFor(node, saleId, 1, 1, "preproduction"),
    );
    await tx
      .insert(verifactuSubmissions)
      .values({ registroId: original.id, estado: "rechazado", codigoError: "1161" });
    const filingCase = await openFilingCase(tx, {
      registroId: original.id,
      cause: "fiscal.registro_rechazado",
      evidence: { codigo: 1161, mensaje: null, csv: null },
      now: NOW,
    });
    body = {
      kind: "record-correction",
      caseRegistroId: filingCase.registroId,
      registroId: original.id,
      actionKey: "http-correction",
      reason: "Correct recorded description",
      facts: { description: "Corrected restaurant service" },
    };
  });
});

/** Enables both reaches of a correction record, so the accepted-with-errors cases below can run. */
const BOTH_OUTCOMES: RemedyPolicy = new Set(["record-correction", ACCEPTED_WITH_ERRORS_CORRECTION]);

function send(
  value: unknown = body,
  enabled = true,
  runtime = true,
  returnSource?: () => Promise<SeededNode["nodeId"] | null>,
) {
  return sendUnder(enabled ? BOTH_OUTCOMES : new Set(), value, runtime, returnSource);
}

/** Mounts the route under `policy`; `undefined` leaves the route's own default policy in place. */
function sendUnder(
  policy: RemedyPolicy | undefined,
  value: unknown = body,
  runtime = true,
  returnSource?: () => Promise<SeededNode["nodeId"] | null>,
) {
  const app = new Hono();
  mountRecordRemedies(
    app,
    {
      db: suite.db,
      recordGeneration: runtime
        ? {
            nodeId: generationNode,
            environment,
            clock,
            returnSource,
            requireClockConfirmed: () => {},
            requireWritable: () => {
              if (!writable) throw new AppError("node.read_only", {});
              if (!tradingReady)
                throw new AppError("venue.time_zone_not_ready", { reason: "restart_required" });
            },
          }
        : undefined,
    },
    () => {},
    policy,
  );
  return app.request("/management-api/fiscal-records/remedy", {
    method: "POST",
    headers: { cookie: `${MANAGEMENT_COOKIE}=${token}`, "content-type": "application/json" },
    body: JSON.stringify(value),
  });
}

async function snapshot() {
  return {
    records: await suite.db.select().from(verifactuRecords),
    deliveries: await suite.db.select(deliveryColumns).from(verifactuSubmissions),
    cases: await withTransaction(suite.db, listFilingCases),
    head: await withTransaction(suite.db, (tx) => readChainHead(tx, node.nodeId)),
  };
}

it("keeps correction disabled for an original outside the pinned former main", async () => {
  generationNode = (await seedNode(suite.db, "Current main")).nodeId;
  const formerMain = (await seedNode(suite.db, "Former main")).nodeId;
  const before = await snapshot();
  const response = await send(body, false, true, async () => formerMain);
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({
    error: { code: "fiscal.remedy_disabled", params: { kind: "record-correction" } },
  });
  expect(await snapshot()).toEqual(before);
});

async function acceptedDescriptionDecision() {
  const saleId = await seedSale(suite.db, node, 2);
  return withTransaction(suite.db, async (tx) => {
    const original = await appendToChain(
      tx,
      node.nodeId,
      altaFor(node, saleId, 2, 2, "preproduction"),
    );
    await tx.insert(verifactuSubmissions).values({
      registroId: original.id,
      estado: "aceptado_con_errores",
      codigoError: "2000",
      csv: "ACCEPTED-ORIGINAL-CSV",
      confirmadoEn: NOW,
    });
    const filingCase = await openFilingCase(tx, {
      registroId: original.id,
      cause: "fiscal.aceptado_con_errores",
      evidence: {
        codigo: 2000,
        mensaje: "Synthetic description error",
        csv: "ACCEPTED-ORIGINAL-CSV",
      },
      now: NOW,
    });
    return {
      ...body,
      caseRegistroId: filingCase.registroId,
      registroId: original.id,
      actionKey: "accepted-description-correction",
      priorOutcome: "accepted-with-errors",
    };
  });
}

it("refuses, under the default policy, a correction record for a case AEAT accepted with errors, writing nothing", async () => {
  const decision = await acceptedDescriptionDecision();
  const before = await snapshot();
  const res = await sendUnder(undefined, decision);
  expect(res.status).toBe(409);
  expect(await res.json()).toEqual({
    error: {
      code: "fiscal.remedy_disabled",
      params: { kind: "record-correction", priorOutcome: "accepted-with-errors" },
    },
  });
  expect(await snapshot()).toEqual(before);
  // Control: the same request under a policy that enables accepted-with-errors corrections is written.
  const enabled = await sendUnder(BOTH_OUTCOMES, decision);
  expect(enabled.status).toBe(200);
  expect((await snapshot()).records).toHaveLength(before.records.length + 1);
});

it("refuses, under the default policy, a replay of an accepted-with-errors correction another policy wrote", async () => {
  const decision = await acceptedDescriptionDecision();
  expect((await sendUnder(BOTH_OUTCOMES, decision)).status).toBe(200);
  const before = await snapshot();
  const res = await sendUnder(undefined, decision);
  expect(res.status).toBe(409);
  expect(await res.json()).toMatchObject({
    error: { code: "fiscal.remedy_disabled", params: { priorOutcome: "accepted-with-errors" } },
  });
  expect(await snapshot()).toEqual(before);
});

it.each([
  ["no remedy enabled", new Set<never>()],
  ["the default policy", undefined],
])(
  "corrects an accepted-with-errors case on a record of the former main this box took back, under %s",
  async (_label, policy) => {
    const decision = await acceptedDescriptionDecision();
    generationNode = (await seedNode(suite.db, "Current main")).nodeId;
    const before = await snapshot();
    const res = await sendUnder(policy, decision, true, async () => node.nodeId);
    expect(res.status, await res.clone().text()).toBe(200);
    const result = (await res.json()) as { registroId: string };
    const after = await snapshot();
    expect(after.records).toHaveLength(before.records.length + 1);
    expect(after.records.at(-1)).toMatchObject({
      id: result.registroId,
      nodeId: generationNode,
      correctsRegistroId: decision.registroId,
      subsanacion: "S",
      rechazoPrevio: "N",
    });
    const original = after.records.find((record) => record.id === decision.registroId)!;
    expect(after.records.at(-1)!.secuencia).toBeLessThan(original.secuencia);
    const backend = new VerifactuBackend({
      db: suite.db,
      clock,
      deploymentEnvironment: "preproduction",
    });
    expect(
      await withTransaction(suite.db, (tx) =>
        backend.filedOperationDescription(tx, brandSaleId(original.saleId)),
      ),
    ).toBe("Corrected restaurant service");
  },
);

it("requires the shared confirmation before an enabled remedy changes records", async () => {
  await suite.db
    .update(dashboardSessions)
    .set({ provedAt: null })
    .where(eq(dashboardSessions.tokenHash, hashSessionToken(token)));
  const before = await snapshot();
  const response = await send();
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({
    error: { code: "management_session.proof_required", params: {} },
  });
  expect(await snapshot()).toEqual(before);
});

it("appends an explicitly selected accepted-with-errors description correction with S/N markers", async () => {
  const decision = await acceptedDescriptionDecision();
  const before = await snapshot();
  const res = await send(decision);
  expect(res.status).toBe(200);
  const result = (await res.json()) as { registroId: string; actionKey: string };
  const after = await snapshot();
  expect(after.records).toHaveLength(3);
  expect(after.records.slice(0, 2)).toEqual(before.records);
  expect(after.records[2]).toMatchObject({
    id: result.registroId,
    correctsRegistroId: decision.registroId,
    numSerieFactura: "A/2",
    fechaExpedicionFactura: "2026-07-20",
    descripcionOperacion: "Corrected restaurant service",
    subsanacion: "S",
    rechazoPrevio: "N",
    anteriorHuella: before.records[1]!.huella,
  });
  expect(after.deliveries.slice(0, 2)).toEqual(before.deliveries);
  expect(after.deliveries[2]).toMatchObject({ registroId: result.registroId, estado: "pendiente" });
  expect(after.cases.find((item) => item.registroId === body.caseRegistroId)).toEqual(
    before.cases.find((item) => item.registroId === body.caseRegistroId),
  );
  expect(after.cases.find((item) => item.registroId === decision.caseRegistroId)).toMatchObject({
    status: "resolved",
    events: [{ actionKey: result.actionKey, remedyRegistroId: result.registroId, personId }],
  });
});

it("replays an accepted-with-errors decision after a late outcome and clock change", async () => {
  const decision = await acceptedDescriptionDecision();
  const first = await send(decision);
  expect(first.status).toBe(200);
  const result = await first.json();
  instant = new Date(NOW.getTime() + 120_000);
  await suite.db
    .update(verifactuSubmissions)
    .set({ estado: "aceptado" })
    .where(eq(verifactuSubmissions.registroId, decision.registroId as string));
  const before = await snapshot();
  const replay = await send(decision);
  expect(replay.status).toBe(200);
  expect(await replay.json()).toEqual(result);
  expect(await snapshot()).toEqual(before);
});

it("refuses a changed prior-outcome decision under the saved HTTP action key", async () => {
  const decision = await acceptedDescriptionDecision();
  expect((await send(decision)).status).toBe(200);
  const before = await snapshot();
  const res = await send({ ...decision, priorOutcome: "rejected" });
  expect(res.status).toBe(409);
  expect(await res.json()).toMatchObject({ error: { code: "filing_case.action_mismatch" } });
  expect(await snapshot()).toEqual(before);
});

it("retains the explicit rejected decision's S/X markers", async () => {
  const before = await snapshot();
  const res = await send({ ...body, priorOutcome: "rejected" });
  expect(res.status).toBe(200);
  const after = await snapshot();
  expect(after.records[0]).toEqual(before.records[0]);
  expect(after.records[1]).toMatchObject({ subsanacion: "S", rechazoPrevio: "X" });
});

it("treats omitted and explicit rejected decisions as the same retry", async () => {
  const first = await send();
  expect(first.status).toBe(200);
  const result = await first.json();
  const before = await snapshot();
  const replay = await send({ ...body, priorOutcome: "rejected" });
  expect(replay.status).toBe(200);
  expect(await replay.json()).toEqual(result);
  expect(await snapshot()).toEqual(before);
});

it.each(
  [null, [], ["rejected"], {}, "accepted", "X", 1, true, false].map((priorOutcome) => ({
    priorOutcome,
  })),
)("refuses malformed prior-outcome selection %j", async ({ priorOutcome }) => {
  const before = await snapshot();
  const res = await send({ ...body, priorOutcome });
  expect(res.status).toBe(400);
  expect(await res.json()).toMatchObject({ error: { code: "fiscal.remedy_request_invalid" } });
  expect(await snapshot()).toEqual(before);
});

it.each(["rechazado", "pendiente", "enviando", "aceptado", "retenido"])(
  "refuses outcome %s for an accepted-with-errors decision",
  async (estado) => {
    const decision = await acceptedDescriptionDecision();
    await suite.db
      .update(verifactuSubmissions)
      .set({ estado })
      .where(eq(verifactuSubmissions.registroId, decision.registroId as string));
    const before = await snapshot();
    const res = await send(decision);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: "fiscal.remedy_invalid" } });
    expect(await snapshot()).toEqual(before);
  },
);

it("refuses a claimed accepted-with-errors decision on a rejected case even when delivery now matches", async () => {
  await suite.db
    .update(verifactuSubmissions)
    .set({ estado: "aceptado_con_errores" })
    .where(eq(verifactuSubmissions.registroId, body.registroId as string));
  const before = await snapshot();
  const res = await send({ ...body, priorOutcome: "accepted-with-errors" });
  expect(res.status).toBe(400);
  expect(await res.json()).toMatchObject({ error: { code: "fiscal.remedy_invalid" } });
  expect(await snapshot()).toEqual(before);
});

it("refuses a rejected decision on an accepted-with-errors case even when delivery now matches", async () => {
  const decision = await acceptedDescriptionDecision();
  await suite.db
    .update(verifactuSubmissions)
    .set({ estado: "rechazado" })
    .where(eq(verifactuSubmissions.registroId, decision.registroId as string));
  const before = await snapshot();
  const res = await send({ ...decision, priorOutcome: "rejected" });
  expect(res.status).toBe(400);
  expect(await res.json()).toMatchObject({ error: { code: "fiscal.remedy_invalid" } });
  expect(await snapshot()).toEqual(before);
});

it("retains S/N and the same invoice identity across two accepted-with-errors corrections", async () => {
  const decision = await acceptedDescriptionDecision();
  const first = await send(decision);
  expect(first.status).toBe(200);
  const saved = (await first.json()) as { registroId: string };
  const nextCase = await withTransaction(suite.db, async (tx) => {
    await tx
      .update(verifactuSubmissions)
      .set({ estado: "aceptado_con_errores", codigoError: "2000", csv: "FIRST-CORRECTION-CSV" })
      .where(eq(verifactuSubmissions.registroId, saved.registroId));
    return openFilingCase(tx, {
      registroId: saved.registroId,
      cause: "fiscal.aceptado_con_errores",
      evidence: { codigo: 2000, mensaje: "Another synthetic error", csv: "FIRST-CORRECTION-CSV" },
      now: NOW,
    });
  });
  const before = await snapshot();
  const res = await send({
    ...decision,
    caseRegistroId: nextCase.registroId,
    registroId: saved.registroId,
    actionKey: "second-accepted-correction",
    facts: { description: "Second corrected service" },
  });
  expect(res.status).toBe(200);
  const after = await snapshot();
  expect(after.records).toHaveLength(4);
  expect(after.records.slice(0, 3)).toEqual(before.records);
  expect(after.records[3]).toMatchObject({
    correctsRegistroId: saved.registroId,
    numSerieFactura: "A/2",
    fechaExpedicionFactura: "2026-07-20",
    subsanacion: "S",
    rechazoPrevio: "N",
    anteriorHuella: before.records[2]!.huella,
    descripcionOperacion: "Second corrected service",
  });
  expect(after.deliveries.slice(0, 3)).toEqual(before.deliveries);
  expect(after.cases.find((item) => item.registroId === decision.caseRegistroId)).toEqual(
    before.cases.find((item) => item.registroId === decision.caseRegistroId),
  );
});

it.each([false, true])(
  "keeps an accepted-with-errors remedy disabled at the server on replay %s",
  async (replay) => {
    const decision = await acceptedDescriptionDecision();
    if (replay) expect((await send(decision)).status).toBe(200);
    const before = await snapshot();
    const res = await send(decision, false);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "fiscal.remedy_disabled" } });
    expect(await snapshot()).toEqual(before);
  },
);

it("appends a description correction through HTTP with the server's clock, installation and original identity", async () => {
  const before = await snapshot();
  const res = await send();
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("no-store");
  const result = (await res.json()) as { registroId: string; actionKey: string };
  const after = await snapshot();
  expect(after.records).toHaveLength(2);
  expect(after.records[0]).toEqual(before.records[0]);
  expect(after.records[1]).toMatchObject({
    id: result.registroId,
    correctsRegistroId: body.registroId,
    idEmisorFactura: before.records[0]!.idEmisorFactura,
    numSerieFactura: "A/1",
    fechaExpedicionFactura: "2026-07-20",
    saleId: before.records[0]!.saleId,
    nodeId: node.nodeId,
    entorno: "preproduction",
    descripcionOperacion: "Corrected restaurant service",
    importeTotal: "123.45",
    cuotaTotal: "21.43",
    fechaHoraHusoGenRegistro: NOW,
    offsetMinutos: 120,
    subsanacion: "S",
    rechazoPrevio: "X",
    sistemaInformatico: {
      NombreSistemaInformatico: "Waitron",
      Version: "0.0.0-dev",
      NumeroInstalacion: "1",
      TipoUsoPosibleMultiOT: "N",
    },
  });
  expect(after.deliveries[0]).toEqual(before.deliveries[0]);
  expect(after.deliveries[1]).toMatchObject({
    registroId: result.registroId,
    estado: "pendiente",
    proximoIntentoEn: NOW,
  });
  expect(after.cases[0]).toMatchObject({
    status: "resolved",
    events: [{ actionKey: result.actionKey, personId, remedyRegistroId: result.registroId }],
  });
});

it("names the case by its record when the body sends no caseRegistroId", async () => {
  const saleId = await seedSale(suite.db, node, 2);
  const other = await withTransaction(suite.db, async (tx) => {
    const record = await appendToChain(
      tx,
      node.nodeId,
      altaFor(node, saleId, 2, 2, "preproduction"),
    );
    await tx
      .insert(verifactuSubmissions)
      .values({ registroId: record.id, estado: "rechazado", codigoError: "1161" });
    return openFilingCase(tx, {
      registroId: record.id,
      cause: "fiscal.registro_rechazado",
      evidence: { codigo: 1161, mensaje: null, csv: null },
      now: NOW,
    });
  });
  const { caseRegistroId, ...withoutCase } = body;
  // Both records have an open case, so a lookup that ignored the record names the wrong one for one of them.
  const first = await send(withoutCase);
  expect(first.status).toBe(200);
  const firstResult = (await first.json()) as { registroId: string; actionKey: string };
  const second = await send({
    ...withoutCase,
    registroId: other.registroId,
    actionKey: "http-other-record",
  });
  expect(second.status).toBe(200);
  const secondResult = (await second.json()) as { registroId: string; actionKey: string };
  expect(
    await withTransaction(suite.db, async (tx) =>
      (await listFilingCases(tx)).flatMap((item) => item.events),
    ),
  ).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        actionKey: firstResult.actionKey,
        registroId: caseRegistroId,
        remedyRegistroId: firstResult.registroId,
      }),
      expect.objectContaining({
        actionKey: secondResult.actionKey,
        registroId: other.registroId,
        remedyRegistroId: secondResult.registroId,
      }),
    ]),
  );
  expect(
    await withTransaction(suite.db, async (tx) =>
      (await listFilingCases(tx)).flatMap((item) => item.events),
    ),
  ).toHaveLength(2);
});

it("refuses a body with no caseRegistroId whose record has no case, writing nothing", async () => {
  const first = await send();
  const saved = (await first.json()) as { registroId: string };
  await suite.db
    .update(verifactuSubmissions)
    .set({ estado: "rechazado", codigoError: "1161" })
    .where(eq(verifactuSubmissions.registroId, saved.registroId));
  const before = await snapshot();
  const res = await send({
    ...body,
    caseRegistroId: undefined,
    registroId: saved.registroId,
    actionKey: "http-no-case",
  });
  expect(res.status).toBe(400);
  expect(await res.json()).toMatchObject({
    error: { code: "fiscal.remedy_invalid", params: { registroId: saved.registroId } },
  });
  expect(await snapshot()).toEqual(before);
});

it("replays an HTTP decision after the clock advances without a second record or case event", async () => {
  const first = await send();
  expect(first.status).toBe(200);
  const result = await first.json();
  const before = await snapshot();
  instant = new Date(NOW.getTime() + 120_000);
  const second = await send();
  expect(second.status).toBe(200);
  expect(await second.json()).toEqual(result);
  expect(await snapshot()).toEqual(before);
});

it("refuses a changed description under the saved HTTP action key", async () => {
  expect((await send()).status).toBe(200);
  const before = await snapshot();
  const res = await send({ ...body, facts: { description: "Another decision" } });
  expect(res.status).toBe(409);
  expect(await res.json()).toMatchObject({ error: { code: "filing_case.action_mismatch" } });
  expect(await snapshot()).toEqual(before);
});

it("reports a competing replacement as a conflict and preserves the committed result", async () => {
  expect((await send()).status).toBe(200);
  const before = await snapshot();
  const res = await send({ ...body, actionKey: "competing-action" });
  expect(res.status).toBe(409);
  expect(await res.json()).toMatchObject({ error: { code: "fiscal.record_already_corrected" } });
  expect(await snapshot()).toEqual(before);
});

it("reports an already-resolved case as a conflict and rolls back the proposed correction", async () => {
  await withTransaction(suite.db, (tx) =>
    recordCaseEvent(tx, {
      caseRegistroId: body.caseRegistroId as string,
      actionKey: "earlier-resolution",
      kind: "resolved",
      personId,
      action: "Earlier decision",
      now: NOW,
    }),
  );
  const before = await snapshot();
  const res = await send();
  expect(res.status).toBe(409);
  expect(await res.json()).toMatchObject({ error: { code: "filing_case.already_resolved" } });
  expect(await snapshot()).toEqual(before);
});

it.each([
  "nodeId",
  "environment",
  "operatorId",
  "enabledRemedies",
  "pending",
  "SistemaInformatico",
  "generadoEn",
  "offsetMinutes",
])("refuses client-owned generation or policy field %s", async (field) => {
  const before = await snapshot();
  const res = await send({ ...body, [field]: "client override" });
  expect(res.status).toBe(400);
  expect(await res.json()).toMatchObject({ error: { code: "fiscal.remedy_request_invalid" } });
  expect(await snapshot()).toEqual(before);
});

it.each(
  [
    { description: "" },
    { description: 42 },
    { description: "Text", CuotaTotal: "0.00" },
    null,
    [],
  ].map((facts) => ({ facts })),
)("refuses malformed or unsupported corrected facts: %j", async ({ facts }) => {
  const before = await snapshot();
  const res = await send({ ...body, facts });
  expect(res.status).toBe(400);
  expect(await res.json()).toMatchObject({ error: { code: "fiscal.remedy_request_invalid" } });
  expect(await snapshot()).toEqual(before);
});

it("refuses a blank registroId", async () => {
  const before = await snapshot();
  const res = await send({ ...body, registroId: "  " });
  expect(res.status).toBe(400);
  expect(await res.json()).toMatchObject({ error: { code: "fiscal.remedy_request_invalid" } });
  expect(await snapshot()).toEqual(before);
});

it.each(["actionKey", "reason"])(
  "refuses a blank %s before it looks for the record",
  async (field) => {
    const before = await snapshot();
    const res = await send({
      ...body,
      registroId: "99999999-9999-4999-8999-999999999999",
      [field]: "  ",
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: "fiscal.remedy_request_invalid" } });
    expect(await snapshot()).toEqual(before);
  },
);

it("refuses a record this venue does not hold", async () => {
  const registroId = "99999999-9999-4999-8999-999999999999";
  const before = await snapshot();
  const res = await send({ ...body, registroId });
  expect(res.status).toBe(400);
  expect(await res.json()).toMatchObject({
    error: { code: "fiscal.remedy_invalid", params: { registroId } },
  });
  expect(await snapshot()).toEqual(before);
});

it("refuses issuance without trusted runtime facts", async () => {
  const before = await snapshot();
  const res = await send(body, true, false);
  expect(res.status).toBe(409);
  expect(await res.json()).toMatchObject({ error: { code: "fiscal.remedy_disabled" } });
  expect(await snapshot()).toEqual(before);
});

it.each([false, true])(
  "requires server enablement with a complete runtime on replay: %s",
  async (replay) => {
    if (replay) expect((await send()).status).toBe(200);
    const before = await snapshot();
    const res = await send(body, false);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: { code: "fiscal.remedy_disabled", params: { kind: "record-correction" } },
    });
    expect(await snapshot()).toEqual(before);
  },
);

it.each([false, true])("rechecks writable admission on an HTTP replay: %s", async (replay) => {
  if (replay) expect((await send()).status).toBe(200);
  writable = false;
  const before = await snapshot();
  const res = await send();
  expect(res.status).toBe(409);
  expect(await res.json()).toMatchObject({ error: { code: "node.read_only" } });
  expect(await snapshot()).toEqual(before);
});

it("refuses a remedy on a box the held chart does not name primary without appending", async () => {
  await writeNodeMembership(suite.db, {
    body: {
      term: 2,
      nodes: [
        { nodeId: node.nodeId, contactUrl: "https://this-box", standing: "sell-only" },
        { nodeId: "new-box", contactUrl: "https://new-box", standing: "serving-primary" },
      ],
    },
    signerNodeId: "new-box",
    signature: "sig-2",
    endorsements: [],
  });
  const before = await snapshot();
  const res = await send();
  expect(res.status).toBe(409);
  expect(await res.json()).toMatchObject({ error: { code: "fiscal.chain_handed_over" } });
  expect(await snapshot()).toEqual(before);
});

it("reports a host trading refusal as a conflict without changing records", async () => {
  tradingReady = false;
  const before = await snapshot();
  const res = await send();
  expect(res.status).toBe(409);
  expect(await res.json()).toEqual({
    error: { code: "venue.time_zone_not_ready", params: { reason: "restart_required" } },
  });
  expect(await snapshot()).toEqual(before);
});

it("keeps the invoice's original date when generation moves to another local day", async () => {
  instant = new Date("2026-07-21T00:30:00Z");
  const res = await send();
  expect(res.status).toBe(200);
  expect((await snapshot()).records[1]).toMatchObject({
    fechaExpedicionFactura: "2026-07-20",
    fechaHoraHusoGenRegistro: instant,
  });
});

it.each(["aceptado_con_errores", "pendiente", "enviando", "aceptado"])(
  "refuses outcome %s on the rejected-description adapter",
  async (estado) => {
    await suite.db
      .update(verifactuSubmissions)
      .set({ estado })
      .where(eq(verifactuSubmissions.registroId, body.registroId as string));
    const before = await snapshot();
    const res = await send();
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: "fiscal.remedy_invalid" } });
    expect(await snapshot()).toEqual(before);
  },
);

it("rechecks administrator authority on HTTP replay", async () => {
  expect((await send()).status).toBe(200);
  await setBuiltInRoleForTest(suite.db, personId, "manager");
  const before = await snapshot();
  const res = await send();
  expect(res.status).toBe(403);
  expect(await res.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
  expect(await snapshot()).toEqual(before);
});

it("returns the saved result even if the original delivery outcome changes after commit", async () => {
  const first = await send();
  expect(first.status).toBe(200);
  const result = await first.json();
  await suite.db
    .update(verifactuSubmissions)
    .set({ estado: "aceptado", csv: "LATE-ORIGINAL-CSV" })
    .where(eq(verifactuSubmissions.registroId, body.registroId as string));
  const before = await snapshot();
  const retry = await send();
  expect(retry.status).toBe(200);
  expect(await retry.json()).toEqual(result);
  expect(await snapshot()).toEqual(before);
});

it("corrects a second rejected version without changing the first two records or their case facts", async () => {
  const first = await send();
  expect(first.status).toBe(200);
  const saved = (await first.json()) as { registroId: string };
  await suite.db
    .update(verifactuSubmissions)
    .set({ estado: "rechazado", codigoError: "1161" })
    .where(eq(verifactuSubmissions.registroId, saved.registroId));
  const filingCase = await withTransaction(suite.db, (tx) =>
    openFilingCase(tx, {
      registroId: saved.registroId,
      cause: "fiscal.registro_rechazado",
      evidence: { codigo: 1161, mensaje: null, csv: null },
      now: NOW,
    }),
  );
  const before = await snapshot();
  const res = await send({
    ...body,
    registroId: saved.registroId,
    caseRegistroId: filingCase.registroId,
    actionKey: "http-second-correction",
    facts: { description: "Second corrected service" },
  });
  expect(res.status).toBe(200);
  const after = await snapshot();
  expect(after.records).toHaveLength(3);
  expect(after.records.slice(0, 2)).toEqual(before.records);
  expect(after.records[2]).toMatchObject({
    correctsRegistroId: saved.registroId,
    numSerieFactura: "A/1",
    descripcionOperacion: "Second corrected service",
    anteriorHuella: before.records[1]!.huella,
  });
  expect(after.cases[0]).toEqual(before.cases[0]);
});

it.each(["R1", "F3"] as const)(
  "preserves the supported %s payload while correcting its description",
  async (kind) => {
    const saleId = await seedSale(suite.db, node, 2);
    const invoice = {
      IDEmisorFactura: "89890001K",
      NumSerieFactura: "A/1",
      FechaExpedicionFactura: new Date("2026-07-19T22:00:00Z"),
    };
    const recipient = { IDDestinatario: [{ NombreRazon: "Business Customer", NIF: "B12345674" }] };
    const fields: Partial<AltaInput> =
      kind === "R1"
        ? {
            TipoRectificativa: "S",
            FacturasRectificadas: [invoice],
            ImporteRectificacion: { BaseRectificada: "102.02", CuotaRectificada: "21.43" },
          }
        : { FacturasSustituidas: [invoice] };
    const filingCase = await withTransaction(suite.db, async (tx) => {
      const pending = altaFor(node, saleId, 2, 2, "preproduction");
      const original = await appendToChain(tx, node.nodeId, {
        ...pending,
        input: { ...pending.input, ...fields, TipoFactura: kind, Destinatarios: recipient },
      });
      await tx
        .insert(verifactuSubmissions)
        .values({ registroId: original.id, estado: "rechazado", codigoError: "1161" });
      return openFilingCase(tx, {
        registroId: original.id,
        cause: "fiscal.registro_rechazado",
        evidence: { codigo: 1161, mensaje: null, csv: null },
        now: NOW,
      });
    });
    const before = await snapshot();
    instant = new Date("2026-12-20T17:20:35Z");
    const res = await send({
      ...body,
      caseRegistroId: filingCase.registroId,
      registroId: filingCase.registroId,
    });
    expect(res.status).toBe(200);
    const after = await snapshot();
    expect(after.records.slice(0, 2)).toEqual(before.records);
    const original = before.records[1]!;
    expect(after.records[2]).toMatchObject({
      tipoFactura: kind,
      destinatarios: recipient,
      fechaExpedicionFactura: "2026-07-20",
      offsetMinutos: 60,
      tipoRectificativa: kind === "R1" ? "S" : null,
      facturasRectificadas: original.facturasRectificadas,
      facturasSustituidas: original.facturasSustituidas,
      importeRectificacion: original.importeRectificacion,
      desglose: original.desglose,
      cuotaTotal: "21.43",
      importeTotal: "123.45",
      descripcionOperacion: "Corrected restaurant service",
    });
  },
);

/** A refused replacement corrective (R5 "S") with an operation date, or as `fields` say, and its
 * open case. */
async function refusedReplacementCase(fields: Partial<AltaInput> = {}) {
  const saleId = await seedSale(suite.db, node, 2);
  const filingCase = await withTransaction(suite.db, async (tx) => {
    const pending = altaFor(node, saleId, 2, 2, "preproduction");
    const original = await appendToChain(tx, node.nodeId, {
      ...pending,
      input: {
        ...pending.input,
        TipoFactura: "R5",
        TipoRectificativa: "S",
        FacturasRectificadas: [
          {
            IDEmisorFactura: "89890001K",
            NumSerieFactura: "A/1",
            FechaExpedicionFactura: new Date("2026-07-17T22:00:00Z"),
          },
        ],
        ImporteRectificacion: { BaseRectificada: "0.00", CuotaRectificada: "0.00" },
        FechaOperacion: new Date("2026-07-17T22:00:00Z"),
        ...fields,
      },
    });
    await tx
      .insert(verifactuSubmissions)
      .values({ registroId: original.id, estado: "rechazado", codigoError: "1161" });
    return openFilingCase(tx, {
      registroId: original.id,
      cause: "fiscal.registro_rechazado",
      evidence: { codigo: 1161, mensaje: null, csv: null },
      now: NOW,
    });
  });
  return filingCase;
}

it("keeps a replacement's operation date while correcting its description", async () => {
  const filingCase = await refusedReplacementCase();
  const before = await snapshot();
  expect(before.records[1]!.fechaOperacion).toBe("2026-07-18");

  const res = await send({
    ...body,
    caseRegistroId: filingCase.registroId,
    registroId: filingCase.registroId,
  });

  expect(res.status).toBe(200);
  expect((await snapshot()).records[2]).toMatchObject({
    tipoRectificativa: "S",
    fechaOperacion: "2026-07-18",
    descripcionOperacion: "Corrected restaurant service",
  });
});

it("refuses to turn a replacement into a version corrected by differences", async () => {
  const filingCase = await refusedReplacementCase();
  const before = await snapshot();

  const res = await send({
    ...body,
    caseRegistroId: filingCase.registroId,
    registroId: filingCase.registroId,
    facts: {
      description: "Corrected restaurant service",
      correctionType: "I",
      correctionAmounts: null,
    },
  });

  expect(await res.json()).toMatchObject({
    error: {
      code: "fiscal.remedy_printed_fact_changed",
      params: { registroId: filingCase.registroId, field: "correctionType" },
    },
  });
  expect((await snapshot()).records).toEqual(before.records);
});

it("sends a refused -42.00 correction again with the same number and amounts", async () => {
  const amounts = {
    BaseImponibleOimporteNoSujeto: "-38.18",
    CuotaRepercutida: "-3.82",
    TipoImpositivo: "10.00",
  };
  const { registroId } = await refusedReplacementCase({
    TipoRectificativa: "I",
    ImporteRectificacion: undefined,
    FechaOperacion: undefined,
    Desglose: [{ ClaveRegimen: "01", CalificacionOperacion: "S1", ...amounts }],
    CuotaTotal: "-3.82",
    ImporteTotal: "-42.00",
  });
  const before = await snapshot();
  const original = before.records[1]!;
  instant = new Date("2026-07-22T10:00:00Z");
  const facts = { description: original.descripcionOperacion };
  const res = await send({ ...body, caseRegistroId: registroId, registroId, facts });
  expect(res.status, await res.clone().text()).toBe(200);
  const after = await snapshot();
  expect(after.records.slice(0, 2)).toEqual(before.records);
  const { numSerieFactura, fechaExpedicionFactura, desglose, facturasRectificadas } = original;
  const { tipoFactura, tipoRectificativa } = original;
  expect(after.records[2]).toMatchObject({
    ...{ numSerieFactura, fechaExpedicionFactura, desglose, facturasRectificadas },
    ...{ tipoFactura, tipoRectificativa, cuotaTotal: "-3.82" },
    descripcionOperacion: facts.description,
    importeTotal: "-42.00",
    subsanacion: "S",
    rechazoPrevio: "X",
    anteriorHuella: original.huella,
  });
});

it("marks that record's refusal alert handled, and no other alert", async () => {
  const registroId = body.registroId as string;
  const answer = { codigo: 1161, mensaje: "" };
  const other = await seedSale(suite.db, node, 2);
  await withTransaction(suite.db, async (tx) => {
    for (const error of [
      new AppError("fiscal.registro_rechazado", { registroId, ...answer }),
      new AppError("fiscal.registro_rechazado", { registroId: other, ...answer }),
      new AppError("fiscal.aceptado_con_errores", { registroId, ...answer }),
    ])
      await recordIncident(tx, {
        origin: jobOrigin("fiscal_filing"),
        saleId: error.params.registroId === other ? other : undefined,
        severity: "error",
        detectedAt: NOW,
        error,
      });
  });
  expect((await send()).status).toBe(200);
  const alerts = await suite.db.select().from(incidents);
  const handled = alerts.filter(({ acknowledgedAt }) => acknowledgedAt !== null);
  expect(alerts).toHaveLength(3);
  const alert = { code: "fiscal.registro_rechazado", params: { registroId } };
  const mark = { acknowledgedAt: NOW.toISOString(), acknowledgedBy: personId };
  expect(handled).toMatchObject([{ ...alert, ...mark }]);
});

it("ends the warning about a record AEAT accepted with errors when its correction closes the case", async () => {
  const decision = await acceptedDescriptionDecision();
  const params = { registroId: decision.registroId as string, codigo: 2000, mensaje: "" };
  const error = new AppError("fiscal.aceptado_con_errores", params);
  const found = { origin: jobOrigin("fiscal_filing"), severity: "warning" as const, error };
  await withTransaction(suite.db, (tx) => recordIncident(tx, { ...found, detectedAt: NOW }));
  expect((await sendUnder(BOTH_OUTCOMES, decision)).status).toBe(200);
  expect(await suite.db.select().from(incidents)).toMatchObject([{ acknowledgedBy: personId }]);
});

it("sends nothing again once a look-up found another record of the invoice at AEAT", async () => {
  const found = { source: "consulta", fingerprint: "OTHER" } as never;
  await withTransaction(suite.db, (tx) =>
    retainLookupConflict(tx, body.registroId as string, found, NOW),
  );
  const before = await snapshot();
  const res = await send();
  expect(await res.json()).toMatchObject({ error: { code: "fiscal.remedy_invalid" } });
  expect(await snapshot()).toEqual(before);
});

it("a refused record of the box this one took over from can be remedied here", async () => {
  const successor = await seedNode(suite.db, "B");
  await recordTakeover(suite.db, node.nodeId, successor.nodeId);
  generationNode = successor.nodeId;
  const before = await snapshot();

  const res = await send();

  expect(res.status).toBe(200);
  const { registroId } = (await res.json()) as { registroId: string };
  const [appended] = await suite.db
    .select()
    .from(verifactuRecords)
    .where(eq(verifactuRecords.id, registroId));
  expect(appended).toMatchObject({
    nodeId: successor.nodeId,
    sifId: successor.sifId,
    correctsRegistroId: body.registroId,
    descripcionOperacion: "Corrected restaurant service",
  });
  expect(await withTransaction(suite.db, (tx) => readChainHead(tx, node.nodeId))).toEqual(
    before.head,
  );
});

it("walks the takeover history once to remedy a record of the box this one took over from", async () => {
  const successor = await seedNode(suite.db, "B");
  await recordTakeover(suite.db, node.nodeId, successor.nodeId);
  generationNode = successor.nodeId;
  let reads = 0;
  const all = StatementSync.prototype.all;
  const spy = vi.spyOn(StatementSync.prototype, "all").mockImplementation(function (
    this: StatementSync,
    ...args
  ) {
    if (/\bfrom\s+"handover_activations"/i.test(this.sourceSQL)) reads++;
    return Reflect.apply(all, this, args) as never;
  });
  try {
    expect((await send()).status).toBe(200);
  } finally {
    spy.mockRestore();
  }

  // One walk reads the activations once for each of the two boxes it lists.
  expect(reads).toBe(2);
});

it("a record of an unrelated box is still refused", async () => {
  const successor = await seedNode(suite.db, "B");
  const unrelated = await seedNode(suite.db, "C");
  await recordTakeover(suite.db, node.nodeId, successor.nodeId);
  generationNode = unrelated.nodeId;
  const before = await snapshot();

  const res = await send();

  expect(res.status).toBe(400);
  expect(await res.json()).toMatchObject({ error: { code: "fiscal.remedy_invalid" } });
  expect(await snapshot()).toEqual(before);
});

it("names the producer from the settings in the correction's software block, keeping the taxpayer as issuer", async () => {
  vi.stubEnv("WAITRON_PRODUCER_NAME", "PRODUCER PERSON");
  vi.stubEnv("WAITRON_PRODUCER_TAX_ID", "00000000T");
  vi.stubEnv("WAITRON_PRODUCER_ADDRESS", "1 Example Street, 00000 Nowhere (Province), Spain");
  const before = await snapshot();
  const res = await send();
  expect(res.status).toBe(200);
  const after = await snapshot();
  expect(after.records[1]!.sistemaInformatico).toMatchObject({
    NombreRazon: "PRODUCER PERSON",
    NIF: "00000000T",
  });
  expect(after.records[1]!.nombreRazonEmisor).toBe(before.records[0]!.nombreRazonEmisor);
  expect(after.records[1]!.idEmisorFactura).toBe(before.records[0]!.idEmisorFactura);
});

it("refuses a production correction while no producer is set, writing nothing", async () => {
  vi.stubEnv("WAITRON_PRODUCER_NAME", "");
  vi.stubEnv("WAITRON_PRODUCER_TAX_ID", "");
  vi.stubEnv("WAITRON_PRODUCER_ADDRESS", "");
  const saleId = await seedSale(suite.db, node, 2);
  const decision = await withTransaction(suite.db, async (tx) => {
    const original = await appendToChain(
      tx,
      node.nodeId,
      altaFor(node, saleId, 2, 2, "production"),
    );
    await tx
      .insert(verifactuSubmissions)
      .values({ registroId: original.id, estado: "rechazado", codigoError: "1161" });
    const filingCase = await openFilingCase(tx, {
      registroId: original.id,
      cause: "fiscal.registro_rechazado",
      evidence: { codigo: 1161, mensaje: null, csv: null },
      now: NOW,
    });
    return {
      ...body,
      caseRegistroId: filingCase.registroId,
      registroId: original.id,
      actionKey: "http-prod",
    };
  });
  environment = "production";
  const before = await snapshot();
  const res = await send(decision);
  expect(await res.json()).toMatchObject({ error: { code: "sif.producer_unset" } });
  expect(await snapshot()).toEqual(before);
});

it("200 invoices refused with one code and sent again through the route all go at the first pass", async () => {
  // The refusal every test here starts with, put right and accepted before the 200.
  expect((await send()).status).toBe(200);
  const pass = (aeat: ReturnType<typeof createFakeAeat>) => {
    const resolveClient = staticResolver(aeat.client());
    return drain({ db: suite.db, resolveClient, environment, skipRetryMs: 300_000 }, instant);
  };
  const read = () =>
    withTransaction(suite.db, (tx) => readFilingOverview(tx, { nodeId: node.nodeId, limit: 200 }));
  const refusing = createFakeAeat({ serverNow: NOW });
  for (let n = 2; n <= 201; n += 1) {
    const sale = await seedSale(suite.db, node, n);
    const alta = altaFor(node, sale, n, 2, environment);
    await withTransaction(suite.db, async (tx) => {
      const { id } = await appendToChain(tx, node.nodeId, alta);
      await tx.insert(verifactuSubmissions).values({ registroId: id });
    });
    refusing.reject(`${alta.input.IDEmisorFactura}|A/${n}|20-07-2026`, 1179, "Refused");
  }
  await pass(refusing);
  const { cases, progress } = await read();
  expect(progress.counts).toMatchObject({ pendiente: 0, aceptado: 1, rechazado: 200 });

  instant = new Date(NOW.getTime() + 3_600_000);
  for (const { registroId, record } of cases.reverse()) {
    const facts = { description: record.descripcionOperacion };
    const decision = { kind: "record-correction", registroId, actionKey: registroId, facts };
    const res = await sendUnder(undefined, { ...decision, reason: "Sent again unchanged." });
    expect(res.status, await res.clone().text()).toBe(200);
  }
  expect((await read()).progress.counts).toMatchObject({ pendiente: 200, rechazado: 0 });

  const sent = await pass(createFakeAeat({ serverNow: instant }));
  expect(sent).toMatchObject({ batchesSent: 1, recordsSubmitted: 200, recordsAccepted: 200 });
  const { counts } = (await read()).progress;
  expect(counts).toMatchObject({ pendiente: 0, aceptado: 201, rechazado: 0 });
});
