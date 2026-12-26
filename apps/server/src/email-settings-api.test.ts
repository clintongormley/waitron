import { SMTP_TEST } from "./i18n/smtp-test.js";
import { fixturePasswordHash, fixturePinHash } from "./testing/known-secret-hashes.js";
import { saveSmtpForTest } from "./testing/saved-smtp.js";
import { seedPersons, setBuiltInRoleForTest } from "@waitron/identity/test/person-rows.js";
import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import {
  readActivityForSubject,
  settings as documents,
  withTransaction,
  withFoldedPersonChanges,
} from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { persons, startManagementSession } from "@waitron/identity";
import { applyHistoricalTestVenue as applyVenue } from "@waitron/provisioning/testing/allocated-venue";
import { planVenue } from "@waitron/provisioning";
import {
  deleteCredential,
  loadKeyRing,
  putCredential,
  venueCredentials,
  tryGetCredential,
} from "@waitron/credentials";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import type { Logger } from "./logger.js";
import { ALL_MODULES } from "./modules.js";
import { readSavedSmtp, resolveInvoiceEmailDelivery } from "./email-delivery.js";
import { mountEmailInboxApi } from "./email-inbox-api.js";
import { mountEmailSettingsApi } from "./email-settings-api.js";
import { paidEmailRouting } from "./paid-email-routing.js";
import { sendSmtpTestMessage } from "./smtp-test-message.js";
import { smtpRig, smtpTestTls } from "./testing/smtp-settings-fixture.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
const ring = loadKeyRing({
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 9).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
});
let nif = 76_000_000;
async function setupVenue(): Promise<{ admin: string; manager: string; staff: string }> {
  nif += 1;
  await applyVenue(
    planVenue(
      {
        country: "ES",
        taxId: `${nif}K`,
        legalName: "Inbox Test SL",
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
          displayName: "Admin",
          pinHash: fixturePinHash("1234"),
          passwordHash: fixturePasswordHash("dashPass123"),
          email: "owner@example.test",
        },
      },
      ALL_MODULES,
    ),
    { db: suite.db, modules: ALL_MODULES },
  );
  const sessions = await withTransaction(suite.db, async (tx) => {
    const start = async (role: "manager" | "staff") => {
      const [inserted] = await seedPersons(tx, {
        displayName: role,
        pinHash: fixturePinHash("1234"),
        role,
        email: `${role}@example.test`,
      });
      return startManagementSession(tx, { method: "password", personId: inserted!.id });
    };
    const [admin] = await tx
      .select({ id: persons.id })
      .from(persons)
      .where(eq(persons.email, "owner@example.test"));
    return {
      admin: await startManagementSession(tx, { method: "password", personId: admin!.id }),
      manager: await start("manager"),
      staff: await start("staff"),
    };
  });
  await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, sessions.admin.token));
  return {
    admin: `${MANAGEMENT_COOKIE}=${sessions.admin.token}`,
    manager: `${MANAGEMENT_COOKIE}=${sessions.manager.token}`,
    staff: `${MANAGEMENT_COOKIE}=${sessions.staff.token}`,
  };
}

