// This suite checks route authorization and stream lifecycle; what the database itself delivers is
// `packages/db/src/change-feed.test.ts`.
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import {
  CORE_CHANGE_SOURCES,
  CORE_MIGRATIONS,
  menus,
  diningTables,
  personRoles,
  roles,
  installChangeFeed,
  subscribeToChanges,
  withTransaction,
  withFoldedPersonChanges,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  seedTaxpayer,
  seedVenueSettings,
  seedBusinessDay,
  seedZone,
} from "@waitron/db/testing/seed.js";
import {
  hashSessionToken,
  dashboardSessions,
  persons,
  startManagementSession,
  resolveManagementSession,
} from "@waitron/identity";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import * as identity from "@waitron/identity";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import type { ResourceChange } from "@waitron/shared";
import type { Logger } from "./logger.js";
import { LiveEvents, changeSubscriber, mountLiveApi } from "./live-api.js";
import { mountManagementApi } from "./management-api.js";
import { TOTP_KEY_RING } from "./testing/authenticator.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

async function fixture() {
  await seedTaxpayer(suite.db);
  const session = await withTransaction(suite.db, async (tx) => {
    // Through the table definition: `persons.id` and `persons.created_at` are NOT NULL `$defaultFn`
    // generators a raw insert never reaches.
    const [p] = await seedPersons(tx, {
      displayName: "Manager",
      pinHash: fixturePinHash("1234"),
      role: "manager",
    });
    return startManagementSession(tx, { method: "password", personId: p!.id });
  });
  const bus = new LiveEvents();
  const app = new Hono();
  mountLiveApi(app, { db: suite.db, bus, resourceTypes: ["printers", "print_jobs"] }, () => {});
  const path = `/management-api/events?resources=${encodeURIComponent(JSON.stringify([{ type: "printers", id: "p1" }]))}`;
  const cookie = `${MANAGEMENT_COOKIE}=${session.token}`;
  return { app, bus, path, cookie, session };
}

describe("management live events", () => {
  it("requires an authenticated session before opening the stream", async () => {
    const { app, path } = await fixture();
    const response = await app.request(path);
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: { code: "management_session.required" } });
  });

  it("sends only subscribed identities and releases the subscription", async () => {
    const { app, path, cookie, bus } = await fixture();
    const response = await app.request(path, { headers: { cookie } });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    const reader = response.body!.getReader();
    try {
      expect(new TextDecoder().decode((await reader.read()).value)).toContain("event: ready");
      expect(bus.subscriberCount).toBe(1);
      bus.publish({ resources: [{ type: "printers", id: "p2" }] });
      bus.publish({ resources: [{ type: "printers", id: "p1" }] });
      const message = new TextDecoder().decode((await reader.read()).value);
      expect(message).toBe(
        `event: change\ndata: [{"type":"printers","id":"p1"}]\nid: ${bus.position}\n\n`,
      );
    } finally {
      await reader.cancel();
    }
    await vi.waitFor(() => expect(bus.subscriberCount).toBe(0));
  });

  it("sends a change made once the response is handed back, before its body is read", async () => {
    const { app, path, cookie, bus } = await fixture();
    const response = await app.request(path, { headers: { cookie } });
    bus.publish({ resources: [{ type: "printers", id: "p1" }] });
    const reader = response.body!.getReader();
    try {
      expect(new TextDecoder().decode((await reader.read()).value)).toContain("event: ready");
      expect(new TextDecoder().decode((await reader.read()).value)).toBe(
        `event: change\ndata: [{"type":"printers","id":"p1"}]\nid: ${bus.position}\n\n`,
      );
    } finally {
      await reader.cancel();
    }
  });

  it("opens by naming what changed after the position the dashboard gives", async () => {
    const { app, path, cookie, bus } = await fixture();
    const since = bus.position;
    bus.publish({ resources: [{ type: "printers", id: "p1" }, { type: "print_jobs" }] });
    const response = await app.request(`${path}&since=${encodeURIComponent(since)}`, {
      headers: { cookie },
    });
    const reader = response.body!.getReader();
    try {
      expect(new TextDecoder().decode((await reader.read()).value)).toBe(
        `event: ready\ndata: {"missed":[{"type":"printers"}]}\nid: ${bus.position}\n\n`,
      );
    } finally {
      await reader.cancel();
    }
  });

  it("does not extend the session and closes it when the next change finds it expired", async () => {
    const { app, path, cookie, bus, session } = await fixture();
    // The clock is read in JavaScript and the instant bound: this engine has neither `now()` nor an
    // interval type.
    const tenMinutesAgo = new Date(Date.now() - 10 * 60_000).toISOString();
    await suite.db.execute(
      sql`update dashboard_sessions set last_seen_at = ${tenMinutesAgo} where token_hash = ${hashSessionToken(session.token)}`,
    );
    const before = await withTransaction(suite.db, (tx) =>
      resolveManagementSession(tx, session.token, { touch: false }),
    );
    const response = await app.request(path, { headers: { cookie } });
    const reader = response.body!.getReader();
    try {
      await reader.read();
      const after = await withTransaction(suite.db, (tx) =>
        resolveManagementSession(tx, session.token, { touch: false }),
      );
      expect(after.expiresAt).toBe(before.expiresAt);
      const anHourAgo = new Date(Date.now() - 60 * 60_000).toISOString();
      await suite.db.execute(
        sql`update dashboard_sessions set last_seen_at = ${anHourAgo} where token_hash = ${hashSessionToken(session.token)}`,
      );
      bus.publish({ resources: [{ type: "printers", id: "p1" }] });
      expect(new TextDecoder().decode((await reader.read()).value)).toContain(
        'event: session-invalid\ndata: {"code":"management_session.expired"}',
      );
      expect((await reader.read()).done).toBe(true);
    } finally {
      await reader.cancel();
    }
  });
});

