import { useSetupStateDir } from "./testing/setup-state-dir.js";
import { makeAuthority as makeCertificateAuthority } from "@waitron/fiscal-verifactu/test/certificate-fixtures.js";
import {
  MAC_ACCENTED_CANDIDATE,
  OPENSSL_SIGNED_FINGERPRINT,
} from "@waitron/fiscal-verifactu/test/openssl-certificates.js";
import { openCertificateFile } from "@waitron/fiscal-verifactu/src/certificate-file.js";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Socket } from "node:net";
import { TLSSocket } from "node:tls";
import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { settings as documents, stampDeployment, taxpayer, withTransaction } from "@waitron/db";
import { seedVenue } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { loadKeyRing, tryGetCredential, venueCredentials } from "@waitron/credentials";
import { mountSetup } from "./setup-api.js";
import { type SetupDeps } from "./setup-api-deps.js";
import { resolveEmailDelivery } from "./email-delivery.js";
import { createSetupOperationStore } from "./setup-operation.js";
import { createFiscalReadinessStore } from "./fiscal-readiness.js";
import { fiscalReadinessInput } from "./fiscal-readiness-runner.js";

type FiscalSeatInput = Parameters<NonNullable<SetupDeps["assertFiscalReady"]>>[0];

const SETUP_STATE_DIR = useSetupStateDir();

