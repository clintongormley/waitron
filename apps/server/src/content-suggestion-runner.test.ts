import { storedMenuParts } from "@waitron/menu/test/menu-parts.js";
import { suggestionsJob } from "./content-suggestion-runner.js";
import { runTestJob } from "./testing/run-job.js";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { expect, it, vi } from "vitest";
import {
  CORE_MIGRATIONS,
  adjustmentReasons,
  kitchenCourses,
  mediaImages,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedTaxpayer, seedVenueSettings } from "@waitron/db/testing/seed.js";
import { uploadImage } from "@waitron/media";
import { samplePreparedImage } from "@waitron/media/testing/sample-image.js";
import {
  contentSuggestionJobs,
  contentSuggestions,
  createMenu,
  createProduct,
  readActiveSuggestionJob,
  readSuggestionRun,
  startSuggestionRun,
  writeContentLanguages,
  type TranslationContext,
} from "@waitron/menu";
import { codeOf } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import { translationCloudFixture, type FakeJobBody } from "../test/translation-cloud-fixture.js";
import { contentSuggestionsAlertSource } from "./alert-sources.js";
import { translationContextFor } from "./menu-api-deps.js";
import { ALL_MODULES } from "./modules.js";
import { createCloudConnection } from "./cloud-client.js";
import { refusalOf, type CollectedPage } from "./cloud-translation.js";
import {
  createContentSuggestionRunner,
  JOB_LIFETIME_MS,
  type ContentSuggestionRunnerDeps,
  type RunnerStep,
} from "./content-suggestion-runner.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
const context: TranslationContext = { fallbackLanguage: "es-ES", required: [] };
const inTx = <T>(fn: (tx: Transaction) => Promise<T>) => withTransaction(suite.db, fn);
type Fake = Awaited<ReturnType<typeof translationCloudFixture>>;

const SUBMIT = "translation-submit";
const STATUS = "translation-status";
const COLLECT = "translation-collect";
const RELEASE = "translation-release";
const ABANDON = "translation-abandon";

/** A connected fake Cloud whose last configuration reply carried the translation service. */
async function connected(options?: Parameters<typeof translationCloudFixture>[0]): Promise<Fake> {
  const f = await translationCloudFixture(options);
  await f.client.refresh(); // renew: no lease yet
  await f.client.refresh(); // configuration, four services
  expect(await f.client.translationService()).toBe("on");
  return f;
}

/** A venue in Spanish and English with one complete menu and a product per staff name, each missing English. */
async function venue(staffNames: readonly string[]): Promise<string[]> {
  await seedTaxpayer(suite.db);
  await seedVenueSettings(suite.db);
  return inTx(async (tx) => {
    await writeContentLanguages(tx, { defaultLanguage: "es", languages: ["es", "en"] });
    const ids: string[] = [];
    for (const name of staffNames) {
      const product = await createProduct(tx, {
        categoryId: null,
        unitId: null,
        name,
        kitchenName: name.replace("STAFF", "KITCHEN"),
        customerName: { es: name.replace("STAFF", "CLIENT-es") },
        unitPrice: "3.00",
      });
      ids.push(product.id);
    }
    return ids;
  });
}

function deps(
  f: Fake,
  overrides: Partial<ContentSuggestionRunnerDeps> = {},
): ContentSuggestionRunnerDeps {
  return { db: suite.db, connection: f.client, context, isPrimary: () => true, ...overrides };
}

/** A runner whose clock reads `ms` later than the real one. */
function later(f: Fake, ms: number) {
  return createContentSuggestionRunner(deps(f, { now: () => new Date(Date.now() + ms) }));
}

async function runToIdle(
  runner: ReturnType<typeof createContentSuggestionRunner>,
  limit = 20,
): Promise<RunnerStep[]> {
  const steps: RunnerStep[] = [];
  for (let i = 0; i < limit; i++) {
    const next = await runner.step();
    steps.push(next);
    if (next === "idle") return steps;
  }
  throw new Error(`still busy after ${limit} steps: ${steps.join(", ")}`);
}

const actions = (f: Fake) => f.calls.map((call) => call.action);
const runView = () => inTx((tx) => readSuggestionRun(tx));
const suggestions = () =>
  inTx((tx) =>
    tx
      .select({
        itemId: contentSuggestions.itemId,
        language: contentSuggestions.language,
        text: contentSuggestions.text,
      })
      .from(contentSuggestions)
      .orderBy(contentSuggestions.text),
  );

/** A job body the fake accepts, for a job this box did not record. */
const OTHER_BODY = JSON.stringify({
  version: 1,
  country: "ES",
  languages: { default: "es", enabled: ["es", "en"] },
  items: [
    {
      ref: "product:other",
      kind: "product",
      family: "product:other",
      category: null,
      staffName: "STAFF Other",
      existing: {},
      missing: ["en"],
    },
  ],
  houseStyle: [],
} satisfies FakeJobBody);

it("runs a job from submit to release and stores its suggestions", async () => {
  const f = await connected();
  try {
    const [bread, wine] = await venue(["STAFF Bread", "STAFF Wine"]);
    await inTx((tx) => startSuggestionRun(tx, context));

    expect(await runToIdle(createContentSuggestionRunner(deps(f)))).toEqual([
      "again",
      "wait",
      "again",
      "again",
      "idle",
    ]);
    expect(actions(f)).toEqual([SUBMIT, STATUS, STATUS, COLLECT, RELEASE]);
    expect(await suggestions()).toEqual([
      { itemId: bread, language: "en", text: "EN STAFF Bread" },
      { itemId: wine, language: "en", text: "EN STAFF Wine" },
    ]);
    expect(await runView()).toMatchObject({
      state: "done",
      total: 2,
      done: 2,
      failed: 0,
      progress: 2,
      waiting: 2,
      code: null,
    });
    expect(await inTx((tx) => readActiveSuggestionJob(tx))).toBeUndefined();
  } finally {
    await f.close();
  }
});

it("a lost submit reply is retried after a restart as the same job", async () => {
  const f = await connected();
  try {
    const [bread] = await venue(["STAFF Bread"]);
    await inTx((tx) => startSuggestionRun(tx, context));
    const job = (await inTx((tx) => readActiveSuggestionJob(tx)))!;
    f.loseNext(SUBMIT);
    await expect(createContentSuggestionRunner(deps(f)).step()).rejects.toMatchObject({
      code: "cloud.unavailable",
    });

    const restarted = createContentSuggestionRunner(
      deps(f, { connection: createCloudConnection(f.options) }),
    );
    expect(await runToIdle(restarted)).toEqual(["again", "wait", "again", "again", "idle"]);
    expect(f.jobs.size).toBe(1);
    expect(f.submissions.map((s) => s.operationId)).toEqual([job.id, job.id]);
    expect(f.submissions[1]!.body).toBe(f.submissions[0]!.body);
    expect(await suggestions()).toEqual([
      { itemId: bread, language: "en", text: "EN STAFF Bread" },
    ]);
  } finally {
    await f.close();
  }
});

