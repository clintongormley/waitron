import { generateKeyPairSync } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import {
  type FakeJobBody,
  type FakePage,
  type FakeResult,
  translationCloudFixture,
} from "../test/translation-cloud-fixture.js";
import { createCloudConnection } from "./cloud-client.js";
import type { SavedCloudState } from "./cloud-client-types.js";
import { COLLECT_REPLY_BYTES, refusalOf, translationStatus } from "./cloud-translation.js";

type Fake = Awaited<ReturnType<typeof translationCloudFixture>>;
const body = (items: number) =>
  JSON.stringify({
    version: 1,
    country: "ES",
    languages: { default: "ca", enabled: ["ca", "es"] },
    items: Array.from({ length: items }, (_, i) => ({
      ref: `product:${i}`,
      kind: "product",
      family: `product:${i}`,
      category: null,
      staffName: `PRODUCT ${i}`,
      existing: {},
      missing: ["ca", "es"],
    })),
    houseStyle: [],
  });
const op = () => crypto.randomUUID();
async function withFake(
  test: (f: Fake) => Promise<void>,
  options?: { cloudBeforeVersion2?: boolean },
) {
  const f = await translationCloudFixture(options);
  try {
    await test(f);
  } finally {
    await f.close();
  }
}
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("submits, polls, collects and releases one job", () =>
  withFake(async (f) => {
    const job = await f.client.translation.submit(op(), body(2));
    expect(job).toMatchObject({ state: "queued", total: 2 });
    expect((await f.client.translation.status(job.jobId)).state).toBe("running");
    const done = await f.client.translation.status(job.jobId);
    expect(done).toEqual({ jobId: job.jobId, state: "done", total: 2, done: 2, failed: 0 });
    expect(Object.hasOwn(done, "reason")).toBe(false);
    const results = await f.client.translation.collect(job.jobId, 0);
    expect(results.results.map((r) => r.names)).toEqual([
      { ca: "CA PRODUCT 0", es: "ES PRODUCT 0" },
      { ca: "CA PRODUCT 1", es: "ES PRODUCT 1" },
    ]);
    await f.client.translation.release(job.jobId);
    await f.client.translation.release(job.jobId);
    expect(f.jobs.get(job.jobId)!.state).toBe("collected");
  }));

it("collect signs its cursor even when it is 0", () =>
  withFake(async (f) => {
    const job = await f.client.translation.submit(op(), body(1));
    await f.client.translation.status(job.jobId);
    await f.client.translation.status(job.jobId);
    const fetch = vi.spyOn(globalThis, "fetch");
    await f.client.translation.collect(job.jobId, 0);
    const [url, init] = fetch.mock.calls.at(-1)!;
    expect(String(url)).toMatch(/\/translation-collect$/);
    const { payload } = JSON.parse(String(init!.body)) as { payload: string };
    const values = JSON.parse(Buffer.from(payload, "base64url").toString()) as unknown[];
    expect(values[7]).toBe(JSON.stringify({ version: 1, jobId: job.jobId, cursor: 0 }));
  }));

it("a lost submit reply retried with the same operation ID returns the same job", () =>
  withFake(async (f) => {
    const id = op();
    f.loseNext("translation-submit");
    await expect(f.client.translation.submit(id, body(1))).rejects.toMatchObject({
      code: "cloud.unavailable",
    });
    const again = await createCloudConnection(f.options).translation.submit(id, body(1));
    expect(f.jobs.size).toBe(1);
    expect(f.jobs.get(again.jobId)!.operationId).toBe(id);
  }));

it.each([
  ["consent withheld", (f: Fake) => f.consent(false), "content.suggestion_consent_required", {}],
  ["the cap", (f: Fake) => f.cap(1), "content.suggestion_limit_reached", { fits: 1 }],
])("maps %s at submit to its domain code", (_n, arrange, code, params) =>
  withFake(async (f) => {
    arrange(f);
    await expect(f.client.translation.submit(op(), body(2))).rejects.toMatchObject({
      code,
      params,
    });
  }),
);

it("a service Cloud has not made ready for this installation is cloud.unavailable", () =>
  withFake(async (f) => {
    f.service("unconfigured");
    await expect(f.client.translation.submit(op(), body(1))).rejects.toMatchObject({
      code: "cloud.unavailable",
    });
    expect(f.calls.at(-1)!.action).toBe("translation-submit");
    expect(f.jobs.size).toBe(0);
  }));

