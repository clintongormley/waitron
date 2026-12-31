import { seedPersons, setBuiltInRoleForTest } from "@waitron/identity/test/person-rows.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import { Hono } from "hono";
import { strFromU8, unzipSync } from "fflate";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { ALL_MODULES } from "@waitron/composition";
import { CORE_MIGRATIONS, settings, withTransaction, withFoldedPersonChanges } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedNode, seedVenue } from "@waitron/db/testing/seed.js";
import {
  IDLE_TIMEOUT_MS,
  endManagementSession,
  hashSessionToken,
  dashboardSessions,
  persons,
  startManagementSession,
} from "@waitron/identity";
import type { PersonalDataPart, PersonalDataSubject } from "@waitron/module";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { PERSONAL_DATA_README_WORDS } from "./i18n/personal-data-readme.js";
import {
  mountPersonalDataExportApi,
  sendPersonalData,
  withPersonalDataErrors,
  type PersonalDataAuthorize,
  type PersonalDataExportDeps,
} from "./personal-data-export-api.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
const PATH = "/management-api/me/personal-data/export";
const NOW = new Date("2026-10-04T22:30:00Z");
const MARTHA_PIN_HASH = "MARTA-PIN-HASH-CANARY";
const COLLEAGUE = {
  displayName: "Colleague Canary",
  email: "COLLEAGUE-CANARY@example.test",
  telephone: "+34999000111",
  firstNames: "COLLEAGUE-FIRST-CANARY",
  pinHash: "COLLEAGUE-PIN-CANARY",
};

const identityModules = ALL_MODULES.filter((m) => m.name === "identity");
const logger = vi.fn();
let marthaId: string, colleagueId: string;
let marthaToken: string, colleagueToken: string;
let order: string[];
let subjects: PersonalDataSubject[];
let duringBuild: (() => Promise<void>) | undefined;

const stubPart: PersonalDataPart = {
  owner: "server",
  part: {
    files: ["extra.json"],
    prepare: async (_tx, subject) => {
      order.push("prepare");
      subjects.push(subject);
      return async () => {
        order.push("build");
        await duringBuild?.();
        return [{ name: "extra.json", content: '{"extra":true}\n' }];
      };
    },
  },
};

function deps(patch: Partial<PersonalDataExportDeps> = {}): PersonalDataExportDeps {
  return {
    db: suite.db,
    modules: identityModules,
    serverParts: [stubPart],
    venueLocale: "en-GB",
    now: () => NOW,
    ...patch,
  };
}
function mounted(patch: Partial<PersonalDataExportDeps> = {}) {
  const app = new Hono();
  mountPersonalDataExportApi(app, deps(patch), logger);
  return app;
}
const ask = (app: Hono, token: string | null = marthaToken, query = "") =>
  app.request(`${PATH}${query}`, {
    headers: token === null ? {} : { cookie: `${MANAGEMENT_COOKIE}=${token}` },
  });
async function unzipped(response: Response) {
  const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
  return Object.fromEntries(Object.entries(files).map(([name, data]) => [name, strFromU8(data)]));
}
async function refused(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(response.headers.get("content-disposition")).toBeNull();
  expect(((await response.json()) as { error: { code: string } }).error.code).toBe(code);
}
const session = (token: string) =>
  suite.db
    .select({ lastSeenAt: dashboardSessions.lastSeenAt })
    .from(dashboardSessions)
    .where(eq(dashboardSessions.tokenHash, hashSessionToken(token)))
    .get()!;
const setLastSeen = (token: string, at: Date) =>
  suite.db
    .update(dashboardSessions)
    .set({ lastSeenAt: at.toISOString() })
    .where(eq(dashboardSessions.tokenHash, hashSessionToken(token)))
    .run();

beforeEach(async () => {
  order = [];
  subjects = [];
  duringBuild = undefined;
  logger.mockClear();
  await seedVenue(suite.db, {
    name: "Venue",
    invoiceLocales: ["es"],
    timeZone: "Europe/Madrid",
  });

  await seedNode(suite.db);
  const [martha, colleague] = await seedPersons(suite.db, [
    {
      displayName: "Martha Lewis",
      email: "marta@example.test",
      pinHash: MARTHA_PIN_HASH,
      role: "staff",
    },
    { ...COLLEAGUE, role: "staff" },
  ]);
  marthaId = martha!.id;
  colleagueId = colleague!.id;
  marthaToken = await withTransaction(
    suite.db,
    async (tx) =>
      (await startManagementSession(tx, { method: "password", personId: marthaId })).token,
  );
  colleagueToken = await withTransaction(
    suite.db,
    async (tx) =>
      (await startManagementSession(tx, { method: "password", personId: colleagueId })).token,
  );
});

