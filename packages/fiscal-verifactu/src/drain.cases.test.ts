import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { withTransaction } from "@waitron/db";
import { seedPerson } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { AppError, nodeId as brandNodeId } from "@waitron/shared";
import { createFakeAeat } from "@waitron/verifactu/testing";
import { createClient } from "@waitron/verifactu";
import type {
  IDFactura,
  RespuestaConsulta,
  RespuestaLinea,
  VerifactuClient,
} from "@waitron/verifactu";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import {
  consultaNames,
  appendCancellation,
  appendCorrection,
  appendPendingAlta,
  collideAtAeat,
  seedIndependentChain,
  seedPendingEnvios,
  seedPinnedChain,
  seedSecondChain,
  type SeededDrain,
} from "../test/drain-fixtures.js";
import { staticResolver } from "../test/write-path-fixtures.js";
import type { DrainClient } from "./aeat-transport.js";
import { markCertificateRefused } from "./certificate-refusal.js";
import { DEFAULT_SKIP_RETRY_MS, backoffMs, drain, type DrainDeps } from "./drain.js";
import { heldRecords, listFilingCases, recordCaseEvent } from "./filing-cases.js";
import { verifactuRecords } from "./schema/verifactu-records.js";
import { fiscalSubmissionSource } from "./submission-alerts.js";
import "./errors.js";

const suite = useVenueDb({ migrations: TEST_MIGRATIONS });

const SERVER_NOW = new Date("2026-07-21T00:00:00Z");
const FIRST = new Date("2026-07-21T00:01:00Z");
// Past the fake's 5-second wait after FIRST.
const SECOND = new Date("2026-07-21T00:01:30Z");
const PERSON = "33333333-3333-4333-8333-333333333333";

const fakeAeat = () => createFakeAeat({ serverNow: SERVER_NOW, tiempoEsperaInicial: 5 });

const deps = (client: VerifactuClient, extra: Partial<DrainDeps> = {}): DrainDeps => ({
  db: suite.db,
  resolveClient: staticResolver(client),
  skipRetryMs: DEFAULT_SKIP_RETRY_MS,
  environment: "production",
  ...extra,
});

/** Wraps a client so a test can read which records each envío carried, in order. */
function recording(client: VerifactuClient): { client: VerifactuClient; sent: string[][] } {
  const sent: string[][] = [];
  return {
    sent,
    client: {
      submit: (cabecera, registros) => {
        sent.push(
          registros.map(
            (r) =>
              ("RegistroAlta" in r ? r.RegistroAlta.RefExterna : r.RegistroAnulacion.RefExterna)!,
          ),
        );
        return client.submit(cabecera, registros);
      },
      consultar: (...args) => client.consultar(...args),
    },
  };
}

/** Wraps a client so each line of AEAT's reply passes through `rewrite` before the drain reads it. */
function rewritingLines(
  client: VerifactuClient,
  rewrite: (linea: RespuestaLinea) => RespuestaLinea,
): VerifactuClient {
  return {
    submit: async (cabecera, registros) => {
      const respuesta = await client.submit(cabecera, registros);
      return { ...respuesta, RespuestaLinea: respuesta.RespuestaLinea.map(rewrite) };
    },
    consultar: (...args) => client.consultar(...args),
  };
}

/** The reply's line for `registroId` carries a reference outside the envío. */
const misnaming = (client: VerifactuClient, registroId: string) =>
  rewritingLines(client, (linea) =>
    linea.RefExterna === registroId ? { ...linea, RefExterna: "not-in-this-batch" } : linea,
  );

/** Every line of the reply arrives without its status. */
const withoutStatus = (client: VerifactuClient) =>
  rewritingLines(client, (linea) => ({ ...linea, EstadoRegistro: undefined }));

interface EnvioState {
  estado: string;
  csv: string | null;
  incidencia: boolean;
  proximo_intento_en: string;
}

async function envioOf(registroId: string): Promise<EnvioState> {
  const { rows } = await suite.db.execute<{
    estado: string;
    csv: string | null;
    incidencia: number;
    proximo_intento_en: string;
  }>(sql`
    select estado, csv, incidencia, proximo_intento_en from verifactu_submissions where registro_id = ${registroId}
  `);
  const row = rows[0]!;
  return { ...row, incidencia: row.incidencia === 1 };
}

async function incidentCodes(): Promise<string[]> {
  const { rows } = await suite.db.execute<{ code: string }>(
    sql`select code from incidents order by code`,
  );
  return rows.map((r) => r.code);
}

const cases = () => withTransaction(suite.db, (tx) => listFilingCases(tx));

/** `fiscal.estado_desconocido`'s params that ./errors.ts says are present only when the reply
 * gave no line that can be trusted to be the record's. */
const POSITIONAL_ONLY_PARAMS = [
  "operacionEnviada",
  "identidadEnviada",
  "lineaRespuesta",
  "lineasEnRespuesta",
] as const;

describe("drain — a lone rejection is kept and does not hold its chain", () => {
  it("applies every line of a reply whose first line is a rejection, and opens a case for the rejected record", async () => {
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 3 });
    aeat.reject(seeded.facturaKeys[0]!, 1100, "Campo obligatorio ausente");
    const [rejected, second, third] = seeded.registroIds;

    const result = await drain(deps(aeat.client()), FIRST);

    const csv = (await envioOf(second!)).csv;
    expect(csv).toEqual(expect.any(String));
    expect(await envioOf(rejected!)).toMatchObject({ estado: "rechazado", csv, incidencia: true });
    expect(await envioOf(second!)).toMatchObject({ estado: "aceptado", csv });
    expect(await envioOf(third!)).toMatchObject({ estado: "aceptado", csv });
    expect(result.recordsAccepted).toBe(2);
    expect(result.recordsHalted).toBe(1);

    const opened = await cases();
    expect(opened).toEqual([
      expect.objectContaining({
        registroId: rejected,
        cause: "fiscal.registro_rechazado",
        evidence: { codigo: 1100, mensaje: "Campo obligatorio ausente", csv },
        openedAt: FIRST,
        estado: "rechazado",
        status: "open",
        events: [],
      }),
    ]);
  });

  it("claims and files a record created after its chain's rejection", async () => {
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 1 });
    aeat.reject(seeded.facturaKeys[0]!, 1100, "Campo obligatorio ausente");
    await drain(deps(aeat.client()), FIRST);
    const successor = await appendPendingAlta(suite.db, seeded, 2);
    const wire = recording(aeat.client());

    const result = await drain(deps(wire.client), SECOND);

    expect(wire.sent).toEqual([[successor.registroId]]);
    expect(await envioOf(successor.registroId)).toMatchObject({
      estado: "aceptado",
      csv: expect.any(String),
    });
    expect(result.recordsAccepted).toBe(1);
    expect(result.recordsHalted).toBe(0);
  });
});