it("refuses a second job while one runs", () =>
  withFake(async (f) => {
    f.hold(true);
    await f.client.translation.submit(op(), body(1));
    await expect(f.client.translation.submit(op(), body(1))).rejects.toMatchObject({
      code: "content.suggestion_job_running",
    });
  }));

it("an expired job's collect is content.suggestion_expired, and an unknown job's status too", () =>
  withFake(async (f) => {
    const job = await f.client.translation.submit(op(), body(1));
    f.expire(job.jobId);
    await expect(f.client.translation.collect(job.jobId, 0)).rejects.toMatchObject({
      code: "content.suggestion_expired",
    });
    await expect(f.client.translation.status(crypto.randomUUID())).rejects.toMatchObject({
      code: "content.suggestion_expired",
    });
  }));

it("a reused operation ID with another body is cloud.request_invalid", () =>
  withFake(async (f) => {
    const id = op();
    await f.client.translation.submit(id, body(1));
    await expect(f.client.translation.submit(id, body(2))).rejects.toMatchObject({
      code: "cloud.request_invalid",
    });
    expect(f.jobs.size).toBe(1);
  }));

it.each([
  ["the cap", (f: Fake) => f.capStop(true), "partly_done", "limit_reached"],
  [
    "a provider failure on some items",
    (f: Fake) => f.failRefs(["product:0"]),
    "partly_done",
    "provider_failed",
  ],
  ["the provider down", (f: Fake) => f.providerDown(true), "failed", "provider_unavailable"],
  ["consent withdrawn", (f: Fake) => f.consentWithdrawn(true), "failed", "consent_required"],
])("a job stopped by %s reports its reason", (_n, arrange, state, reason) =>
  withFake(async (f) => {
    arrange(f);
    const job = await f.client.translation.submit(op(), body(2));
    await f.client.translation.status(job.jobId);
    expect(await f.client.translation.status(job.jobId)).toMatchObject({
      jobId: job.jobId,
      state,
      total: 2,
      reason,
    });
  }),
);

it.each([
  ["done with a reason", { state: "done", reason: "limit_reached" }],
  ["partly done without one", { state: "partly_done", reason: undefined }],
  ["failed with a partly-done reason", { state: "failed", reason: "provider_failed" }],
  ["an unknown state", { state: "paused" }],
  ["a negative count", { done: -1 }],
  ["another job's id", { jobId: "00000000-0000-4000-8000-000000000099" }],
])("refuses a status reply with %s", (_n, patch) =>
  withFake(async (f) => {
    const job = await f.client.translation.submit(op(), body(2));
    f.statusOverride(patch);
    await expect(f.client.translation.status(job.jobId)).rejects.toMatchObject({
      code: "cloud.unavailable",
    });
  }),
);

it("a body over 1,000 items is cloud.request_invalid", () =>
  withFake(async (f) => {
    await expect(f.client.translation.submit(op(), body(1001))).rejects.toMatchObject({
      code: "cloud.request_invalid",
    });
  }));

it("an unreachable Cloud is cloud.unavailable and a never-connected box is cloud.not_configured", async () => {
  await withFake(async (f) => {
    await f.client.translation.status(crypto.randomUUID()).catch(() => undefined); // gets a lease
    f.offline();
    await expect(f.client.translation.status(crypto.randomUUID())).rejects.toMatchObject({
      code: "cloud.unavailable",
    });
  });
  const empty = await mkdtemp(join(tmpdir(), "waitron-translation-empty-"));
  try {
    const none = createCloudConnection({
      stateDir: empty,
      origin: "https://cloud.example",
      readVenueId: async () => null,
      readVenueName: async () => "",
      recordVenueId: async () => {},
      forgetVenueId: async () => {},
      environment: "test",
    });
    await expect(none.translation.status(crypto.randomUUID())).rejects.toMatchObject({
      code: "cloud.not_configured",
    });
    await expect(none.translationService()).resolves.toBe("not_connected");
  } finally {
    await rm(empty, { recursive: true, force: true });
  }
});

it("translationService reads on and off from the saved reply without a network call", () =>
  withFake(async (f) => {
    await f.client.refresh(); // renew
    await f.client.refresh(); // configuration, content_translation ready
    const before = f.requests.length + f.calls.length;
    await expect(f.client.translationService()).resolves.toBe("on");
    expect(f.requests.length + f.calls.length).toBe(before);
    f.service("unconfigured");
    await f.client.refresh();
    await expect(f.client.translationService()).resolves.toBe("off");
  }));

