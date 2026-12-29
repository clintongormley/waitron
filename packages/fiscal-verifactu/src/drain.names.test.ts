import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { createFakeAeat } from "@waitron/verifactu/testing";
import {
  createClient,
  type Cabecera,
  type EnvioRegistro,
  type RegistroAlta,
  type VerifactuClient,
} from "@waitron/verifactu";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import {
  appendPendingAlta,
  seedPendingEnvios,
  seedPinnedChain,
  type SeededDrain,
} from "../test/drain-fixtures.js";
import { staticResolver, steadyClock } from "../test/write-path-fixtures.js";
import { DEFAULT_SKIP_RETRY_MS, drain, type DrainDeps } from "./drain.js";
import { reconcile } from "./reconcile.js";

/**
 * A rename of the taxpayer leaves records carrying the old name and records carrying the new one
 * in the outbox together. The envío's `Cabecera` carries the name saved now, and each record keeps
 * the name it was issued with.
 */
const suite = useVenueDb({ migrations: TEST_MIGRATIONS });
const NOW = new Date("2026-07-21T00:01:00Z");
const OLD = "Waitron SL";
const NEW = "Waitron Restauración SL";
const HEADING_REFUSED = `<env:Envelope xmlns:env="http://schemas.xmlsoap.org/soap/envelope/"><env:Body><env:Fault><faultcode>env:Client</faultcode><faultstring>Codigo[4104].El NIF del titular en la cabecera no está identificado.</faultstring></env:Fault></env:Body></env:Envelope>`;

interface Sent {
  cabecera: string;
  records: { name: string; ref: string }[];
}

function recording(client: VerifactuClient, sent: Sent[]): VerifactuClient {
  return {
    ...client,
    submit: (cabecera: Cabecera, registros: EnvioRegistro[]) => {
      sent.push({
        cabecera: cabecera.ObligadoEmision.NombreRazon,
        // Every record these cases seed is an alta.
        records: registros.map((registro) => {
          const record = (registro as { RegistroAlta: RegistroAlta }).RegistroAlta;
          return { name: record.NombreRazonEmisor, ref: record.RefExterna ?? "" };
        }),
      });
      return client.submit(cabecera, registros);
    },
  };
}

async function saveLegalName(name: string): Promise<void> {
  await suite.db.execute(sql`update taxpayer set legal_name = ${name} where id = 1`);
}

/** One chain whose records carry `names` in order, all due. */
async function seedNamed(names: string[]): Promise<{ seeded: SeededDrain; ids: string[] }> {
  const seeded = await seedPendingEnvios(suite.db, { count: 1 });
  expect(names[0]).toBe(OLD);
  const ids = [seeded.registroIds[0]!];
  for (const [index, name] of names.slice(1).entries()) {
    const { registroId } = await appendPendingAlta(suite.db, seeded, index + 2, {
      nombreRazonEmisor: name,
    });
    ids.push(registroId);
  }
  return { seeded, ids };
}

function depsFor(sent: Sent[], maxRegistrosPorEnvio?: number): DrainDeps {
  const aeat = createFakeAeat({ serverNow: new Date("2026-07-21T00:00:00Z") });
  return {
    db: suite.db,
    resolveClient: staticResolver(recording(aeat.client(), sent)),
    skipRetryMs: DEFAULT_SKIP_RETRY_MS,
    environment: "production",
    ...(maxRegistrosPorEnvio === undefined ? {} : { maxRegistrosPorEnvio }),
  };
}

async function estados(ids: string[]): Promise<string[]> {
  const out: string[] = [];
  for (const id of ids) {
    const { rows } = await suite.db.execute<{ estado: string }>(sql`
      select estado from verifactu_submissions where registro_id = ${id}
    `);
    out.push(rows[0]!.estado);
  }
  return out;
}

async function incidentCodes(): Promise<string[]> {
  const { rows } = await suite.db.execute<{ code: string }>(sql`select code from incidents`);
  return rows.map((row) => row.code);
}

/** Pinned `verifactu_identities` ids, so a case chooses which chain `order by sif_id` reads first. */
const sortsFirst = (tag: string): string => `00000000-0000-4000-8000-${tag.padStart(12, "0")}`;
const sortsLast = (tag: string): string => `ffffffff-ffff-4fff-8fff-${tag.padStart(12, "0")}`;

