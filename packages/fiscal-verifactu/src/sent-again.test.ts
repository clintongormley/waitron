import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { createFakeAeat } from "@waitron/verifactu/testing";
import type { VerifactuClient } from "@waitron/verifactu";
import {
  appendCancellation,
  appendPendingAlta,
  openSendingGate,
  seedPendingEnvios,
} from "../test/drain-fixtures.js";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { staticResolver } from "../test/write-path-fixtures.js";
import { drain, resetInFlightClaims } from "./drain.js";
import { retryWaitingRecords } from "./outbox.js";
import { fiscalSubmissionDelayedSource } from "./submission-alerts.js";

const suite = useVenueDb({ migrations: TEST_MIGRATIONS });
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const at = (ms: number) => new Date(Date.parse("2026-07-21T00:00:10Z") + ms);

async function pass(client: VerifactuClient, ms: number) {
  await openSendingGate(suite.db);
  const resolveClient = staticResolver(client);
  const environment = "production";
  return drain({ db: suite.db, resolveClient, environment, skipRetryMs: 300_000 }, at(ms));
}

/** AEAT stores each record and, for `ids`, answers `code` as if it had not. */
function answering(client: VerifactuClient, ids: string[], code: number): VerifactuClient {
  return {
    consultar: (...args) => client.consultar(...args),
    submit: async (cabecera, registros) => {
      const reply = await client.submit(cabecera, registros);
      const RespuestaLinea = reply.RespuestaLinea.map((line) =>
        ids.includes(line.RefExterna!)
          ? { ...line, EstadoRegistro: "Incorrecto" as const, CodigoErrorRegistro: code }
          : line,
      );
      return { ...reply, RespuestaLinea };
    },
  };
}

/** `count` records due, an AEAT that takes them, and the same AEAT answering `code` for them. */
async function fault(code: number, count = 1) {
  const aeat = createFakeAeat({ serverNow: new Date("2026-07-21T00:00:00Z") });
  const seeded = await seedPendingEnvios(suite.db, { count });
  const well = aeat.client();
  return { aeat, seeded, well, faulty: answering(well, seeded.registroIds, code) };
}

const refuseConnection = () => Promise.reject(new Error("connection reset"));
const unreachable: VerifactuClient = { consultar: refuseConnection, submit: refuseConnection };

async function deliveries() {
  const { rows } = await suite.db.execute<{ delivery: string }>(sql`
    select e.estado || coalesce(' ' || e.codigo_error, '') as delivery
    from verifactu_submissions e join verifactu_records r on r.id = e.registro_id
    order by r.secuencia
  `);
  return rows.map(({ delivery }) => delivery);
}

const casesAndIncidents = () =>
  suite.db.$count(sql`(select 1 from verifactu_submissions where case_opened_at is not null
    union all select 1 from incidents)`);

it.each([1241, 1243, 1256, 1288])(
  "after %i the next sale goes and the same record is sent again a minute later",
  async (code) => {
    const { seeded, well, faulty } = await fault(code);
    expect(await pass(faulty, 0)).toMatchObject({ nextDueAt: at(MINUTE), recordsHalted: 0 });
    await appendPendingAlta(suite.db, seeded, 2);
    expect(await pass(faulty, MINUTE - 1)).toMatchObject({ nextDueAt: at(MINUTE) });
    expect(await deliveries()).toEqual([`pendiente ${code}`, "aceptado"]);
    expect((await pass(well, MINUTE)).recordsSubmitted).toBe(1);
    expect(await deliveries()).toEqual(["aceptado", "aceptado"]);
    expect(await casesAndIncidents()).toBe(0);
  },
);

it("is tried again after 1, 2, 4… minutes, then every hour, or at once with Retry now", async () => {
  const { faulty } = await fault(1243);
  const waits: number[] = [];
  let now = 0;
  for (let sent = 0; sent < 9; sent += 1) {
    const next = (await pass(faulty, now)).nextDueAt!.getTime() - at(0).getTime();
    waits.push((next - now) / MINUTE);
    now = next;
  }
  expect(waits).toEqual([1, 2, 4, 8, 16, 32, 60, 60, 60]);
  await pass(faulty, now);
  await withTransaction(suite.db, (tx) => retryWaitingRecords(tx, at(now + MINUTE)));
  expect((await pass(faulty, now + MINUTE)).recordsSubmitted).toBe(1);
});

