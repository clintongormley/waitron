import "./testing/ignore-send-signal.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createRequest,
  isUnreachableReadError,
  type FetchLike,
  type RequestOptions,
} from "./request.js";

afterEach(() => {
  vi.restoreAllMocks();
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

it.each([
  [{ code: "connection.failed" }, true],
  [{ code: "connection.timed_out" }, true],
  [{ code: "connection.failed", status: 503 }, false],
  [{ code: "connection.timed_out", status: 504 }, false],
  [{ code: "server.internal", status: 500 }, false],
  [{ code: "connection.cancelled" }, false],
  [new TypeError("Unexpected body"), false],
])("classifies a failed read %j as unreachable: %s", (error, unreachable) => {
  expect(isUnreachableReadError(error)).toBe(unreachable);
});

it("marks automatic reads as passive without reporting session activity", async () => {
  const fetchImpl = vi.fn<FetchLike>().mockImplementation(async () => jsonResponse({ count: 2 }));
  const onSuccess = vi.fn();
  const request = createRequest({ fetchImpl, onSuccess });
  await request("/management-api/print-jobs", "GET", undefined, { passive: true });
  expect(new Headers(fetchImpl.mock.calls[0]![1].headers).get("x-waitron-live")).toBe("1");
  expect(onSuccess).not.toHaveBeenCalled();
  await request("/management-api/printers", "POST", { name: "Kitchen" }, { passive: true });
  expect(new Headers(fetchImpl.mock.calls[1]![1].headers).has("x-waitron-live")).toBe(false);
  expect(onSuccess).toHaveBeenCalledOnce();
});

it("prefixes baseUrl, sends credentials, and resolves the parsed JSON body of a 200", async () => {
  const fetchImpl = vi.fn<FetchLike>().mockResolvedValue(jsonResponse({ ok: true }));
  const request = createRequest({ baseUrl: "https://api.test", fetchImpl });

  const out = await request<{ ok: boolean }>("/thing", "GET");

  expect(out).toEqual({ ok: true });
  expect(fetchImpl).toHaveBeenCalledWith("https://api.test/thing", {
    method: "GET",
    credentials: "include",
    signal: expect.any(AbortSignal),
  });
});

it("reports a successful request after the server accepts it", async () => {
  const onSuccess = vi.fn();
  const request = createRequest({
    fetchImpl: vi.fn<FetchLike>().mockResolvedValue(jsonResponse({ ok: true })),
    onSuccess,
  });

  await request("/management-api/staff", "GET");

  expect(onSuccess).toHaveBeenCalledWith("/management-api/staff");
});

it("resolves undefined for a 2xx with an empty body (the 204 mutation routes)", async () => {
  // The empty-body branch keys off `res.text() === ""`, NOT the status (see createRequest's header);
  // the WHATWG Response constructor forbids a body on a 204, so a 200 with an empty body exercises
  // exactly that branch.
  const fetchImpl = vi.fn<FetchLike>().mockResolvedValue(new Response("", { status: 200 }));
  const request = createRequest({ fetchImpl });

  const out = await request<void>("/logout", "DELETE");

  expect(out).toBeUndefined();
});

it("sends a JSON body under a content-type: application/json header", async () => {
  const fetchImpl = vi.fn<FetchLike>().mockResolvedValue(jsonResponse({ id: "1" }));
  const request = createRequest({ fetchImpl });

  await request("/thing", "POST", { name: "x" });

  expect(fetchImpl).toHaveBeenCalledWith("/thing", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "x" }),
  });
});

it("passes a FormData body through with NO content-type header", async () => {
  const fetchImpl = vi.fn<FetchLike>().mockResolvedValue(jsonResponse({ id: "1" }));
  const request = createRequest({ fetchImpl });
  const form = new FormData();
  form.append("file", "data");

  await request("/upload", "POST", form);

  expect(fetchImpl).toHaveBeenCalledWith("/upload", {
    method: "POST",
    credentials: "include",
    body: form,
  });
});

it("rejects with { code } read from the server's { error: { code } } envelope on a non-2xx", async () => {
  const fetchImpl = vi
    .fn<FetchLike>()
    .mockResolvedValue(jsonResponse({ error: { code: "password.invalid" } }, 401));
  const request = createRequest({ fetchImpl });

  await expect(request("/session", "POST", {})).rejects.toEqual({
    code: "password.invalid",
    status: 401,
  });
});

