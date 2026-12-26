import { WorkforceBackend } from "@waitron/workforce";
import { attendanceJob } from "./attendance-loop.js";
import { attendanceReminderMail } from "./attendance-email.js";
import { monthlyHoursReminderMail } from "./monthly-hours-reminder.js";
import { paidMailReaders } from "./paid-mail-retry.js";
import { randomUUID } from "node:crypto";
import { fixturePasswordHash, fixturePinHash } from "./testing/known-secret-hashes.js";
// The management-session permission gate over a migrated venue database: a real session row, a real
// person row and a real permission lookup, with only the Mailpit client faked.
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { nodes, outgoingMail, roles, withTransaction } from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { persons, startManagementSession } from "@waitron/identity";
import { applyHistoricalTestVenue as applyVenue } from "@waitron/provisioning/testing/allocated-venue";
import { planVenue } from "@waitron/provisioning";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { AppError, jobOrigin } from "@waitron/shared";
import type { Logger } from "./logger.js";
import type { MailpitClient } from "./mailpit-client.js";
import { ALL_MODULES } from "./modules.js";
import { mountEmailInboxApi, type EmailInboxApiDeps } from "./email-inbox-api.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
const log = vi.fn<Logger>();
let nif = 74_000_000;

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
    // Through the table definition, not raw SQL: `persons.id` and `persons.created_at` are NOT NULL
    // `$defaultFn` generators (`packages/db/src/schema/identity/persons.ts`) a raw insert never
    // reaches.
    const start = async (role: "manager" | "staff") => {
      const [inserted] = await seedPersons(tx, {
        displayName: role,
        pinHash: fixturePinHash("1234"),
        role,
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
  return {
    admin: `${MANAGEMENT_COOKIE}=${sessions.admin.token}`,
    manager: `${MANAGEMENT_COOKIE}=${sessions.manager.token}`,
    staff: `${MANAGEMENT_COOKIE}=${sessions.staff.token}`,
  };
}

const SUMMARY = {
  count: 1,
  messages: [
    {
      id: "mail-1",
      from: { name: "Waitron", address: "no-reply@waitron.test" },
      to: [{ name: "", address: "owner@example.test" }],
      subject: "Set up your account",
      snippet: "Use this link",
      createdAt: "2026-09-09T18:00:00Z",
      read: false,
    },
  ],
};

function inbox(): MailpitClient {
  return {
    list: vi.fn().mockResolvedValue(SUMMARY),
    read: vi.fn().mockResolvedValue({
      id: "mail-1",
      from: SUMMARY.messages[0]!.from,
      to: SUMMARY.messages[0]!.to,
      subject: SUMMARY.messages[0]!.subject,
      date: SUMMARY.messages[0]!.createdAt,
      text: "Open https://waitron.local/account?token=secret",
    }),
  };
}

function mount(
  delivery: "local_capture" | "smtp" | "unconfigured",
  mailpit = inbox(),
  paidMailFailures = vi.fn().mockResolvedValue(null),
  retry?: EmailInboxApiDeps["retry"],
  resumePaidMail?: EmailInboxApiDeps["resumePaidMail"],
): { app: Hono; mailpit: MailpitClient } {
  const app = new Hono();
  mountEmailInboxApi(
    app,
    {
      db: suite.db,
      resolveMode: () => Promise.resolve(delivery),
      mailpit,
      paidMailFailures,
      retry,
      resumePaidMail,
    },
    log,
  );
  return { app, mailpit };
}

const get = (app: Hono, path: string, cookie?: string) =>
  app.request(path, { headers: cookie === undefined ? {} : { cookie } });

describe("mountEmailInboxApi", () => {
  it("shows the pause with delivery failures and lets only the existing administrator resume its ID", async () => {
    const venue = await setupVenue();
    await suite.db
      .update(roles)
      .set({ permissions: ["person.manage"] })
      .where(eq(roles.builtInKey, "manager"));
    const pauseId = randomUUID();
    const pause = { pauseId, operatorRequired: false };
    const entry = {
      messageId: randomUUID(),
      class: "invoice",
      failedAt: "2026-12-01T10:00:00Z",
      reason: "complaint",
    };
    const read = vi.fn().mockResolvedValue({ entries: [entry], olderCount: 0, pause });
    const resume = vi.fn().mockResolvedValue({ status: "resumed" });
    const { app } = mount("unconfigured", inbox(), read, undefined, resume);
    const feed = "/management-api/email/failures";
    const post = (cookie: string, id: string = pauseId) =>
      app.request(`${feed}/resume`, {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ pauseId: id }),
      });
    expect(await (await get(app, feed, venue.admin)).json()).toMatchObject({ pause });
    const denied = await post(venue.manager);
    expect(denied.status).toBe(403);
    expect(await denied.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
    expect((await post(venue.admin, "invalid")).status).toBe(400);
    expect(await (await post(venue.admin)).json()).toEqual({ status: "resumed" });
    expect(resume).toHaveBeenCalledExactlyOnceWith(pauseId);
  });

  it.each(["attendance_question", "monthly_hours_reminder"] as const)(
    "offers and sends %s only while the original recipient still needs it",
    async (kind) => {
      const { admin } = await setupVenue();
      const [node] = await suite.db.select().from(nodes);
      const [person] = await suite.db
        .select()
        .from(persons)
        .where(eq(persons.email, "owner@example.test"));
      const nodeId = node!.id;
      const now = () => new Date("2026-02-04T12:00:00Z");
      const backend = new WorkforceBackend();
      const event = {
        personId: person!.id,
        nodeId,
        offsetMinutes: 60,
        origin: jobOrigin("dashboard"),
      };
      await withTransaction(suite.db, (tx) =>
        backend.clockIn(tx, { ...event, at: "2026-01-05T10:00:00Z" }),
      );
      await attendanceJob({
        db: suite.db,
        nodeId,
        now,
        isPrimary: () => true,
        clockUnconfirmed: () => false,
        maxSleepMs: 3600000,
      }).pass({ now: now(), signal: new AbortController().signal });
      const messageId = randomUUID();
      const recipient = "OWNER@example.test";
      const failedAt = now().toISOString();
      const [source] = await suite.db
        .update(outgoingMail)
        .set({
          claimToken: messageId,
          recipient,
          status: "sent",
          claimedAt: failedAt,
          finishedAt: failedAt,
        })
        .where(eq(outgoingMail.kind, kind))
        .returning();
      expect(source?.personId).toBe(person!.id);
      const entry = { messageId, class: kind, reason: "hard_bounce", failedAt };
      const send = vi.fn().mockResolvedValue({ status: "refused" });
      const { app } = mount(
        "unconfigured",
        inbox(),
        vi.fn().mockResolvedValue({
          entries: [entry],
          olderCount: 0,
          typedRetry: true,
        }),
        {
          now,
          allowed: async () => true,
          assertPrimary: async () => {},
          check: vi.fn(),
          open: vi.fn().mockResolvedValue({ entry, send }),
          ...paidMailReaders(
            [
              attendanceReminderMail({ nodeId, venueLanguage: "en" }),
              monthlyHoursReminderMail({
                managementOrigin: "https://box.test",
                venueLanguage: "en",
              }),
            ],
            now,
          ),
        },
      );
      const url = "/management-api/email/failures";
      const list = async () => (await (await get(app, url, admin)).json()).entries;
      const retry = async () =>
        (
          await app.request(url + "/" + messageId + "/retry", {
            method: "POST",
            headers: { cookie: admin, "content-type": "application/json" },
            body: JSON.stringify({ recipient }),
          })
        ).json();
      expect(await list()).toEqual([{ ...entry, recipient, retry: "available" }]);
      expect(await retry()).toEqual({ status: "refused" });
      const expiresAt =
        kind === "attendance_question" ? "2026-02-05T12:00:00.000Z" : "2026-02-05T04:00:00.000Z";
      expect(send.mock.calls[0]?.[1]).toMatchObject({ class: kind, recipient, expiresAt });
      const [saved] = await suite.db
        .select()
        .from(outgoingMail)
        .where(eq(outgoingMail.requestedBy, person!.id));
      expect(saved?.notAfter).toBe(expiresAt);
      if (kind === "attendance_question")
        await withTransaction(suite.db, (tx) =>
          backend.clockOut(tx, { ...event, at: "2026-01-05T18:00:00Z" }),
        );
      else
        await suite.db
          .update(persons)
          .set({ email: "changed@example.test" })
          .where(eq(persons.id, person!.id));
      expect(await list()).toEqual([{ ...entry, recipient }]);
      expect(await retry()).toMatchObject({ error: { code: "email.retry_unavailable" } });
      expect(send).toHaveBeenCalledOnce();
    },
  );

  it.each(["refused", "queued", "unknown", "paused"] as const)(
    "checks an uncertain attempt before a new send when Cloud replies %s",
    async (status) => {
      const venue = await setupVenue();
      const sourceId = "e9c7d27b-0fb1-4566-a400-9f3a5b88af45";
      const address = "buyer@example.test";
      const old = "2026-07-01T10:00:00.000Z";
      let now = new Date("2026-12-02T10:00:00.000Z");
      await withTransaction(suite.db, (tx) =>
        tx.insert(outgoingMail).values({
          seq: 1,
          kind: "invoice",
          dedupeKey: "test-invoice",
          recipient: address,
          claimToken: sourceId,
          queuedAt: old,
          claimedAt: old,
          nextAttemptAt: old,
          notAfter: "2026-07-02T10:00:00.000Z",
          status: "sent",
          finishedAt: old,
        }),
      );
      const entry = {
        messageId: sourceId,
        class: "invoice",
        reason: "hard_bounce",
        failedAt: old,
      } as const;
      const send = vi
        .fn()
        .mockResolvedValueOnce({ status: "unknown" })
        .mockResolvedValueOnce({ status: "queued" });
      const check = vi.fn().mockResolvedValue({ status });
      const open = vi.fn().mockResolvedValue({ entry, send });
      const available = vi
        .fn()
        .mockRejectedValueOnce(new AppError("email.retry_unavailable", {}))
        .mockResolvedValue(true);
      const { app } = mount(
        "unconfigured",
        inbox(),
        vi.fn().mockResolvedValue({
          entries: [entry],
          olderCount: 0,
          typedRetry: true,
        }),
        {
          open,
          check,
          now: () => now,
          assertPrimary: async () => {},
          allowed: async () => true,
          available: () => available,
          prepare: async (_db, row) => ({
            class: "invoice",
            recipient: address,
            displayName: "Bistro",
            locale: "en-GB",
            timeZone: "Europe/Madrid",
            expiresAt: row.notAfter,
            facts: { invoiceNumber: "F/1", invoiceType: "F1", total: "12.00", duplicate: true },
            pdf: { filename: "F-1.pdf", bytes: Buffer.from("%PDF-1.7") },
          }),
        },
      );
      const feed = "/management-api/email/failures";
      const retry = `${feed}/${sourceId}/retry`;
      const post = (url: string, body?: unknown, cookie = venue.admin) =>
        app.request(url, {
          method: "POST",
          headers: { cookie, "content-type": "application/json" },
          body: JSON.stringify(body),
        });
      expect(await (await get(app, feed, venue.admin)).json()).toEqual({
        entries: [{ ...entry, recipient: address }],
        olderCount: 0,
      });
      expect(log).toHaveBeenLastCalledWith("warn", "email.retry_check_failed", {
        kind: "invoice",
        errorCode: "email.retry_unavailable",
      });
      const denied = await post(retry, { recipient: address }, venue.staff);
      expect(denied.status).toBe(403);
      expect(await denied.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
      expect(open).not.toHaveBeenCalled();
      const mismatch = await post(retry, { recipient: "another@example.test" });
      expect(await mismatch.json()).toMatchObject({
        error: { code: "email.retry_address_mismatch" },
      });
      expect(send).not.toHaveBeenCalled();
      expect(await (await post(retry, { recipient: "BUYER@example.test" })).json()).toEqual({
        status: "unknown",
      });
      const [attempt] = await suite.db
        .select()
        .from(outgoingMail)
        .where(eq(outgoingMail.status, "unknown"));
      expect(attempt).toMatchObject({
        recipient: address,
        finishedAt: now.toISOString(),
        status: "unknown",
      });
      expect(await (await get(app, feed, venue.admin)).json()).toMatchObject({
        entries: [{ retry: "unknown" }],
      });
      expect(check).not.toHaveBeenCalled();
      if (status === "unknown") {
        now = new Date("2026-12-03T09:59:59.999Z");
        expect(await (await post(retry, { recipient: address })).json()).toEqual({
          status: "unknown",
        });
        expect(send).toHaveBeenCalledTimes(1);
        now = new Date("2026-12-03T10:00:00.000Z");
        check.mockClear();
      }
      if (status === "paused") {
        expect(await (await post(retry, { recipient: address })).json()).toEqual({ status });
        expect(await (await get(app, feed, venue.admin)).json()).toMatchObject({
          entries: [{ retry: "available" }],
        });
        expect(send).toHaveBeenCalledOnce();
      }
      expect(await (await post(retry, { recipient: address })).json()).toEqual({
        status: status === "queued" ? "already_queued" : "queued",
      });
      expect(check).toHaveBeenCalledExactlyOnceWith(attempt!.claimToken);
      expect(send).toHaveBeenCalledTimes(status === "queued" ? 1 : 2);
      if (status === "unknown") {
        const [previous] = await suite.db
          .select()
          .from(outgoingMail)
          .where(eq(outgoingMail.id, attempt!.id));
        expect(previous).toMatchObject({ status: "unknown", failureCode: "mail.relay_unknown" });
      }
      const [original] = await suite.db
        .select()
        .from(outgoingMail)
        .where(eq(outgoingMail.claimToken, sourceId));
      expect(original).toMatchObject({ status: "sent", finishedAt: old });
      expect(await (await get(app, feed, venue.admin)).json()).toMatchObject({
        entries: [{ retry: "queued" }],
      });
    },
  );

  it("joins Cloud failures to the original recipient even when the claim is older than the failure window", async () => {
    const venue = await setupVenue();
    const messageId = "e9c7d27b-0fb1-4566-a400-9f3a5b88af45";
    await withTransaction(suite.db, (tx) =>
      tx.insert(outgoingMail).values({
        seq: 1,
        kind: "invoice",
        dedupeKey: "test-invoice",
        recipient: "buyer@example.test",
        claimToken: messageId,
        queuedAt: "2026-07-01T10:00:00.000Z",
        claimedAt: "2026-07-01T10:00:01.000Z",
        nextAttemptAt: "2026-07-01T10:00:00.000Z",
        notAfter: "2026-07-02T10:00:00.000Z",
        status: "sent",
        finishedAt: "2026-07-01T10:00:02.000Z",
      }),
    );
    const failedAt = "2026-12-01T10:15:00.000Z";
    const entries = [
      { messageId, class: "invoice", failedAt, reason: "hard_bounce" },
      {
        messageId: "5bea3320-9721-43ab-a92c-82f2dbbd7340",
        class: "daily_report",
        failedAt,
        reason: "provider_suppressed",
      },
    ];
    const { app } = mount(
      "unconfigured",
      inbox(),
      vi.fn().mockResolvedValue({ entries, olderCount: 2 }),
    );
    const response = await get(app, "/management-api/email/failures", venue.admin);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      entries: [
        { ...entries[0], recipient: "buyer@example.test" },
        { ...entries[1], recipient: null },
      ],
      olderCount: 2,
    });
  });

  it("refuses the failure feed before asking Cloud for a manager without person.admin", async () => {
    const venue = await setupVenue();
    await suite.db
      .update(roles)
      .set({ permissions: ["person.manage"] })
      .where(eq(roles.builtInKey, "manager"));
    const read = vi.fn().mockResolvedValue(null);
    const { app } = mount("smtp", inbox(), read);
    const response = await get(app, "/management-api/email/failures", venue.manager);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
    expect(read).not.toHaveBeenCalled();
  });

  it("reports an unavailable Cloud separately from an empty list", async () => {
    const venue = await setupVenue();
    const read = vi.fn().mockRejectedValue(new AppError("cloud.unavailable", {}));
    const { app } = mount("unconfigured", inbox(), read);
    const response = await get(app, "/management-api/email/failures", venue.admin);
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: { code: "cloud.unavailable" } });
  });

  it("refuses unauthenticated inbox access before calling Mailpit", async () => {
    const { app, mailpit } = mount("local_capture");

    const response = await get(app, "/management-api/email");

    expect(response.status).toBe(401);
    expect(mailpit.list).not.toHaveBeenCalled();
  });

  it("refuses a staff session without person.manage", async () => {
    const venue = await setupVenue();
    const { app } = mount("local_capture");

    expect((await get(app, "/management-api/email", venue.staff)).status).toBe(403);
  });

  it("returns the captured inbox to an admin", async () => {
    const venue = await setupVenue();
    const { app } = mount("local_capture");

    const response = await get(app, "/management-api/email", venue.admin);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ mode: "local_capture", ...SUMMARY });
  });

  it("reports configured SMTP without reading the local inbox", async () => {
    const venue = await setupVenue();
    const { app, mailpit } = mount("smtp");

    const response = await get(app, "/management-api/email", venue.manager);

    expect(await response.json()).toEqual({ mode: "smtp", count: 0, messages: [] });
    expect(mailpit.list).not.toHaveBeenCalled();
  });

  it("reads one captured message through the authenticated route", async () => {
    const venue = await setupVenue();
    const { app, mailpit } = mount("local_capture");

    const response = await get(app, "/management-api/email/message/mail-1", venue.admin);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ id: "mail-1", subject: "Set up your account" });
    expect(mailpit.read).toHaveBeenCalledWith("mail-1");
  });

  it("answers 404 for a message no longer in the test inbox", async () => {
    const venue = await setupVenue();
    const mailpit = inbox();
    vi.mocked(mailpit.read).mockRejectedValue(new AppError("email.message_not_found", {}));
    const { app } = mount("local_capture", mailpit);

    const response = await get(app, "/management-api/email/message/gone", venue.admin);

    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({
      error: { code: "email.message_not_found" },
    });
  });

  it("answers 500 when the test inbox cannot be reached", async () => {
    const venue = await setupVenue();
    const mailpit = inbox();
    vi.mocked(mailpit.read).mockRejectedValue(new Error("connect ECONNREFUSED"));
    const { app } = mount("local_capture", mailpit);

    const response = await get(app, "/management-api/email/message/mail-1", venue.admin);

    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({
      error: { code: "server.internal" },
    });
  });

  it("does not expose the test inbox when SMTP is active", async () => {
    const venue = await setupVenue();
    const { app } = mount("smtp");

    const response = await get(app, "/management-api/email/message/mail-1", venue.admin);

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: { code: "email.test_inbox_unavailable" },
    });
  });
});