const settings = {
  server: "smtp.example.test",
  port: 587,
  encryption: "starttls",
  user: "smtp-user",
  password: "p@ss:word",
  from: "venue@example.test",
};
const path = "/management-api/email/settings";
function mount(
  intent: "demo" | "prepare" | "live" | undefined = "live",
  log: Logger = () => {},
  sendTest?: typeof sendSmtpTestMessage,
  devMode = false,
) {
  const app = new Hono();
  mountEmailSettingsApi(
    app,
    {
      venueLocale: "es-ES",
      db: suite.db,
      ring,
      config: { onboardingIntent: intent, devMode },
      ...(sendTest === undefined ? {} : { sendTest }),
    },
    log,
  );
  return app;
}
const request = (app: Hono, cookie: string | undefined, body?: unknown) =>
  app.request(path, {
    method: body === undefined ? "GET" : "PUT",
    headers: { ...(cookie === undefined ? {} : { cookie }), "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

it("reports whether Cloud can send invoices on a Live box without a mail server", async () => {
  const { manager } = await setupVenue();
  const app = new Hono();
  const config = { onboardingIntent: "live", devMode: false } as const;
  let paid = true;
  const routing = paidEmailRouting(suite.db, ring, config, {
    paidEmailRelayEnabled: async () => paid,
  });
  mountEmailSettingsApi(
    app,
    {
      venueLocale: "es-ES",
      db: suite.db,
      ring,
      config,
      paidCloudEmail: () => routing.paidRelayAllowed(suite.db),
    },
    () => {},
  );
  for (const expected of [true, false]) {
    paid = expected;
    const response = await request(app, manager);
    expect(response.status).toBe(200);
    const view = await response.json();
    expect(view).toMatchObject({ paidCloudEmail: expected, settings: null });
    expect(view).not.toHaveProperty("cloudStaffEmail");
  }
});

describe("Cloud staff email settings", () => {
  const approval = "https://cloud.example.test/account/staff-email#payload=test&signature=test";
  const wireCloud = (status: boolean | null = false) => ({
    staffEmailStatus: vi.fn(async () => status),
    startStaffEmailApproval: vi.fn(async () => approval),
    checkStaffEmail: vi.fn(async () => "on" as const),
  });
  const cloudApp = (
    cloud: ReturnType<typeof wireCloud>,
    onboardingIntent: "demo" | "prepare" | "live" = "prepare",
    environment: "preproduction" | "production" = "preproduction",
    devMode = false,
  ) => {
    const app = new Hono();
    mountEmailSettingsApi(
      app,
      {
        venueLocale: "es-ES",
        db: suite.db,
        ring,
        config: { onboardingIntent, environment, devMode },
        cloud,
      },
      () => {},
    );
    return app;
  };
  const act = (app: Hono, cookie: string, action: string) =>
    app.request(`${path}/cloud/${action}`, { method: "POST", headers: { cookie } });

  it("shows the actions only on a paired non-development Prepare test box and reads no Cloud grant", async () => {
    const { manager } = await setupVenue();
    const cloud = wireCloud();
    const eligible = cloudApp(cloud);
    expect(await (await request(eligible, manager)).json()).toMatchObject({
      cloudStaffEmail: false,
    });
    for (const ineligible of [
      cloudApp(cloud, "demo"),
      cloudApp(cloud, "live"),
      cloudApp(cloud, "prepare", "production"),
      cloudApp(cloud, "prepare", "preproduction", true),
      cloudApp(wireCloud(null)),
    ]) {
      expect(await (await request(ineligible, manager)).json()).not.toHaveProperty(
        "cloudStaffEmail",
      );
      expect((await act(ineligible, manager, "enable")).status).toBe(409);
      expect((await act(ineligible, manager, "check")).status).toBe(409);
    }
    expect(cloud.startStaffEmailApproval).not.toHaveBeenCalled();
    expect(cloud.checkStaffEmail).not.toHaveBeenCalled();
  });

  it("requires Manage the system for both actions before consulting Cloud", async () => {
    const { staff } = await setupVenue();
    const cloud = wireCloud();
    const app = cloudApp(cloud);
    for (const action of ["enable", "check"]) {
      const response = await act(app, staff, action);
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({
        error: { code: "authorization.not_permitted", params: { permission: "system.manage" } },
      });
    }
    expect(cloud.staffEmailStatus).not.toHaveBeenCalled();
  });

  it("returns the approval link without caching and checks the grant without changing SMTP", async () => {
    const { admin, manager } = await setupVenue();
    const app = cloudApp(wireCloud());
    expect((await request(app, admin, settings)).status).toBe(200);
    const before = await suite.db.select().from(venueCredentials);
    const enable = await act(app, manager, "enable");
    expect(enable.headers.get("cache-control")).toBe("no-store");
    expect(await enable.json()).toEqual({ url: approval });
    expect(await (await act(app, manager, "check")).json()).toEqual({ status: "on" });
    expect(await suite.db.select().from(venueCredentials)).toEqual(before);
  });

  it.each(["enable", "check"])(
    "reports local pairing read failures as Cloud unavailable for %s",
    async (action) => {
      const { manager } = await setupVenue();
      const cloud = wireCloud();
      cloud.staffEmailStatus.mockRejectedValue(new Error("unreadable pairing"));
      const reply = await act(cloudApp(cloud), manager, action);
      expect(reply.status).toBe(503);
      expect(await reply.json()).toMatchObject({ error: { code: "cloud.unavailable" } });
    },
  );

  it("still shows the saved mail server if the local Cloud pairing cannot be read", async () => {
    const { admin } = await setupVenue();
    const cloud = wireCloud();
    cloud.staffEmailStatus.mockRejectedValue(new Error("unreadable pairing"));
    const app = cloudApp(cloud);
    expect((await request(app, admin, settings)).status).toBe(200);
    const reply = await request(app, admin);
    expect(reply.status).toBe(200);
    expect(await reply.json()).toMatchObject({ settings: { server: settings.server } });
  });
});

describe("daily report settings", () => {
  const reportPath = `${path}/daily-report`;
  const put = (app: Hono, cookie: string, body: unknown) =>
    app.request(reportPath, {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  it("starts off and saves a choice of people who can read Sales & takings", async () => {
    const { manager } = await setupVenue();
    const app = mount();
    const headers = { cookie: manager };
    const response = await app.request(reportPath, { headers });
    expect(response.status).toBe(200);
    const initial = await response.json();
    expect(initial).toMatchObject({ enabled: false, recipientIds: [], revision: 0 });
    expect(initial.recipients).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: "manager" })]),
    );
    expect(initial.recipients).not.toContainEqual(expect.objectContaining({ name: "staff" }));
    const recipientIds = [
      initial.recipients.find((row: { name: string }) => row.name === "manager").id,
    ];
    expect((await put(app, manager, { enabled: true, recipientIds, revision: 0 })).status).toBe(
      200,
    );
    expect(await (await app.request(reportPath, { headers })).json()).toMatchObject({
      enabled: true,
      recipientIds,
      revision: 1,
    });
  });

  it("requires system management and report access to enable delivery", async () => {
    const { manager, staff } = await setupVenue();
    const app = mount();
    const body = { enabled: true, recipientIds: [], revision: 0 };
    const withoutSystem = await put(app, staff, body);
    expect(withoutSystem.status).toBe(403);
    expect(await withoutSystem.json()).toMatchObject({
      error: { code: "authorization.not_permitted", params: { permission: "system.manage" } },
    });
    await withTransaction(suite.db, async (tx) => {
      tx.run(
        sql`update roles set permissions = '["system.manage"]' where built_in_key = 'manager'`,
      );
    });
    const withoutReports = await put(app, manager, body);
    expect(withoutReports.status).toBe(403);
    expect(await withoutReports.json()).toMatchObject({
      error: { code: "authorization.not_permitted", params: { permission: "report.view" } },
    });
  });
});

