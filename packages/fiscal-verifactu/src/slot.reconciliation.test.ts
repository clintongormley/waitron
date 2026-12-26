import { setImmediate } from "node:timers/promises";
import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { loadKeyRing } from "@waitron/credentials";
import { createFakeAeat } from "@waitron/verifactu/testing";
import type { FiscalDutyDeps } from "@waitron/fiscal";
import { listOpenIncidents } from "@waitron/core";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { deliveryColumns, seedPendingEnvios } from "../test/drain-fixtures.js";
import { staticResolver } from "../test/write-path-fixtures.js";
import { drain } from "./drain.js";
import { sealAeatSecret } from "./provisioning-secret.js";
import { mtlsFetch } from "./aeat-transport.js";
import { FISCAL_SLOT } from "./slot.js";
import { verifactuRecords } from "./schema/verifactu-records.js";
import { verifactuSubmissions } from "./schema/verifactu-submissions.js";

vi.mock("./aeat-transport.js", async (original) => ({
  ...(await original<typeof import("./aeat-transport.js")>()),
  mtlsFetch: vi.fn(() => {
    throw new Error("no real authority network in tests");
  }),
}));
afterEach(() => vi.mocked(mtlsFetch).mockReset());
const suite = useVenueDb({ migrations: TEST_MIGRATIONS });
const NOW = new Date("2026-07-21T00:00:00Z");
const RETRY = 300_000;
const ring = loadKeyRing({
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
});

async function fixture() {
  const seeded = await seedPendingEnvios(suite.db, { count: 1 });
  const authority = createFakeAeat({ serverNow: NOW, tiempoEsperaInicial: 5 });
  await drain(
    {
      db: suite.db,
      resolveClient: staticResolver(authority.client()),
      environment: "production",
      skipRetryMs: RETRY,
    },
    NOW,
  );
  await withTransaction(suite.db, async (tx) => {
    await tx.execute(sql`update verifactu_submissions set estado = 'pendiente'`);
  });
  await sealAeatSecret(
    { db: suite.db, ring, nodeId: seeded.nodeId },
    {
      pfxBase64: Buffer.from("test certificate").toString("base64"),
      passphrase: "test",
      certKind: "sello",
    },
  );
  const deps = {
    db: suite.db,
    ring,
    nodeId: seeded.nodeId,
    clock: seeded.clock,
    environment: "production" as const,
    skipRetryMs: RETRY,
  };
  return { seeded, authority, deps };
}

async function states() {
  return (
    await suite.db.execute(sql`select estado from verifactu_submissions order by registro_id`)
  ).rows;
}

describe("the module-owned runtime reconciliation seat", () => {
  it("recovers a lost acknowledgement through the real SOAP client and closes its transport", async () => {
    const { authority, deps } = await fixture();
    const close = vi.fn(async () => {});
    vi.mocked(mtlsFetch).mockReturnValue({ fetch: authority.fetch, close });
    expect(FISCAL_SLOT.createReconciliation).toBeTypeOf("function");
    const run = FISCAL_SLOT.createReconciliation!(deps);
    const result = await run(NOW);
    expect(await states()).toEqual([{ estado: "aceptado" }]);
    expect(result.nextDueAt).toEqual(new Date("2026-07-22T00:00:00Z"));
    expect(close).toHaveBeenCalledTimes(1);
    await run(new Date("2026-07-21T00:01:00Z"));
    expect(mtlsFetch).toHaveBeenCalledTimes(1);
  });

  it("keeps a refused lookup unknown, releases its pool, and retries with a fresh transport", async () => {
    const { authority, deps } = await fixture();
    const failedClose = vi.fn(async () => {}),
      goodClose = vi.fn(async () => {});
    vi.mocked(mtlsFetch)
      .mockReturnValueOnce({
        fetch: async () => {
          throw new Error("offline");
        },
        close: failedClose,
      })
      .mockReturnValueOnce({ fetch: authority.fetch, close: goodClose });
    expect(FISCAL_SLOT.createReconciliation).toBeTypeOf("function");
    const run = FISCAL_SLOT.createReconciliation!(deps);
    const unknown = await run(NOW);
    expect(unknown.nextDueAt).toEqual(new Date("2026-07-21T00:05:00Z"));
    expect(await states()).toEqual([{ estado: "pendiente" }]);
    expect(failedClose).toHaveBeenCalledTimes(1);
    await run(new Date("2026-07-21T00:05:00Z"));
    expect(await states()).toEqual([{ estado: "aceptado" }]);
    expect(goodClose).toHaveBeenCalledTimes(1);
  });

  it("uses the venue taxpayer instead of choosing an issuer from stored monthly rows", async () => {
    const { deps } = await fixture();
    await withTransaction(suite.db, (tx) =>
      tx.execute(sql`update taxpayer set tax_id = '89890001K' where id = 1`),
    );
    expect(FISCAL_SLOT.createReconciliation).toBeTypeOf("function");
    await FISCAL_SLOT.createReconciliation!(deps)(NOW);
    expect(await states()).toEqual([{ estado: "pendiente" }]);
    expect(mtlsFetch).not.toHaveBeenCalled();
  });
});