const certificate = makeCertificateAuthority().issue({
  passphrase: "fiscal-fixture",
  organizationIdentifier: "VATES-50000000R",
});

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    await withTransaction(db, async (tx) => {
      await tx
        .insert(taxpayer)
        .values({ id: 1, country: "ES", taxId: "50000000R", legalName: "Email SL" });
    });
  },
});
const ring = loadKeyRing({
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 14).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
});
const email = {
  server: "smtp.example.test",
  port: 587,
  encryption: "starttls",
  user: "venue-user",
  password: "smtp-secret-231q",
  from: "VENUE@example.test",
};
const result = {
  nodeId: "44444444-4444-4444-4444-444444444444",
  seriesIds: ["66666666-6666-6666-6666-666666666666"],
  seeded: [],
};
function body(
  mode: "live" | "demo" | "prepare" = "live",
  taxId = "50000000R",
): Record<string, unknown> {
  return {
    mode,
    venue: {
      country: "ES",
      taxId,
      legalName: "Email SL",
      taxpayerDomicile: "Calle Fiscal 8, 28013 Madrid",
      seriesCode: "A",
      fullSeriesCode: "FF",
      correctiveSeriesCode: "R",
      name: "Main room",
      fiscalTerritory: "ES-common",
      invoiceLocales: ["es-ES"],
      operationDescription: "On-site sale",
      addressLine1: "Calle Mayor 1",
      addressLine2: null,
      postalCode: "28013",
      city: "Madrid",
      province: "Madrid",
      timeZone: "Europe/Madrid",
      dayCutover: "05:00",
      admin: {
        displayName: "Admin",
        pin: "1357",
        password: "correct-horse-battery",
        email: "admin@example.test",
      },
    },
    ...(mode === "live"
      ? {
          aeatCert: {
            pfxBase64: certificate.pfx.toString("base64"),
            passphrase: "fiscal-fixture",
          },
        }
      : {}),
  };
}
function mount(overrides: Partial<SetupDeps> = {}) {
  const calls: string[] = [];
  const logs: unknown[] = [];
  const app = new Hono();
  mountSetup(
    app,
    {
      environment: "preproduction",
      db: suite.db,
      node: suite.node,
      ring,
      provision: async () => {
        calls.push("provision");
        await stampDeployment(suite.db, "preproduction");
        return result;
      },
      recoverProvision: async () => {
        calls.push("recover");
        return result;
      },
      seedDemo: async () => {},
      establishIdentity: async () => {},
      seedMembership: async () => {},
      assertFiscalReady: async () => {},
      runFiscalTest: async () => ({ status: "accepted" }),
      persistTrading: async () => {
        calls.push("publish");
      },
      requestRestart: () => {},
      stateDir: SETUP_STATE_DIR,
      ...overrides,
    },
    (...line) => {
      logs.push(line);
    },
  );
  return { app, calls, logs };
}
const post = async (app: Hono, value: unknown, path = "/setup-api/provision") => {
  const socket = new TLSSocket(new Socket());
  try {
    return await app.request(
      `https://box.test${path}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(value),
      },
      { incoming: { socket } },
    );
  } finally {
    socket.destroy();
  }
};
beforeEach(async () => {
  await seedVenue(suite.db, { name: "Main room" });
  await withTransaction(suite.db, async (tx) => {
    await tx.delete(venueCredentials);
  });
});

it("seals a Mac export so plain Node opens it while the readiness check reads the file as sent", async () => {
  const aeatCert = MAC_ACCENTED_CANDIDATE;
  const checked: unknown[] = [];
  const made = mount({
    assertFiscalReady: async ({ secret }) => {
      checked.push(secret);
    },
  });
  const response = await post(made.app, { ...body("live", "89890001K"), aeatCert, email });
  expect(response.status).toBe(200);
  expect(checked).toEqual([{ ...aeatCert, certKind: "representante" }]);
  const sealed = (await withTransaction(suite.db, (tx) =>
    tryGetCredential(tx, ring, { purpose: "fiscal.aeat" }),
  )) as typeof aeatCert;
  expect(sealed).toEqual({
    ...aeatCert,
    pfxBase64: expect.any(String),
    certKind: "representante",
  });
  expect(
    openCertificateFile(Buffer.from(sealed.pfxBase64, "base64"), sealed.passphrase),
  ).toMatchObject({ ok: true, details: { fingerprint: OPENSSL_SIGNED_FINGERPRINT } });
  expect(
    await suite.db.all<{ fingerprint: string }>(
      sql`select fingerprint from verifactu_certificates where node_id=${result.nodeId}`,
    ),
  ).toEqual([{ fingerprint: OPENSSL_SIGNED_FINGERPRINT }]);
});

it("provisions a Mac export in production after its accepted fiscal test, through the real readiness store", async () => {
  const stateDir = mkdtempSync(join(tmpdir(), "setup-mac-readiness-"));
  try {
    const aeatCert = MAC_ACCENTED_CANDIDATE;
    const submitted: unknown[] = [];
    const readinessInput = ({ request, contribution, secret }: FiscalSeatInput) =>
      fiscalReadinessInput({
        venue: request.venue,
        contribution,
        secret,
        moduleVersions: {},
        applicationVersion: "test",
      });
    const made = mount({
      environment: "production",
      stateDir,
      provision: async () => {
        await stampDeployment(suite.db, "production");
        return result;
      },
      runFiscalTest: async (input) =>
        createFiscalReadinessStore(
          stateDir,
          async (submission) => {
            submitted.push(submission.certificateFingerprint);
            return { status: "accepted" };
          },
          ring.current.key,
        ).run(readinessInput(input)),
      assertFiscalReady: async (input) =>
        createFiscalReadinessStore(
          stateDir,
          async () => ({ status: "uncertain" }),
          ring.current.key,
        ).assertReady(readinessInput(input)),
    });
    const tested = await post(
      made.app,
      { ...body("live", "89890001K"), aeatCert },
      "/setup-api/fiscal-test",
    );
    expect(await tested.json()).toEqual({ status: "accepted", testedAt: expect.any(String) });
    expect(submitted).toHaveLength(1);
    const response = await post(made.app, { ...body("live", "89890001K"), aeatCert, email });
    expect(await response.json()).toMatchObject({ provisioned: true });
    expect(response.status).toBe(200);
    const sealed = (await withTransaction(suite.db, (tx) =>
      tryGetCredential(tx, ring, { purpose: "fiscal.aeat" }),
    )) as typeof aeatCert;
    expect(
      openCertificateFile(Buffer.from(sealed.pfxBase64, "base64"), sealed.passphrase),
    ).toMatchObject({ ok: true, details: { fingerprint: OPENSSL_SIGNED_FINGERPRINT } });
  } finally {
    rmSync(stateDir, { recursive: true, force: true });
  }
});

describe("setup provision email credential", () => {
  it.each(["live", "prepare"] as const)(
    "seals %s SMTP settings before publishing and resolves the same sender",
    async (mode) => {
      const made = mount({
        persistTrading: async () => {
          expect(await resolveEmailDelivery(suite.db, ring, false)).toEqual({
            mode: "smtp",
            smtp: {
              url: "smtp://venue-user:smtp-secret-231q@smtp.example.test:587?requireTLS=true",
              from: { name: "Main room", address: "venue@example.test" },
            },
          });
        },
      });
      const response = await post(made.app, { ...body(mode), email });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        provisioned: true,
        restarting: true,
        masterKey: expect.any(String),
        masterKeyName: expect.any(String),
        recoveryPackPdf: expect.any(String),
      });
      expect(
        await withTransaction(suite.db, (tx) =>
          tryGetCredential(tx, ring, { purpose: "email.smtp" }),
        ),
      ).toEqual({
        url: "smtp://venue-user:smtp-secret-231q@smtp.example.test:587?requireTLS=true",
      });
      expect(
        (await suite.db.select().from(documents)).find((row) => row.module === "mail"),
      ).toMatchObject({ doc: { from: "venue@example.test" }, updatedBy: null });
      expect(JSON.stringify(made.logs)).not.toContain(email.password);
      const stored = await suite.db.select().from(venueCredentials);
      expect(stored.map((row) => row.purpose).sort()).toEqual(
        mode === "live" ? ["email.smtp", "fiscal.aeat"] : ["email.smtp"],
      );
      expect(
        Buffer.from(stored.find((row) => row.purpose === "email.smtp")!.ciphertext).includes(
          Buffer.from(email.password),
        ),
      ).toBe(false);
    },
  );
  it("provisions Live with just the certificate when mail is blank", async () => {
    const made = mount();
    const response = await post(made.app, body("live"));
    expect(response.status).toBe(200);
    expect((await suite.db.select().from(venueCredentials)).map((row) => row.purpose)).toEqual([
      "fiscal.aeat",
    ]);
    expect((await suite.db.select().from(documents)).some((row) => row.module === "mail")).toBe(
      false,
    );
  });
  it.each(["prepare"] as const)(
    "refuses a %s provision without email settings before any writes",
    async (mode) => {
      const made = mount();
      const response = await post(made.app, body(mode));
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: { code: "setup.email_required", params: { field: "email" } },
      });
      expect(made.calls).toEqual([]);
      expect(await suite.db.select().from(venueCredentials)).toEqual([]);
    },
  );
  it("allows development live provisioning without SMTP or a production certificate", async () => {
    const made = mount({ devMode: true });
    const value = body();
    delete value.aeatCert;
    const response = await post(made.app, value);
    expect(response.status).toBe(200);
    expect(await suite.db.select().from(venueCredentials)).toEqual([]);
  });
  it.each(["demo", "prepare"] as const)("allows development %s without SMTP", async (mode) => {
    const made = mount({ devMode: true });
    const response = await post(made.app, body(mode));
    expect(response.status).toBe(200);
    expect(await suite.db.select().from(venueCredentials)).toEqual([]);
  });
  it("allows ordinary Demo without SMTP", async () => {
    const made = mount();
    const response = await post(made.app, body("demo"));
    expect(response.status).toBe(200);
    expect(await suite.db.select().from(venueCredentials)).toEqual([]);
  });
  it.each(["demo"] as const)("refuses %s email settings before provisioning", async (mode) => {
    const made = mount();
    const response = await post(made.app, { ...body(mode), email });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "setup.request_invalid", params: { field: "email" } },
    });
    expect(made.calls).toEqual([]);
    expect(await suite.db.select().from(venueCredentials)).toEqual([]);
  });
  it.each(["live", "prepare"] as const)(
    "rejects malformed %s email without writing credentials",
    async (mode) => {
      for (const value of [
        null,
        [],
        "smtp://secret",
        { ...email, port: null },
        { ...email, password: null },
      ]) {
        const made = mount();
        const response = await post(made.app, { ...body(mode), email: value });
        expect(response.status).toBe(400);
        const json = (await response.json()) as {
          error: { code: string; params: { field: string } };
        };
        expect(json.error.code).toBe(
          value === null || Array.isArray(value) || typeof value === "string"
            ? "setup.request_invalid"
            : "email.settings_invalid",
        );
        expect(made.calls).toEqual([]);
        expect(await suite.db.select().from(venueCredentials)).toEqual([]);
        expect(JSON.stringify(made.logs)).not.toContain(email.password);
      }
    },
  );
  it("reuses sealed email after a publishing failure without retaining settings in the resume file", async () => {
    const dir = mkdtempSync(join(tmpdir(), "waitron-email-provision-"));
    try {
      const operations = createSetupOperationStore(dir);
      const first = mount({
        operations,
        persistTrading: async () => {
          throw new Error("disk unavailable");
        },
      });
      const value = { ...body(), email };
      const failed = await post(first.app, value);
      expect(failed.status).toBe(500);
      expect(await failed.json()).toEqual({
        error: { code: "server.internal" },
      });
      expect(await resolveEmailDelivery(suite.db, ring, false)).toEqual({
        mode: "smtp",
        smtp: {
          url: "smtp://venue-user:smtp-secret-231q@smtp.example.test:587?requireTLS=true",
          from: { name: "Main room", address: "venue@example.test" },
        },
      });
      expect((await operations.read())?.phase).toBe("secret_sealed");
      const persisted = readFileSync(join(dir, "flows/setup/operation.json"), "utf8");
      for (const secret of [email.password, email.user, email.server, "fiscal-fixture"])
        expect(persisted).not.toContain(secret);
      const next = mount({ operations: createSetupOperationStore(dir) });
      expect((await post(next.app, value)).status).toBe(200);
      expect(next.calls).toEqual(["publish"]);
      expect((await operations.read())?.phase).toBe("complete");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it("resumes both credential seals when SMTP storage fails after the fiscal seal", async () => {
    const dir = mkdtempSync(join(tmpdir(), "waitron-email-seal-failure-"));
    await suite.db.run(sql`create trigger test_email_seal_failure before insert on venue_credentials
      when new.purpose = 'email.smtp' begin select raise(abort, 'fixture storage refusal'); end`);
    try {
      const operations = createSetupOperationStore(dir);
      const first = mount({ operations });
      const value = { ...body(), email };
      const failed = await post(first.app, value);
      expect(failed.status).toBe(500);
      expect(await failed.json()).toEqual({
        error: { code: "server.internal" },
      });
      expect(first.calls).toEqual(["provision"]);
      expect((await operations.read())?.phase).toBe("membership_seeded");
      expect((await suite.db.select().from(venueCredentials)).map((row) => row.purpose)).toEqual([
        "fiscal.aeat",
      ]);
      await suite.db.run(sql`drop trigger test_email_seal_failure`);
      const next = mount({ operations: createSetupOperationStore(dir) });
      expect((await post(next.app, value)).status).toBe(200);
      expect(next.calls).toEqual(["publish"]);
      expect(
        (await suite.db.select().from(venueCredentials)).map((row) => row.purpose).sort(),
      ).toEqual(["email.smtp", "fiscal.aeat"]);
      expect(await resolveEmailDelivery(suite.db, ring, false)).toEqual({
        mode: "smtp",
        smtp: {
          url: "smtp://venue-user:smtp-secret-231q@smtp.example.test:587?requireTLS=true",
          from: { name: "Main room", address: "venue@example.test" },
        },
      });
    } finally {
      await suite.db.run(sql`drop trigger if exists test_email_seal_failure`);
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it("allows a fiscal test before the wizard has collected email settings", async () => {
    const made = mount();
    const response = await post(made.app, body(), "/setup-api/fiscal-test");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "accepted" });
    expect(await suite.db.select().from(venueCredentials)).toEqual([]);
  });
});