describe("SMTP settings", () => {
  it.each(["PUT", "DELETE"])(
    "requires confirmation before %s changes SMTP credentials",
    async (method) => {
      const venue = await setupVenue();
      const app = mount();
      expect((await request(app, venue.admin, settings)).status).toBe(200);
      await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, venue.admin, false));
      const before = await suite.db.select().from(venueCredentials);
      const response = await app.request(path, {
        method,
        headers: { cookie: venue.admin, "content-type": "application/json" },
        ...(method === "PUT"
          ? { body: JSON.stringify({ ...settings, server: "next.example.test" }) }
          : {}),
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: { code: "management_session.proof_required", params: {} },
      });
      expect(await suite.db.select().from(venueCredentials)).toEqual(before);
    },
  );
  it("seals an admin's settings and routes invoice mail through them without returning secrets", async () => {
    const venue = await setupVenue();
    const logs: unknown[] = [];
    const app = mount("live", (...args) => {
      logs.push(args);
    });
    const response = await request(app, venue.admin, settings);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ saved: true });
    expect(
      await withTransaction(suite.db, (tx) =>
        tryGetCredential(tx, ring, { purpose: "email.smtp" }),
      ),
    ).toEqual({ url: "smtp://smtp-user:p%40ss%3Aword@smtp.example.test:587?requireTLS=true" });
    const [owner] = await suite.db
      .select({ id: persons.id })
      .from(persons)
      .where(eq(persons.email, "owner@example.test"));
    expect(
      (await suite.db.select().from(documents)).find((row) => row.module === "mail"),
    ).toMatchObject({ doc: { from: "venue@example.test" }, updatedBy: owner!.id });
    expect(
      await resolveInvoiceEmailDelivery(suite.db, ring, {
        onboardingIntent: "live",
        devMode: false,
      }),
    ).toEqual({
      mode: "smtp",
      smtp: {
        url: "smtp://smtp-user:p%40ss%3Aword@smtp.example.test:587?requireTLS=true",
        from: { name: "Main room", address: "venue@example.test" },
      },
    });
    const rows = await suite.db.select().from(venueCredentials);
    expect(JSON.stringify(rows)).not.toContain("p@ss:word");
    expect(JSON.stringify(rows)).not.toContain("smtp-user");
    const read = await request(app, venue.admin);
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual({
      mode: "smtp",
      editable: true,
      settings: {
        server: "smtp.example.test",
        port: 587,
        encryption: "starttls",
        from: "venue@example.test",
        hasAuthentication: true,
      },
    });
    expect(JSON.stringify(logs)).not.toContain("smtp-user");
    expect(JSON.stringify(logs)).not.toContain("p@ss:word");
  });
  it("replaces a sealed setting with implicit TLS and no authentication", async () => {
    const venue = await setupVenue();
    const app = mount();
    expect((await request(app, venue.admin, settings)).status).toBe(200);
    expect(
      (
        await request(app, venue.admin, {
          server: "next.example.test",
          port: 465,
          encryption: "tls",
          from: "next@example.test",
        })
      ).status,
    ).toBe(200);
    expect(
      await resolveInvoiceEmailDelivery(suite.db, ring, {
        onboardingIntent: "live",
        devMode: false,
      }),
    ).toEqual({
      mode: "smtp",
      smtp: {
        url: "smtps://next.example.test:465",
        from: { name: "Main room", address: "next@example.test" },
      },
    });
    expect(await (await request(app, venue.admin)).json()).toEqual({
      mode: "smtp",
      editable: true,
      settings: {
        server: "next.example.test",
        port: 465,
        encryption: "tls",
        from: "next@example.test",
        hasAuthentication: false,
      },
    });
    expect(await suite.db.select().from(venueCredentials)).toHaveLength(1);
  });
  it("reports missing live SMTP so the card can ask for settings", async () => {
    const venue = await setupVenue();
    await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, venue.admin, false));
    expect(await (await request(mount(), venue.admin)).json()).toEqual({
      mode: "unconfigured",
      editable: true,
      settings: null,
    });
  });
  it.each(["GET", "PUT"])(
    "refuses unauthenticated %s before reading or writing",
    async (method) => {
      await setupVenue();
      const response = await request(mount(), undefined, method === "PUT" ? settings : undefined);
      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({
        error: { code: "management_session.required" },
      });
      expect(await suite.db.select().from(venueCredentials)).toHaveLength(0);
    },
  );
  it.each(["GET", "PUT"])("refuses staff %s without system.manage", async (method) => {
    const venue = await setupVenue();
    const response = await request(mount(), venue.staff, method === "PUT" ? settings : undefined);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
    expect(await suite.db.select().from(venueCredentials)).toHaveLength(0);
  });
  it.each(["demo"] as const)(
    "refuses a change in %s and leaves its configured credential intact",
    async (intent) => {
      const venue = await setupVenue();
      await withTransaction(suite.db, (tx) =>
        saveSmtpForTest(tx, ring, {
          url: "smtps://old:old-secret@old.example.test:465",
          from: "old@example.test",
        }),
      );
      const app = mount(intent);
      const response = await request(app, venue.admin, settings);
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({
        error: { code: "email.settings_not_allowed", params: {} },
      });
      expect(await withTransaction(suite.db, (tx) => readSavedSmtp(tx, ring))).toEqual({
        url: "smtps://old:old-secret@old.example.test:465",
        from: "old@example.test",
      });
      const read = await request(app, venue.admin);
      expect(await read.json()).toEqual({
        mode: "local_capture",
        editable: false,
        settings: null,
      });
    },
  );
  it("a preparing venue without credentials reports unconfigured mail", async () => {
    const venue = await setupVenue();
    expect(await (await request(mount("prepare"), venue.admin)).json()).toEqual({
      mode: "unconfigured",
      editable: true,
      settings: null,
    });
  });
  it.each([
    ["server", ""],
    ["server", "secret@example.test"],
    ["server", "smtp://example.test"],
    ["server", "example.test?password=secret"],
    ["port", null],
    ["port", "587"],
    ["port", 0],
    ["port", 65536],
    ["port", 587.5],
    ["encryption", null],
    ["encryption", ["tls"]],
    ["encryption", "none"],
    ["from", ""],
    ["from", "secret\r\nBcc: other@example.test"],
    ["from", "not-an-address"],
    ["user", null],
    ["password", null],
    ["password", ""],
  ])(
    "refuses invalid %s without changing the credential or echoing the value",
    async (field, value) => {
      const venue = await setupVenue();
      const response = await request(mount(), venue.admin, {
        ...settings,
        [field as string]: value,
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: { code: "email.settings_invalid", params: { field } },
      });
      expect(await suite.db.select().from(venueCredentials)).toHaveLength(0);
    },
  );
});

