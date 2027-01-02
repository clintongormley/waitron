import { readOutsideTransactionAlerts } from "./alerts.js";
import { contentSuggestionsAlertSource } from "./alert-sources.js";
import { requireManagementChangeFromOwnPage } from "./own-page.js";
import { outsideCookie } from "./testing/fresh-management-sign-in.js";
import { removeBuiltInPermissionForTest, seedPersons } from "@waitron/identity/test/person-rows.js";
import { createStaffApp } from "./cloud-remote.js";
import { Hono } from "hono";
import { beforeEach, expect, it, vi } from "vitest";
import { CORE_MIGRATIONS, kitchenCourses, withTransaction, type Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedTaxpayer, seedVenueSettings } from "@waitron/db/testing/seed.js";
import { startManagementSession } from "@waitron/identity";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import {
  contentSuggestionJobs,
  contentSuggestions,
  createProduct,
  readActiveSuggestionJob,
  startSuggestionRun,
  writeContentLanguages,
  type ContentSuggestionRead,
  type TranslationContext,
  type TranslationItemPage,
} from "@waitron/menu";
import { eq } from "drizzle-orm";
import { AppError, contentLanguageChoices } from "@waitron/shared";
import { translationCloudFixture } from "../test/translation-cloud-fixture.js";
import { mountMenuApi } from "./menu-api.js";
import { createContentSuggestionRunner } from "./content-suggestion-runner.js";
import {
  mountContentSuggestionsApi,
  type ContentSuggestionsApiDeps,
} from "./content-suggestions-api.js";
import { systemClock } from "./till-backend.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
});
const inTx = <T>(fn: (tx: Transaction) => Promise<T>) => withTransaction(suite.db, fn);
const context: TranslationContext = { fallbackLanguage: "es-ES", required: [] };
const ORIGIN = "https://waitron.local";
const CLOUD = "https://cloud.example";
const JOBS = "/management-api/content-suggestions/jobs";
const LIST = "/management-api/content-suggestions";
const ITEM = LIST + "/item";
const draft = JSON.stringify({
  kind: "product",
  staffName: "STAFF Soup",
  category: null,
  names: { es: "Soup", en: "" },
});
let managerCookie: string;
let managerId: string;
let staffCookie: string;
const wake = vi.fn();

beforeEach(async () => {
  wake.mockReset();
  await seedTaxpayer(suite.db);
  await seedVenueSettings(suite.db);
  await inTx(async (tx) => {
    for (const role of ["manager", "staff"] as const) {
      const [person] = await seedPersons(tx, { displayName: role, role });
      const session = await startManagementSession(tx, {
        method: "password",
        personId: person!.id,
      });
      const cookie = `${MANAGEMENT_COOKIE}=${session.token}`;
      if (role === "manager") {
        managerCookie = cookie;
        managerId = session.personId;
      } else staffCookie = cookie;
    }
    await writeContentLanguages(tx, { defaultLanguage: "es", languages: ["es", "en"] });
  });
});

function mount(overrides: Partial<ContentSuggestionsApiDeps> = {}): Hono {
  const http = new Hono();
  http.use(
    "*",
    requireManagementChangeFromOwnPage(
      async (origin) => origin === ORIGIN,
      () => {},
    ),
  );
  mountContentSuggestionsApi(
    http,
    {
      db: suite.db,
      connection: { translationService: async () => "on" },
      cloudOrigin: CLOUD,
      context,
      isPrimary: () => true,
      wake,
      ...overrides,
    },
    () => {},
  );
  return http;
}

function send(
  http: Hono,
  method: "GET" | "POST" | "PUT" | "DELETE",
  url: string,
  options: { body?: string; cookie?: string | null; origin?: string } = {},
) {
  const cookie = options.cookie === undefined ? managerCookie : options.cookie;
  return http.request(url, {
    method,
    headers: {
      ...(cookie ? { cookie } : {}),
      origin: options.origin ?? ORIGIN,
      "content-type": "application/json",
    },
    ...(options.body === undefined ? {} : { body: options.body }),
  });
}