it("a restarted box resumes polling the job it already submitted", async () => {
  const f = await connected();
  try {
    const [bread] = await venue(["STAFF Bread"]);
    await inTx((tx) => startSuggestionRun(tx, context));
    const first = createContentSuggestionRunner(deps(f));
    expect(await first.step()).toBe("again");
    expect(await first.step()).toBe("wait");

    const restarted = createContentSuggestionRunner(
      deps(f, { connection: createCloudConnection(f.options) }),
    );
    expect(await runToIdle(restarted)).toEqual(["again", "again", "idle"]);
    expect(actions(f)).toEqual([SUBMIT, STATUS, STATUS, COLLECT, RELEASE]);
    expect(f.jobs.size).toBe(1);
    expect(await suggestions()).toEqual([
      { itemId: bread, language: "en", text: "EN STAFF Bread" },
    ]);
  } finally {
    await f.close();
  }
});

const cursors = (f: Fake) => f.calls.filter((c) => c.action === COLLECT).map((c) => c.cursor);
const job = () => inTx(async (tx) => (await tx.select().from(contentSuggestionJobs))[0]!);

/** Runner deps whose collect goes through `on`, which decides whether and how the fake is called. */
function lossy(
  f: Fake,
  on: (cursor: number, call: () => Promise<CollectedPage>) => Promise<CollectedPage>,
): ContentSuggestionRunnerDeps {
  return deps(f, {
    connection: {
      ...f.client,
      translation: {
        ...f.client.translation,
        collect: (id, cursor, signal) =>
          on(cursor, () => f.client.translation.collect(id, cursor, signal)),
      },
    },
  });
}

const THREE = ["STAFF Bread", "STAFF Oil", "STAFF Wine"];

it("collects every page, then stores the job as done, then releases it", async () => {
  const f = await connected();
  try {
    await venue(THREE);
    f.pageItems(1);
    await inTx((tx) => startSuggestionRun(tx, context));

    await runToIdle(createContentSuggestionRunner(deps(f)));
    expect(actions(f)).toEqual([SUBMIT, STATUS, STATUS, COLLECT, COLLECT, COLLECT, RELEASE]);
    expect(cursors(f)).toEqual([0, 1, 2]);
    expect(await suggestions()).toHaveLength(3);
    expect(await runView()).toMatchObject({ state: "done", done: 3 });
  } finally {
    await f.close();
  }
});

it("never sends release before the last page is stored", async () => {
  const f = await connected();
  try {
    await venue(THREE);
    f.pageItems(1);
    await inTx((tx) => startSuggestionRun(tx, context));
    const runner = createContentSuggestionRunner(
      lossy(f, (cursor, call) =>
        cursor === 2 ? Promise.reject(new AppError("cloud.unavailable", {})) : call(),
      ),
    );

    expect(await runner.step()).toBe("again");
    expect(await runner.step()).toBe("wait");
    await expect(runner.step()).rejects.toMatchObject({ code: "cloud.unavailable" });
    expect(actions(f)).not.toContain(RELEASE);
    expect(await job()).toMatchObject({ state: "running", collectCursor: 2 });
    expect(await runView()).toMatchObject({ state: "running" });
  } finally {
    await f.close();
  }
});

it("a lost page reply is fetched again at the same position, and nothing is counted twice", async () => {
  const f = await connected();
  try {
    await venue(THREE);
    f.pageItems(1);
    await inTx((tx) => startSuggestionRun(tx, context));
    let lost = false;
    const runner = createContentSuggestionRunner(
      lossy(f, async (cursor, call) => {
        const page = await call();
        if (cursor === 1 && !lost) {
          lost = true;
          throw new AppError("cloud.unavailable", {});
        }
        return page;
      }),
    );

    expect(await runner.step()).toBe("again");
    expect(await runner.step()).toBe("wait");
    await expect(runner.step()).rejects.toMatchObject({ code: "cloud.unavailable" });
    await runToIdle(runner);
    expect(cursors(f)).toEqual([0, 1, 1, 2]);
    expect(await job()).toMatchObject({ dropped: 0, done: 3 });
  } finally {
    await f.close();
  }
});

it("a restarted box resumes from the saved position", async () => {
  const f = await connected();
  try {
    await venue(THREE);
    f.pageItems(1);
    await inTx((tx) => startSuggestionRun(tx, context));
    const first = createContentSuggestionRunner(
      lossy(f, (cursor, call) =>
        cursor === 1 ? Promise.reject(new TypeError("fetch failed")) : call(),
      ),
    );
    expect(await first.step()).toBe("again");
    expect(await first.step()).toBe("wait");
    await expect(first.step()).rejects.toBeInstanceOf(TypeError);
    const before = cursors(f).length;

    const restarted = createContentSuggestionRunner(
      deps(f, { connection: createCloudConnection(f.options) }),
    );
    await runToIdle(restarted);
    expect(cursors(f).slice(before)[0]).toBe(1);
    expect(await suggestions()).toHaveLength(3);
    expect(actions(f).filter((a) => a === RELEASE)).toHaveLength(1);
  } finally {
    await f.close();
  }
});

it("a refused page (429) resumes at the saved position after back-off", async () => {
  const f = await connected();
  try {
    await venue(THREE);
    f.pageItems(1);
    await inTx((tx) => startSuggestionRun(tx, context));
    let refused = false;
    const runner = createContentSuggestionRunner(
      lossy(f, (cursor, call) => {
        if (cursor === 1 && !refused) {
          refused = true;
          return Promise.reject(refusalOf(429, { error: "rate_limited" }));
        }
        return call();
      }),
    );
    expect(await runner.step()).toBe("again");
    expect(await runner.step()).toBe("wait");
    await expect(runner.step()).rejects.toMatchObject({ code: "cloud.unavailable" });
    const before = cursors(f).length;

    await runner.step();
    expect(cursors(f).slice(before)[0]).toBe(1);
    await runToIdle(runner);
    expect(actions(f).filter((a) => a === RELEASE)).toHaveLength(1);
    expect(actions(f).indexOf(RELEASE)).toBeGreaterThan(actions(f).lastIndexOf(COLLECT));
  } finally {
    await f.close();
  }
});

it("the status reply's limit reason reaches the last page of a multi-page walk", async () => {
  const f = await connected();
  try {
    await venue(THREE);
    f.pageItems(1);
    f.capStop(true);
    await inTx((tx) => startSuggestionRun(tx, context));

    await runToIdle(createContentSuggestionRunner(deps(f)));
    expect(cursors(f)).toEqual([0, 1, 2]);
    expect(await job()).toMatchObject({ state: "partly_done", failure: "limit" });
    expect(await runView()).toMatchObject({
      state: "partly_done",
      code: "content.suggestion_limit_reached",
      fits: 0,
    });
  } finally {
    await f.close();
  }
});

/**
 * Stores page 0 of three, then stops the step on a failed collect at cursor 1. `beforeResume` runs
 * once, just before the next collect at cursor 1 reaches the fake.
 */
async function stopBetweenPages(f: Fake, beforeResume?: () => void) {
  await venue(THREE);
  f.pageItems(1);
  await inTx((tx) => startSuggestionRun(tx, context));
  let failedOnce = false;
  let resumed = false;
  const runner = createContentSuggestionRunner(
    lossy(f, (cursor, call) => {
      if (cursor === 1 && !failedOnce) {
        failedOnce = true;
        return Promise.reject(new AppError("cloud.unavailable", {}));
      }
      if (cursor === 1 && beforeResume && !resumed) {
        resumed = true;
        beforeResume();
      }
      return call();
    }),
  );
  expect(await runner.step()).toBe("again");
  expect(await runner.step()).toBe("wait");
  await expect(runner.step()).rejects.toMatchObject({ code: "cloud.unavailable" });
  expect(await job()).toMatchObject({ state: "running", collectCursor: 1 });
  return runner;
}

