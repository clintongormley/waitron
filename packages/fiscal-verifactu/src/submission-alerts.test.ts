import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { newId, withTransaction, type Database } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { seedTaxpayerWithSif } from "../test/fixtures.js";
import { openAcceptedWithErrorsCase } from "./filing-cases.js";
import { nodeId } from "@waitron/shared";
import {
  needsAttention,
  fiscalSubmissionDelayedSource,
  fiscalSubmissionSource,
} from "./submission-alerts.js";

const suite = useVenueDb({ migrations: TEST_MIGRATIONS });

const NOW = new Date("2026-09-15T12:00:00Z");
const hoursAgo = (h: number): Date => new Date(NOW.getTime() - h * 3_600_000);

interface Identity {
  deviceId: string;
  nodeId: string;
  sifId: string;
  nif: string;
}

// Each test mints its own node/SIF identity; the suite empties every data table after each test,
// so one test's rows never reach another's read.
async function seedIdentity(db: Database): Promise<Identity> {
  const { deviceId, nodeId } = await seedTaxpayerWithSif(db);
  const { rows } = await db.execute<{ id: string; nif: string }>(sql`
    select id, nif from verifactu_identities where node_id = ${nodeId}
  `);
  return { deviceId, nodeId, sifId: rows[0]!.id, nif: rows[0]!.nif };
}

// Distinct per row: `secuencia`, `num_serie_factura` and the sale's `invoice_number` are all unique
// per identity, so one monotonic counter keeps every seeded registro/envío collision-free.
let seq = 0;

/** One `verifactu_records` row generated at `genTime`, returning its id. Minimal columns,
 * mirroring `seedSoldRegistro`. */
async function seedRegistro(db: Database, id: Identity, genTime: Date): Promise<string> {
  seq += 1;
  const s = seq;
  // `id` is stated because it is a `$defaultFn` column only the insert builder fills.
  const series = await db.execute<{ id: string }>(sql`
    insert into invoice_series (id, node_id, code)
    values (${newId()}, ${id.nodeId}, ${"W" + String(s)})
    returning id
  `);
  const sale = await db.execute<{ id: string }>(sql`
    insert into sales (id, source, device_id, node_id, series_id, invoice_number, issued_at, issued_offset_minutes, total, vat_breakdown, locale, invoice_locales, fiscal_backend, fiscal_state) values (${newId()}, 'device', ${id.deviceId}, ${id.nodeId}, ${series.rows[0]!.id}, ${s},
      '2026-07-20T19:20:30+01:00', 60, 0, '[]',
      'es', '["es"]', 'verifactu', 'recorded'
    ) returning id
  `);
  const huella = String(s).padStart(64, "0");
  const registro = await db.execute<{ id: string }>(sql`
    insert into verifactu_records (
      id, source, device_id, node_id, sif_id, sale_id, secuencia, tipo_registro,
      id_emisor_factura, num_serie_factura, fecha_expedicion_factura, nombre_razon_emisor,
      primer_registro, sistema_informatico,
      fecha_hora_huso_gen_registro, offset_minutos, tipo_huella, huella, creado_en
    ) values (${newId()}, 'device', ${id.deviceId}, ${id.nodeId}, ${id.sifId}, ${sale.rows[0]!.id}, ${s}, 'alta',
      ${id.nif}, ${"W" + String(s) + "/1"}, '2026-07-20', 'Waitron SL',
      true, '{}',
      ${genTime.toISOString()}, 60, '01', ${huella}, ${genTime.toISOString()}
    ) returning id
  `);
  return registro.rows[0]!.id;
}

/** One `verifactu_records` row generated at `genTime`, plus its 1:1 `verifactu_submissions` sidecar in
 * `estado` — the two rows the source joins. */
async function seedWaiting(
  db: Database,
  id: Identity,
  genTime: Date,
  estado: string,
): Promise<string> {
  const registroId = await seedRegistro(db, id, genTime);
  // `proximo_intento_en` is another `$defaultFn` column; nothing under test reads it.
  await db.execute(sql`
    insert into verifactu_submissions (registro_id, estado, proximo_intento_en)
    values (${registroId}, ${estado}, ${genTime.toISOString()})
  `);
  return registroId;
}

