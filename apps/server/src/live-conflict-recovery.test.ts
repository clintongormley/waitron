import { allocationRows } from "@waitron/fiscal-verifactu/test/allocation-rows.js";
import { seriesWithNextNumber } from "@waitron/db/testing/seed.js";
import { B2_CODES, expectFirstB2Invoice } from "@waitron/fiscal-verifactu/test/first-invoice.js";
import { seedLiveConflict } from "@waitron/fiscal-verifactu/test/live-conflict-fixture.js";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import { Socket } from "node:net";
import { TLSSocket } from "node:tls";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isNull, sql } from "drizzle-orm";
import * as db from "@waitron/db";
import * as shared from "@waitron/shared";
import { invoiceSeries, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { type ModuleRouteContext, type LiveModuleOperationBridge } from "@waitron/module";
import { createFirstSetupCoordinator } from "@waitron/provisioning";
import { seriesId } from "@waitron/shared";
import { recordSale } from "@waitron/core";
import { FISCAL_ROUTES, VerifactuBackend } from "@waitron/fiscal-verifactu";
import { TAXPAYER_A } from "@waitron/fiscal-verifactu/test/fixtures.js";
import { saleInput, steadyClock } from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import type { ConflictRef } from "@waitron/fiscal-verifactu/src/conflict-evidence.js";
import type {
  ConflictAllocationInput,
  ConflictRequest,
} from "@waitron/fiscal-verifactu/src/conflict-recovery-contract.js";
import { parseConflictResult } from "@waitron/fiscal-verifactu/src/conflict-recovery-contract.js";
import { ALL_MODULES } from "./modules.js";
import { createLiveModuleOperation } from "./live-module-operation.js";
import { createNodeOperationPreparation } from "./node-operation-preparation.js";
import { mintMasterKey, WRONG_MASTER_KEY } from "./testing/master-key.js";

const external = vi.hoisted(() => ({ internet: vi.fn() }));
vi.mock("@waitron/fiscal-verifactu/src/hour-clock-time-service.js", () => ({
  observeTimeServiceHourClock: external.internet,
}));
vi.mock("@waitron/fiscal-verifactu/src/hour-release.js", () => ({
  readHourRelease: () => ({ instantMs: Date.parse("2026-10-15T00:00:00Z") }),
}));
const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const node = { nodeId: TAXPAYER_A.nodeId };
const PATH = "https://box.test/api/module-recovery/fiscal-verifactu/conflict";
let SECRET: string;
let root: string | undefined;
let monotonic = 0;
let conflict: ConflictRef;
let codes: Parameters<typeof seedLiveConflict>[2];
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "live-conflict-"));
  await mkdir(join(root, "state"));
  await mkdir(join(root, "venue"));
  monotonic = 0;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-16T11:38:00Z"));
  vi.spyOn(performance, "now").mockImplementation(() => monotonic);
  external.internet.mockImplementation(async () => ({
    source: "internet",
    result: "unavailable",
    reason: "tls",
  }));
  const clock = {
    wall: Date.now,
    monotonic: () => monotonic,
    advance(ms: number) {
      monotonic += ms;
      vi.setSystemTime(Date.now() + ms);
    },
  };
  conflict = await seedLiveConflict(suite.db, clock, codes);
  ({ secret: SECRET } = await mintMasterKey(suite.db));
  vi.setSystemTime(new Date("2026-10-16T12:40:00Z"));
  monotonic = 0;
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  if (root !== undefined) await rm(root, { recursive: true, force: true });
});
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function service() {
  return createNodeOperationPreparation({
    stateDir: join(root!, "state"),
    venueDir: join(root!, "venue"),
    db: suite.db,
    nodeDb: suite.node,
    node,
    modules: ALL_MODULES.filter((m) => m.name === "fiscal-verifactu"),
    coordinator: createFirstSetupCoordinator(),
    environment: {},
    testClock: { wall: Date.now, monotonic: () => monotonic },
  });
}
function mounted(
  options: {
    preparation?: ReturnType<typeof service>;
    alter?: (bridge: LiveModuleOperationBridge) => LiveModuleOperationBridge;
  } = {},
) {
  const base = createLiveModuleOperation({
    node,
    preparation: options.preparation ?? service(),
    requestFromBox: () => false,
  });
  const bridge = options.alter?.(base) ?? base;
  const app = new Hono();
  const log = vi.fn();
  let parses = 0;
  app.use("*", async (c, next) => {
    const read = c.req.json.bind(c.req);
    c.req.json = (...args) => {
      parses++;
      return read(...args);
    };
    await next();
  });
  FISCAL_ROUTES.mount(
    app,
    {
      db: suite.db,
      cfg: {},
      core: {} as ModuleRouteContext["core"],
      liveOperations: bridge,
    },
    log,
  );
  const send = async (
    body: unknown,
    options: { headers?: Record<string, string>; tls?: boolean | "forged"; raw?: string } = {},
  ) => {
    const socket =
      options.tls === "forged"
        ? { encrypted: true }
        : options.tls === false
          ? new Socket()
          : new TLSSocket(new Socket());
    try {
      return await app.request(
        PATH,
        {
          method: "POST",
          headers: { "content-type": "application/json", ...options.headers },
          body: options.raw ?? JSON.stringify(body),
        },
        { incoming: { socket } },
      );
    } finally {
      if (socket instanceof Socket) socket.destroy();
    }
  };
  return {
    send,
    log,
    get parses() {
      return parses;
    },
  };
}
function request(extra: Partial<ConflictRequest> = {}): ConflictRequest {
  return {
    recoveryKey: SECRET,
    eventId: "conflict-event-1",
    oldMachineOffline: true,
    noParallelRecovery: true,
    conflict,
    command: { kind: "status" },
    ...extra,
  };
}
async function publicAnswer(response: Response) {
  const json: unknown = await response.json();
  expect(response.status, JSON.stringify(json)).toBe(200);
  const result = parseConflictResult(json);
  expect(result, JSON.stringify(json)).not.toBeNull();
  return result!;
}
async function selected(m: ReturnType<typeof mounted>): Promise<ConflictAllocationInput> {
  const prepare = async (proposal: unknown) => {
    const result = await publicAnswer(
      await m.send(
        request({ command: { kind: "prepare", proposal } as ConflictRequest["command"] }),
      ),
    );
    if (result.kind !== "prepared") throw new Error("not prepared");
    return result.value;
  };
  const compare = async () => {
    const challenge = await prepare({ action: "clock-challenge" });
    if (!("id" in challenge)) throw new Error("no challenge");
    const comparison = await prepare({
      action: "compare-clocks",
      browser: { challengeId: challenge.id, instantMs: Date.now() },
    });
    if (!("clock" in comparison)) throw new Error("no comparison");
    expect(comparison.clock).toMatchObject({ secondClock: true, disagreement: false });
    return comparison.id;
  };
  const first = await prepare({ action: "select", comparisonId: await compare(), confirmed: true });
  expect(first).toMatchObject({ status: "waiting", remainingMs: 120_000 });
  for (let i = 0; i < 24; i++) {
    monotonic += 5000;
    vi.setSystemTime(Date.now() + 5000);
    await publicAnswer(await m.send(request()));
  }
  const final = await prepare({ action: "select", comparisonId: await compare(), confirmed: true });
  if (!("status" in final) || final.status !== "selected") throw new Error("no selection");
  return final.input;
}