describe("drain — a run of refusals with one code stops its chain", () => {
  const minutesAfterFirst = (minutes: number) => new Date(FIRST.getTime() + minutes * 60_000);
  const REFUSED = "fiscal.registro_rechazado";

  /** Seeds one record per entry and files them in one envío: a number is the code AEAT refuses
   * that record with, `null` lets it be accepted. */
  async function fileOneEnvio(
    aeat: ReturnType<typeof fakeAeat>,
    codes: (number | null)[],
    client: VerifactuClient = aeat.client(),
  ) {
    const seeded = await seedPendingEnvios(suite.db, { count: codes.length });
    codes.forEach((code, index) => {
      if (code !== null) aeat.reject(seeded.facturaKeys[index]!, code, `Rechazo ${code}`);
    });
    await drain(deps(client), FIRST);
    return seeded;
  }

  async function estados(ids: string[]): Promise<string[]> {
    return Promise.all(ids.map(async (id) => (await envioOf(id)).estado));
  }

  it("holds the next record, unsent, after three refusals with one code in one envío", async () => {
    const aeat = fakeAeat();
    const seeded = await fileOneEnvio(aeat, [1100, 1100, 1100]);
    expect(await estados(seeded.registroIds)).toEqual(["rechazado", "rechazado", "rechazado"]);
    const next = await appendPendingAlta(suite.db, seeded, 4);
    const wire = recording(aeat.client());

    const result = await drain(deps(wire.client), SECOND);

    expect(wire.sent).toEqual([]);
    expect(aeat.stored().some((s) => s.refExterna === next.registroId)).toBe(false);
    expect(await envioOf(next.registroId)).toMatchObject({
      estado: "detenido",
      csv: null,
      incidencia: true,
    });
    expect(result.recordsHalted).toBe(1);
    expect(result.recordsSubmitted).toBe(0);
    expect(await cases()).toHaveLength(3);
    expect(await incidentCodes()).toEqual([REFUSED, REFUSED, REFUSED]);
  });

  it("holds the next record after three same-code refusals made one per envío", async () => {
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 1 });
    aeat.reject(seeded.facturaKeys[0]!, 1100, "Rechazo 1100");
    await drain(deps(aeat.client()), FIRST);
    const wire = recording(aeat.client());
    const second = await appendPendingAlta(suite.db, seeded, 2);
    aeat.reject(second.facturaKey, 1100, "Rechazo 1100");
    await drain(deps(wire.client), minutesAfterFirst(1));
    const third = await appendPendingAlta(suite.db, seeded, 3);
    aeat.reject(third.facturaKey, 1100, "Rechazo 1100");
    await drain(deps(wire.client), minutesAfterFirst(2));
    expect(wire.sent).toEqual([[second.registroId], [third.registroId]]);
    const fourth = await appendPendingAlta(suite.db, seeded, 4);

    const result = await drain(deps(wire.client), minutesAfterFirst(3));

    expect(wire.sent).toHaveLength(2);
    expect(await envioOf(fourth.registroId)).toMatchObject({
      estado: "detenido",
      incidencia: true,
    });
    expect(result.recordsHalted).toBe(1);
  });

  it("holds two records appended after the run in one pass, sending neither", async () => {
    const aeat = fakeAeat();
    const seeded = await fileOneEnvio(aeat, [1100, 1100, 1100]);
    const fourth = await appendPendingAlta(suite.db, seeded, 4);
    const fifth = await appendPendingAlta(suite.db, seeded, 5);
    const wire = recording(aeat.client());

    const result = await drain(deps(wire.client), SECOND);

    expect(wire.sent).toEqual([]);
    expect(await estados([fourth.registroId, fifth.registroId])).toEqual(["detenido", "detenido"]);
    expect(result.recordsHalted).toBe(2);
    expect(await cases()).toHaveLength(3);
  });

  it("names the case of the run's last refusal for the record the run holds and the one held behind it", async () => {
    const aeat = fakeAeat();
    const seeded = await fileOneEnvio(aeat, [1100, 1100, 1100]);
    const fourth = await appendPendingAlta(suite.db, seeded, 4);
    const fifth = await appendPendingAlta(suite.db, seeded, 5);
    await drain(deps(aeat.client()), SECOND);
    const lastRefusal = (await cases()).find((c) => c.registroId === seeded.registroIds[2]);

    const held = await withTransaction(suite.db, (tx) => heldRecords(tx));

    expect(held).toEqual([
      { registroId: fourth.registroId, caseRegistroId: lastRefusal!.registroId },
      { registroId: fifth.registroId, caseRegistroId: lastRefusal!.registroId },
    ]);
  });

  it("holds the next record after a same-code run whose positions on the chain have gaps", async () => {
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 1 });
    const fifth = await appendPendingAlta(suite.db, seeded, 5);
    const ninth = await appendPendingAlta(suite.db, seeded, 9);
    for (const key of [seeded.facturaKeys[0]!, fifth.facturaKey, ninth.facturaKey]) {
      aeat.reject(key, 1100, "Rechazo 1100");
    }
    await drain(deps(aeat.client()), FIRST);
    expect(await estados([seeded.registroIds[0]!, fifth.registroId, ninth.registroId])).toEqual([
      "rechazado",
      "rechazado",
      "rechazado",
    ]);
    const next = await appendPendingAlta(suite.db, seeded, 13);
    const wire = recording(aeat.client());

    await drain(deps(wire.client), SECOND);

    expect(wire.sent).toEqual([]);
    expect((await envioOf(next.registroId)).estado).toBe("detenido");
  });

  it("keeps another chain sending, even at a later position, while one chain is held", async () => {
    const aeat = fakeAeat();
    const seeded = await fileOneEnvio(aeat, [1100, 1100, 1100]);
    // On the run's node, so only the chain separates this record from the run below it.
    const other = await seedPendingEnvios(suite.db, {
      count: 1,
      identity: { nodeId: seeded.nodeId, nif: seeded.nif },
    });
    expect(other.sifId).not.toBe(seeded.sifId);
    const held = await appendPendingAlta(suite.db, seeded, 1_000_000);
    const wire = recording(aeat.client());

    await drain(deps(wire.client), SECOND);

    expect(wire.sent).toEqual([other.registroIds]);
    expect((await envioOf(other.registroIds[0]!)).estado).toBe("aceptado");
    expect((await envioOf(held.registroId)).estado).toBe("detenido");
  });

  it("sends the first record of a new chain on the same node after the old chain's run", async () => {
    const aeat = fakeAeat();
    const seeded = await fileOneEnvio(aeat, [1100, 1100, 1100]);
    const newChain = await seedPendingEnvios(suite.db, {
      count: 1,
      identity: { nodeId: seeded.nodeId, nif: seeded.nif },
    });
    expect(newChain.sifId).not.toBe(seeded.sifId);
    const wire = recording(aeat.client());

    await drain(deps(wire.client), SECOND);

    expect(wire.sent).toEqual([newChain.registroIds]);
  });

  it("lets every record of the run's own envío keep its own outcome, and an accept there lets the next record go", async () => {
    const aeat = fakeAeat();
    const seeded = await fileOneEnvio(aeat, [1100, 1100, 1100, null]);
    const accepted = seeded.registroIds[3]!;
    expect(await envioOf(accepted)).toMatchObject({ estado: "aceptado", csv: expect.any(String) });
    const next = await appendPendingAlta(suite.db, seeded, 5);
    const wire = recording(aeat.client());

    await drain(deps(wire.client), SECOND);

    expect(wire.sent).toEqual([[next.registroId]]);
  });

  describe("controls: the next record is sent", () => {
    async function sendsNext(seeded: SeededDrain, aeat: ReturnType<typeof fakeAeat>) {
      const next = await appendPendingAlta(suite.db, seeded, seeded.registroIds.length + 1);
      const wire = recording(aeat.client());
      const result = await drain(deps(wire.client), SECOND);
      expect(wire.sent).toEqual([[next.registroId]]);
      expect(result.recordsHalted).toBe(0);
    }

    it("after a run of two refusals with one code", async () => {
      const aeat = fakeAeat();
      const seeded = await fileOneEnvio(aeat, [1100, 1100]);
      await sendsNext(seeded, aeat);
    });

    it("after three refusals whose oldest carries a different code", async () => {
      const aeat = fakeAeat();
      const seeded = await fileOneEnvio(aeat, [1101, 1100, 1100]);
      await sendsNext(seeded, aeat);
    });

    it("after three same-code refusals with an accept among the last three records", async () => {
      const aeat = fakeAeat();
      const seeded = await fileOneEnvio(aeat, [1100, 1100, null, 1100]);
      expect(await estados(seeded.registroIds)).toEqual([
        "rechazado",
        "rechazado",
        "aceptado",
        "rechazado",
      ]);
      await sendsNext(seeded, aeat);
    });

    it("after three refusals whose lines carry no code", async () => {
      const aeat = fakeAeat();
      const noCode = rewritingLines(aeat.client(), (linea) => ({
        ...linea,
        CodigoErrorRegistro: undefined,
      }));
      const seeded = await fileOneEnvio(aeat, [1100, 1100, 1100], noCode);
      expect(await estados(seeded.registroIds)).toEqual(["rechazado", "rechazado", "rechazado"]);
      await sendsNext(seeded, aeat);
    });

    it("after three same-code refusals, one of whose lines carries no code", async () => {
      const aeat = fakeAeat();
      let lines = 0;
      const middleWithoutCode = rewritingLines(aeat.client(), (linea) =>
        (lines += 1) === 2 ? { ...linea, CodigoErrorRegistro: undefined } : linea,
      );
      const seeded = await fileOneEnvio(aeat, [1100, 1100, 1100], middleWithoutCode);
      expect(await estados(seeded.registroIds)).toEqual(["rechazado", "rechazado", "rechazado"]);
      const { rows } = await suite.db.execute<{ codigo_error: string | null }>(sql`
        select e.codigo_error from verifactu_submissions e join verifactu_records r on r.id = e.registro_id
        order by r.secuencia
      `);
      expect(rows.map((row) => row.codigo_error)).toEqual(["1100", null, "1100"]);
      await sendsNext(seeded, aeat);
    });

    it("after three accepted records that carry one error code", async () => {
      const aeat = fakeAeat();
      const seeded = await fileOneEnvio(aeat, [null, null, null]);
      // No accept the drain writes keeps a code; set one directly, so only the records' state
      // separates them from a run of refusals.
      await suite.db.execute(sql`
        update verifactu_submissions set codigo_error = '1100' where registro_id in ${seeded.registroIds}
      `);
      expect(await estados(seeded.registroIds)).toEqual(["aceptado", "aceptado", "aceptado"]);
      await sendsNext(seeded, aeat);
    });

    it("after two same-code refusals either side of an accepted record that carries that code", async () => {
      const aeat = fakeAeat();
      const seeded = await fileOneEnvio(aeat, [1100, null, 1100]);
      await suite.db.execute(sql`
        update verifactu_submissions set codigo_error = '1100' where registro_id = ${seeded.registroIds[1]!}
      `);
      expect(await estados(seeded.registroIds)).toEqual(["rechazado", "aceptado", "rechazado"]);
      await sendsNext(seeded, aeat);
    });
  });

  describe("a record already sent to AEAT is never held by the run", () => {
    it("sends again, at its retry, a record whose line in the run's envío was unreadable", async () => {
      const aeat = fakeAeat();
      const seeded = await seedPendingEnvios(suite.db, { count: 5 });
      for (const key of seeded.facturaKeys.slice(0, 3)) aeat.reject(key, 1100, "Rechazo 1100");
      const unreadable = seeded.registroIds[3]!;
      const real = aeat.client();
      await drain(
        deps(
          rewritingLines(real, (linea) =>
            linea.RefExterna === unreadable ? { ...linea, EstadoRegistro: undefined } : linea,
          ),
        ),
        FIRST,
      );
      expect(await estados(seeded.registroIds)).toEqual([
        "rechazado",
        "rechazado",
        "rechazado",
        "pendiente",
        "aceptado",
      ]);
      const wire = recording(real);

      await drain(deps(wire.client), new Date(FIRST.getTime() + backoffMs(1)));

      expect(wire.sent).toEqual([[unreadable]]);
      expect((await envioOf(unreadable)).estado).not.toBe("detenido");
    });

    it("sends again, at its retry, a record whose line in the reply carries another reference", async () => {
      const aeat = fakeAeat();
      const seeded = await seedPendingEnvios(suite.db, { count: 4 });
      for (const key of seeded.facturaKeys.slice(0, 3)) aeat.reject(key, 1100, "Rechazo 1100");
      const unanswered = seeded.registroIds[3]!;
      const real = aeat.client();
      await drain(deps(misnaming(real, unanswered)), FIRST);
      expect(await envioOf(unanswered)).toMatchObject({ estado: "pendiente", incidencia: true });
      const wire = recording(real);

      await drain(deps(wire.client), new Date(FIRST.getTime() + backoffMs(1)));

      expect(wire.sent).toEqual([[unanswered]]);
      expect((await envioOf(unanswered)).estado).not.toBe("detenido");
    });
  });

  describe("a record still awaiting its answer breaks the run for the records after it", () => {
    /** One envío of four, the first three refused with 1100 and the fourth's answer unknown in
     * the way `answerLost` makes it; then two records appended behind it. Every one is refused
     * with 1100 whenever it reaches AEAT. */
    async function runThenUnanswered(
      answerLost: (real: VerifactuClient, id: string) => VerifactuClient,
    ) {
      const aeat = fakeAeat();
      const seeded = await seedPendingEnvios(suite.db, { count: 4 });
      for (const key of seeded.facturaKeys) aeat.reject(key, 1100, "Rechazo 1100");
      const fourth = seeded.registroIds[3]!;
      const real = aeat.client();
      await drain(deps(answerLost(real, fourth)), FIRST);
      const appended = [];
      for (const secuencia of [5, 6]) {
        const record = await appendPendingAlta(suite.db, seeded, secuencia);
        aeat.reject(record.facturaKey, 1100, "Rechazo 1100");
        appended.push(record.registroId);
      }
      return { aeat, seeded, real, fourth, appended };
    }

    it("sends the records appended after an unreadable answer together with its retry, and holds the next record once all three are refused", async () => {
      const { seeded, real, fourth, appended } = await runThenUnanswered((client, id) =>
        rewritingLines(client, (linea) =>
          linea.RefExterna === id ? { ...linea, EstadoRegistro: undefined } : linea,
        ),
      );
      expect((await envioOf(fourth)).estado).toBe("pendiente");
      const wire = recording(real);
      const retry = new Date(FIRST.getTime() + backoffMs(1));

      const result = await drain(deps(wire.client), retry);

      expect(wire.sent).toEqual([[fourth, ...appended]]);
      expect(result.recordsHalted).toBe(3);
      expect(await estados([fourth, ...appended])).toEqual(["rechazado", "rechazado", "rechazado"]);

      const seventh = await appendPendingAlta(suite.db, seeded, 7);
      const afterRetry = await drain(deps(wire.client), new Date(retry.getTime() + 60_000));

      expect(wire.sent).toHaveLength(1);
      expect(await envioOf(seventh.registroId)).toMatchObject({
        estado: "detenido",
        incidencia: true,
      });
      expect(afterRetry.recordsHalted).toBe(1);
    });

    it("sends the records appended after an answer whose line carries another reference together with its retry", async () => {
      const { real, fourth, appended } = await runThenUnanswered(misnaming);
      expect(await envioOf(fourth)).toMatchObject({ estado: "pendiente", incidencia: true });
      const wire = recording(real);

      await drain(deps(wire.client), new Date(FIRST.getTime() + backoffMs(1)));

      expect(wire.sent).toEqual([[fourth, ...appended]]);
    });
  });
});

