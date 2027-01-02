import { overpaidBillAlertSource } from "./overpaid-bill-alert.js";
import { collectionReleaseJob } from "./collection-release-job.js";
import { markIncidentHandled } from "@waitron/core";
import { mountReportApi } from "./report-api.js";
import { unzipSync } from "fflate";
import { sheetNamed, worksheetRows, worksheetText } from "./testing/xlsx-rows.js";
import { listAccountantExport, renderAccountantWorkbook } from "./accountant-export.js";
import { listTaxOfficeInvoices } from "./tax-office-list.js";
import { randomUUID } from "node:crypto";
import { deviceOrigin } from "@waitron/shared";
import { VerifactuBackend } from "@waitron/fiscal-verifactu";
import { reserveTenderRefund } from "./tender-refund-reservation.js";
import { systemClock } from "./till-backend.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { registerModulePermissions, startManagementSession } from "@waitron/identity";
import { FISCAL_PERMISSIONS } from "@waitron/fiscal-verifactu/src/permissions.js";
import { listFilingCases } from "@waitron/fiscal-verifactu/src/filing-cases.js";
import { remedyRequestBody } from "@waitron/fiscal-verifactu/test/remedy-request.js";
import { mountRecordRemedies } from "@waitron/fiscal-verifactu/src/record-remedy-routes.js";
import { steadyClock } from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { expect, it, onTestFinished, vi } from "vitest";
import {
  type Database,
  type Transaction,
  collectionSchedule,
  handoverActivations,
  handoverPaymentDifferences,
  withNodeTransaction,
  tenders,
  refunds,
  sales,
  saleSettlements,
  saleLines,
  invoiceSeries,
  stampDeployment,
  withTransaction,
  writeNodeMembership,
  readNodeMembership,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  appendHandoverEventTx,
  beginHandoverOperationTx,
  readHandoverOperation,
  readOpenHandoverOperation,
} from "@waitron/node-db";
import { seedNode as bareNode, seedPerson, seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { payments, recordRefund } from "@waitron/payments";
import { getHeldOrder, listHeldOrders } from "./working-order-held-read.js";
import { ALL_MODULES } from "@waitron/composition";
import type { WaitronModule } from "@waitron/module";
import { loadKeyRing, nodeSigningPublicKey } from "@waitron/credentials";
import { endorseKey, signDocumentBody, type CanonicalValue } from "@waitron/membership";
import { createFakeAeat } from "@waitron/verifactu/testing";
import { TEST_MIGRATIONS } from "@waitron/fiscal-verifactu/test/migrations.js";
import {
  seedFixtureSif,
  withoutIdentityTriggers,
} from "@waitron/fiscal-verifactu/test/sif-fixture.js";
import {
  altaFor,
  setFixtureTotals,
  seedNode,
  seedSale,
  type SeededNode,
} from "@waitron/fiscal-verifactu/src/testing/seed.js";
import { appendToChain } from "@waitron/fiscal-verifactu/src/chain.js";
import { queueSubmission } from "@waitron/fiscal-verifactu/src/queue-submission.js";
import { drain, DEFAULT_SKIP_RETRY_MS } from "@waitron/fiscal-verifactu/src/drain.js";
import {
  readReturnedOriginals,
  makeReturnedBatches,
  receiveReturnedOriginals,
  type ReturnRow,
} from "@waitron/fiscal-verifactu/src/handover-return.js";
import { establishNodeIdentity, readNodeIdentityKey } from "./node-identity.js";
import { pinMainBoxKey } from "./testing/pinned-main-box.js";
import { computeDailyClose, computeVatReturn, mapModelo303 } from "@waitron/reporting";
import { AppError, decimal, jobOrigin, saleId as brandSaleId, type SaleId } from "@waitron/shared";
import { appendChainEntries } from "@waitron/workforce/test/fixtures.js";
import { readRefundableTenders } from "./tender-refund-balance.js";
import {
  readReturnInventory,
  formerMainForReturn,
  returnDigest,
  returnVenue,
  runReturnRecordsPass,
  startReturnRecordsDuty,
} from "./return-records.js";
import { returnTrading } from "./testing/returning-box.js";
import { mountReturnRecordsApi } from "./return-records-api.js";
import { returnStopAlertSource, type ReturnStops } from "./return-stop-alert.js";
import { readHoldings } from "./old-box-holdings.js";
import * as signing from "./handover-signing.js";
import { orderReset } from "./reset-order.js";
import { mountResetOrderApi } from "./reset-order-api.js";
import {
  cancelOn,
  openSuccessorInstallation,
  recordTakeover,
} from "@waitron/fiscal-verifactu/test/takeover-fixture.js";

const old = useVenueDb({ migrations: TEST_MIGRATIONS });
const current = useVenueDb({ migrations: TEST_MIGRATIONS });
const ring = loadKeyRing({
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 10).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
});
const modules = ALL_MODULES.filter((module) => module.name === "fiscal-verifactu");
const now = new Date("2026-07-21T00:01:00.000Z");