async function refused(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(await response.json()).toMatchObject({ error: { code } });
}

async function read(http: Hono): Promise<ContentSuggestionRead> {
  const response = await send(http, "GET", LIST);
  expect(response.status).toBe(200);
  return response.json() as Promise<ContentSuggestionRead>;
}

/** One complete menu and one product missing English; returns the product's id. */
async function bread(): Promise<string> {
  return inTx(async (tx) => {
    const product = await createProduct(tx, {
      categoryId: null,
      unitId: null,
      name: "STAFF Bread",
      kitchenName: "KITCHEN Bread",
      customerName: { es: "CLIENT-es Pan" },
      unitPrice: "3.00",
    });
    return product.id;
  });
}

async function connected() {
  const f = await translationCloudFixture();
  await f.client.refresh(); // renew: no lease yet
  await f.client.refresh(); // configuration, four services
  expect(await f.client.translationService()).toBe("on");
  return f;
}

async function runToIdle(runner: ReturnType<typeof createContentSuggestionRunner>) {
  for (let i = 0; i < 20; i++) if ((await runner.step()) === "idle") return;
  throw new Error("the runner did not finish");
}

const jobRows = () => suite.db.select().from(contentSuggestionJobs);

it("only shows and discards suggestions for kinds the editor can change", async () => {
  const product = await bread();
  await suite.db.insert(kitchenCourses).values({ id: "first", name: "STAFF First course" });
  await suite.db.insert(contentSuggestions).values([
    { id: "bread", kind: "product", itemId: product, placeholder: true },
    { id: "course", kind: "course", itemId: "first", placeholder: true },
  ]);
  const http = mount();
  const full = await read(http);
  expect(full.suggestions.map(({ id }) => id)).toEqual(["bread", "course"]);

  await inTx((tx) => removeBuiltInPermissionForTest(tx, "manager", "venue.configure"));
  const menuOnly = await read(http);
  expect(menuOnly.suggestions.map(({ id }) => id)).toEqual(["bread"]);
  await refused(await send(http, "DELETE", LIST + "/course"), 404, "content.suggestion_not_found");
  expect(await send(http, "DELETE", LIST + "/bread")).toHaveProperty("status", 200);
  expect(await suite.db.select({ id: contentSuggestions.id }).from(contentSuggestions)).toEqual([
    { id: "course" },
  ]);
});

it("shows a course in the bell only to someone who can review it", async () => {
  const f = await connected();
  try {
    await suite.db.insert(kitchenCourses).values({
      id: "first",
      name: "STAFF First course",
      customerNames: { es: "First course in Spanish" },
    });
    const http = mount();
    expect(await send(http, "POST", JOBS, { body: "{}" })).toHaveProperty("status", 200);
    await runToIdle(
      createContentSuggestionRunner({
        db: suite.db,
        connection: f.client,
        context,
        isPrimary: () => true,
      }),
    );
    const bell = (...rights: string[]) =>
      readOutsideTransactionAlerts(
        suite.db,
        {
          registry: { claims: [], sources: [contentSuggestionsAlertSource(context)] },
          now: new Date(),
          log: vi.fn(),
        },
        new Set(["menu.manage", ...rights]),
      );
    expect((await read(http)).run?.waiting).toBe(1);
    expect(await bell("venue.configure")).toMatchObject([{ params: { count: 1 } }]);
    await inTx((tx) => removeBuiltInPermissionForTest(tx, "manager", "venue.configure"));
    expect((await read(http)).run?.waiting).toBe(0);
    expect(await bell()).toEqual([]);
  } finally {
    await f.close();
  }
});

