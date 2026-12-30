import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { recordSale } from "@waitron/core";
import { invoiceSeries, withTransaction, type Database } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { hashPin, registerModulePermissions, startManagementSession } from "@waitron/identity";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { seriesCodesFor, seriesId as brandSeriesId, type SeriesCodes } from "@waitron/shared";
import { openBackupQuery, type BackupQuery } from "@waitron/store";
import { seedTaxpayerWithSif, type SeededNodeWithSif } from "../test/fixtures.js";
import { setFreshManagementSignIn } from "../test/fresh-management-sign-in.js";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { registerSif } from "../test/sif-fixture.js";
import { refusedWithCaseOpen, saleInput, steadyClock } from "../test/write-path-fixtures.js";
import { VerifactuBackend } from "./backend.js";
import { verifyBackupFiscalChains } from "./backup-verification-chain.js";
import { appendToChain } from "./chain.js";
import { checkFiscalChains } from "./handover-chain-check.js";
import { FISCAL_PERMISSIONS } from "./permissions.js";
import { mountRecordRemedies } from "./record-remedy-routes.js";
import { softwareVersion } from "./software-identity.js";
import { altaFor, seedSale, TEST_NIF, TEST_SISTEMA } from "./testing/seed.js";

const barA = useVenueDb({ migrations: TEST_MIGRATIONS });
const barB = useVenueDb({ migrations: TEST_MIGRATIONS });

type Bases = readonly { code: string; purpose: string }[];

const basesOf = (codes: SeriesCodes): Bases => [
  { code: codes.fullSeriesCode, purpose: "full" },
  { code: codes.fullCorrectiveSeriesCode, purpose: "full_corrective" },
  { code: codes.seriesCode, purpose: "standard" },
  { code: codes.correctiveSeriesCode, purpose: "corrective" },
];
const PLAIN = basesOf(seriesCodesFor(""));
const B2 = basesOf(seriesCodesFor("B2"));

// As `main` stored it for box 0FY3V before codes could carry a prefix.
const PLAIN_BLOCK =
  '{"NombreRazon":"Waitron SL","NIF":"89890001K","NombreSistemaInformatico":"Waitron","IdSistemaInformatico":"WT",' +
  `"Version":"${softwareVersion()}","NumeroInstalacion":"0FY3V",` +
  '"TipoUsoPosibleSoloVerifactu":"S","TipoUsoPosibleMultiOT":"N","IndicadorMultiplesOT":"N"}';

const seedVenue = (db: Database) => seedTaxpayerWithSif(db, { nif: TEST_NIF });

/** Opens installation `number` on the box, with its own receipt series. */
async function install(
  db: Database,
  seeded: SeededNodeWithSif,
  number: string,
  bases?: Bases,
): Promise<SeededNodeWithSif & { sifId: string }> {
  return withTransaction(db, async (tx) => {
    const sif = await registerSif(tx, {
      nodeId: seeded.nodeId,
      nif: TEST_NIF,
      idSistemaInformatico: "WT",
      numeroInstalacion: number,
      bases,
    });
    const receipts = bases?.find(({ purpose }) => purpose === "standard")?.code ?? "A";
    const [series] = await tx
      .insert(invoiceSeries)
      .values({ nodeId: seeded.nodeId, code: `${receipts}-${number}` })
      .returning({ id: invoiceSeries.id });
    return { ...seeded, seriesId: brandSeriesId(series!.id), sifId: sif.id };
  });
}

async function sell(db: Database, box: SeededNodeWithSif) {
  const backend = new VerifactuBackend({
    deploymentEnvironment: "preproduction",
    clock: steadyClock,
    db,
  });
  return withTransaction(db, (tx) => recordSale(tx, backend, saleInput(box)));
}

const filed = (db: Database) =>
  db.all<{ kind: string; invoice: string; box: string }>(sql`
    select tipo_registro as kind, num_serie_factura as invoice,
      json_extract(sistema_informatico, '$.NumeroInstalacion') as box
    from verifactu_records order by secuencia`);