it.each([
  undefined,
  "not-json",
  "null",
  "[]",
  JSON.stringify(Array.from({ length: 129 }, () => ({ type: "printers" }))),
  "[null]",
  '[{"type":"unknown"}]',
  '[{"type":"printers","id":""}]',
  '[{"type":"printers","id":1}]',
  JSON.stringify([{ type: "printers", id: "a".repeat(201) }]),
])("rejects invalid or unknown subscription interests: %s", async (resources) => {
  const { app, cookie, bus } = await fixture();
  const response = await app.request(
    `/management-api/events${resources === undefined ? "" : `?resources=${encodeURIComponent(resources)}`}`,
    { headers: { cookie } },
  );
  expect(response.status).toBe(400);
  expect(bus.subscriberCount).toBe(0);
});

it("closes streams during server shutdown", async () => {
  const { app, path, cookie, bus } = await fixture();
  const response = await app.request(path, { headers: { cookie } });
  const reader = response.body!.getReader();
  try {
    await reader.read();
    bus.close();
    expect((await reader.read()).done).toBe(true);
    expect(bus.subscriberCount).toBe(0);
    const late = vi.fn();
    bus.subscribe(late)();
    await Promise.resolve();
    expect(late).toHaveBeenCalledExactlyOnceWith({ kind: "close" });
  } finally {
    await reader.cancel();
  }
});

it("bounds a burst of identities with a reset", async () => {
  const { app, cookie, bus } = await fixture();
  const path = `/management-api/events?resources=${encodeURIComponent('[{"type":"printers"}]')}`;
  const response = await app.request(path, { headers: { cookie } });
  const reader = response.body!.getReader();
  try {
    await reader.read();
    for (let i = 0; i < 300; i++) bus.publish({ resources: [{ type: "printers", id: String(i) }] });
    const message = new TextDecoder().decode((await reader.read()).value);
    expect(message).toContain("event: reset");
    expect(message.length).toBeLessThan(12_000);
  } finally {
    await reader.cancel();
  }
});

it("revalidates idle streams on the heartbeat without extending their session", async () => {
  const { app, path, cookie, session } = await fixture();
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const response = await app.request(path, { headers: { cookie } });
  const reader = response.body!.getReader();
  try {
    await reader.read();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(new TextDecoder().decode((await reader.read()).value)).toContain("event: keepalive");
    // Fake timers are installed for `setInterval` only (`toFake` above), so `Date.now()` here is
    // still the real clock and this instant really is an hour in the session's past.
    const anHourAgo = new Date(Date.now() - 60 * 60_000).toISOString();
    await suite.db.execute(
      sql`update dashboard_sessions set last_seen_at = ${anHourAgo} where token_hash = ${hashSessionToken(session.token)}`,
    );
    await vi.advanceTimersByTimeAsync(15_000);
    expect(new TextDecoder().decode((await reader.read()).value)).toContain(
      "event: session-invalid",
    );
    expect((await reader.read()).done).toBe(true);
  } finally {
    await reader.cancel();
    vi.useRealTimers();
  }
});