const notices = () =>
  inTx((tx) =>
    contentSuggestionsAlertSource(context).read({
      tx,
      now: new Date(),
      held: new Set(["menu.manage"]),
    }),
  );

const endedByCloud: [string, (f: Fake, jobId: string) => void, string][] = [
  [
    "expired, so collect answers 410",
    (f, jobId) => {
      f.expire(jobId);
      f.statusOverride({ state: "done" });
    },
    COLLECT,
  ],
  ["deleted, so Cloud answers 404", (f, jobId) => void f.jobs.delete(jobId), STATUS],
];
it.each(endedByCloud)(
  "a walk Cloud ends between pages (%s) keeps the stored page, sends no release and says what could not be done",
  async (_name, arrange, refusedAt) => {
    const f = await connected();
    try {
      const runner = await stopBetweenPages(f);
      arrange(f, [...f.jobs.values()][0]!.jobId);

      await runToIdle(runner);
      expect(actions(f)).not.toContain(RELEASE);
      expect(actions(f).at(-1)).toBe(refusedAt);
      if (refusedAt === COLLECT) expect(cursors(f)).toEqual([0, 1]);
      const read = await notices();
      expect(read).toHaveLength(1);
      expect(read[0]).toMatchObject({
        code: "content.suggestions_ready_partly",
        params: { count: 1, failed: 2 },
      });
      expect(await runView()).toMatchObject({
        state: "expired",
        code: "content.suggestion_expired",
        waiting: 1,
        failed: 2,
      });
    } finally {
      await f.close();
    }
  },
);

it("a job Cloud deletes during a walk is refused at the next collect between pages (404) and ends like an expired one", async () => {
  const f = await connected();
  try {
    let deleted = false;
    const runner = await stopBetweenPages(f, () => {
      deleted = f.jobs.delete([...f.jobs.keys()][0]!);
    });

    await runToIdle(runner);
    expect(deleted).toBe(true);
    expect(actions(f).slice(-2)).toEqual([STATUS, COLLECT]);
    // The fake records a collect's cursor only for a job it finds, so the refused one shows none.
    expect(cursors(f)).toEqual([0, undefined]);
    expect(actions(f)).not.toContain(RELEASE);
    const read = await notices();
    expect(read).toHaveLength(1);
    expect(read[0]).toMatchObject({
      code: "content.suggestions_ready_partly",
      params: { count: 1, failed: 2 },
    });
    expect(await runView()).toMatchObject({
      state: "expired",
      code: "content.suggestion_expired",
      waiting: 1,
      failed: 2,
    });
  } finally {
    await f.close();
  }
});

it("abandons the job when Cloud refuses a collection cursor as invalid", async () => {
  const f = await connected();
  try {
    await venue(THREE);
    await inTx((tx) => startSuggestionRun(tx, context));
    const runner = createContentSuggestionRunner(deps(f));
    expect(await runner.step()).toBe("again");
    await inTx((tx) => tx.update(contentSuggestionJobs).set({ collectCursor: 99 }));

    await runToIdle(runner);
    expect(actions(f).slice(-3)).toEqual([STATUS, COLLECT, ABANDON]);
    expect(f.calls.at(-1)?.operationId).toBe(f.submissions[0]?.operationId);
    expect([...f.jobs.values()][0]?.state).toBe("expired");
    expect(cursors(f)).toEqual([99]);
    expect(await runView()).toMatchObject({ state: "failed", code: "cloud.request_invalid" });
  } finally {
    await f.close();
  }
});

it("a walk the box ends itself between pages keeps the stored page and abandons the Cloud job", async () => {
  const f = await connected();
  try {
    const runner = await stopBetweenPages(f);
    f.service("unconfigured");
    await f.client.refresh();
    const before = f.calls.length;

    await runToIdle(runner);
    expect(actions(f).slice(before)).toEqual([ABANDON]);
    expect(await suggestions()).toHaveLength(1);
    expect(await runView()).toMatchObject({
      state: "failed",
      code: "cloud.not_configured",
      waiting: 1,
      failed: 2,
    });
    const read = await notices();
    expect(read).toHaveLength(1);
    expect(read[0]).toMatchObject({
      code: "content.suggestions_ready_partly",
      params: { failed: 2 },
    });
  } finally {
    await f.close();
  }
});

it.each([0, JOB_LIFETIME_MS])(
  "abandons an incomplete last page at job age %i, keeping the pages it stored",
  async (age) => {
    const f = await connected();
    try {
      const runner = await stopBetweenPages(f);
      f.collectReply((page) => ({ ...page, nextCursor: null }));

      expect(await runner.step()).toBe("again");
      expect(await job()).toMatchObject({ state: "failed", failure: "rejected", released: false });
      expect(await later(f, age).step()).toBe("again");
      expect(f.calls.at(-1)).toMatchObject({
        action: ABANDON,
        operationId: f.submissions[0]!.operationId,
      });
      expect(await runner.step()).toBe("idle");
      expect(await runView()).toMatchObject({ state: "failed", waiting: 2, failed: 1 });
    } finally {
      await f.close();
    }
  },
);

it("refuses a page over 16 MiB, stores nothing of it, and resumes at the same position", async () => {
  const f = await connected();
  try {
    await venue(THREE);
    f.pageItems(1);
    let padded = false;
    f.collectReply((page, cursor) => {
      if (cursor !== 1 || padded) return page;
      padded = true;
      const body = JSON.stringify(page);
      return body + " ".repeat(16_777_217 - Buffer.byteLength(body));
    });
    await inTx((tx) => startSuggestionRun(tx, context));
    const runner = createContentSuggestionRunner(deps(f));
    expect(await runner.step()).toBe("again");
    expect(await runner.step()).toBe("wait");
    await expect(runner.step()).rejects.toMatchObject({ code: "cloud.unavailable" });
    expect(f.calls.filter((c) => c.action === COLLECT).at(-1)!.replyBytes).toBe(16_777_217);
    expect(await job()).toMatchObject({ state: "running", collectCursor: 1 });
    expect(await suggestions()).toHaveLength(1);

    await runToIdle(runner);
    expect(cursors(f)).toEqual([0, 1, 1, 2]);
    expect(await suggestions()).toHaveLength(3);
    expect(actions(f).filter((a) => a === RELEASE)).toHaveLength(1);
    expect(actions(f).at(-1)).toBe(RELEASE);
  } finally {
    await f.close();
  }
});

it("walks a result over 16 MiB in pages within 16 MiB", async () => {
  const f = await connected();
  try {
    await venue(Array.from({ length: 300 }, (_, i) => `STAFF Dish ${String(i).padStart(3, "0")}`));
    f.translator((item) => ({
      names: { en: `EN ${item.staffName}` },
      placeholder: false,
      corrections: Array.from({ length: 10 }, () => ({
        field: "internal",
        wrong: "\u0001".repeat(500),
        right: "\u0002".repeat(500),
      })),
    }));
    await inTx((tx) => startSuggestionRun(tx, context));

    await runToIdle(createContentSuggestionRunner(deps(f)));
    const collects = f.calls.filter((c) => c.action === COLLECT);
    expect(collects.length).toBeGreaterThanOrEqual(2);
    for (const c of collects) expect(c.replyBytes).toBeLessThanOrEqual(16_777_216);
    expect((await suggestions()).filter((s) => s.language === "en")).toHaveLength(300);
    expect(actions(f).slice(actions(f).indexOf(COLLECT))).toEqual([
      ...collects.map(() => COLLECT),
      RELEASE,
    ]);
    expect(new Set(cursors(f)).size).toBe(collects.length);
  } finally {
    await f.close();
  }
}, 120_000);