it("a Cloud from before version 2 refuses the configuration request, and the service is off", () =>
  withFake(
    async (f) => {
      await expect(f.client.refresh()).rejects.toMatchObject({ code: "cloud.unavailable" });
      await expect(f.client.translationService()).resolves.toBe("off");
    },
    { cloudBeforeVersion2: true },
  ));

it("a refresh and a report run while a status call waits on Cloud", () =>
  withFake(async (f) => {
    await f.client.refresh(); // renew: the lease is live from here on
    const job = await f.client.translation.submit(op(), body(1));
    const held = f.stall("translation-status");
    const status = f.client.translation.status(job.jobId);
    await held.reached;
    await expect(f.client.refresh()).resolves.toMatchObject({ state: "complete" });
    await expect(
      f.client.report([{ service: "remote_access", health: "healthy", failure: null }]),
    ).resolves.toMatchObject({ state: "complete" });
    held.release();
    await expect(status).resolves.toMatchObject({ jobId: job.jobId, state: "running" });
  }));

it("renews a lease with ten minutes or less left before a translation call, and reuses a live one", () =>
  withFake(async (f) => {
    await f.client.refresh(); // renew
    const job = await f.client.translation.submit(op(), body(1));
    const renewals = () => f.requests.filter((r) => r[2] === "renew").length;
    const before = renewals();
    await f.client.translation.status(job.jobId);
    expect(renewals()).toBe(before);
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 51 * 60_000 });
    await f.client.translation.status(job.jobId);
    expect(renewals()).toBe(before + 1);
  }));

it("sends a lifecycle request left pending before a translation call", () =>
  withFake(async (f) => {
    f.lose();
    await expect(f.client.refresh()).rejects.toMatchObject({ code: "cloud.unavailable" });
    await expect(f.client.translation.submit(op(), body(1))).resolves.toMatchObject({ total: 1 });
    const renewals = f.requests.filter((r) => r[2] === "renew").map((r) => r[4]);
    expect(renewals).toHaveLength(2);
    expect(renewals[1]).toBe(renewals[0]);
  }));

it("a renewal Cloud answers as revoked is cloud.not_configured, with no translation call", () =>
  withFake(async (f) => {
    f.revoke();
    await expect(f.client.translation.submit(op(), body(1))).rejects.toMatchObject({
      code: "cloud.not_configured",
    });
    expect(f.calls).toHaveLength(0);
    await expect(f.client.translationService()).resolves.toBe("not_connected");
    await expect(f.client.translation.status(JOB)).rejects.toMatchObject({
      code: "cloud.not_configured",
    });
  }));

it("refuses a collect reply with a result whose names are not text", () =>
  withFake(async (f) => {
    f.translator(() => ({ names: { ca: 5 as never }, placeholder: false, corrections: [] }));
    const job = await f.client.translation.submit(op(), body(1));
    await f.client.translation.status(job.jobId);
    await f.client.translation.status(job.jobId);
    await expect(f.client.translation.collect(job.jobId, 0)).rejects.toMatchObject({
      code: "cloud.unavailable",
    });
  }));

it("refuses a collect reply over its size limit, and stops reading it", () =>
  withFake(async (f) => {
    await f.client.refresh();
    // Small chunks keep how far the reader can run past the limit under the arithmetic test's margin.
    const chunk = new Uint8Array(65536).fill(0x20);
    let sent = 0;
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent > COLLECT_REPLY_BYTES + 2 * chunk.length) return controller.close();
        sent += chunk.length;
        controller.enqueue(chunk);
      },
      cancel() {
        cancelled = true;
      },
    });
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(stream, { status: 200 }));
    const concat = vi.spyOn(Buffer, "concat");
    await expect(f.client.translation.collect(JOB, 0)).rejects.toMatchObject({
      code: "cloud.unavailable",
    });
    expect(cancelled).toBe(true);
    expect(concat).not.toHaveBeenCalled();
    expect(sent).toBeGreaterThan(COLLECT_REPLY_BYTES);
  }));

const JOB = "00000000-0000-4000-8000-000000000001";
const result = { ref: "product:0", names: { ca: "Pinta" }, placeholder: false, corrections: [] };
const reply = (value: unknown, status = 200) =>
  new Response(typeof value === "string" ? value : JSON.stringify(value), { status });