it("runs the sessionless real key/clock/activation route and reconciles its committed result after reconstruction", async () => {
  const m = mounted();
  const before = suite.db.all(sql`select * from verifactu_records`);
  const cases = suite.db.all(
    sql`select registro_id, case_cause as cause, case_evidence as evidence, case_opened_at as opened_at, case_open_seq from verifactu_submissions where case_opened_at is not null`,
  );
  const input = await selected(m);
  const activated = await publicAnswer(
    await m.send(request({ command: { kind: "activate", input } })),
  );
  expect(activated).toMatchObject({
    kind: "committed",
    result: {
      activationEventId: "conflict-event-1",
      series: [
        { code: "A-0CNQT" },
        { code: "FF-0CNQT" },
        { code: "R-0CNQT" },
        { code: "RF-0CNQT" },
      ],
    },
  });
  expect(suite.db.all(sql`select * from verifactu_records`)).toEqual(before);
  expect(
    suite.db.all(
      sql`select registro_id, case_cause as cause, case_evidence as evidence, case_opened_at as opened_at, case_open_seq from verifactu_submissions where case_opened_at is not null`,
    ),
  ).toEqual(cases);
  expect(await allocationRows(suite.db)).toHaveLength(2);
  const reopened = mounted();
  const status = await publicAnswer(
    await reopened.send(request({ oldMachineOffline: false, noParallelRecovery: false })),
  );
  expect(status).toEqual({
    kind: "status",
    active: [],
    event: { kind: "committed", result: activated.kind === "committed" ? activated.result : null },
  });
  expect(
    await publicAnswer(await reopened.send(request({ command: { kind: "activate", input } }))),
  ).toEqual(activated);
  expect(await allocationRows(suite.db)).toHaveLength(2);
  expect(JSON.stringify([...m.log.mock.calls, ...reopened.log.mock.calls])).not.toContain(SECRET);
});
describe("a venue with a prefix", () => {
  beforeAll(() => {
    codes = B2_CODES;
    return () => {
      codes = undefined;
    };
  });
  it("keeps it on the first invoice after the switch and in the box number it files", async () => {
    const m = mounted();
    const input = await selected(m);
    await publicAnswer(await m.send(request({ command: { kind: "activate", input } })));
    await expectFirstB2Invoice(suite.db, node.nodeId, "0CNQT");
  });
});
it.each([false, "forged"] as const)(
  "refuses %s TLS despite forwarded https and does not parse",
  async (tls) => {
    const m = mounted();
    const response = await m.send(
      {},
      { tls, raw: "not-json", headers: { "X-Forwarded-Proto": "https", Forwarded: "proto=https" } },
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: { code: "node.operation_page_required", params: {} },
    });
    expect(m.parses).toBe(0);
  },
);
it.each<Record<string, string>>([
  { Origin: "https://other.test" },
  { "Sec-Fetch-Site": "cross-site" },
  { "Sec-Fetch-Site": "same-site" },
])("refuses incompatible browser context %j before parsing", async (headers) => {
  const m = mounted();
  expect((await m.send({}, { headers, raw: "not-json" })).status).toBe(403);
  expect(m.parses).toBe(0);
});
it.each([
  ["plaintext", { tls: false as const }],
  ["foreign origin", { headers: { Origin: "https://elsewhere.test" } }],
] as const)(
  "a refused %s transport does not spend the shared request budget",
  async (_name, options) => {
    const m = mounted();
    const hash = vi.spyOn(shared, "decodeMasterKeyCode");
    for (let i = 0; i < 60; i++) {
      expect((await m.send(request(), options)).status).toBe(403);
    }
    expect(m.parses).toBe(0);
    expect(hash).not.toHaveBeenCalled();
    expect((await m.send(request())).status).toBe(200);
    expect(m.parses).toBe(1);
    expect(hash).toHaveBeenCalledTimes(1);
  },
);

