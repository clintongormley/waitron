import { cp, mkdtemp, readdir, rm } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { loadKeyRing } from "@waitron/credentials";
import { AppError } from "@waitron/shared";
import { enabledModules } from "@waitron/module";
import { drain } from "@waitron/fiscal-verifactu";
import { venueFiscalSelection, type VenueRequest } from "@waitron/provisioning";
import type { VerifactuClient } from "@waitron/verifactu";
import { aeatClientResolver } from "@waitron/fiscal-verifactu/src/aeat-transport.js";
import { makeAuthority } from "@waitron/fiscal-verifactu/test/certificate-fixtures.js";
import { createFakeAeat, keyOf } from "@waitron/verifactu/testing";
import { ALL_MODULES } from "./modules.js";
import { fiscalReadinessDatabaseKey, submitFiscalReadiness } from "./fiscal-readiness-runner.js";

vi.mock("node:timers/promises", { spy: true });

const dirs: string[] = [];
afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const venue: VenueRequest = {
  country: "ES",
  taxId: "B12345674",
  legalName: "Ready SL",
  taxpayerDomicile: "8 Tax Street, 28001 Madrid",
  name: "Prepared",
  fiscalTerritory: "ES-common",
  invoiceLocales: ["es-ES"],
  addressLine1: "1 High Street",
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

async function sampleRunner(refusals = 0, timeoutFirst = false, code = 1161) {
  vi.mocked(delay).mockClear();
  const stateDir = await mkdtemp(join(tmpdir(), "waitron-readiness-runner-verifactu-"));
  dirs.push(stateDir);
  const selected = venueFiscalSelection(ALL_MODULES, venue.fiscalTerritory);
  const modules = enabledModules(ALL_MODULES, selected.config);
  const now = new Date();
  const aeat = createFakeAeat({ serverNow: now });
  const real = aeat.client();
  let sent = 0;
  const keys: string[] = [];
  const incidents: boolean[] = [];
  const refusesFirst: VerifactuClient = {
    submit: async (header, records) => {
      incidents.push(header.RemisionVoluntaria?.Incidencia === "S");
      sent += records.length;
      for (const entry of records) {
        const record = "RegistroAlta" in entry ? entry.RegistroAlta : entry.RegistroAnulacion;
        keys.push(keyOf(record));
        if (sent <= refusals) aeat.reject(keyOf(record), code, "Valor incorrecto");
      }
      if (timeoutFirst && sent === 1) throw new Error("timeout");
      return { ...(await real.submit(header, records)), TiempoEsperaEnvio: 17 };
    },
    consultar: (...args) => real.consultar(...args),
  };

  const args: Parameters<typeof submitFiscalReadiness>[0] = {
    captureReply: true,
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
      drain: ({ db, environment, skipRetryMs, setupSample }, at) =>
        drain(
          {
            db,
            setupSample,
            resolveClient: async () => refusesFirst,
            environment,
            skipRetryMs,
          },
          at,
        ),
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

  return { args, now, keys, aeat, incidents, sent: () => sent };
}

function renamed(args: Parameters<typeof submitFiscalReadiness>[0]) {
  const legalName = "Changed SL";
  return {
    ...args,
    venue: { ...args.venue, legalName },
    readinessInput: { ...args.readinessInput, legalName },
  };
}

it("uses a different sample number after changing legal name within a minute", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(new Date("2026-12-20T12:00:02Z"));
    const { args, keys, now, aeat } = await sampleRunner();
    expect(await submitFiscalReadiness(args)).toEqual({ status: "accepted" });
    vi.setSystemTime(Date.now() + 2000);
    now.setTime(Date.now());
    aeat.setServerNow(now);
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-renamed-"));
    dirs.push(stateDir);
    const result = await submitFiscalReadiness({ ...renamed(args), stateDir });
    expect(new Set(keys).size).toBe(2);
    for (const [index, input] of [args, renamed(args)].entries()) {
      const prefix = fiscalReadinessDatabaseKey(input.readinessInput).slice(0, 18);
      expect(keys[index]).toContain(`|T${prefix}-0FH3G/1|`);
    }
    expect(result).toEqual({ status: "accepted" });
  } finally {
    vi.useRealTimers();
  }
});

it.each([true, false])(
  "can switch setup methods after a refusal (browser first %s)",
  async (browser) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { args, keys } = await sampleRunner(1);
    expect(await submitFiscalReadiness({ ...args, captureReply: browser })).toMatchObject({
      status: "rejected",
    });
    expect(await submitFiscalReadiness({ ...args, captureReply: !browser })).toEqual({
      status: "accepted",
    });
    expect(new Set(keys).size).toBe(2);
  },
);

