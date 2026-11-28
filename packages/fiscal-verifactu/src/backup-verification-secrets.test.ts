import { createCipheriv, generateKeyPairSync } from "node:crypto";
import { syncBuiltinESMExports } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { sql } from "drizzle-orm";
import { seedPerson } from "@waitron/db/testing/seed.js";
import { afterEach, expect, it, vi } from "vitest";
import forge from "node-forge";
import { loadKeyRing, putCredential } from "@waitron/credentials";
import { withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { BackupCheckUnavailable, type BackupVerificationContext } from "@waitron/module";
import { openBackupQuery } from "@waitron/store";
import { makeAuthority, type Candidate } from "../test/certificate-fixtures.js";
import {
  KEY_ONLY_CANDIDATE,
  MAC_ACCENTED_CANDIDATE,
  OPENSSL_SIGNED_FINGERPRINT,
  RC2_CANDIDATE,
  RC2_SIGNED_CANDIDATE,
} from "../test/openssl-certificates.js";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { seedTaxpayers, TAXPAYER_A, TAXPAYER_B } from "../test/fixtures.js";
import { sealAeatSecret } from "./provisioning-secret.js";
import { CERTIFICATE_MAX_BYTES } from "./certificate-limits.js";
import { verifyBackupFiscalSecrets } from "./backup-verification-secrets.js";
import { FISCAL_SLOT } from "./slot.js";

const authority = makeAuthority();
const candidate = authority.issue({ passphrase: "private-passphrase-sentinel" });
const older = authority.issue();
const expired = authority.issue({ notAfter: new Date("2026-06-01T00:00:00.000Z") });
const future = authority.issue({ notBefore: new Date("2028-01-01T00:00:00.000Z") });
const noKey = authority.issue({ withKey: false });
const foreign = authority.issue({ organizationIdentifier: "VATES-A11111111" });
const personal = authority.issue({ organizationIdentifier: null, organisation: null });
const unrelatedKey = generateKeyPairSync("rsa", { modulusLength: 2048 })
  .privateKey.export({ type: "pkcs8", format: "pem" })
  .toString();
const parsedPfx = forge.pkcs12.pkcs12FromAsn1(
  forge.asn1.fromDer(candidate.pfx.toString("binary")),
  candidate.passphrase,
);
const certBag = parsedPfx.getBags({ bagType: forge.pki.oids.certBag! })[
  forge.pki.oids.certBag!
]![0]!;
const mismatchedPfx = Buffer.from(
  forge.asn1
    .toDer(
      forge.pkcs12.toPkcs12Asn1(
        forge.pki.privateKeyFromPem(unrelatedKey),
        certBag.cert!,
        candidate.passphrase,
        { algorithm: "aes256" },
      ),
    )
    .getBytes(),
  "binary",
);
const suite = useVenueDb({ migrations: TEST_MIGRATIONS });
const key = Buffer.alloc(32, 23).toString("base64");
const ring = loadKeyRing({ WAITRON_CREDENTIALS_KEY: key });
const HANDOVER_PERSON_ID = "10000000-0000-4000-8000-000000000014";
const createdAt = "2026-10-20T08:00:00.000Z";
const oldAt = "2026-09-01T08:00:00.000Z";
const secretsEnv = Buffer.from(`WAITRON_CREDENTIALS_KEY=${key}\n`);
let directory: string | undefined;
let entries: Record<string, Uint8Array | null>;

afterEach(async () => {
  if (directory !== undefined) await rm(directory, { recursive: true, force: true });
  directory = undefined;
  vi.restoreAllMocks();
  syncBuiltinESMExports();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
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
  entries = {
    "secrets/secrets.env": secretsEnv,
    "secrets/trading.env": Buffer.alloc(0),
    "secrets/backup.env": null,
  };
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
async function replace(value: Record<string, string>) {
  await withTransaction(suite.db, (tx) =>
    putCredential(tx, ring, { personId: null, purpose: "fiscal.aeat", value }),
  );
  const row = suite.db.all<Record<string, string | number | Uint8Array>>(
    sql`select ciphertext,iv,auth_tag,key_version from venue_credentials where purpose='fiscal.aeat'`,
  )[0]!;
  both((db) =>
    db
      .prepare(
        "update venue_credentials set ciphertext=?,iv=?,auth_tag=?,key_version=? where purpose='fiscal.aeat'",
      )
      .run(row.ciphertext!, row.iv!, row.auth_tag!, row.key_version!),
  );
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
        entries: {
          read: async (name) => {
            if (!(name in entries)) throw new Error("undeclared private entry");
            return entries[name]!;
          },
        },
        source: {
          nodeId: options.nodeId ?? TAXPAYER_A.nodeId,
          environment: options.environment ?? "preproduction",
          createdAt,
        },
        sourceSchema: options.sourceSchema === undefined ? 1 : options.sourceSchema,
        targetSchema: 1,
        signal: new AbortController().signal,
      };
      return await verifyBackupFiscalSecrets(context);
    } finally {
      await after.close();
    }
  } finally {
    await before.close();
  }
}
const result = (status: "passed" | "invalid" | "unsupported") => ({
  status,
  checks: [{ code: "secret", status }],
});