async function codigoOf(registroId: string): Promise<string | null> {
  const { rows } = await suite.db.execute<{ codigo_error: string | null }>(
    sql`select codigo_error from verifactu_submissions where registro_id = ${registroId}`,
  );
  return rows[0]!.codigo_error;
}

async function mensajeOf(registroId: string): Promise<string | null> {
  const { rows } = await suite.db.execute<{ mensaje_error: string | null }>(
    sql`select mensaje_error from verifactu_submissions where registro_id = ${registroId}`,
  );
  return rows[0]!.mensaje_error;
}

describe("drain — a record accepted with errors", () => {
  /** Every line reads accepted with errors, with `codigo`. */
  const acceptedWithError = (client: VerifactuClient, codigo: (ref: string) => number) =>
    rewritingLines(client, (linea) => ({
      ...linea,
      EstadoRegistro: "AceptadoConErrores",
      CodigoErrorRegistro: codigo(linea.RefExterna!),
      DescripcionErrorRegistro: `Error ${codigo(linea.RefExterna!)}`,
    }));

  it("opens a case when AEAT says the error must be corrected, and still raises the warning", async () => {
    const seeded = await seedPendingEnvios(suite.db, { count: 1 });
    const [record] = seeded.registroIds;

    const result = await drain(deps(acceptedWithError(fakeAeat().client(), () => 2005)), FIRST);

    expect(await envioOf(record!)).toMatchObject({ estado: "aceptado_con_errores" });
    expect(result.recordsAccepted).toBe(1);
    const opened = await cases();
    expect(opened.map((c) => [c.registroId, c.cause, c.status])).toEqual([
      [record, "fiscal.aceptado_con_errores", "open"],
    ]);
    expect(opened[0]!.evidence).toEqual({
      codigo: 2005,
      mensaje: "Error 2005",
      csv: expect.any(String),
    });
    expect(await incidentCodes()).toEqual(["fiscal.aceptado_con_errores"]);
  });

  it("opens no case for the two errors AEAT exempts from correction, 2004 and 2009", async () => {
    const seeded = await seedPendingEnvios(suite.db, { count: 2 });
    const [late, ipsi] = seeded.registroIds;
    const codes: Record<string, number> = { [late!]: 2004, [ipsi!]: 2009 };

    await drain(deps(acceptedWithError(fakeAeat().client(), (ref) => codes[ref]!)), FIRST);

    expect(await envioOf(late!)).toMatchObject({ estado: "aceptado_con_errores" });
    expect(await envioOf(ipsi!)).toMatchObject({ estado: "aceptado_con_errores" });
    expect(await cases()).toEqual([]);
    expect(await incidentCodes()).toEqual([
      "fiscal.aceptado_con_errores",
      "fiscal.aceptado_con_errores",
    ]);
  });
});

describe("drain — a re-sent record whose stored copy AEAT accepted with errors", () => {
  /** Files the record, has AEAT's stored copy read accepted with errors, then puts the envío back
   * to waiting with no CSV, as a lost reply leaves it, so the next pass sends it again and AEAT
   * answers 3000. */
  async function storedWithErrorsReplyLost(aeat: ReturnType<typeof fakeAeat>, seeded: SeededDrain) {
    const [record] = seeded.registroIds;
    await drain(deps(aeat.client()), FIRST);
    aeat.setConsultaState(seeded.facturaKeys[0]!, "AceptadoConErrores");
    await resend(record!);
    return record!;
  }

  async function resend(registroId: string) {
    await suite.db.execute(sql`
      update verifactu_submissions set estado = 'pendiente', csv = null, confirmado_en = null,
        proximo_intento_en = ${FIRST.toISOString()}
      where registro_id = ${registroId}
    `);
  }

  /** The 3000 line's duplicate detail carries the stored copy's own error, which AEAT's schema
   * allows and the fake AEAT never sends. */
  const detailNames = (client: VerifactuClient, codigo: number) =>
    rewritingLines(client, (linea) =>
      linea.RegistroDuplicado === undefined
        ? linea
        : {
            ...linea,
            RegistroDuplicado: {
              ...linea.RegistroDuplicado,
              CodigoErrorRegistro: codigo,
              DescripcionErrorRegistro: `Error ${codigo}`,
            },
          },
    );

  async function aceptadoConErroresParams() {
    const { rows } = await suite.db.execute<{ params: string }>(sql`
      select params from incidents where code = 'fiscal.aceptado_con_errores'
    `);
    return rows.map((row) => JSON.parse(row.params) as Record<string, unknown>);
  }

  it("opens a case with the original error the duplicate detail names", async () => {
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 1 });
    const record = await storedWithErrorsReplyLost(aeat, seeded);

    const result = await drain(deps(detailNames(aeat.client(), 2005)), SECOND);

    expect(await envioOf(record)).toMatchObject({ estado: "aceptado_con_errores" });
    expect(result.recordsAccepted).toBe(1);
    const opened = await cases();
    expect(opened.map((c) => [c.registroId, c.cause, c.status])).toEqual([
      [record, "fiscal.aceptado_con_errores", "open"],
    ]);
    expect(opened[0]!.evidence).toEqual({
      codigo: 2005,
      mensaje: "Error 2005",
      csv: null,
    });
    expect(await aceptadoConErroresParams()).toEqual([
      { registroId: record, codigo: 2005, mensaje: "Error 2005" },
    ]);
  });

  it("without the duplicate detail, records it accepted with errors and opens a case with the error AEAT's stored copy shows", async () => {
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 1 });
    const record = await storedWithErrorsReplyLost(aeat, seeded);
    aeat.dropRegistroDuplicadoDetail(seeded.facturaKeys[0]!);

    const result = await drain(deps(consultaNames(aeat.client(), 2005)), SECOND);

    expect(await envioOf(record)).toMatchObject({ estado: "aceptado_con_errores" });
    expect(result.recordsAccepted).toBe(1);
    const opened = await cases();
    expect(opened.map((c) => [c.registroId, c.cause, c.evidence])).toEqual([
      [record, "fiscal.aceptado_con_errores", { codigo: 2005, mensaje: "Error 2005", csv: null }],
    ]);
    expect(await aceptadoConErroresParams()).toEqual([
      { registroId: record, codigo: 2005, mensaje: "Error 2005" },
    ]);
  });

  it("opens no case when the original error is one AEAT exempts from correction", async () => {
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 1 });
    const record = await storedWithErrorsReplyLost(aeat, seeded);

    await drain(deps(detailNames(aeat.client(), 2009)), SECOND);

    expect(await envioOf(record)).toMatchObject({ estado: "aceptado_con_errores" });
    expect(await cases()).toEqual([]);
    expect(await aceptadoConErroresParams()).toEqual([
      { registroId: record, codigo: 2009, mensaje: "Error 2009" },
    ]);
  });

  it("opens a case with no code when neither the reply nor AEAT's stored copy names the error", async () => {
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 1 });
    const record = await storedWithErrorsReplyLost(aeat, seeded);
    aeat.dropRegistroDuplicadoDetail(seeded.facturaKeys[0]!);

    await drain(deps(aeat.client()), SECOND);

    expect(await envioOf(record)).toMatchObject({ estado: "aceptado_con_errores" });
    expect((await cases()).map((c) => [c.registroId, c.cause, c.evidence])).toEqual([
      [record, "fiscal.aceptado_con_errores", { codigo: null, mensaje: null, csv: null }],
    ]);
  });

  it("keeps one case when the same record is settled accepted with errors again", async () => {
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 1 });
    const record = await storedWithErrorsReplyLost(aeat, seeded);
    const client = detailNames(aeat.client(), 2005);
    await drain(deps(client), SECOND);
    const [first] = await cases();
    await resend(record);

    await drain(deps(client), new Date(SECOND.getTime() + 60_000));

    expect(await envioOf(record)).toMatchObject({ estado: "aceptado_con_errores" });
    expect(await cases()).toEqual([first]);
  });
});

describe("drain — a conflict holds nothing behind it", () => {
  it("Route B: refuses the conflicting record with AEAT's code, opens one case, and sends the next record", async () => {
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 1 });
    const [conflicting] = seeded.registroIds;
    await collideAtAeat(suite.db, aeat, seeded, conflicting!);

    const first = await drain(deps(aeat.client()), FIRST);

    expect(await envioOf(conflicting!)).toMatchObject({ estado: "rechazado", incidencia: true });
    expect(await codigoOf(conflicting!)).toBe("3000");
    expect(await mensajeOf(conflicting!)).toBe("Registro duplicado");
    expect(first.recordsHalted).toBe(1);

    const later = await appendPendingAlta(suite.db, seeded, 2);
    const wire = recording(aeat.client());
    const second = await drain(deps(wire.client), SECOND);

    expect(wire.sent).toEqual([[later.registroId]]);
    expect(await envioOf(later.registroId)).toMatchObject({ estado: "aceptado" });
    expect(second.recordsHalted).toBe(0);
    expect((await cases()).map((c) => [c.registroId, c.cause])).toEqual([
      [conflicting, "fiscal.huella_divergente"],
    ]);
    expect(await incidentCodes()).toEqual(["fiscal.huella_divergente"]);
  });

  it("Route A: refuses a record AEAT holds as cancelled, opens one case, and sends the next record", async () => {
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 1 });
    const [original] = seeded.registroIds;
    await drain(deps(aeat.client()), FIRST);
    aeat.annul(seeded.facturaKeys[0]!);
    await suite.db.execute(sql`
      update verifactu_submissions set estado = 'pendiente', proximo_intento_en = ${FIRST.toISOString()}
      where registro_id = ${original}
    `);

    await drain(deps(aeat.client()), SECOND);

    expect(await envioOf(original!)).toMatchObject({ estado: "rechazado", incidencia: true });
    expect(await codigoOf(original!)).toBe("3000");

    const later = await appendPendingAlta(suite.db, seeded, 2);
    const wire = recording(aeat.client());
    await drain(deps(wire.client), new Date(SECOND.getTime() + 60_000));

    expect(wire.sent).toEqual([[later.registroId]]);
    expect(await envioOf(later.registroId)).toMatchObject({ estado: "aceptado" });
    expect((await cases()).map((c) => [c.registroId, c.cause])).toEqual([
      [original, "fiscal.duplicado_anulado"],
    ]);
  });
});

