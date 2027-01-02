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
  seeded = await seedPendingEnvios(suite.db, { count: 2, onBills: true });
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

const HOUR = 3_600_000;
const later = (ms: number) => new Date(NOW.getTime() + ms);
const clockAt = (at: () => Date) => ({
  ...seeded.clock,
  now: () => ({ ...seeded.clock.now(), instant: at() }),
});

const run = (client: VerifactuClient, month = "07", at = NOW) =>
  reconcile(
    {
      db: suite.db,
      clock: clockAt(() => at),
      resolveClient: staticResolver(client),
      scope: scope(),
    },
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
const periods = async () =>
  (await alerts()).map(({ params }) =>
    (params.periods as object[]).map((entry) =>
      Object.fromEntries(Object.entries(entry).filter(([name]) => name !== "invoices")),
    ),
  );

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

  it("sets our record aside when AEAT returns its reference on another invoice", async () => {
    const result = await run(answering((record) => record.replace(">S1/1<", ">OTHER/1<")));
    expect(result).toMatchObject({
      notChecked: ["OTHER/1"],
      deferred: [seeded.registroIds[0]],
      noTrace: [],
    });
  });

  it("still checks the month when AEAT gives one record's reference twice", async () => {
    authority.annul(seeded.facturaKeys[1]!);
    const result = await run(
      answering((record) =>
        record.includes(">S1/1<") ? record.replace(tag("RefExterna"), "$&$&") : record,
      ),
    );
    expect(result.drift.map(({ recordId }) => recordId)).toEqual([seeded.registroIds[1]]);
    expect(result.noTrace).toEqual([]);
    expect([result.notChecked, result.deferred]).toEqual([undefined, undefined]);
  });

  it("leaves nothing in the month called missing when it names no invoice", async () => {
    const client = unread("S1/1", ["NumSerieFactura", "RefExterna"], ["S2/1"]);
    const result = await run(client);
    expect(result).toMatchObject({ noTrace: [], notChecked: [], unplaced: 1 });
    expect(result.deferred).toHaveLength(2);
    expect(await states()).toEqual([ACCEPTED, ACCEPTED]);
    expect(await periods()).toEqual([[{ month: "2026-07", left: "unplaced", count: 1 }]]);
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
  const naming = (...numbers: (string | undefined)[]): VerifactuClient => ({
    submit: () => Promise.reject(new Error("a check sends nothing")),
    consultar: async () => ({
      ResultadoConsulta: "ConDatos",
      IndicadorPaginacion: "N",
      registros: [],
      registrosNoLeidos: numbers.map((number) => ({
        motivo: "unreadable",
        ...(number !== undefined && { NumSerieFactura: number }),
      })),
    }),
  });
  const nameless = (count: number) => naming(...Array<undefined>(count).fill(undefined));
  const raised = async () =>
    (
      await suite.db.execute<{ n: number }>(
        sql`select count(distinct detected_at) as n from incidents where code = ${CODE}`,
      )
    ).rows[0]!.n;
  const handle = async (at = NOW) => {
    const [{ id } = { id: "" }] = await alerts();
    await withTransaction(suite.db, async (tx) => {
      await tx
        .insert(persons)
        .values(withFoldedPersonKeys([{ id: "p-1", displayName: "Manager" }]))
        .onConflictDoNothing();
      expect(await markIncidentHandled(tx, { id, personId: "p-1", handledAt: at })).toBe(true);
    });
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

  it("names the first five invoices and says how many more there are", async () => {
    const many = Array.from({ length: 7 }, (_, i) => `X/${i + 1}`);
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
    expect(await periods()).toEqual([
      [{ month: "2026-07", numbers: "X/1, X/2, X/3, X/4, X/5 +2" }],
    ]);
  });

  it("adds a second month to the first, and keeps the one still not checked", async () => {
    await run(naming("S1/3"), "08");
    await run(unread("S1/1"));
    const AUGUST = { month: "2026-08", numbers: "S1/3" };
    expect(await periods()).toEqual([[JULY, AUGUST]]);
    await run(authority.client());
    expect(await periods()).toEqual([[AUGUST]]);
  });

  it("never comes back for what was handled, over days of checks and a restart", async () => {
    const client = naming("S1/1", "X/9", undefined, undefined, undefined);
    let at = NOW;
    const restarted = () =>
      createReconciliationSweep({
        db: suite.db,
        clock: clockAt(() => at),
        retryMs: 300_000,
        scope: scope(),
        resolveClient: staticResolver(client),
      });
    let sweep = restarted();
    await sweep(at);
    expect(await periods()).toEqual([
      [
        { month: "2026-07", numbers: "S1/1, X/9" },
        { month: "2026-07", left: "unplaced", count: 3 },
      ],
    ]);
    await handle();
    for (let hour = 1; hour <= 60; hour += 1) {
      at = later(hour * HOUR);
      if (hour === 30) sweep = restarted();
      expect((await sweep(at)).periods).toHaveLength(1);
      expect(await alerts()).toEqual([]);
    }
  });

  it("raises what is new a day after it was handled, in one alert, not at each new record", async () => {
    await run(unread("S1/1"));
    await handle();
    const found = ["S1/1"];
    for (const [i, number] of ["N/1", "N/2", "N/3", "N/4", "N/5"].entries()) {
      found.push(number);
      await run(naming(...found), "07", later(600_000 + i * HOUR));
      expect(await alerts()).toEqual([]);
    }
    await run(naming(...found), "07", later(24 * HOUR - 1));
    expect(await alerts()).toEqual([]);
    await run(naming(...found), "07", later(24 * HOUR));
    expect(await periods()).toEqual([[{ month: "2026-07", numbers: "N/1, N/2, N/3, N/4, N/5" }]]);
    expect(await raised()).toBe(2);
    await handle(later(25 * HOUR));
    await run(naming(...found, "N/6"), "07", later(48 * HOUR));
    expect(await alerts()).toEqual([]);
    await run(naming(...found, "N/6"), "07", later(49 * HOUR));
    expect(await periods()).toEqual([[{ month: "2026-07", numbers: "N/6" }]]);
  });

  it("waits a day from the last time it was raised, though a check in full closed that one", async () => {
    await run(naming("N/1"));
    await handle();
    await run(naming("N/1", "N/2"), "07", later(25 * HOUR));
    expect(await periods()).toEqual([[{ month: "2026-07", numbers: "N/2" }]]);
    await run(authority.client(), "07", later(26 * HOUR));
    await run(naming("N/1", "N/3"), "07", later(26 * HOUR + 600_000));
    await run(naming("N/1", "N/3"), "07", later(49 * HOUR - 1));
    expect(await alerts()).toEqual([]);
    await run(naming("N/1", "N/3"), "07", later(49 * HOUR));
    expect(await periods()).toEqual([[{ month: "2026-07", numbers: "N/3" }]]);
  });

  it("raises again at once while no person has handled one", async () => {
    await run(naming("N/1"));
    await run(authority.client(), "07", later(HOUR));
    expect(await alerts()).toEqual([]);
    await run(naming("N/2"), "07", later(HOUR + 600_000));
    expect(await periods()).toEqual([[{ month: "2026-07", numbers: "N/2" }]]);
  });

  it("raises what is new, and still waits a day after it, once the clock moves back 400 days", async () => {
    const back = (ms: number) => later(ms - 400 * 24 * HOUR);
    await run(naming("N/1"));
    await handle();
    await run(naming("N/1", "N/2"), "07", back(0));
    expect(await periods()).toEqual([[{ month: "2026-07", numbers: "N/2" }]]);
    await run(authority.client(), "07", back(HOUR));
    await run(naming("N/1", "N/3"), "07", back(2 * HOUR));
    expect(await alerts()).toEqual([]);
    await run(naming("N/1", "N/3"), "07", back(24 * HOUR));
    expect(await periods()).toEqual([[{ month: "2026-07", numbers: "N/3" }]]);
  });

  it("counts only the records that name no invoice beyond those already handled", async () => {
    await run(nameless(3));
    await handle();
    await run(nameless(3), "07", later(24 * HOUR));
    expect(await alerts()).toEqual([]);
    await run(nameless(4), "07", later(24 * HOUR));
    expect(await periods()).toEqual([[{ month: "2026-07", left: "unplaced", count: 1 }]]);
    await handle(later(25 * HOUR));
    await run(nameless(4), "07", later(72 * HOUR));
    expect(await alerts()).toEqual([]);
    await run(nameless(2), "08", later(72 * HOUR));
    expect(await periods()).toEqual([[{ month: "2026-08", left: "unplaced", count: 2 }]]);
  });

  it("changes the open alert at once and keeps the time it was raised", async () => {
    await run(naming("X/1"));
    await run(naming("X/1", "X/2"), "07", later(300_000));
    await run(nameless(1), "08", later(600_000));
    expect(await periods()).toEqual([
      [
        { month: "2026-07", numbers: "X/1, X/2" },
        { month: "2026-08", left: "unplaced", count: 1 },
      ],
    ]);
    expect((await alerts()).map(({ detectedAt }) => detectedAt)).toEqual([NOW]);
  });

  it("raises a new alert, for that month alone, when a month is found after one was handled", async () => {
    await run(unread("S1/1"));
    const [first] = await alerts();
    await handle();
    await run(naming("S1/3"), "08", later(24 * HOUR));
    const [second, ...others] = await alerts();
    expect(others).toEqual([]);
    expect(second!.id).not.toBe(first!.id);
    expect(await periods()).toEqual([[{ month: "2026-08", numbers: "S1/3" }]]);
  });

  it("lists the invoices in number order", async () => {
    await run(naming("A/10", "A/2", "A/1"));
    expect(await periods()).toEqual([[{ month: "2026-07", numbers: "A/1, A/2, A/10" }]]);
  });

  it("keeps the alert when AEAT lists the same invoices in another order", async () => {
    await run(naming("A/1", "A/01", "A/001"));
    const [first] = await alerts();
    await run(naming("A/001", "A/01", "A/1"));
    expect((await alerts()).map(({ id }) => id)).toEqual([first!.id]);
  });

  it("names only the new invoice when one it did not name was handled", async () => {
    const first = ["X/1", "X/2", "X/3", "X/4", "X/5", "X/6"];
    await run(naming(...first));
    await handle();
    await run(naming(...first), "07", later(24 * HOUR));
    expect(await alerts()).toEqual([]);
    await run(naming(...first, "X/7"), "07", later(24 * HOUR));
    expect(await periods()).toEqual([[{ month: "2026-07", numbers: "X/7" }]]);
  });
});