const partly: [string, (f: Fake, refs: string[]) => void, string | null, number | null][] = [
  ["some items failed", (f, refs) => f.failRefs([refs[0]!]), null, null],
  ["the spending cap stopped it", (f) => f.capStop(true), "content.suggestion_limit_reached", 0],
];
it.each(partly)(
  "a job Cloud left partly done because %s keeps what was done",
  async (_name, arrange, code, fits) => {
    const f = await connected();
    try {
      const ids = await venue(["STAFF Bread", "STAFF Wine"]);
      arrange(f, ids.map((id) => `product:${id}`).sort());
      await inTx((tx) => startSuggestionRun(tx, context));

      await runToIdle(createContentSuggestionRunner(deps(f)));
      expect(actions(f)).toEqual([SUBMIT, STATUS, STATUS, COLLECT, RELEASE]);
      expect(await runView()).toMatchObject({
        state: "partly_done",
        code,
        fits,
        total: 2,
        done: 1,
        failed: 1,
        progress: 2,
        waiting: 1,
      });
      expect(await suggestions()).toHaveLength(1);
    } finally {
      await f.close();
    }
  },
);

it("keeps product and set-menu suggestions when Cloud reports every course failed", async () => {
  const f = await connected();
  try {
    const [product] = await venue(["STAFF Bread"]);
    const root = await inTx(async (tx) => {
      await tx.insert(kitchenCourses).values({
        id: "first",
        name: "STAFF First course",
        customerNames: { es: "First course in Spanish" },
      });
      const menu = await createMenu(tx, {
        name: "Lunch special",
        kind: "set_menu",
        setPrice: "12.00",
        names: { es: "Set lunch in Spanish" },
      });
      const [row] = await storedMenuParts(tx, menu.id);
      return row!.rootSectionId;
    });
    f.failRefs(["course:first"]);
    await inTx((tx) => startSuggestionRun(tx, context));

    await runToIdle(createContentSuggestionRunner(deps(f)));

    expect(await runView()).toMatchObject({ state: "partly_done", done: 2, failed: 1, waiting: 2 });
    const stored = await suite.db
      .select({ kind: contentSuggestions.kind, itemId: contentSuggestions.itemId })
      .from(contentSuggestions)
      .orderBy(contentSuggestions.kind);
    expect(stored).toEqual([
      { kind: "product", itemId: product },
      { kind: "set_menu", itemId: root },
    ]);
  } finally {
    await f.close();
  }
});

it("sends named images and reasons and keeps other suggestions when Cloud fails the reason", async () => {
  const f = await connected({ acceptsWiderTranslationKinds: true });
  try {
    const [product] = await venue(["STAFF Bread"]);
    const named = await samplePreparedImage({ width: 19 });
    const unnamed = await samplePreparedImage({ width: 20 });
    const { image } = await inTx(async (tx) => {
      await tx.insert(adjustmentReasons).values({
        id: "wrong-order",
        name: "Wrong order",
        names: { es: "Wrong order" },
        kind: "void",
        actions: ["cancel"],
        position: 0,
      });
      const { image: photo } = await uploadImage(tx, {
        image: unnamed,
        originalFilename: "do-not-send.png",
        names: { es: "Placeholder" },
      });
      await tx.update(mediaImages).set({ names: {} }).where(eq(mediaImages.id, photo.id));
      return uploadImage(tx, { image: named, names: { es: "Dessert" } });
    });
    f.failRefs(["adjustment_reason:wrong-order"]);
    const context = translationContextFor({ venueLocale: "es-ES", modules: ALL_MODULES });
    await inTx((tx) => startSuggestionRun(tx, context));
    await runToIdle(createContentSuggestionRunner(deps(f, { context })));

    const { version, items } = JSON.parse(f.submissions[0]!.body) as FakeJobBody;
    expect(version).toBe(1);
    expect(items).toMatchObject([
      { ref: `product:${product}` },
      { kind: "image", ref: `image:${image.id}`, staffName: "Dessert", missing: ["en"] },
      {
        kind: "adjustment_reason",
        ref: "adjustment_reason:wrong-order",
        staffName: "Wrong order",
        missing: ["en"],
      },
    ]);
    expect(await runView()).toMatchObject({ state: "partly_done", failed: 1 });
    const stored = await suite.db
      .select({ kind: contentSuggestions.kind, itemId: contentSuggestions.itemId })
      .from(contentSuggestions)
      .orderBy(contentSuggestions.kind);
    expect(stored).toEqual([
      { kind: "image", itemId: image.id },
      { kind: "product", itemId: product },
    ]);
    await inTx(async (tx) => {
      await tx
        .update(mediaImages)
        .set({ names: { es: "Cake" } })
        .where(eq(mediaImages.id, image.id));
      await startSuggestionRun(tx, context);
    });
    await runToIdle(createContentSuggestionRunner(deps(f, { context })));
    expect((JSON.parse(f.submissions[1]!.body) as FakeJobBody).items).toContainEqual(
      expect.objectContaining({ ref: `image:${image.id}`, staffName: "Cake", missing: ["en"] }),
    );
  } finally {
    await f.close();
  }
});

const failed: [string, (f: Fake) => void, string][] = [
  ["the provider was down", (f) => f.providerDown(true), "content.suggestion_service_unavailable"],
  ["consent was withdrawn", (f) => f.consentWithdrawn(true), "content.suggestion_consent_required"],
];
it.each(failed)(
  "a job Cloud failed because %s shows why and is released so Cloud deletes it",
  async (_name, arrange, code) => {
    const f = await connected();
    try {
      await venue(["STAFF Bread", "STAFF Wine"]);
      arrange(f);
      await inTx((tx) => startSuggestionRun(tx, context));

      expect(await runToIdle(createContentSuggestionRunner(deps(f)))).toEqual([
        "again",
        "wait",
        "again",
        "again",
        "idle",
      ]);
      expect(actions(f)).toEqual([SUBMIT, STATUS, STATUS, RELEASE]);
      expect([...f.jobs.values()].map((job) => job.state)).toEqual(["collected"]);
      expect(await runView()).toMatchObject({ state: "failed", code });
      expect(await suggestions()).toEqual([]);
    } finally {
      await f.close();
    }
  },
);

const gone: [string, (f: Fake, jobId: string) => void][] = [
  ["has expired it", (f, jobId) => f.expire(jobId)],
  ["reports it collected", (f) => f.statusOverride({ state: "collected" })],
];
it.each(gone)("a running job Cloud %s ends expired without a collect", async (_name, arrange) => {
  const f = await connected();
  try {
    await venue(["STAFF Bread"]);
    await inTx((tx) => startSuggestionRun(tx, context));
    const runner = createContentSuggestionRunner(deps(f));
    expect(await runner.step()).toBe("again");
    arrange(f, [...f.jobs.values()][0]!.jobId);

    expect(await runToIdle(runner)).toEqual(["again", "idle"]);
    expect(actions(f)).toEqual([SUBMIT, STATUS]);
    expect(await runView()).toMatchObject({ state: "expired", code: "content.suggestion_expired" });
  } finally {
    await f.close();
  }
});

