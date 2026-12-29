import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { sql } from "drizzle-orm";
import { seedPerson } from "@waitron/db/testing/seed.js";
import { afterEach, expect, it } from "vitest";
import { loadKeyRing } from "@waitron/credentials";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { BackupCheckUnavailable, type BackupVerificationContext } from "@waitron/module";
import { openBackupQuery } from "@waitron/store";
import { makeAuthority, type Candidate } from "../test/certificate-fixtures.js";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { seedTaxpayers, TAXPAYER_A, TAXPAYER_B } from "../test/fixtures.js";
import { sealAeatSecret } from "./provisioning-secret.js";
import { verifyBackupFiscalCertificates } from "./backup-verification-certificates.js";

const authority = makeAuthority();
const candidate = authority.issue({ passphrase: "private-passphrase-sentinel" });
const older = authority.issue();
const foreign = authority.issue({ organizationIdentifier: "VATES-A11111111" });
const personal = authority.issue({ organizationIdentifier: null, organisation: null });
const suite = useVenueDb({ migrations: TEST_MIGRATIONS });
const key = Buffer.alloc(32, 23).toString("base64");
const ring = loadKeyRing({ WAITRON_CREDENTIALS_KEY: key });
const HANDOVER_PERSON_ID = "10000000-0000-4000-8000-000000000014";
const createdAt = "2026-10-20T08:00:00.000Z";
const oldAt = "2026-09-01T08:00:00.000Z";
let directory: string | undefined;

afterEach(async () => {
  if (directory !== undefined) await rm(directory, { recursive: true, force: true });
  directory = undefined;
});

