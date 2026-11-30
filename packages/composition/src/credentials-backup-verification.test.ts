import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { CORE_MIGRATIONS, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { openBackupQuery } from "@waitron/store";
import { loadKeyRing, putCredential } from "@waitron/credentials";
import {
  validateBackupModuleResult,
  validateBackupVerificationContribution,
  type BackupVerificationContext,
} from "@waitron/module";
import { CREDENTIALS_BACKUP_VERIFICATION } from "./credentials-backup-verification.js";
import { ALL_MODULES } from "./modules.js";

const before = useVenueDb({ migrations: [CORE_MIGRATIONS] });
const after = useVenueDb({ migrations: [CORE_MIGRATIONS] });
const payload = { url: "smtp://secret-sentinel@example.test" };
beforeEach(async () => {
  for (const suite of [before, after]) {
    await withTransaction(suite.db, (tx) =>
      putCredential(
        tx,
        loadKeyRing({
          WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 2).toString("base64"),
          WAITRON_CREDENTIALS_KEY_VERSION: "2",
        }),
        { personId: null, purpose: "email.smtp", value: payload },
      ),
    );
  }
  const row = before.db.all<{
    ciphertext: Uint8Array;
    iv: Uint8Array;
    auth_tag: Uint8Array;
    updated_at: string;
  }>(sql`select * from venue_credentials`)[0]!;
  after.db.run(
    sql`update venue_credentials set ciphertext=${row.ciphertext},iv=${row.iv},auth_tag=${row.auth_tag},updated_at=${row.updated_at}`,
  );
});
async function run() {
  const path = (s: typeof before) =>
    s.db.all<{ file: string }>(sql`pragma database_list`).find((r) => r.file.endsWith("venue.db"))!
      .file;
  const a = await openBackupQuery(path(before));
  try {
    const b = await openBackupQuery(path(after));
    try {
      const context: BackupVerificationContext = {
        before: a.query,
        after: b.query,
        entries: { read: async () => null },
        source: {
          nodeId: "node-one",
          environment: "preproduction",
          createdAt: "2026-10-20T08:00:00.000Z",
        },
        sourceSchema: 1,
        targetSchema: 1,
        signal: new AbortController().signal,
      };
      return await CREDENTIALS_BACKUP_VERIFICATION.verifyRestoredData(context);
    } finally {
      await b.close();
    }
  } finally {
    await a.close();
  }
}

describe("credentials backup owner", () => {
  it("registers a complete owner whose success contains no secret output", async () => {
    const owner = validateBackupVerificationContribution(CREDENTIALS_BACKUP_VERIFICATION);
    const result = await run();
    expect(validateBackupModuleResult(result, owner, false)).toEqual({
      status: "passed",
      checks: [{ code: "data", status: "passed" }],
    });
    expect(ALL_MODULES.find((m) => m.name === "credentials")?.backup?.verification).toBe(
      CREDENTIALS_BACKUP_VERIFICATION,
    );
    expect(owner.secrets).toContain("vault:backup.archive");
    expect(owner.entries).toEqual([]);
  });
  it("refuses same-count row changes when the encrypted payload is unchanged", async () => {
    after.db.run(sql`update venue_credentials set updated_at='2026-10-21T00:00:00.000Z'`);
    expect(await run()).toEqual({
      status: "invalid",
      checks: [{ code: "data", status: "invalid" }],
    });
  });
  it("does not claim a known owner policy for an unknown captured purpose", async () => {
    for (const s of [before, after])
      s.db.run(sql`update venue_credentials set purpose='future.purpose'`);
    expect(await run()).toEqual({
      status: "unsupported",
      checks: [{ code: "data", status: "unsupported" }],
    });
  });
});