describe("drain — the records around a conflict", () => {
  it("Route B: keeps a same-reply successor's own outcome, then sends the unsent successor and a later one, with one case", async () => {
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 3 });
    const [conflicting, sameReply, unsent] = seeded.registroIds;
    await collideAtAeat(suite.db, aeat, seeded, conflicting!);
    const wire = recording(aeat.client());

    // A cap of 2 sends the first two records; the third stays unsent.
    const first = await drain(deps(wire.client, { maxRegistrosPorEnvio: 2 }), FIRST);

    expect(wire.sent).toEqual([[conflicting, sameReply]]);
    const csv = (await envioOf(sameReply!)).csv;
    expect(csv).toEqual(expect.any(String));
    expect(await envioOf(conflicting!)).toMatchObject({ estado: "rechazado", incidencia: true });
    expect(await envioOf(sameReply!)).toMatchObject({ estado: "aceptado", csv });
    expect(await envioOf(unsent!)).toMatchObject({ estado: "pendiente", csv: null });
    expect(first.recordsAccepted).toBe(1);
    expect(first.recordsHalted).toBe(1);

    const later = await appendPendingAlta(suite.db, seeded, 4);
    const second = await drain(deps(wire.client, { maxRegistrosPorEnvio: 2 }), SECOND);

    expect(wire.sent).toEqual([
      [conflicting, sameReply],
      [unsent, later.registroId],
    ]);
    expect(await envioOf(unsent!)).toMatchObject({ estado: "aceptado" });
    expect(await envioOf(later.registroId)).toMatchObject({ estado: "aceptado" });
    expect(second.recordsAccepted).toBe(2);
    expect(second.recordsHalted).toBe(0);

    const opened = await cases();
    expect(opened.map((c) => [c.registroId, c.cause, c.status])).toEqual([
      [conflicting, "fiscal.huella_divergente", "open"],
    ]);
    expect(opened[0]!.evidence).toEqual({
      codigo: 3000,
      mensaje: expect.any(String),
      csv,
    });
    expect(await incidentCodes()).toEqual(["fiscal.huella_divergente"]);

    const alerts = await withTransaction(suite.db, (tx) =>
      fiscalSubmissionSource.read({ tx, now: SECOND }),
    );
    expect(alerts.find((a) => a.code === "fiscal.submission_stopped")).toBeUndefined();
  });

  it("Route A: an annulled duplicate of a sale opens a fiscal.duplicado_anulado case, a same-reply successor keeps its own line, and a later record is sent", async () => {
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 1 });
    const [original] = seeded.registroIds;
    await drain(deps(aeat.client()), FIRST);
    aeat.annul(seeded.facturaKeys[0]!);
    await suite.db.execute(sql`
      update verifactu_submissions set estado = 'pendiente', proximo_intento_en = ${FIRST.toISOString()}
      where registro_id = ${original}
    `);
    const sameReply = await appendPendingAlta(suite.db, seeded, 2);

    const result = await drain(deps(aeat.client()), SECOND);

    expect(await envioOf(original!)).toMatchObject({ estado: "rechazado", incidencia: true });
    expect(await envioOf(sameReply.registroId)).toMatchObject({
      estado: "aceptado",
      csv: expect.any(String),
    });
    expect(result.recordsAccepted).toBe(1);
    expect(result.recordsHalted).toBe(1);
    expect((await cases()).map((c) => [c.registroId, c.cause])).toEqual([
      [original, "fiscal.duplicado_anulado"],
    ]);

    const later = await appendPendingAlta(suite.db, seeded, 3);
    const wire = recording(aeat.client());
    await drain(deps(wire.client), new Date(SECOND.getTime() + 60_000));
    expect(wire.sent).toEqual([[later.registroId]]);
    expect(await envioOf(later.registroId)).toMatchObject({ estado: "aceptado" });
    expect(await cases()).toHaveLength(1);
  });

  it("does not hold a record of the same envío when the reply is applied, even when its line carries another reference", async () => {
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 2 });
    const [conflicting, unanswered] = seeded.registroIds;
    await collideAtAeat(suite.db, aeat, seeded, conflicting!);
    const real = aeat.client();
    const secondLineMisnamed = misnaming(real, unanswered!);

    await drain(deps(secondLineMisnamed), FIRST);

    expect((await envioOf(conflicting!)).estado).toBe("rechazado");
    expect(await envioOf(unanswered!)).toMatchObject({ estado: "pendiente", incidencia: true });
  });

  it("sends an unanswered record of the conflict's envío again once its retry is due", async () => {
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 2 });
    const [conflicting, unanswered] = seeded.registroIds;
    await collideAtAeat(suite.db, aeat, seeded, conflicting!);
    const real = aeat.client();
    const secondLineMisnamed = misnaming(real, unanswered!);
    await drain(deps(secondLineMisnamed), FIRST);
    const wire = recording(real);

    // Past the unanswered record's retry (`backoffMs(1)`), so this pass claims it.
    const result = await drain(deps(wire.client), new Date(FIRST.getTime() + backoffMs(1)));

    expect(wire.sent).toEqual([[unanswered]]);
    expect(await envioOf(unanswered!)).toMatchObject({ estado: "aceptado" });
    expect(result.recordsSubmitted).toBe(1);
    expect(result.recordsHalted).toBe(0);
    const [opened] = await cases();
    expect(opened).toMatchObject({ registroId: conflicting, cause: "fiscal.huella_divergente" });
    expect(await withTransaction(suite.db, (tx) => heldRecords(tx))).toEqual([]);
  });

  it("sends a record of the conflict's envío whose status was unreadable again once its retry is due", async () => {
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 2 });
    const [conflicting, unreadable] = seeded.registroIds;
    await collideAtAeat(suite.db, aeat, seeded, conflicting!);
    const real = aeat.client();
    const secondLineUnreadable = rewritingLines(real, (linea) =>
      linea.RefExterna === unreadable ? { ...linea, EstadoRegistro: undefined } : linea,
    );
    await drain(deps(secondLineUnreadable), FIRST);
    expect((await envioOf(unreadable!)).estado).toBe("pendiente");
    const wire = recording(real);

    const result = await drain(deps(wire.client), new Date(FIRST.getTime() + backoffMs(1)));

    expect(wire.sent).toEqual([[unreadable]]);
    expect(await envioOf(unreadable!)).toMatchObject({ estado: "aceptado" });
    expect(result.recordsHalted).toBe(0);
    expect(await withTransaction(suite.db, (tx) => heldRecords(tx))).toEqual([]);
  });
});

describe("drain — a cancellation on another chain", () => {
  const THIRD = new Date("2026-07-21T00:02:00Z");

  it("a cancellation on another chain waits until its original is accepted", async () => {
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 1 });
    const other = await seedSecondChain(suite.db, seeded, 5);
    await drain(deps(aeat.client()), FIRST);
    const original = await appendPendingAlta(suite.db, seeded, 2);
    const cancellation = await appendCancellation(suite.db, original.registroId, 6, {
      otherChainHeadId: other.registroId,
    });
    const wire = recording(aeat.client());

    await drain(deps(wire.client), SECOND);

    expect(wire.sent).toEqual([[original.registroId]]);
    expect(await envioOf(original.registroId)).toMatchObject({ estado: "aceptado" });
    expect(await envioOf(cancellation)).toMatchObject({ estado: "pendiente" });

    await drain(deps(wire.client), THIRD);

    expect(wire.sent).toEqual([[original.registroId], [cancellation]]);
    expect(await envioOf(cancellation)).toMatchObject({ estado: "aceptado", incidencia: false });
    expect(aeat.stored().find((row) => row.key === original.facturaKey)?.estado).toBe("Anulado");
  });

  it("sends a cancellation on another chain and the record after it together once its original is accepted", async () => {
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 1 });
    const other = await seedSecondChain(suite.db, seeded, 5);
    await drain(deps(aeat.client()), FIRST);
    const [original] = seeded.registroIds;
    expect(await envioOf(original!)).toMatchObject({ estado: "aceptado" });
    const [head] = await suite.db
      .select()
      .from(verifactuRecords)
      .where(eq(verifactuRecords.id, other.registroId));
    const otherChain = { ...seeded, nodeId: brandNodeId(head!.nodeId), sifId: head!.sifId };
    const cancellation = await appendCancellation(suite.db, original!, 6, {
      otherChainHeadId: other.registroId,
    });
    const later = await appendPendingAlta(suite.db, otherChain, 7);
    const wire = recording(aeat.client());

    await drain(deps(wire.client), SECOND);

    expect(wire.sent).toEqual([[cancellation, later.registroId]]);
    expect(await envioOf(cancellation)).toMatchObject({ estado: "aceptado" });
    expect(await envioOf(later.registroId)).toMatchObject({ estado: "aceptado" });
  });

  it("a cancellation on another chain whose original was refused is set aside", async () => {
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 1 });
    const other = await seedSecondChain(suite.db, seeded, 5);
    await drain(deps(aeat.client()), FIRST);
    const original = await appendPendingAlta(suite.db, seeded, 2);
    aeat.reject(original.facturaKey, 1100, "Campo obligatorio ausente");
    await drain(deps(aeat.client()), SECOND);
    expect(await envioOf(original.registroId)).toMatchObject({ estado: "rechazado" });
    const cancellation = await appendCancellation(suite.db, original.registroId, 6, {
      otherChainHeadId: other.registroId,
    });
    const wire = recording(aeat.client());

    const result = await drain(deps(wire.client), THIRD);

    expect(wire.sent).toEqual([]);
    expect(await envioOf(cancellation)).toMatchObject({ estado: "retenido", incidencia: true });
    expect(result.recordsHalted).toBe(1);
    expect((await cases()).map((c) => [c.registroId, c.cause])).toEqual([
      [original.registroId, "fiscal.registro_rechazado"],
      [cancellation, "fiscal.anulacion_retenida"],
    ]);
    expect(await incidentCodes()).toEqual([
      "fiscal.anulacion_retenida",
      "fiscal.registro_rechazado",
    ]);
  });
});