it("closes the stream with session-invalid when the person is suspended while it is open", async () => {
  const { app, path, cookie, bus, session } = await fixture();
  const response = await app.request(path, { headers: { cookie } });
  const reader = response.body!.getReader();
  try {
    await reader.read();
    const [row] = await suite.db
      .select({ personId: dashboardSessions.personId })
      .from(dashboardSessions)
      .where(eq(dashboardSessions.tokenHash, hashSessionToken(session.token)));
    await suite.db
      .update(persons)
      .set(withFoldedPersonChanges({ status: "suspended" }))
      .where(eq(persons.id, row!.personId));
    bus.publish({ resources: [{ type: "printers", id: "p1" }] });
    expect(new TextDecoder().decode((await reader.read()).value)).toBe(
      'event: session-invalid\ndata: {"code":"person.suspended"}\n\n',
    );
    expect((await reader.read()).done).toBe(true);
  } finally {
    await reader.cancel();
  }
});

it("closes the stream with session-invalid when the person is cut to invoice.inspect alone while it is open", async () => {
  const { app, path, cookie, bus, session } = await fixture();
  const response = await app.request(path, { headers: { cookie } });
  const reader = response.body!.getReader();
  try {
    await reader.read();
    await withTransaction(suite.db, async (tx) => {
      const [role] = await tx
        .insert(roles)
        .values({
          name: "Tax inspector",
          nameFolded: "tax inspector",
          permissions: ["invoice.inspect"],
        })
        .returning({ id: roles.id });
      await tx.delete(personRoles).where(eq(personRoles.personId, session.personId));
      await tx.insert(personRoles).values({ personId: session.personId, roleId: role!.id });
    });
    bus.publish({ resources: [{ type: "printers", id: "p1" }] });
    expect(new TextDecoder().decode((await reader.read()).value)).toBe(
      'event: session-invalid\ndata: {"code":"authorization.inspection_only"}\n\n',
    );
    expect((await reader.read()).done).toBe(true);
    expect(bus.subscriberCount).toBe(0);
  } finally {
    await reader.cancel();
  }
});

it("logs and ends the stream, without a session-invalid event, when revalidation fails for another reason", async () => {
  const { cookie, path } = await fixture();
  const bus = new LiveEvents();
  const log = vi.fn<Logger>();
  const app = new Hono();
  mountLiveApi(app, { db: suite.db, bus, resourceTypes: ["printers"] }, log);
  const response = await app.request(path, { headers: { cookie } });
  const reader = response.body!.getReader();
  await suite.db.execute(sql`alter table dashboard_sessions rename to dashboard_sessions_away`);
  try {
    await reader.read();
    bus.publish({ resources: [{ type: "printers", id: "p1" }] });
    expect((await reader.read()).done).toBe(true);
    expect(log).toHaveBeenCalledWith("warn", "live.stream_failed", { errorCode: "unknown" });
    expect(bus.subscriberCount).toBe(0);
  } finally {
    await suite.db.execute(sql`alter table dashboard_sessions_away rename to dashboard_sessions`);
    await reader.cancel();
  }
});

it("ends without sending a change that was pending when the server shut down mid-revalidation", async () => {
  const { app, path, cookie, bus } = await fixture();
  const response = await app.request(path, { headers: { cookie } });
  const reader = response.body!.getReader();
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  try {
    await reader.read();
    const checking = vi
      .spyOn(identity, "checkManagementSession")
      .mockImplementationOnce(() => held);
    bus.publish({ resources: [{ type: "printers", id: "p1" }] });
    await new Promise((resolve) => setImmediate(resolve));
    bus.close();
    release();
    await held;
    checking.mockRestore();
    expect((await reader.read()).done).toBe(true);
  } finally {
    release();
    vi.restoreAllMocks();
    await reader.cancel();
  }
});

describe("the change subscriber", () => {
  it("hands each change to the bus", () => {
    const bus = new LiveEvents();
    const seen: ResourceChange[] = [];
    bus.subscribe((event) => {
      if (event.kind === "change") seen.push(event.change);
    });
    changeSubscriber(bus, () => {})({ resources: [{ type: "printers", id: "p1" }] });
    expect(seen).toEqual([{ resources: [{ type: "printers", id: "p1" }] }]);
  });

  it("logs and swallows a failing subscriber instead of failing the committed write", () => {
    const bus = new LiveEvents();
    bus.subscribe(() => {
      throw new Error("a subscriber blew up");
    });
    const lines: [string, string, Record<string, unknown> | undefined][] = [];
    const log: Logger = (level, event, fields) => lines.push([level, event, fields]);
    expect(() =>
      changeSubscriber(bus, log)({ resources: [{ type: "printers", id: "p1" }] }),
    ).not.toThrow();
    expect(lines).toEqual([["warn", "live.publish_failed", { errorCode: "unknown" }]]);
  });
});