it("returns a real fiscal tail between isolated boxes and files it through the receiver's normal outbox", async () => {
  const source = await seedNode(old.db, "Source");
  const receiverId = await bareNode(old.db);
  await old.db
    .insert(invoiceSeries)
    .values({ nodeId: receiverId, code: "Receiver", purpose: "standard" });
  const [identity] = old.db.all<{ nif: string; numero_instalacion: string }>(
    sql`select nif, numero_instalacion from verifactu_identities where id = ${source.sifId}`,
  );
  await withTransaction(old.db, (tx) =>
    seedFixtureSif(tx, {
      nodeId: receiverId,
      nif: identity!.nif,
      idSistemaInformatico: "WT",
      numeroInstalacion: "2",
    }),
  );
  await stampDeployment(old.db, "preproduction");
  await establishNodeIdentity({ ownerDb: old.db, node: old.node, ring }, source.nodeId);
  await copyBase();
  await establishNodeIdentity({ ownerDb: current.db, node: current.node, ring }, receiverId);
  const sourceKey = await readNodeIdentityKey(old.node, ring, source.nodeId);
  const receiverKey = await readNodeIdentityKey(current.node, ring, receiverId);
  await pinMainBoxKey(current.node, receiverId, {
    nodeId: source.nodeId,
    publicKey: nodeSigningPublicKey(sourceKey),
  });
  const body = {
    term: 2,
    nodes: [
      {
        nodeId: receiverId,
        contactUrl: "https://receiver.test",
        standing: "serving-primary" as const,
      },
      { nodeId: source.nodeId, contactUrl: "https://source.test", standing: "sell-only" as const },
    ],
  };
  const chart = {
    body,
    signerNodeId: receiverId,
    signature: signDocumentBody(body, receiverKey),
    endorsements: [
      endorseKey(receiverId, nodeSigningPublicKey(receiverKey), source.nodeId, sourceKey),
    ],
  };
  await writeNodeMembership(current.db, chart);
  const saleId = await seedSale(old.db, source, 1);
  const pending = altaFor(source, saleId, 1, 1, "preproduction");
  pending.input.IDEmisorFactura = identity!.nif;
  pending.input.SistemaInformatico.NumeroInstalacion = identity!.numero_instalacion;
  pending.input.NumSerieFactura = "Source/1";
  await withTransaction(old.db, (tx) => appendToChain(tx, source.nodeId, pending));
  await writeNodeMembership(old.db, chart);
  const originals = await withTransaction(old.db, (tx) => readReturnedOriginals(tx, source.nodeId));
  const app = new Hono();
  let wakes = 0;
  mountReturnRecordsApi(
    app,
    {
      returnStops: new Map(),
      db: current.db,
      node: current.node,
      ring,
      nodeId: receiverId,
      modules,
      requireWritable: () => {},
      wake: () => {
        wakes++;
      },
      now: () => now,
      tradingContext: { nodeId: receiverId, locale: "es", simplifiedInvoiceLimit: null },
      trading: returnTrading(current.db),
    },
    () => {},
  );

  const send = () =>
    runReturnRecordsPass({
      db: old.db,
      node: old.node,
      ring,
      nodeId: source.nodeId,
      modules,
      stopped: () => false,
      fetch: async (url, init) => app.request(String(url), init),
    });
  expect(await send()).toBe("confirmed");
  expect(current.db.all<ReturnRow>(sql`select * from verifactu_records`)).toEqual(
    originals.records,
  );
  expect(
    current.db.all(sql`select r.id, r.num_serie_factura as invoice, m.received_at as receivedAt
      from returned_invoice_records m join verifactu_records r on r.id = m.record_id`),
  ).toEqual([{ id: originals.records[0]!.id, invoice: "Source/1", receivedAt: now.toISOString() }]);
  expect(wakes).toBe(1);
  await old.db.insert(tenders).values({
    id: "late-payment",
    saleId,
    method: "cash",
    amount: 200,
    tipAmount: 0,
    settledAt: now.toISOString(),
  });
  await current.db.insert(tenders).values({
    id: "late-payment",
    saleId,
    method: "cash",
    amount: 300,
    tipAmount: 0,
    settledAt: now.toISOString(),
  });
  expect(await send()).toBe("clash");
  expect(await withTransaction(current.db, listFilingCases)).toEqual([]);
  registerModulePermissions(FISCAL_PERMISSIONS);
  const token = await withTransaction(current.db, async (tx) => {
    const [person] = await seedPersons(tx, { displayName: "Administrator", role: "admin" });
    const session = await startManagementSession(tx, { method: "password", personId: person!.id });
    await setFreshManagementSignIn(tx, session.token);
    return session.token;
  });
  const differences = () => current.db.select().from(handoverPaymentDifferences);
  expect(await differences()).toEqual([]);
  const operationId = "payment-switch";
  await current.db.insert(handoverActivations).values({
    operationId,
    scenario: "emergency",
    sourceNodeId: source.nodeId,
    destinationNodeId: receiverId,
    evidence: {
      purpose: "waitron.handover.declaration.v1",
      body: {},
      signerNodeId: receiverId,
      signature: "signature",
    },
    personId: await seedPerson(current.db, { id: "person", displayName: "Handover operator" }),
    activatedAt: "2026-07-20T10:00:00.000Z",
  });
  expect(await send()).toBe("confirmed");
  const saved = await differences();
  expect(saved).toMatchObject([
    {
      operationId,
      saleId,
      differenceKey: "payment",
      oldBox: [{ method: "cash", amount: 200 }],
      newBox: [{ method: "cash", amount: 300 }],
    },
  ]);
  const events = () =>
    current.db.all<{ id: string }>(
      sql`select id from incidents where code='handover.payment_difference'`,
    );
  expect(events()).toHaveLength(1);
  await withTransaction(current.db, (tx) =>
    markIncidentHandled(tx, { id: events()[0]!.id, personId: null, handledAt: now }),
  );
  const restarted = startReturnRecordsDuty({
    db: old.db,
    node: old.node,
    ring,
    nodeId: source.nodeId,
    modules,
    stateDir: join(tmpdir(), "waitron-return-no-state"),
    log: () => {},
    fetch: async (url, init) => app.request(String(url), init),
  });
  try {
    await vi.waitFor(() => expect(restarted.state()).toBe("confirmed"));
  } finally {
    await restarted.stop();
  }
  expect(await send()).toBe("confirmed");
  expect(await withTransaction(current.db, listFilingCases)).toEqual([]);
  expect(
    current.db.all<{ amount: number }>(sql`select amount from tenders where id = 'late-payment'`),
  ).toEqual([{ amount: 300 }]);
  const aeat = createFakeAeat({ serverNow: now, tiempoEsperaInicial: 60 });
  aeat.reject(`${identity!.nif}|Source/1|20-07-2026`, 1161, "Wrong detail");
  const filed = await drain(
    {
      db: current.db,
      resolveClient: async () => aeat.client(),
      environment: "preproduction",
      skipRetryMs: DEFAULT_SKIP_RETRY_MS,
    },
    now,
  );
  expect(filed.recordsSubmitted).toBe(1);
  expect(filed.recordsAccepted).toBe(0);
  expect(filed.recordsHalted).toBe(1);

  const [filingCase] = await withTransaction(current.db, listFilingCases);
  expect(filingCase).toMatchObject({
    registroId: originals.records[0]!.id,
    cause: "fiscal.registro_rechazado",
    status: "open",
  });
  await current.db.insert(tenders).values({
    id: "later-main-tip",
    saleId,
    method: "cash",
    amount: 1,
    tipAmount: 1,
    settledAt: now.toISOString(),
  });
  expect(await send()).toBe("confirmed");
  expect(await differences()).toEqual(saved);
  expect(events()).toHaveLength(1);
  const reports = new Hono();
  mountReportApi(
    reports,
    { db: current.db, cfg: { nodeId: receiverId }, venueLocale: "en-GB" },
    () => {},
  );
  const report = (suffix = "") =>
    reports.request("/management-api/reports/copied-bills" + suffix, {
      headers: { cookie: `${MANAGEMENT_COOKIE}=${token}` },
    });
  expect(await (await report()).json()).toMatchObject({
    rows: [],
    differences: [
      {
        invoice: "GSource/1",
        sourceName: "Node Source",
        destinationName: "Test node",
        oldBox: saved[0]!.oldBox,
        newBox: saved[0]!.newBox,
      },
    ],
  });
  const sheet = sheetNamed(
    unzipSync(new Uint8Array(await (await report("/download")).arrayBuffer())),
    "Payment differences",
  );
  expect(sheet).toBeDefined();
  expect(worksheetRows(sheet!)[1]).toEqual(
    expect.arrayContaining(["GSource/1", "Node Source", "Test node", "Cash", "2.00", "3.00"]),
  );
  expect(await withTransaction(current.db, listFilingCases)).toEqual([filingCase]);
  const remedies = new Hono();
  mountRecordRemedies(
    remedies,
    {
      db: current.db,
      recordGeneration: {
        nodeId: receiverId,
        environment: "preproduction",
        clock: { ...steadyClock, now: () => ({ ...steadyClock.now(), instant: now }) },
        requireClockConfirmed: () => {},
        requireWritable: () => {},
        returnSource: (tx) =>
          formerMainForReturn({ db: current.db, node: current.node, ring, nodeId: receiverId }, tx),
      },
    },
    () => {},
  );
  const correction = await remedies.request("/management-api/fiscal-records/remedy", {
    method: "POST",
    headers: { cookie: `${MANAGEMENT_COOKIE}=${token}`, "content-type": "application/json" },
    body: JSON.stringify(
      remedyRequestBody({
        kind: "record-correction",
        caseRecordId: String(originals.records[0]!.id),
        recordId: String(originals.records[0]!.id),
        actionKey: "return-correction",
        reason: "Correct the description",
        facts: { description: "Corrected restaurant service" },
      }),
    ),
  });
  expect(correction.status, await correction.clone().text()).toBe(200);
  const corrected = (await correction.json()) as { registroId: string };
  const settled = await withTransaction(current.db, listFilingCases);
  expect(settled).toEqual([
    expect.objectContaining({
      ...filingCase,
      registroId: originals.records[0]!.id,
      events: expect.any(Array),
      status: "resolved",
    }),
  ]);
  expect(await send()).toBe("confirmed");
  expect(await withTransaction(current.db, listFilingCases)).toEqual(settled);
  expect(
    current.db.all<ReturnRow>(
      sql`select * from verifactu_records where id = ${originals.records[0]!.id}`,
    ),
  ).toEqual(originals.records);
  expect(
    current.db.all<{
      node_id: string;
      corrects_registro_id: string;
    }>(sql`select node_id, corrects_registro_id
    from verifactu_records where id = ${corrected.registroId}`),
  ).toEqual([{ node_id: receiverId, corrects_registro_id: originals.records[0]!.id }]);
  const nextSend = new Date(now.getTime() + 60_000);
  const accepted = createFakeAeat({ serverNow: nextSend, tiempoEsperaInicial: 60 });
  const correctionFiling = await drain(
    {
      db: current.db,
      resolveClient: async () => accepted.client(),
      environment: "preproduction",
      skipRetryMs: DEFAULT_SKIP_RETRY_MS,
    },
    nextSend,
  );
  expect(correctionFiling.recordsAccepted).toBe(1);
  expect(
    current.db.all<{ estado: string; csv: string | null }>(
      sql`select estado, csv from verifactu_submissions where registro_id = ${corrected.registroId}`,
    ),
  ).toEqual([{ estado: "aceptado", csv: expect.any(String) }]);
  const clashing = await modules[0]!.handover!.returnRecords!.read(old.db, source.nodeId);
  (clashing[0] as unknown as { records: ReturnRow[] }).records[0]!.offset_minutos = 60;
  const heldBeforeStop = current.db.all<ReturnRow>(sql`select * from verifactu_records`);
  const read = vi.spyOn(modules[0]!.handover!.returnRecords!, "read").mockResolvedValue(clashing);
  try {
    let status = 0;
    let refusal: unknown;
    expect(
      await runReturnRecordsPass({
        db: old.db,
        node: old.node,
        ring,
        nodeId: source.nodeId,
        modules,
        stopped: () => false,
        fetch: async (url, init) => {
          const response = await app.request(String(url), init);
          status = response.status;
          refusal = await response.clone().json();
          return response;
        },
      }),
    ).toBe("record-clash");
    expect(status).toBe(409);
    expect(refusal).toMatchObject({ error: { code: "fiscal.return_record_clash" } });
    expect(old.db.all<ReturnRow>(sql`select * from verifactu_records`)).toEqual(originals.records);
    expect(current.db.all<ReturnRow>(sql`select * from verifactu_records`)).toEqual(heldBeforeStop);
  } finally {
    read.mockRestore();
  }
});

/**
 * The replaced main box (`old`, its chart naming it sell-only) and the new main box (`current`),
 * whose emergency takeover from it is activated, answering returns through `modules`.
 * `seedOldBox` runs after the base copy and before `old` holds the chart.
 */
async function activatedTakeover(options: {
  log?: Parameters<typeof mountReturnRecordsApi>[2];
  scenario?: "emergency" | "controlled";
  operationId: string;
  modules: WaitronModule[];
  returnStops?: ReturnStops;
  now?: () => Date;
  beforeCopy?: (source: SeededNode) => Promise<string[]>;
  seedOldBox?: (source: SeededNode) => Promise<void>;
}) {
  const { operationId } = options;
  const source = await seedNode(old.db, "Source");
  const receiverId = await bareNode(old.db);
  await stampDeployment(old.db, "preproduction");
  await establishNodeIdentity({ ownerDb: old.db, node: old.node, ring }, source.nodeId);
  await copyBase(await options.beforeCopy?.(source));
  await establishNodeIdentity({ ownerDb: current.db, node: current.node, ring }, receiverId);
  const sourceKey = await readNodeIdentityKey(old.node, ring, source.nodeId);
  const receiverKey = await readNodeIdentityKey(current.node, ring, receiverId);
  await pinMainBoxKey(current.node, receiverId, {
    nodeId: source.nodeId,
    publicKey: nodeSigningPublicKey(sourceKey),
  });
  const body = {
    term: 2,
    nodes: [
      {
        nodeId: receiverId,
        contactUrl: "https://receiver.test",
        standing: "serving-primary" as const,
      },
      { nodeId: source.nodeId, contactUrl: "https://source.test", standing: "sell-only" as const },
    ],
  };
  const chart = {
    body,
    signerNodeId: receiverId,
    signature: signDocumentBody(body, receiverKey),
    endorsements: [
      endorseKey(receiverId, nodeSigningPublicKey(receiverKey), source.nodeId, sourceKey),
    ],
  };
  await writeNodeMembership(current.db, chart);
  await options.seedOldBox?.(source);
  await writeNodeMembership(old.db, chart);
  await withNodeTransaction(current.node, (tx) =>
    beginHandoverOperationTx(tx, {
      nodeId: receiverId,
      operationId,
      role: "destination",
      scenario: options.scenario ?? "emergency",
      sourceNodeId: source.nodeId,
      destinationNodeId: receiverId,
      binding: {},
      fingerprint: operationId,
      state: "activated",
      waitingReason: null,
    }),
  );
  await current.db.insert(handoverActivations).values({
    operationId,
    scenario: options.scenario ?? "emergency",
    sourceNodeId: source.nodeId,
    destinationNodeId: receiverId,
    evidence: {
      purpose: "waitron.handover.declaration.v1",
      body: {},
      signerNodeId: receiverId,
      signature: "signature",
    },
    personId: await seedPerson(current.db, { id: "person", displayName: "Handover operator" }),
    activatedAt: "2026-07-20T10:00:00.000Z",
  });
  const app = new Hono();
  mountReturnRecordsApi(
    app,
    {
      db: current.db,
      node: current.node,
      ring,
      nodeId: receiverId,
      modules: options.modules,
      requireWritable: () => {},
      wake: () => {},
      now: options.now ?? (() => now),
      returnStops: options.returnStops ?? new Map(),
      tradingContext: { nodeId: receiverId, locale: "es", simplifiedInvoiceLimit: null },
      trading: returnTrading(current.db),
    },
    options.log ?? (() => {}),
  );
  return { source, receiverId, app };
}