describe("heldRecords — a cancellation held by a run of refusals", () => {
  const THIRD = new Date("2026-07-21T00:02:00Z");
  const caseOf = async (registroId: string) =>
    (await cases()).find((c) => c.registroId === registroId)!.registroId;

  it("a halted cancellation on another chain names the run that holds it", async () => {
    // An absent-original cancellation (SinRegistroPrevio=S) is never set aside, so it is claimed
    // once its original is refused, and a run of refusals on its own chain holds it. That chain's
    // id sorts before the original's.
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 1 });
    const other = await seedPinnedChain(suite.db, seeded, {
      sifId: "00000000-0000-4000-8000-000000000001",
      firstSecuencia: 10,
      rows: [1, 2, 3].map(() => ({
        nombreRazonEmisor: "Waitron SL",
        generadoEn: "2026-07-20T19:20:30+01:00",
      })),
    });
    for (const key of other.chain.facturaKeys) aeat.reject(key, 1100, "Campo obligatorio ausente");
    const original = await appendPendingAlta(suite.db, seeded, 2);
    aeat.reject(original.facturaKey, 1100, "Campo obligatorio ausente");
    await drain(deps(aeat.client()), FIRST);
    expect(await envioOf(original.registroId)).toMatchObject({ estado: "rechazado" });
    const cancellation = await appendCancellation(suite.db, original.registroId, 13, {
      sinRegistroPrevio: "S",
      otherChainHeadId: other.registroIds[2]!,
    });

    await drain(deps(aeat.client()), SECOND);

    expect(await envioOf(cancellation)).toMatchObject({ estado: "detenido" });
    expect(await withTransaction(suite.db, (tx) => heldRecords(tx))).toEqual([
      { registroId: cancellation, caseRegistroId: await caseOf(other.registroIds[2]!) },
    ]);
  });

  it("an absent-original cancellation held by a run on its original's chain names the run", async () => {
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 4 });
    const [original, , , lastRefusal] = seeded.registroIds as [string, string, string, string];
    for (const key of seeded.facturaKeys) aeat.reject(key, 1100, "Campo obligatorio ausente");
    await drain(deps(aeat.client()), FIRST);
    expect(await envioOf(lastRefusal)).toMatchObject({ estado: "rechazado" });
    const cancellation = await appendCancellation(suite.db, original, 5, {
      sinRegistroPrevio: "S",
    });

    await drain(deps(aeat.client()), SECOND);

    expect(await envioOf(cancellation)).toMatchObject({ estado: "detenido" });
    expect(await withTransaction(suite.db, (tx) => heldRecords(tx))).toEqual([
      { registroId: cancellation, caseRegistroId: await caseOf(lastRefusal) },
    ]);
  });

  it("a cancellation whose original was replaced by an accepted correction names the run", async () => {
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 1 });
    const [original] = seeded.registroIds as [string];
    aeat.reject(seeded.facturaKeys[0]!, 1100, "Campo obligatorio ausente");
    await drain(deps(aeat.client()), FIRST);
    expect(await envioOf(original)).toMatchObject({ estado: "rechazado" });
    const correction = await appendCorrection(suite.db, original, 2);
    await suite.db.execute(
      sql`update verifactu_submissions set estado = 'aceptado' where registro_id = ${correction}`,
    );
    const refusals = [];
    for (const secuencia of [3, 4, 5]) {
      const refusal = await appendPendingAlta(suite.db, seeded, secuencia);
      aeat.reject(refusal.facturaKey, 1100, "Campo obligatorio ausente");
      refusals.push(refusal.registroId);
    }
    await drain(deps(aeat.client()), SECOND);
    expect(await envioOf(refusals[2]!)).toMatchObject({ estado: "rechazado" });
    const cancellation = await appendCancellation(suite.db, original, 6);

    await drain(deps(aeat.client()), THIRD);

    expect(await envioOf(cancellation)).toMatchObject({ estado: "detenido" });
    expect(await withTransaction(suite.db, (tx) => heldRecords(tx))).toEqual([
      { registroId: cancellation, caseRegistroId: await caseOf(refusals[2]!) },
    ]);
  });
});

describe("drain — a cancellation whose original was not accepted", () => {
  it("sets a cancellation of a rejected original aside with a case of its own, unsent, and sends the later records", async () => {
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 1 });
    const [original] = seeded.registroIds;
    aeat.reject(seeded.facturaKeys[0]!, 1100, "Campo obligatorio ausente");
    await drain(deps(aeat.client()), FIRST);
    const cancellation = await appendCancellation(suite.db, original!, 2);
    const later = await appendPendingAlta(suite.db, seeded, 3);
    const wire = recording(aeat.client());

    const result = await drain(deps(wire.client), SECOND);

    expect(wire.sent).toEqual([[later.registroId]]);
    expect(aeat.stored().some((s) => s.refExterna === cancellation)).toBe(false);
    expect(await envioOf(cancellation)).toMatchObject({ estado: "retenido", incidencia: true });
    expect(await envioOf(later.registroId)).toMatchObject({ estado: "aceptado" });
    expect(result.recordsHalted).toBe(1);
    expect((await cases()).map((c) => [c.registroId, c.cause])).toEqual([
      [original, "fiscal.registro_rechazado"],
      [cancellation, "fiscal.anulacion_retenida"],
    ]);
    expect(await incidentCodes()).toEqual([
      "fiscal.anulacion_retenida",
      "fiscal.registro_rechazado",
    ]);
    expect(await withTransaction(suite.db, (tx) => heldRecords(tx))).toEqual([]);
  });

  it("sets aside a cancellation of an original refused for a conflict, without sending it", async () => {
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 1 });
    const [original] = seeded.registroIds;
    await collideAtAeat(suite.db, aeat, seeded, original!);
    await drain(deps(aeat.client()), FIRST);
    const cancellation = await appendCancellation(suite.db, original!, 2);
    const wire = recording(aeat.client());

    await drain(deps(wire.client), SECOND);

    expect(wire.sent).toEqual([]);
    expect(await envioOf(cancellation)).toMatchObject({ estado: "retenido", incidencia: true });
    expect((await cases()).map((c) => c.registroId)).toEqual([original, cancellation]);
  });
});

describe("drain — a duplicate whose lookup fails", () => {
  /** A batch of a duplicate whose lookup will fail, a record AEAT accepts and one it refuses. */
  async function mixedBatch() {
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 1 });
    const [duplicate] = seeded.registroIds;
    await drain(deps(aeat.client()), FIRST);
    aeat.dropRegistroDuplicadoDetail(seeded.facturaKeys[0]!);
    await suite.db.execute(sql`
      update verifactu_submissions set estado = 'pendiente', csv = null, proximo_intento_en = ${FIRST.toISOString()}
      where registro_id = ${duplicate}
    `);
    const accepted = await seedSecondChain(suite.db, seeded, 5);
    const refused = await seedSecondChain(suite.db, seeded, 6);
    aeat.reject(refused.facturaKey, 1100, "Campo obligatorio ausente");
    return { seeded, duplicate: duplicate!, accepted, refused, real: aeat.client() };
  }

  /** Answers the envío and refuses the certificate for every lookup. */
  const refusingLookups = (real: VerifactuClient, fingerprint: string | null): DrainClient => ({
    submit: (cabecera, registros) => real.submit(cabecera, registros),
    consultar: () =>
      Promise.reject(new AppError("fiscal.certificate_not_accepted", { page: "erro4011.html" })),
    certificateFingerprint: () => fingerprint,
  });

  it("keeps an earlier refusal's time when a lookup is refused for the same certificate", async () => {
    const { real, accepted } = await mixedBatch();
    await withTransaction(suite.db, (tx) => markCertificateRefused(tx, "AA:01", FIRST));

    await drain(deps(refusingLookups(real, "AA:01")), SECOND);

    expect((await envioOf(accepted.registroId)).estado).toBe("aceptado");
    expect(await certificateMark()).toEqual([
      { certificate_refused_fingerprint: "AA:01", certificate_refused_at: FIRST.toISOString() },
    ]);
  });

  it("keeps an earlier refusal when a lookup is refused and the certificate cannot be named", async () => {
    const { real, accepted } = await mixedBatch();
    await withTransaction(suite.db, (tx) => markCertificateRefused(tx, "AA:01", FIRST));

    await drain(deps(refusingLookups(real, null)), SECOND);

    expect((await envioOf(accepted.registroId)).estado).toBe("aceptado");
    expect(await certificateMark()).toEqual([
      { certificate_refused_fingerprint: "AA:01", certificate_refused_at: FIRST.toISOString() },
    ]);
  });

  it("marks only that record unknown, saves every other line, its CSV and its case, and keeps its chain blocked", async () => {
    const { seeded, duplicate, accepted, refused, real } = await mixedBatch();
    const lookupFails: VerifactuClient = {
      submit: (cabecera, registros) => real.submit(cabecera, registros),
      consultar: () => Promise.reject(new Error("AEAT unreachable")),
    };

    const result = await drain(deps(lookupFails), SECOND);

    const csv = (await envioOf(accepted.registroId)).csv;
    expect(csv).toEqual(expect.any(String));
    const retryAt = new Date(SECOND.getTime() + backoffMs(2));
    expect(await envioOf(duplicate)).toEqual({
      estado: "pendiente",
      csv: null,
      incidencia: true,
      proximo_intento_en: retryAt.toISOString(),
    });
    expect(await envioOf(accepted.registroId)).toMatchObject({ estado: "aceptado", csv });
    expect(await envioOf(refused.registroId)).toMatchObject({ estado: "rechazado", csv });
    expect((await cases()).map((c) => [c.registroId, c.evidence])).toEqual([
      [refused.registroId, { codigo: 1100, mensaje: "Campo obligatorio ausente", csv }],
    ]);
    const { rows: unknown } = await suite.db.execute<{ severity: string; params: string }>(sql`
      select severity, params from incidents where code = 'fiscal.estado_desconocido'
    `);
    expect(unknown).toHaveLength(1);
    expect(unknown[0]!.severity).toBe("warning");
    const unknownParams = JSON.parse(unknown[0]!.params) as Record<string, unknown>;
    expect(unknownParams).toMatchObject({
      registroId: duplicate,
      codigo: 3000,
      csv,
      lookupFailed: true,
    });
    for (const positionalOnly of POSITIONAL_ONLY_PARAMS) {
      expect(unknownParams).not.toHaveProperty(positionalOnly);
    }
    expect(result.recordsAccepted).toBe(1);
    expect(result.nextDueAt).toEqual(retryAt);

    // The chain stays blocked until the unknown record's own retry, then both go in order.
    const successor = await appendPendingAlta(suite.db, seeded, 2);
    const wire = recording(real);
    await drain(deps(wire.client), new Date(SECOND.getTime() + 60_000));
    expect(wire.sent).toEqual([]);
    await drain(deps(wire.client), retryAt);
    expect(wire.sent).toEqual([[duplicate, successor.registroId]]);
    expect((await envioOf(duplicate)).estado).toBe("aceptado");
    expect((await envioOf(successor.registroId)).estado).toBe("aceptado");
  });

  it("records AEAT's refusal of the certificate during the lookup beside the other lines' outcomes", async () => {
    const { duplicate, accepted, refused, real } = await mixedBatch();

    await drain(deps(refusingLookups(real, "AA:01")), SECOND);

    expect((await envioOf(duplicate)).estado).toBe("pendiente");
    expect((await envioOf(accepted.registroId)).estado).toBe("aceptado");
    expect((await envioOf(refused.registroId)).estado).toBe("rechazado");
    expect(await certificateMark()).toEqual([
      { certificate_refused_fingerprint: "AA:01", certificate_refused_at: SECOND.toISOString() },
    ]);
  });

  it("records the lookup's certificate refusal when the reply's transaction fails", async () => {
    const { accepted, real } = await mixedBatch();
    await suite.db.execute(sql`
      create trigger test_refuse_accept before update of estado on verifactu_submissions
      when new.estado = 'aceptado'
      begin select raise(abort, 'refused by test'); end
    `);
    try {
      await drain(deps(refusingLookups(real, "AA:01")), SECOND);
    } finally {
      await suite.db.execute(sql`drop trigger test_refuse_accept`);
    }

    expect((await envioOf(accepted.registroId)).estado).toBe("pendiente");
    expect(await certificateMark()).toEqual([
      { certificate_refused_fingerprint: "AA:01", certificate_refused_at: SECOND.toISOString() },
    ]);
  });

  async function certificateMark() {
    const { rows } = await suite.db.execute(sql`
      select certificate_refused_fingerprint, certificate_refused_at from verifactu_sending_state
    `);
    return rows;
  }
});

