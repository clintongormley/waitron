import { seedModuleSettings } from "../test/module-settings.js";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { credentialRevision, loadKeyRing } from "@waitron/credentials";
import { hashPassword, hashPin, persons, startManagementSession } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  applyAllocatedTestVenue as applyAllocatedVenue,
  applyHistoricalTestVenue as applyVenue,
} from "@waitron/provisioning/testing/allocated-venue";
import { planVenue } from "@waitron/provisioning";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { FISCAL_SLOT, sealAeatSecret } from "@waitron/fiscal-verifactu";
import {
  makeAuthority,
  personalSubject,
} from "@waitron/fiscal-verifactu/test/certificate-fixtures.js";
import type { Logger } from "./logger.js";
import { ALL_MODULES } from "./modules.js";
import { mountFiscalCertificateApi } from "./fiscal-certificate-api.js";
import type { StartedServer } from "./boot.js";
import { serverFixture } from "./testing/server-fixture.js";
import { copyMigrationsRoot, awaitListening } from "./testing/boot-harness.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import { freePorts } from "./testing/free-ports.js";

const path = "/management-api/fiscal-certificate";
const authority = makeAuthority();
const installed = authority.issue({ policies: ["0.4.0.194112.1.1"] });
const keyEnv = {
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 5).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
};

describe("the certificate routes with the real Veri*Factu seat", () => {
  const suite = useVenueDb({
    migrations: migrationOptionsFor(manifestSets(), null),
    timeoutMs: 120_000,
  });
  const seat = FISCAL_SLOT.certificate!;

  async function venue(file = installed) {
    const ring = loadKeyRing({
      WAITRON_CREDENTIALS_KEY: randomBytes(32).toString("base64"),
      WAITRON_CREDENTIALS_KEY_VERSION: "1",
    });
    const result = await applyVenue(
      planVenue(
        {
          country: "ES",
          taxId: "89890001K",
          legalName: "WAITRON SL",
          name: "Main room",
          fiscalTerritory: "ES-common",
          invoiceLocales: ["es-ES"],
          addressLine1: "Calle Uno 1",
          addressLine2: null,
          postalCode: "28013",
          city: "Madrid",
          province: "Madrid",
          timeZone: "Europe/Madrid",
          dayCutover: "05:00",
          seriesCode: "A",
          correctiveSeriesCode: "R",
          admin: {
            displayName: "Owner",
            pinHash: hashPin("1234"),
            passwordHash: hashPassword("dashPass123"),
            email: "owner@example.test",
          },
        },
        ALL_MODULES,
      ),
      { db: suite.db, modules: ALL_MODULES },
    );
    await sealAeatSecret(
      {
        db: suite.db,
        ring,
        nodeId: result.nodeId,
        now: () => new Date("2026-10-18T09:00:00Z"),
      },
      {
        pfxBase64: file.pfx.toString("base64"),
        passphrase: file.passphrase,
        certKind: "sello",
      },
    );
    const cookie = await withTransaction(suite.db, async (tx) => {
      const [admin] = await tx
        .select({ id: persons.id })
        .from(persons)
        .where(eq(persons.email, "owner@example.test"));
      const session = await startManagementSession(tx, { method: "password", personId: admin!.id });
      await setFreshManagementSignIn(tx, session.token);
      return `${MANAGEMENT_COOKIE}=${session.token}`;
    });
    const logged: [string, string, unknown][] = [];
    const log: Logger = (level, event, fields) => {
      logged.push([level, event, fields]);
    };
    const app = new Hono();
    mountFiscalCertificateApi(
      app,
      {
        db: suite.db,
        ring,
        seat,
        nodeId: result.nodeId,
        environment: "preproduction",
        filing: () => true,
        practice: () => false,
        now: () => new Date("2026-10-18T10:00:00Z"),
      },
      log,
    );
    return { app, cookie, logged };
  }

  const revision = (db = suite.db) =>
    withTransaction(db, (tx) => credentialRevision(tx, { purpose: "fiscal.aeat" }));

  it("a wrong passphrase through the route is refused under the passphrase field and leaves the vault unchanged", async () => {
    const v = await venue();
    const before = await revision();
    const candidate = authority.issue();
    const pfxBase64 = candidate.pfx.toString("base64");
    const passphrase = "not-the-passphrase";
    const response = await v.app.request(path, {
      method: "POST",
      headers: { cookie: v.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ pfxBase64, passphrase, expectedRevision: before }),
    });
    const responseText = await response.clone().text();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      outcome: "refused",
      reason: "passphrase_wrong",
      field: "passphrase",
    });
    expect(await revision()).toBe(before);
    expect(v.logged.filter(([, event]) => event.startsWith("fiscal.certificate"))).toEqual([
      ["info", "fiscal.certificate_refused", { reason: "passphrase_wrong", field: "passphrase" }],
    ]);
    const everything = [responseText, ...v.logged.map((line) => JSON.stringify(line))].join("\n");
    expect(everything).not.toContain(passphrase);
    expect(everything).not.toContain(pfxBase64);
  });

  it("reads a file through the route and logs no file, passphrase, name or tax ID", async () => {
    const v = await venue();
    const read = async (candidate: { pfx: Buffer; passphrase: string }) => {
      const response = await v.app.request(`${path}/read`, {
        method: "POST",
        headers: { cookie: v.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({
          pfxBase64: candidate.pfx.toString("base64"),
          passphrase: candidate.passphrase,
        }),
      });
      expect(response.status).toBe(200);
      return response.json();
    };
    const holder = { kind: "company", legalName: "WAITRON SL", taxId: "89890001K" };
    expect(await read(installed)).toEqual({
      outcome: "read",
      holder,
      validUntil: "2030-01-01T00:00:00.000Z",
      fingerprint: installed.fingerprint,
      installed: true,
      nameDiffers: false,
    });
    const expired = authority.issue({ notAfter: new Date("2026-10-01T10:00:00Z") });
    expect(await read(expired)).toMatchObject({ outcome: "refused", reason: "expired", holder });
    expect(await read({ ...installed, passphrase: "not-it" })).toMatchObject({
      reason: "passphrase_wrong",
    });
    expect(v.logged).toEqual([]);
  });

  it("GET through the route shows the setup-installed certificate with the installer null", async () => {
    const v = await venue();
    const response = await v.app.request(path, { headers: { cookie: v.cookie } });
    expect(response.status).toBe(200);
    const card = (await response.json()) as {
      filing: boolean;
      revision: string | null;
      installed: { source: string; installedByName: string | null; kind: string } | null;
    };
    expect(card.filing).toBe(true);
    expect(card.revision).toBe(await revision());
    expect(card.installed).toMatchObject({
      source: "setup",
      installedByName: null,
      kind: "sello",
      installedAt: "2026-10-18T09:00:00.000Z",
    });
  });

  it("GET through the route names the person a certificate is issued to, and logs nothing", async () => {
    const v = await venue(authority.issue(personalSubject));
    const response = await v.app.request(path, { headers: { cookie: v.cookie } });
    expect(await response.json()).toMatchObject({
      installed: {
        organisation: null,
        taxId: null,
        holder: { kind: "person", legalName: "TEST SAMPLE FIXTURE", taxId: "00000000T" },
        nameDiffers: true,
      },
    });
    expect(v.logged).toEqual([]);
  });
});