it("reports a rejected session before rejecting the request", async () => {
  const onError = vi.fn();
  const fetchImpl = vi
    .fn<FetchLike>()
    .mockResolvedValue(jsonResponse({ error: { code: "management_session.expired" } }, 401));
  const request = createRequest({ fetchImpl, onError });

  await expect(request("/management-api/staff", "GET")).rejects.toEqual({
    code: "management_session.expired",
    status: 401,
  });
  expect(onError).toHaveBeenCalledWith("management_session.expired");
});

it("carries the envelope's error params through on the rejection", async () => {
  const merchants = [
    { code: "M1", merchantName: "Deli One" },
    { code: "M2", merchantName: "Deli Two" },
  ];
  const fetchImpl = vi
    .fn<FetchLike>()
    .mockResolvedValue(
      jsonResponse(
        { error: { code: "payment.provider_merchant_ambiguous", params: { merchants } } },
        409,
      ),
    );
  const request = createRequest({ fetchImpl });

  await expect(
    request("/management-api/payments/providers/sumup/connect", "POST", {}),
  ).rejects.toEqual({
    code: "payment.provider_merchant_ambiguous",
    params: { merchants },
    status: 409,
  });
});

it("rejects with server.internal when a non-2xx envelope names no code", async () => {
  const fetchImpl = vi.fn<FetchLike>().mockResolvedValue(jsonResponse({}, 500));
  const request = createRequest({ fetchImpl });

  await expect(request("/thing", "GET")).rejects.toEqual({ code: "server.internal", status: 500 });
});

it("rejects with server.internal (not a parse error) when the error body is not JSON", async () => {
  // A route that is gone answers Hono's own `404 Not Found` as `text/plain`, which `res.json()`
  // throws on. An unguarded parse turns that into a SyntaxError that surfaces to the caller as a
  // network outage. The status still rides along, so a caller can tell an answered box from a dead one.
  const onError = vi.fn();
  const fetchImpl = vi
    .fn<FetchLike>()
    .mockResolvedValue(
      new Response("Not Found", { status: 404, headers: { "content-type": "text/plain" } }),
    );
  const request = createRequest({ fetchImpl, onError });

  await expect(request("/gone", "GET")).rejects.toEqual({ code: "server.internal", status: 404 });
  expect(onError).toHaveBeenCalledWith("server.internal");
});

it("rejects an answered 404 with an empty body as server.internal with its status, and reports the code", async () => {
  const onError = vi.fn();
  const fetchImpl = vi.fn<FetchLike>().mockResolvedValue(new Response(null, { status: 404 }));
  const request = createRequest({ fetchImpl, onError });

  await expect(request("/management-api/staff", "GET")).rejects.toEqual({
    code: "server.internal",
    status: 404,
  });
  expect(onError.mock.calls).toEqual([["server.internal"]]);
});

it("rejects an answered 404 with an error envelope as its code with its status, and reports the code", async () => {
  const onError = vi.fn();
  const fetchImpl = vi
    .fn<FetchLike>()
    .mockResolvedValue(jsonResponse({ error: { code: "product.not_found" } }, 404));
  const request = createRequest({ fetchImpl, onError });

  await expect(request("/management-api/products/p1", "GET")).rejects.toEqual({
    code: "product.not_found",
    status: 404,
  });
  expect(onError.mock.calls).toEqual([["product.not_found"]]);
});

it("rejects with server.internal when the body is the literal JSON null", async () => {
  // `null` is valid JSON, so the parse SUCCEEDS and reading `.error` off it would throw a TypeError
  // — the case a bare try/catch around the parse still misses.
  const fetchImpl = vi.fn<FetchLike>().mockResolvedValue(jsonResponse(null, 500));
  const request = createRequest({ fetchImpl });

  await expect(request("/thing", "GET")).rejects.toEqual({ code: "server.internal", status: 500 });
});