describe("SMTP settings test request", () => {
  const testRequest = (app: Hono, cookie: string | undefined, body: unknown) =>
    app.request(path + "/test", {
      method: "POST",
      headers: { ...(cookie === undefined ? {} : { cookie }), "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  it("tests proposed TLS settings against real SMTP, using the session person's address without saving", async () => {
    const venue = await setupVenue();
    await suite.db
      .update(persons)
      .set({ locale: "gl-ES" })
      .where(eq(persons.email, "manager@example.test"));
    const rig = await smtpRig("accepted", true);
    const logs: unknown[] = [];
    try {
      const app = mount(
        "live",
        (...args) => {
          logs.push(args);
        },
        async (config, recipient, options) => {
          await withTransaction(suite.db, async () => {});
          return sendSmtpTestMessage(config, recipient, { ...options, ca: smtpTestTls.caCertPem });
        },
      );
      const response = await testRequest(app, venue.manager, {
        server: "127.0.0.1",
        port: Number(new URL(rig.config.url).port),
        encryption: "tls",
        from: "venue@example.test",
        recipient: "attacker@example.test",
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ accepted: true });
      expect(rig.messages).toHaveLength(1);
      expect(rig.messages[0]).toContain(`Subject: ${SMTP_TEST["gl-ES"].subject}`);
      expect(rig.messages[0]).toContain("To: manager@example.test");
      expect(rig.messages[0]).toContain("From: Main room <venue@example.test>");
      expect(rig.messages[0]).not.toContain("attacker@example.test");
      expect(await suite.db.select().from(venueCredentials)).toHaveLength(0);
      expect(JSON.stringify(logs)).not.toContain("manager@example.test");
    } finally {
      await rig.close();
    }
  });
  it("returns only a refusal code from a plaintext-only SMTP server and saves nothing", async () => {
    const venue = await setupVenue();
    const rig = await smtpRig("accepted");
    try {
      const response = await testRequest(mount(), venue.manager, {
        server: "127.0.0.1",
        port: Number(new URL(rig.config.url).port),
        encryption: "starttls",
        from: "venue@example.test",
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        accepted: false,
        code: "email.test_starttls_refused",
      });
      expect(rig.messages).toHaveLength(0);
      expect(await suite.db.select().from(venueCredentials)).toHaveLength(0);
    } finally {
      await rig.close();
    }
  });
  it.each(["missing", "staff"])("refuses %s authorization before testing", async (role) => {
    const venue = await setupVenue();
    const response = await testRequest(
      mount(),
      role === "missing" ? undefined : venue.staff,
      settings,
    );
    expect(response.status).toBe(role === "missing" ? 401 : 403);
    expect(await response.json()).toMatchObject({
      error: {
        code: role === "missing" ? "management_session.required" : "authorization.not_permitted",
      },
    });
  });
  it.each(["demo"] as const)("refuses a proposed SMTP test in %s", async (intent) => {
    const venue = await setupVenue();
    const response = await testRequest(mount(intent), venue.manager, settings);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: { code: "email.settings_not_allowed", params: {} },
    });
  });
  it("refuses malformed test settings with a field code and without secrets", async () => {
    const venue = await setupVenue();
    const response = await testRequest(mount(), venue.manager, {
      ...settings,
      server: "smtp://password@example.test",
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "email.settings_invalid", params: { field: "server" } },
    });
  });
});

