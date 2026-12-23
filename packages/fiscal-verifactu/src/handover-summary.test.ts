import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { liveBackupQuery } from "@waitron/db";
import { archiveTo, openBackupQuery, type BackupQuery } from "@waitron/store";
import { fiscalHoldings, type ChainHolding } from "./handover-holdings.js";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { appendToChain } from "./chain.js";
import {
  summariseChains,
  VERIFACTU_HANDOVER,
  type ChainSummary,
  ENVIO_STATES,
} from "./handover-summary.js";
import { registerSif } from "../test/sif-fixture.js";
import type { CanonicalValue } from "@waitron/membership";
import { altaFor, seedNode, seedSale, type SeededNode } from "./testing/seed.js";

const suite = useVenueDb({ migrations: TEST_MIGRATIONS });
let directory: string | undefined;

afterEach(async () => {
  if (directory !== undefined) await rm(directory, { recursive: true, force: true });
  directory = undefined;
});

async function append(node: SeededNode, invoiceNumber: number) {
  const sale = await seedSale(suite.db, node, invoiceNumber);
  return suite.db.transaction((tx) =>
    appendToChain(tx, node.nodeId, altaFor(node, sale, invoiceNumber, invoiceNumber)),
  );
}

async function copy(): Promise<string> {
  directory ??= await mkdtemp(join(tmpdir(), "waitron-handover-summary-"));
  const target = join(directory, `copy-${Date.now()}-${Math.random()}.db`);
  await archiveTo(suite.db, target);
  return target;
}

async function summarise(path?: string): Promise<ChainSummary[]> {
  const opened = await openBackupQuery(path ?? (await copy()));
  try {
    return await summariseChains(opened.query);
  } finally {
    await opened.close();
  }
}

function records(nodeId: string) {
  return suite.db.all<{ id: string; huella: string; secuencia: number; sif_id: string }>(
    sql`select id, huella, secuencia, sif_id from verifactu_records where node_id = ${nodeId} order by secuencia`,
  );
}

const TIME = "2026-07-20T17:20:00.000Z";

async function envio(
  registroId: string,
  estado: string,
  {
    csv = null,
    codigoError = null,
    mensajeError = null,
    enviadoEn = null,
    confirmadoEn = null,
  }: {
    csv?: string | null;
    codigoError?: string | null;
    mensajeError?: string | null;
    enviadoEn?: string | null;
    confirmadoEn?: string | null;
  } = {},
) {
  await suite.db.execute(
    sql`insert into verifactu_submissions (
      registro_id, estado, proximo_intento_en, csv, codigo_error, mensaje_error, enviado_en, confirmado_en
    ) values (
      ${registroId}, ${estado}, ${TIME}, ${csv}, ${codigoError}, ${mensajeError},
      ${enviadoEn}, ${confirmadoEn}
    )`,
  );
  return [registroId, estado, csv, codigoError, mensajeError, enviadoEn, confirmadoEn];
}

function submissionsHash(submissions: (string | null)[][]) {
  const sorted = [...submissions].sort((x, y) => (x[0]! < y[0]! ? -1 : 1));
  return createHash("sha256").update(JSON.stringify(sorted)).digest("hex");
}

function sifFields(sifId: string) {
  const [row] = suite.db.all<{ id_sistema_informatico: string; numero_instalacion: string }>(
    sql`select id_sistema_informatico, numero_instalacion from verifactu_identities where id = ${sifId}`,
  );
  return {
    idSistemaInformatico: row!.id_sistema_informatico,
    numeroInstalacion: row!.numero_instalacion,
  };
}

const noEnvios = {
  pendiente: 0,
  enviando: 0,
  aceptado: 0,
  aceptado_con_errores: 0,
  rechazado: 0,
  detenido: 0,
  retenido: 0,
};