const { beforeServerStarts, startServer } = serverFixture();

const boxes = {
  "fiscal-verifactu": {
    disabled: "fiscal-none",
    country: "ES",
    taxId: "B10101010",
    fiscalTerritory: "ES-common",
    invoiceLocales: ["es-ES"],
    postalCode: "28013",
    city: "Madrid",
    province: "Madrid",
    timeZone: "Europe/Madrid",
  },
  "fiscal-none": {
    disabled: "fiscal-verifactu",
    country: "GB",
    taxId: "GB100000001",
    fiscalTerritory: "GB-vat",
    invoiceLocales: ["en-GB"],
    postalCode: "EC1A 1AA",
    city: "London",
    province: "London",
    timeZone: "Europe/London",
  },
} as const;

for (const [fiscal, box] of Object.entries(boxes)) {
  describe(`a trading box whose fiscal module is ${fiscal}`, () => {
    const modules = ALL_MODULES.filter((m) => m.name !== box.disabled);
    const suite = useVenueDb({
      migrations: migrationOptionsFor(
        manifestSets().filter((s) => s.name !== box.disabled),
        null,
      ),
    });
    it(
      fiscal === "fiscal-verifactu"
        ? "serves GET /management-api/fiscal-certificate"
        : "answers 404 at /management-api/fiscal-certificate",
      async () => {
        beforeServerStarts();
        const venue = await applyAllocatedVenue(
          planVenue(
            {
              country: box.country,
              taxId: box.taxId,
              legalName: "Certificate box SL",
              fiscalTerritory: box.fiscalTerritory,
              postalCode: box.postalCode,
              city: box.city,
              province: box.province,
              timeZone: box.timeZone,
              invoiceLocales: [...box.invoiceLocales],
              name: "Main room",
              addressLine1: "Calle Mayor 1",
              addressLine2: null,
              dayCutover: "05:00",
              seriesCode: "A",
              correctiveSeriesCode: "R",
              admin: {
                displayName: "Owner",
                pinHash: hashPin("1234"),
                passwordHash: hashPassword("dashPass123"),
                email: "owner@example.test",
              },
            },
            modules,
          ),
          { db: suite.db, modules },
        );
        const cookie = await withTransaction(suite.db, async (tx) => {
          const [admin] = await tx
            .select({ id: persons.id })
            .from(persons)
            .where(eq(persons.email, "owner@example.test"));
          const session = await startManagementSession(tx, {
            method: "password",
            personId: admin!.id,
          });
          await setFreshManagementSignIn(tx, session.token);
          return `${MANAGEMENT_COOKIE}=${session.token}`;
        });
        const scratch = await mkdtemp(join(tmpdir(), "waitron-boot-fiscal-certificate-"));
        let server: StartedServer | undefined;
        try {
          await copyMigrationsRoot(join(scratch, "migrations"));
          await seedModuleSettings(suite.db, { [box.disabled]: false });
          const database = suite.db.all<{ file: string }>(sql`pragma database_list`)[0]!.file;
          const [port] = await freePorts(1);
          server = await startServer({
            ...keyEnv,
            WAITRON_HTTP_LANDING_PORT: "0",
            WAITRON_HTTP_PORT: String(port),
            WAITRON_STATE_DIR: scratch,
            WAITRON_VENUE_DIR: dirname(database),
            WAITRON_NODE_ID: venue.nodeId,
            WAITRON_MIGRATIONS_DIR: join(scratch, "migrations"),
            WAITRON_ENV: "preproduction",
          });
          await awaitListening(port!);
          const response = await fetch(`http://127.0.0.1:${port}${path}`, {
            headers: { cookie },
          });
          if (fiscal === "fiscal-verifactu") {
            expect(response.status).toBe(200);
            expect(await response.json()).toMatchObject({
              filing: false,
              installed: null,
              revision: null,
            });
          } else {
            expect(response.status).toBe(404);
          }
        } finally {
          await server?.close();
          await rm(scratch, { recursive: true, force: true });
        }
      },
    );
  });
}