it.each([
  ["no records", false],
  ["one record", false],
  ["one record", true],
] as const)(
  "closes the new main box's takeover once a return holding %s is accounted (confirmation held: %s)",
  async (holding, held) => {
    const operationId = "real-takeover";
    const { source, receiverId, app } = await activatedTakeover({
      operationId,
      modules,
      seedOldBox: async (seeded) => {
        if (holding !== "one record") return;
        const pending = await originalFor(old.db, seeded, await seedSale(old.db, seeded, 1));
        await withTransaction(old.db, (tx) => appendToChain(tx, seeded.nodeId, pending));
      },
    });
    if (held) {
      // As if confirmed by this box before it was restored from a copy taken earlier.
      const batches: string[] = [];
      for (const module of modules)
        for (const payload of (await module.handover?.returnRecords?.read(old.db, source.nodeId)) ??
          [])
          batches.push(returnDigest({ module: module.name, payload }));
      await withNodeTransaction(old.node, (tx) =>
        appendHandoverEventTx(tx, {
          nodeId: source.nodeId,
          operationId: null,
          kind: "return_confirmed",
          detail: { destinationNodeId: receiverId, inventory: returnDigest(batches) },
          envelope: "{}",
        }),
      );
    }
    const requests: string[] = [];
    expect(
      await runReturnRecordsPass({
        db: old.db,
        node: old.node,
        ring,
        nodeId: source.nodeId,
        modules,
        stopped: () => false,
        fetch: async (url, init) => {
          requests.push(String(url));
          return app.request(String(url), init);
        },
      }),
    ).toBe("confirmed");
    expect(requests).toHaveLength(1);
    expect(current.db.all(sql`select record_id from returned_invoice_records`)).toHaveLength(
      holding === "one record" ? 1 : 0,
    );
    expect((await readHandoverOperation(current.node, receiverId, operationId))?.state).toBe(
      "return_complete",
    );
    expect(await readOpenHandoverOperation(current.node, receiverId)).toBeNull();
  },
);

it("keeps every returned invoice record and the takeover waiting when the main box refuses a working-time entry", async () => {
  const withHours = ALL_MODULES.filter(
    (module) => module.name === "workforce" || module.name === "fiscal-verifactu",
  );
  const operationId = "hours-refused-takeover";
  let personId = "";
  const { source, receiverId, app } = await activatedTakeover({
    operationId,
    modules: withHours,
    seedOldBox: async (seeded) => {
      personId = await seedPerson(old.db, { displayName: "Ana" });
      const pending = await originalFor(old.db, seeded, await seedSale(old.db, seeded, 1));
      await withTransaction(old.db, (tx) => appendToChain(tx, seeded.nodeId, pending));
      await appendChainEntries(old.db, seeded.nodeId, [
        {
          personId,
          entryKind: "in",
          eventAt: "2026-07-20T09:00:00.000Z",
          eventOffsetMinutes: 0,
          recordedByPersonId: personId,
          origin: jobOrigin("dashboard"),
        },
      ]);
    },
  });
  // The main box already holds that entry's id, recorded at another time.
  const [person] = old.db.all<ReturnRow>(sql`select * from persons where id = ${personId}`);
  const [entry] = old.db.all<ReturnRow>(sql`select * from time_entries`);
  await insertRow(current.db, "persons", person!);
  await insertRow(current.db, "time_entries", {
    ...entry!,
    recorded_at: "2026-07-20T09:30:00.000Z",
  });
  const answers: { module: string; status: number; code?: string }[] = [];
  expect(
    await runReturnRecordsPass({
      db: old.db,
      node: old.node,
      ring,
      nodeId: source.nodeId,
      modules: withHours,
      stopped: () => false,
      fetch: async (url, init) => {
        const response = await app.request(String(url), init);
        const { module } = (JSON.parse(String(init?.body)) as { body: { module: string } }).body;
        const answer = (await response.clone().json()) as { error?: { code: string } };
        answers.push({ module, status: response.status, code: answer.error?.code });
        return response;
      },
    }),
  ).toBe("hours-refused");
  expect(answers).toEqual([
    { module: "fiscal-verifactu", status: 200, code: undefined },
    { module: "workforce", status: 409, code: "attendance.return_entry_clash" },
  ]);
  expect(current.db.all<ReturnRow>(sql`select * from verifactu_records`)).toEqual(
    old.db.all<ReturnRow>(sql`select * from verifactu_records`),
  );
  expect((await readHandoverOperation(current.node, receiverId, operationId))?.state).toBe(
    "return_pending",
  );
});

it("leaves the takeover waiting and reads hours-refused when a working-time entry cannot fit a batch", async () => {
  const withHours = ALL_MODULES.filter(
    (module) => module.name === "workforce" || module.name === "fiscal-verifactu",
  );
  const operationId = "hours-too-large-takeover";
  const entryBy = (personId: string, minute: number) => ({
    personId,
    entryKind: "in" as const,
    eventAt: `2026-07-20T09:0${minute}:00.000Z`,
    eventOffsetMinutes: 0,
    recordedByPersonId: personId,
    origin: jobOrigin("dashboard"),
  });
  let fits = "";
  const { source, receiverId, app } = await activatedTakeover({
    operationId,
    modules: withHours,
    seedOldBox: async (seeded) => {
      const ana = await seedPerson(old.db, { displayName: "Ana" });
      const giant = await seedPerson(old.db, { displayName: "a".repeat(205 * 1024) });
      const pending = await originalFor(old.db, seeded, await seedSale(old.db, seeded, 1));
      await withTransaction(old.db, (tx) => appendToChain(tx, seeded.nodeId, pending));
      [fits] = await appendChainEntries(old.db, seeded.nodeId, [entryBy(ana, 0)]);
      await appendChainEntries(old.db, seeded.nodeId, [entryBy(giant, 1)]);
    },
  });
  const answers: { module: string; status: number; error?: unknown }[] = [];
  expect(
    await runReturnRecordsPass({
      db: old.db,
      node: old.node,
      ring,
      nodeId: source.nodeId,
      modules: withHours,
      stopped: () => false,
      fetch: async (url, init) => {
        const response = await app.request(String(url), init);
        const { module } = (JSON.parse(String(init?.body)) as { body: { module: string } }).body;
        const answer = (await response.clone().json()) as { error?: unknown };
        answers.push({ module, status: response.status, error: answer.error });
        return response;
      },
    }),
  ).toBe("hours-refused");
  expect(answers).toEqual([
    { module: "fiscal-verifactu", status: 200, error: undefined },
    { module: "workforce", status: 200, error: undefined },
    {
      module: "workforce",
      status: 409,
      error: {
        code: "attendance.return_entry_invalid",
        params: { reason: "entry too large to return" },
      },
    },
  ]);
  expect(current.db.all<ReturnRow>(sql`select * from verifactu_records`)).toEqual(
    old.db.all<ReturnRow>(sql`select * from verifactu_records`),
  );
  expect(current.db.all<{ id: string }>(sql`select id from time_entries`)).toEqual([{ id: fits }]);
  expect((await readHandoverOperation(current.node, receiverId, operationId))?.state).toBe(
    "return_pending",
  );
});

async function insertRow(db: Database | Transaction, table: string, row: ReturnRow) {
  const entries = Object.entries(row);
  await db.execute(sql`insert into ${sql.identifier(table)}
    (${sql.join(
      entries.map(([key]) => sql.identifier(key)),
      sql`, `,
    )})
    values (${sql.join(
      entries.map(([, value]) => sql`${value}`),
      sql`, `,
    )})`);
}