it("opens captured PFX without signing or network and emits only a fixed result", async () => {
  await capture();
  const checks = await import("./certificate-check.js");
  const installs = await import("./certificate-install.js");
  const records = await import("./certificate-record.js");
  const credentials = await import("@waitron/credentials");
  const transport = await import("./aeat-transport.js");
  const crypto = await import("node:crypto");
  const tls = await import("node:tls");
  const forbidden = () => {
    throw new Error("operational certificate effect attempted");
  };
  const spies = [
    vi.spyOn(checks, "checkWithAuthority").mockImplementation(forbidden),
    vi.spyOn(installs, "installCertificate").mockImplementation(forbidden),
    vi.spyOn(records, "recordInstall").mockImplementation(forbidden),
    vi.spyOn(records, "installsOf").mockImplementation(forbidden),
    vi.spyOn(credentials, "putCredential").mockImplementation(forbidden),
    vi.spyOn(transport, "mtlsFetch").mockImplementation(forbidden),
    vi.spyOn(crypto.default, "sign").mockImplementation(forbidden),
    vi.spyOn(crypto.default, "createSign").mockImplementation(forbidden),
    vi.spyOn(tls.default, "connect").mockImplementation(forbidden),
  ];
  syncBuiltinESMExports();
  vi.stubGlobal("fetch", forbidden);
  const answer = await verify();
  expect(answer).toEqual(result("passed"));
  const text = JSON.stringify(answer);
  for (const sentinel of [
    candidate.passphrase,
    candidate.fingerprint,
    "89890001K",
    TAXPAYER_A.nodeId,
    candidate.pfx.toString("base64"),
    key,
  ])
    expect(text).not.toContain(sentinel);
  for (const spy of spies) expect(spy).not.toHaveBeenCalled();
});
it.each([expired, future])(
  "accepts intact expired or not-yet-valid material without renewal %#",
  async (cert) => {
    await capture(cert);
    expect(await verify()).toEqual(result("passed"));
  },
);
it("selects only the source node's latest install while retaining another node's history", async () => {
  await capture();
  both((db) =>
    db
      .prepare(
        "update verifactu_certificates set installed_at='2027-01-01T00:00:00.000Z' where node_id=?",
      )
      .run(TAXPAYER_A.nodeId2),
  );
  expect(await verify()).toEqual(result("passed"));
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
  expect(await verify({ nodeId: TAXPAYER_B.nodeId })).toEqual(result("passed"));
});
it("accepts the install of a box the source took over from two handovers back", async () => {
  await capture();
  both((db) => {
    db.prepare("delete from verifactu_certificates where node_id=?").run(TAXPAYER_A.nodeId2);
    tookOver(db, TAXPAYER_A.nodeId, TAXPAYER_A.nodeId2);
    tookOver(db, TAXPAYER_A.nodeId2, TAXPAYER_B.nodeId);
  });
  expect(await verify({ nodeId: TAXPAYER_B.nodeId })).toEqual(result("passed"));
});
it("lists a box once when the source took back from the box that took over from it", async () => {
  await capture();
  both((db) => {
    tookOver(db, TAXPAYER_A.nodeId, TAXPAYER_B.nodeId);
    tookOver(db, TAXPAYER_B.nodeId, TAXPAYER_A.nodeId);
  });
  expect(await verify({ nodeId: TAXPAYER_B.nodeId })).toEqual(result("passed"));
  expect(await verify()).toEqual(result("passed"));
});
it("finds no install for a source that took over from no box that has one", async () => {
  await capture();
  both((db) => tookOver(db, TAXPAYER_B.nodeId, TAXPAYER_A.nodeId));
  expect(await verify({ nodeId: TAXPAYER_B.nodeId })).toEqual(result("invalid"));
});
it("reads only the source's own installs from a file with no handover record", async () => {
  await capture();
  both((db) => db.exec("drop table handover_activations"));
  expect(await verify()).toEqual(result("passed"));
  expect(await verify({ nodeId: TAXPAYER_B.nodeId })).toEqual(result("invalid"));
});
it("does not accept an older source-node certificate", async () => {
  await capture();
  await replace(payload(older));
  expect(await verify()).toEqual(result("invalid"));
});
it("accepts a source with one genuine installation", async () => {
  await capture();
  both((db) => db.prepare("delete from verifactu_certificates where installed_at=?").run(oldAt));
  expect(await verify()).toEqual(result("passed"));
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
  expect(await verify()).toEqual(result("invalid"));
});
it.each([
  ["kind", "sello"],
  ["organisation", "different organisation"],
  ["tax_id", "A11111111"],
  ["issuer", "different issuer"],
  ["valid_from", "2026-02-01T00:00:00.000Z"],
  ["valid_until", "2029-01-01T00:00:00.000Z"],
])("binds the latest install's %s to the PFX", async (column, value) => {
  await capture();
  both((db) =>
    db
      .prepare(`update verifactu_certificates set ${column}=? where node_id=? and installed_at=?`)
      .run(value, TAXPAYER_A.nodeId, createdAt),
  );
  expect(await verify()).toEqual(result("invalid"));
});
it.each([
  "fingerprint",
  "organisation",
  "tax_id",
  "issuer",
  "source",
  "person_id",
  "checked_endpoint",
  "checked_at",
  "valid_from",
  "valid_until",
])("preserves the historical install field %s", async (column) => {
  await capture();
  edit("after", (db) =>
    db
      .prepare(`update verifactu_certificates set ${column}='changed' where node_id=?`)
      .run(TAXPAYER_A.nodeId2),
  );
  expect(await verify()).toEqual(result("invalid"));
});
it("requires an unambiguous latest source-node install", async () => {
  await capture();
  both((db) =>
    db
      .prepare("update verifactu_certificates set installed_at=? where node_id=?")
      .run(createdAt, TAXPAYER_A.nodeId),
  );
  expect(await verify()).toEqual(result("invalid"));
});
it("refuses a credential with no corresponding source install", async () => {
  await capture();
  both((db) =>
    db.prepare("delete from verifactu_certificates where node_id=?").run(TAXPAYER_A.nodeId),
  );
  expect(await verify()).toEqual(result("invalid"));
});
it("requires the source-node secret despite retained install history", async () => {
  await capture();
  both((db) => db.exec("delete from venue_credentials where purpose='fiscal.aeat'"));
  await expect(verify()).rejects.toEqual(new BackupCheckUnavailable("secret_unavailable"));
});
it.each(["secrets/secrets.env", "secrets/trading.env"])(
  "keeps missing %s unavailable",
  async (name) => {
    await capture();
    entries[name] = null;
    await expect(verify()).rejects.toEqual(new BackupCheckUnavailable("secret_unavailable"));
  },
);
it("uses later archived key inputs and never the process environment", async () => {
  await capture();
  vi.stubEnv("WAITRON_CREDENTIALS_KEY", key);
  entries["secrets/trading.env"] = Buffer.from(
    `WAITRON_CREDENTIALS_KEY=${Buffer.alloc(32, 24).toString("base64")}\n`,
  );
  await expect(verify()).rejects.toEqual(new BackupCheckUnavailable("decryption_unavailable"));
  entries["secrets/backup.env"] = secretsEnv;
  expect(await verify()).toEqual(result("passed"));
});
it("keeps an unconfirmed PFX passphrase unavailable rather than corrupt", async () => {
  await capture();
  await replace({ ...payload(), passphrase: "wrong-private-passphrase" });
  await expect(verify()).rejects.toEqual(new BackupCheckUnavailable("decryption_unavailable"));
});
it.each([
  { ...payload(), pfxBase64: "!!!!" },
  { ...payload(), pfxBase64: "AA==" },
  { ...payload(), certKind: "unknown-kind" },
  payload(noKey),
  { ...payload(), pfxBase64: mismatchedPfx.toString("base64") },
  {
    pfxBase64: KEY_ONLY_CANDIDATE.pfxBase64,
    passphrase: KEY_ONLY_CANDIDATE.passphrase,
    certKind: "sello",
  },
])("rejects malformed known certificate material %#", async (value) => {
  await capture();
  await replace(value);
  expect(await verify()).toEqual(result("invalid"));
});
it("passes a vault and latest install that agree on a type the PFX's policies do not name", async () => {
  await capture();
  await replace({ ...payload(), certKind: "sello" });
  both((db) =>
    db
      .prepare("update verifactu_certificates set kind='sello' where node_id=? and installed_at=?")
      .run(TAXPAYER_A.nodeId, createdAt),
  );
  expect(await verify()).toEqual(result("passed"));
});
it("refuses a vault type that differs from the latest install's", async () => {
  await capture();
  await replace({ ...payload(), certKind: "sello" });
  expect(await verify()).toEqual(result("invalid"));
});
it("keeps a supported vault with unsupported PFX encryption unsupported", async () => {
  await capture();
  await replace({
    pfxBase64: RC2_CANDIDATE.pfxBase64,
    passphrase: RC2_CANDIDATE.passphrase,
    certKind: "sello",
  });
  expect(await verify()).toEqual(result("unsupported"));
});
const validated = async (raw: object) =>
  (await FISCAL_SLOT.provisioningSecret!.validate(raw, { taxId: "89890001K" })) as object;