it("a collect refused as expired ends the job expired", async () => {
  const f = await connected();
  try {
    await venue(["STAFF Bread"]);
    await inTx((tx) => startSuggestionRun(tx, context));
    const runner = createContentSuggestionRunner(deps(f));
    expect(await runner.step()).toBe("again");
    f.expire([...f.jobs.values()][0]!.jobId);
    f.statusOverride({ state: "done" });

    expect(await runToIdle(runner)).toEqual(["again", "idle"]);
    expect(actions(f)).toEqual([SUBMIT, STATUS, COLLECT]);
    expect(await runView()).toMatchObject({ state: "expired", code: "content.suggestion_expired" });
  } finally {
    await f.close();
  }
});

it("a release refused as expired is recorded as released, and the suggestions stay", async () => {
  const f = await connected();
  try {
    await venue(["STAFF Bread"]);
    await inTx((tx) => startSuggestionRun(tx, context));
    const runner = createContentSuggestionRunner(deps(f));
    expect(await runner.step()).toBe("again");
    expect(await runner.step()).toBe("wait");
    expect(await runner.step()).toBe("again");
    f.expire([...f.jobs.values()][0]!.jobId);

    expect(await runToIdle(runner)).toEqual(["again", "idle"]);
    expect(actions(f).at(-1)).toBe(RELEASE);
    expect(await inTx((tx) => readActiveSuggestionJob(tx))).toBeUndefined();
    expect(await runView()).toMatchObject({ state: "done", waiting: 1 });
  } finally {
    await f.close();
  }
});

const refusals: [string, (f: Fake) => Promise<unknown> | void, string, number | null][] = [
  ["consent is missing", (f) => f.consent(false), "content.suggestion_consent_required", null],
  ["the spending cap", (f) => f.cap(1), "content.suggestion_limit_reached", 1],
  [
    "another job is running in Cloud",
    (f) => {
      f.hold(true);
      return f.client.translation.submit(randomUUID(), OTHER_BODY);
    },
    "content.suggestion_job_running",
    null,
  ],
];
it.each(refusals)(
  "a submit refused because of %s is recorded as refused and does not block the next run",
  async (_name, arrange, code, fits) => {
    const f = await connected();
    try {
      await venue(["STAFF Bread", "STAFF Wine"]);
      await arrange(f);
      await inTx((tx) => startSuggestionRun(tx, context));
      const before = f.calls.length;

      expect(await runToIdle(createContentSuggestionRunner(deps(f)))).toEqual(["again", "idle"]);
      expect(actions(f).slice(before)).toEqual([SUBMIT]);
      expect(await runView()).toMatchObject({ state: "refused", code, fits });
      await expect(inTx((tx) => startSuggestionRun(tx, context))).resolves.toMatchObject({
        state: "sending",
      });
    } finally {
      await f.close();
    }
  },
);

it("a body Cloud will never accept ends the job as rejected", async () => {
  const f = await connected();
  try {
    await venue(["STAFF Bread"]);
    await inTx((tx) => startSuggestionRun(tx, context));
    const other = JSON.parse(OTHER_BODY) as FakeJobBody;
    await inTx((tx) =>
      tx.update(contentSuggestionJobs).set({
        body: JSON.stringify({ ...other, items: [{ ...other.items[0]!, kind: "telepathy" }] }),
      }),
    );

    expect(await runToIdle(createContentSuggestionRunner(deps(f)))).toEqual(["again", "idle"]);
    expect(actions(f)).toEqual([SUBMIT]);
    expect(await runView()).toMatchObject({ state: "failed", code: "cloud.request_invalid" });
  } finally {
    await f.close();
  }
});

it("an invalid status request abandons by submit ID before closing as rejected", async () => {
  const f = await connected();
  try {
    await venue(["STAFF Bread"]);
    await inTx((tx) => startSuggestionRun(tx, context));
    const operationId = (await job()).id;
    await inTx((tx) =>
      tx.update(contentSuggestionJobs).set({ state: "running", cloudJobId: "not-a-job-id" }),
    );

    expect(await runToIdle(createContentSuggestionRunner(deps(f)))).toEqual(["again", "idle"]);
    expect(actions(f)).toEqual([STATUS, ABANDON]);
    expect(f.calls.at(-1)?.operationId).toBe(operationId);
    expect(await runView()).toMatchObject({ state: "failed", code: "cloud.request_invalid" });
  } finally {
    await f.close();
  }
});

it("a release Cloud cannot answer is rethrown and tried again on the next step", async () => {
  const f = await connected();
  try {
    await venue(["STAFF Bread"]);
    await inTx((tx) => startSuggestionRun(tx, context));
    const runner = createContentSuggestionRunner(deps(f));
    expect(await runner.step()).toBe("again");
    expect(await runner.step()).toBe("wait");
    expect(await runner.step()).toBe("again");
    f.offline();
    await expect(runner.step()).rejects.toMatchObject({ code: "cloud.unavailable" });
    expect(await inTx((tx) => readActiveSuggestionJob(tx))).toMatchObject({ released: false });

    f.online();
    expect(await runToIdle(runner)).toEqual(["again", "idle"]);
    expect(actions(f).at(-1)).toBe(RELEASE);
    expect(await inTx((tx) => readActiveSuggestionJob(tx))).toBeUndefined();
  } finally {
    await f.close();
  }
});

it("an error that is not a Cloud refusal is rethrown and the job kept", async () => {
  const f = await connected();
  try {
    await venue(["STAFF Bread"]);
    await inTx((tx) => startSuggestionRun(tx, context));
    const failure = new TypeError("not a refusal");
    const connection = {
      translationService: () => f.client.translationService(),
      translation: {
        ...f.client.translation,
        submit: () => Promise.reject(failure),
      },
    };

    await expect(createContentSuggestionRunner(deps(f, { connection })).step()).rejects.toBe(
      failure,
    );
    expect(await runView()).toMatchObject({ state: "sending" });
  } finally {
    await f.close();
  }
});

const broken: [string, { state?: "running"; body: null }][] = [
  ["a submitting job with no body", { body: null }],
  ["a running job with no Cloud job", { state: "running", body: null }],
];
it.each(broken)("%s ends rejected without a call", async (_name, patch) => {
  const f = await connected();
  try {
    await venue(["STAFF Bread"]);
    await inTx((tx) => startSuggestionRun(tx, context));
    await inTx((tx) => tx.update(contentSuggestionJobs).set(patch));

    expect(await runToIdle(createContentSuggestionRunner(deps(f)))).toEqual(["again", "idle"]);
    expect(f.calls).toEqual([]);
    expect(await runView()).toMatchObject({ state: "failed", code: "cloud.request_invalid" });
  } finally {
    await f.close();
  }
});