describe("drain — an unknown outcome blocks later claims on its chain", () => {
  it("sends no later record of the chain until the unknown one's retry, then sends both in order", async () => {
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 1 });
    const [unknown] = seeded.registroIds;
    const real = aeat.client();
    await drain(deps(withoutStatus(real)), FIRST);
    const retryAt = new Date(FIRST.getTime() + backoffMs(1));
    const successor = await appendPendingAlta(suite.db, seeded, 2);
    const other = await seedSecondChain(suite.db, seeded, 5);
    const wire = recording(real);

    await drain(deps(wire.client), SECOND);
    expect(wire.sent).toEqual([[other.registroId]]);

    await drain(deps(wire.client), retryAt);
    expect(wire.sent).toEqual([[other.registroId], [unknown, successor.registroId]]);
    expect(await cases()).toEqual([]);
  });
});

describe("drain — an unknown outcome says whether a duplicate lookup failed", () => {
  async function unknownParams(): Promise<Record<string, unknown>[]> {
    const { rows } = await suite.db.execute<{ params: string }>(sql`
      select params from incidents where code = 'fiscal.estado_desconocido'
    `);
    return rows.map((row) => JSON.parse(row.params) as Record<string, unknown>);
  }

  it("names no lookup when the reply line itself is unreadable", async () => {
    const aeat = fakeAeat();
    await seedPendingEnvios(suite.db, { count: 1 });

    await drain(deps(withoutStatus(aeat.client())), FIRST);

    const params = await unknownParams();
    expect(params).toHaveLength(1);
    expect(params[0]).not.toHaveProperty("lookupFailed");
    for (const positionalOnly of POSITIONAL_ONLY_PARAMS) {
      expect(params[0]).not.toHaveProperty(positionalOnly);
    }
  });

  it("says lookupFailed false when the lookup answered without the record", async () => {
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 1 });
    const [duplicate] = seeded.registroIds;
    await drain(deps(aeat.client()), FIRST);
    await suite.db.execute(sql`
      update verifactu_submissions set estado = 'pendiente', csv = null, proximo_intento_en = ${FIRST.toISOString()}
      where registro_id = ${duplicate}
    `);
    const real = aeat.client();
    const lookupFindsNothing: VerifactuClient = {
      submit: (cabecera, registros) => real.submit(cabecera, registros),
      consultar: async (...args) => ({ ...(await real.consultar(...args)), registros: [] }),
    };

    await drain(deps(lookupFindsNothing), SECOND);

    expect((await envioOf(duplicate!)).estado).toBe("pendiente");
    const params = await unknownParams();
    expect(params).toEqual([expect.objectContaining({ lookupFailed: false })]);
    for (const positionalOnly of POSITIONAL_ONLY_PARAMS) {
      expect(params[0]).not.toHaveProperty(positionalOnly);
    }
  });

  const UNREAD = { registros: [], registrosNoLeidos: [{ motivo: "unreadable" }] };
  const SAME_PAGE = {
    IndicadorPaginacion: "S",
    ClavePaginacion: {
      IDEmisorFactura: "89890001K",
      NumSerieFactura: "S1/1",
      FechaExpedicionFactura: "21-07-2026",
    },
  } as const;

  it.each<[string, (answer: RespuestaConsulta) => RespuestaConsulta[]]>([
    ["alone", (answer) => [{ ...answer, ...UNREAD }]],
    [
      "beside a readable copy with another fingerprint",
      (answer) => [
        {
          ...answer,
          ...UNREAD,
          registros: answer.registros.map((record) => ({
            ...record,
            DatosRegistroFacturacion: {
              ...record.DatosRegistroFacturacion,
              Huella: "0".repeat(64),
            },
          })),
        },
      ],
    ],
    [
      "on a first page whose key the next page repeats",
      (answer) => [
        { ...answer, ...UNREAD, ...SAME_PAGE },
        { ...answer, registros: [], ...SAME_PAGE },
      ],
    ],
  ])("says lookupFailed true for an unread record %s", async (_, pagesOf) => {
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 1 });
    const [duplicate] = seeded.registroIds;
    await drain(deps(aeat.client()), FIRST);
    await suite.db.execute(sql`
      update verifactu_submissions set estado = 'pendiente', csv = null, proximo_intento_en = ${FIRST.toISOString()}
      where registro_id = ${duplicate}
    `);
    const real = aeat.client();
    let lookups = 0;
    const unread: VerifactuClient = {
      submit: (cabecera, registros) => real.submit(cabecera, registros),
      consultar: async (...args) => pagesOf(await real.consultar(...args))[lookups++]!,
    };

    await drain(deps(unread), SECOND);

    expect({
      estado: (await envioOf(duplicate!)).estado,
      incidents: await incidentCodes(),
      params: await unknownParams(),
    }).toEqual({
      estado: "pendiente",
      incidents: ["fiscal.estado_desconocido"],
      params: [expect.objectContaining({ lookupFailed: true })],
    });
  });
});

describe("drain — a duplicate replacement whose sale was made the month before", () => {
  it("looks it up under the sale's month, where AEAT holds it, and settles it", async () => {
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 1 });
    const { registroId: replacement } = await appendPendingAlta(suite.db, seeded, 2, {
      replacement: { fechaOperacion: "2026-06-30" },
    });
    await drain(deps(aeat.client()), FIRST);
    await suite.db.execute(sql`
      update verifactu_submissions set estado = 'pendiente', csv = null, proximo_intento_en = ${FIRST.toISOString()}
      where registro_id = ${replacement}
    `);
    const real = aeat.client();
    const periods: string[] = [];
    const watched: VerifactuClient = {
      submit: (cabecera, registros) => real.submit(cabecera, registros),
      consultar: (cabecera, filtro) => {
        periods.push(`${filtro.Ejercicio}-${filtro.Periodo}`);
        return real.consultar(cabecera, filtro);
      },
    };

    await drain(deps(watched), SECOND);

    expect(periods).toEqual(["2026-06"]);
    expect((await envioOf(replacement)).estado).toBe("aceptado");
  });
});

describe("drain — a cancellation answered Anulada whose lookup finds nothing", () => {
  it("stays pending as unknown, opens no case and holds nothing behind it", async () => {
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 1 });
    const [original] = seeded.registroIds;
    await drain(deps(aeat.client()), FIRST);
    aeat.annul(seeded.facturaKeys[0]!);
    const cancellation = await appendCancellation(suite.db, original!, 2);
    const real = aeat.client();
    const lookupFindsNothing: VerifactuClient = {
      submit: (cabecera, registros) => real.submit(cabecera, registros),
      consultar: async (...args) => ({ ...(await real.consultar(...args)), registros: [] }),
    };
    const wire = recording(lookupFindsNothing);

    const result = await drain(deps(wire.client), SECOND);

    expect(wire.sent).toEqual([[cancellation]]);
    const retryAt = new Date(SECOND.getTime() + backoffMs(1));
    expect(await envioOf(cancellation)).toMatchObject({
      estado: "pendiente",
      incidencia: true,
      proximo_intento_en: retryAt.toISOString(),
    });
    expect(await incidentCodes()).toEqual(["fiscal.estado_desconocido"]);
    const { rows: unknown } = await suite.db.execute<{ params: string }>(sql`
      select params from incidents where code = 'fiscal.estado_desconocido'
    `);
    expect(JSON.parse(unknown[0]!.params)).toMatchObject({
      registroId: cancellation,
      codigo: 3000,
      lookupFailed: false,
    });
    expect(await cases()).toEqual([]);
    expect(result.recordsHalted).toBe(0);

    const later = await appendPendingAlta(suite.db, seeded, 3);
    // Before the cancellation's retry, which keeps the later record waiting behind it.
    await drain(deps(wire.client), new Date(SECOND.getTime() + 30_000));
    expect(wire.sent).toEqual([[cancellation]]);
    expect(await envioOf(later.registroId)).toMatchObject({ estado: "pendiente" });
    expect(await withTransaction(suite.db, (tx) => heldRecords(tx))).toEqual([]);
  });
});

describe("drain — a case commits with the outcome that opened it", () => {
  it("leaves no case, no estado change and no incident when the reply's transaction fails after them", async () => {
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 2 });
    const [rejected, accepted] = seeded.registroIds;
    aeat.reject(seeded.facturaKeys[0]!, 1100, "Campo obligatorio ausente");
    // Refuses the second line's accept, which is written after the first line's rejection, its
    // incident and its case.
    await suite.db.execute(sql`
      create trigger test_refuse_accept before update of estado on verifactu_submissions
      when new.estado = 'aceptado'
      begin select raise(abort, 'refused by test'); end
    `);
    let result: Awaited<ReturnType<typeof drain>> | undefined;
    try {
      result = await drain(deps(aeat.client()), FIRST);
    } finally {
      await suite.db.execute(sql`drop trigger test_refuse_accept`);
    }

    expect(await cases()).toEqual([]);
    expect(await incidentCodes()).toEqual([]);
    expect((await envioOf(rejected!)).estado).toBe("pendiente");
    expect((await envioOf(accepted!)).estado).toBe("pendiente");
    // The envío did reach AEAT, so it is counted as sent; the outcomes the failed transaction
    // wrote were never kept, so nothing is counted as accepted, held or raised.
    expect(result).toMatchObject({
      batchesSent: 1,
      recordsSubmitted: 2,
      recordsAccepted: 0,
      recordsHalted: 0,
      incidentsRaised: 0,
      nextDueAt: new Date(FIRST.getTime() + backoffMs(1)),
    });
  });
});

describe("drain — a claim that rolls back reports nothing it wrote", () => {
  it("counts no incident when the claim's transaction fails after raising one", async () => {
    const aeat = fakeAeat();
    // Refused for its environment, which raises an incident inside the claim's transaction.
    await seedPendingEnvios(suite.db, { count: 1, entorno: "preproduction" });
    // A sendable row, whose claim stamp the trigger below refuses.
    await seedIndependentChain(suite.db, {
      sifId: "ffffffff-ffff-ffff-ffff-ffffffffffff",
      secuencia: 1,
    });
    await suite.db.execute(sql`
      create trigger test_refuse_claim before update of estado on verifactu_submissions
      when new.estado = 'enviando'
      begin select raise(abort, 'refused by test'); end
    `);
    let result: Awaited<ReturnType<typeof drain>> | undefined;
    try {
      result = await drain(deps(aeat.client()), FIRST);
    } finally {
      await suite.db.execute(sql`drop trigger test_refuse_claim`);
    }

    expect(await incidentCodes()).toEqual([]);
    expect(result).toMatchObject({
      skipped: [{ errorCode: "unknown" }],
      batchesSent: 0,
      incidentsRaised: 0,
      recordsHalted: 0,
    });
  });
});