describe('with refusals: "envelope"', () => {
  it.each([
    [
      "a gateway's plain-text 502",
      () => new Response("Bad Gateway", { status: 502, headers: { "content-type": "text/plain" } }),
    ],
    ["an empty 504", () => new Response(null, { status: 504 })],
    ["a JSON body with no error", () => jsonResponse({ message: "upstream" }, 500)],
    ["an error that names no code", () => jsonResponse({ error: { message: "x" } }, 500)],
    ["the literal JSON null", () => jsonResponse(null, 500)],
  ])("rejects %s as connection.failed, with no status", async (_label, answer) => {
    const onError = vi.fn();
    const request = createRequest({
      fetchImpl: vi.fn<FetchLike>().mockResolvedValue(answer()),
      onError,
    });

    await expect(
      request("/api/backup/recovery-pack", "POST", {}, { refusals: "envelope" }),
    ).rejects.toEqual({ code: "connection.failed" });
    expect(onError.mock.calls).toEqual([["connection.failed"]]);
  });

  it("still rejects a refusal envelope as its code with its status and params", async () => {
    const request = createRequest({
      fetchImpl: vi
        .fn<FetchLike>()
        .mockResolvedValue(
          jsonResponse({ error: { code: "recovery.pack_invalid", params: { reason: "x" } } }, 400),
        ),
    });

    await expect(
      request("/api/backup/recovery-pack", "POST", {}, { refusals: "envelope" }),
    ).rejects.toEqual({ code: "recovery.pack_invalid", params: { reason: "x" }, status: 400 });
  });

  it("still rejects an envelope naming server.internal with its status", async () => {
    const request = createRequest({
      fetchImpl: vi
        .fn<FetchLike>()
        .mockResolvedValue(jsonResponse({ error: { code: "server.internal" } }, 500)),
    });

    await expect(
      request("/api/backup/recovery-pack", "POST", {}, { refusals: "envelope" }),
    ).rejects.toEqual({ code: "server.internal", status: 500 });
  });
});

it("defaults baseUrl to '' and fetchImpl to the global fetch", async () => {
  const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({ ok: true }));
  const request = createRequest();

  const out = await request<{ ok: boolean }>("/thing", "GET");

  expect(out).toEqual({ ok: true });
  expect(spy).toHaveBeenCalledWith("/thing", {
    method: "GET",
    credentials: "include",
    signal: expect.any(AbortSignal),
  });
});

it("reports a connection failure without pretending an HTTP response arrived", async () => {
  const onError = vi.fn();
  const request = createRequest({
    fetchImpl: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    onError,
  });
  await expect(request("/printers", "GET")).rejects.toEqual({ code: "connection.failed" });
  expect(onError).toHaveBeenCalledWith("connection.failed");
});

it('returns a file\'s bytes untouched with as: "blob"', async () => {
  // 0xD1 is `Ñ` in ISO-8859-1 and not valid UTF-8 on its own: a text decode would turn it into
  // U+FFFD, which re-encodes as three bytes, so a decoded body comes back five bytes long.
  const bytes = new Uint8Array([0x4e, 0xd1, 0x0a]);
  const onSuccess = vi.fn();
  const request = createRequest({
    fetchImpl: vi.fn<FetchLike>().mockResolvedValue(new Response(bytes, { status: 200 })),
    onSuccess,
  });

  const out = await request<Blob>("/management-api/reports/modelo-303", "GET", undefined, {
    as: "blob",
  });

  expect(out).toBeInstanceOf(Blob);
  expect([...new Uint8Array(await out.arrayBuffer())]).toEqual([0x4e, 0xd1, 0x0a]);
  expect(onSuccess).toHaveBeenCalledWith("/management-api/reports/modelo-303");
});

it('decodes a refusal the same way with as: "blob"', async () => {
  const onError = vi.fn();
  const request = createRequest({
    fetchImpl: vi
      .fn<FetchLike>()
      .mockResolvedValue(
        jsonResponse(
          { error: { code: "management.request_invalid", params: { field: "period" } } },
          400,
        ),
      ),
    onError,
  });

  await expect(
    request("/management-api/reports/modelo-303", "GET", undefined, { as: "blob" }),
  ).rejects.toEqual({
    code: "management.request_invalid",
    params: { field: "period" },
    status: 400,
  });
  expect(onError).toHaveBeenCalledWith("management.request_invalid");
});