describe("SMTP settings boundary cases", () => {
  it.each([
    ["smtp://private:secret@smtp.example.test?password=also-secret", 587, "starttls"],
    ["smtps://private:secret@smtp.example.test", 465, "tls"],
  ] as const)(
    "reads CLI credentials with default ports without exposing URL credentials or query values: %s",
    async (url, port, encryption) => {
      const venue = await setupVenue();
      await withTransaction(suite.db, (tx) =>
        saveSmtpForTest(tx, ring, { url, from: "venue@example.test" }),
      );
      expect(await (await request(mount(), venue.admin)).json()).toEqual({
        mode: "smtp",
        editable: true,
        settings: {
          server: "smtp.example.test",
          port,
          encryption,
          from: "venue@example.test",
          hasAuthentication: true,
        },
      });
    },
  );
  it.each(["private-secret", "https://private:secret@example.test", "smtp:private-secret"])(
    "refuses an unusable CLI URL without disclosing it: %s",
    async (url) => {
      const venue = await setupVenue();
      const logs: unknown[] = [];
      await withTransaction(suite.db, (tx) =>
        saveSmtpForTest(tx, ring, { url, from: "venue@example.test" }),
      );
      const response = await request(
        mount("live", (...args) => {
          logs.push(args);
        }),
        venue.admin,
      );
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({
        error: {
          code: "credentials.unusable",
          params: { purpose: "email.smtp", field: "url" },
        },
      });
      expect(JSON.stringify(logs)).not.toContain("secret");
    },
  );
  it.each([
    ["server", "[broken"],
    ["server", "example.test:9999"],
    ["server", "bad server.test"],
    ["from", null],
    ["user", ""],
  ])("rejects malformed authority or unpaired authentication: %s=%s", async (field, value) => {
    const venue = await setupVenue();
    const response = await request(mount(), venue.admin, {
      ...settings,
      [field as string]: value,
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "email.settings_invalid", params: { field } },
    });
    expect(await suite.db.select().from(venueCredentials)).toHaveLength(0);
  });
  it("accepts an IPv6 server and trims the server and sender", async () => {
    const venue = await setupVenue();
    const response = await request(mount(), venue.admin, {
      server: " [::1] ",
      port: 465,
      encryption: "tls",
      from: " venue@example.test ",
    });
    expect(response.status).toBe(200);
    expect(
      await resolveInvoiceEmailDelivery(suite.db, ring, {
        onboardingIntent: "live",
        devMode: false,
      }),
    ).toEqual({
      mode: "smtp",
      smtp: {
        url: "smtps://[::1]:465",
        from: { name: "Main room", address: "venue@example.test" },
      },
    });
  });
  it("refuses a test when the authenticated person has no email address", async () => {
    const venue = await setupVenue();
    await withTransaction(suite.db, (tx) =>
      tx
        .update(persons)
        .set(withFoldedPersonChanges({ email: null }))
        .where(eq(persons.email, "manager@example.test")),
    );
    const response = await mount().request(path + "/test", {
      method: "POST",
      headers: { cookie: venue.manager, "content-type": "application/json" },
      body: JSON.stringify(settings),
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: { code: "email.test_recipient_missing", params: {} },
    });
    expect(await suite.db.select().from(venueCredentials)).toHaveLength(0);
  });
});

it("allows another database write while an SMTP settings upload is unfinished", async () => {
  const venue = await setupVenue();
  const app = mount();
  let release!: () => void;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      release = () => {
        controller.enqueue(new TextEncoder().encode(JSON.stringify(settings)));
        controller.close();
      };
    },
  });
  const raw = new Request(`http://box.test${path}`, {
    method: "PUT",
    headers: { cookie: venue.admin, "Content-Type": "application/json" },
    body,
    duplex: "half",
  } as RequestInit);
  let started!: () => void;
  const reading = new Promise<void>((resolve) => {
    started = resolve;
  });
  const read = raw.text.bind(raw);
  raw.text = () => {
    started();
    return read();
  };
  const save = app.request(raw);
  await reading;
  const write = withTransaction(suite.db, async (tx) => {
    await tx
      .update(persons)
      .set(withFoldedPersonChanges({ displayName: "Saved beside slow upload" }))
      .where(eq(persons.email, "manager@example.test"));
    return true;
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const progressed = await Promise.race([
      write,
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), 500);
      }),
    ]);
    expect(progressed).toBe(true);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    release();
    expect((await save).status).toBe(200);
    await write;
  }
});

it.each([
  ["smtp-user", "plain-pass"],
  ["smtp-user", "a:b@c#d"],
  ["smtp-user", "p%41ss"],
  ["u%41", "plain-pass"],
])("preserves SMTP credentials %s / %s on the real authenticated wire", async (user, password) => {
  const venue = await setupVenue();
  const rig = await smtpRig("accepted", true);
  try {
    const app = mount(
      "live",
      () => {},
      (config, recipient) => sendSmtpTestMessage(config, recipient, { ca: smtpTestTls.caCertPem }),
    );
    const response = await app.request(`${path}/test`, {
      method: "POST",
      headers: { cookie: venue.manager, "Content-Type": "application/json" },
      body: JSON.stringify({
        ...settings,
        server: "127.0.0.1",
        port: Number(new URL(rig.config.url).port),
        encryption: "tls",
        user,
        password,
      }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ accepted: true });
    expect(rig.authentications).toEqual([`\0${user}\0${password}`]);
    expect(rig.messages).toHaveLength(1);
  } finally {
    await rig.close();
  }
});

it("refuses a manager replacing the relay that delivers admin password resets", async () => {
  const venue = await setupVenue();
  const response = await request(mount(), venue.manager, {
    ...settings,
    server: "manager-relay.example.test",
  });
  const delivery = await resolveInvoiceEmailDelivery(suite.db, ring, {
    onboardingIntent: "live",
    devMode: false,
  });
  expect({ status: response.status, delivery }).toEqual({
    status: 403,
    delivery: { mode: "unconfigured" },
  });
  expect(await response.json()).toMatchObject({
    error: { code: "authorization.not_permitted", params: { permission: "node.manage" } },
  });
  expect(await suite.db.select().from(venueCredentials)).toEqual([]);
});

it("keeps SMTP settings read-only for a manager", async () => {
  const venue = await setupVenue();
  const response = await request(mount(), venue.manager);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ mode: "unconfigured", editable: false, settings: null });
});