it("shows only reviewable suggestions in the waiting count while a later run is sending", async () => {
  const f = await connected();
  try {
    await inTx((tx) =>
      writeContentLanguages(tx, { defaultLanguage: "es", languages: ["es", "en", "ca"] }),
    );
    await bread();
    await suite.db.insert(kitchenCourses).values({
      id: "first",
      name: "STAFF First course",
      customerNames: { es: "First course in Spanish" },
    });
    const http = mount();
    expect(await send(http, "POST", JOBS, { body: "{}" })).toHaveProperty("status", 200);
    await runToIdle(
      createContentSuggestionRunner({
        db: suite.db,
        connection: f.client,
        context,
        isPrimary: () => true,
      }),
    );
    expect((await read(http)).run).toMatchObject({ state: "done", waiting: 2 });
    await inTx((tx) => removeBuiltInPermissionForTest(tx, "manager", "venue.configure"));
    expect((await read(http)).run).toMatchObject({ state: "done", waiting: 1 });

    await inTx((tx) =>
      createProduct(tx, {
        categoryId: null,
        unitId: null,
        name: "STAFF Wine",
        customerName: { es: "Wine in Spanish" },
        unitPrice: "3.00",
      }),
    );
    const started = await send(http, "POST", JOBS, { body: "{}" });
    expect(started.status).toBe(200);
    expect(await started.json()).toMatchObject({ run: { state: "sending", waiting: 1 } });
    expect((await read(http)).run).toMatchObject({ state: "sending", waiting: 1 });
  } finally {
    await f.close();
  }
});

it("starts a run for a manager and wakes the runner", async () => {
  await bread();
  const response = await send(mount(), "POST", JOBS, { body: "{}" });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    run: { state: "sending", total: 1, progress: 0 },
  });
  expect(wake).toHaveBeenCalledOnce();
  expect(await inTx((tx) => readActiveSuggestionJob(tx))).toMatchObject({ state: "submitting" });
});

it("answers no run and wakes nothing when nothing is missing", async () => {
  const response = await send(mount(), "POST", JOBS, { body: "{}" });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ run: null });
  expect(wake).not.toHaveBeenCalled();
  expect(await jobRows()).toEqual([]);
});

it.each([ORIGIN, "https://192.168.10.135"])(
  "starts from %s but refuses a different port",
  async (address) => {
    await bread();
    const http = mount();
    const start = (origin: string) => send(http, "POST", address + JOBS, { body: "{}", origin });
    await refused(await start(address + ":444"), 403, "management.origin_refused");
    expect(await jobRows()).toEqual([]);
    expect((await start(address)).status).toBe(200);
    expect(await jobRows()).toHaveLength(1);
  },
);

it.each([
  ["POST", JOBS, "{}"],
  ["POST", ITEM, draft],
  ["GET", LIST, undefined],
  ["DELETE", `${LIST}/00000000-0000-4000-8000-000000000000`, undefined],
] as const)(
  "%s %s refuses no session with 401 and a person without menu.manage with 403",
  async (method, url, body) => {
    await bread();
    const http = mount();
    await refused(
      await send(http, method, url, { body, cookie: null }),
      401,
      "management_session.required",
    );
    await refused(
      await send(http, method, url, { body, cookie: staffCookie }),
      403,
      "authorization.not_permitted",
    );
    expect(await jobRows()).toEqual([]);
  },
);

it.each([
  ["an array", "[]"],
  ["a field", '{"language":"en"}'],
  ["text that is not JSON", "not json"],
  ["more than 1,024 bytes", `{"pad":"${"x".repeat(2000)}"}`],
])("refuses a start whose body is %s with content.translation_invalid", async (_name, body) => {
  await bread();
  await refused(await send(mount(), "POST", JOBS, { body }), 400, "content.translation_invalid");
  expect(await jobRows()).toEqual([]);
});

it.each([
  ["no Cloud connection", undefined],
  ["a connection without the service", "off"],
  ["a connection that is no longer registered", "not_connected"],
] as const)("refuses to start with %s as cloud.not_configured", async (_name, service) => {
  await bread();
  const http = mount({
    connection: service === undefined ? undefined : { translationService: async () => service },
  });
  await refused(await send(http, "POST", JOBS, { body: "{}" }), 409, "cloud.not_configured");
  expect(await jobRows()).toEqual([]);
  expect(wake).not.toHaveBeenCalled();
});