it("refuses a missing venue taxpayer without opening an authority transport", async () => {
  const seeded = await seedPendingEnvios(suite.db, { count: 0 });
  await withTransaction(suite.db, (tx) => tx.execute(sql`delete from taxpayer`));
  const run = FISCAL_SLOT.createReconciliation!({
    db: suite.db,
    ring,
    nodeId: seeded.nodeId,
    clock: seeded.clock,
    environment: "production",
    skipRetryMs: RETRY,
  });
  await expect(run(NOW)).rejects.toThrow("reconciliation requires the venue taxpayer");
  expect(mtlsFetch).not.toHaveBeenCalled();
});

it.each(["node", "environment"])(
  "excludes another %s from the runtime lookup",
  async (different) => {
    const { deps } = await fixture();
    const run = FISCAL_SLOT.createReconciliation!({
      ...deps,
      nodeId: different === "node" ? "ffffffff-0000-4000-8000-000000000000" : deps.nodeId,
      environment: different === "environment" ? "preproduction" : deps.environment,
    });
    await run(NOW);
    expect(await states()).toEqual([{ estado: "pendiente" }]);
    expect(mtlsFetch).not.toHaveBeenCalled();
  },
);

it("shares a pending lookup and keeps its transports separate from a concurrent submission", async () => {
  const { authority, deps } = await fixture();
  let release!: () => void;
  const held = new Promise<void>((done) => {
    release = done;
  });
  const lookupClose = vi.fn(async () => {}),
    drainClose = vi.fn(async () => {});
  let started!: () => void;
  const began = new Promise<void>((resolve) => {
    started = resolve;
  });
  vi.mocked(mtlsFetch)
    .mockReturnValueOnce({
      fetch: async (input, init) => {
        started();
        await held;
        return authority.fetch(input, init);
      },
      close: lookupClose,
    })
    .mockReturnValueOnce({ fetch: authority.fetch, close: drainClose });
  const run = FISCAL_SLOT.createReconciliation!(deps);
  const first = run(NOW),
    second = run(NOW);
  try {
    expect(first).toBe(second);
    expect(await Promise.race([began.then(() => "started"), first.then(() => "finished")])).toBe(
      "started",
    );
    const sent = await FISCAL_SLOT.drain(deps, new Date("2026-07-21T00:00:05Z"));
    expect(sent.recordsAccepted).toBe(1);
    expect(await states()).toEqual([{ estado: "aceptado" }]);
    expect(drainClose).toHaveBeenCalledTimes(1);
    expect(lookupClose).not.toHaveBeenCalled();
  } finally {
    release();
    await first;
  }
  expect(lookupClose).toHaveBeenCalledTimes(1);
  expect(mtlsFetch).toHaveBeenCalledTimes(2);
});

it("reports unknown then observed without calling either a freshness guarantee", async () => {
  const { authority, deps } = await fixture();
  const log = vi.fn();
  vi.mocked(mtlsFetch)
    .mockReturnValueOnce({
      fetch: async () => {
        throw new Error("offline");
      },
      close: async () => {},
    })
    .mockReturnValueOnce({ fetch: authority.fetch, close: async () => {} });
  const run = FISCAL_SLOT.createReconciliation!({ ...deps, log });
  await run(NOW);
  expect(log).toHaveBeenCalledWith(
    "warn",
    "fiscal.reconciliation_observed",
    expect.objectContaining({
      year: "2026",
      month: "07",
      outcome: "unknown",
      errorCode: "unknown",
    }),
  );
  await run(new Date("2026-07-21T00:05:00Z"));
  expect(log).toHaveBeenCalledWith(
    "info",
    "fiscal.reconciliation_observed",
    expect.objectContaining({
      year: "2026",
      month: "07",
      outcome: "observed",
      checked: 1,
      deferred: 0,
    }),
  );
  expect(await states()).toEqual([{ estado: "aceptado" }]);
});

