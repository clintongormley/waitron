import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { createFakeAeat } from "@waitron/verifactu/testing";
import {
  appendCancellation,
  appendCorrection,
  appendPendingAlta,
  seedPendingEnvios,
} from "../test/drain-fixtures.js";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { staticResolver } from "../test/write-path-fixtures.js";
import { drain } from "./drain.js";

const suite = useVenueDb({ migrations: TEST_MIGRATIONS });
const NOW = Date.parse("2026-07-21T00:01:00Z");
const MINUTE = 60_000;

const pass = (aeat: ReturnType<typeof createFakeAeat>, ms: number, maxRegistrosPorEnvio = 1000) =>
  drain(
    {
      db: suite.db,
      resolveClient: staticResolver(aeat.client()),
      environment: "production",
      skipRetryMs: 5 * MINUTE,
      maxRegistrosPorEnvio,
    },
    new Date(NOW + ms),
  );

const agency = () => createFakeAeat({ serverNow: new Date(NOW), tiempoEsperaInicial: 5 });

/** `count` receipts, all refused with one code in one sending. */
async function refused(count: number) {
  const aeat = agency();
  const seeded = await seedPendingEnvios(suite.db, { count });
  for (const key of seeded.facturaKeys) aeat.reject(key, 1239, "Error en el bloque Destinatario");
  await pass(aeat, 0);
  expect(await estados(0)).toEqual(Array(count).fill("rechazado"));
  return { aeat, seeded };
}

/** The states of the records after position `after`, in chain order. */
async function estados(after: number): Promise<string[]> {
  const { rows } = await suite.db.execute<{ estado: string }>(sql`
    select e.estado from verifactu_submissions e join verifactu_records r on r.id = e.registro_id
    where r.secuencia > ${after} order by r.secuencia
  `);
  return rows.map((row) => row.estado);
}

it("sends 50 good receipts after three refusals with one code", async () => {
  const { aeat, seeded } = await refused(3);
  for (let n = 4; n <= 53; n += 1) await appendPendingAlta(suite.db, seeded, n);

  expect(await pass(aeat, MINUTE)).toMatchObject({ recordsAccepted: 50, recordsHalted: 0 });

  expect(await estados(3)).toEqual(Array(50).fill("aceptado"));
});

it("a cancellation of the third refused invoice is set aside, fills no early sending, and the next sale goes", async () => {
  const { aeat, seeded } = await refused(3);
  await appendCancellation(suite.db, seeded.registroIds[2]!, 4);
  await appendPendingAlta(suite.db, seeded, 5);
  const gate = new Date(NOW + 2 * MINUTE);
  await suite.db.execute(sql`
    update verifactu_sending_state set proximo_envio_en = ${gate.toISOString()}, tiempo_espera_seg = 120
  `);

  expect(await pass(aeat, MINUTE, 2)).toMatchObject({ batchesSent: 0, nextDueAt: gate });
  expect(await estados(3)).toEqual(["pendiente", "pendiente"]);

  expect(await pass(aeat, 2 * MINUTE, 2)).toMatchObject({
    recordsSubmitted: 1,
    recordsAccepted: 1,
  });
  expect(await estados(3)).toEqual(["retenido", "aceptado"]);
});

it("200 refused invoices sent again in one go are all sent at the first pass, with no good sale between", async () => {
  const { seeded } = await refused(200);
  for (const [index, id] of seeded.registroIds.entries()) {
    await appendCorrection(suite.db, id, 201 + index);
  }

  expect(await pass(agency(), MINUTE)).toMatchObject({ batchesSent: 1, recordsSubmitted: 200 });

  expect(await estados(200)).toEqual(Array(200).fill("aceptado"));
});