it("returns an earlier box's records the main box lacks before the old box's own correction of one, and raises no set-aside alert", async () => {
  const earlier = await seedNode(old.db, "Earlier");
  const source = await seedNode(old.db, "Source");
  const receiver = await seedNode(old.db, "Receiver");
  const receiverId = receiver.nodeId;
  const [identity] = old.db.all<{ nif: string; numero_instalacion: string }>(
    sql`select nif, numero_instalacion from verifactu_identities where id = ${earlier.sifId}`,
  );
  await withoutIdentityTriggers(old.db, async (tx) => {
    for (const [node, installation] of [
      [source, "source"],
      [receiver, "receiver"],
    ] as const)
      await tx.execute(sql`update verifactu_identities
        set nif = ${identity!.nif}, numero_instalacion = ${installation} where id = ${node.sifId}`);
  });
  await stampDeployment(old.db, "preproduction");
  const aeat = createFakeAeat({ serverNow: now, tiempoEsperaInicial: 60 });
  const file = (db: Database, minutes = 0, tax = aeat) =>
    drain(
      {
        db,
        resolveClient: async () => tax.client(),
        environment: "preproduction",
        skipRetryMs: DEFAULT_SKIP_RETRY_MS,
      },
      new Date(now.getTime() + minutes * 60_000),
    );
  const earlierRecords: { saleId: SaleId; recordId: string }[] = [];
  for (let invoice = 1; invoice <= 3; invoice++) {
    const saleId = await seedSale(old.db, earlier, invoice);
    const pending = altaFor(earlier, saleId, invoice, invoice, "preproduction");
    pending.input.IDEmisorFactura = identity!.nif;
    pending.input.SistemaInformatico.NumeroInstalacion = identity!.numero_instalacion;
    pending.input.NumSerieFactura = `Earlier/${invoice}`;
    const record = await withTransaction(old.db, async (tx) => {
      const appended = await appendToChain(tx, earlier.nodeId, pending);
      await queueSubmission(tx, { registroId: appended.id, proximoIntentoEn: now });
      return appended;
    });
    earlierRecords.push({ saleId, recordId: record.id });
    if (invoice === 2) {
      expect((await file(old.db)).recordsAccepted).toBe(2);
      await copyBase(["sales", "verifactu_records", "verifactu_submissions"]);
    }
  }
  const third = earlierRecords[2]!;
  aeat.reject(`${identity!.nif}|Earlier/3|20-07-2026`, 1161, "Wrong detail");
  expect((await file(old.db, 2)).recordsHalted).toBe(1);
  await recordTakeover(old.db, earlier.nodeId, source.nodeId);
  registerModulePermissions(FISCAL_PERMISSIONS);
  const token = await withTransaction(old.db, async (tx) => {
    const [person] = await seedPersons(tx, { displayName: "Administrator", role: "admin" });
    const session = await startManagementSession(tx, { method: "password", personId: person!.id });
    await setFreshManagementSignIn(tx, session.token);
    return session.token;
  });
  const remedies = new Hono();
  mountRecordRemedies(
    remedies,
    {
      db: old.db,
      recordGeneration: {
        nodeId: source.nodeId,
        environment: "preproduction",
        clock: { ...steadyClock, now: () => ({ ...steadyClock.now(), instant: now }) },
        requireClockConfirmed: () => {},
        requireWritable: () => {},
        returnSource: async () => earlier.nodeId,
      },
    },
    () => {},
  );
  const remedy = await remedies.request("/management-api/fiscal-records/remedy", {
    method: "POST",
    headers: { cookie: `${MANAGEMENT_COOKIE}=${token}`, "content-type": "application/json" },
    body: JSON.stringify(
      remedyRequestBody({
        kind: "record-correction",
        caseRecordId: third.recordId,
        recordId: third.recordId,
        actionKey: "return-correction",
        reason: "Correct the description",
        facts: { description: "Corrected restaurant service" },
      }),
    ),
  });
  expect(remedy.status, await remedy.clone().text()).toBe(200);
  const corrected = { id: ((await remedy.json()) as { registroId: string }).registroId };
  expect(
    old.db.all(sql`select node_id, corrects_registro_id from verifactu_records
      where id = ${corrected.id}`),
  ).toEqual([{ node_id: source.nodeId, corrects_registro_id: third.recordId }]);

  await establishNodeIdentity({ ownerDb: old.db, node: old.node, ring }, source.nodeId);
  await establishNodeIdentity({ ownerDb: current.db, node: current.node, ring }, receiverId);
  const sourceKey = await readNodeIdentityKey(old.node, ring, source.nodeId);
  const receiverKey = await readNodeIdentityKey(current.node, ring, receiverId);
  await pinMainBoxKey(current.node, receiverId, {
    nodeId: source.nodeId,
    publicKey: nodeSigningPublicKey(sourceKey),
  });
  const body = {
    term: 2,
    nodes: [
      {
        nodeId: receiverId,
        contactUrl: "https://receiver.test",
        standing: "serving-primary" as const,
      },
      { nodeId: source.nodeId, contactUrl: "https://source.test", standing: "sell-only" as const },
    ],
  };
  const chart = {
    body,
    signerNodeId: receiverId,
    signature: signDocumentBody(body, receiverKey),
    endorsements: [
      endorseKey(receiverId, nodeSigningPublicKey(receiverKey), source.nodeId, sourceKey),
    ],
  };
  await writeNodeMembership(current.db, chart);
  await writeNodeMembership(old.db, chart);
  const operationId = "real-takeover";
  await withNodeTransaction(current.node, (tx) =>
    beginHandoverOperationTx(tx, {
      nodeId: receiverId,
      operationId,
      role: "destination",
      scenario: "emergency",
      sourceNodeId: source.nodeId,
      destinationNodeId: receiverId,
      binding: {},
      fingerprint: operationId,
      state: "activated",
      waitingReason: null,
    }),
  );
  await current.db.insert(handoverActivations).values({
    operationId,
    scenario: "emergency",
    sourceNodeId: source.nodeId,
    destinationNodeId: receiverId,
    evidence: {
      purpose: "waitron.handover.declaration.v1",
      body: {},
      signerNodeId: receiverId,
      signature: "signature",
    },
    personId: await seedPerson(current.db, { id: "person", displayName: "Handover operator" }),
    activatedAt: "2026-07-20T10:00:00.000Z",
  });
  const app = new Hono();
  const receiverDeps = {
    returnStops: new Map(),
    db: current.db,
    node: current.node,
    ring,
    nodeId: receiverId,
    modules,
    requireWritable: () => {},
    wake: () => {},
    now: () => now,
    tradingContext: { nodeId: receiverId, locale: "es", simplifiedInvoiceLimit: null },
    trading: returnTrading(current.db),
  };
  mountReturnRecordsApi(app, receiverDeps, () => {});
  mountResetOrderApi(app, { ...receiverDeps, reloadStream: async () => {} }, () => {});
  const heard = { holdings: await readHoldings(current.db, modules), heardAt: now };
  expect(heard.holdings).toEqual({
    "fiscal-verifactu": [
      expect.objectContaining({ nodeId: earlier.nodeId, sifId: earlier.sifId, count: 2 }),
    ],
  });

  expect(
    await runReturnRecordsPass({
      db: old.db,
      node: old.node,
      ring,
      nodeId: source.nodeId,
      modules,
      mainHoldings: () => heard,
      stopped: () => false,
      fetch: async (url, init) => app.request(String(url), init),
    }),
  ).toBe("confirmed");
  const delivery = () =>
    current.db.all<{ id: string; estado: string }>(sql`select r.id, s.estado
      from verifactu_records r join verifactu_submissions s on s.registro_id = r.id
      where r.id in (${third.recordId}, ${corrected.id}) order by r.node_id = ${source.nodeId}`);
  expect(delivery()).toEqual([
    { id: third.recordId, estado: "rechazado" },
    { id: corrected.id, estado: "pendiente" },
  ]);
  // The fake refuses a key it was told to refuse for good, so the correction goes to a fresh one.
  const filed = await file(
    current.db,
    4,
    createFakeAeat({ serverNow: now, tiempoEsperaInicial: 60 }),
  );
  expect(filed.recordsSubmitted).toBe(1);
  expect(filed.recordsAccepted).toBe(1);
  expect(delivery()).toEqual([
    { id: third.recordId, estado: "rechazado" },
    { id: corrected.id, estado: "aceptado" },
  ]);

  const [person] = await withTransaction(current.db, (tx) =>
    seedPersons(tx, { displayName: "Owner", role: "admin" }),
  );
  const order = await orderReset(
    { db: current.db, node: current.node, nodeId: receiverId },
    { targetNodeId: source.nodeId, personId: person!.id, acceptLoss: false },
  );
  const query = await signing.signAsThisBox(
    { node: old.node, ring, nodeId: source.nodeId },
    "reset-query",
    {
      venue: (await returnVenue({ db: old.db })) as CanonicalValue,
      sourceNodeId: source.nodeId,
      destinationNodeId: receiverId,
      nonce: "after-return",
      holdings: await readHoldings(old.db, modules),
      ack: { orderId: order.orderId, setAside: true, lacking: {} },
    },
  );
  const answer = await app.request("/api/node/reset-order", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(query),
  });
  expect(answer.status, await answer.clone().text()).toBe(200);
  expect(((await answer.json()) as { body: { lacking: unknown } }).body.lacking).toEqual({
    "fiscal-verifactu": [],
  });
  expect(
    current.db.all(sql`select kind from activity_log where kind = 'handover.reset_acknowledged'`),
  ).toHaveLength(1);
  expect(
    current.db.all(sql`select code from incidents where code = 'chain.set_aside_on_reset'`),
  ).toEqual([]);
});

async function copyBase(extra: readonly string[] = []) {
  await withTransaction(current.db, async (tx) => {
    for (const table of [
      "taxpayer",
      "settings",
      "day_cutover_changes",
      "device_profiles",
      "nodes",
      "invoice_series",
      "verifactu_identities",
      "devices",
      "deployment",
      ...extra,
    ])
      for (const row of old.db.all<ReturnRow>(sql`select * from ${sql.identifier(table)}`))
        await insertRow(tx, table, row);
  });
}