type Call = (f: Fake) => Promise<unknown>;
const submit: Call = (f) => f.client.translation.submit(op(), body(1));
const status: Call = (f) => f.client.translation.status(JOB);
const collect: Call = (f) => f.client.translation.collect(JOB, 0);
const release: Call = (f) => f.client.translation.release(JOB);
const collected = (patch: Record<string, unknown>) => ({
  version: 1,
  jobId: JOB,
  state: "done",
  results: [result],
  failed: [],
  nextCursor: null,
  ...patch,
});

it.each([
  [
    "a submit reply whose job id is not a UUID",
    submit,
    reply({ version: 1, jobId: "x", state: "queued", total: 1 }),
    "cloud.unavailable",
  ],
  [
    "a submit reply whose state is a list",
    submit,
    reply({ version: 1, jobId: JOB, state: ["running"], total: 1 }),
    "cloud.unavailable",
  ],
  [
    "a status reply whose state is a list",
    status,
    reply({ version: 1, jobId: JOB, state: ["running"], total: 1, done: 0, failed: 0 }),
    "cloud.unavailable",
  ],
  [
    "a reply of another version",
    status,
    reply({ version: 2, jobId: JOB, state: "running", total: 1, done: 0, failed: 0 }),
    "cloud.unavailable",
  ],
  ["a reply that is not JSON", status, reply("<html>"), "cloud.unavailable"],
  ["a reply with no body", status, new Response(null, { status: 204 }), "cloud.unavailable"],
  ["a refusal that is not JSON", status, reply("<html>", 503), "cloud.unavailable"],
  ["a 415 that is not JSON", status, reply("", 415), "cloud.request_invalid"],
  [
    "a collect reply in a state with no results",
    collect,
    reply(collected({ state: "running" })),
    "cloud.unavailable",
  ],
  [
    "a collect reply whose failures are not refs",
    collect,
    reply(collected({ failed: [1] })),
    "cloud.unavailable",
  ],
  [
    "a collect reply whose results are not a list",
    collect,
    reply(collected({ results: {} })),
    "cloud.unavailable",
  ],
  [
    "a collect reply with a result that is not an object",
    collect,
    reply(collected({ results: ["x"] })),
    "cloud.unavailable",
  ],
  [
    "a collect reply with a correction missing its right text",
    collect,
    reply(
      collected({ results: [{ ...result, corrections: [{ field: "internal", wrong: "a" }] }] }),
    ),
    "cloud.unavailable",
  ],
  [
    "a release reply in another state",
    release,
    reply({ version: 1, jobId: JOB, state: "done" }),
    "cloud.unavailable",
  ],
  [
    "a release reply for another job",
    release,
    reply({ version: 1, jobId: crypto.randomUUID(), state: "collected" }),
    "cloud.unavailable",
  ],
])("refuses %s", (_n, call, response, code) =>
  withFake(async (f) => {
    await f.client.refresh(); // renew: the call below makes one request
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(response);
    await expect(call(f)).rejects.toMatchObject({ code });
    expect(fetch).toHaveBeenCalledTimes(1);
  }),
);

it("accepts a collect reply holding a correction", () =>
  withFake(async (f) => {
    await f.client.refresh();
    const correction = { field: "internal", wrong: "ZURRITO", right: "ZURITO" };
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      reply(
        collected({
          state: "partly_done",
          results: [{ ...result, corrections: [correction] }],
          failed: ["product:1"],
        }),
      ),
    );
    await expect(f.client.translation.collect(JOB, 0)).resolves.toEqual({
      state: "partly_done",
      results: [{ ...result, corrections: [correction] }],
      failed: ["product:1"],
      nextCursor: null,
    });
  }));

const withoutNextCursor: Record<string, unknown> = collected({});
delete withoutNextCursor.nextCursor;
it.each([
  ["no nextCursor", withoutNextCursor],
  ["a nextCursor that is text", collected({ nextCursor: "1" })],
  ["a nextCursor equal to the cursor", collected({ nextCursor: 0 })],
  ["a nextCursor one past the entries", collected({ nextCursor: 2 })],
  ["a null nextCursor and no entries", collected({ results: [], failed: [] })],
])("refuses a collect reply with %s", (_n, value) =>
  withFake(async (f) => {
    await f.client.refresh();
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(reply(value));
    await expect(collect(f)).rejects.toMatchObject({ code: "cloud.unavailable" });
    expect(fetch).toHaveBeenCalledTimes(1);
  }),
);

const finished = async (f: Fake, items: number) => {
  const job = await f.client.translation.submit(op(), body(items));
  await f.client.translation.status(job.jobId);
  await f.client.translation.status(job.jobId);
  return job.jobId;
};
const padded = (value: unknown, bytes: number) => {
  const text = JSON.stringify(value);
  return text + " ".repeat(bytes - Buffer.byteLength(text));
};

