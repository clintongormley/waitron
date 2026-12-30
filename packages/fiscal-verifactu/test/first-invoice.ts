import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { and, eq, isNull } from "drizzle-orm";
import { expect } from "vitest";
import { recordSale } from "@waitron/core";
import { invoiceSeries, withTransaction, type Database } from "@waitron/db";
import { seriesId, type NodeId } from "@waitron/shared";
import { openBackupQuery, type BackupQuery } from "@waitron/store";
import { VerifactuBackend } from "../src/backend.js";
import { verifyBackupFiscalChains } from "../src/backup-verification-chain.js";
import { verifyBackupFiscalHistory } from "../src/backup-verification-history.js";
import { verifactuRecords } from "../src/schema/verifactu-records.js";
import { runningIdentity } from "../src/software-identity.js";
import { saleInput, steadyClock } from "./write-path-fixtures.js";

/** The four codes of a venue whose invoice numbers start with B2. */
export const B2_CODES = [
  { code: "B2-S", purpose: "standard" },
  { code: "B2-F", purpose: "full" },
  { code: "B2-SR", purpose: "corrective" },
  { code: "B2-FR", purpose: "full_corrective" },
] as const;

/** Runs `check` on a backup of `db`, after running the SQL in `damage` on that copy. */
export async function withBackup<T>(
  db: Database,
  check: (copy: BackupQuery) => Promise<T>,
  damage?: string,
): Promise<T> {
  const directory = await mkdtemp(join(tmpdir(), "waitron-fiscal-backup-"));
  try {
    const path = join(directory, "copy.db");
    await db.archiveTo(path);
    if (damage !== undefined) {
      const copy = new DatabaseSync(path);
      copy.exec(damage);
      copy.close();
    }
    const { query, close } = await openBackupQuery(path);
    try {
      return await check(query);
    } finally {
      await close();
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/**
 * Sells once on `nodeId`'s open installation, named `number`: the invoice and the filed box number
 * both start with B2, and a copy of `db` passes the backup's chain and history checks.
 */
export async function expectFirstB2Invoice(
  db: Database,
  nodeId: NodeId,
  number: string,
  environment: "production" | "preproduction" = "preproduction",
) {
  const s = invoiceSeries;
  const [series] = await db
    .select()
    .from(s)
    .where(and(eq(s.nodeId, nodeId), eq(s.purpose, "standard"), isNull(s.retiredAt)));
  const now = { ...steadyClock.now(), instant: new Date() };
  const clock = { ...steadyClock, now: () => now };
  const identity = runningIdentity(environment);
  const backend = new VerifactuBackend({ deploymentEnvironment: environment, clock, db, identity });
  const sale = saleInput({ nodeId, seriesId: seriesId(series!.id), clock });
  const { saleId } = await withTransaction(db, (tx) => recordSale(tx, backend, sale));
  const sold = await db.select().from(verifactuRecords).where(eq(verifactuRecords.saleId, saleId));
  expect(sold).toMatchObject([
    {
      numSerieFactura: `B2-S-${number}/1`,
      sistemaInformatico: { NumeroInstalacion: `B2-${number}` },
      primerRegistro: true,
    },
  ]);

  await withBackup(db, async (copy) => {
    expect(await verifyBackupFiscalChains(copy, copy)).toBe(true);
    const history = await verifyBackupFiscalHistory({
      before: copy,
      after: copy,
      entries: { read: async () => null },
      source: { nodeId, environment, createdAt: now.instant.toISOString() },
      sourceSchema: 1,
      targetSchema: 1,
      signal: new AbortController().signal,
    });
    expect(history.status).toBe("passed");
  });
}