it("writes a keepalive while another caller holds the write lock", async () => {
  const { app, path, cookie, bus } = await fixture();
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const response = await app.request(path, { headers: { cookie } });
  const reader = response.body!.getReader();
  await reader.read();
  let release!: () => void;
  let entered!: () => void;
  const held = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const lock = suite.db.withWriteLock(async () => {
    entered();
    await new Promise<void>((resolve) => {
      release = resolve;
    });
  });
  await held;
  let message: string | undefined;
  try {
    const next = reader.read().then((chunk) => {
      message = new TextDecoder().decode(chunk.value);
    });
    await vi.advanceTimersByTimeAsync(15_000);
    await expect
      .poll(() => message, { timeout: 250 })
      .toBe(`event: keepalive\ndata: []\nid: ${bus.position}\n\n`);
    await next;
  } finally {
    release();
    await lock;
    await reader.cancel();
    vi.useRealTimers();
  }
});

const nextTransactions = [
  ["an empty transaction", () => undefined],
  [
    "a writing transaction",
    async (tx: Transaction, zoneId: string) => {
      const [table] = await tx
        .insert(diningTables)
        .values({ zoneId, label: "T10" })
        .returning({ id: diningTables.id });
      return table!.id;
    },
  ],
] as const;

// Installing change-feed triggers changes the suite's database; keep these cases last.
it.each(nextTransactions)("delivers an outside change on %s", async (_, next) => {
  const { cookie, bus } = await fixture();
  const app = new Hono();
  mountLiveApi(app, { db: suite.db, bus, resourceTypes: ["dining_tables"] }, () => {});
  mountManagementApi(
    app,
    {
      db: suite.db,
      cfg: { nodeId: "00000000-0000-0000-0000-000000000000" },
      secureCookies: false,
      rpId: "localhost",
      origin: "http://localhost",
      credentialKeyRing: TOTP_KEY_RING,
    },
    () => {},
  );
  const { zone } = await withTransaction(suite.db, async (tx) => {
    await seedVenueSettings(tx, {
      name: "Before probe",
      invoiceLocales: ["es"],
    });
    await seedBusinessDay(tx, {});
    const [zone] = [await seedZone(tx, { name: "Probe tables" })];
    return { zone: zone! };
  });
  await installChangeFeed(suite.db, CORE_CHANGE_SOURCES);
  const unsubscribe = subscribeToChanges(changeSubscriber(bus, () => {}));
  const path = `/management-api/events?resources=${encodeURIComponent('[{"type":"dining_tables"}]')}`;
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const response = await app.request(path, { headers: { cookie } });
  const reader = response.body!.getReader();
  try {
    await reader.read();
    await suite.db.insert(menus).values({ name: "Unwatched change" });
    const [table] = await suite.db
      .insert(diningTables)
      .values({ zoneId: zone.id, label: "T9" })
      .returning({ id: diningTables.id });
    const waiting = await suite.db.execute<{ n: number }>(
      sql`select count(*) as n from change_log`,
    );
    expect(waiting.rows[0]!.n).toBe(2);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(new TextDecoder().decode((await reader.read()).value)).toBe(
      `event: keepalive\ndata: []\nid: ${bus.position}\n\n`,
    );
    const roleList = await app.request("/management-api/access-roles", { headers: { cookie } });
    expect(roleList.status).toBe(200);
    const stillWaiting = await suite.db.execute<{ n: number }>(
      sql`select count(*) as n from change_log`,
    );
    expect(stillWaiting.rows[0]!.n).toBe(2);
    const beforeWrite = bus.position;
    const nextTableId = await withTransaction(suite.db, (tx) => next(tx, zone.id));
    expect(bus.changedSince(beforeWrite, [{ type: "dining_tables" }])).toEqual([
      { type: "dining_tables" },
    ]);
    const delivered = new TextDecoder().decode((await reader.read()).value);
    expect(delivered).toContain("event: change");
    expect(delivered).toContain(table!.id);
    if (nextTableId !== undefined) expect(delivered).toContain(nextTableId);
  } finally {
    await reader.cancel();
    unsubscribe();
    bus.close();
    vi.useRealTimers();
  }
});