it("Translate all collects Cloud’s shared pages", () =>
  withFake(async (f) => {
    expect.hasAssertions();
    const vectors = JSON.parse(
      await readFile(new URL("../test/cloud-collect-vectors.json", import.meta.url), "utf8"),
    ) as {
      job: FakeJobBody;
      results: FakeResult[];
      failed: string[];
      cases: ({ limit: number; cursor: number } & (
        { page: FakePage } | { error: "translation_outcome_too_large" }
      ))[];
    };
    f.failRefs(vectors.failed);
    f.translator((item) => vectors.results.find((r) => r.ref === item.ref)!);
    const { jobId } = await f.client.translation.submit(op(), JSON.stringify(vectors.job));
    await f.client.translation.status(jobId);
    await f.client.translation.status(jobId);
    for (const example of vectors.cases) {
      f.pageBytes(example.limit);
      const page = f.client.translation.collect(jobId, example.cursor);
      if ("error" in example) {
        expect(example.error).toBe("translation_outcome_too_large");
        await expect(page).rejects.toMatchObject({ code: "cloud.unavailable" });
      } else {
        const { state, results, failed, nextCursor } = example.page;
        await expect(page).resolves.toEqual({ state, results, failed, nextCursor });
      }
    }
  }));

it("signs the cursor it is given and returns the page's nextCursor", () =>
  withFake(async (f) => {
    f.pageItems(1);
    const jobId = await finished(f, 2);
    const page = await f.client.translation.collect(jobId, 1);
    expect(f.calls.at(-1)!.action).toBe("translation-collect");
    expect(f.calls.at(-1)!.cursor).toBe(1);
    expect(page.nextCursor).toBeNull();
    expect(page.results.map((r) => r.ref)).toEqual(["product:1"]);
  }));

it("accepts a page before the last, whose nextCursor is the position after it", () =>
  withFake(async (f) => {
    f.pageItems(1);
    const jobId = await finished(f, 3);
    const page = await f.client.translation.collect(jobId, 1);
    expect(page.nextCursor).toBe(2);
    expect(page.results.map((r) => r.ref)).toEqual(["product:1"]);
  }));

it("refuses a page at a later position whose nextCursor counts only its own entries", () =>
  withFake(async (f) => {
    await f.client.refresh();
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(reply(collected({ nextCursor: 1 })));
    await expect(f.client.translation.collect(JOB, 3)).rejects.toMatchObject({
      code: "cloud.unavailable",
    });
  }));

it("reads a page of exactly 16 MiB and refuses one byte more", () =>
  withFake(async (f) => {
    await f.client.refresh();
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(reply(padded(collected({}), 16_777_216)))
      .mockResolvedValueOnce(reply(padded(collected({}), 16_777_217)));
    await expect(f.client.translation.collect(JOB, 0)).resolves.toMatchObject({
      results: [result],
    });
    await expect(f.client.translation.collect(JOB, 0)).rejects.toMatchObject({
      code: "cloud.unavailable",
    });
  }));

it("refuses an oversized page whatever its Content-Length says", () =>
  withFake(async (f) => {
    await f.client.refresh();
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(padded(collected({}), 16_777_217), { headers: { "content-length": "100" } }),
    );
    await expect(f.client.translation.collect(JOB, 0)).rejects.toMatchObject({
      code: "cloud.unavailable",
    });
  }));

it("a gzip reply is judged by its decoded size", () =>
  withFake(async (f) => {
    f.gzipReplies(true);
    const jobId = await finished(f, 1);
    await expect(f.client.translation.collect(jobId, 0)).resolves.toMatchObject({
      state: "done",
    });
    f.collectReply((page) => padded(page, 17 * 1024 * 1024));
    await expect(f.client.translation.collect(jobId, 0)).rejects.toMatchObject({
      code: "cloud.unavailable",
    });
  }));

it("refuses a page whose stream breaks off", () =>
  withFake(async (f) => {
    await f.client.refresh();
    const text = JSON.stringify(collected({}));
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(text.slice(0, text.length / 2)));
        controller.error(new Error("the connection broke"));
      },
    });
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(stream, { status: 200 }));
    await expect(f.client.translation.collect(JOB, 0)).rejects.toMatchObject({
      code: "cloud.unavailable",
    });
  }));