it("refuses to start off the primary with cloud.not_primary", async () => {
  await bread();
  await refused(
    await send(mount({ isPrimary: () => false }), "POST", JOBS, { body: "{}" }),
    409,
    "cloud.not_primary",
  );
  expect(await jobRows()).toEqual([]);
});

it("refuses a second run while one is active with content.suggestion_job_running", async () => {
  await bread();
  const http = mount();
  expect((await send(http, "POST", JOBS, { body: "{}" })).status).toBe(200);
  await refused(
    await send(http, "POST", JOBS, { body: "{}" }),
    409,
    "content.suggestion_job_running",
  );
  expect(wake).toHaveBeenCalledOnce();
  expect(await jobRows()).toHaveLength(1);
});

it("lists all suggestions with the run, the service and Cloud's origin", async () => {
  const f = await connected();
  try {
    const id = await bread();
    const http = mount({ connection: f.client });
    expect((await send(http, "POST", JOBS, { body: "{}" })).status).toBe(200);
    expect(await read(http)).toMatchObject({
      service: "on",
      cloudOrigin: CLOUD,
      run: { state: "sending" },
      suggestions: [],
    });

    await runToIdle(
      createContentSuggestionRunner({
        db: suite.db,
        connection: f.client,
        context,
        isPrimary: () => true,
      }),
    );
    expect(await read(http)).toEqual({
      config: { defaultLanguage: "es", languages: ["es", "en"] },
      required: [],
      configuration: expect.any(String),
      service: "on",
      cloudOrigin: CLOUD,
      next: null,
      run: expect.objectContaining({ state: "done", waiting: 1 }),
      suggestions: [
        {
          id: expect.any(String),
          kind: "product",
          itemId: id,
          item: { name: "STAFF Bread" },
          language: "en",
          text: "EN STAFF Bread",
          placeholder: false,
          fix: null,
          offered: true,
          stale: false,
          cell: { kind: "product", id, language: "en", field: "name" },
          expected: expect.any(String),
        },
      ],
    });
  } finally {
    await f.close();
  }
});

it("a spare lists the suggestions from a finished run", async () => {
  const f = await connected();
  try {
    await bread();
    await inTx((tx) => startSuggestionRun(tx, context));
    await runToIdle(
      createContentSuggestionRunner({
        db: suite.db,
        connection: f.client,
        context,
        isPrimary: () => true,
      }),
    );
    const standby = mount({ connection: f.client, isPrimary: () => false });
    expect(await read(standby)).toMatchObject({
      run: { state: "done" },
      suggestions: [{ text: "EN STAFF Bread" }],
    });
  } finally {
    await f.close();
  }
});

it("answers a damaged Cloud connection file with cloud.state_invalid as 409, on a start and a read", async () => {
  await bread();
  const http = mount({
    connection: {
      translationService: async () => {
        throw new AppError("cloud.state_invalid", {});
      },
    },
  });
  await refused(await send(http, "POST", JOBS, { body: "{}" }), 409, "cloud.state_invalid");
  await refused(await send(http, "GET", LIST), 409, "cloud.state_invalid");
  expect(await jobRows()).toEqual([]);
});

it("a read without Cloud says not_connected and has no Cloud origin", async () => {
  expect(await read(mount({ connection: undefined, cloudOrigin: undefined }))).toEqual({
    config: { defaultLanguage: "es", languages: ["es", "en"] },
    required: [],
    configuration: expect.any(String),
    service: "not_connected",
    cloudOrigin: null,
    run: null,
    suggestions: [],
    next: null,
  });
});

it.each([
  ["the retired preview flag", "?preview=1"],
  ["a language", "?language=en"],
  ["two languages", "?language=en&language=es"],
  ["two cursors", "?language=en&after=a&after=b"],
  ["an unknown key", "?language=en&page=2"],
])("refuses a list with %s as content.translation_invalid", async (_name, query) => {
  await refused(await send(mount(), "GET", `${LIST}${query}`), 400, "content.translation_invalid");
});

it("refuses the removed language filter even when that language is disabled", async () => {
  await refused(
    await send(mount(), "GET", `${LIST}?language=fr`),
    400,
    "content.translation_invalid",
  );
});