it("resends the original sample immediately after a restart during submission", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  vi.useFakeTimers({ toFake: ["Date"] });
  const { args, keys, now, incidents } = await sampleRunner(0, true);
  expect(await submitFiscalReadiness(args)).toEqual({ status: "uncertain" });
  const folder = (await readdir(args.stateDir)).find((name) =>
    name.startsWith("fiscal-readiness-db-"),
  )!;
  const db = new DatabaseSync(join(args.stateDir, folder, "venue.db"));
  try {
    expect(
      db
        .prepare("update verifactu_submissions set estado = 'enviando', enviado_en = ?")
        .run(now.toISOString()).changes,
    ).toBe(1);
  } finally {
    db.close();
  }
  expect(await submitFiscalReadiness(args)).toEqual({ status: "accepted" });
  expect(keys).toEqual([keys[0], keys[0]]);
  expect(incidents).toEqual([false, true]);
  expect(delay).not.toHaveBeenCalled();
});

it("sends immediately after restarting with the same legal name", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-20T12:00:58Z"));
  const first = await sampleRunner(1);
  expect(await submitFiscalReadiness(first.args)).toMatchObject({ status: "rejected" });
  vi.setSystemTime(Date.now() + 3000);
  const restarted = await sampleRunner();
  await cp(first.args.stateDir, restarted.args.stateDir, { recursive: true });
  expect(await submitFiscalReadiness(restarted.args)).toEqual({ status: "accepted" });
  expect(new Set([...first.keys, ...restarted.keys]).size).toBe(2);
  expect(delay).not.toHaveBeenCalled();
});

it("sends immediately after a two-hour clock correction", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-20T12:00:58Z"));
  const { args, now, aeat, keys } = await sampleRunner(1);
  expect(await submitFiscalReadiness(args)).toMatchObject({ status: "rejected" });
  vi.setSystemTime(Date.now() - 7200000);
  now.setTime(Date.now());
  aeat.setServerNow(now);
  const retry = await submitFiscalReadiness(args);
  expect(new Set(keys).size).toBe(2);
  expect(delay).not.toHaveBeenCalled();
  expect(retry).toEqual({ status: "accepted" });
});

it("immediately retries a pending sample with its original number", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-20T12:00:02Z"));
  const { args, keys } = await sampleRunner(0, true);
  expect(await submitFiscalReadiness(args)).toEqual({ status: "uncertain" });
  const changed = renamed(args);
  expect(await submitFiscalReadiness(changed)).toEqual({ status: "accepted" });
  expect(await submitFiscalReadiness(args)).toEqual({ status: "accepted" });
  expect(keys).toHaveLength(3);
  expect(delay).not.toHaveBeenCalled();
  expect(keys[2]).toBe(keys[0]);
  expect(keys[1]).not.toBe(keys[0]);
});

it("keeps the command refusal on immediate and later retries without another send", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const { args, now, sent } = await sampleRunner(1);
  const command = { ...args, captureReply: false };
  for (const elapsed of [0, 0, 60000]) {
    now.setTime(now.getTime() + elapsed);
    expect(await submitFiscalReadiness(command)).toMatchObject({
      status: "rejected",
      rejections: [{ code: "1161" }],
    });
    expect(sent()).toBe(1);
  }
});

it("names an error of AEAT's own, and sends the same sample again", async () => {
  const { args, keys } = await sampleRunner(1, false, 1243);
  const rejections = [{ code: "1243", message: "Valor incorrecto" }];
  for (const press of [0, 1]) {
    expect(await submitFiscalReadiness(args)).toEqual({ status: "rejected", rejections });
    expect(keys[press]).toBe(keys[0]);
  }
});

it("sends a fresh sample when returning to an accepted legal name", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    const { args, now, aeat, keys } = await sampleRunner();
    for (const input of [args, renamed(args), args]) {
      expect(await submitFiscalReadiness(input)).toEqual({ status: "accepted" });
      vi.setSystemTime(Date.now() + 120_000);
      now.setTime(now.getTime() + 120_000);
      aeat.setServerNow(now);
    }
    expect(new Set(keys).size).toBe(3);
  } finally {
    vi.useRealTimers();
  }
});