it("gives a collect 120 seconds and a status 8", () =>
  withFake(async (f) => {
    const jobId = await finished(f, 1);
    const timeout = vi.spyOn(AbortSignal, "timeout");
    await f.client.translation.collect(jobId, 0);
    expect(timeout).toHaveBeenCalledWith(120_000);
    timeout.mockClear();
    await f.client.translation.status(jobId);
    expect(timeout).toHaveBeenCalledWith(8000);
  }));

it.each([
  [
    "400 invalid_request for a cursor equal to the job's total",
    async (f: Fake) => f.client.translation.collect(await finished(f, 1), 1),
    "cloud.request_invalid",
  ],
  [
    "404 for another job",
    async (f: Fake) => {
      await finished(f, 1);
      return f.client.translation.collect(crypto.randomUUID(), 0);
    },
    "content.suggestion_expired",
  ],
  [
    "410 for an expired job",
    async (f: Fake) => {
      const jobId = await finished(f, 1);
      f.expire(jobId);
      return f.client.translation.collect(jobId, 0);
    },
    "content.suggestion_expired",
  ],
  [
    "409 for a running job",
    async (f: Fake) => {
      f.hold(true);
      const jobId = await finished(f, 1);
      return f.client.translation.collect(jobId, 0);
    },
    "cloud.unavailable",
  ],
  [
    "503 temporarily_unavailable when not one item fits",
    async (f: Fake) => {
      f.pageBytes(1);
      return f.client.translation.collect(await finished(f, 1), 0);
    },
    "cloud.unavailable",
  ],
])("carries collect's %s through as its domain code", (_n, call, code) =>
  withFake(async (f) => {
    await expect(call(f)).rejects.toMatchObject({ code });
  }),
);

it("a signed body over 4 KiB is cloud.request_invalid and is not sent", () =>
  withFake(async (f) => {
    await f.client.refresh();
    const fetch = vi.spyOn(globalThis, "fetch");
    await expect(f.client.translation.status("x".repeat(4096))).rejects.toMatchObject({
      code: "cloud.request_invalid",
    });
    expect(fetch).not.toHaveBeenCalled();
  }));

it("a call its caller aborts is cloud.unavailable", () =>
  withFake(async (f) => {
    await f.client.refresh();
    const job = await f.client.translation.submit(op(), body(1));
    const held = f.stall("translation-status");
    const abort = new AbortController();
    const call = f.client.translation.status(job.jobId, abort.signal);
    await held.reached;
    abort.abort();
    await expect(call).rejects.toMatchObject({ code: "cloud.unavailable" });
    held.release();
  }));

it("a call its caller aborts as it queues for the connection's lock is cloud.unavailable", () =>
  withFake(async (f) => {
    let answer: (r: Response) => void = () => {};
    let reached = () => {};
    const held = new Promise<void>((resolve) => (reached = resolve));
    vi.spyOn(globalThis, "fetch").mockImplementationOnce(() => {
      reached();
      return new Promise<Response>((resolve) => (answer = resolve));
    });
    const refresh = f.client.refresh();
    await held;
    const abort = new AbortController();
    const call = f.client.translation.status(JOB, abort.signal);
    abort.abort();
    await expect(call).rejects.toMatchObject({ code: "cloud.unavailable" });
    answer(new Response("{}", { status: 503 }));
    await refresh.catch(() => {});
  }));

it("a call its caller aborts while it is parked behind the connection's lock is cloud.unavailable", () =>
  withFake(async (f) => {
    let answer: (r: Response) => void = () => {};
    let reached = () => {};
    const held = new Promise<void>((resolve) => (reached = resolve));
    vi.spyOn(globalThis, "fetch").mockImplementationOnce(() => {
      reached();
      return new Promise<Response>((resolve) => (answer = resolve));
    });
    const refresh = f.client.refresh();
    await held;
    const abort = new AbortController();
    // The call is parked once it listens for the abort while it waits for the lock.
    let parked = () => {};
    const waiting = new Promise<void>((resolve) => (parked = resolve));
    const listen = abort.signal.addEventListener.bind(abort.signal);
    vi.spyOn(abort.signal, "addEventListener").mockImplementation((type, listener, options) => {
      listen(type, listener, options);
      if (type === "abort") parked();
    });
    const call = f.client.translation.status(JOB, abort.signal);
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([
      waiting,
      new Promise((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error("the call never waited for the lock")), 5000);
      }),
    ]).finally(() => clearTimeout(timer));
    abort.abort();
    await expect(call).rejects.toMatchObject({ code: "cloud.unavailable" });
    answer(new Response("{}", { status: 503 }));
    await refresh.catch(() => {});
  }));

