import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { listOpenIncidents } from "@waitron/core";
import { withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { createClient, type VerifactuClient } from "@waitron/verifactu";
import { createFakeAeat } from "@waitron/verifactu/testing";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { seedPendingEnvios } from "../test/drain-fixtures.js";
import { staticResolver } from "../test/write-path-fixtures.js";
import { drain } from "./drain.js";
import { createReconciliationSweep } from "./reconcile-sweep.js";

const suite = useVenueDb({ migrations: TEST_MIGRATIONS });
const NOW = new Date("2026-07-21T00:01:00Z");
const INVOICES = ["S1/1", "S2/1", "S3/1"];
const RECORD = /<(\S*:RegistroRespuestaConsulta\w*)>.*?<\/\1>/gs;
const UNCHECKED = [{ month: "2026-07", left: "unplaced", count: 1 }];

let seeded: Awaited<ReturnType<typeof seedPendingEnvios>>;
let authority: ReturnType<typeof createFakeAeat>;

const accepted = async (consultaPageSize = 10) => {
  authority = createFakeAeat({ serverNow: NOW, consultaPageSize });
  await drain(
    {
      db: suite.db,
      resolveClient: staticResolver(authority.client()),
      environment: "production",
      skipRetryMs: 300_000,
    },
    NOW,
  );
};

beforeEach(async () => {
  seeded = await seedPendingEnvios(suite.db, { count: 3 });
});

/** AEAT's own reply to each question, changed by `edit`, read by the real library. */
function answering(edit: (reply: string, page: number) => string): VerifactuClient {
  let page = 0;
  return createClient({
    endpoint: "https://aeat.test/",
    fetch: async (input, init) => {
      const response = await authority.fetch(input, init);
      return new Response(edit(await response.text(), (page += 1)), response);
    },
  });
}

const renamed = (name: string) => (reply: string) =>
  reply.replaceAll(new RegExp(`(</?[^<>/]*:)${name}>`, "g"), "$1Renamed>");
const renamedRecords = renamed("RegistroRespuestaConsultaFactuSistemaFacturacion");
const without = (invoice: string) => (reply: string) =>
  reply.replace(RECORD, (record) => (record.includes(`>${invoice}<`) ? "" : record));

async function check(client: VerifactuClient) {
  const sweep = createReconciliationSweep({
    db: suite.db,
    clock: { ...seeded.clock, now: () => ({ ...seeded.clock.now(), instant: NOW }) },
    resolveClient: staticResolver(client),
    retryMs: 300_000,
    scope: {
      nodeId: seeded.nodeId,
      historyNodeIds: [seeded.nodeId],
      taxpayerId: seeded.nif,
      environment: "production",
    },
  });
  const [july, ...others] = (await sweep(NOW)).periods;
  expect(others).toEqual([]);
  return july!;
}

/** The invoices waiting in the outbox to be sent again. */
const queued = async () =>
  (
    await suite.db.execute<{ number: string }>(sql`
      select r.num_serie_factura as number
      from verifactu_submissions e join verifactu_records r on r.id = e.registro_id
      where e.estado = 'pendiente' order by r.num_serie_factura
    `)
  ).rows.map(({ number }) => number);

const unchecked = async () =>
  (await withTransaction(suite.db, listOpenIncidents)).map(({ code, params }) => ({
    code,
    periods: params.periods,
  }));
const alertOf = (periods: object[]) => [{ code: "fiscal.reconcile_not_checked", periods }];

describe("an answer that says it holds data and gives no record", () => {
  it("queues nothing again and leaves the month not checked until the list can be read", async () => {
    await accepted();
    const july = await check(answering(renamedRecords));
    expect(await queued()).toEqual([]);
    expect(july).toMatchObject({
      outcome: "unknown",
      result: { noTrace: [], unplaced: 1, unreadReasons: ["ConDatos without a record"] },
    });
    expect(july.result!.deferred).toHaveLength(3);
    expect(await unchecked()).toEqual(alertOf(UNCHECKED));
    expect(await check(authority.client())).toMatchObject({ outcome: "observed" });
    expect(await unchecked()).toEqual([]);
  });

  it.each([
    ["first", 1],
    ["middle", 2],
    ["last", 3],
  ])("queues nothing when only the %s of three pages is so", async (_, bad) => {
    await accepted(1);
    authority.annul(seeded.facturaKeys[bad % 3]!);
    const july = await check(
      answering((reply, page) => (page === bad ? renamedRecords(reply) : reply)),
    );
    expect(await queued()).toEqual([]);
    expect(july.result!.deferred).toEqual([seeded.registroIds[bad - 1]]);
    expect(july.result!.drift.map(({ recordId }) => recordId)).toEqual([
      seeded.registroIds[bad % 3],
    ]);
    expect(await unchecked()).toContainEqual(alertOf(UNCHECKED)[0]);
  });
});

describe("an answer that can be taken at its word", () => {
  it("still sends every invoice again when AEAT says it holds no data", async () => {
    await accepted();
    const sinDatos = (reply: string) =>
      reply.replace(RECORD, "").replace(">ConDatos<", ">SinDatos<");
    expect(await check(answering(sinDatos))).toMatchObject({ outcome: "observed" });
    expect(await queued()).toEqual(INVOICES);
    expect(await unchecked()).toEqual([]);
  });

  it("still sends again one missing from a list that holds others", async () => {
    await accepted();
    await check(answering(without("S2/1")));
    expect(await queued()).toEqual(["S2/1"]);
    expect(await unchecked()).toEqual([]);
  });

  it("takes an empty last page that says it holds no data for the end of the list", async () => {
    await accepted(1);
    await check(
      answering((reply, page) =>
        page === 3 ? without("S3/1")(reply).replace(">ConDatos<", ">SinDatos<") : reply,
      ),
    );
    expect(await queued()).toEqual(["S3/1"]);
    expect(await unchecked()).toEqual([]);
  });

  it.each([
    ["missing", /<[^<>]*ResultadoConsulta>ConDatos<[^<>]*>/, ""],
    ["unknown", ">ConDatos<", ">Quizas<"],
  ])("changes nothing when whether it holds data is %s", async (_, from, to) => {
    await accepted();
    const july = await check(answering((reply) => renamedRecords(reply).replace(from, to)));
    expect(july).toMatchObject({ outcome: "unknown", errorCode: expect.any(String) });
    expect(july).not.toHaveProperty("result");
    expect(await queued()).toEqual([]);
  });
});

describe.each(["Huella", "SistemaInformatico"])("a list without %s", (field) => {
  it("leaves the month not checked, naming the invoices, when no record has it", async () => {
    await accepted();
    expect(await check(answering(renamed(field)))).toMatchObject({
      outcome: "unknown",
      result: { notChecked: INVOICES, unplaced: 0, deferred: seeded.registroIds },
    });
    expect(await queued()).toEqual([]);
    expect(await unchecked()).toEqual(
      alertOf([{ month: "2026-07", numbers: INVOICES.join(", "), invoices: INVOICES }]),
    );
  });

  it("changes nothing when one record still has it, on another page or not", async () => {
    await accepted(2);
    const july = await check(
      answering((reply) =>
        without("S2/1")(reply).replace(RECORD, (record) =>
          record.includes(">S3/1<") ? record : renamed(field)(record),
        ),
      ),
    );
    expect(july.result).not.toHaveProperty("notChecked");
    expect(july.result!.deferred).toEqual([seeded.registroIds[0]]);
    expect(await queued()).toEqual(["S2/1"]);
    expect(await unchecked()).toEqual([]);
  });
});