it("the conflict switch on a spare takes the master key", async () => {
  const m = mounted();
  const refused = await m.send(request({ recoveryKey: WRONG_MASTER_KEY }));
  expect([refused.status, await refused.json()]).toEqual([
    401,
    {
      error: {
        code: "promotion.break_glass_invalid",
        params: { keyName: (await db.readCurrentMasterKey(suite.db))!.name },
      },
    },
  ]);
  const input = await selected(m);
  expect(
    await publicAnswer(await m.send(request({ command: { kind: "activate", input } }))),
  ).toMatchObject({ kind: "committed", result: { activationEventId: "conflict-event-1" } });
  expect(await allocationRows(suite.db)).toHaveLength(2);
});
it("the real admission gate bounds wrong-key work before parsing, master-key reads and decoding", async () => {
  const m = mounted();
  const hashes = vi.spyOn(shared, "decodeMasterKeyCode");
  const reads = vi.spyOn(db, "readCurrentMasterKey");
  for (let i = 0; i < 60; i++)
    expect((await m.send(request({ recoveryKey: "wrong-key" }))).status).toBe(401);
  expect(hashes).toHaveBeenCalledTimes(60);
  const before = {
    parses: m.parses,
    hashes: hashes.mock.calls.length,
    reads: reads.mock.calls.length,
  };
  vi.setSystemTime(Date.now() - 86_400_000);
  const refused = await m.send(request({ recoveryKey: "wrong-key" }));
  expect(refused.status).toBe(429);
  expect(await refused.json()).toEqual({ error: { code: "recovery.rate_limited", params: {} } });
  expect({
    parses: m.parses,
    hashes: hashes.mock.calls.length,
    reads: reads.mock.calls.length,
  }).toEqual(before);
  monotonic = 60_000;
  expect((await m.send(request({ recoveryKey: "wrong-key" }))).status).toBe(401);
  expect(hashes).toHaveBeenCalledTimes(61);
  expect(await allocationRows(suite.db)).toHaveLength(1);
});
it("a retained uncommitted selection reports restart-required after a process restart", async () => {
  await selected(mounted());
  expect(
    await publicAnswer(
      await mounted().send(request({ oldMachineOffline: false, noParallelRecovery: false })),
    ),
  ).toMatchObject({ kind: "status", event: { kind: "restart-required" } });
  expect(await allocationRows(suite.db)).toHaveLength(1);
});
it("a management cookie cannot authorise without the current key", async () => {
  const m = mounted();
  expect(
    (
      await m.send(request({ recoveryKey: "" }), {
        headers: { cookie: "waitron_management=administrator" },
      })
    ).status,
  ).toBe(401);
  await mintMasterKey(suite.db);
  expect((await m.send(request())).status).toBe(401);
  expect(await allocationRows(suite.db)).toHaveLength(1);
});