it("a saved state holding no lease is cloud.not_configured, with nothing sent", () =>
  withFake(async (f) => {
    const state = JSON.parse(
      await readFile(join(f.stateDir, "cloud/connection.json"), "utf8"),
    ) as SavedCloudState;
    delete state.lifecycle?.lease;
    const fetch = vi.spyOn(globalThis, "fetch");
    await expect(translationStatus(state, JOB)).rejects.toMatchObject({
      code: "cloud.not_configured",
    });
    expect(fetch).not.toHaveBeenCalled();
  }));

it.each([
  [403, { error: "translation_consent_required" }, "content.suggestion_consent_required"],
  [409, { error: "translation_job_running" }, "content.suggestion_job_running"],
  [409, { error: "translation_limit_reached", fits: 6 }, "content.suggestion_limit_reached"],
  [409, { error: "translation_limit_reached", fits: -1 }, "cloud.unavailable"],
  [410, { error: "translation_expired" }, "content.suggestion_expired"],
  [404, { error: "translation_job_not_found" }, "content.suggestion_expired"],
  [400, { error: "invalid_request" }, "cloud.request_invalid"],
  [413, { error: "translation_job_too_large" }, "cloud.request_invalid"],
  [413, { error: "invalid_input" }, "cloud.request_invalid"],
  [415, undefined, "cloud.request_invalid"],
  [409, { error: "conflict" }, "cloud.request_invalid"],
  [401, { error: "invalid_proof" }, "cloud.unavailable"],
  [403, { error: "permission_denied" }, "cloud.unavailable"],
  [403, { error: "revoked" }, "cloud.unavailable"],
  [403, { error: "forbidden" }, "cloud.unavailable"],
  [408, { error: "invalid_input" }, "cloud.unavailable"],
  [409, { error: "translation_not_ready" }, "cloud.unavailable"],
  [429, { error: "rate_limited" }, "cloud.unavailable"],
  [503, { error: "temporarily_unavailable" }, "cloud.unavailable"],
])("maps %i %j to %s", (status, value, code) => {
  expect(refusalOf(status, value)).toMatchObject({ code });
});
it("carries the number that would fit", () => {
  expect(refusalOf(409, { error: "translation_limit_reached", fits: 6 }).params).toEqual({
    fits: 6,
  });
});

const saved = async (f: Fake) =>
  JSON.parse(await readFile(join(f.stateDir, "cloud/connection.json"), "utf8")) as SavedCloudState;

it.each(["submit", "status", "collect", "release"] as const)(
  "a %s Cloud refuses as revoked records the revocation and is cloud.unavailable",
  (call) =>
    withFake(async (f) => {
      const job = await f.client.translation.submit(op(), body(1));
      f.revoke();
      const calls = f.calls.length;
      await expect(
        call === "submit"
          ? f.client.translation.submit(op(), body(1))
          : call === "collect"
            ? f.client.translation.collect(job.jobId, 0)
            : f.client.translation[call](job.jobId),
      ).rejects.toMatchObject({ code: "cloud.unavailable" });
      expect(f.calls).toHaveLength(calls + 1);
      const { lifecycle } = await saved(f);
      expect(lifecycle).toMatchObject({ revoked: true, unavailable: false });
      expect(lifecycle && Object.hasOwn(lifecycle, "lease")).toBe(false);
      expect(lifecycle && Object.hasOwn(lifecycle, "pending")).toBe(false);
      await expect(f.client.translationService()).resolves.toBe("not_connected");
    }),
);

it("a revocation met by a translation call leaves what a refresh's revoked answer leaves", async () => {
  const lifecycles = [];
  for (const meet of [
    (f: Fake) => f.client.translation.status(JOB),
    (f: Fake) => f.client.refresh(),
  ]) {
    const f = await translationCloudFixture();
    try {
      await f.client.refresh();
      await f.client.refresh(); // configuration: the reply carries the translation service
      f.revoke();
      await meet(f).catch(() => {});
      const { lifecycle } = await saved(f);
      lifecycles.push({ ...lifecycle, view: undefined });
    } finally {
      await f.close();
    }
  }
  expect(lifecycles[0]?.revoked).toBe(true);
  expect(lifecycles[0]).toEqual(lifecycles[1]);
});