/** A generation instant on the seeded day, before the fake AEAT's `serverNow`. */
const generatedAt = (minute: number): string =>
  `2026-07-20T18:${String(minute).padStart(2, "0")}:00.000Z`;

async function closeGateUntil(at: Date): Promise<void> {
  await suite.db.execute(sql`
    insert into verifactu_sending_state (id, proximo_envio_en, tiempo_espera_seg)
    values (1, ${at.toISOString()}, 300)
  `);
}

describe("drain — the name in an envío's heading", () => {
  it("files the receipts issued under a wrong name, and the next ones, once the name is put right", async () => {
    const wrong = "Casa Marta";
    const right = "García Pérez Marta";
    const seeded = await seedPendingEnvios(suite.db, { count: 0 });
    const ids: string[] = [];
    const issue = async (name: string) => {
      await saveLegalName(name);
      for (let receipt = 0; receipt < 3; receipt += 1) {
        const { registroId } = await appendPendingAlta(suite.db, seeded, ids.length + 1, {
          nombreRazonEmisor: name,
        });
        ids.push(registroId);
      }
    };
    const sent: Sent[] = [];
    const accepting = createFakeAeat({ serverNow: new Date("2026-07-21T00:00:00Z") }).client();
    const refusing = createClient({
      endpoint: "https://aeat.test/",
      fetch: async () => new Response(HEADING_REFUSED, { status: 500 }),
    });
    const deps: DrainDeps = {
      ...depsFor(sent),
      resolveClient: staticResolver({
        ...accepting,
        submit: (cabecera, registros) =>
          (cabecera.ObligadoEmision.NombreRazon === right ? accepting : refusing).submit(
            cabecera,
            registros,
          ),
      }),
    };
    const drainEveryFiveMinutes = async (fromMinute: number, toMinute: number) => {
      for (let minute = fromMinute; minute <= toMinute; minute += 5)
        await drain(deps, new Date(NOW.getTime() + minute * 60_000));
    };

    await issue(wrong);
    await drainEveryFiveMinutes(0, 360);
    expect(await estados(ids)).toEqual(Array.from({ length: 3 }, () => "pendiente"));

    await issue(right);
    await drainEveryFiveMinutes(360, 420);
    expect(await estados(ids)).toEqual(Array.from({ length: 6 }, () => "aceptado"));
  });

  it("a receipt waiting since before a change of name is sent under the name saved now", async () => {
    const { ids } = await seedNamed([OLD]);
    const stored = async () =>
      (await suite.db.execute(sql`select * from verifactu_records order by secuencia`)).rows;
    const before = await stored();
    await saveLegalName(NEW);
    const sent: Sent[] = [];

    await drain(depsFor(sent), NOW);

    expect(sent).toEqual([{ cabecera: NEW, records: [{ name: OLD, ref: ids[0] }] }]);
    expect(await estados(ids)).toEqual(["aceptado"]);
    expect(before).toMatchObject([{ nombre_razon_emisor: OLD, huella: "1".padStart(64, "0") }]);
    expect(await stored()).toEqual(before);
  });

  it("sends a chain's old-name and new-name records together, in chain order", async () => {
    const seeded = await seedPendingEnvios(suite.db, { count: 0 });
    // The clock went back between the second record and the third.
    const rows = [
      { nombreRazonEmisor: OLD, generadoEn: generatedAt(5) },
      { nombreRazonEmisor: OLD, generadoEn: generatedAt(6) },
      { nombreRazonEmisor: NEW, generadoEn: generatedAt(0) },
      { nombreRazonEmisor: NEW, generadoEn: generatedAt(1) },
    ];
    const chain = await seedPinnedChain(suite.db, seeded, {
      sifId: sortsFirst("a1"),
      firstSecuencia: 100,
      rows,
    });
    await saveLegalName(NEW);
    const sent: Sent[] = [];

    await drain(depsFor(sent), NOW);

    expect(sent).toEqual([
      {
        cabecera: NEW,
        records: chain.registroIds.map((ref, index) => ({
          name: rows[index]!.nombreRazonEmisor,
          ref,
        })),
      },
    ]);
    expect(await estados(chain.registroIds)).toEqual(rows.map(() => "aceptado"));
    expect(await incidentCodes()).toEqual([]);
  });

  it("asks AEAT about a duplicate, and checks a month, under the saved name", async () => {
    const seeded = await seedPendingEnvios(suite.db, { count: 1 });
    const aeat = createFakeAeat({ serverNow: new Date("2026-07-21T00:00:00Z") });
    const client = aeat.client();
    const asked: (string | undefined)[] = [];
    const resolveClient = staticResolver({
      ...client,
      consultar: (cabecera, filtro) => {
        asked.push(cabecera.ObligadoEmision?.NombreRazon);
        return client.consultar(cabecera, filtro);
      },
    });
    const deps: DrainDeps = { ...depsFor([]), resolveClient };
    await drain(deps, NOW);
    await suite.db.execute(sql`update verifactu_submissions set estado = 'pendiente'`);
    await saveLegalName(NEW);

    await drain(deps, new Date(NOW.getTime() + 10 * 60_000));
    expect(asked).toEqual([NEW]);
    expect(await estados(seeded.registroIds)).toEqual(["aceptado"]);

    await reconcile(
      { db: suite.db, resolveClient, clock: steadyClock },
      { year: "2026", month: "07" },
    );
    expect(asked).toEqual([NEW, NEW]);
  });

  it("sends a full envío under the name saved now before the wait has passed", async () => {
    const gate = new Date("2026-07-21T00:05:00Z");
    await closeGateUntil(gate);
    const { ids } = await seedNamed([OLD, OLD, OLD, NEW]);
    await saveLegalName(NEW);
    const sent: Sent[] = [];

    const result = await drain(depsFor(sent, 3), NOW);

    expect(sent.map((envio) => envio.records.map((record) => record.ref))).toEqual([
      ids.slice(0, 3),
    ]);
    expect(sent[0]!.cabecera).toBe(NEW);
    expect(await estados(ids)).toEqual(["aceptado", "aceptado", "aceptado", "pendiente"]);
    expect(result.nextDueAt).not.toBeNull();
  });

  it("sends no short envío after a full one while due records wait behind an earlier one's retry", async () => {
    const { seeded, ids } = await seedNamed([OLD, OLD, OLD, OLD]);
    const behindARetry = await seedPinnedChain(suite.db, seeded, {
      sifId: sortsLast("d1"),
      firstSecuencia: 200,
      rows: [0, 1, 2].map((minute) => ({
        nombreRazonEmisor: OLD,
        generadoEn: generatedAt(minute),
      })),
    });
    await suite.db.execute(sql`update verifactu_submissions
      set proximo_intento_en = '2026-07-21T01:00:00.000Z'
      where registro_id = ${behindARetry.registroIds[0]!}`);

    const result = await drain(depsFor([], 3), NOW);

    expect(await estados(ids)).toEqual(["aceptado", "aceptado", "aceptado", "pendiente"]);
    // The fake AEAT's first wait is 60 s.
    expect(result.nextDueAt).toEqual(new Date(NOW.getTime() + 60_000));
  });

  it("before the wait, looks past a chain the environment guard refused", async () => {
    const gate = new Date("2026-07-21T00:05:00Z");
    await closeGateUntil(gate);
    const seeded = await seedPendingEnvios(suite.db, { count: 0 });
    const refused = await seedPinnedChain(suite.db, seeded, {
      sifId: sortsFirst("c1"),
      firstSecuencia: 100,
      entorno: "preproduction",
      rows: [
        { nombreRazonEmisor: OLD, generadoEn: generatedAt(0) },
        { nombreRazonEmisor: OLD, generadoEn: generatedAt(1) },
      ],
    });
    const renamed = await seedPinnedChain(suite.db, seeded, {
      sifId: sortsLast("c1"),
      firstSecuencia: 200,
      rows: [
        { nombreRazonEmisor: NEW, generadoEn: generatedAt(10) },
        { nombreRazonEmisor: NEW, generadoEn: generatedAt(11) },
      ],
    });
    await saveLegalName(NEW);
    const sent: Sent[] = [];

    const result = await drain(depsFor(sent, 2), NOW);

    expect(sent).toEqual([
      { cabecera: NEW, records: renamed.registroIds.map((ref) => ({ name: NEW, ref })) },
    ]);
    expect(result.batchesSent).toBe(1);
    expect(await estados(refused.registroIds)).toEqual(["pendiente", "pendiente"]);
    expect(await incidentCodes()).toEqual(["fiscal.environment_mismatch"]);
  });
});