describe("GET /management-api/me/personal-data/export", () => {
  it("sends the person's own files as a ZIP named for them and the venue's date", async () => {
    const response = await ask(mounted());
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/zip");
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="martha-lewis-2026-10-05.zip"',
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    const files = await unzipped(response);
    expect(Object.keys(files).sort()).toEqual([
      "README.txt",
      "extra.json",
      "profile.json",
      "sign-in.json",
    ]);
    expect(files["profile.json"]).toContain("marta@example.test");
    expect(subjects).toEqual([
      { personId: marthaId, includePay: true, language: "en", at: NOW, timeZone: "Europe/Madrid" },
    ]);
  });

  it("gives the parts the README's language: her saved language over the browser's", async () => {
    suite.db.run(sql`update persons set locale = 'es-ES' where id = ${marthaId}`);
    const response = await mounted().request(PATH, {
      headers: { cookie: `${MANAGEMENT_COOKIE}=${marthaToken}`, "accept-language": "en-GB" },
    });
    expect(response.status).toBe(200);
    const files = await unzipped(response);
    expect(files["README.txt"]!.split("\n")[0]).toBe(
      PERSONAL_DATA_README_WORDS.es.title.replace("{venue}", "Test SL"),
    );
    expect(subjects).toEqual([
      { personId: marthaId, includePay: true, language: "es", at: NOW, timeZone: "Europe/Madrid" },
    ]);
  });

  it("holds none of a colleague's data, and refuses a query naming someone else", async () => {
    const files = await unzipped(await ask(mounted()));
    const text = Object.values(files).join("\n");
    expect(text).toContain("marta@example.test");
    for (const value of [
      ...Object.values(COLLEAGUE),
      colleagueId,
      hashSessionToken(colleagueToken),
    ])
      expect(text).not.toContain(value);

    const response = await ask(mounted(), marthaToken, `?personId=${colleagueId}`);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "management.request_invalid", params: { field: "query" } },
    });
    expect(subjects).toHaveLength(1);
  });

  it("carries no hash, not even the asking session's own token hash", async () => {
    const text = Object.values(await unzipped(await ask(mounted()))).join("\n");
    expect(text).toContain("marta@example.test");
    expect(text).not.toContain(MARTHA_PIN_HASH);
    expect(text).not.toContain(hashSessionToken(marthaToken));
  });

  it("refuses a request with no cookie, with or without a query", async () => {
    await refused(await ask(mounted(), null), 401, "management_session.required");
    await refused(
      await ask(mounted(), null, `?personId=${colleagueId}`),
      401,
      "management_session.required",
    );
  });

  it("refuses an ended session", async () => {
    await withTransaction(suite.db, (tx) => endManagementSession(tx, marthaToken, "signed_out"));
    await refused(await ask(mounted()), 401, "management_session.required");
  });

  it("refuses an ended session sent with a query as an ended session", async () => {
    await withTransaction(suite.db, (tx) => endManagementSession(tx, marthaToken, "signed_out"));
    await refused(
      await ask(mounted(), marthaToken, `?personId=${colleagueId}`),
      401,
      "management_session.required",
    );
  });

  it("refuses a session idle past the limit", async () => {
    setLastSeen(marthaToken, new Date(Date.now() - IDLE_TIMEOUT_MS - 60_000));
    await refused(await ask(mounted()), 401, "management_session.expired");
  });

  it("refuses a suspended person's live session", async () => {
    suite.db
      .update(persons)
      .set(withFoldedPersonChanges({ status: "suspended" }))
      .where(eq(persons.id, marthaId))
      .run();
    await refused(await ask(mounted()), 403, "person.suspended");
  });

  it("refuses a pending person's live session", async () => {
    suite.db
      .update(persons)
      .set(withFoldedPersonChanges({ status: "pending" }))
      .where(eq(persons.id, marthaId))
      .run();
    await refused(await ask(mounted()), 401, "management_session.required");
  });

  it("leaves the session's last-seen time as it was", async () => {
    setLastSeen(marthaToken, new Date(Date.now() - 5 * 60_000));
    const before = session(marthaToken).lastSeenAt;
    expect((await ask(mounted())).status).toBe(200);
    expect(session(marthaToken).lastSeenAt).toBe(before);
  });

  it("changes no row with a change waiting, so a full disk cannot refuse it", async () => {
    setLastSeen(marthaToken, new Date(Date.now() - 5 * 60_000));
    suite.db.run(
      sql`insert into change_log (id, payload) values ('pd1', '{"resource":"zz","id":"1"}')`,
    );
    const changes = () => suite.db.all<{ n: number }>(sql`select total_changes() as n`)[0]!.n;
    const before = changes();
    expect((await ask(mounted())).status).toBe(200);
    expect(changes()).toBe(before);
    expect(suite.db.all(sql`select id from change_log`)).toEqual([{ id: "pd1" }]);
  });

  it("checks the session again after building, and sends nothing once it has ended", async () => {
    duringBuild = () =>
      withTransaction(suite.db, async (tx) => {
        await endManagementSession(tx, marthaToken, "signed_out");
      });
    const response = await ask(mounted());
    expect(order).toEqual(["prepare", "build"]);
    await refused(response, 401, "management_session.required");
  });

  it("dates the file in UTC when the venue's stored zone is unknown", async () => {
    await suite.db.run(
      sql`update settings set doc = json_set(doc, '$.timeZone', ${"Not/AZone"}) where module = 'business_day'`,
    );
    const response = await ask(mounted());
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="martha-lewis-2026-10-04.zip"',
    );
    expect(subjects).toEqual([
      { personId: marthaId, includePay: true, language: "en", at: NOW, timeZone: "UTC" },
    ]);
  });

  it("refuses venue.not_found when the box holds no venue row", async () => {
    const [venueRow] = await suite.db.select().from(settings).where(eq(settings.module, "venue"));
    suite.db.run(sql`pragma foreign_keys = off`);
    try {
      suite.db.run(sql`delete from settings where module = 'venue'`);
      await refused(await ask(mounted()), 400, "venue.not_found");
      expect(subjects).toEqual([]);
    } finally {
      await suite.db.insert(settings).values(venueRow!);
      suite.db.run(sql`pragma foreign_keys = on`);
    }
  });

  it("names the file for the real date when the box's clock reads 1970", async () => {
    await suite.db.run(
      sql`update settings set doc = json_set(doc, '$.timeZone', ${"UTC"}) where module = 'business_day'`,
    );
    const response = await ask(mounted({ now: () => new Date("1970-01-01T00:00:00Z") }));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="martha-lewis-1970-01-01.zip"',
    );
    expect(Object.keys(await unzipped(response))).toContain("extra.json");
  });
});

