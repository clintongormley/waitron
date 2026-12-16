import { saveSmtpForTest } from "./testing/saved-smtp.js";
import { HELD_BACKUP_KEY } from "./testing/recovery-key.js";
import { backupKeyEnv } from "./testing/backup-key.js";
import { seedModuleSettings } from "../test/module-settings.js";
import { writeArchiveSettings } from "./archive-settings.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { createServer, type AddressInfo } from "node:net";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { FakePaymentProvider } from "@waitron/payments/src/testing/fake-provider.js";
import { withTransaction, type Database } from "@waitron/db";
import { seedBusinessDay } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { hashPassword, hashPin, startManagementSession } from "@waitron/identity";
import { loadKeyRing } from "@waitron/credentials";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import type { StartedServer } from "./boot.js";
import { ephemeralServerFixture } from "./testing/ephemeral-server-fixture.js";
import { setupVenue } from "./testing/venue-fixtures.js";
import { freePorts } from "./testing/free-ports.js";
import { retainHttpListener } from "./testing/retained-http-listener.js";
import { adoptRetainedListeners } from "./testing/retained-http-adoption.mjs";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import type { BusinessDayStartPreview, VenueDetailsModel } from "./venue-detail-types.js";

vi.mock("@hono/node-server", async () => {
  const { ephemeralHttpMock } = await import("./testing/ephemeral-listener.js");
  return ephemeralHttpMock();
});

const { beforeServerStarts, startServer, httpPort } = ephemeralServerFixture();

const migrations = migrationOptionsFor(manifestSets(), null);
const suite = useVenueDb({ migrations });
const ORIGIN = "https://dashboard.example.com";
const PASSWORD = "dashPass123";

afterEach(() => vi.useRealTimers());

