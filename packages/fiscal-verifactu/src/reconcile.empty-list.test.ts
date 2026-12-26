import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { listOpenIncidents, markIncidentHandled } from "@waitron/core";
import { persons, withFoldedPersonKeys, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { createClient, type VerifactuClient } from "@waitron/verifactu";
import { createFakeAeat } from "@waitron/verifactu/testing";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { insertPendingAlta, seedPendingEnvios } from "../test/drain-fixtures.js";
import { staticResolver } from "../test/write-path-fixtures.js";
import { drain } from "./drain.js";
import { createReconciliationSweep } from "./reconcile-sweep.js";
import { verifactuSubmissions } from "./schema/verifactu-submissions.js";

const suite = useVenueDb({ migrations: TEST_MIGRATIONS });
const NOW = new Date("2026-07-21T00:01:00Z");
const INVOICES = ["S1/1", "S2/1", "S3/1"];
const RECORD = /<(\S*:RegistroRespuestaConsulta\w*)>.*?<\/\1>/gs;
const UNCHECKED = [{ month: "2026-07", left: "unplaced", count: 1, pages: 1 }];

let seeded: Awaited<ReturnType<typeof seedPendingEnvios>>;
let authority: ReturnType<typeof createFakeAeat>;

const accepted = async (consultaPageSize = 10) => {
  authority = createFakeAeat({ serverNow: NOW, consultaPageSize });
  await file();
};
const file = (at = NOW) =>
  drain(
    {
      db: suite.db,
      resolveClient: staticResolver(authority.client()),
      environment: "production",
      skipRetryMs: 300_000,
    },
    at,
  );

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

const duplicated = (name: string) => (reply: string) =>
  reply.replaceAll(new RegExp(`<([^<>/]*:)${name}>.*?</\\1${name}>`, "gs"), "$&$&");
/** S1/1 with a state the library cannot read, naming no invoice. */
const nameless = (reply: string) =>
  reply.replace(RECORD, (record) =>
    record.includes(">S1/1<")
      ? record
          .replace(/>Correct[ao]</, ">Raro<")
          .replaceAll(/<[^<>/]*:(NumSerieFactura|RefExterna)>[^<]*<[^<>]*>/g, "")
      : record,
  );
const later = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000);

let asked: { client: VerifactuClient; at: Date };
function startBox() {
  return createReconciliationSweep({
    db: suite.db,
    clock: { ...seeded.clock, now: () => ({ ...seeded.clock.now(), instant: asked.at }) },
    resolveClient: () => Promise.resolve(asked.client),
    retryMs: 300_000,
    scope: {
      nodeId: seeded.nodeId,
      historyNodeIds: [seeded.nodeId],
      taxpayerId: seeded.nif,
      environment: "production",
    },
  });
}