it("lets a delegated Manage boxes holder read, save and remove the mail server", async () => {
  const { manager } = await setupVenue();
  await withTransaction(suite.db, async (tx) => {
    await tx.execute(
      sql`update roles set permissions = '["node.manage","system.manage"]' where built_in_key = 'manager'`,
    );
    await setFreshManagementSignIn(tx, manager.slice(MANAGEMENT_COOKIE.length + 1));
  });
  const app = mount("live");

  const read = await request(app, manager);
  expect(read.status).toBe(200);
  expect(await read.json()).toEqual({ mode: "unconfigured", editable: true, settings: null });
  expect((await request(app, manager, settings)).status).toBe(200);
  const removed = await app.request("/management-api/email/settings", {
    method: "DELETE",
    headers: { cookie: manager },
  });
  expect(removed.status).toBe(200);
  expect(await removed.json()).toEqual({ removed: true });
});

it("reads stored settings and delivery mode from the same turn before a queued removal", async () => {
  const venue = await setupVenue();
  const app = mount("live");
  expect((await request(app, venue.admin, settings)).status).toBe(200);
  let entered!: () => void, release!: () => void;
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  const held = withTransaction(suite.db, async () => {
    entered();
    await wait;
  });
  await started;
  const reading = request(app, venue.admin);
  const removing = withTransaction(suite.db, (tx) =>
    deleteCredential(tx, { personId: null, purpose: "email.smtp" }),
  );
  release();
  await held;
  await removing;
  expect(await (await reading).json()).toEqual({
    mode: "smtp",
    editable: true,
    settings: {
      server: "smtp.example.test",
      port: 587,
      encryption: "starttls",
      from: "venue@example.test",
      hasAuthentication: true,
    },
  });
  expect(await suite.db.select().from(venueCredentials)).toEqual([]);
});

it("lets a Prepare admin save, read and remove a sealed relay while managers only read and test their own proposal", async () => {
  const venue = await setupVenue();
  const rig = await smtpRig("accepted", true);
  try {
    const app = mount(
      "prepare",
      () => {},
      (config, recipient) => sendSmtpTestMessage(config, recipient, { ca: smtpTestTls.caCertPem }),
    );
    expect((await request(app, venue.admin, settings)).status).toBe(200);
    const before = await suite.db.select().from(venueCredentials);
    expect(JSON.stringify(before)).not.toContain("p@ss:word");
    const redacted = {
      server: "smtp.example.test",
      port: 587,
      encryption: "starttls",
      from: "venue@example.test",
      hasAuthentication: true,
    };
    expect(await (await request(app, venue.admin)).json()).toEqual({
      mode: "smtp",
      editable: true,
      settings: redacted,
    });
    expect(await (await request(app, venue.manager)).json()).toEqual({
      mode: "smtp",
      editable: false,
      settings: redacted,
    });
    const refused = await request(app, venue.manager, settings);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({
      error: { code: "authorization.not_permitted", params: { permission: "node.manage" } },
    });
    const tested = await app.request(path + "/test", {
      method: "POST",
      headers: { cookie: venue.manager, "content-type": "application/json" },
      body: JSON.stringify({
        server: "127.0.0.1",
        port: Number(new URL(rig.config.url).port),
        encryption: "tls",
        from: "proposed@example.test",
        recipient: "attacker@example.test",
      }),
    });
    expect(tested.status).toBe(200);
    expect(await tested.json()).toEqual({ accepted: true });
    expect(rig.messages).toHaveLength(1);
    expect(rig.messages[0]).toContain("To: manager@example.test");
    expect(rig.messages[0]).toContain("From: Main room <proposed@example.test>");
    expect(rig.messages[0]).not.toContain("attacker@example.test");
    expect(await suite.db.select().from(venueCredentials)).toEqual(before);
    const removed = await app.request(path, { method: "DELETE", headers: { cookie: venue.admin } });
    expect(removed.status).toBe(200);
    expect(await removed.json()).toEqual({ removed: true });
    expect(await suite.db.select().from(venueCredentials)).toEqual([]);
    expect(await (await request(app, venue.admin)).json()).toEqual({
      mode: "unconfigured",
      editable: true,
      settings: null,
    });
  } finally {
    await rig.close();
  }
});