async function smtpReceiver(port: number) {
  const messages: string[] = [];
  const server = createServer((socket) => {
    socket.setEncoding("utf8");
    let pending = "";
    let data: string | undefined;
    socket.write("220 fake ESMTP\r\n");
    socket.on("data", (chunk: string) => {
      pending += chunk;
      for (let end = pending.indexOf("\r\n"); end !== -1; end = pending.indexOf("\r\n")) {
        const line = pending.slice(0, end);
        pending = pending.slice(end + 2);
        if (data !== undefined) {
          if (line === ".") {
            messages.push(data);
            data = undefined;
            socket.write("250 queued\r\n");
          } else data += `${line}\n`;
        } else if (line.startsWith("DATA")) {
          data = "";
          socket.write("354 go ahead\r\n");
        } else if (line.startsWith("QUIT")) socket.end("221 bye\r\n");
        else socket.write("250 ok\r\n");
      }
    });
    socket.on("error", () => {});
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  expect((server.address() as AddressInfo).port).toBe(port);
  return {
    messages,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

async function prepareBox(
  scratch: string,
  venue: Awaited<ReturnType<typeof setupVenue>>,
  port: number,
): Promise<{ env: Record<string, string>; cookie: string }> {
  const migrationsRoot = join(scratch, "migrations");
  for (const [index, set] of manifestSets().entries())
    await cp(migrations[index]!.migrationsFolder, join(migrationsRoot, set.name), {
      recursive: true,
    });
  await seedModuleSettings(suite.db, { "fiscal-none": false });
  const env = {
    WAITRON_HTTP_LANDING_PORT: "0",
    WAITRON_HTTP_PORT: String(port),
    WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 5).toString("base64"),
    WAITRON_CREDENTIALS_KEY_VERSION: "1",
    WAITRON_STATE_DIR: scratch,
    WAITRON_LOG_DIR: join(scratch, "logs"),
    WAITRON_MANAGEMENT_RP_ID: "dashboard.example.com",
    WAITRON_MANAGEMENT_ORIGIN: ORIGIN,
    WAITRON_NODE_ID: venue.cfg.nodeId,
    WAITRON_MIGRATIONS_DIR: migrationsRoot,
    WAITRON_ENV: "preproduction",
    ...backupKeyEnv(HELD_BACKUP_KEY),
  };
  beforeServerStarts();
  await withTransaction(suite.db, (tx) =>
    writeArchiveSettings(
      tx,
      loadKeyRing(env),
      {
        enabled: true,
        destinations: [
          { kind: "local-fs", id: "primary", dir: join(scratch, "backup-destination") },
        ],
        schedule: { kind: "interval", ms: 86_400_000 },
        retention: { count: 7, days: 30 },
        destinationTimeoutMs: 900_000,
      },
      null,
    ),
  );
  const [admin] = await seedPersons(suite.db, {
    displayName: "Email Clock Admin",
    pinHash: hashPin("1234"),
    passwordHash: hashPassword(PASSWORD),
    email: "clock-admin@example.test",
    role: "admin",
    locale: "en-GB",
  });
  const session = await withTransaction(suite.db, (tx) =>
    startManagementSession(tx, { method: "password", personId: admin!.id }),
  );
  await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, session.token));
  return { env, cookie: `${MANAGEMENT_COOKIE}=${session.token}` };
}

type EmailPath = "invitation" | "password_reset" | "profile";

async function startEmailBox(path: EmailPath, invitees: number) {
  const venue = await setupVenue(suite.db);
  const [port] = await freePorts(1);
  const held = await retainHttpListener();
  const smtpPort = held.port;
  const adoption = adoptRetainedListeners([held]);
  const smtp = await smtpReceiver(smtpPort)
    .catch(async (error: unknown) => {
      if (held.server.listening) await held.close();
      throw error;
    })
    .finally(adoption.restore);
  await adoption.bound;
  let scratch: string | undefined;
  let server: StartedServer | undefined;
  let database!: Database;
  const close = async () => {
    if (server !== undefined) await server.close();
    await smtp.close();
    if (held.server.listening) await held.close();
    if (scratch !== undefined) await rm(scratch, { recursive: true, force: true });
  };
  const inviteeIds: string[] = [];
  let cookie: string;
  try {
    scratch = await mkdtemp(join(tmpdir(), "waitron-venue-email-"));
    const box = await prepareBox(scratch, venue, port!);
    cookie = box.cookie;
    await withTransaction(suite.db, (tx) =>
      saveSmtpForTest(tx, loadKeyRing(box.env), {
        url: `smtp://127.0.0.1:${smtpPort}`,
        from: "no-reply@example.test",
      }),
    );
    if (path !== "profile") {
      for (let index = 0; index < invitees; index++) {
        beforeServerStarts();
        const [person] = await seedPersons(suite.db, {
          displayName: `Invitee ${index}`,
          pinHash: hashPin("1234"),
          email: `invitee-${index}@example.test`,
          role: "staff",
          status: path === "invitation" ? "pending" : "active",
          passwordHash: hashPassword(PASSWORD),
          locale: "en-GB",
        });
        inviteeIds.push(person!.id);
      }
    }
    const { file } = suite.db.all<{ file: string }>(sql`pragma database_list`)[0]!;
    server = await startServer({ ...box.env, WAITRON_VENUE_DIR: dirname(file) }, box.env, {
      cardPool: ({ db }) => {
        database = db;
        return { get: async () => new FakePaymentProvider(db), evict() {} };
      },
    });
    await expect
      .poll(async () => (await fetch(`http://127.0.0.1:${httpPort()}/health`)).status)
      .toBe(200);
  } catch (error) {
    await close();
    throw error;
  }
  const request = (url: string, method = "GET", body?: unknown) =>
    fetch(`http://127.0.0.1:${httpPort()}${url}`, {
      method,
      headers: { cookie, origin: ORIGIN, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const send = async (index: number) => {
    if (path === "invitation") {
      const response = await request(
        `/management-api/staff/${inviteeIds[index]!}/invitation`,
        "POST",
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ invitationSent: true, delivery: "queued" });
    } else if (path === "password_reset") {
      const response = await request("/management-api/password-reset", "POST", {
        email: `invitee-${index}@example.test`,
      });
      expect(response.status).toBe(202);
      await expect.poll(() => smtp.messages.length).toBe(index + 1);
    } else {
      const response = await request("/management-api/session/me/profile", "PUT", {
        displayName: "Email Clock Admin",
        firstNames: "Email",
        lastNames: "Admin",
        telephone: null,
        email: `profile-${index}@example.test`,
        locale: "en-GB",
        currentPassword: PASSWORD,
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ emailVerificationSent: true, delivery: "queued" });
    }
    await expect.poll(() => smtp.messages.length).toBe(index + 1);
    return smtp.messages[index]!.replace(/=\n/g, "");
  };
  return { database, request, send, close };
}

describe("a running venue's account email clock", () => {
  it.each(["invitation", "password_reset", "profile"] as const)(
    "formats %s email with the committed zone without restarting",
    async (path) => {
      // No fake timers: under them each missed poll moves this pinned Date on by its interval.
      vi.setSystemTime(new Date("2026-10-06T12:00:00.000Z"));
      const { database, request, send, close } = await startEmailBox(path, 3);
      try {
        const model = (await (
          await request("/management-api/venue-details")
        ).json()) as VenueDetailsModel;
        expect(model.hasSales).toBe(false);
        const deadlines = { archive: "2026-10-07T12:00:00.000Z", cloud: null };
        const readDeadlines = async ({ businessDayClock }: VenueDetailsModel) => {
          const query = new URLSearchParams({
            dayCutover: "06:00",
            expectedClockRevision: String(businessDayClock.revision),
          });
          const response = await request(
            `/management-api/venue-details/business-day-start/preview?${query}`,
          );
          const body = await response.json();
          expect(response.status, JSON.stringify(body)).toBe(200);
          return (body as BusinessDayStartPreview).backupDeadlines;
        };
        await expect.poll(() => readDeadlines(model)).toEqual(deadlines);
        const minute = { invitation: "00", password_reset: "10", profile: "30" }[path];
        const oldTime = `14:${minute} CEST`;
        const newTime = `13:${minute} WEST`;
        const before = await send(0);
        expect(before).toContain(oldTime);
        expect(before).not.toContain(newTime);
        await withTransaction(database, (tx) =>
          seedBusinessDay(tx, { timeZone: "Atlantic/Canary" }),
        );
        const updatedModel = {
          ...model,
          details: { ...model.details, timeZone: "Atlantic/Canary" },
          businessDayClock: {
            ...model.businessDayClock,
            revision: model.businessDayClock.revision + 1,
            clock: { ...model.businessDayClock.clock, timeZone: "Atlantic/Canary" },
          },
        };
        expect(await (await request("/management-api/venue-details")).json()).toEqual(updatedModel);
        expect(await readDeadlines(updatedModel)).toEqual(deadlines);
        const after = await send(1);
        expect(after).toContain(newTime);
        expect(after).not.toContain(oldTime);
        for (const changes of [{ timeZone: "Atlantic/Canary" }, { timeZone: "Europe/Madrid" }]) {
          const response = await request("/management-api/venue-details", "PATCH", {
            expected: { ...model.details, timeZone: "Atlantic/Canary" },
            changes,
          });
          if (changes.timeZone === "Atlantic/Canary") {
            expect(response.status).toBe(200);
            expect(await response.json()).toEqual({
              changed: false,
              model: updatedModel,
            });
          } else {
            expect(response.status).toBe(409);
            expect(await response.json()).toEqual({
              error: {
                code: "venue.detail_locked",
                params: { field: "timeZone", reason: "geography_context" },
              },
            });
          }
        }
        const unchanged = await send(2);
        expect(unchanged).toContain(newTime);
        expect(unchanged).not.toContain(oldTime);
        console.info("Account email expiry evidence", {
          path,
          before: before.match(/(?:This single-use link expires at|Expires:) .+/)?.[0],
          after: after.match(/(?:This single-use link expires at|Expires:) .+/)?.[0],
          unchanged: unchanged.match(/(?:This single-use link expires at|Expires:) .+/)?.[0],
        });
      } finally {
        await close();
      }
    },
  );
});

describe("a running venue's account email privacy page", () => {
  it.each(["invitation", "password_reset", "profile"] as const)(
    "puts the saved privacy page in each %s email without restarting",
    async (path) => {
      const { request, send, close } = await startEmailBox(path, 4);
      try {
        const savePage = async (privacyNoticeUrl: string) => {
          const response = await request("/management-api/venue-privacy", "PUT", {
            privacyNoticeUrl,
          });
          expect(response.status).toBe(200);
        };
        const unset = await send(0);
        expect(unset).not.toContain("Privacy notice");
        await savePage("https://example.com/privacy");
        const first = await send(1);
        expect(first).toContain("Privacy notice");
        expect(first).toContain("https://example.com/privacy");
        await savePage("https://example.com/other");
        const changed = await send(2);
        expect(changed).toContain("Privacy notice");
        expect(changed).toContain("https://example.com/other");
        expect(changed).not.toContain("https://example.com/privacy");
        await savePage("");
        const cleared = await send(3);
        expect(cleared).not.toContain("Privacy notice");
        expect(cleared).not.toContain("https://example.com/");
      } finally {
        await close();
      }
    },
  );
});

describe("a box with no email server", () => {
  it("answers email.unconfigured without queueing a profile email", async () => {
    const venue = await setupVenue(suite.db);
    const [port] = await freePorts(1);
    const scratch = await mkdtemp(join(tmpdir(), "waitron-venue-email-"));
    let server: StartedServer | undefined;
    try {
      const { env, cookie } = await prepareBox(scratch, venue, port!);
      const database = suite.db.all<{ file: string }>(sql`pragma database_list`)[0]!.file;
      server = await startServer({ ...env, WAITRON_VENUE_DIR: dirname(database) }, env);
      await vi.waitFor(async () => {
        expect((await fetch(`http://127.0.0.1:${httpPort()}/health`)).status).toBe(200);
      });
      const response = await fetch(
        `http://127.0.0.1:${httpPort()}/management-api/session/me/profile`,
        {
          method: "PUT",
          headers: { cookie, origin: ORIGIN, "content-type": "application/json" },
          body: JSON.stringify({
            displayName: "Email Clock Admin",
            firstNames: "Email",
            lastNames: "Admin",
            telephone: null,
            email: "changed-admin@example.test",
            locale: "en-GB",
            currentPassword: PASSWORD,
          }),
        },
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        emailVerificationSent: false,
        problem: "email.unconfigured",
        uncertain: false,
      });
      expect(suite.db.all(sql`select id from outgoing_mail`)).toEqual([]);
    } finally {
      if (server !== undefined) await server.close();
      await rm(scratch, { recursive: true, force: true });
    }
  });
});