describe("fiscalSubmissionSource", () => {
  it("is silent when the oldest waiting record is 3 hours old", async () => {
    const id = await seedIdentity(suite.db);
    await seedWaiting(suite.db, id, hoursAgo(3), "pendiente");
    await withTransaction(suite.db, async (tx) => {
      expect([
        ...(await fiscalSubmissionDelayedSource.read({ tx, now: NOW })),
        ...(await fiscalSubmissionSource.read({ tx, now: NOW })),
      ]).toEqual([]);
    });
  });

  it("warns at 5 hours and errors at 25 hours, with count and hours", async () => {
    const id = await seedIdentity(suite.db);
    await seedWaiting(suite.db, id, hoursAgo(5), "enviando");
    await withTransaction(suite.db, async (tx) => {
      const [a] = await fiscalSubmissionDelayedSource.read({
        tx,
        now: NOW,
      });
      expect(a).toMatchObject({
        code: "fiscal.submission_delayed",
        severity: "warning",
        params: { count: 1, hours: 5 },
        since: hoursAgo(5).toISOString(),
      });
    });

    await seedWaiting(suite.db, id, hoursAgo(25), "pendiente");
    await withTransaction(suite.db, async (tx) => {
      const [a] = await fiscalSubmissionDelayedSource.read({
        tx,
        now: NOW,
      });
      expect(a).toMatchObject({
        code: "fiscal.submission_delayed",
        severity: "error",
        params: { count: 2, hours: 25 },
        since: hoursAgo(25).toISOString(),
      });
    });
  });

  it("errors on a detenido record", async () => {
    const id = await seedIdentity(suite.db);
    await seedWaiting(suite.db, id, hoursAgo(1), "detenido");
    await withTransaction(suite.db, async (tx) => {
      const alerts = await fiscalSubmissionSource.read({
        tx,
        now: NOW,
      });
      const stopped = alerts.find((a) => a.code === "fiscal.submission_stopped");
      expect(stopped).toMatchObject({
        severity: "error",
        params: { count: 1 },
        since: hoursAgo(1).toISOString(),
      });
    });
  });

  it("does not count a stopped record as waiting", async () => {
    const id = await seedIdentity(suite.db);
    await seedWaiting(suite.db, id, hoursAgo(25), "detenido");
    await withTransaction(suite.db, async (tx) => {
      expect(await fiscalSubmissionDelayedSource.read({ tx, now: NOW })).toEqual([]);
    });
  });

  it("points a stopped submission at the Fiscal filing screen", async () => {
    const id = await seedIdentity(suite.db);
    await seedWaiting(suite.db, id, hoursAgo(1), "detenido");
    await withTransaction(suite.db, async (tx) => {
      const alerts = await fiscalSubmissionSource.read({ tx, now: NOW });
      const stopped = alerts.find((a) => a.code === "fiscal.submission_stopped");
      expect(stopped?.screen).toBe("fiscal-filing");
    });
  });

  // Exactly at each threshold, because the source compares with `>=`: a mutation to `>` would still
  // pass the 3h/5h/25h cases but must fail here — 4h is the warning boundary, 24h the error boundary.
  it("treats exactly 4 hours as a warning and exactly 24 hours as an error", async () => {
    const warn = await seedIdentity(suite.db);
    await seedWaiting(suite.db, warn, hoursAgo(4), "pendiente");
    await withTransaction(suite.db, async (tx) => {
      const [a] = await fiscalSubmissionDelayedSource.read({
        tx,
        now: NOW,
      });
      expect(a).toMatchObject({
        code: "fiscal.submission_delayed",
        severity: "warning",
        params: { count: 1, hours: 4 },
      });
    });

    // A second, older record: the oldest is now exactly 24 hours, so the alert becomes an error.
    await seedWaiting(suite.db, warn, hoursAgo(24), "pendiente");
    await withTransaction(suite.db, async (tx) => {
      const [a] = await fiscalSubmissionDelayedSource.read({
        tx,
        now: NOW,
      });
      expect(a).toMatchObject({
        code: "fiscal.submission_delayed",
        severity: "error",
        params: { count: 2, hours: 24 },
      });
    });
  });
});

it("warns managers for stopped filing but not delays or accepted records with errors", async () => {
  const id = await seedIdentity(suite.db);
  const warning = () => withTransaction(suite.db, (tx) => needsAttention(tx, nodeId(id.nodeId)));
  await seedWaiting(suite.db, id, hoursAgo(25), "pendiente");
  const registroId = await seedWaiting(suite.db, id, hoursAgo(2), "aceptado_con_errores");
  await withTransaction(suite.db, (tx) =>
    openAcceptedWithErrorsCase(tx, {
      registroId,
      codigo: null,
      mensaje: null,
      csv: null,
      now: NOW,
    }),
  );
  expect(await warning()).toBe(false);
  await seedWaiting(suite.db, id, hoursAgo(1), "detenido");
  expect(await warning()).toBe(true);
});