describe("drain — resolving a case releases nothing", () => {
  it("keeps a cancellation set aside and the original's envío unchanged after its refusal case is resolved", async () => {
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 1 });
    const [original] = seeded.registroIds;
    aeat.reject(seeded.facturaKeys[0]!, 1100, "Campo obligatorio ausente");
    await drain(deps(aeat.client()), FIRST);
    const [opened] = await cases();
    expect(opened?.registroId).toBe(original);
    await withTransaction(suite.db, async (tx) =>
      recordCaseEvent(tx, {
        caseRegistroId: opened!.registroId,
        actionKey: "resolve-1",
        kind: "resolved",
        personId: await seedPerson(tx, { id: PERSON }),
        action: "Checked with the adviser",
        now: SECOND,
      }),
    );
    const before = await suite.db.execute(
      sql`select * from verifactu_submissions where registro_id = ${original}`,
    );
    const cancellation = await appendCancellation(suite.db, original!, 2);
    const wire = recording(aeat.client());

    await drain(deps(wire.client), new Date(SECOND.getTime() + 60_000));

    expect(wire.sent).toEqual([]);
    expect((await envioOf(cancellation)).estado).toBe("retenido");
    const after = await suite.db.execute(
      sql`select * from verifactu_submissions where registro_id = ${original}`,
    );
    expect(after.rows).toEqual(before.rows);
    expect((await cases()).map((c) => [c.registroId, c.status])).toEqual([
      [original, "resolved"],
      [cancellation, "open"],
    ]);
  });
});