/** Runs `check` on two readers of one backup of `db`. */
async function withBackup<T>(
  db: Database,
  check: (before: BackupQuery, after: BackupQuery) => Promise<T>,
): Promise<T> {
  const directory = await mkdtemp(join(tmpdir(), "waitron-filed-installation-"));
  try {
    const [{ file }] = db.all<{ file: string }>(sql`pragma database_list`) as [{ file: string }];
    const source = new DatabaseSync(file, { readOnly: true });
    try {
      await backup(source, join(directory, "copy.db"));
    } finally {
      source.close();
    }
    const before = await openBackupQuery(join(directory, "copy.db"));
    try {
      const after = await openBackupQuery(join(directory, "copy.db"));
      try {
        return await check(before.query, after.query);
      } finally {
        await after.close();
      }
    } finally {
      await before.close();
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/** Adds a correctly hashed record naming the box `number`. */
async function appendNaming(
  db: Database,
  box: SeededNodeWithSif & { sifId: string },
  number: string,
) {
  const saleId = await seedSale(db, box, 900);
  const pending = altaFor(box, saleId, 900, 1, "preproduction");
  pending.input.SistemaInformatico = { ...TEST_SISTEMA, NumeroInstalacion: number };
  await withTransaction(db, (tx) => appendToChain(tx, box.nodeId, pending));
}

/** A box whose older installation has no prefix and whose present one has B2, with one refused
 * invoice of the older one, remedied by `kind`. */
async function remedyOlderInvoice(kind: "record-correction" | "absent-original-cancellation") {
  const db = barA.db;
  const seeded = await seedVenue(db);
  const { saleId } = await sell(db, await install(db, seeded, "0FY3V", PLAIN));
  await install(db, seeded, "0FY9A", B2);
  const instant = new Date("2026-03-01T14:00:00Z");
  registerModulePermissions(FISCAL_PERMISSIONS);
  const { token, recordId } = await withTransaction(db, async (tx) => {
    const { recordId } = await refusedWithCaseOpen(tx, saleId, instant, 1161);
    const [person] = await seedPersons(tx, {
      displayName: "Administrator",
      role: "admin",
      pinHash: hashPin("2468"),
    });
    const { token } = await startManagementSession(tx, {
      method: "password",
      personId: person!.id,
    });
    await setFreshManagementSignIn(tx, token);
    return { token, recordId };
  });
  const app = new Hono();
  mountRecordRemedies(
    app,
    {
      db,
      recordGeneration: {
        nodeId: seeded.nodeId,
        environment: "preproduction",
        clock: { ...steadyClock, now: () => ({ ...steadyClock.now(), instant }) },
        requireClockConfirmed: () => {},
        requireWritable: () => {},
      },
    },
    () => {},
    new Set([kind]),
  );
  const response = await app.request("/management-api/fiscal-records/remedy", {
    method: "POST",
    headers: { cookie: `${MANAGEMENT_COOKIE}=${token}`, "content-type": "application/json" },
    body: JSON.stringify({
      kind,
      caseRegistroId: recordId,
      registroId: recordId,
      actionKey: "remedy",
      reason: "Refused invoice of the older installation",
      ...(kind === "record-correction" && { facts: { description: "Corrected description" } }),
    }),
  });
  expect(await response.json()).toMatchObject({ registroId: expect.any(String) });
  return db;
}

describe("the box number a record files", () => {
  it("two venues in one minute file 0FY3V and B2-0FY3V", async () => {
    await sell(barA.db, await install(barA.db, await seedVenue(barA.db), "0FY3V", PLAIN));
    await sell(barB.db, await install(barB.db, await seedVenue(barB.db), "0FY3V", B2));

    expect(filed(barA.db)).toEqual([{ kind: "alta", invoice: "S-0FY3V/1", box: "0FY3V" }]);
    expect(filed(barB.db)).toEqual([{ kind: "alta", invoice: "B2-S-0FY3V/1", box: "B2-0FY3V" }]);
    expect(
      barB.db.all(
        sql`select numero_instalacion as stored from verifactu_identities where revocado_en is null`,
      ),
    ).toEqual([{ stored: "0FY3V" }]);
  });

  it.each([
    ["no codes kept", undefined],
    ["S, F, SR and FR", PLAIN],
    ["bar-S and its three", basesOf(seriesCodesFor("bar"))],
    ["B2 on three of the four", B2.map((b) => (b.purpose === "full" ? { ...b, code: "F" } : b))],
    ["a fifth code", [{ code: "X", purpose: "standard" }, ...B2]],
    ["one code missing", B2.slice(1)],
  ])(
    "without a prefix the stored `sistema_informatico` block is byte for byte the same (%s)",
    async (_label, bases) => {
      await sell(barA.db, await install(barA.db, await seedVenue(barA.db), "0FY3V", bases));

      expect(barA.db.all(sql`select sistema_informatico as block from verifactu_records`)).toEqual([
        { block: PLAIN_BLOCK },
      ]);
    },
  );

  it.each([
    ["record-correction", "alta"],
    ["absent-original-cancellation", "anulacion"],
  ] as const)(
    "a remedy for the older one's invoice files B2-<present minute> and keeps the invoice's own number (%s)",
    async (remedy, kind) => {
      expect(filed(await remedyOlderInvoice(remedy))).toEqual([
        { kind: "alta", invoice: "S-0FY3V/1", box: "0FY3V" },
        { kind, invoice: "S-0FY3V/1", box: "B2-0FY9A" },
      ]);
    },
  );
});

describe("checking the box number of stored records", () => {
  it("a backup of a prefixed box verifies", async () => {
    const box = await install(barB.db, await seedVenue(barB.db), "0FY3V", B2);
    await sell(barB.db, box);
    await sell(barB.db, box);

    expect(await withBackup(barB.db, verifyBackupFiscalChains)).toBe(true);
  });

  it("that box's backup verifies, the older records as 0FY3V and the remedy as B2", async () => {
    const db = await remedyOlderInvoice("record-correction");

    expect(await withBackup(db, verifyBackupFiscalChains)).toBe(true);
  });

  it("a handover's chain check accepts a prefixed box", async () => {
    await sell(barB.db, await install(barB.db, await seedVenue(barB.db), "0FY3V", B2));

    expect(await withBackup(barB.db, checkFiscalChains)).toBe("ok");
  });

  it.each([
    ["a prefixed box naming 0FY3V", B2, "0FY3V", "B2-0FY3V"],
    ["a prefixed box naming B3-0FY3V", B2, "B3-0FY3V", "B2-0FY3V"],
    ["a box without a prefix naming B2-0FY3V", PLAIN, "B2-0FY3V", "0FY3V"],
  ])(
    "a handover's and a backup's chain check refuse a wrong box number: %s",
    async (_label, bases, wrong, right) => {
      const check = (db: Database) =>
        withBackup(db, async (before, after) => [
          await checkFiscalChains(before),
          await verifyBackupFiscalChains(before, after),
        ]);
      const good = await install(barA.db, await seedVenue(barA.db), "0FY3V", bases);
      await appendNaming(barA.db, good, right);
      const bad = await install(barB.db, await seedVenue(barB.db), "0FY3V", bases);
      await appendNaming(barB.db, bad, wrong);

      expect(await check(barA.db)).toEqual(["ok", true]);
      expect(await check(barB.db)).toEqual(["broken", false]);
    },
  );
});