it("counts returned VAT and settled payments without changing the new main's own day-close", async () => {
  const source = await seedNode(old.db, "Source");
  const receiver = await seedNode(old.db, "Receiver");
  const receiverId = receiver.nodeId;
  await copyBase();
  const clock = {
    businessDay: "2026-07-20",
    timeZone: "Europe/Madrid",
    dayCutover: "05:00",
    cutoverChanges: [],
  };
  const [sale] = await old.db
    .insert(sales)
    .values({
      source: "device",
      deviceId: source.deviceId,
      nodeId: source.nodeId,
      seriesId: source.seriesId,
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
  const [ownSale] = await current.db
    .insert(sales)
    .values({
      ...sale!,
      id: "10000000-0000-4000-8000-000000000003",
      nodeId: receiverId,
      seriesId: receiver.seriesId,
      deviceId: receiver.deviceId,
    })
    .returning();
  const [ownIdentity] = current.db.all<{ nif: string; numero_instalacion: string }>(
    sql`select nif,numero_instalacion from verifactu_identities where id=${receiver.sifId}`,
  );
  const ownPending = altaFor(receiver, brandSaleId(ownSale!.id), 1, 1);
  ownPending.input.IDEmisorFactura = ownIdentity!.nif;
  ownPending.input.SistemaInformatico.NumeroInstalacion = ownIdentity!.numero_instalacion;
  await withTransaction(current.db, (tx) => appendToChain(tx, receiverId, ownPending));
  const ownBefore = await withTransaction(current.db, (tx) =>
    computeDailyClose(tx, { ...clock, nodeIds: [receiverId] }),
  );
  expect(ownBefore).toMatchObject({
    counts: { sales: 1, corrections: 0, voids: 0 },
    vat: { grossTotal: "123.45" },
  });
  const pending = await originalFor(old.db, source, brandSaleId(sale!.id));
  await withTransaction(old.db, async (tx) => {
    await appendToChain(tx, source.nodeId, pending);
    await tx.insert(tenders).values({
      id: "returned-tender",
      saleId: sale!.id,
      method: "cash",
      amount: 12345,
      tipAmount: 0,
      settledAt: "2026-07-20T17:21:00.000Z",
    });
    await tx.insert(saleSettlements).values({
      id: "returned-settlement",
      saleId: sale!.id,
      settledAt: "2026-07-20T17:21:00.000Z",
    });
  });
  const snapshot = await withTransaction(old.db, (tx) => readReturnedOriginals(tx, source.nodeId));
  for (const batch of makeReturnedBatches(snapshot))
    expect(
      await withTransaction(current.db, (tx) =>
        receiveReturnedOriginals(tx, source.nodeId, batch, now),
      ),
    ).toEqual({ complete: true });
  const vat = await withTransaction(current.db, (tx) =>
    computeVatReturn(tx, { year: 2026, period: { kind: "month", month: 7 } }),
  );
  expect(vat.byRate).toEqual([{ rate: "21.00", base: "204.04", tax: "42.86" }]);
  const day = { from: clock.businessDay, to: clock.businessDay };
  const office = await withTransaction(current.db, (tx) =>
    listTaxOfficeInvoices(tx, { issued: { ...day, timeZone: clock.timeZone }, limit: 50 }),
  );
  expect(office.rows.map((row) => [row.id, row.number, row.total])).toEqual(
    expect.arrayContaining([
      [sale!.id, "GSource/1", "123.45"],
      [ownSale!.id, "GReceiver/1", "123.45"],
    ]),
  );
  expect(office.rows).toHaveLength(2);
  const workbook = await renderAccountantWorkbook(
    await withTransaction(current.db, (tx) => listAccountantExport(tx, day)),
    "en",
  );
  const returned = worksheetRows(worksheetText(workbook)).filter(
    (cells) => cells[2] === "GSource/1",
  );
  expect(returned.map((cells) => cells.slice(11, 15))).toEqual([
    ["21.00", "102.02", "21.43", "123.45"],
  ]);
  expect(mapModelo303(vat).boxes).toMatchObject({
    "07": "204.04",
    "09": "42.86",
    "27": "42.86",
    "46": "42.86",
  });
  expect(
    await withTransaction(current.db, (tx) =>
      computeDailyClose(tx, { ...clock, nodeIds: [receiverId] }),
    ),
  ).toEqual(ownBefore);
  expect(
    await withTransaction(current.db, (tx) =>
      computeDailyClose(tx, { ...clock, nodeIds: [source.nodeId] }),
    ),
  ).toMatchObject({
    counts: { sales: 1, corrections: 0, voids: 0 },
    cash: { tenderTotal: "123.45", tipTotal: "0.00" },
  });
  expect(await withTransaction(current.db, (tx) => readRefundableTenders(tx, sale!.id))).toEqual([
    {
      tenderId: "returned-tender",
      method: "cash",
      last4: null,
      appliedRemaining: "123.45",
      tipRemaining: "0.00",
      pendingRefundId: null,
      manual: false,
    },
  ]);
  await seedPerson(old.db, { id: "operator", displayName: "Refund operator" });
  await seedPerson(old.db, { id: "manager", displayName: "Refund manager" });
  await old.db.insert(refunds).values({
    id: "returned-refund",
    saleId: sale!.id,
    tenderId: "returned-tender",
    submissionId: "returned-refund-submission",
    fingerprint: "returned-refund-fingerprint",
    appliedAmount: 12345,
    reason: "Service returned",
    authorizedBy: "manager",
    requestedBy: "operator",
    source: "device",
    deviceId: source.deviceId,
    nodeId: source.nodeId,
    method: "cash",
    state: "completed",
    createdAt: "2026-07-20T17:21:01.000Z",
    completedAt: "2026-07-20T17:21:02.000Z",
  });
  expect(await withTransaction(old.db, (tx) => readRefundableTenders(tx, sale!.id))).toEqual([]);
  const refunded = await withTransaction(old.db, (tx) => readReturnedOriginals(tx, source.nodeId));
  for (const batch of makeReturnedBatches(refunded)) {
    expect(
      await withTransaction(current.db, (tx) =>
        receiveReturnedOriginals(tx, source.nodeId, batch, now),
      ),
    ).toEqual({ complete: true });
  }
  expect(await withTransaction(current.db, (tx) => readRefundableTenders(tx, sale!.id))).toEqual(
    [],
  );
  expect(current.db.all<ReturnRow>(sql`select * from refunds`)).toEqual(
    old.db.all<ReturnRow>(sql`select * from refunds`),
  );
});

async function originalFor(db: Database, source: SeededNode, saleId: SaleId, number = 1) {
  const [identity] = db.all<{ nif: string; numero_instalacion: string }>(
    sql`select nif, numero_instalacion from verifactu_identities where id = ${source.sifId}`,
  );
  const pending = altaFor(source, saleId, number, number);
  pending.input.IDEmisorFactura = identity!.nif;
  pending.input.SistemaInformatico.NumeroInstalacion = identity!.numero_instalacion;
  return pending;
}

async function pendingCardOriginal() {
  const source = await seedNode(old.db, "Source");
  const receiver = await seedNode(old.db, "Receiver");
  await copyBase();
  const order = await seedWorkingOrder(old.db, {
    nodeId: source.nodeId,
    status: "settled",
    settledAt: "2026-07-20T17:21:00.000Z",
  });
  const saleId = await seedSale(old.db, source, 1);
  const pending = await originalFor(old.db, source, saleId);
  await withTransaction(old.db, (tx) => appendToChain(tx, source.nodeId, pending));
  await old.db.insert(tenders).values({
    id: "pending-card-tender",
    saleId,
    method: "card",
    amount: 100,
    tipAmount: 100,
    settledAt: "2026-07-20T17:21:00.000Z",
  });
  await old.db.insert(saleSettlements).values({ saleId, settledAt: "2026-07-20T17:21:00.000Z" });
  await old.db.insert(payments).values({
    id: "original-capture",
    workingOrderId: order.id,
    source: "device",
    deviceId: source.deviceId,
    nodeId: source.nodeId,
    saleId,
    provider: "fake",
    paymentRef: "original-charge",
    externalRef: "processor-charge",
    amount: 100,
    state: "captured",
    settledAt: "2026-07-20T17:21:00.000Z",
  });
  await seedPerson(old.db, { id: "operator", displayName: "Refund operator" });
  await seedPerson(old.db, { id: "manager", displayName: "Refund manager" });
  await old.db.insert(refunds).values({
    id: "pending-card-refund",
    saleId,
    tenderId: "pending-card-tender",
    submissionId: "pending-card-submission",
    fingerprint: "pending-card-fingerprint",
    appliedAmount: 0,
    tipAmount: 100,
    reason: "Goodwill",
    authorizedBy: "manager",
    requestedBy: "operator",
    source: "device",
    deviceId: source.deviceId,
    nodeId: source.nodeId,
    method: "card",
    provider: "fake",
    providerPaymentRef: "original-charge",
    state: "pending",
    sentAt: "2026-07-20T17:21:01.000Z",
    sendCount: 1,
    createdAt: "2026-07-20T17:21:01.000Z",
  });
  const snapshot = await withTransaction(old.db, (tx) => readReturnedOriginals(tx, source.nodeId));
  for (const batch of makeReturnedBatches(snapshot))
    expect(
      await withTransaction(current.db, (tx) =>
        receiveReturnedOriginals(tx, source.nodeId, batch, now),
      ),
    ).toEqual({ complete: true });
  return { source, receiver, order };
}

it("returns a pending card refund with a settled order that cannot be reopened as a held order", async () => {
  const { order } = await pendingCardOriginal();
  expect(current.db.all<ReturnRow>(sql`select * from working_orders`)).toEqual(
    old.db.all<ReturnRow>(sql`select * from working_orders`),
  );
  expect(await listHeldOrders({ db: current.db })).toEqual([]);
  await expect(getHeldOrder({ db: current.db }, order.id)).rejects.toMatchObject({
    code: "working_order.not_found",
  });
  expect(current.db.all(sql`select * from working_order_lines`)).toEqual([]);
  for (const table of ["payments", "refunds"])
    expect(current.db.all(sql`select * from ${sql.identifier(table)}`)).toEqual(
      old.db.all(sql`select * from ${sql.identifier(table)}`),
    );
  await current.db.execute(sql`update refunds set state = 'completed',
    completed_at = '2026-07-20T17:22:00.000Z', last_lookup_at = '2026-07-20T17:22:00.000Z',
    provider_refund_ref = 'matched-refund', provider_status = 'completed' where id = 'pending-card-refund'`);
  await withTransaction(current.db, (tx) =>
    recordRefund(tx, {
      provider: "fake",
      paymentRef: "original-charge",
      amount: decimal("1.00"),
      providerRefundRef: "matched-refund",
    }),
  );
  const snapshot = await withTransaction(old.db, (tx) =>
    readReturnedOriginals(tx, String(order.nodeId)),
  );
  for (const batch of makeReturnedBatches(snapshot))
    expect(
      await withTransaction(current.db, (tx) =>
        receiveReturnedOriginals(tx, String(order.nodeId), batch, now),
      ),
    ).toEqual({ complete: true });
  expect(current.db.all(sql`select state, provider_refund_ref from refunds`)).toEqual([
    { state: "completed", provider_refund_ref: "matched-refund" },
  ]);
});

it("adds no receiving-node sale, takings or tender totals for the returned settled-order anchor", async () => {
  const { source, receiver } = await pendingCardOriginal();
  const clock = {
    businessDay: "2026-07-20",
    timeZone: "Europe/Madrid",
    dayCutover: "05:00",
    cutoverChanges: [],
  };
  const own = await withTransaction(current.db, (tx) =>
    computeDailyClose(tx, { ...clock, nodeIds: [receiver.nodeId] }),
  );
  expect(own).toMatchObject({
    counts: { sales: 0, corrections: 0, voids: 0 },
    vat: { grossTotal: "0.00" },
    cash: { tenderTotal: "0.00", tipTotal: "0.00" },
  });
  const returned = await withTransaction(current.db, (tx) =>
    computeDailyClose(tx, { ...clock, nodeIds: [source.nodeId] }),
  );
  expect(returned).toMatchObject({
    counts: { sales: 1, corrections: 0, voids: 0 },
    cash: { tenderTotal: "1.00", tipTotal: "1.00" },
  });
});

function reserveHere(
  source: SeededNode,
  receiverId: SeededNode["nodeId"],
  ask: {
    sale: string;
    tender: string;
    actor: { requestedBy: string; authorizedBy: string };
    appliedAmount: string;
    tipAmount: string;
    mayLeaveOwing: boolean;
  },
) {
  const clock = systemClock();
  const backend = new VerifactuBackend({
    db: current.db,
    clock,
    environment: "preproduction",
    deploymentEnvironment: "preproduction",
  });
  return withTransaction(current.db, (tx) =>
    reserveTenderRefund(
      tx,
      {
        nodeId: receiverId,
        origin: deviceOrigin(source.deviceId),
        locale: "es",
        simplifiedInvoiceLimit: null,
      },
      ask.sale,
      {
        submissionId: randomUUID(),
        tenderId: ask.tender,
        appliedAmount: ask.appliedAmount,
        tipAmount: ask.tipAmount,
        reason: "Meal",
      },
      ask.actor,
      now.toISOString(),
      { backend, reading: clock.now() },
      undefined,
      { mayLeaveOwing: ask.mayLeaveOwing },
    ),
  );
}

it("gives nothing back for a receipt held here without its dishes once its cancellation came back", async () => {
  let receipt!: SaleId;
  const tender = randomUUID();
  const settledAt = now.toISOString();
  const { source, receiverId, app } = await activatedTakeover({
    operationId: "cancelled-there",
    modules,
    beforeCopy: async (box) => {
      receipt = await seedSale(old.db, box, 1, { total: 2000 });
      const pending = await originalFor(old.db, box, receipt);
      await withTransaction(old.db, (tx) => appendToChain(tx, box.nodeId, pending));
      await old.db.insert(tenders).values({
        ...{ id: tender, saleId: receipt, method: "cash", amount: 2000, tipAmount: 0, settledAt },
      });
      await old.db.insert(saleSettlements).values({ saleId: receipt, settledAt });
      return ["sales", "verifactu_records", "tenders", "sale_settlements"];
    },
    seedOldBox: (box) => cancelOn(old.db, box, receipt, "A/1"),
  });
  const result = await runReturnRecordsPass({
    ...{ db: old.db, node: old.node, ring, nodeId: source.nodeId, modules },
    stopped: () => false,
    fetch: async (url, init) => app.request(String(url), init),
  });
  expect(result).toBe("confirmed");
  const actor = { requestedBy: "operator", authorizedBy: "manager" };
  await seedPerson(current.db, { id: actor.requestedBy, displayName: "Operator" });
  await seedPerson(current.db, { id: actor.authorizedBy, displayName: "Manager" });
  for (const appliedAmount of ["5.00", "10.00", "20.00"])
    for (const mayLeaveOwing of [false, true])
      await expect(
        reserveHere(source, receiverId, {
          sale: receipt,
          tender,
          actor,
          appliedAmount,
          tipAmount: "0.00",
          mayLeaveOwing,
        }),
      ).rejects.toMatchObject({ code: "tender.refund_unavailable" });
  expect(await current.db.select().from(refunds)).toEqual([]);
});

it.each([
  [0, 0, 0],
  [0, 1000, 0],
  [900, 1000, 0],
  [1000, 0, 0],
  [2001, 0, 0],
  [0, 0, 500],
  [0, 0, 2000],
] as const)(
  "returns a cash kept tip of %i cents (original tip %i) and %i cents for the meal without offering them twice",
  async (amount, tip, meal) => {
    let saleId!: SaleId;
    const settledAt = now.toISOString();
    const tenderId = randomUUID();
    const actor = { requestedBy: "operator", authorizedBy: "manager" };
    const { source, receiverId, app } = await activatedTakeover({
      operationId: "cash-return",
      modules,
      seedOldBox: async (source) => {
        const base = tip ? "9.09" : "18.18";
        const tax = tip ? "0.91" : "1.82";
        saleId = await seedSale(old.db, source, 1, {
          total: 2000 - tip,
          vatBreakdown: [{ rate: "10.00", base, tax }],
        });
        const pending = await originalFor(old.db, source, saleId);
        setFixtureTotals(pending, { base, tax, rate: "10.00", total: tip ? "10.00" : "20.00" });
        await withTransaction(old.db, (tx) => appendToChain(tx, source.nodeId, pending));
        await old.db.insert(tenders).values({
          id: tenderId,
          saleId,
          method: "cash",
          amount: 2000,
          tipAmount: tip,
          settledAt,
        });
        await old.db.insert(saleSettlements).values({ saleId, settledAt });
        await seedPerson(old.db, { id: actor.requestedBy, displayName: "Cashier" });
        await seedPerson(old.db, { id: actor.authorizedBy, displayName: "Manager" });
        if (!amount && !meal) return;
        await old.db.insert(refunds).values({
          ...actor,
          saleId,
          tenderId,
          submissionId: randomUUID(),
          fingerprint: "tip",
          appliedAmount: meal,
          tipAmount: amount,
          keptTipAmount: amount,
          reason: "Tip returned",
          source: "device",
          deviceId: source.deviceId,
          nodeId: source.nodeId,
          method: "cash",
          state: "completed",
          createdAt: settledAt,
          completedAt: settledAt,
        });
      },
    });
    const result = await runReturnRecordsPass({
      db: old.db,
      node: old.node,
      ring,
      nodeId: source.nodeId,
      modules,
      stopped: () => false,
      fetch: async (url, init) => app.request(String(url), init),
    });
    expect(result).toBe("confirmed");
    expect(await current.db.select().from(refunds)).toHaveLength(amount || meal ? 1 : 0);
    await seedPerson(current.db, { id: actor.requestedBy, displayName: "Operator" });
    await seedPerson(current.db, { id: actor.authorizedBy, displayName: "Manager" });
    const reserve = (
      appliedAmount: string,
      tipAmount: string,
      mayLeaveOwing = false,
      sale = saleId,
      tender = tenderId,
    ) =>
      reserveHere(source, receiverId, {
        sale,
        tender,
        actor,
        appliedAmount,
        tipAmount,
        mayLeaveOwing,
      });
    if (meal) {
      const held = await current.db.select().from(refunds);
      for (const sum of ["5.00", "10.00", "20.00"])
        for (const fromBill of [false, true])
          await expect(reserve(sum, "0.00", fromBill)).rejects.toMatchObject({
            code: "sale.correction_not_admitted",
            params: { reason: "missing_lines" },
          });
      expect(await current.db.select().from(refunds)).toEqual(held);
      return;
    }
    if (amount) {
      await expect(reserve("0.00", "1.00")).rejects.toMatchObject({
        code: "tender.refunded_on_another_box",
      });
      expect(await withTransaction(current.db, (tx) => readRefundableTenders(tx, saleId))).toEqual(
        [],
      );
      return;
    }
    await expect(reserve("10.00", "0.00")).rejects.toMatchObject({
      code: "sale.correction_not_admitted",
      params: { reason: "missing_lines" },
    });
    await expect(reserve("10.00", "0.00", true)).rejects.toMatchObject({
      code: "sale.correction_not_admitted",
      params: { reason: "missing_lines" },
    });
    for (const sum of ["5.00", "20.00"])
      for (const fromBill of [false, true])
        await expect(reserve(sum, "0.00", fromBill)).rejects.toMatchObject({
          code: "sale.correction_not_admitted",
          params: { reason: "missing_lines" },
        });
    expect(await current.db.select().from(refunds)).toEqual([]);
    if (tip) {
      expect((await reserve("0.00", "1.00")).refund.tipAmount).toBe(100);
      return;
    }
    const local = await seedSale(current.db, { ...source, nodeId: receiverId }, 2, { total: 2000 });
    const cash = randomUUID();
    await current.db
      .insert(tenders)
      .values({ id: cash, saleId: local, method: "cash", amount: 2000, tipAmount: 0, settledAt });
    await current.db.insert(saleSettlements).values({ saleId: local, settledAt });
    expect((await reserve("1.00", "0.00", true, local, cash)).refund.appliedAmount).toBe(100);
    await current.db.insert(saleLines).values({
      saleId,
      lineNo: 1,
      name: "Meal",
      descriptions: { es: "Meal" },
      quantity: 1000,
      unitPrice: 1818,
      vatRate: 1000,
      lineTotal: 1818,
      lineGross: 2000,
    });
    await expect(reserve("10.00", "0.00")).rejects.toMatchObject({
      code: "tender.refund_needs_correction",
    });
  },
);

async function seedPaidCollection(
  source: SeededNode,
  orderId: string,
  invoice: number,
  total = 0,
  recorded = true,
) {
  const paidAt = "2026-07-20T23:45:00.000Z";
  await seedWorkingOrder(old.db, {
    id: orderId,
    nodeId: source.nodeId,
    status: "settled",
    settledAt: paidAt,
    source: "customer",
  });
  const saleId = await seedSale(old.db, source, invoice, {
    workingOrderId: orderId,
    total,
    ...(!recorded && { fiscalBackend: "none", fiscalState: "not_applicable" as const }),
    source: "customer",
    deviceId: null,
  });
  if (!total) await old.db.insert(saleSettlements).values({ saleId, settledAt: paidAt });
  await old.db.insert(collectionSchedule).values({
    orderId,
    prepareAt: now.toISOString(),
    countedAt: paidAt,
    wantedAt: now.toISOString(),
    name: "Guest",
    language: "en",
    email: "guest@example.org",
  });
  return saleId;
}

it("splits collection batches at 100 and omits collected orders", async () => {
  const source = await seedNode(old.db, "Source");
  const ids = Array.from({ length: 102 }, () => randomUUID()).sort();
  for (const [index, id] of ids.entries()) await seedPaidCollection(source, id, index + 1);
  old.db.run(sql`update working_orders set collected_at=${now.toISOString()} where id=${ids[0]}`);
  old.db.run(sql`update collection_schedule set cancelled_at=${now.toISOString()}`);
  const { batches } = await readReturnInventory({
    db: old.db,
    nodeId: source.nodeId,
    modules: ALL_MODULES.filter((m) => m.name === "venue-service"),
  });
  const expected = ids.slice(1).map((orderId) => expect.objectContaining({ orderId }));
  expect(batches.map((b) => b.payload)).toEqual([expected.slice(0, 100), expected.slice(100)]);
});

it.each(["controlled", "emergency"] as const)(
  "returns a cancellation after handover (%s) with an earlier paid copy",
  async (scenario) => {
    const enabled = ALL_MODULES.filter(
      (m) => m.name === "workforce" || m.name === "venue-service" || m.name === "fiscal-verifactu",
    );
    const orderId = randomUUID();
    const cancelledAt = "2026-07-20T23:50:00.000Z";
    const { source, receiverId, app } = await activatedTakeover({
      scenario,
      modules: enabled,
      operationId: randomUUID(),
      beforeCopy: async (source) => {
        const personId = await seedPerson(old.db, { displayName: "Ana" });
        await appendChainEntries(old.db, source.nodeId, [
          {
            personId,
            entryKind: "in",
            eventAt: "2026-07-20T09:00:00.000Z",
            eventOffsetMinutes: 0,
            recordedByPersonId: personId,
            origin: jobOrigin("dashboard"),
          },
        ]);
        await seedPaidCollection(source, orderId, 1);
        return ["persons", "working_orders", "sales", "sale_settlements", "collection_schedule"];
      },
    });
    const deps = {
      db: old.db,
      node: old.node,
      ring,
      nodeId: source.nodeId,
      modules: enabled,
      stopped: () => false,
      fetch: async (...[url, init]: Parameters<typeof fetch>) => app.request(String(url), init),
    };
    expect(await runReturnRecordsPass(deps)).toBe("confirmed");
    old.db.run(sql`update collection_schedule set cancelled_at=${cancelledAt}`);
    expect(await runReturnRecordsPass(deps)).toBe("confirmed");
    const cfg = { nodeId: receiverId, locale: "es", simplifiedInvoiceLimit: null };
    await collectionReleaseJob({ db: current.db, cfg, isPrimary: () => true, now: () => now }).pass(
      {
        now,
        signal: new AbortController().signal,
      },
    );
    expect(await current.db.select().from(collectionSchedule)).toMatchObject([
      scenario === "emergency"
        ? { cancelledAt, releasedAt: null }
        : { cancelledAt: null, releasedAt: now.toISOString() },
    ]);
    expect((await readReturnInventory(deps)).batches.map((b) => b.module)).toEqual([
      "fiscal-verifactu",
      "workforce",
      "venue-service",
    ]);
  },
);

it.each(["decline", "clash", "missing", "submission"])(
  "returns a declined collection twice with no new filing (%s)",
  async (kind) => {
    const recorded = kind !== "missing";
    const db = old.db;
    const orderId = randomUUID();
    const tenderId = randomUUID();
    const paymentRef = randomUUID();
    const at = "2026-07-20T23:50:00.000Z";
    const enabled = ALL_MODULES.filter((m) =>
      ["venue-service", recorded ? "fiscal-verifactu" : "fiscal-none"].includes(m.name),
    );
    let saleId!: SaleId;
    const { source, app, receiverId } = await activatedTakeover({
      operationId: randomUUID(),
      modules: enabled,
      beforeCopy: async (box) => {
        saleId = await seedPaidCollection(box, orderId, 1, 2500, recorded);
        if (recorded) {
          const pending = await originalFor(old.db, box, saleId);
          setFixtureTotals(pending, { base: "22.73", tax: "2.27", rate: "10.00", total: "25.00" });
          await withTransaction(old.db, (tx) => appendToChain(tx, box.nodeId, pending));
        }
        db.run(sql`insert into sale_lines(id,sale_id,line_no,name,descriptions,quantity,unit_price,vat_rate,line_total,line_gross)
        values(${randomUUID()},${saleId},1,'Meal','{"es":"Meal"}',1000,2273,1000,2273,2500)`);
        await db.insert(tenders).values({
          id: tenderId,
          saleId,
          method: "card",
          amount: 2800,
          tipAmount: 300,
          settledAt: at,
        });
        await old.db.insert(saleSettlements).values({ saleId, settledAt: at });
        await db.insert(payments).values({
          workingOrderId: orderId,
          source: "customer",
          nodeId: box.nodeId,
          saleId,
          provider: "sumup",
          paymentRef,
          externalRef: paymentRef,
          amount: 2800,
          state: "captured",
          settledAt: at,
        });
        return [
          "working_orders",
          "sales",
          "sale_lines",
          "tenders",
          "sale_settlements",
          "collection_schedule",
          "payments",
          "verifactu_records",
          "verifactu_submissions",
        ];
      },
    });
    const staff = await seedPerson(old.db, { displayName: "Late arrival" });
    old.db.run(sql`update collection_schedule set cancelled_at=${at}`);
    const decline = {
      saleId,
      tenderId,
      submissionId: randomUUID(),
      fingerprint: "decline",
      appliedAmount: 2500,
      tipAmount: 300,
      reason: "Cancelled",
      authorizedBy: staff,
      requestedBy: staff,
      source: "device",
      deviceId: source.deviceId,
      nodeId: source.nodeId,
      method: "card",
      provider: "sumup",
      providerPaymentRef: paymentRef,
      state: "failed",
      createdAt: at,
      failedAt: at,
    } as const;
    await db.insert(refunds).values(decline);
    const completed = {
      ...decline,
      submissionId: randomUUID(),
      state: "completed",
      failedAt: null,
      completedAt: at,
      appliedAmount: 1000,
      tipAmount: 0,
    } as const;
    if (kind === "clash" || !recorded) await db.insert(refunds).values(completed);
    if (kind === "clash" || kind === "submission") {
      const actor = await seedPerson(current.db, { displayName: "Cashier" });
      await current.db.insert(refunds).values({
        ...completed,
        requestedBy: actor,
        authorizedBy: actor,
        nodeId: receiverId,
        submissionId: kind === "clash" ? completed.submissionId : decline.submissionId,
      });
    }
    const counts = () =>
      current.db.get(sql`select (select count(*) from sales) as sales,
    (select count(*) from verifactu_records) as records, (select count(*) from verifactu_submissions) as submissions`);
    const before = counts();
    for (let i = 0; i < 2; i++)
      expect(
        await runReturnRecordsPass({
          db: old.db,
          node: old.node,
          ring,
          nodeId: source.nodeId,
          modules: enabled,
          stopped: () => false,
          fetch: async (url, init) => app.request(String(url), init),
        }),
      ).toBe("confirmed");
    expect(
      current.db.get(sql`select cancelled_at from collection_schedule where order_id=${orderId}`),
    ).toEqual({ cancelled_at: at });
    if (kind === "submission") {
      expect(await current.db.select().from(refunds)).toMatchObject([
        { nodeId: receiverId, state: "completed" },
      ]);
      return;
    }
    if (kind === "clash") {
      expect(await current.db.select().from(handoverPaymentDifferences)).toHaveLength(1);
      return;
    }
    if (!recorded) {
      expect(await withTransaction(current.db, (tx) => readRefundableTenders(tx, saleId))).toEqual(
        [],
      );
      return;
    }
    const alerts = await withTransaction(current.db, (tx) =>
      overpaidBillAlertSource().read({ tx, now }),
    );
    expect(alerts.filter((a) => a.params?.orderId === orderId)).toMatchObject([
      { code: "bill.collection_refund_owed", params: { amount: "28.00" } },
    ]);
    expect(await current.db.select().from(refunds)).toEqual(await old.db.select().from(refunds));
    expect(current.db.get(sql`select status from persons where id=${staff}`)).toEqual({
      status: "suspended",
    });
    expect(counts()).toEqual(before);
  },
);

const fiscalSeat = modules[0]!.handover!.returnRecords!;
const withHours = ALL_MODULES.filter(
  (module) => module.name === "workforce" || module.name === "fiscal-verifactu",
);

/** An old box holding two invoices the new box lacks, sent one to a batch, and the new box's alerts. */
async function returning(options: { hours?: boolean } = {}) {
  const returnStops: ReturnStops = new Map();
  const clock = { at: now };
  const log = vi.fn();
  const sending = options.hours ? withHours : modules;
  const { source, receiverId, app } = await activatedTakeover({
    operationId: "stopped-return",
    log,
    modules: sending,
    returnStops,
    now: () => clock.at,
    seedOldBox: async (seeded) => {
      for (const number of [1, 2]) {
        const saleId = await seedSale(old.db, seeded, number);
        const pending = await originalFor(old.db, seeded, saleId, number);
        await withTransaction(old.db, (tx) => appendToChain(tx, seeded.nodeId, pending));
      }
      if (!options.hours) return;
      const personId = await seedPerson(old.db, { displayName: "Ana" });
      await appendChainEntries(old.db, seeded.nodeId, [
        {
          personId,
          entryKind: "in",
          eventAt: "2026-07-20T09:00:00.000Z",
          eventOffsetMinutes: 0,
          recordedByPersonId: personId,
          origin: jobOrigin("dashboard"),
        },
      ]);
    },
  });
  /** Each batch as the old box would send it, one invoice to a batch, changed by `change`. */
  const change: { batch?: (batch: Record<string, ReturnRow[]>) => void } = {};
  const readAll = fiscalSeat.read.bind(fiscalSeat);
  const spy = vi.spyOn(fiscalSeat, "read").mockImplementation(async (db, nodeId) => {
    const [whole] = (await readAll(db, nodeId)) as unknown as Record<string, ReturnRow[]>[];
    const batches = whole!.records!.map((record) => ({
      ...whole!,
      records: [record],
      sales: whole!.sales!.filter((sale) => sale.id === record.sale_id),
      deliveries: whole!.deliveries!.filter((row) => row.registro_id === record.id),
    }));
    change.batch?.(batches[1]!);
    return batches as unknown as CanonicalValue[];
  });
  onTestFinished(() => spy.mockRestore());
  const codes: (string | undefined)[] = [];
  const answered = async (response: Response) => {
    const { error } = (await response.json()) as {
      error?: { code: string; params?: { reason?: string } };
    };
    return error && [error.code, error.params?.reason].filter(Boolean).join(": ");
  };
  const pass = async (sign?: () => string) => {
    codes.length = 0;
    return runReturnRecordsPass({
      db: old.db,
      node: old.node,
      ring,
      nodeId: source.nodeId,
      modules: sending,
      stopped: () => false,
      fetch: async (url, init) => {
        const signed = JSON.parse(String(init?.body)) as { signature: string };
        if (sign) signed.signature = sign();
        const response = await app.request(String(url), { ...init, body: JSON.stringify(signed) });
        codes.push(await answered(response.clone()));
        return response;
      },
    });
  };
  const alerts = () =>
    withTransaction(current.db, (tx) =>
      returnStopAlertSource(returnStops).read({ tx, now: clock.at }),
    );
  const records = () =>
    current.db.all<{ n: number }>(sql`select count(*) as n from verifactu_records`)[0]!.n;
  /** The first of two batches, signed by the old box with `parts` in it; the refusal it meets. */
  const send = async (parts: Record<string, CanonicalValue>) => {
    const sender = { db: old.db, node: old.node, ring, nodeId: source.nodeId };
    const signed = await signing.signAsThisBox(sender, "return-batch", {
      venue: (await returnVenue(sender)) as CanonicalValue,
      sourceNodeId: source.nodeId,
      destinationNodeId: receiverId,
      inventory: "0".repeat(64),
      nonce: "one",
      count: 2,
      index: 0,
      module: "fiscal-verifactu",
      payload: {},
      ...parts,
    });
    const init = { method: "POST", body: JSON.stringify(signed) };
    return answered(await app.request("/api/node/return-records", init));
  };
  return { source, clock, change, codes, pass, send, alerts, records, log };
}
it("logs the sale and reason when the signed return completes without its invalid lines", async () => {
  const box = await returning();
  let saleId: unknown;
  box.change.batch = (batch) => {
    const sale = batch.sales![0]!;
    saleId = sale.id;
    sale.lines = "{";
  };
  expect(await box.pass()).toBe("confirmed");
  expect(box.records()).toBe(2);
  expect(box.log).toHaveBeenCalledWith("warn", "return-records.skipped_lines", {
    saleId,
    reason: "invalid JSON",
  });
});

type Returning = Awaited<ReturnType<typeof returning>>;

it.each<[string, string, (box: Returning) => void, object?]>([
  [
    "a refund neither pending nor completed",
    "fiscal.return_invalid: invalid refund or order state",
    ({ change }) => {
      change.batch = (batch) => {
        batch.refunds = [{ id: "refund", state: "failed" }];
      };
    },
  ],
  [
    "a clock behind the records",
    "fiscal.return_clock_ahead",
    ({ clock }) => {
      clock.at = new Date("2026-07-19T00:00:00.000Z");
    },
    { clock: true },
  ],
  [
    "a series the new box lacks",
    "fiscal.return_invalid: missing sale metadata",
    ({ change }) => {
      change.batch = (batch) => {
        batch.sales![0]!.series_id = "opened-later";
      };
    },
  ],
  [
    "a record that breaks its chain",
    "fiscal.return_invalid: chain verification failed",
    ({ change }) => {
      change.batch = (batch) => {
        batch.records![0]!.huella = "0".repeat(64);
      };
    },
  ],
  [
    "another record at the same place",
    "fiscal.return_record_clash",
    ({ change }) => {
      change.batch = (batch) => {
        batch.records![0]!.secuencia = 1;
      };
    },
  ],
])(
  "shows one alert while it refuses the old box's invoices for %s, until they go in",
  async (_label, code, breakIt, also = {}) => {
    const box = await returning();
    expect(await box.alerts()).toEqual([]);
    breakIt(box);
    await box.pass();
    expect(box.codes.at(-1)).toBe(code);
    const held = box.records();
    expect(held).toBeLessThan(2);
    const stopped = [
      {
        key: `handover.return_stopped:${box.source.nodeId}`,
        code: "handover.return_stopped",
        severity: "error",
        since: box.clock.at.toISOString(),
        screen: "servers",
        params: { box: "Node Source", clock: false, differs: false, hours: false, ...also },
      },
    ];
    expect(await box.alerts()).toEqual(stopped);
    box.clock.at = new Date(box.clock.at.getTime() + 30_000);
    await box.pass();
    expect(await box.alerts()).toEqual(stopped);
    expect(box.records()).toBe(held);
    box.change.batch = undefined;
    box.clock.at = now;
    expect(await box.pass()).toBe("confirmed");
    expect(await box.alerts()).toEqual([]);
    expect(box.records()).toBe(2);
  },
);

function leaveFirstPaymentWaiting() {
  const receive = fiscalSeat.receive.bind(fiscalSeat);
  let answers = 0;
  const spy = vi
    .spyOn(fiscalSeat, "receive")
    .mockImplementation(async (...args) => (await receive(...args)) && answers++ > 0);
  onTestFinished(() => spy.mockRestore());
}

it.each([false, true])("refused hours, payment waiting: %s", async (waiting) => {
  const box = await returning({ hours: true });
  const [person] = old.db.all<ReturnRow>(sql`select * from persons where display_name = 'Ana'`);
  const [entry] = old.db.all<ReturnRow>(sql`select * from time_entries`);
  await insertRow(current.db, "persons", person!);
  await insertRow(current.db, "time_entries", {
    ...entry!,
    recorded_at: "2026-07-20T09:30:00.000Z",
  });
  if (waiting) leaveFirstPaymentWaiting();
  expect(await box.pass()).toBe(waiting ? "clash" : "hours-refused");
  expect(box.records()).toBe(2);
  expect(box.codes).toEqual([undefined, undefined, "attendance.return_entry_clash"]);
  expect(await box.alerts()).toMatchObject([
    { params: { box: "Node Source", hours: !waiting, differs: waiting } },
  ]);
});

it("shows the alert when the boxes' payments differ even after later invoices arrive", async () => {
  const box = await returning();
  leaveFirstPaymentWaiting();
  expect(await box.pass()).toBe("clash");
  expect(box.records()).toBe(2);
  expect(await box.alerts()).toMatchObject([{ params: { differs: true, hours: false } }]);
  expect(await box.pass()).toBe("confirmed");
  expect(await box.alerts()).toEqual([]);
});

it.each([
  ["cannot take the next one yet", new AppError("node.read_only", {})],
  ["refuses the next one", new AppError("fiscal.return_invalid", { reason: "row" })],
  ["cannot sign its receipt", undefined],
])(
  "keeps the alert, and its first time, when the refused batch goes in but the new box %s",
  async (_label, next) => {
    const box = await returning();
    const receive = fiscalSeat.receive.bind(fiscalSeat);
    const meets = [new Error("disk"), undefined, next];
    const spy = vi.spyOn(fiscalSeat, "receive").mockImplementation(async (...args) => {
      const refusal = meets.shift();
      if (refusal) throw refusal;
      return receive(...args);
    });
    onTestFinished(() => spy.mockRestore());
    await box.pass();
    const told = await box.alerts();
    expect(told).toMatchObject([{ since: now.toISOString() }]);
    expect(box.records()).toBe(0);
    box.clock.at = new Date(now.getTime() + 30_000);
    const sign = signing.signAsThisBox;
    const signer = vi.spyOn(signing, "signAsThisBox").mockImplementation((deps, kind, body) => {
      if (kind === "return-receipt" && next === undefined) throw new Error("no key");
      return sign(deps, kind, body);
    });
    onTestFinished(() => signer.mockRestore());
    await box.pass();
    signer.mockRestore();
    expect(box.records()).toBe(1);
    expect(await box.alerts()).toEqual(told);
    expect(await box.pass()).toBe("confirmed");
    expect(await box.alerts()).toEqual([]);
  },
);

it("refuses, with the alert, a signed batch whose count is no number", async () => {
  const box = await returning();
  expect(await box.send({ count: { toString: null } })).toBe("handover.return_refused: batch");
  expect(await box.alerts()).toHaveLength(1);
  expect(await box.pass()).toBe("confirmed");
  expect(await box.alerts()).toEqual([]);
});

it("raises nothing when an earlier box's last batch is stored and only its receipt fails", async () => {
  const box = await returning();
  const receive = vi.spyOn(fiscalSeat, "receive").mockResolvedValue(true);
  onTestFinished(() => receive.mockRestore());
  const last = { part: "others", index: 1 };
  const sign = signing.signAsThisBox;
  const signer = vi.spyOn(signing, "signAsThisBox").mockImplementation((deps, kind, body) => {
    if (kind === "return-receipt") throw new Error("no key");
    return sign(deps, kind, body);
  });
  onTestFinished(() => signer.mockRestore());
  expect(await box.send(last)).toBe("server.internal");
  expect(await box.alerts()).toEqual([]);
});

it("keeps the first time when both parts' invoices are refused", async () => {
  const box = await returning();
  const refused = { module: "another-regime" };
  await box.send(refused);
  const told = await box.alerts();
  expect(told).toHaveLength(1);
  box.clock.at = new Date(now.getTime() + 600_000);
  await box.send({ ...refused, part: "others" });
  expect(await box.alerts()).toEqual(told);
});

it.each([0, 1])(
  "does not say the boxes differ when an earlier box's correction waits, in batch %i of two",
  async (index) => {
    const box = await returning();
    const spy = vi.spyOn(fiscalSeat, "receive").mockResolvedValue(false);
    onTestFinished(() => spy.mockRestore());
    expect(await box.send({ part: "others", index })).toBeUndefined();
    expect(await box.alerts()).toMatchObject([
      { params: { clock: false, differs: false, hours: false } },
    ]);
    spy.mockResolvedValue(true);
    expect(await box.send({ part: "others", index: 1 })).toBeUndefined();
    expect(await box.alerts()).toEqual([]);
  },
);

it("does not say it has the invoices when it lacks the module that would take them", async () => {
  const box = await returning();
  expect(await box.send({ module: "another-regime" })).toBe("handover.return_refused: module");
  expect(await box.alerts()).toMatchObject([{ params: { hours: false } }]);
});

it.each([
  ["first", ["workforce", "fiscal-verifactu"]],
  ["last", ["fiscal-verifactu", "workforce"]],
])("shows the refused invoices when working hours are refused too, %s", async (_when, order) => {
  const box = await returning({ hours: true });
  for (const module of order) {
    const hours = module === "workforce";
    expect(await box.send(hours ? { module } : { module, part: "others" })).toBeDefined();
  }
  expect(await box.alerts()).toMatchObject([{ params: { hours: false } }]);
});

it("drops the alert once the old box is removed from the venue", async () => {
  const box = await returning();
  box.change.batch = (batch) => {
    batch.refunds = [{ id: "refund", state: "failed" }];
  };
  await box.pass();
  expect(await box.alerts()).toHaveLength(1);
  const chart = (await readNodeMembership(current.db))!;
  await writeNodeMembership(current.db, {
    ...chart,
    body: {
      ...chart.body,
      nodes: chart.body.nodes.map((row) =>
        row.nodeId === box.source.nodeId ? { ...row, standing: "evicted" } : row,
      ),
    },
  });
  expect(await box.alerts()).toEqual([]);
});

it.each([
  ["cannot write yet", new AppError("node.read_only", {})],
  ["is not activated yet", new AppError("handover.return_refused", { reason: "activating" })],
  ["saw its chart move", new AppError("handover.return_refused", { reason: "membership changed" })],
])("raises nothing while the new box %s", async (_label, error) => {
  const box = await returning();
  const spy = vi.spyOn(fiscalSeat, "receive").mockRejectedValue(error);
  onTestFinished(() => spy.mockRestore());
  await box.pass();
  expect(box.codes).toHaveLength(1);
  expect(await box.alerts()).toEqual([]);
});

it("raises nothing for a batch whose signature does not hold", async () => {
  const box = await returning();
  await box.pass(() => Buffer.alloc(64).toString("base64"));
  expect(box.codes).toEqual(["handover.return_refused: signature"]);
  expect(await box.alerts()).toEqual([]);
});

it("keeps the issued lines and record once after losing the signed reply, without printing or opening the drawer", async () => {
  const { source, app } = await activatedTakeover({
    operationId: "lost-reply",
    modules,
    seedOldBox: async (box) => {
      const saleId = await seedSale(old.db, box, 1, { total: 2500 });
      await old.db.insert(saleLines).values({
        saleId,
        lineNo: 1,
        name: "Steak",
        descriptions: { en: "Steak" },
        quantity: 1000,
        unitPrice: 2273,
        vatRate: 1000,
        lineTotal: 2273,
        lineGross: 2500,
      });
      const pending = await originalFor(old.db, box, saleId);
      await withTransaction(old.db, (tx) => appendToChain(tx, box.nodeId, pending));
    },
  });
  const lines = sql`select * from sale_lines`;
  const records = sql`select * from verifactu_records`;
  for (const lose of [true, false]) {
    const result = await runReturnRecordsPass({
      db: old.db,
      node: old.node,
      ring,
      nodeId: source.nodeId,
      modules,
      stopped: () => false,
      fetch: async (url, init) => {
        const response = await app.request(String(url), init);
        if (lose && response.ok) throw new TypeError("lost reply");
        return response;
      },
    });
    expect(result).toBe(lose ? "waiting" : "confirmed");
    expect(current.db.all(records)).toEqual(old.db.all(records));
    expect(current.db.all(lines)).toEqual(old.db.all(lines));
    expect(current.db.all(sql`select id from print_jobs`)).toEqual([]);
  }
});

it("completes the signed return, working hours included, when both boxes cancelled one receipt", async () => {
  const returnStops: ReturnStops = new Map();
  let receipt!: SaleId;
  const { source, receiverId, app } = await activatedTakeover({
    operationId: "both-cancelled",
    modules: withHours,
    returnStops,
    beforeCopy: async (box) => {
      receipt = await seedSale(old.db, box, 1);
      const pending = await originalFor(old.db, box, receipt);
      await withTransaction(old.db, (tx) => appendToChain(tx, box.nodeId, pending));
      return ["sales", "verifactu_records"];
    },
    seedOldBox: async (box) => {
      await cancelOn(old.db, box, receipt, "A/1");
      const personId = await seedPerson(old.db, { displayName: "Ana" });
      const at = { eventAt: "2026-07-20T09:00:00.000Z", eventOffsetMinutes: 0 };
      const by = { recordedByPersonId: personId, origin: jobOrigin("dashboard") };
      await appendChainEntries(old.db, box.nodeId, [{ personId, entryKind: "in", ...at, ...by }]);
    },
  });
  await withoutIdentityTriggers(current.db, (tx) =>
    openSuccessorInstallation(tx, source.nodeId, receiverId),
  );
  await cancelOn(current.db, { ...source, nodeId: receiverId }, receipt, "A/1");

  const answers: string[] = [];
  const sender = { db: old.db, node: old.node, ring, nodeId: source.nodeId, modules: withHours };
  const pass = await runReturnRecordsPass({
    ...sender,
    stopped: () => false,
    fetch: async (url, init) => {
      const response = await app.request(String(url), init);
      const { body } = JSON.parse(String(init?.body)) as { body: { module: string } };
      answers.push(`${body.module} ${response.status}`);
      return response;
    },
  });
  expect([pass, ...answers]).toEqual(["confirmed", "fiscal-verifactu 200", "workforce 200"]);
  expect(current.db.all(sql`select id from time_entries`)).toHaveLength(1);
  const operation = await readHandoverOperation(current.node, receiverId, "both-cancelled");
  expect(operation?.state).toBe("return_complete");
  const stops = returnStopAlertSource(returnStops);
  expect(await withTransaction(current.db, (tx) => stops.read({ tx, now }))).toEqual([]);
});