it("a call Cloud refuses as invalid_proof drops the lease it used, and the next call renews", () =>
  withFake(async (f) => {
    const job = await f.client.translation.submit(op(), body(1));
    const renewals = () => f.requests.filter((r) => r[2] === "renew").length;
    const before = renewals();
    f.refuseProof(true);
    await expect(f.client.translation.status(job.jobId)).rejects.toMatchObject({
      code: "cloud.unavailable",
    });
    const { lifecycle } = await saved(f);
    expect(lifecycle && Object.hasOwn(lifecycle, "lease")).toBe(false);
    expect(lifecycle?.revoked).toBe(false);
    f.refuseProof(false);
    await expect(f.client.translation.status(job.jobId)).resolves.toMatchObject({
      jobId: job.jobId,
    });
    expect(renewals()).toBe(before + 1);
  }));

it("an invalid_proof refusal keeps a lease renewed while the call waited on Cloud", () =>
  withFake(async (f) => {
    const job = await f.client.translation.submit(op(), body(1));
    const used = (await saved(f)).lifecycle?.lease;
    const held = f.stall("translation-status");
    const status = f.client.translation.status(job.jobId);
    await held.reached;
    // 51 minutes on, the held call's proof is out of its window and its lease is near expiry.
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 51 * 60_000 });
    await f.client.refresh();
    const renewed = (await saved(f)).lifecycle?.lease;
    expect(renewed).toBeDefined();
    expect(renewed).not.toEqual(used);
    held.release();
    await expect(status).rejects.toMatchObject({ code: "cloud.unavailable" });
    expect((await saved(f)).lifecycle?.lease).toEqual(renewed);
  }));

it("a refusal met after the connection's saved state was removed writes nothing back", () =>
  withFake(async (f) => {
    const job = await f.client.translation.submit(op(), body(1));
    const held = f.stall("translation-status");
    const status = f.client.translation.status(job.jobId);
    await held.reached;
    f.revoke();
    await rm(join(f.stateDir, "cloud/connection.json"));
    held.release();
    await expect(status).rejects.toMatchObject({ code: "cloud.unavailable" });
    await expect(readFile(join(f.stateDir, "cloud/connection.json"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  }));

it("a revocation met after the connection was paired again as another installation leaves the new one unrevoked", () =>
  withFake(async (f) => {
    const job = await f.client.translation.submit(op(), body(1));
    const held = f.stall("translation-status");
    const status = f.client.translation.status(job.jobId);
    await held.reached;
    f.revoke();
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    const before = await saved(f);
    const replaced = {
      ...before,
      lifecycle: { ...before.lifecycle!, lease: undefined },
      privateKey: privateKey.export({ format: "der", type: "pkcs8" }).toString("base64url"),
      publicKey: publicKey.export({ format: "der", type: "spki" }).toString("base64url"),
    };
    await writeFile(join(f.stateDir, "cloud/connection.json"), JSON.stringify(replaced), {
      mode: 0o600,
    });
    held.release();
    await expect(status).rejects.toMatchObject({ code: "cloud.unavailable" });
    expect(await saved(f)).toEqual(JSON.parse(JSON.stringify(replaced)));
  }));

it("allows a caller's versionless reply and refusal mapping without changing the defaults", () =>
  withFake(async (f) => {
    const { serviceExchange } = await import("./cloud-translation.js");
    const { AppError } = await import("@waitron/shared");
    await f.client.refresh();
    const state = JSON.parse(
      await readFile(join(f.stateDir, "cloud/connection.json"), "utf8"),
    ) as SavedCloudState;
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => new Response('{"requests":[]}'));
    await expect(
      serviceExchange(state, "translation-status", op(), "{}", {}),
    ).rejects.toMatchObject({ code: "cloud.unavailable" });
    await expect(
      serviceExchange(state, "translation-status", op(), "{}", {}, undefined, undefined, {
        requireVersion: false,
      }),
    ).resolves.toEqual({ requests: [] });
    fetch.mockImplementation(async () => new Response('{"error":"conflict"}', { status: 409 }));
    const options = {
      requireVersion: false,
      refusal: () => new AppError("cloud.request_unavailable", {}),
    };
    await expect(
      serviceExchange(state, "translation-status", op(), "{}", {}, undefined, undefined, options),
    ).rejects.toMatchObject({ code: "cloud.request_unavailable" });
    await expect(
      serviceExchange(state, "translation-status", op(), "{}", {}),
    ).rejects.toMatchObject({ code: "cloud.request_invalid" });
  }));