it("refuses a third in-flight handler before parsing and releases slots after successful and refused keys", async () => {
  const m = mounted();
  const read = db.readCurrentMasterKey;
  const entered = deferred();
  const release = deferred();
  let calls = 0;
  vi.spyOn(db, "readCurrentMasterKey").mockImplementation(async (...args) => {
    if (++calls === 2) entered.resolve();
    await release.promise;
    return read(...args);
  });
  const first = m.send(request());
  const second = m.send(request({ recoveryKey: "wrong" }));
  await entered.promise;
  const before = m.parses;
  const third = await m.send(request());
  expect(third.status).toBe(429);
  expect(m.parses).toBe(before);
  expect(calls).toBe(2);
  release.resolve();
  expect((await first).status).toBe(200);
  expect((await second).status).toBe(401);
  const results = await Promise.all([m.send(request()), m.send(request())]);
  expect(results.map((r) => r.status)).toEqual([200, 200]);
});

it("refuses a key replaced while comparing clocks and writes no activation", async () => {
  const m = mounted();
  const challenge = await publicAnswer(
    await m.send(
      request({ command: { kind: "prepare", proposal: { action: "clock-challenge" } } }),
    ),
  );
  if (challenge.kind !== "prepared" || !("id" in challenge.value))
    throw new Error("missing challenge");
  const entered = deferred();
  const release = deferred();
  external.internet.mockImplementationOnce(async () => {
    entered.resolve();
    await release.promise;
    return { source: "internet", result: "unavailable", reason: "tls" };
  });
  const pending = m.send(
    request({
      command: {
        kind: "prepare",
        proposal: {
          action: "compare-clocks",
          browser: { challengeId: challenge.value.id, instantMs: Date.now() },
        },
      },
    }),
  );
  await entered.promise;
  await mintMasterKey(suite.db);
  release.resolve();
  const refused = await pending;
  expect(refused.status).toBe(401);
  expect(await refused.json()).toEqual({
    error: {
      code: "promotion.break_glass_invalid",
      params: { keyName: (await db.readCurrentMasterKey(suite.db))!.name },
    },
  });
  expect(await allocationRows(suite.db)).toHaveLength(1);
});