describe("sendPersonalData", () => {
  function testRoute(authorize: PersonalDataAuthorize) {
    const app = new Hono();
    app.get("/t", (c) =>
      withPersonalDataErrors(c, logger, () => sendPersonalData(c, deps(), authorize)),
    );
    return app;
  }

  it("runs the caller's authorisation before reading and again after building", async () => {
    const authorize = vi.fn<PersonalDataAuthorize>(async () => {
      order.push("authorize");
      return { personId: marthaId, label: "Martha Lewis", includePay: true, language: "en" };
    });
    const response = await testRoute(authorize).request("/t");
    expect(response.status).toBe(200);
    expect(authorize).toHaveBeenCalledTimes(2);
    expect(order).toEqual(["authorize", "prepare", "build", "authorize"]);
  });

  it("sends nothing when the second authorisation names a different person", async () => {
    const authorize = vi
      .fn<PersonalDataAuthorize>()
      .mockResolvedValueOnce({
        personId: marthaId,
        label: "Martha Lewis",
        includePay: true,
        language: "en",
      })
      .mockResolvedValueOnce({
        personId: colleagueId,
        label: "Colleague Canary",
        includePay: true,
        language: "en",
      });
    const response = await testRoute(authorize).request("/t");
    expect(response.status).toBe(500);
    expect(response.headers.get("content-disposition")).toBeNull();
    expect(await response.json()).toEqual({ error: { code: "server.internal" } });
  });
});

it("requires proof to export another person's data, while own export stays available", async () => {
  await setBuiltInRoleForTest(suite.db, marthaId, "admin");
  const response = await mounted().request(
    `/management-api/staff/${colleagueId}/personal-data/export`,
    { headers: { cookie: `${MANAGEMENT_COOKIE}=${marthaToken}` } },
  );
  await refused(response, 400, "management_session.proof_required");
  expect(order).toEqual([]);
  await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, marthaToken));
  const permitted = await mounted().request(
    `/management-api/staff/${colleagueId}/personal-data/export`,
    { headers: { cookie: `${MANAGEMENT_COOKIE}=${marthaToken}` } },
  );
  expect(permitted.status).toBe(200);
  await permitted.arrayBuffer();
  const own = await ask(mounted());
  expect(own.status).toBe(200);
  await own.arrayBuffer();
});

it("refuses an unproved staff session by permission before asking for proof", async () => {
  const response = await mounted().request(
    `/management-api/staff/${colleagueId}/personal-data/export`,
    {
      headers: { cookie: `${MANAGEMENT_COOKIE}=${marthaToken}` },
    },
  );
  await refused(response, 403, "authorization.not_permitted");
  expect(order).toEqual([]);
});