it("abandons a lost submit by its original ID when translation goes off, so the next run can reach Cloud", async () => {
  const f = await connected();
  try {
    await venue(["STAFF Bread"]);
    await inTx((tx) => startSuggestionRun(tx, context));
    f.loseNext(SUBMIT);
    await expect(createContentSuggestionRunner(deps(f)).step()).rejects.toMatchObject({
      code: "cloud.unavailable",
    });
    f.service("unconfigured");
    await f.client.refresh();
    const operationId = f.submissions[0]!.operationId;

    expect(await createContentSuggestionRunner(deps(f)).step()).toBe("again");
    expect(f.calls.at(-1)).toMatchObject({ action: ABANDON, operationId });
    expect(await runView()).toMatchObject({ state: "failed", code: "cloud.not_configured" });
    const [job] = await inTx((tx) =>
      tx
        .select({
          released: contentSuggestionJobs.released,
          cloudJobId: contentSuggestionJobs.cloudJobId,
        })
        .from(contentSuggestionJobs),
    );
    expect(job).toEqual({ released: true, cloudJobId: null });
    expect([...f.jobs.values()].map((held) => held.state)).toEqual(["expired"]);
    f.service("ready");
    await f.client.refresh();
    await inTx((tx) => startSuggestionRun(tx, context));
    const runner = createContentSuggestionRunner(deps(f));
    expect(await runner.step()).toBe("again");
    expect(await runView()).toMatchObject({ state: "running" });
    expect(f.jobs.size).toBe(2);
  } finally {
    await f.close();
  }
});

it("abandons a lost submit by its original ID at local expiry", async () => {
  const f = await connected();
  try {
    await venue(["STAFF Bread"]);
    await inTx((tx) => startSuggestionRun(tx, context));
    f.loseNext(SUBMIT);
    await expect(createContentSuggestionRunner(deps(f)).step()).rejects.toMatchObject({
      code: "cloud.unavailable",
    });
    const operationId = f.submissions[0]!.operationId;

    expect(await later(f, JOB_LIFETIME_MS).step()).toBe("again");
    expect(f.calls.at(-1)).toMatchObject({ action: ABANDON, operationId });
    expect(await runView()).toMatchObject({ state: "expired", code: "content.suggestion_expired" });
    const [job] = await inTx((tx) =>
      tx
        .select({
          released: contentSuggestionJobs.released,
          cloudJobId: contentSuggestionJobs.cloudJobId,
        })
        .from(contentSuggestionJobs),
    );
    expect(job).toEqual({ released: true, cloudJobId: null });
    expect([...f.jobs.values()].map((held) => held.state)).toEqual(["expired"]);
  } finally {
    await f.close();
  }
});

it("retries an unreachable abandon with the same ID after restarting, then closes at expiry", async () => {
  const f = await connected();
  try {
    await venue(["STAFF Bread"]);
    await inTx((tx) => startSuggestionRun(tx, context));
    const runner = createContentSuggestionRunner(deps(f));
    expect(await runner.step()).toBe("again");
    const operationId = f.submissions[0]!.operationId;
    f.service("unconfigured");
    await f.client.refresh();
    f.offline();

    await expect(runner.step()).rejects.toMatchObject({ code: "cloud.unavailable" });
    expect(await job()).toMatchObject({ state: "running" });
    const restarted = createContentSuggestionRunner(
      deps(f, {
        connection: createCloudConnection(f.options),
        now: () => new Date(Date.now() + JOB_LIFETIME_MS),
      }),
    );
    expect(await runToIdle(restarted)).toEqual(["again", "idle"]);
    expect(f.calls.slice(1).map(({ action, operationId }) => ({ action, operationId }))).toEqual([
      { action: ABANDON, operationId },
      { action: ABANDON, operationId },
    ]);
    expect(await runView()).toMatchObject({ state: "expired" });
  } finally {
    await f.close();
  }
});

it.each([
  {
    reason: "Cloud refuses the request permanently",
    error: new AppError("cloud.request_invalid", {}),
    age: 0,
    outcome: { state: "failed", code: "cloud.not_configured" },
  },
  {
    reason: "saving the renewed lease fails at the deadline",
    error: new Error("could not save the renewed Cloud lease"),
    age: JOB_LIFETIME_MS,
    outcome: { state: "expired", code: "content.suggestion_expired" },
  },
])("closes the local job when abandon fails and $reason", async ({ error, age, outcome }) => {
  const f = await connected();
  try {
    await venue(["STAFF Bread"]);
    await inTx((tx) => startSuggestionRun(tx, context));
    expect(await createContentSuggestionRunner(deps(f)).step()).toBe("again");
    f.service("unconfigured");
    await f.client.refresh();
    const abandon = vi.spyOn(f.client.translation, "abandon").mockRejectedValue(error);

    expect(await runToIdle(later(f, age))).toEqual(["again", "idle"]);
    expect(abandon).toHaveBeenCalledOnce();
    expect(await runView()).toMatchObject(outcome);
  } finally {
    await f.close();
  }
});

it("a shutdown that interrupts the final abandon leaves the job for the next start", async () => {
  const f = await connected();
  try {
    await venue(["STAFF Bread"]);
    await inTx((tx) => startSuggestionRun(tx, context));
    expect(await createContentSuggestionRunner(deps(f)).step()).toBe("again");
    const controller = new AbortController();
    vi.spyOn(f.client.translation, "abandon").mockImplementation(async () => {
      controller.abort();
      throw new AppError("cloud.unavailable", {});
    });
    const runner = later(f, JOB_LIFETIME_MS);

    await expect(runner.step(controller.signal)).rejects.toMatchObject({
      code: "cloud.unavailable",
    });
    expect(await job()).toMatchObject({ state: "running", released: false });
  } finally {
    await f.close();
  }
});

it("a job whose call meets a revoked connection ends on the next step as not connected, without a call", async () => {
  const f = await connected();
  try {
    await venue(["STAFF Bread"]);
    await inTx((tx) => startSuggestionRun(tx, context));
    const runner = createContentSuggestionRunner(deps(f));
    expect(await runner.step()).toBe("again");
    f.revoke();
    await expect(runner.step()).rejects.toMatchObject({ code: "cloud.unavailable" });
    expect(actions(f)).toEqual([SUBMIT, STATUS]);

    expect(await runner.step()).toBe("again");
    expect(actions(f)).toEqual([SUBMIT, STATUS]);
    expect(await runView()).toMatchObject({ state: "failed", code: "cloud.not_configured" });
  } finally {
    await f.close();
  }
});

it("a job Cloud switched the service off for is abandoned, and the next run is not refused", async () => {
  const f = await connected();
  try {
    await venue(["STAFF Bread"]);
    await inTx((tx) => startSuggestionRun(tx, context));
    const runner = createContentSuggestionRunner(deps(f));
    expect(await runner.step()).toBe("again");
    f.service("unconfigured");
    await f.client.refresh();
    expect(await f.client.translationService()).toBe("off");
    const before = f.calls.length;

    expect(await runToIdle(runner)).toEqual(["again", "idle"]);
    expect(actions(f).slice(before)).toEqual([ABANDON]);
    expect(await runView()).toMatchObject({ state: "failed", code: "cloud.not_configured" });
    await expect(inTx((tx) => startSuggestionRun(tx, context))).resolves.toMatchObject({
      state: "sending",
    });
  } finally {
    await f.close();
  }
});

it("a stored job waiting for its release when the service goes off is released without a call", async () => {
  const f = await connected();
  try {
    await venue(["STAFF Bread"]);
    await inTx((tx) => startSuggestionRun(tx, context));
    const runner = createContentSuggestionRunner(deps(f));
    expect(await runner.step()).toBe("again");
    expect(await runner.step()).toBe("wait");
    expect(await runner.step()).toBe("again");
    f.service("unconfigured");
    await f.client.refresh();
    const before = f.calls.length;

    expect(await runToIdle(runner)).toEqual(["again", "idle"]);
    expect(f.calls).toHaveLength(before);
    expect(await inTx((tx) => readActiveSuggestionJob(tx))).toBeUndefined();
    expect(await runView()).toMatchObject({ state: "done", waiting: 1, code: null });
  } finally {
    await f.close();
  }
});