async function check(client: VerifactuClient, at = NOW) {
  asked = { client, at };
  const [july, ...others] = (await startBox()(at)).periods;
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
/** A person marks the open alert handled. */
const handle = (at: Date) =>
  withTransaction(suite.db, async (tx) => {
    const [alert] = await listOpenIncidents(tx);
    await tx
      .insert(persons)
      .values(withFoldedPersonKeys([{ id: "p-1", displayName: "Manager" }]))
      .onConflictDoNothing();
    expect(await markIncidentHandled(tx, { id: alert!.id, personId: "p-1", handledAt: at })).toBe(
      true,
    );
  });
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

  it("is reported though a record naming no invoice was handled, and once handled is not again", async () => {
    await accepted();
    await check(answering(nameless));
    expect(await unchecked()).toEqual(alertOf([{ month: "2026-07", left: "unplaced", count: 1 }]));
    await handle(NOW);
    await check(answering(renamedRecords), later(24));
    expect(await unchecked()).toEqual(alertOf(UNCHECKED));
    await handle(later(24));
    await check(answering(renamedRecords), later(48));
    expect(await unchecked()).toEqual([]);
  });

  it("does not hide a record naming no invoice once it was handled", async () => {
    await accepted();
    await check(answering(renamedRecords));
    await handle(NOW);
    await check(answering(nameless), later(24));
    expect(await unchecked()).toEqual(alertOf([{ month: "2026-07", left: "unplaced", count: 1 }]));
  });

  it("holds an invoice absent from the pages that could be read, though none can be compared", async () => {
    await accepted(1);
    const july = await check(
      answering((reply, page) => (page === 2 ? renamedRecords : renamed("Huella"))(reply)),
    );
    expect(july.result).toMatchObject({ notChecked: ["S1/1", "S3/1"], noTrace: [] });
    expect(await queued()).toEqual([]);
    expect(await unchecked()).toEqual(
      alertOf([
        { month: "2026-07", numbers: "S1/1, S3/1", invoices: ["S1/1", "S3/1"] },
        ...UNCHECKED,
      ]),
    );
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

describe.each([
  ["no Huella", renamed("Huella")],
  ["no SistemaInformatico", renamed("SistemaInformatico")],
  ["an empty Huella", (reply: string) => reply.replaceAll(/(:Huella>)[^<]+/g, "$1")],
  ["two Huella", duplicated("Huella")],
  ["two SistemaInformatico", duplicated("SistemaInformatico")],
  ["no NumeroInstalacion", renamed("NumeroInstalacion")],
])("a list whose records hold %s", (_, spoil) => {
  it("names the invoices not compared, and still sends again the one it does not hold", async () => {
    await accepted();
    expect(await check(answering((reply) => spoil(without("S2/1")(reply))))).toMatchObject({
      outcome: "unknown",
      result: {
        notChecked: ["S1/1", "S3/1"],
        unplaced: 0,
        unreadReasons: ["no record holds what the comparison needs"],
        deferred: [seeded.registroIds[0], seeded.registroIds[2]],
      },
    });
    expect(await queued()).toEqual(["S2/1"]);
    expect(await unchecked()).toEqual(
      alertOf([{ month: "2026-07", numbers: "S1/1, S3/1", invoices: ["S1/1", "S3/1"] }]),
    );
  });

  it.each([
    ["the same page", 10],
    ["another page", 2],
  ])("changes nothing when one record on %s can be compared", async (_where, pageSize) => {
    await accepted(pageSize);
    const july = await check(
      answering((reply) =>
        without("S2/1")(reply).replace(RECORD, (record) =>
          record.includes(">S3/1<") ? record : spoil(record),
        ),
      ),
    );
    expect(july.result).not.toHaveProperty("notChecked");
    expect(july.result!.deferred).toEqual([seeded.registroIds[0]]);
    expect(await queued()).toEqual(["S2/1"]);
    expect(await unchecked()).toEqual([]);
  });
});

describe("an open alert for a list with nothing to compare", () => {
  const bare = (...absent: string[]) =>
    answering((reply) => renamed("Huella")(absent.reduce((all, one) => without(one)(all), reply)));
  const july = (...all: string[]) => ({ month: "2026-07", numbers: all.join(", "), invoices: all });
  let box: ReturnType<typeof startBox>;
  const look = async (hours: number, client: VerifactuClient, ...periods: object[]) => {
    asked = { client, at: later(hours) };
    await box(asked.at);
    expect(await unchecked()).toEqual(periods.length > 0 ? alertOf(periods) : []);
  };
  beforeEach(async () => {
    await accepted();
    box = startBox();
  });

  it("takes in a longer list once after a restart, then daily, and an absent invoice is sent at once", async () => {
    await look(0, bare("S2/1", "S3/1"), july("S1/1"));
    box = startBox();
    await look(0.1, bare("S3/1"), july("S1/1", "S2/1"));
    await look(0.2, bare("S1/1"), july("S1/1", "S2/1"));
    expect(await queued()).toEqual(INVOICES);
    await look(24, bare(), july("S1/1", "S2/1"));
    await look(24.1, bare(), july(...INVOICES));
    await look(24.2, authority.client());
  });

  it("changes at once when a record cannot be read, when it can, and when the trouble is back", async () => {
    const unread = answering((reply) => renamed("Huella")(nameless(reply)));
    await look(0, bare("S2/1"), july("S1/1", "S3/1"));
    const count = { month: "2026-07", left: "unplaced", count: 1 };
    await look(0.1, unread, july("S2/1", "S3/1"), count);
    await look(0.2, bare(), july(...INVOICES));
    await look(
      0.3,
      answering((reply) => reply.replace(/<(\S*:Huella)>.*?<\/\1>/, "")),
    );
    await look(0.4, bare("S3/1"), july("S1/1", "S2/1"));
    await look(0.5, bare(), july("S1/1", "S2/1"));
  });

  it("names a second month at once", async () => {
    await look(0, bare("S3/1"), july("S1/1", "S2/1"));
    const june = { ...seeded, secuencia: 4, huella: "4".padStart(64, "0"), fecha: "2026-06-30" };
    const { registroId } = await insertPendingAlta(suite.db, { ...june, entorno: "production" });
    await suite.db.insert(verifactuSubmissions).values({ registroId });
    await file(later(0.1));
    await look(0.1, bare(), { ...july("S4/1"), month: "2026-06" }, july("S1/1", "S2/1"));
  });

  it("comes at the first check a day after one was handled", async () => {
    await look(0, bare("S2/1", "S3/1"), july("S1/1"));
    await handle(later(0.1));
    await look(24, bare("S3/1"));
    await look(24.1, bare("S3/1"), july("S2/1"));
    await look(24.2, bare(), july("S2/1"));
  });
});
