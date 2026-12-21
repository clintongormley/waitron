import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { loadKeyRing } from "@waitron/credentials";
import { AppError } from "@waitron/shared";
import { enabledModules } from "@waitron/module";
import { drain } from "@waitron/fiscal-verifactu";
import { venueFiscalSelection, type VenueRequest } from "@waitron/provisioning";
import type { RegistroAlta, RegistroAnulacion, VerifactuClient } from "@waitron/verifactu";
import { aeatClientResolver } from "@waitron/fiscal-verifactu/src/aeat-transport.js";
import { makeAuthority } from "@waitron/fiscal-verifactu/test/certificate-fixtures.js";
import { createFakeAeat, keyOf } from "@waitron/verifactu/testing";
import { ALL_MODULES } from "./modules.js";
import { submitFiscalReadiness } from "./fiscal-readiness-runner.js";

const dirs: string[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const venue: VenueRequest = {
  country: "ES",
  taxId: "B12345674",
  legalName: "Ready SL",
  taxpayerDomicile: "Calle Fiscal 8, 28001 Madrid",
  name: "Prepared",
  fiscalTerritory: "ES-common",
  invoiceLocales: ["es-ES"],
  addressLine1: "Calle 1",
  addressLine2: null,
  postalCode: "28001",
  city: "Madrid",
  province: "Madrid",
  timeZone: "Europe/Madrid",
  dayCutover: "06:00",
  seriesCode: "F",
  fullSeriesCode: "FF",
  correctiveSeriesCode: "R",
  admin: { displayName: "Admin", email: "admin@example.test", pinHash: "pin", passwordHash: "pw" },
};

it("reports AEAT’s refusal and submits a fresh sample on retry", async () => {
  const stateDir = await mkdtemp(join(tmpdir(), "waitron-readiness-runner-verifactu-"));
  dirs.push(stateDir);
  const selected = venueFiscalSelection(ALL_MODULES, venue.fiscalTerritory);
  const modules = enabledModules(ALL_MODULES, selected.config);
  // The sale and its submission take the wall clock; a minute later the submission is due.
  const now = new Date(Date.now() + 60_000);
  const aeat = createFakeAeat({ serverNow: now });
  const real = aeat.client();
  let sent = 0;
  const refusesFirst: VerifactuClient = {
    submit: (header, records) => {
      sent += records.length;
      for (const entry of records) {
        const record: RegistroAlta | RegistroAnulacion =
          "RegistroAlta" in entry ? entry.RegistroAlta : entry.RegistroAnulacion;
        if (sent === 1) aeat.reject(keyOf(record), 1161, "Valor incorrecto");
      }
      return real.submit(header, records);
    },
    consultar: (...args) => real.consultar(...args),
  };

  const args: Parameters<typeof submitFiscalReadiness>[0] = {
    stateDir,
    modules,
    venue,
    contribution: {
      ...selected.contribution!,
      activationReadiness: "accepted-test-submission" as const,
      provisioningSecret: {
        required: () => false,
        validate: (raw: unknown) => raw,
        seal: async () => {},
      },
      drain: ({ db, environment, skipRetryMs }, at) =>
        drain({ db, resolveClient: async () => refusesFirst, environment, skipRetryMs }, at),
    },
    secret: undefined,
    ring: {} as never,
    readinessInput: {
      requirement: "accepted-test-submission",
      fiscalModule: selected.contribution!.id,
      country: venue.country,
      taxId: venue.taxId,
      legalName: venue.legalName,
      fiscalTerritory: venue.fiscalTerritory,
      submissionTarget: null,
      certificateFingerprint: null,
      certificateKind: null,
      moduleVersions: { core: 1 },
      applicationVersion: "0.0.0",
    },
    now: () => now,
  };

  const result = await submitFiscalReadiness(args);
  expect(sent).toBe(1);
  expect(result).toEqual({
    status: "rejected",
    rejections: [{ code: "1161", message: "Valor incorrecto" }],
  });
  await expect(submitFiscalReadiness(args)).resolves.toEqual({ status: "uncertain" });
  expect(sent).toBe(1);
  now.setMinutes(now.getMinutes() + 2);
  const retry = await submitFiscalReadiness({ ...args, venue: { ...venue, name: "Corrected" } });
  expect(sent).toBe(2);
  expect(retry).toEqual({ status: "accepted" });
});

it.each(["certificate", "timeout", "unreadable", "without capture"])(
  "reports the sample result for %s",
  async (scenario) => {
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-readiness-runner-certificate-"));
    dirs.push(stateDir);
    const selected = venueFiscalSelection(ALL_MODULES, venue.fiscalTerritory);
    const modules = enabledModules(ALL_MODULES, selected.config);
    const ring = loadKeyRing({
      WAITRON_CREDENTIALS_KEY: randomBytes(32).toString("base64"),
      WAITRON_CREDENTIALS_KEY_VERSION: "1",
    });
    const now = new Date(Date.now() + 60_000);
    const certificate = makeAuthority().issue();

    const result = await submitFiscalReadiness({
      captureReply: scenario !== "without capture",
      stateDir,
      modules,
      venue,
      contribution: {
        ...selected.contribution!,
        activationReadiness: "accepted-test-submission" as const,
        drain: ({ db, ring: sampleRing, environment, skipRetryMs, observeTestReply }, at) =>
          drain(
            {
              db,
              environment,
              skipRetryMs,
              resolveClient: aeatClientResolver({
                db,
                ring: sampleRing,
                observeTestReply,
                endpointFor: () => "https://example.test/soap",
                // What mtlsFetch throws when AEAT redirects the certificate to its refusal page.
                fetchFor: () => ({
                  fetch: async () => {
                    if (scenario === "timeout") throw new Error("timeout");
                    if (scenario !== "certificate")
                      return new Response(" <broken>\n", { status: 502 });
                    throw new AppError("fiscal.certificate_not_accepted", {
                      page: "erro4011.html",
                    });
                  },
                  close: async () => {},
                }),
              }).resolve,
            },
            at,
          ),
      },
      secret: {
        pfxBase64: certificate.pfx.toString("base64"),
        passphrase: certificate.passphrase,
        certKind: "sello",
      },
      ring,
      readinessInput: {
        requirement: "accepted-test-submission",
        fiscalModule: selected.contribution!.id,
        country: venue.country,
        taxId: venue.taxId,
        legalName: venue.legalName,
        fiscalTerritory: venue.fiscalTerritory,
        submissionTarget: null,
        certificateFingerprint: null,
        certificateKind: null,
        moduleVersions: { core: 1 },
        applicationVersion: "0.0.0",
      },
      now: () => now,
    });

    if (scenario === "unreadable") {
      expect(result).toEqual({
        status: "uncertain",
        reply: { status: 502, receivedAt: expect.any(String), body: " <broken>\n" },
      });
      return;
    }
    if (scenario !== "certificate") {
      expect(result).toEqual({ status: "uncertain" });
      return;
    }
    expect(result).toEqual({
      status: "rejected",
      rejections: [{ code: "fiscal.certificate_not_accepted", message: null }],
    });
  },
);

it("uses one supplied isolated issue reading for the sample invoice and actual generation, apart from tender time", async () => {
  const {
    submitFiscalReadiness: submit,
    fiscalReadinessInput,
    fiscalReadinessDatabaseKey,
  } = await import("@waitron/provisioning");
  const { DatabaseSync } = await import("node:sqlite");
  const stateDir = await mkdtemp(join(tmpdir(), "readiness-zone-generation-"));
  dirs.push(stateDir);
  const selected = venueFiscalSelection(ALL_MODULES, venue.fiscalTerritory);
  const modules = enabledModules(ALL_MODULES, selected.config);
  const contribution = {
    ...selected.contribution!,
    drain: async () => ({
      ...(await import("@waitron/fiscal")).emptyDrainResult(),
      recordsAccepted: 1,
    }),
  };
  const input = fiscalReadinessInput({
    venue,
    contribution,
    secret: undefined,
    moduleVersions: { core: 1 },
    applicationVersion: "saved-zone-reading",
  });
  const clock = vi.fn(() => ({
    now: () => ({
      instant: new Date("2026-10-14T23:30:00Z"),
      offsetMinutes: 0,
      confident: true,
      confidence: "anchored" as const,
      anchorAgeSeconds: 0,
    }),
    anchor: () => {
      throw new Error("unused anchor");
    },
    currentAnchor: () => null,
  }));
  await expect(
    submit({
      stateDir,
      modules,
      venue,
      contribution,
      secret: undefined,
      ring: {} as never,
      readinessInput: input,
      clock,
      now: () => new Date("2026-10-20T12:00:00Z"),
    }),
  ).resolves.toEqual({ status: "accepted" });
  expect(clock).toHaveBeenCalledTimes(1);
  const db = new DatabaseSync(
    join(stateDir, `fiscal-readiness-db-${fiscalReadinessDatabaseKey(input)}`, "venue.db"),
  );
  try {
    expect(db.prepare("select issued_at, issued_offset_minutes from sales").all()).toEqual([
      { issued_at: "2026-10-14T23:30:00.000Z", issued_offset_minutes: 120 },
    ]);
    expect(
      db
        .prepare(
          "select fecha_expedicion_factura, fecha_hora_huso_gen_registro, offset_minutos from verifactu_records",
        )
        .all(),
    ).toEqual([
      {
        fecha_expedicion_factura: "2026-10-15",
        fecha_hora_huso_gen_registro: "2026-10-14T23:30:00.000Z",
        offset_minutos: 120,
      },
    ]);
    expect(db.prepare("select settled_at from tenders").all()).toEqual([
      { settled_at: "2026-10-20T12:00:00.000Z" },
    ]);
  } finally {
    db.close();
  }
});