it("a running job 24 hours old is abandoned before it ends expired", async () => {
  const f = await connected();
  try {
    await venue(["STAFF Bread"]);
    await inTx((tx) => startSuggestionRun(tx, context));
    f.hold(true);
    expect(await createContentSuggestionRunner(deps(f)).step()).toBe("again");
    // The control: a minute short of the lifetime, the runner still polls.
    expect(await later(f, JOB_LIFETIME_MS - 60_000).step()).toBe("wait");
    const before = f.calls.length;

    expect(await later(f, JOB_LIFETIME_MS).step()).toBe("again");
    expect(actions(f).slice(before)).toEqual([ABANDON]);
    expect(await runView()).toMatchObject({ state: "expired", code: "content.suggestion_expired" });
    expect(await inTx((tx) => readActiveSuggestionJob(tx))).toBeUndefined();
    await expect(inTx((tx) => startSuggestionRun(tx, context))).resolves.toMatchObject({
      state: "sending",
    });
  } finally {
    await f.close();
  }
});

it("a running job made more than 24 hours ahead of the clock is abandoned after a backward step", async () => {
  const f = await connected();
  try {
    await venue(["STAFF Bread"]);
    await inTx((tx) => startSuggestionRun(tx, context));
    f.hold(true);
    expect(await createContentSuggestionRunner(deps(f)).step()).toBe("again");
    // The control: a minute inside the lifetime behind it, the runner still polls.
    expect(await later(f, -JOB_LIFETIME_MS + 60_000).step()).toBe("wait");
    const before = f.calls.length;

    expect(await later(f, -JOB_LIFETIME_MS - 60_000).step()).toBe("again");
    expect(actions(f).slice(before)).toEqual([ABANDON]);
    expect(await runView()).toMatchObject({ state: "expired", code: "content.suggestion_expired" });
    expect(await inTx((tx) => readActiveSuggestionJob(tx))).toBeUndefined();
  } finally {
    await f.close();
  }
});

it("a job Cloud never took ends expired after one last attempt to abandon it", async () => {
  const f = await connected();
  try {
    await venue(["STAFF Bread"]);
    await inTx((tx) => startSuggestionRun(tx, context));
    f.offline();
    await expect(createContentSuggestionRunner(deps(f)).step()).rejects.toMatchObject({
      code: "cloud.unavailable",
    });
    const before = f.calls.length;

    expect(await later(f, JOB_LIFETIME_MS).step()).toBe("again");
    expect(actions(f).slice(before)).toEqual([ABANDON]);
    expect(await runView()).toMatchObject({ state: "expired", code: "content.suggestion_expired" });
  } finally {
    await f.close();
  }
});

it("a stored job 24 hours old is released without a call and keeps its state", async () => {
  const f = await connected();
  try {
    await venue(["STAFF Bread"]);
    await inTx((tx) => startSuggestionRun(tx, context));
    const runner = createContentSuggestionRunner(deps(f));
    expect(await runner.step()).toBe("again");
    expect(await runner.step()).toBe("wait");
    expect(await runner.step()).toBe("again");
    const before = f.calls.length;

    expect(await later(f, JOB_LIFETIME_MS).step()).toBe("again");
    expect(f.calls).toHaveLength(before);
    expect(await inTx((tx) => readActiveSuggestionJob(tx))).toBeUndefined();
    expect(await runView()).toMatchObject({ state: "done", waiting: 1 });
  } finally {
    await f.close();
  }
});

function runSuggestions(
  runner: ReturnType<typeof createContentSuggestionRunner>,
  signal: AbortSignal,
  options: {
    sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
    onError?: (error: unknown) => void;
  } = {},
  isPrimary: () => boolean = () => true,
) {
  return runTestJob(
    suggestionsJob(runner, isPrimary, options.onError),
    signal,
    options.sleep ? { sleep: options.sleep } : {},
  );
}

it("an unreachable Cloud keeps the job and backs off from 5 to 60 seconds, starting again at 5 after a success", async () => {
  const f = await connected();
  try {
    await venue(["STAFF Bread"]);
    await inTx((tx) => startSuggestionRun(tx, context));
    f.offline();
    const controller = new AbortController();
    const sleeps: number[] = [];
    const errors: string[] = [];

    await runSuggestions(createContentSuggestionRunner(deps(f)), controller.signal, {
      onError: (error) => errors.push(codeOf(error)),
      sleep: async (ms) => {
        sleeps.push(ms);
        if (sleeps.length === 6) f.online();
        if (sleeps.length === 7) f.offline();
        if (sleeps.length === 8) controller.abort();
      },
    }).done;
    // Six failed submits, a submit and a poll that succeed, then a failed poll.
    expect(sleeps).toEqual([5000, 10000, 20000, 40000, 60000, 60000, 5000, 5000]);
    expect(errors).toEqual(Array(7).fill("cloud.unavailable"));
    expect(f.jobs.size).toBe(1);
    expect(await runView()).toMatchObject({ state: "running" });
  } finally {
    await f.close();
  }
});

it("polls no more than once every five seconds while Cloud runs the job", async () => {
  const f = await connected();
  try {
    await venue(["STAFF Bread", "STAFF Wine"]);
    await inTx((tx) => startSuggestionRun(tx, context));
    f.hold(true);
    const controller = new AbortController();
    const sleeps: number[] = [];

    await runSuggestions(createContentSuggestionRunner(deps(f)), controller.signal, {
      sleep: async (ms) => {
        sleeps.push(ms);
        if (actions(f).filter((action) => action === STATUS).length === 3) controller.abort();
      },
    }).done;
    expect(actions(f)).toEqual([SUBMIT, STATUS, STATUS, STATUS]);
    expect(sleeps).toEqual([5000, 5000, 5000]);
    expect(await runView()).toMatchObject({ state: "running", total: 2, progress: 1 });
  } finally {
    await f.close();
  }
});

it("chains a menu over 1,000 items within Cloud's limits and never resends an item", async () => {
  const f = await connected();
  try {
    const ids = await venue(
      Array.from({ length: 1005 }, (_, i) => `STAFF Dish ${String(i).padStart(4, "0")}`),
    );
    const refs = ids.map((id) => `product:${id}`).sort();
    // The first ref in the job order, so it is in the first job.
    f.failRefs([refs[0]!]);
    await inTx((tx) => startSuggestionRun(tx, context));

    await runToIdle(createContentSuggestionRunner(deps(f)));
    expect(f.submissions).toHaveLength(2);
    const sent = f.submissions.map((submission) => {
      expect(Buffer.byteLength(submission.body, "utf8")).toBeLessThanOrEqual(1_048_576);
      const items = (JSON.parse(submission.body) as FakeJobBody).items;
      expect(items.length).toBeLessThanOrEqual(1000);
      return items.map((item) => item.ref);
    });
    expect(sent.flat()).toHaveLength(1005);
    expect(new Set(sent.flat())).toEqual(new Set(refs));
    expect(sent.flat().filter((ref) => ref === refs[0])).toHaveLength(1);
    expect(await runView()).toMatchObject({
      state: "partly_done",
      total: 1005,
      done: 1004,
      failed: 1,
      progress: 1005,
      waiting: 1004,
    });
  } finally {
    await f.close();
  }
}, 120_000);

