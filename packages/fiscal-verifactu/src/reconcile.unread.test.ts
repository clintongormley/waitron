import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { listOpenIncidents, markIncidentHandled } from "@waitron/core";
import { persons, withFoldedPersonKeys, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { createClient, type VerifactuClient } from "@waitron/verifactu";
import { createFakeAeat } from "@waitron/verifactu/testing";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { seedPendingEnvios } from "../test/drain-fixtures.js";
import { staticResolver } from "../test/write-path-fixtures.js";
import { drain } from "./drain.js";
import { reconcile } from "./reconcile.js";
import { createReconciliationSweep } from "./reconcile-sweep.js";

const suite = useVenueDb({ migrations: TEST_MIGRATIONS });
const NOW = new Date("2026-07-21T00:01:00Z");
const CODE = "fiscal.reconcile_not_checked";
const RECORD = /<(\S*:RegistroRespuestaConsulta\w*)>.*?<\/\1>/gs;
const tag = (name: string) => new RegExp(`<([^<>/]*:)?${name}>[^<]*</[^<>]*>`);

let seeded: Awaited<ReturnType<typeof seedPendingEnvios>>;
let authority: ReturnType<typeof createFakeAeat>;

beforeEach(async () => {
  seeded = await seedPendingEnvios(suite.db, { count: 2 });
  authority = createFakeAeat({ serverNow: NOW });
  await drain(
    {
      db: suite.db,
      resolveClient: staticResolver(authority.client()),
      environment: "production",
      skipRetryMs: 300_000,
    },
    NOW,
  );
});

/** AEAT's own reply, its records changed by `edit`, read by the real library. */
function answering(edit: (record: string) => string): VerifactuClient {
  return createClient({
    endpoint: "https://aeat.test/",
    fetch: async (input, init) => {
      const response = await authority.fetch(input, init);
      return new Response((await response.text()).replace(RECORD, edit), response);
    },
  });
}

/** `invoice`'s record with a state the library cannot read, and without `missing`; no other record
 * of `gone`. */
const unread = (invoice: string, missing: string[] = [], gone: string[] = []) =>
  answering((record) => {
    if (gone.some((number) => record.includes(`>${number}<`))) return "";
    if (!record.includes(`>${invoice}<`)) return record;
    return missing.reduce(
      (text, name) => text.replace(tag(name), ""),
      record.replace(/>Correct[ao]</, ">Raro<"),
    );
  });

const scope = () => ({
  nodeId: seeded.nodeId,
  historyNodeIds: [seeded.nodeId],
  taxpayerId: seeded.nif,
  environment: "production" as const,
});

const run = (client: VerifactuClient, month = "07") =>
  reconcile(
    { db: suite.db, clock: seeded.clock, resolveClient: staticResolver(client), scope: scope() },
    { year: "2026", month },
  );

const states = async () =>
  (
    await suite.db.execute<{ estado: string; resent: string | null }>(sql`
      select estado, reconciled_resubmit_at as resent from verifactu_submissions order by rowid
    `)
  ).rows;

const alerts = async () =>
  (await withTransaction(suite.db, listOpenIncidents)).filter(({ code }) => code === CODE);
const periods = async () => (await alerts()).map(({ params }) => params.periods);

const ACCEPTED = { estado: "aceptado", resent: null };
const JULY = { month: "2026-07", numbers: "S1/1" };

describe("a record AEAT returned that could not be read", () => {
  it.each([
    ["its number and our reference", []],
    ["its number alone", ["RefExterna"]],
    ["our reference alone", ["NumSerieFactura"]],
  ])("is not missing when it names %s, and is not sent again", async (_, missing) => {
    const result = await run(unread("S1/1", missing));
    expect(result).toMatchObject({ noTrace: [], deferred: [seeded.registroIds[0]] });
    expect(result.notChecked).toEqual(["S1/1"]);
    expect(await states()).toEqual([ACCEPTED, ACCEPTED]);
    expect(await periods()).toEqual([[JULY]]);
  });

  it("still compares the month's other records", async () => {
    authority.annul(seeded.facturaKeys[1]!);
    const result = await run(unread("S1/1"));
    expect(result).toMatchObject({ notChecked: ["S1/1"], noTrace: [] });
    expect(result.drift.map(({ recordId }) => recordId)).toEqual([seeded.registroIds[1]]);
  });

  it("leaves nothing in the month called missing when it names no invoice", async () => {
    const client = unread("S1/1", ["NumSerieFactura", "RefExterna"], ["S2/1"]);
    const result = await run(client);
    expect(result).toMatchObject({ noTrace: [], notChecked: [], unplaced: 1 });
    expect(result.deferred).toHaveLength(2);
    expect(await states()).toEqual([ACCEPTED, ACCEPTED]);
    expect(await periods()).toEqual([[{ month: "2026-07", unplaced: true, count: 1 }]]);
    const sweep = createReconciliationSweep({
      db: suite.db,
      clock: seeded.clock,
      resolveClient: staticResolver(client),
      retryMs: 300_000,
      scope: scope(),
    });
    expect((await sweep(NOW)).periods).toMatchObject([{ month: "07", outcome: "unknown" }]);
  });

  it("would be queued to be sent again if the list of unread records were ignored", async () => {
    const client = unread("S1/1");
    const ignoring: VerifactuClient = {
      submit: client.submit,
      consultar: async (...args) => ({
        ...(await client.consultar(...args)),
        registrosNoLeidos: [],
      }),
    };
    const result = await run(ignoring);
    expect(result.noTrace.map(({ recordId }) => recordId)).toEqual([seeded.registroIds[0]]);
    expect(await states()).toEqual([{ estado: "pendiente", resent: expect.any(String) }, ACCEPTED]);
  });

  it("still leaves a really missing invoice to be sent again in a month read in full", async () => {
    const result = await run(answering((record) => (record.includes(">S1/1<") ? "" : record)));
    expect(result.noTrace).toHaveLength(1);
    expect(await alerts()).toEqual([]);
  });
});

describe("the alert for a month not fully checked", () => {
  const august: VerifactuClient = {
    submit: () => Promise.reject(new Error("a check sends nothing")),
    consultar: async () => ({
      ResultadoConsulta: "ConDatos",
      IndicadorPaginacion: "N",
      registros: [],
      registrosNoLeidos: [{ motivo: "unreadable", NumSerieFactura: "S1/3" }],
    }),
  };

  it("stays one alert while nothing changes, and goes when the month is checked in full", async () => {
    await run(unread("S1/1"));
    const [first] = await alerts();
    await run(unread("S1/1"));
    expect((await alerts()).map(({ id }) => id)).toEqual([first!.id]);
    await run(authority.client());
    expect(await alerts()).toEqual([]);
  });

  it("covers a record read but not placed, once for each invoice", async () => {
    await run(
      answering((record) =>
        record.includes(">S1/1<") ? record.replaceAll("-07-2026<", "-09-2026<").repeat(2) : record,
      ),
    );
    expect(await periods()).toEqual([[JULY]]);
  });

  it("names at most 20 invoices and says how many more there are", async () => {
    const many = Array.from({ length: 22 }, (_, i) => `X/${10 + i}`);
    await run(
      answering((record) =>
        record.includes(">S1/1<")
          ? many
              .map((number) =>
                record.replaceAll(">S1/1<", `>${number}<`).replace(/>Correct[ao]</, ">Raro<"),
              )
              .join("")
          : record,
      ),
    );
    const numbers = `${many.slice(0, 20).join(", ")} +2`;
    expect(await periods()).toEqual([[{ month: "2026-07", numbers }]]);
  });

  it("adds a second month to the first, and keeps the one still not checked", async () => {
    await run(august, "08");
    await run(unread("S1/1"));
    const AUGUST = { month: "2026-08", numbers: "S1/3" };
    expect(await periods()).toEqual([[JULY, AUGUST]]);
    await run(authority.client());
    expect(await periods()).toEqual([[AUGUST]]);
  });

  it("does not come back for the same invoices once a person marked it handled", async () => {
    await run(unread("S1/1"));
    const [{ id } = { id: "" }] = await alerts();
    await withTransaction(suite.db, async (tx) => {
      await tx
        .insert(persons)
        .values(withFoldedPersonKeys([{ id: "p-1", displayName: "Manager" }]));
      await markIncidentHandled(tx, { id, personId: "p-1", handledAt: NOW });
    });
    await run(unread("S1/1"));
    expect(await alerts()).toEqual([]);
    await run(unread("S2/1"));
    expect(await periods()).toEqual([[{ month: "2026-07", numbers: "S2/1" }]]);
  });
});