describe("summariseChains", () => {
  it("two chains on two nodes are summarised apart, head by secuencia not invoice number", async () => {
    const first = await seedNode(suite.db, "First");
    const second = await seedNode(suite.db, "Second");
    await append(first, 9);
    await append(first, 3);
    await append(second, 20);
    await append(second, 11);
    await seedNode(suite.db, "Never traded");
    const [a1, a2] = records(first.nodeId);
    const [b1, b2] = records(second.nodeId);
    const submissionsA = [
      await envio(a1!.id, "aceptado", { csv: "csv-first", confirmadoEn: TIME }),
      await envio(a2!.id, "enviando", { enviadoEn: TIME }),
    ];
    const submissionsB = [
      await envio(b1!.id, "rechazado", { codigoError: "1100", mensajeError: "Refused" }),
      await envio(b2!.id, "enviando", { enviadoEn: TIME }),
    ];

    const summaries = await summarise();

    const expected = [
      {
        ...sifFields(first.sifId),
        nodeId: first.nodeId,
        sifId: first.sifId,
        count: 2,
        headRegistroId: a2!.id,
        headHuella: a2!.huella,
        envios: { ...noEnvios, aceptado: 1, enviando: 1 },
        submissionsSha256: submissionsHash(submissionsA),
        enviandoIds: [a2!.id],
      },
      {
        ...sifFields(second.sifId),
        nodeId: second.nodeId,
        sifId: second.sifId,
        count: 2,
        headRegistroId: b2!.id,
        headHuella: b2!.huella,
        envios: { ...noEnvios, rechazado: 1, enviando: 1 },
        submissionsSha256: submissionsHash(submissionsB),
        enviandoIds: [b2!.id],
      },
    ].sort((x, y) => (x.nodeId < y.nodeId ? -1 : 1));
    expect(a2!.secuencia).toBe(b2!.secuencia);
    expect(summaries).toEqual(expected);
    expect(typeof summaries[0]!.count).toBe("number");
    expect(JSON.parse(JSON.stringify(summaries))).toEqual(summaries);
  });

  it("a chain whose SIF was revoked and replaced is two entries", async () => {
    const node = await seedNode(suite.db, "Replaced");
    await append(node, 1);
    await append(node, 2);
    const replacement = await suite.db.transaction((tx) =>
      registerSif(tx, {
        nodeId: node.nodeId,
        nif: "89890001K",
        idSistemaInformatico: "WT",
        numeroInstalacion: "second",
      }),
    );
    await append(node, 3);
    const rows = records(node.nodeId);
    const oldSubmission = await envio(rows[0]!.id, "aceptado", { csv: "csv-old" });
    const newSubmission = await envio(rows[2]!.id, "enviando", { enviadoEn: TIME });

    const summaries = await summarise();

    const expected = [
      {
        ...sifFields(node.sifId),
        nodeId: node.nodeId,
        sifId: node.sifId,
        count: 2,
        headRegistroId: rows[1]!.id,
        headHuella: rows[1]!.huella,
        envios: { ...noEnvios, aceptado: 1 },
        submissionsSha256: submissionsHash([oldSubmission]),
        enviandoIds: [],
      },
      {
        idSistemaInformatico: "WT",
        numeroInstalacion: "second",
        nodeId: node.nodeId,
        sifId: replacement.id,
        count: 1,
        headRegistroId: rows[2]!.id,
        headHuella: rows[2]!.huella,
        envios: { ...noEnvios, enviando: 1 },
        submissionsSha256: submissionsHash([newSubmission]),
        enviandoIds: [rows[2]!.id],
      },
    ].sort((x, y) => (x.sifId < y.sifId ? -1 : 1));
    expect(rows.map((row) => row.sif_id)).toEqual([node.sifId, node.sifId, replacement.id]);
    expect(summaries).toEqual(expected);
  });

  it("counts each submission state, lists the ones being sent and hashes the delivery rows", async () => {
    const node = await seedNode(suite.db, "States");
    const states = Object.keys(noEnvios);
    for (let i = 0; i < states.length + 1; i++) await append(node, i + 1);
    const rows = records(node.nodeId);
    const estados = [...states, "enviando"];
    const submissions = [];
    for (const [i, row] of rows.entries())
      submissions.push(
        await envio(row.id, estados[i]!, estados[i] === "aceptado" ? { csv: "csv-a" } : {}),
      );

    const [summary] = await summarise();

    expect(summary!.envios).toEqual({
      pendiente: 1,
      enviando: 2,
      aceptado: 1,
      aceptado_con_errores: 1,
      rechazado: 1,
      detenido: 1,
      retenido: 1,
    });
    expect(summary!.enviandoIds).toEqual([rows[1]!.id, rows[7]!.id].sort());
    expect(summary!.submissionsSha256).toBe(submissionsHash(submissions));

    await suite.db.execute(
      sql`update verifactu_submissions set csv = 'csv-b' where registro_id = ${rows[2]!.id}`,
    );
    const [changed] = await summarise();
    expect(changed!.submissionsSha256).not.toBe(summary!.submissionsSha256);
  });

  it("refuses a copy holding an envio state it does not know", async () => {
    const node = await seedNode(suite.db, "Odd");
    await append(node, 1);
    const [row] = records(node.nodeId);
    await suite.db.execute(
      sql`insert into verifactu_submissions (registro_id, estado, proximo_intento_en) values (${row!.id}, 'pendiente', '2026-07-20T17:20:00.000Z')`,
    );
    const path = await copy();
    const db = new DatabaseSync(path);
    try {
      db.exec("pragma ignore_check_constraints = on");
      db.exec("update verifactu_submissions set estado = 'perdido'");
    } finally {
      db.close();
    }
    await expect(summarise(path)).rejects.toThrow(/perdido/);
  });

  it("adding one record changes count, head and huella", async () => {
    const node = await seedNode(suite.db, "Grows");
    await append(node, 1);
    const [before] = await summarise();
    await append(node, 2);
    const [after] = await summarise();
    expect(after!.count).toBe(before!.count + 1);
    expect(after!.headRegistroId).not.toBe(before!.headRegistroId);
    expect(after!.headHuella).not.toBe(before!.headHuella);
  });

  it("writes nothing", async () => {
    const node = await seedNode(suite.db, "Quiet");
    await append(node, 1);
    const path = await copy();
    const digest = () =>
      [path, `${path}-wal`, `${path}-shm`].map((file) =>
        existsSync(file) ? createHash("sha256").update(readFileSync(file)).digest("hex") : null,
      );
    const before = digest();
    const summaries = await summarise(path);
    expect(summaries).toHaveLength(1);
    expect(digest()).toEqual(before);
    expect(before[0]).not.toBeNull();
  });

  it("rejects incomplete query rows instead of signing undefined values", async () => {
    const node = await seedNode(suite.db, "Incomplete");
    await append(node, 1);
    const [record] = records(node.nodeId);
    await envio(record!.id, "enviando");
    const opened = await openBackupQuery(await copy());
    try {
      for (const field of [
        "node_id",
        "sif_id",
        "id_sistema_informatico",
        "numero_instalacion",
        "records",
        "head",
        "id",
        "huella",
        "registro_id",
        "estado",
        "csv",
        "codigo_error",
        "mensaje_error",
        "enviado_en",
        "confirmado_en",
      ]) {
        const incomplete: BackupQuery = {
          async *rows(statement, params) {
            for await (const row of opened.query.rows(statement, params)) {
              const short = { ...row };
              delete short[field];
              yield short;
            }
          },
        };
        await expect(summariseChains(incomplete), field).rejects.toThrow(/incomplete/i);
      }
    } finally {
      await opened.close();
    }
  });

  it("rejects a chain whose head query returns no row", async () => {
    const node = await seedNode(suite.db, "Missing head");
    await append(node, 1);
    const opened = await openBackupQuery(await copy());
    try {
      const incomplete: BackupQuery = {
        async *rows(statement, params) {
          if (statement.startsWith("select id, huella")) return;
          yield* opened.query.rows(statement, params);
        },
      };
      await expect(summariseChains(incomplete)).rejects.toThrow(/head/i);
    } finally {
      await opened.close();
    }
  });

  it("uses every state admitted by the migrated envio CHECK and no other", () => {
    const [row] = suite.db.all<{ sql: string }>(
      sql`select sql from sqlite_schema where type = 'table' and name = 'verifactu_submissions'`,
    );
    const vocabulary = /"verifactu_submissions_estado_ck" CHECK\(.*? in \(([^)]+)\)/s.exec(
      row!.sql,
    );
    expect(vocabulary).not.toBeNull();
    const states = [...vocabulary![1]!.matchAll(/'([^']+)'/g)].map((match) => match[1]);
    expect(states.length).toBeGreaterThan(0);
    expect([...ENVIO_STATES].sort()).toEqual(states.sort());
  });

  it("is the module's handover summary", () => {
    expect(VERIFACTU_HANDOVER.summarise).toBe(summariseChains);
  });
});