const unvalidated = async (raw: object) => ({ ...raw, certKind: "representante" });
it.each([
  ["after setup's validation", validated, RC2_SIGNED_CANDIDATE],
  ["after setup's validation", validated, MAC_ACCENTED_CANDIDATE],
  ["by the sealer alone", unvalidated, RC2_SIGNED_CANDIDATE],
  ["by the sealer alone", unvalidated, MAC_ACCENTED_CANDIDATE],
])(
  "passes an old-encryption or macOS file sealed %s, keeping the certificate's fingerprint %#",
  async (_label, check, mac) => {
    await capture(await check(mac));
    expect(await verify()).toEqual(result("passed"));
    expect(
      suite.db.all<{ fingerprint: string }>(
        sql`select fingerprint from verifactu_certificates where node_id=${TAXPAYER_A.nodeId} order by installed_at desc limit 1`,
      )[0]?.fingerprint,
    ).toBe(OPENSSL_SIGNED_FINGERPRINT);
  },
);
it("checks the migrated credential instead of only the original", async () => {
  await capture();
  edit("after", (db) =>
    db.exec("update venue_credentials set auth_tag=zeroblob(16) where purpose='fiscal.aeat'"),
  );
  await expect(verify()).rejects.toEqual(new BackupCheckUnavailable("decryption_unavailable"));
});
it("does not turn failed reads into certificate corruption", async () => {
  await capture();
  both((db) => db.exec("drop table nodes"));
  await expect(verify()).rejects.toThrow();
});
it("binds the opened taxpayer certificate to the captured taxpayer", async () => {
  await capture(foreign);
  expect(await verify()).toEqual(result("invalid"));
});
it("accepts a personal certificate without inventing a subject taxpayer", async () => {
  await capture(personal);
  expect(await verify()).toEqual(result("passed"));
});
it("requires the captured source node to exist", async () => {
  await capture();
  both((db) => db.prepare("delete from nodes where id=?").run(TAXPAYER_A.nodeId));
  expect(await verify()).toEqual(result("invalid"));
});
it("permits an explicitly absent fiscal predecessor only without certificate evidence", async () => {
  await capture(null);
  expect(await verify({ sourceSchema: 0 })).toEqual(result("passed"));
});
it("cannot use a zero-schema claim to bypass retained certificate evidence", async () => {
  await capture();
  both((db) => db.exec("delete from venue_credentials where purpose='fiscal.aeat'"));
  await expect(verify({ sourceSchema: 0 })).rejects.toEqual(
    new BackupCheckUnavailable("secret_unavailable"),
  );
});
it("returns a fixed invalid result for an authenticated malformed vault payload", async () => {
  await capture();
  const iv = Buffer.alloc(12, 7);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(key, "base64"), iv);
  cipher.setAAD(Buffer.from("fiscal.aeat"));
  const ciphertext = Buffer.concat([
    cipher.update('{"private-sentinel":"bad-payload"}'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  both((db) =>
    db
      .prepare(
        "update venue_credentials set ciphertext=?,iv=?,auth_tag=? where purpose='fiscal.aeat'",
      )
      .run(ciphertext, iv, tag),
  );
  expect(await verify()).toEqual(result("invalid"));
});
it("keeps a migrated production source with no certificate unavailable", async () => {
  await capture(null);
  await expect(verify({ environment: "production" })).rejects.toEqual(
    new BackupCheckUnavailable("secret_unavailable"),
  );
});
it("accepts a migrated preproduction source with no signing credential or certificate history", async () => {
  await capture(null);
  expect(await verify({ environment: "preproduction" })).toEqual(result("passed"));
});
it("cannot certify a zero predecessor when migration invents certificate evidence", async () => {
  await capture();
  edit("before", (db) => {
    db.exec("delete from venue_credentials; delete from verifactu_certificates");
  });
  expect(await verify({ sourceSchema: null })).toEqual(result("invalid"));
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
  expect(await verify()).toEqual(result("invalid"));
});
it("cannot bind material when the captured taxpayer is absent", async () => {
  await capture();
  both((db) => db.exec("delete from taxpayer"));
  expect(await verify()).toEqual(result("invalid"));
});

it("refuses a certificate one byte over the size limit", async () => {
  await capture();
  await replace({
    ...payload(),
    pfxBase64: Buffer.concat([
      candidate.pfx,
      Buffer.alloc(CERTIFICATE_MAX_BYTES + 1 - candidate.pfx.length),
    ]).toString("base64"),
  });
  expect(await verify()).toEqual(result("invalid"));
});
it("refuses a certificate whose password takes the opener's input over 256 KiB", async () => {
  await capture();
  await replace({ ...payload(), passphrase: "x".repeat(256 * 1024) });
  expect(await verify()).toEqual(result("invalid"));
});