it.each([
  { returned: 1, named: 1 },
  { returned: 21, named: 20 },
])("logs $returned returned under another month as not checked, naming $named", async (counts) => {
  const { authority, deps } = await fixture();
  const log = vi.fn();
  vi.mocked(mtlsFetch).mockReturnValue({
    fetch: async (input, init) => {
      const response = await authority.fetch(input, init);
      const moved = (await response.text()).replaceAll("-07-2026<", "-08-2026<");
      return new Response(
        moved.replace(/<(\S*:RegistroRespuestaConsulta\w*)>.*<\/\1>/s, (record) =>
          record.repeat(counts.returned),
        ),
        response,
      );
    },
    close: async () => {},
  });
  await FISCAL_SLOT.createReconciliation!({ ...deps, log })(NOW);
  expect(log).toHaveBeenCalledWith(
    "warn",
    "fiscal.reconciliation_observed",
    expect.objectContaining({
      month: "07",
      outcome: "unknown",
      errorCode: undefined,
      notChecked: counts.returned,
      notCheckedInvoices: Array(counts.named).fill("S1/1"),
    }),
  );
  expect(await states()).toEqual([{ estado: "pendiente" }]);
});

it("logs how many unread records name no invoice, naming at most 20 reasons", async () => {
  const { authority, deps } = await fixture();
  const log = vi.fn();
  vi.mocked(mtlsFetch).mockReturnValue({
    fetch: async (input, init) => {
      const response = await authority.fetch(input, init);
      const text = (await response.text()).replace(/>Correct[ao]</, ">Raro<");
      return new Response(
        text
          .replaceAll(/<([^<>]*:)?(RefExterna|NumSerieFactura)>[^<]*<[^>]*>/g, "")
          .replace(/<(\S*:RegistroRespuestaConsulta\w*)>.*<\/\1>/s, (record) => record.repeat(21)),
        response,
      );
    },
    close: async () => {},
  });
  await FISCAL_SLOT.createReconciliation!({ ...deps, log })(NOW);
  expect(log).toHaveBeenCalledWith(
    "warn",
    "fiscal.reconciliation_observed",
    expect.objectContaining({
      outcome: "unknown",
      notChecked: 0,
      unplaced: 21,
      unreadReasons: Array(20).fill(expect.any(String)),
    }),
  );
});

it("restarts the scoped schedule if the venue taxpayer changes", async () => {
  const { authority, deps } = await fixture();
  vi.mocked(mtlsFetch).mockReturnValue({ fetch: authority.fetch, close: async () => {} });
  const run = FISCAL_SLOT.createReconciliation!(deps);
  await run(NOW);
  await withTransaction(suite.db, (tx) =>
    tx.execute(sql`update taxpayer set tax_id = '89890001K' where id = 1`),
  );
  const result = await run(new Date("2026-07-21T00:01:00Z"));
  expect(result.nextDueAt).toEqual(new Date("2026-07-22T00:01:00Z"));
  expect(mtlsFetch).toHaveBeenCalledTimes(1);
});

it("still closes the transport if the observation log throws", async () => {
  const { authority, deps } = await fixture();
  const close = vi.fn(async () => {});
  vi.mocked(mtlsFetch).mockReturnValue({ fetch: authority.fetch, close });
  const failure = new Error("log failed");
  const run = FISCAL_SLOT.createReconciliation!({
    ...deps,
    log: () => {
      throw failure;
    },
  });
  await expect(run(NOW)).rejects.toBe(failure);
  expect(close).toHaveBeenCalledTimes(1);
  expect(await states()).toEqual([{ estado: "aceptado" }]);
});

it("observes the current venue month without local invoices, then waits a day before repeating it", async () => {
  const { authority, deps } = await fixture();
  const log = vi.fn();
  const close = vi.fn(async () => {});
  vi.mocked(mtlsFetch).mockReturnValue({ fetch: authority.fetch, close });
  const run = FISCAL_SLOT.createReconciliation!({ ...deps, log });
  const at = new Date("2026-07-31T23:30:00Z"); // The fixture's +01:00 offset is already August.
  await run(at);
  expect(log).toHaveBeenCalledWith(
    "info",
    "fiscal.reconciliation_observed",
    expect.objectContaining({ year: "2026", month: "08", outcome: "observed", checked: 0 }),
  );
  const closed = close.mock.calls.length;
  await run(new Date(at.getTime() + 86_400_000 - 1));
  expect(close).toHaveBeenCalledTimes(closed);
  await run(new Date(at.getTime() + 86_400_000));
  expect(log.mock.calls.filter(([, , params]) => params?.month === "08")).toHaveLength(2);
});