describe("drain — reply lines are paired with the records sent by position", () => {
  /** The `IDFactura` AEAT's reply carries for the record `facturaKey` (from the seeding fixtures). */
  const idOf = (facturaKey: string): IDFactura => {
    const [IDEmisorFactura, NumSerieFactura, FechaExpedicionFactura] = facturaKey.split("|");
    return {
      IDEmisorFactura: IDEmisorFactura!,
      NumSerieFactura: NumSerieFactura!,
      FechaExpedicionFactura: FechaExpedicionFactura!,
    };
  };

  /** An invoice as `fiscal.estado_desconocido`'s params spell it. */
  const asParams = (id: IDFactura) => ({
    idEmisorFactura: id.IDEmisorFactura,
    numSerieFactura: id.NumSerieFactura,
    fechaExpedicionFactura: id.FechaExpedicionFactura,
  });

  /** A reply line as the incidents' params spell it. */
  const lineParams = (linea: RespuestaLinea) => ({
    refExterna: linea.RefExterna ?? null,
    tipoOperacion: linea.Operacion?.TipoOperacion ?? null,
    ...asParams(linea.IDFactura),
    estado: linea.EstadoRegistro ?? null,
    codigo: linea.CodigoErrorRegistro ?? null,
    mensaje: linea.DescripcionErrorRegistro ?? null,
  });

  async function unknownParamsOf(registroId: string): Promise<Record<string, unknown>[]> {
    const { rows } = await suite.db.execute<{ params: string }>(sql`
      select params from incidents where code = 'fiscal.estado_desconocido'
    `);
    return rows
      .map((row) => JSON.parse(row.params) as Record<string, unknown>)
      .filter((params) => params["registroId"] === registroId);
  }

  async function incidentsCoded(
    code: string,
  ): Promise<{ sale_id: string | null; severity: string; params: Record<string, unknown> }[]> {
    const { rows } = await suite.db.execute<{
      sale_id: string | null;
      severity: string;
      params: string;
    }>(sql`
      select sale_id, severity, params from incidents where code = ${code}
    `);
    return rows.map((row) => ({
      sale_id: row.sale_id,
      severity: row.severity,
      params: JSON.parse(row.params) as Record<string, unknown>,
    }));
  }

  async function saleOf(registroId: string): Promise<string> {
    const { rows } = await suite.db.execute<{ sale_id: string }>(sql`
      select sale_id from verifactu_records where id = ${registroId}
    `);
    return rows[0]!.sale_id;
  }

  /**
   * AEAT's whole reply passes through `reshape` before the drain reads it; `delivered` holds the
   * lines of the last reply it handed over.
   */
  function reshaping(
    client: VerifactuClient,
    reshape: (lines: RespuestaLinea[]) => RespuestaLinea[],
  ): { client: VerifactuClient; delivered: RespuestaLinea[] } {
    const delivered: RespuestaLinea[] = [];
    return {
      delivered,
      client: {
        submit: async (cabecera, registros) => {
          const respuesta = await client.submit(cabecera, registros);
          delivered.splice(0, delivered.length, ...reshape(respuesta.RespuestaLinea));
          return { ...respuesta, RespuestaLinea: [...delivered] };
        },
        consultar: (...args) => client.consultar(...args),
      },
    };
  }

  /** A line naming no record of any envío, and no operation. */
  const strayLine: RespuestaLinea = {
    IDFactura: {
      IDEmisorFactura: "B99999999",
      NumSerieFactura: "STRAY/1",
      FechaExpedicionFactura: "01-07-2026",
    },
    RefExterna: "not-ours",
    EstadoRegistro: "Incorrecto",
    CodigoErrorRegistro: 1100,
    DescripcionErrorRegistro: "Campo obligatorio ausente",
  } as RespuestaLinea;

  it("applies the first record's own line and leaves the second unknown when the second's line carries the first's reference", async () => {
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 2 });
    const [rejected, accepted] = seeded.registroIds;
    aeat.reject(seeded.facturaKeys[0]!, 1100, "Campo obligatorio ausente");
    const acceptedLineMisnamed = rewritingLines(aeat.client(), (linea) =>
      linea.RefExterna === accepted ? { ...linea, RefExterna: rejected } : linea,
    );

    const result = await drain(deps(acceptedLineMisnamed), FIRST);

    const csv = expect.any(String);
    expect(await envioOf(rejected!)).toMatchObject({ estado: "rechazado", incidencia: true });
    expect(await envioOf(accepted!)).toMatchObject({
      estado: "pendiente",
      incidencia: true,
      proximo_intento_en: new Date(FIRST.getTime() + backoffMs(1)).toISOString(),
    });
    expect(result.recordsAccepted).toBe(0);
    expect(result.recordsHalted).toBe(1);
    expect(await unknownParamsOf(accepted!)).toEqual([
      {
        registroId: accepted,
        estado: null,
        codigo: null,
        mensaje: null,
        csv,
        operacionEnviada: "Alta",
        identidadEnviada: asParams(idOf(seeded.facturaKeys[1]!)),
        lineaRespuesta: {
          refExterna: rejected,
          tipoOperacion: "Alta",
          ...asParams(idOf(seeded.facturaKeys[1]!)),
          estado: "Correcto",
          codigo: null,
          mensaje: null,
        },
      },
    ]);
    expect(await incidentCodes()).toEqual([
      "fiscal.estado_desconocido",
      "fiscal.registro_rechazado",
    ]);
    expect((await cases()).map((c) => [c.registroId, c.cause])).toEqual([
      [rejected, "fiscal.registro_rechazado"],
    ]);
  });

  it("applies neither line of a pair AEAT answered in the other order", async () => {
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 2 });
    const [first, second] = seeded.registroIds;
    const swapped = reshaping(aeat.client(), (lines) => [...lines].reverse());

    const result = await drain(deps(swapped.client), FIRST);

    expect(result.recordsAccepted).toBe(0);
    const [secondLine, firstLine] = swapped.delivered;
    expect(firstLine!.RefExterna).toBe(first);
    for (const [id, other] of [
      [first!, secondLine!],
      [second!, firstLine!],
    ] as const) {
      expect(await envioOf(id)).toMatchObject({ estado: "pendiente", incidencia: true });
      expect(await unknownParamsOf(id)).toEqual([
        expect.objectContaining({ lineaRespuesta: lineParams(other) }),
      ]);
    }
  });

  it("applies only the line still at its record's position when AEAT swapped the first two of three, and sends the other two again at their retry", async () => {
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 3 });
    const [first, second, third] = seeded.registroIds;
    const real = aeat.client();
    const partlyReordered = reshaping(real, ([a, b, c]) => [b!, a!, c!]);

    const result = await drain(deps(partlyReordered.client), FIRST);

    const [secondLine, firstLine, thirdLine] = partlyReordered.delivered;
    expect([firstLine!.RefExterna, secondLine!.RefExterna, thirdLine!.RefExterna]).toEqual([
      first,
      second,
      third,
    ]);
    for (const [id, other] of [
      [first!, secondLine!],
      [second!, firstLine!],
    ] as const) {
      expect(await envioOf(id)).toMatchObject({ estado: "pendiente", incidencia: true });
      expect(await unknownParamsOf(id)).toEqual([
        expect.objectContaining({ lineaRespuesta: lineParams(other) }),
      ]);
    }
    expect(await envioOf(third!)).toMatchObject({ estado: "aceptado", incidencia: false });
    expect(result.recordsAccepted).toBe(1);
    expect(await incidentsCoded("fiscal.respuesta_descuadrada")).toEqual([]);
    const wire = recording(real);

    await drain(deps(wire.client), new Date(FIRST.getTime() + backoffMs(1)));

    expect(wire.sent).toEqual([[first, second]]);
  });

  it.each([
    ["one line fewer than the records sent", 3, (lines: RespuestaLinea[]) => lines.slice(0, 2)],
    [
      "one line more than the records sent, naming no record",
      2,
      (lines: RespuestaLinea[]) => [...lines, strayLine],
    ],
    [
      "one line more than the records sent, a copy of the first",
      2,
      (lines: RespuestaLinea[]) => [...lines, lines[0]!],
    ],
    ["no lines at all", 2, () => []],
  ] as const)(
    "applies no line, and keeps the reply's lines once, when the reply holds %s",
    async (_label, count, reshape) => {
      const aeat = fakeAeat();
      const seeded = await seedPendingEnvios(suite.db, { count });
      const reply = reshaping(aeat.client(), reshape);

      const result = await drain(deps(reply.client), FIRST);

      expect(result.recordsAccepted).toBe(0);
      expect(result.recordsHalted).toBe(0);
      const lineasEnRespuesta = reply.delivered.length;
      expect(lineasEnRespuesta).not.toBe(count);
      for (const [i, id] of seeded.registroIds.entries()) {
        expect(await envioOf(id)).toMatchObject({
          estado: "pendiente",
          incidencia: true,
          proximo_intento_en: new Date(FIRST.getTime() + backoffMs(1)).toISOString(),
        });
        expect(await unknownParamsOf(id)).toEqual([
          {
            registroId: id,
            estado: null,
            codigo: null,
            mensaje: null,
            csv: expect.any(String),
            operacionEnviada: "Alta",
            identidadEnviada: asParams(idOf(seeded.facturaKeys[i]!)),
            lineasEnRespuesta,
          },
        ]);
      }
      expect(await incidentsCoded("fiscal.respuesta_descuadrada")).toEqual([
        {
          sale_id: await saleOf(seeded.registroIds[0]!),
          severity: "warning",
          params: {
            registroIds: seeded.registroIds,
            csv: expect.any(String),
            lineasRespuesta: reply.delivered.map(lineParams),
          },
        },
      ]);
      expect((await incidentCodes()).filter((c) => c !== "fiscal.estado_desconocido")).toEqual([
        "fiscal.respuesta_descuadrada",
      ]);
      expect(await cases()).toEqual([]);
    },
  );

  it("keeps only the first mismatched reply's lines while its incident is open", async () => {
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 1 });
    const [only] = seeded.registroIds;
    await drain(deps(reshaping(aeat.client(), () => []).client), FIRST);
    const retry = new Date(FIRST.getTime() + backoffMs(1));

    const second = reshaping(aeat.client(), (lines) => [...lines, strayLine]);
    await drain(deps(second.client), retry);

    expect(second.delivered).toHaveLength(2);
    expect(await envioOf(only!)).toMatchObject({
      estado: "pendiente",
      proximo_intento_en: new Date(retry.getTime() + backoffMs(2)).toISOString(),
    });
    expect(await incidentsCoded("fiscal.respuesta_descuadrada")).toEqual([
      expect.objectContaining({
        params: expect.objectContaining({ lineasRespuesta: [] }),
      }),
    ]);
  });

  it.each([
    ["issuer NIF", { IDEmisorFactura: "B00000000" }],
    ["invoice number", { NumSerieFactura: "OTHER/1" }],
    ["issue date", { FechaExpedicionFactura: "19-07-2026" }],
  ])(
    "leaves a record unknown when the line at its position names another invoice by %s",
    async (_field, differs) => {
      const aeat = fakeAeat();
      const seeded = await seedPendingEnvios(suite.db, { count: 2 });
      const [mismatched, matched] = seeded.registroIds;
      const client = rewritingLines(aeat.client(), (linea) =>
        linea.RefExterna === mismatched
          ? { ...linea, IDFactura: { ...linea.IDFactura, ...differs } }
          : linea,
      );

      const result = await drain(deps(client), FIRST);

      expect(await envioOf(mismatched!)).toMatchObject({ estado: "pendiente", incidencia: true });
      expect(await envioOf(matched!)).toMatchObject({ estado: "aceptado", incidencia: false });
      expect(result.recordsAccepted).toBe(1);
      expect(await unknownParamsOf(mismatched!)).toEqual([
        {
          registroId: mismatched,
          estado: null,
          codigo: null,
          mensaje: null,
          csv: expect.any(String),
          operacionEnviada: "Alta",
          identidadEnviada: asParams(idOf(seeded.facturaKeys[0]!)),
          lineaRespuesta: expect.objectContaining({
            refExterna: mismatched,
            ...asParams({ ...idOf(seeded.facturaKeys[0]!), ...differs }),
            estado: "Correcto",
          }),
        },
      ]);
      expect(await cases()).toEqual([]);
    },
  );

  it.each([
    ["a reference outside this envío", "not-in-this-batch"],
    ["no reference at all", undefined],
  ])(
    "leaves a record unknown when the line at its position names its invoice but carries %s",
    async (_label, refExterna) => {
      const aeat = fakeAeat();
      const seeded = await seedPendingEnvios(suite.db, { count: 2 });
      const [matched, unreferenced] = seeded.registroIds;
      const client = rewritingLines(aeat.client(), (linea) =>
        linea.RefExterna === unreferenced ? { ...linea, RefExterna: refExterna } : linea,
      );

      const result = await drain(deps(client), FIRST);

      expect(await envioOf(unreferenced!)).toMatchObject({ estado: "pendiente", incidencia: true });
      expect(await envioOf(matched!)).toMatchObject({ estado: "aceptado" });
      expect(result.recordsAccepted).toBe(1);
      expect(await unknownParamsOf(unreferenced!)).toEqual([
        expect.objectContaining({
          identidadEnviada: asParams(idOf(seeded.facturaKeys[1]!)),
          lineaRespuesta: expect.objectContaining({
            refExterna: refExterna ?? null,
            ...asParams(idOf(seeded.facturaKeys[1]!)),
          }),
        }),
      ]);
    },
  );

  it.each([
    ["an identical copy", "Correcto"],
    ["a copy saying Incorrecto", "Incorrecto"],
  ] as const)(
    "applies a record's own line and consults no other, when the next record's line is %s of it",
    async (_label, estado) => {
      const aeat = fakeAeat();
      const seeded = await seedPendingEnvios(suite.db, { count: 2 });
      const [applied, unknown] = seeded.registroIds;
      const reply = reshaping(aeat.client(), ([own]) => [
        own!,
        { ...own!, EstadoRegistro: estado },
      ]);

      const result = await drain(deps(reply.client), FIRST);

      expect(await envioOf(applied!)).toMatchObject({ estado: "aceptado", incidencia: false });
      expect(result.recordsAccepted).toBe(1);
      expect(await envioOf(unknown!)).toMatchObject({ estado: "pendiente", incidencia: true });
      expect(await unknownParamsOf(unknown!)).toEqual([
        expect.objectContaining({ lineaRespuesta: lineParams(reply.delivered[1]!) }),
      ]);
      expect(await incidentCodes()).toEqual(["fiscal.estado_desconocido"]);
    },
  );

  it("sends no later record of a chain whose record was left unknown by a mismatched line until that record's retry", async () => {
    const aeat = fakeAeat();
    const seeded = await seedPendingEnvios(suite.db, { count: 2 });
    const [mismatched, matched] = seeded.registroIds;
    const real = aeat.client();
    const client = rewritingLines(real, (linea) =>
      linea.RefExterna === mismatched
        ? { ...linea, IDFactura: { ...linea.IDFactura, NumSerieFactura: "OTHER/1" } }
        : linea,
    );
    await drain(deps(client), FIRST);
    expect((await envioOf(matched!)).estado).toBe("aceptado");
    const later = await appendPendingAlta(suite.db, seeded, 3);
    const wire = recording(real);

    await drain(deps(wire.client), SECOND);
    expect(wire.sent).toEqual([]);

    await drain(deps(wire.client), new Date(FIRST.getTime() + backoffMs(1)));
    expect(wire.sent).toEqual([[mismatched, later.registroId]]);
  });

  /**
   * Answers through the real client and its XML parser: each line keeps the reference and invoice
   * the fake AEAT gave it, says `Correcto`, and carries `operacion` as its `Operacion` element.
   */
  function answeringWith(real: VerifactuClient, operacion: string): VerifactuClient {
    return {
      submit: async (cabecera, registros) => {
        const respuesta = await real.submit(cabecera, registros);
        const lineas = respuesta.RespuestaLinea.map(
          ({ IDFactura: id, RefExterna }) =>
            `<RespuestaLinea><IDFactura><IDEmisorFactura>${id.IDEmisorFactura}</IDEmisorFactura>` +
            `<NumSerieFactura>${id.NumSerieFactura}</NumSerieFactura>` +
            `<FechaExpedicionFactura>${id.FechaExpedicionFactura}</FechaExpedicionFactura>` +
            `</IDFactura>${operacion}<RefExterna>${RefExterna}</RefExterna>` +
            `<EstadoRegistro>Correcto</EstadoRegistro></RespuestaLinea>`,
        );
        const xml =
          `<Envelope><Body><RespuestaRegFactuSistemaFacturacion><CSV>${respuesta.CSV}</CSV>` +
          `<EstadoEnvio>Correcto</EstadoEnvio><TiempoEsperaEnvio>5</TiempoEsperaEnvio>` +
          `${lineas.join("")}</RespuestaRegFactuSistemaFacturacion></Body></Envelope>`;
        return createClient({
          endpoint: "https://aeat.invalid/",
          fetch: async () => new Response(xml),
        }).submit(cabecera, registros);
      },
      consultar: (...args) => real.consultar(...args),
    };
  }

  const tipo = (tipoOperacion: string) =>
    `<Operacion><TipoOperacion>${tipoOperacion}</TipoOperacion></Operacion>`;

  /** One record waiting to be sent as `operation`: a fresh alta, or the anulación of a filed one. */
  async function waitingAs(
    aeat: ReturnType<typeof fakeAeat>,
    operation: "Alta" | "Anulacion",
  ): Promise<{ id: string; now: Date; facturaKey: string }> {
    const seeded = await seedPendingEnvios(suite.db, { count: 1 });
    const [original] = seeded.registroIds;
    const facturaKey = seeded.facturaKeys[0]!;
    if (operation === "Alta") return { id: original!, now: FIRST, facturaKey };
    await drain(deps(aeat.client()), FIRST);
    expect((await envioOf(original!)).estado).toBe("aceptado");
    const id = await appendCancellation(suite.db, original!, 2);
    return { id, now: SECOND, facturaKey };
  }

  it.each([
    ["registration", "Alta", "Anulacion"],
    ["cancellation", "Anulacion", "Alta"],
    ["registration", "Alta", "Modificacion"],
  ] as const)(
    "leaves a %s unknown when the line at its position names an operation other than the one sent (%s → %s)",
    async (_kind, sent, answered) => {
      const aeat = fakeAeat();
      const { id, now, facturaKey } = await waitingAs(aeat, sent);

      const result = await drain(deps(answeringWith(aeat.client(), tipo(answered))), now);

      expect(await envioOf(id)).toMatchObject({
        estado: "pendiente",
        incidencia: true,
        proximo_intento_en: new Date(now.getTime() + backoffMs(1)).toISOString(),
      });
      expect(result.recordsAccepted).toBe(0);
      expect(await unknownParamsOf(id)).toEqual([
        {
          registroId: id,
          estado: null,
          codigo: null,
          mensaje: null,
          csv: expect.any(String),
          operacionEnviada: sent,
          identidadEnviada: asParams(idOf(facturaKey)),
          lineaRespuesta: {
            refExterna: id,
            tipoOperacion: answered,
            ...asParams(idOf(facturaKey)),
            estado: "Correcto",
            codigo: null,
            mensaje: null,
          },
        },
      ]);
      expect(await incidentCodes()).toEqual(["fiscal.estado_desconocido"]);
      expect(await cases()).toEqual([]);
    },
  );

  it.each([
    ["registration whose line states Alta", "Alta", tipo("Alta")],
    ["cancellation whose line states Anulacion", "Anulacion", tipo("Anulacion")],
    ["registration whose line has no Operacion", "Alta", ""],
    [
      "registration whose Operacion has no TipoOperacion",
      "Alta",
      "<Operacion><Subsanacion>N</Subsanacion></Operacion>",
    ],
  ] as const)("applies the line of a %s", async (_label, sent, operacion) => {
    const aeat = fakeAeat();
    const { id, now } = await waitingAs(aeat, sent);

    const result = await drain(deps(answeringWith(aeat.client(), operacion)), now);

    expect(await envioOf(id)).toMatchObject({ estado: "aceptado", incidencia: false });
    expect(result.recordsAccepted).toBe(1);
    expect(await incidentCodes()).toEqual([]);
  });
});