it("discards a suggestion, and a second discard is content.suggestion_not_found with 404", async () => {
  const id = await bread();
  const [row] = await suite.db
    .insert(contentSuggestions)
    .values({ kind: "product", itemId: id, language: "en", text: "EN STAFF Bread", expected: "{}" })
    .returning();
  const http = mount();

  const first = await send(http, "DELETE", `${LIST}/${row!.id}`);
  expect(first.status).toBe(200);
  expect(await first.json()).toEqual({ deleted: row!.id });
  expect(await suite.db.select().from(contentSuggestions)).toEqual([]);

  const second = await send(http, "DELETE", `${LIST}/${row!.id}`);
  expect(second.status).toBe(404);
  expect(await second.json()).toEqual({
    error: { code: "content.suggestion_not_found", params: { suggestionId: row!.id } },
  });
});

it("saving the name through the translations route removes its suggestion", async () => {
  const id = await bread();
  await suite.db.insert(contentSuggestions).values({
    kind: "product",
    itemId: id,
    language: "en",
    text: "EN STAFF Bread",
    expected: "{}",
  });
  const http = mount();
  mountMenuApi(
    http,
    {
      clock: systemClock(),
      clockUnconfirmed: () => false,
      db: suite.db,
      venueLocale: "es-ES",
      contentLanguageRules: { required: [], official: [] },
    },
    () => {},
  );
  const targets = await send(
    http,
    "GET",
    `/management-api/content-translations?language=en&target=product:${id}`,
  );
  const page = (await targets.json()) as TranslationItemPage;

  const save = await send(http, "PUT", ORIGIN + "/management-api/content-translations", {
    body: JSON.stringify({
      edits: [
        {
          kind: "product",
          id,
          language: "en",
          field: "name",
          expected: page.rows[0]!.cells[0]!.expected,
          text: "CLIENT-en Bread",
        },
      ],
    }),
  });
  expect(save.status).toBe(200);
  expect(await read(http)).toMatchObject({ suggestions: [] });
});

it("reads all-language metadata with no query and refuses the retired language filter", async () => {
  const http = mount();
  const response = await send(http, "GET", LIST);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    config: { defaultLanguage: "es", languages: ["es", "en"] },
    required: [],
    configuration: expect.any(String),
    suggestions: [],
  });
  await refused(await send(http, "GET", `${LIST}?language=en`), 400, "content.translation_invalid");
});

it("forwards the last-examined cursor and configuration, including empty pages", async () => {
  const id = await bread();
  const [note] = await suite.db
    .insert(contentSuggestions)
    .values({ id: "z-note", kind: "product", itemId: id, placeholder: true })
    .returning();
  await suite.db.insert(contentSuggestions).values(
    Array.from({ length: 100 }, (_, i) => ({
      id: `a-${String(i).padStart(3, "0")}`,
      kind: "product" as const,
      itemId: `-gone-${String(i).padStart(3, "0")}`,
      language: "en",
      text: "CLIENT English",
      expected: "{}",
    })),
  );
  const http = mount();
  const response = await send(http, "GET", LIST);
  expect(response.status).toBe(200);
  const first = (await response.json()) as ContentSuggestionRead;
  expect(first.suggestions).toEqual([]);
  expect(first.next).toBe("product:-gone-099");
  const params = new URLSearchParams({
    after: first.next!,
    configuration: first.configuration,
  });
  const next = await send(http, "GET", `${LIST}?${params}`);
  expect(next.status).toBe(200);
  expect(await next.json()).toMatchObject({
    next: null,
    suggestions: [{ id: note!.id, cell: null, expected: null, placeholder: true }],
  });
  await inTx((tx) =>
    writeContentLanguages(tx, { defaultLanguage: "es", languages: ["es", "en", "fr"] }),
  );
  await refused(await send(http, "GET", `${LIST}?${params}`), 409, "content.translation_stale");
  expect(
    await suite.db.select().from(contentSuggestions).where(eq(contentSuggestions.id, note!.id)),
  ).toHaveLength(1);
});