describe('a download that keeps the server\'s file name (as: "file")', () => {
  const PATH = "/management-api/me/personal-data/export";

  function fileResponse(headers: Record<string, string>): Response {
    return new Response(new Uint8Array([0x50, 0x4b, 0x03, 0xd1]), { status: 200, headers });
  }

  async function download(headers: Record<string, string>) {
    const request = createRequest({
      fetchImpl: vi.fn<FetchLike>().mockResolvedValue(fileResponse(headers)),
    });
    return request<{ blob: Blob; fileName: string | null }>(PATH, "GET", undefined, {
      as: "file",
    });
  }

  it("resolves to the quoted file name and the body's bytes unchanged", async () => {
    const out = await download({
      "content-disposition": 'attachment; filename="marta-lopez-2026-10-05.zip"',
    });

    expect(out.fileName).toBe("marta-lopez-2026-10-05.zip");
    expect(out.blob).toBeInstanceOf(Blob);
    expect([...new Uint8Array(await out.blob.arrayBuffer())]).toEqual([0x50, 0x4b, 0x03, 0xd1]);
  });

  it("names no file when there is no Content-Disposition", async () => {
    const out = await download({});

    expect(out.fileName).toBeNull();
    expect([...new Uint8Array(await out.blob.arrayBuffer())]).toEqual([0x50, 0x4b, 0x03, 0xd1]);
  });

  it.each([
    ["the extended form", "attachment; filename*=UTF-8''x.zip"],
    ["an unquoted name", "attachment; filename=x.zip"],
    ["an inline disposition", 'inline; filename="x.zip"'],
  ])("names no file for %s", async (_label, disposition) => {
    const out = await download({ "content-disposition": disposition });

    expect(out.fileName).toBeNull();
  });

  it("decodes a refusal the same way", async () => {
    const onError = vi.fn();
    const request = createRequest({
      fetchImpl: vi
        .fn<FetchLike>()
        .mockResolvedValue(
          jsonResponse(
            { error: { code: "management.request_invalid", params: { field: "period" } } },
            400,
          ),
        ),
      onError,
    });

    await expect(request(PATH, "GET", undefined, { as: "file" })).rejects.toEqual({
      code: "management.request_invalid",
      params: { field: "period" },
      status: 400,
    });
    expect(onError).toHaveBeenCalledWith("management.request_invalid");
  });

  it("reports session activity for a download a person asked for", async () => {
    const onSuccess = vi.fn();
    const request = createRequest({
      fetchImpl: vi.fn<FetchLike>().mockResolvedValue(fileResponse({})),
      onSuccess,
    });

    await request(PATH, "GET", undefined, { as: "file" });

    expect(onSuccess).toHaveBeenCalledWith(PATH);
  });
});

describe("a download that also hands back the response headers it names (headers)", () => {
  const PATH = "/api/backup/recovery-pack";

  function packResponse(headers: Record<string, string>): Response {
    return new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46]), { status: 200, headers });
  }

  it("returns each named header's value, and null for one the answer lacks", async () => {
    const request = createRequest({
      fetchImpl: vi.fn<FetchLike>().mockResolvedValue(
        packResponse({
          "content-type": "application/pdf",
          "x-waitron-recovery-pack": "3",
          "x-other": "not asked for",
        }),
      ),
    });

    const out = await request<{
      blob: Blob;
      fileName: string | null;
      headers: Record<string, string | null>;
    }>(
      PATH,
      "POST",
      {},
      {
        as: "file",
        headers: ["X-Waitron-Recovery-Pack", "X-Waitron-Absent"],
      },
    );

    expect(out.headers).toEqual({
      "X-Waitron-Recovery-Pack": "3",
      "X-Waitron-Absent": null,
    });
    expect(out.fileName).toBeNull();
    expect([...new Uint8Array(await out.blob.arrayBuffer())]).toEqual([0x25, 0x50, 0x44, 0x46]);
  });

  it("adds no headers field to a file download that names none", async () => {
    const request = createRequest({
      fetchImpl: vi
        .fn<FetchLike>()
        .mockResolvedValue(packResponse({ "x-waitron-recovery-pack": "3" })),
    });

    const out = await request<object>(PATH, "POST", {}, { as: "file" });

    expect(Object.keys(out).sort()).toEqual(["blob", "fileName"]);
  });
});