it.each(["prepare", "live"] as const)(
  "shows stored settings separately from development capture in %s",
  async (intent) => {
    const venue = await setupVenue();
    expect((await request(mount(), venue.admin, settings)).status).toBe(200);
    const app = mount(intent, () => {}, undefined, true);
    expect(await (await request(app, venue.admin)).json()).toEqual({
      mode: "local_capture",
      editable: true,
      settings: {
        server: "smtp.example.test",
        port: 587,
        encryption: "starttls",
        from: "venue@example.test",
        hasAuthentication: true,
      },
    });
    const removed = await app.request(path, { method: "DELETE", headers: { cookie: venue.admin } });
    expect(removed.status).toBe(200);
    expect(await removed.json()).toEqual({ removed: true });
    expect(await (await request(app, venue.admin)).json()).toEqual({
      mode: "local_capture",
      editable: true,
      settings: null,
    });
  },
);

describe("removing saved SMTP settings", () => {
  const remove = (app: Hono, cookie?: string) =>
    app.request(path, { method: "DELETE", headers: cookie === undefined ? {} : { cookie } });

  it("removes only the mail credential, reports the new delivery mode and accepts a repeated removal", async () => {
    const venue = await setupVenue();
    const app = mount();
    expect((await request(app, venue.admin, settings)).status).toBe(200);
    await withTransaction(suite.db, (tx) =>
      putCredential(tx, ring, {
        personId: null,
        purpose: "backup.archive",
        value: { accessKeyId: "archive-key", secretAccessKey: "archive-secret" },
      }),
    );
    const [archive] = await suite.db
      .select()
      .from(venueCredentials)
      .where(eq(venueCredentials.purpose, "backup.archive"));

    const response = await remove(app, venue.admin);
    expect(response.status).toBe(200);
    const [admin] = await suite.db
      .select({ id: persons.id })
      .from(persons)
      .where(eq(persons.email, "owner@example.test"));
    expect(
      (await readActivityForSubject(suite.db, { kind: "credential", id: "email.smtp" })).at(-1),
    ).toMatchObject({ kind: "credentials.removed", personId: admin!.id });

    expect(await response.json()).toEqual({ removed: true });
    expect(
      (await suite.db.select().from(documents)).find((row) => row.module === "mail")?.doc,
    ).toEqual({ from: null });
    expect(await suite.db.select().from(venueCredentials)).toEqual([archive]);
    expect(await (await request(app, venue.admin)).json()).toEqual({
      mode: "unconfigured",
      editable: true,
      settings: null,
    });
    const repeated = await remove(app, venue.admin);
    expect(repeated.status).toBe(200);
    expect(await repeated.json()).toEqual({ removed: true });
    expect(await suite.db.select().from(venueCredentials)).toEqual([archive]);
  });

  it.each(["demo", "prepare", "live"] as const)(
    "refuses manager removal in %s before changing the sealed credential",
    async (intent) => {
      const venue = await setupVenue();
      expect((await request(mount(), venue.admin, settings)).status).toBe(200);
      const before = await suite.db.select().from(venueCredentials);
      const response = await remove(mount(intent), venue.manager);
      expect(await suite.db.select().from(venueCredentials)).toEqual(before);
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
        error: { code: "authorization.not_permitted", params: { permission: "node.manage" } },
      });
    },
  );

  it("refuses an admin removing the relay in Demo and preserves its sealed contents", async () => {
    const venue = await setupVenue();
    expect((await request(mount(), venue.admin, settings)).status).toBe(200);
    const before = await suite.db.select().from(venueCredentials);
    const response = await remove(mount("demo"), venue.admin);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: { code: "email.settings_not_allowed", params: {} },
    });
    expect(await suite.db.select().from(venueCredentials)).toEqual(before);
  });

  it.each(["unsigned", "staff", "supervisor", "suspended"] as const)(
    "refuses %s removal without changing an existing relay",
    async (role) => {
      const venue = await setupVenue();
      expect((await request(mount(), venue.admin, settings)).status).toBe(200);
      if (role === "supervisor")
        await withTransaction(suite.db, async (tx) => {
          const [staff] = await tx
            .select({ id: persons.id })
            .from(persons)
            .where(eq(persons.email, "staff@example.test"));
          await setBuiltInRoleForTest(tx, staff!.id, "supervisor");
        });
      if (role === "suspended")
        await withTransaction(suite.db, (tx) =>
          tx
            .update(persons)
            .set(withFoldedPersonChanges({ status: "suspended" }))
            .where(eq(persons.email, "owner@example.test")),
        );
      const before = await suite.db.select().from(venueCredentials);
      const response = await remove(
        mount(),
        role === "unsigned" ? undefined : role === "suspended" ? venue.admin : venue.staff,
      );
      expect(response.status).toBe(role === "unsigned" ? 401 : 403);
      const [admin] = await suite.db
        .select({ id: persons.id })
        .from(persons)
        .where(eq(persons.email, "owner@example.test"));
      expect(await response.json()).toEqual({
        error:
          role === "unsigned"
            ? { code: "management_session.required", params: {} }
            : role === "suspended"
              ? { code: "person.suspended", params: { personId: admin!.id } }
              : { code: "authorization.not_permitted", params: { permission: "node.manage" } },
      });
      expect(await suite.db.select().from(venueCredentials)).toEqual(before);
    },
  );
});

it.each([
  ["Old name <venue@example.test>", "smtp"],
  ["one@example.test, two@example.test", "unconfigured"],
] as const)("keeps saved From %s editable with delivery mode %s", async (from, mode) => {
  const venue = await setupVenue();
  await withTransaction(suite.db, (tx) =>
    saveSmtpForTest(tx, ring, { url: "smtps://smtp.example.test:465", from }),
  );
  const response = await request(mount(), venue.admin);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    mode,
    editable: true,
    settings: {
      server: "smtp.example.test",
      port: 465,
      encryption: "tls",
      from,
      hasAuthentication: false,
    },
  });
});