it("rechecks the current key in the activation commit after preparation", async () => {
  let commits = 0;
  let rotate = false;
  const m = mounted({
    alter: (bridge) => ({
      ...bridge,
      run: (binding, key, isolation, body) =>
        bridge.run(binding, key, isolation, (scope) =>
          body({
            ...scope,
            commit: async (run) => {
              if (rotate && ++commits === 3) await mintMasterKey(suite.db);
              return scope.commit(run);
            },
          }),
        ),
    }),
  });
  const input = await selected(m);
  const before = suite.db.all(sql`select * from verifactu_identities`);
  rotate = true;
  const refused = await m.send(request({ command: { kind: "activate", input } }));
  expect(refused.status).toBe(401);
  expect(await refused.json()).toEqual({
    error: {
      code: "promotion.break_glass_invalid",
      params: { keyName: (await db.readCurrentMasterKey(suite.db))!.name },
    },
  });
  expect(suite.db.all(sql`select * from verifactu_identities`)).toEqual(before);
  expect(await allocationRows(suite.db)).toHaveLength(1);
});

it.each([false, true])(
  "a sale queued behind the actual activation transaction observes its %s rollback outcome",
  async (rollback) => {
    const entered = deferred();
    const release = deferred();
    let hold = false;
    const m = mounted({
      alter: (bridge) => ({
        ...bridge,
        run: (binding, key, isolation, body) =>
          bridge.run(binding, key, isolation, (scope) =>
            body({
              ...scope,
              commit: (run) =>
                scope.commit(async (tx) => {
                  const result = await run(tx);
                  if (hold && (await allocationRows(tx)).length === 2) {
                    entered.resolve();
                    await release.promise;
                    if (rollback) throw new Error("synthetic activation rollback");
                  }
                  return result;
                }),
            }),
          ),
      }),
    });
    const input = await selected(m);
    const before = suite.db.all(sql`select * from verifactu_records`);
    const cases = suite.db.all(
      sql`select registro_id, case_cause as cause, case_evidence as evidence, case_opened_at as opened_at, case_open_seq from verifactu_submissions where case_opened_at is not null`,
    );
    const oldSeries = await suite.db.select(seriesWithNextNumber).from(invoiceSeries);
    hold = true;
    const switching = m.send(request({ command: { kind: "activate", input } }));
    await entered.promise;
    let saleEntered = false;
    const backend = new VerifactuBackend({
      db: suite.db,
      clock: steadyClock,
      deploymentEnvironment: "preproduction",
    });
    const sale = withTransaction(suite.db, async (tx) => {
      saleEntered = true;
      const current = await tx
        .select(seriesWithNextNumber)
        .from(invoiceSeries)
        .where(isNull(invoiceSeries.retiredAt));
      const standard = current.find((row) => row.purpose === "standard")!;
      return recordSale(
        tx,
        backend,
        saleInput({ nodeId: node.nodeId, seriesId: seriesId(standard.id) }),
      );
    }).then(
      (value) => ({ ok: true as const, value }),
      (error: unknown) => ({ ok: false as const, error }),
    );
    expect(saleEntered).toBe(false);
    release.resolve();
    const response = await switching;
    const outcome = await sale;
    expect(
      suite.db.all(
        sql`select registro_id, case_cause as cause, case_evidence as evidence, case_opened_at as opened_at, case_open_seq from verifactu_submissions where case_opened_at is not null`,
      ),
    ).toEqual(cases);
    if (rollback) {
      expect(response.status).toBe(500);
      expect(outcome).toMatchObject({
        ok: false,
        error: {
          code: "sif.allocation_invalid",
          params: { reason: "conflict_requires_administrator" },
        },
      });
      expect(suite.db.all(sql`select * from verifactu_records`)).toEqual(before);
      expect(await suite.db.select(seriesWithNextNumber).from(invoiceSeries)).toEqual(oldSeries);
    } else {
      expect(response.status).toBe(200);
      expect(outcome).toMatchObject({ ok: true });
      const records = suite.db.all<{ sif_id: string; num_serie_factura: string }>(
        sql`select sif_id, num_serie_factura from verifactu_records order by secuencia`,
      );
      expect(records).toHaveLength(2);
      expect(records[1]!.sif_id).not.toBe(conflict.sifId);
      expect(records[1]!.num_serie_factura).toBe("A-0CNQT/1");
      for (const prior of oldSeries)
        expect(
          (await suite.db.select(seriesWithNextNumber).from(invoiceSeries)).find(
            (row) => row.id === prior.id,
          )?.nextNumber,
        ).toBe(prior.nextNumber);
    }
  },
);