describe("the time limit on a request", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  /** A fetch that never answers on its own, and rejects as a real fetch does when it is aborted. */
  function hangingFetch(): ReturnType<typeof vi.fn<FetchLike>> {
    return vi.fn<FetchLike>(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () =>
            reject(new DOMException("The operation was aborted.", "AbortError")),
          );
        }),
    );
  }

  /** A response whose body never finishes on its own and errors when `signal` aborts. */
  function stalledBody(status: number, signal?: AbortSignal | null): Response {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        signal?.addEventListener("abort", () =>
          controller.error(new DOMException("The operation was aborted.", "AbortError")),
        );
      },
    });
    return new Response(body, { status, headers: { "content-type": "application/json" } });
  }

  /** Settles `promise` into an inspectable record without letting a rejection go unhandled. */
  function track<T>(promise: Promise<T>): { settled?: { value?: T; error?: unknown } } {
    const record: { settled?: { value?: T; error?: unknown } } = {};
    promise.then(
      (value) => (record.settled = { value }),
      (error: unknown) => (record.settled = { error }),
    );
    return record;
  }

  it("gives up on a GET the server never answers after 30 seconds, as a read that took too long", async () => {
    const fetchImpl = hangingFetch();
    const onError = vi.fn();
    const out = track(createRequest({ fetchImpl, onError })("/management-api/staff", "GET"));

    await vi.advanceTimersByTimeAsync(29_999);
    expect(out.settled).toBeUndefined();
    expect(fetchImpl.mock.calls[0]![1].signal?.aborted).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    expect(out.settled).toEqual({ error: { code: "connection.timed_out" } });
    expect(fetchImpl.mock.calls[0]![1].signal?.aborted).toBe(true);
    expect(onError.mock.calls).toEqual([["connection.timed_out"]]);
  });

  it("does not cut off a GET answered just inside the limit", async () => {
    const fetchImpl = vi.fn<FetchLike>(
      () => new Promise((resolve) => setTimeout(() => resolve(jsonResponse({ ok: 1 })), 29_000)),
    );
    const onError = vi.fn();
    const out = track(createRequest({ fetchImpl, onError })("/management-api/staff", "GET"));

    await vi.advanceTimersByTimeAsync(29_000);
    expect(out.settled).toEqual({ value: { ok: 1 } });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(out.settled).toEqual({ value: { ok: 1 } });
    expect(onError).not.toHaveBeenCalled();
  });

  it("gives up on a GET whose answer stops part-way through its body", async () => {
    const fetchImpl = vi.fn<FetchLike>(async (_url, init) => stalledBody(200, init.signal));
    const onError = vi.fn();
    const out = track(createRequest({ fetchImpl, onError })("/management-api/staff", "GET"));

    await vi.advanceTimersByTimeAsync(30_000);
    expect(out.settled).toEqual({ error: { code: "connection.timed_out" } });
    expect(onError.mock.calls).toEqual([["connection.timed_out"]]);
  });

  it("reports a refusal whose body stops part-way as a read that took too long, not a server fault", async () => {
    const fetchImpl = vi.fn<FetchLike>(async (_url, init) => stalledBody(500, init.signal));
    const onError = vi.fn();
    const out = track(createRequest({ fetchImpl, onError })("/management-api/staff", "GET"));

    await vi.advanceTimersByTimeAsync(30_000);
    expect(out.settled).toEqual({ error: { code: "connection.timed_out" } });
    expect(onError.mock.calls).toEqual([["connection.timed_out"]]);
  });

  it("passes on a body that fails for another reason within the limit unchanged", async () => {
    const broken = new TypeError("network error");
    const body = new ReadableStream<Uint8Array>({
      start: (controller) => controller.error(broken),
    });
    const fetchImpl = vi.fn<FetchLike>(async () => new Response(body, { status: 200 }));
    const onError = vi.fn();

    await expect(
      createRequest({ fetchImpl, onError })("/management-api/staff", "GET"),
    ).rejects.toBe(broken);
    expect(onError).not.toHaveBeenCalled();
  });

  it("settles at 30 seconds even when the fetch ignores its abort signal", async () => {
    const fetchImpl = vi.fn<FetchLike>(() => new Promise<Response>(() => {}));
    const out = track(createRequest({ fetchImpl })("/management-api/staff", "GET"));

    await vi.advanceTimersByTimeAsync(30_000);
    expect(out.settled).toEqual({ error: { code: "connection.timed_out" } });
  });

  it("waits as long as a read's own limit asks before giving up", async () => {
    const fetchImpl = vi.fn<FetchLike>(
      () => new Promise((resolve) => setTimeout(() => resolve(jsonResponse({ ok: 1 })), 60_000)),
    );
    const onError = vi.fn();
    const out = track(
      createRequest({ fetchImpl, onError })(
        "/management-api/payments/readers/r-1/status",
        "GET",
        undefined,
        {
          timeLimitMs: 90_000,
        },
      ),
    );

    await vi.advanceTimersByTimeAsync(60_000);
    expect(out.settled).toEqual({ value: { ok: 1 } });
    expect(fetchImpl.mock.calls[0]![1].signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(out.settled).toEqual({ value: { ok: 1 } });
    expect(onError).not.toHaveBeenCalled();
  });

  it("gives up on a read with its own limit when that limit runs out", async () => {
    const fetchImpl = hangingFetch();
    const onError = vi.fn();
    const out = track(
      createRequest({ fetchImpl, onError })(
        "/management-api/payments/readers/r-1/status",
        "GET",
        undefined,
        {
          timeLimitMs: 90_000,
        },
      ),
    );

    await vi.advanceTimersByTimeAsync(89_999);
    expect(out.settled).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(out.settled).toEqual({ error: { code: "connection.timed_out" } });
    expect(fetchImpl.mock.calls[0]![1].signal?.aborted).toBe(true);
    expect(onError.mock.calls).toEqual([["connection.timed_out"]]);
  });

  it("still reports a fetch that fails on its own as a lost connection", async () => {
    const onError = vi.fn();
    const out = track(
      createRequest({
        fetchImpl: vi.fn<FetchLike>().mockRejectedValue(new TypeError("Failed to fetch")),
        onError,
      })("/management-api/staff", "GET"),
    );

    await vi.advanceTimersByTimeAsync(0);
    expect(out.settled).toEqual({ error: { code: "connection.failed" } });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(onError.mock.calls).toEqual([["connection.failed"]]);
  });

  it.each(["POST", "PUT", "PATCH", "DELETE"])(
    "gives up after 30 seconds on a %s the server never answers, and sends it once",
    async (method) => {
      const fetchImpl = hangingFetch();
      const out = track(createRequest({ fetchImpl })("/management-api/staff", method, { a: 1 }));

      await vi.advanceTimersByTimeAsync(29_999);
      expect(out.settled).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);
      expect(out.settled).toEqual({ error: { code: "connection.timed_out" } });
      expect(fetchImpl).toHaveBeenCalledOnce();
    },
  );

  it("gives up after 30 seconds on a send whose answer stops part-way, and sends it once", async () => {
    const fetchImpl = vi.fn<FetchLike>(async (_url, init) => stalledBody(200, init.signal));
    const out = track(createRequest({ fetchImpl })("/management-api/staff", "POST", { a: 1 }));

    await vi.advanceTimersByTimeAsync(30_000);
    expect(out.settled).toEqual({ error: { code: "connection.timed_out" } });
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it.each<[string, unknown, RequestOptions?]>([
    ["returns bytes", {}, { as: "blob" }],
    ["returns a named file", {}, { as: "file" }],
    ["uploads a file", new FormData()],
  ])("gives up after 120 seconds on a send that %s", async (_what, body, options) => {
    const fetchImpl = hangingFetch();
    const out = track(createRequest({ fetchImpl })("/management-api/file", "POST", body, options));

    await vi.advanceTimersByTimeAsync(119_999);
    expect(out.settled).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(out.settled).toEqual({ error: { code: "connection.timed_out" } });
  });

  it('puts no limit on a GET file download (as: "blob")', async () => {
    const fetchImpl = hangingFetch();
    const out = track(
      createRequest({ fetchImpl })("/management-api/reports/modelo-303", "GET", undefined, {
        as: "blob",
      }),
    );

    await vi.advanceTimersByTimeAsync(120_000);
    expect(out.settled).toBeUndefined();
    expect(fetchImpl.mock.calls[0]![1]).not.toHaveProperty("signal");
  });

  it('puts no limit on a GET file download that keeps its name (as: "file")', async () => {
    const fetchImpl = hangingFetch();
    const out = track(
      createRequest({ fetchImpl })("/management-api/me/personal-data/export", "GET", undefined, {
        as: "file",
      }),
    );

    await vi.advanceTimersByTimeAsync(120_000);
    expect(out.settled).toBeUndefined();
    expect(fetchImpl.mock.calls[0]![1]).not.toHaveProperty("signal");
  });
});