describe("the return seat", () => {
  const seat = VERIFACTU_HANDOVER.returnRecords!;

  async function returningNode() {
    const source = await seedNode(suite.db, "Source");
    const other = await seedNode(suite.db, "Other");
    await append(source, 1);
    await append(source, 2);
    await append(other, 3);
    return source;
  }

  it("reads only the returning node's records", async () => {
    const source = await returningNode();
    const batches = await suite.db.transaction((tx) => seat.read(tx, source.nodeId));
    const ids = batches.flatMap((batch) =>
      (batch as { records: { id: string }[] }).records.map((row) => row.id),
    );
    expect(ids.sort()).toEqual(
      records(source.nodeId)
        .map((row) => row.id)
        .sort(),
    );
  });

  it("readOthers answers null without a summary, [] when the main box holds all, and batches of an earlier box's tail", async () => {
    const source = await seedNode(suite.db, "Source");
    const main = await seedNode(suite.db, "Main");
    const earlier = await seedNode(suite.db, "Earlier");
    await append(source, 1);
    await append(main, 2);
    await append(earlier, 3);
    await append(earlier, 4);
    const mainHeld = await fiscalHoldings(liveBackupQuery(suite.db));
    await append(earlier, 5);
    const allHeld = await fiscalHoldings(liveBackupQuery(suite.db));
    const readOthers = (holdings: ChainHolding[] | undefined) =>
      suite.db.transaction((tx) =>
        seat.readOthers!(tx, source.nodeId, main.nodeId, holdings as CanonicalValue | undefined),
      );

    expect(await readOthers(undefined)).toBeNull();
    expect(await readOthers(allHeld)).toEqual([]);
    const batches = (await readOthers(mainHeld))!;
    expect(
      batches.flatMap((batch) =>
        (batch as { records: { node_id: string; secuencia: number }[] }).records.map((row) => [
          row.node_id,
          row.secuencia,
        ]),
      ),
    ).toEqual([[earlier.nodeId, 3]]);
  });

  it("readOthers answers [] without a summary when the box holds no other box's record", async () => {
    const source = await seedNode(suite.db, "Source");
    const main = await seedNode(suite.db, "Main");
    await append(source, 1);
    await append(main, 9);
    const others = await suite.db.transaction((tx) =>
      seat.readOthers!(tx, source.nodeId, main.nodeId, undefined),
    );
    expect(others).toEqual([]);
  });

  it("refuses to receive a batch that is not a returned-records object", async () => {
    const source = await returningNode();
    await expect(
      suite.db.transaction((tx) => seat.receive(tx, source.nodeId, [], new Date(), { own: {} })),
    ).rejects.toMatchObject({ code: "fiscal.return_invalid" });
  });
});
