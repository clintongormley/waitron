import { describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { CORE_MIGRATIONS, venueCredentials } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { openBackupQuery, type BackupQuery } from "@waitron/store";
import { seal } from "./cipher.js";
import { verifyBackupCredentials } from "./backup-verification.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

async function query<T>(body: (q: BackupQuery) => Promise<T>): Promise<T> {
  const file = suite.db
    .all<{ file: string }>(sql`pragma database_list`)
    .find((row) => row.file.endsWith("venue.db"))!.file;
  const opened = await openBackupQuery(file);
  try {
    return await body(opened.query);
  } finally {
    await opened.close();
  }
}
async function row(purpose = "email.smtp") {
  const sealed = seal(Buffer.alloc(32, 2), Buffer.from(purpose), '{"url":"smtp://example.test"}');
  await suite.db.insert(venueCredentials).values({
    purpose,
    ...sealed,
    keyVersion: 2,
    updatedAt: "2026-10-20T08:00:00.000Z",
  });
}
const verify = () => query(verifyBackupCredentials);

describe("read-only backup vault envelopes", () => {
  it("accepts opaque rows for known purposes without a key", async () => {
    await row();
    await row("backup.archive");
    const before = suite.db.all(sql`select * from venue_credentials order by purpose`);
    expect(await verify()).toBe("passed");
    expect(suite.db.all(sql`select * from venue_credentials order by purpose`)).toEqual(before);
  });

  it("keeps an unknown captured purpose unsupported", async () => {
    await row("future.purpose");
    expect(await verify()).toBe("unsupported");
  });

  it.each([
    "ciphertext = zeroblob(0)",
    "iv = zeroblob(5)",
    "auth_tag = zeroblob(4)",
    "ciphertext = 'not-binary'",
    "iv = 'not-binary'",
    "auth_tag = 'not-binary'",
    "purpose = ''",
    "key_version = 0",
    "key_version = 1.5",
    "key_version = 9007199254740992",
    "key_version = 'unknown'",
  ])("refuses a malformed captured envelope: %s", async (assignment) => {
    await row();
    suite.db.run(sql`pragma ignore_check_constraints = on`);
    try {
      suite.db.run(sql.raw(`update venue_credentials set ${assignment}`));
      expect(await verify()).toBe("invalid");
    } finally {
      suite.db.run(sql`pragma ignore_check_constraints = off`);
    }
  });

  it("refuses duplicate purposes in a captured table with its primary key missing", async () => {
    await row();
    suite.db.run(sql`create table captured_credentials as select * from venue_credentials`);
    suite.db.run(sql`insert into captured_credentials select * from venue_credentials`);
    suite.db.run(sql`drop table venue_credentials`);
    suite.db.run(sql`alter table captured_credentials rename to venue_credentials`);
    expect(await verify()).toBe("invalid");
  });

  it("does not swallow SQL errors as an absent credential", async () => {
    const missing = {
      rows() {
        throw new Error("fixture-query-unavailable");
      },
    } satisfies BackupQuery;
    await expect(verifyBackupCredentials(missing)).rejects.toThrow("fixture-query-unavailable");
  });

  it("accepts a genuinely empty vault", async () => {
    expect(await verify()).toBe("passed");
  });
});