it.each([
  "?fixesOnly=1",
  "?fixesOnly=0",
  "?fixesOnly=true",
  "?fixesOnly=",
  "?fixesOnly=1&fixesOnly=1",
  "?configuration=a&configuration=b",
  "?configuration=",
  "?after=",
  "?after=a",
  "?after=a&configuration=b&after=c",
  "?extra=1",
])("refuses malformed all-language query %s", async (query) => {
  await refused(await send(mount(), "GET", `${LIST}${query}`), 400, "content.translation_invalid");
});

it("uses the staff origin for a remote suggestion run and refuses another origin", async () => {
  await bread();
  const staff = createStaffApp(mount(), async () => "https://staff.example.test");
  const cookie = await outsideCookie(suite.db, managerId);
  const sendRemote = (origin: string) =>
    send(staff, "POST", "https://staff.example.test" + JOBS, { cookie, origin, body: "{}" });
  expect((await sendRemote("https://attacker.test")).status).toBe(403);
  expect((await sendRemote("https://staff.example.test")).status).toBe(200);
  expect(await inTx((tx) => readActiveSuggestionJob(tx))).toMatchObject({ state: "submitting" });
});

it("refuses 21 content languages locally without waking the runner", async () => {
  await inTx((tx) =>
    writeContentLanguages(tx, {
      defaultLanguage: "en",
      languages: [
        "en",
        ...contentLanguageChoices("en")
          .map(({ code }) => code)
          .filter((code) => code !== "en"),
      ].slice(0, 21),
    }),
  );
  const response = await send(mount(), "POST", JOBS, { body: "{}" });
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({
    error: { code: "content.suggestion_languages_limit", params: { limit: 20 } },
  });
  expect(wake).not.toHaveBeenCalled();
});

it("requires paid translation on the main box for one draft", async () => {
  for (const [options, code] of [
    [{ connection: { translationService: async () => "off" as const } }, "cloud.not_configured"],
    [{ isPrimary: () => false }, "cloud.not_primary"],
  ] as const) {
    await refused(await send(mount(options), "POST", ITEM, { body: draft }), 409, code);
  }
  expect(wake).not.toHaveBeenCalled();
});

it("keeps an outside draft request open through polling and refuses a competing bulk start", async () => {
  const f = await connected();
  try {
    await bread();
    const http = new Hono();
    const runner = mountContentSuggestionsApi(
      http,
      { db: suite.db, connection: f.client, context, isPrimary: () => true, wake },
      () => {},
    )!;
    const origin = "https://staff.example.test";
    const staff = createStaffApp(http, async () => origin);
    const cookie = await outsideCookie(suite.db, managerId);
    const reply = send(staff, "POST", origin + ITEM, { cookie, origin, body: draft });
    await vi.waitFor(() => expect(wake).toHaveBeenCalledOnce());
    await runner.step();
    await refused(
      await send(http, "POST", JOBS, { body: "{}" }),
      409,
      "content.suggestion_job_running",
    );
    await runToIdle(runner);
    expect(await (await reply).json()).toEqual({
      names: { en: "EN STAFF Soup" },
      placeholder: false,
    });
    expect(await jobRows()).toEqual([]);
  } finally {
    await f.close();
  }
});

it("ends a cancelled item request without an internal error", async () => {
  const f = await connected();
  try {
    await bread();
    const http = new Hono();
    const log = vi.fn();
    mountContentSuggestionsApi(
      http,
      { db: suite.db, connection: f.client, context, isPrimary: () => true, wake },
      log,
    );
    const client = new AbortController();
    const reply = http.request(ITEM, {
      method: "POST",
      headers: { cookie: managerCookie, origin: ORIGIN, "content-type": "application/json" },
      body: draft,
      signal: client.signal,
    });
    await vi.waitFor(() => expect(wake).toHaveBeenCalledOnce());
    client.abort();
    expect((await reply).status).toBe(204);
    expect(log).not.toHaveBeenCalledWith("error", "menu.failed", expect.anything());
  } finally {
    await f.close();
  }
});