it("a record AEAT stored ends accepted, once, also across a restart", async () => {
  const { aeat, well, faulty } = await fault(1243);
  await pass(faulty, 0);
  await resetInFlightClaims(suite.db, at(MINUTE / 2));
  expect((await pass(well, MINUTE / 2)).recordsSubmitted).toBe(0);
  expect((await pass(well, MINUTE)).recordsAccepted).toBe(1);
  expect((await pass(well, 2 * HOUR)).recordsSubmitted).toBe(0);
  expect(await deliveries()).toEqual(["aceptado"]);
  expect(aeat.stored()).toHaveLength(1);
  expect(await casesAndIncidents()).toBe(0);
});

it.each(["the line drops", "the box restarts"])(
  "holds later records again when %s during the next try, so its answer is unknown",
  async (event) => {
    const { seeded, well, faulty } = await fault(1243);
    await pass(faulty, 0);
    if (event === "the line drops") await pass(unreachable, MINUTE);
    else {
      await suite.db.execute(sql`update verifactu_submissions set estado = 'enviando'`);
      await resetInFlightClaims(suite.db, at(2 * MINUTE));
    }
    await appendPendingAlta(suite.db, seeded, 2);
    // Before the record's own next try; after a restart, with the clock then set back.
    expect((await pass(well, MINUTE + 1)).recordsSubmitted).toBe(0);
    expect((await pass(well, 3 * MINUTE)).recordsAccepted).toBe(2);
  },
);

it("lets later sales go when the invoice is voided and the business renamed meanwhile", async () => {
  const { seeded, well, faulty } = await fault(1243);
  await pass(faulty, 0);
  await appendCancellation(suite.db, seeded.registroIds[0]!, 2);
  await appendPendingAlta(suite.db, seeded, 3, { nombreRazonEmisor: "Another Name SL" });
  await pass(faulty, 1);
  expect(await deliveries()).toEqual(["pendiente 1243", "pendiente", "aceptado"]);
  for (const ms of [MINUTE, 2 * MINUTE]) await pass(well, ms);
  expect(await deliveries()).toEqual(["aceptado", "aceptado", "aceptado"]);
});

it.each([
  [1243, "pendiente 1243", "aceptado", 0],
  [1112, "rechazado 1112", "aceptado", 3],
  [1239, "rechazado 1239", "detenido", 3],
])(
  "after three %i answers the records are %s and the next sale %s",
  async (code, was, next, refusals) => {
    const { seeded, well, faulty } = await fault(code, 3);
    await pass(faulty, 0);
    await appendPendingAlta(suite.db, seeded, 4);
    await pass(well, 1);
    expect(await deliveries()).toEqual([was, was, was, next]);
    // A case and an alert for each refusal.
    expect(await casesAndIncidents()).toBe(2 * refusals);
  },
);

it("neither keeps a held chain from its hourly try nor holds it when it is the answer", async () => {
  const { seeded, well } = await fault(1243);
  const append = async (position: number) =>
    (await appendPendingAlta(suite.db, seeded, position)).registroId;
  const faults = [...seeded.registroIds];
  await appendCancellation(suite.db, faults[0]!, 2);
  const refused = [await append(3), await append(4), await append(5)];
  const both = answering(answering(well, faults, 1243), refused, 1239);
  for (const minute of [0, 1, 3, 7, 15, 31]) await pass(both, minute * MINUTE);
  faults.push(await append(6));
  await append(7);
  await pass(both, 32 * MINUTE);
  expect((await deliveries()).slice(5)).toEqual(["detenido", "detenido"]);
  // The waiting record's own try, the held chain's, then the record behind it.
  for (const ms of [0, 1, 2]) await pass(both, 92 * MINUTE + ms);
  expect((await deliveries()).slice(5)).toEqual(["pendiente 1243", "aceptado"]);
});

it("after 4 hours the warning names the code", async () => {
  const { faulty } = await fault(1243);
  const read = async (ms: number) =>
    withTransaction(suite.db, (tx) => fiscalSubmissionDelayedSource.read({ tx, now: at(ms) }));
  await pass(faulty, 0);
  expect(await suite.db.$count(sql`verifactu_submissions where incidencia and csv <> ''`)).toBe(1);
  const params = { count: 1, faulted: true, codigo: "1243" };
  expect(await read(4 * HOUR)).toMatchObject([{ severity: "warning", params }]);
  await pass(unreachable, 4 * HOUR);
  expect((await read(5 * HOUR))[0]!.params).not.toHaveProperty("codigo");
});