it("cancels the lookup transport on stepdown without acknowledging the invoice", async () => {
  const { deps } = await fixture();
  const controller = new AbortController();
  let started!: () => void;
  const began = new Promise<void>((resolve) => {
    started = resolve;
  });
  let fail!: (error: Error) => void;
  let signal: AbortSignal | null | undefined;
  const close = vi.fn(async () => {});
  vi.mocked(mtlsFetch).mockReturnValue({
    close,
    fetch: async (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        fail = reject;
        signal = init?.signal;
        signal?.addEventListener("abort", () => reject(new Error("lookup aborted")), {
          once: true,
        });
        started();
      }),
  });
  const run = FISCAL_SLOT.createReconciliation!(deps);
  const pending = run(NOW, controller.signal);
  try {
    await began;
    expect(signal?.aborted).toBe(false);
    controller.abort();
    expect(signal?.aborted).toBe(true);
  } finally {
    fail(new Error("release test lookup"));
    await pending;
  }
  expect(await states()).toEqual([{ estado: "pendiente" }]);
  expect(close).toHaveBeenCalledTimes(1);
});

it("waits a full retry interval after a slow failed runtime lookup finishes", async () => {
  const { deps } = await fixture();
  let current = NOW;
  const clock = { ...deps.clock, now: () => ({ ...deps.clock.now(), instant: current }) };
  vi.mocked(mtlsFetch).mockReturnValue({
    fetch: async () => {
      current = new Date(NOW.getTime() + 600_000);
      throw new Error("slow unavailable authority");
    },
    close: async () => {},
  });
  const run = FISCAL_SLOT.createReconciliation!({ ...deps, clock });
  const result = await run(NOW);
  expect(result.nextDueAt).toEqual(new Date("2026-07-21T00:15:00Z"));
  await run(new Date("2026-07-21T00:11:00Z"));
  expect(mtlsFetch).toHaveBeenCalledTimes(1);
  expect(await states()).toEqual([{ estado: "pendiente" }]);
});

const noDisk = () => {
  throw new Error("no disk");
};
const LATER = new Date("2026-07-21T00:00:05Z");
const RETRY_AT = new Date("2026-07-21T00:02:05Z");
const WAITING = { intentos: 2, incidencia: true, enviadoEn: LATER, proximoIntentoEn: RETRY_AT };
const SENT = ["submit.tiempoesperaenvio_is_not_a_usable_wait", "submit.refexterna_is_required"];
const LISTED = ["list.huella_is_required", "list.sistemainformatico_is_required"];
type Report = FiscalDutyDeps["reportUnreadableReply"];
describe.each<[string, Report]>([
  ["absent", undefined],
  ["that throws", noDisk],
  ["that fails later", () => setImmediate().then(noDisk)],
  ["that never ends", () => new Promise(() => {})],
])("a report %s", (_, report) => {
  it.each([
    ["sending", SENT, "fiscal.estado_desconocido", WAITING],
    ["monthly check", LISTED, "fiscal.reconcile_not_checked", {}],
  ])("changes nothing about the %s", async (work, codes, alert, changed) => {
    const { authority, deps } = await fixture();
    const loose = vi.fn();
    process.on("unhandledRejection", loose);
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const text = await (await authority.fetch(input, init)).text();
      const names = /:(RefExterna|TiempoEsperaEnvio|Huella|SistemaInformatico)>/g;
      return new Response(text.replaceAll(names, ":Renamed>"));
    };
    vi.mocked(mtlsFetch).mockReturnValue({ fetch, close: async () => {} });
    const records = await suite.db.select().from(verifactuRecords);
    const [before] = await suite.db.select(deliveryColumns).from(verifactuSubmissions);
    const told: string[] = [];
    // Not `vi.fn`, which handles the promise its function returns.
    const reportUnreadableReply: Report =
      report && ((reply) => (told.push(reply.code), report(reply)));
    const watched = { ...deps, reportUnreadableReply };
    try {
      if (work === "sending") await FISCAL_SLOT.drain(watched, LATER);
      else await FISCAL_SLOT.createReconciliation!(watched)(NOW);
      await setImmediate();
      await setImmediate();
    } finally {
      process.off("unhandledRejection", loose);
    }
    expect(loose).not.toHaveBeenCalled();
    expect(await suite.db.select().from(verifactuRecords)).toEqual(records);
    const after = await suite.db.select(deliveryColumns).from(verifactuSubmissions);
    expect(after).toEqual([{ ...before, ...changed }]);
    const alerts = await withTransaction(suite.db, listOpenIncidents);
    expect(alerts.map(({ code }) => code)).toEqual([alert]);
    expect(told).toEqual(report ? codes.map((code) => `fiscal.unreadable_reply.${code}`) : []);
  });
});