it("returns captured message headers, snippets and links to a default Manager", async () => {
  const venue = await setupVenue();
  const { app, mailpit } = mount("local_capture");
  const response = await get(app, "/management-api/email", venue.manager);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ mode: "local_capture", ...SUMMARY });
  expect(mailpit.list).toHaveBeenCalledOnce();
});

it("lets a default Manager read a captured message", async () => {
  const venue = await setupVenue();
  const { app, mailpit } = mount("local_capture");
  const response = await get(app, "/management-api/email/message/mail-1", venue.manager);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ id: "mail-1", subject: "Set up your account" });
  expect(mailpit.read).toHaveBeenCalledWith("mail-1");
});

it("keeps captured mail private from a person.manage holder without person.admin", async () => {
  const venue = await setupVenue();
  await suite.db
    .update(roles)
    .set({ permissions: ["person.manage"] })
    .where(eq(roles.builtInKey, "manager"));
  const { app, mailpit } = mount("local_capture");
  const list = await get(app, "/management-api/email", venue.manager);
  expect(list.status).toBe(200);
  expect(await list.json()).toEqual({ mode: "local_capture", count: 0, messages: [] });
  expect(mailpit.list).not.toHaveBeenCalled();
  const message = await get(app, "/management-api/email/message/mail-1", venue.manager);
  expect(message.status).toBe(403);
  expect(await message.json()).toEqual({
    error: { code: "authorization.not_permitted", params: { permission: "person.admin" } },
  });
  expect(mailpit.read).not.toHaveBeenCalled();
});