it("maps an unusable proposed From to its field before any SMTP contact", async () => {
  const venue = await setupVenue();
  let contacted = false;
  const app = mount(
    "live",
    () => {},
    async () => {
      contacted = true;
      return { accepted: true };
    },
  );
  const response = await app.request(path + "/test", {
    method: "POST",
    headers: { cookie: venue.admin, "content-type": "application/json" },
    body: JSON.stringify({ ...settings, from: "a,b@x.test" }),
  });
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({
    error: { code: "email.settings_invalid", params: { field: "from" } },
  });
  expect(contacted).toBe(false);
});

it("lets a default Manager open a captured demo inbox and read its message", async () => {
  const venue = await setupVenue();
  const app = mount("demo");
  const message = {
    id: "demo-message",
    from: { name: "Waitron", address: "no-reply@waitron.test" },
    to: [{ name: "Manager", address: "manager@example.test" }],
    subject: "Demo invoice",
    date: "2026-11-14T12:00:00Z",
    text: "Your demo invoice",
  };
  const summary = {
    id: message.id,
    from: message.from,
    to: message.to,
    subject: message.subject,
    snippet: message.text,
    createdAt: message.date,
    read: false,
  };
  mountEmailInboxApi(
    app,
    {
      paidMailFailures: async () => null,
      db: suite.db,
      resolveMode: async () =>
        (
          await resolveInvoiceEmailDelivery(suite.db, ring, {
            onboardingIntent: "demo",
            devMode: false,
          })
        ).mode,
      mailpit: {
        list: async () => ({ count: 1, messages: [summary] }),
        read: async () => message,
      },
    },
    () => {},
  );
  const headers = { cookie: venue.manager };
  const inbox = await app.request("/management-api/email", { headers });
  expect(inbox.status).toBe(200);
  expect(await inbox.json()).toEqual({ mode: "local_capture", count: 1, messages: [summary] });
  const opened = await app.request("/management-api/email/message/demo-message", { headers });
  expect(opened.status).toBe(200);
  expect(await opened.json()).toEqual(message);
});

describe("guest email settings", () => {
  const guest = path + "/guest";
  const put = (app: Hono, cookie: string, body: unknown) =>
    app.request(guest, {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const words = {
    ready: { en: "At the bar!", fr: "Order {number} at {venue}" },
    receipt: { en: "{number}\n{amount} at {venue}", fr: " " },
    revision: 0,
  };

  it("saves two languages together and refuses an older edit", async () => {
    const { manager } = await setupVenue();
    const app = mount();
    const read = () => app.request(guest, { headers: { cookie: manager } });
    expect((await read()).status).toBe(200);
    const languages = {
      content: { languages: ["es", "en"], defaultLanguage: "es" },
      receiptLocales: ["es-ES"],
    };
    expect(await (await read()).json()).toEqual({
      ...languages,
      ready: {},
      receipt: {},
      revision: 0,
    });
    expect((await put(app, manager, words)).status).toBe(200);
    expect((await put(app, manager, words)).status).toBe(409);
    expect(await (await read()).json()).toEqual({
      ...languages,
      ready: words.ready,
      receipt: { en: words.receipt.en },
      revision: 1,
    });
    expect(
      (await put(app, manager, { ...words, ready: { ...words.ready, en: "" }, revision: 1 }))
        .status,
    ).toBe(200);
    expect(await (await read()).json()).toEqual({
      ...languages,
      ready: { fr: words.ready.fr },
      receipt: { en: words.receipt.en },
      revision: 2,
    });
  });

  it("restricts reading and saving to system managers outside Demo", async () => {
    const { manager, staff } = await setupVenue();
    for (const [app, cookie, expected] of [
      [mount(), staff, 403],
      [mount("demo"), manager, 409],
    ] as const) {
      expect((await app.request(guest, { headers: { cookie } })).status).toBe(expected);
      expect((await put(app, cookie, words)).status).toBe(expected);
    }
  });

  it("accepts pickup directions with ordinals and abbreviations", async () => {
    const { manager } = await setupVenue();
    const ready = { en: "1.er floor, EE.UU. S.Coop. Ready.Come now p.ej. RR.HH." };
    expect((await put(mount(), manager, { ...words, ready })).status).toBe(200);
  });

  it("rejects unsafe or invalid words without consuming the revision", async () => {
    const { manager } = await setupVenue();
    const app = mount();
    for (const ready of [
      "{number}{number}",
      "{amount}",
      "{other}",
      "{venue",
      "a}",
      "go\nnow",
      "https://example.org",
      ...["org", "Cat", "Eus", "Gal", "Info"].map((suffix) => "example." + suffix),
      "192.168.1.1/x",
      "Bar\tnow",
      "a".repeat(301),
    ]) {
      expect((await put(app, manager, { ...words, ready: { en: ready } })).status, ready).toBe(400);
    }
    for (const change of [
      { receipt: null },
      { receipt: { en: 1 } },
      { revision: -1 },
      { ready: { "bad key": "x" } },
    ]) {
      expect((await put(app, manager, { ...words, ...change })).status).toBe(400);
    }
    expect((await put(app, manager, { ...words, ready: { en: "a".repeat(300) } })).status).toBe(
      200,
    );
  });
});