function payload(cert = candidate) {
  return {
    pfxBase64: cert.pfx.toString("base64"),
    passphrase: cert.passphrase,
    certKind: "representante",
  };
}
async function capture(cert: Candidate | object | null = candidate) {
  await seedTaxpayers(suite.db);
  await seedPerson(suite.db, { id: HANDOVER_PERSON_ID });
  if (cert !== null) {
    await sealAeatSecret(
      { db: suite.db, ring, nodeId: TAXPAYER_A.nodeId, now: () => new Date(oldAt) },
      payload(older),
    );
    await sealAeatSecret(
      { db: suite.db, ring, nodeId: TAXPAYER_A.nodeId2, now: () => new Date(createdAt) },
      payload(older),
    );
    await sealAeatSecret(
      { db: suite.db, ring, nodeId: TAXPAYER_A.nodeId, now: () => new Date(createdAt) },
      "pfx" in cert ? payload(cert as Candidate) : cert,
    );
  }
  directory = await mkdtemp(join(tmpdir(), "waitron-backup-certificate-"));
  const file = suite.db
    .all<{ file: string }>(sql`pragma database_list`)
    .find((r) => r.file.endsWith("venue.db"))!.file;
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    await backup(db, join(directory, "before.db"));
    await backup(db, join(directory, "after.db"));
  } finally {
    db.close();
  }
}
function edit(side: "before" | "after", run: (db: DatabaseSync) => void) {
  const db = new DatabaseSync(join(directory!, `${side}.db`));
  try {
    db.exec("pragma foreign_keys=off; pragma ignore_check_constraints=on");
    db.exec("begin");
    const triggers = db
      .prepare("select name,sql,tbl_name from sqlite_schema where type='trigger'")
      .all() as { name: string; sql: string; tbl_name: string }[];
    for (const t of triggers) db.exec(`drop trigger "${t.name.replaceAll('"', '""')}"`);
    run(db);
    for (const t of triggers)
      if (db.prepare("select 1 from sqlite_schema where type='table' and name=?").get(t.tbl_name))
        db.exec(t.sql);
    db.exec("commit");
  } finally {
    db.close();
  }
}
function both(run: (db: DatabaseSync) => void) {
  edit("before", run);
  edit("after", run);
}
async function verify(
  options: {
    sourceSchema?: number | null;
    nodeId?: string;
    environment?: BackupVerificationContext["source"]["environment"];
  } = {},
) {
  const before = await openBackupQuery(join(directory!, "before.db"));
  try {
    const after = await openBackupQuery(join(directory!, "after.db"));
    try {
      const context: BackupVerificationContext = {
        before: before.query,
        after: after.query,
        entries: { read: async () => null },
        source: {
          nodeId: options.nodeId ?? TAXPAYER_A.nodeId,
          environment: options.environment ?? "preproduction",
          createdAt,
        },
        sourceSchema: options.sourceSchema === undefined ? 1 : options.sourceSchema,
        targetSchema: 1,
        signal: new AbortController().signal,
      };
      return await verifyBackupFiscalCertificates(context);
    } finally {
      await after.close();
    }
  } finally {
    await before.close();
  }
}
it("selects only the source node's latest install while retaining another node's history", async () => {
  await capture();
  both((db) =>
    db
      .prepare(
        "update verifactu_certificates set installed_at='2027-01-01T00:00:00.000Z' where node_id=?",
      )
      .run(TAXPAYER_A.nodeId2),
  );
  expect(await verify()).toBe("passed");
});
function tookOver(db: DatabaseSync, source: string, destination: string) {
  db.prepare(
    `insert into handover_activations
      (operation_id,scenario,source_node_id,destination_node_id,evidence,person_id,activated_at)
      values (?, 'controlled', ?, ?, '{}', ?, ?)`,
  ).run(`${source}-${destination}`, source, destination, HANDOVER_PERSON_ID, createdAt);
}
it("accepts the install of the box the source took over from", async () => {
  await capture();
  both((db) => tookOver(db, TAXPAYER_A.nodeId, TAXPAYER_B.nodeId));
  expect(await verify({ nodeId: TAXPAYER_B.nodeId })).toBe("passed");
});
it("accepts the install of a box the source took over from two handovers back", async () => {
  await capture();
  both((db) => {
    db.prepare("delete from verifactu_certificates where node_id=?").run(TAXPAYER_A.nodeId2);
    tookOver(db, TAXPAYER_A.nodeId, TAXPAYER_A.nodeId2);
    tookOver(db, TAXPAYER_A.nodeId2, TAXPAYER_B.nodeId);
  });
  expect(await verify({ nodeId: TAXPAYER_B.nodeId })).toBe("passed");
});
it("lists a box once when the source took back from the box that took over from it", async () => {
  await capture();
  both((db) => {
    tookOver(db, TAXPAYER_A.nodeId, TAXPAYER_B.nodeId);
    tookOver(db, TAXPAYER_B.nodeId, TAXPAYER_A.nodeId);
  });
  expect(await verify({ nodeId: TAXPAYER_B.nodeId })).toBe("passed");
  expect(await verify()).toBe("passed");
});
it("finds no install for a source that took over from no box that has one", async () => {
  await capture();
  both((db) => tookOver(db, TAXPAYER_B.nodeId, TAXPAYER_A.nodeId));
  expect(await verify({ nodeId: TAXPAYER_B.nodeId })).toBe("invalid");
});
it("reads only the source's own installs from a file with no handover record", async () => {
  await capture();
  both((db) => db.exec("drop table handover_activations"));
  expect(await verify()).toBe("passed");
  expect(await verify({ nodeId: TAXPAYER_B.nodeId })).toBe("invalid");
});
it("accepts a source with one genuine installation", async () => {
  await capture();
  both((db) => db.prepare("delete from verifactu_certificates where installed_at=?").run(oldAt));
  expect(await verify()).toBe("passed");
});
it.each(["before", "after"] as const)("checks the source-node relationship in %s", async (side) => {
  await capture();
  edit(side, (db) =>
    db
      .prepare(
        "update verifactu_certificates set fingerprint='wrong-fingerprint' where node_id=? and installed_at=?",
      )
      .run(TAXPAYER_A.nodeId, createdAt),
  );
  expect(await verify()).toBe("invalid");
});
it("preserves a historical install outside the source's handover history", async () => {
  await capture();
  edit("after", (db) =>
    db
      .prepare("update verifactu_certificates set fingerprint='changed' where node_id=?")
      .run(TAXPAYER_A.nodeId2),
  );
  expect(await verify()).toBe("invalid");
});
it("requires an unambiguous latest source-node install", async () => {
  await capture();
  both((db) =>
    db
      .prepare("update verifactu_certificates set installed_at=? where node_id=?")
      .run(createdAt, TAXPAYER_A.nodeId),
  );
  expect(await verify()).toBe("invalid");
});
it("refuses a credential with no corresponding source install", async () => {
  await capture();
  both((db) =>
    db.prepare("delete from verifactu_certificates where node_id=?").run(TAXPAYER_A.nodeId),
  );
  expect(await verify()).toBe("invalid");
});
it("requires a credential row when install history exists", async () => {
  await capture();
  both((db) => db.exec("delete from venue_credentials where purpose='fiscal.aeat'"));
  await expect(verify()).rejects.toEqual(new BackupCheckUnavailable("secret_unavailable"));
});
it("checks the migrated credential instead of only the original", async () => {
  await capture();
  edit("after", (db) => db.exec("delete from venue_credentials where purpose='fiscal.aeat'"));
  await expect(verify()).rejects.toEqual(new BackupCheckUnavailable("secret_unavailable"));
});
it("does not turn failed reads into certificate corruption", async () => {
  await capture();
  both((db) => db.exec("drop table nodes"));
  await expect(verify()).rejects.toThrow();
});
it("binds the recorded certificate taxpayer to the captured taxpayer in production", async () => {
  await capture(foreign);
  expect(await verify({ environment: "production" })).toBe("invalid");
});
it("keeps a saved certificate after a tax ID correction in Preparation", async () => {
  await capture();
  both((db) => db.exec("update taxpayer set tax_id='11111111H' where id=1"));
  expect(await verify({ environment: "preproduction" })).toBe("passed");
});
it("accepts a personal certificate without inventing a subject taxpayer", async () => {
  await capture(personal);
  expect(await verify()).toBe("passed");
});
it("requires the captured source node to exist", async () => {
  await capture();
  both((db) => db.prepare("delete from nodes where id=?").run(TAXPAYER_A.nodeId));
  expect(await verify()).toBe("invalid");
});
it("permits an explicitly absent fiscal predecessor only without certificate evidence", async () => {
  await capture(null);
  expect(await verify({ sourceSchema: 0 })).toBe("passed");
});
it("cannot use a zero-schema claim to bypass retained certificate evidence", async () => {
  await capture();
  both((db) => db.exec("delete from venue_credentials where purpose='fiscal.aeat'"));
  await expect(verify({ sourceSchema: 0 })).rejects.toEqual(
    new BackupCheckUnavailable("secret_unavailable"),
  );
});
it("keeps a migrated production source with no certificate unavailable", async () => {
  await capture(null);
  await expect(verify({ environment: "production" })).rejects.toEqual(
    new BackupCheckUnavailable("secret_unavailable"),
  );
});
it("accepts a migrated preproduction source with no signing credential or certificate history", async () => {
  await capture(null);
  expect(await verify({ environment: "preproduction" })).toBe("passed");
});
it("cannot certify a zero predecessor when migration invents certificate evidence", async () => {
  await capture();
  edit("before", (db) => {
    db.exec("delete from venue_credentials; delete from verifactu_certificates");
  });
  expect(await verify({ sourceSchema: null })).toBe("invalid");
});
it("keeps absent vault schema unavailable for a migrated production source", async () => {
  await capture();
  both((db) => db.exec("drop table venue_credentials"));
  await expect(verify({ environment: "production" })).rejects.toEqual(
    new BackupCheckUnavailable("secret_unavailable"),
  );
});
it("refuses a usable credential with no installation-history schema", async () => {
  await capture();
  both((db) => db.exec("drop table verifactu_certificates"));
  expect(await verify()).toBe("invalid");
});
it("cannot bind material when the captured taxpayer is absent", async () => {
  await capture();
  both((db) => db.exec("delete from taxpayer"));
  expect(await verify()).toBe("invalid");
});