it("does nothing on a node that is not the primary, and waits a minute between looks", async () => {
  const f = await connected();
  try {
    await venue(["STAFF Bread"]);
    await inTx((tx) => startSuggestionRun(tx, context));
    const runner = createContentSuggestionRunner(deps(f, { isPrimary: () => false }));
    expect(await runner.step()).toBe("idle");

    const controller = new AbortController();
    const sleeps: number[] = [];
    await runSuggestions(
      runner,
      controller.signal,
      {
        sleep: async (ms) => {
          sleeps.push(ms);
          if (sleeps.length === 2) controller.abort();
        },
      },
      () => false,
    ).done;
    expect(sleeps).toEqual([60000, 60000]);
    expect(f.calls).toEqual([]);
    expect(await runView()).toMatchObject({ state: "sending" });
  } finally {
    await f.close();
  }
});

it("wakes at once when a run starts", async () => {
  const f = await connected();
  try {
    await venue(["STAFF Bread"]);
    const runner = createContentSuggestionRunner(deps(f));
    const controller = new AbortController();
    let idle = () => {};
    const idling = new Promise<void>((resolve) => {
      idle = resolve;
    });
    const loop = runSuggestions(runner, controller.signal, {
      sleep: (ms, signal) => {
        if (ms !== 60000) return Promise.resolve();
        idle();
        return new Promise<void>((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        });
      },
    });
    await idling;
    await inTx((tx) => startSuggestionRun(tx, context));
    loop.runner.wake("cloud.suggestions");

    await vi.waitFor(() => expect(actions(f)).toContain(SUBMIT), { timeout: 2000 });
    controller.abort();
    await loop.done;
  } finally {
    await f.close();
  }
});

it("stops during its own idle pause when told to stop", async () => {
  const f = await connected();
  try {
    const controller = new AbortController();
    const loop = runSuggestions(createContentSuggestionRunner(deps(f)), controller.signal);
    setTimeout(() => controller.abort(), 50);
    await expect(loop.done).resolves.toBeUndefined();
    expect(f.calls).toEqual([]);
  } finally {
    await f.close();
  }
});

it("a step that fails because it was stopped ends the loop without reporting an error", async () => {
  const f = await connected();
  try {
    await venue(["STAFF Bread"]);
    await inTx((tx) => startSuggestionRun(tx, context));
    const controller = new AbortController();
    const connection = {
      translation: f.client.translation,
      translationService: async () => {
        controller.abort();
        return f.client.translationService();
      },
    };
    const errors: unknown[] = [];
    const sleeps: number[] = [];

    await runSuggestions(
      createContentSuggestionRunner(deps(f, { connection })),
      controller.signal,
      {
        onError: (error) => errors.push(error),
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      },
    ).done;
    expect(errors).toEqual([]);
    expect(sleeps).toEqual([]);
    expect(await runView()).toMatchObject({ state: "sending" });
  } finally {
    await f.close();
  }
});

it("waits for bulk release and returns drafts privately in order, skipping a cancelled request", async () => {
  const f = await connected();
  try {
    await venue(["STAFF Bread"]);
    await inTx((tx) => startSuggestionRun(tx, context));
    const runner = createContentSuggestionRunner(deps(f));
    const cancelled = new AbortController();
    const served: string[] = [];
    const first = runner
      .draft(OTHER_BODY, new AbortController().signal)
      .then(({ names }) => served.push(names.en!));
    const dropped = runner.draft(OTHER_BODY, cancelled.signal);
    cancelled.abort();
    await expect(dropped).rejects.toMatchObject({ name: "AbortError" });
    const last = runner
      .draft(OTHER_BODY.replace("STAFF Other", "STAFF Soup"), new AbortController().signal)
      .then(({ names }) => served.push(names.en!));
    expect(runner.hasDrafts()).toBe(true);
    await runToIdle(runner);
    await Promise.all([first, last]);
    expect(served).toEqual(["EN STAFF Other", "EN STAFF Soup"]);
    const job = [SUBMIT, STATUS, STATUS, COLLECT, RELEASE];
    expect(actions(f)).toEqual([...job, ...job, ...job]);
    expect(await suggestions()).toMatchObject([{ text: "EN STAFF Bread" }]);
    expect(await inTx((tx) => tx.select().from(contentSuggestionJobs))).toHaveLength(1);
    expect(runner.hasDrafts()).toBe(false);
  } finally {
    await f.close();
  }
});

it("abandons a running draft on disconnect and releases a failed job before serving the next request", async () => {
  const f = await connected();
  try {
    await venue([]);
    const runner = createContentSuggestionRunner(deps(f));
    const client = new AbortController();
    const active = runner.draft(OTHER_BODY, client.signal);
    await runner.step();
    client.abort();
    await expect(active).rejects.toMatchObject({ name: "AbortError" });
    await runToIdle(runner);
    expect(actions(f)).toEqual([SUBMIT, ABANDON]);
    f.providerDown(true);
    const failed = expect(runner.draft(OTHER_BODY, new AbortController().signal)).rejects.toThrow();
    await runToIdle(runner);
    await failed;
    expect(actions(f).at(-1)).toBe(RELEASE);
    f.providerDown(false);
    const next = runner.draft(OTHER_BODY, new AbortController().signal);
    await runToIdle(runner);
    expect(await next).toEqual({ names: { en: "EN STAFF Other" }, placeholder: false });
  } finally {
    await f.close();
  }
});

it.each([
  ["capStop", "content.suggestion_limit_reached"],
  ["consentWithdrawn", "content.suggestion_consent_required"],
  ["providerDown", "content.suggestion_service_unavailable"],
] as const)("returns the draft refusal after release for %s", async (failure, code) => {
  const f = await connected();
  try {
    await venue([]);
    f[failure](true);
    const runner = createContentSuggestionRunner(deps(f));
    const reply = expect(
      runner.draft(OTHER_BODY, new AbortController().signal),
    ).rejects.toMatchObject({ code });
    await runToIdle(runner);
    await reply;
    expect(actions(f).at(-1)).toBe(RELEASE);
  } finally {
    await f.close();
  }
});

it("ends the failed request but retries cleanup before the next draft", async () => {
  const f = await connected();
  try {
    await venue([]);
    const runner = createContentSuggestionRunner(deps(f));
    const failed = runner
      .draft(OTHER_BODY, new AbortController().signal)
      .catch((error: unknown) => error);
    await runner.step();
    f.offline();
    await expect(runner.step()).rejects.toMatchObject({ code: "cloud.unavailable" });
    expect(await failed).toMatchObject({ code: "cloud.unavailable" });
    const waiting = vi.fn();
    void runner.draft(OTHER_BODY, new AbortController().signal).catch(waiting);
    void runner.draft(OTHER_BODY, new AbortController().signal).catch(waiting);
    await expect(runner.step()).rejects.toMatchObject({ code: "cloud.unavailable" });
    expect(waiting).toHaveBeenCalledWith(expect.objectContaining({ code: "cloud.unavailable" }));
    expect(waiting).toHaveBeenCalledTimes(2);
    f.online();
    const next = runner.draft(OTHER_BODY, new AbortController().signal);
    await runner.step();
    expect(actions(f).at(-1)).toBe(ABANDON);
    await runToIdle(runner);
    expect(await next).toMatchObject({ names: { en: "EN STAFF Other" } });
  } finally {
    await f.close();
  }
});