it("returns the original duplicate refusal without another send after a conflict", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(new Date("2026-12-20T12:00:02Z"));
    const { args, keys, aeat } = await sampleRunner();
    expect(await submitFiscalReadiness(args)).toEqual({ status: "accepted" });
    aeat.dropRegistroDuplicadoDetail(keys[0]!);
    vi.setSystemTime(Date.now() + 2000);
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-conflict-"));
    dirs.push(stateDir);
    const other = { ...args, stateDir };
    const refusal = await submitFiscalReadiness(other);
    expect(refusal).toMatchObject({ status: "rejected", rejections: [{ code: "3000" }] });
    expect(await submitFiscalReadiness(other)).toEqual(refusal);
    expect(keys).toHaveLength(2);
  } finally {
    vi.useRealTimers();
  }
});

it.each([1, 5])("immediately sends a fresh sample after %i refusals", async (refusals) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-20T12:00:43Z"));
  const { args, keys, sent } = await sampleRunner(refusals);
  const result = await submitFiscalReadiness(args);
  expect(sent()).toBe(1);
  expect(result).toEqual({
    status: "rejected",
    rejections: [{ code: "1161", message: "Valor incorrecto" }],
  });
  for (let attempt = 2; attempt <= refusals; attempt++) {
    expect(await submitFiscalReadiness(args)).toEqual(result);
    expect(sent()).toBe(attempt);
  }
  const retry = await submitFiscalReadiness({ ...args, venue: { ...venue, name: "Corrected" } });
  expect(sent()).toBe(refusals + 1);
  expect(delay).not.toHaveBeenCalled();
  expect(new Set(keys).size).toBe(refusals + 1);
  expect(retry).toEqual({ status: "accepted" });
});

const replyCases = [
  "certificate",
  "soap",
  "server fault",
  "nested server fault",
  "empty fault",
  "timeout",
  "unreadable",
  "without capture",
];
it.each(replyCases)(
  "reports the isolated setup sample result through the submission client for %s",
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

    const fault =
      scenario === "nested server fault"
        ? "<faultcode>env:Server.Internal</faultcode><faultstring>Internal error</faultstring>"
        : scenario === "server fault"
          ? "<faultcode>env:Server</faultcode><faultstring>Codigo[103].Internal error</faultstring>"
          : "";
    const envelope = `<env:Envelope xmlns:env="http://schemas.xmlsoap.org/soap/envelope/"><env:Body><env:Fault>${fault}</env:Fault></env:Body></env:Envelope>`;
    let sends = 0;
    const args: Parameters<typeof submitFiscalReadiness>[0] = {
      captureReply: scenario !== "without capture",
      stateDir,
      modules,
      venue,
      contribution: {
        ...selected.contribution!,
        activationReadiness: "accepted-test-submission" as const,
        drain: (
          { db, ring: sampleRing, environment, skipRetryMs, observeTestReply, setupSample },
          at,
        ) =>
          drain(
            {
              db,
              environment,
              skipRetryMs,
              setupSample,
              resolveClient: aeatClientResolver({
                db,
                ring: sampleRing,
                observeTestReply,
                endpointFor: () => "https://example.test/soap",
                // What mtlsFetch throws when AEAT redirects the certificate to its refusal page.
                fetchFor: () => ({
                  fetch: async () => {
                    if (++sends > 1) throw new Error("timeout");
                    if (scenario.endsWith("fault")) return new Response(envelope, { status: 500 });
                    if (scenario === "soap")
                      return new Response(
                        '<env:Envelope xmlns:env="http://schemas.xmlsoap.org/soap/envelope/"><env:Body><env:Fault><faultcode>env:Client</faultcode><faultstring>Codigo[4112].Certificate refused.</faultstring></env:Fault></env:Body></env:Envelope>',
                      );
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
    };

    const result = await submitFiscalReadiness(args);
    if (scenario === "soap") {
      expect(result).toEqual({
        status: "rejected",
        rejections: [{ code: "4112", message: "Certificate refused." }],
      });
      return;
    }
    if (scenario === "empty fault") {
      expect(result).toEqual({
        status: "uncertain",
        reply: { status: 500, receivedAt: expect.any(String), body: envelope },
      });
      return;
    }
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
    for (let attempt = 2; attempt <= 3; attempt++) {
      const retry = await submitFiscalReadiness(args);
      expect(sends).toBe(attempt);
      expect(retry).toEqual({ status: "uncertain" });
      now.setMinutes(now.getMinutes() + 1);
    }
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
