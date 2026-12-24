import { afterEach, expect, it, vi } from "vitest";
import { sendCollection } from "./collection-send.js";

const basket = {
  collection: { at: null, name: "Sam", email: "sam@example.org", language: "en" },
  dishes: [{ menuItemId: "soup", quantity: 1 }],
};
const order = { workingOrderId: "one", orderKey: "private" };

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  sessionStorage.removeItem("collection-pending");
  sessionStorage.removeItem("collection-order-key");
});

it("resumes the exact unanswered order from this tab and forgets contact after success", async () => {
  const post = vi
    .spyOn(window, "fetch")
    .mockRejectedValueOnce(new TypeError("lost reply"))
    .mockResolvedValueOnce(Response.json(order));
  await expect(sendCollection(basket)).rejects.toThrow();
  const body = post.mock.calls[0]![1]!.body as string;
  expect(JSON.parse(body)).toEqual({ ...basket, submissionId: expect.any(String) });
  expect(sessionStorage.getItem("collection-pending")).toBe(body);
  expect(await sendCollection()).toEqual(order);
  expect(post.mock.calls[1]![1]!.body).toBe(body);
  expect(sessionStorage.getItem("collection-pending")).toBeNull();
  expect(await sendCollection()).toBeNull();
  expect(post).toHaveBeenCalledTimes(2);
});

it("ends a hanging send and retries the same order", async () => {
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => timeout(ms === 10000 ? 1 : ms));
  const post = vi
    .spyOn(window, "fetch")
    .mockImplementationOnce(
      (_, init) =>
        new Promise((_, reject) => {
          const signal = init?.signal;
          if (!signal) throw new Error("Unbounded send");
          signal.addEventListener("abort", () => reject(signal.reason));
        }),
    )
    .mockResolvedValueOnce(Response.json(order));
  await expect(sendCollection(basket)).rejects.toMatchObject({ name: "TimeoutError" });
  expect(await sendCollection()).toEqual(order);
  expect(post.mock.calls[1]![1]!.body).toBe(post.mock.calls[0]![1]!.body);
});

function limited(seconds: string | null) {
  return new Response(null, {
    status: 429,
    headers: seconds === null ? {} : { "Retry-After": seconds },
  });
}

it("waits the requested seconds up to a minute in total before returning the order", async () => {
  vi.useFakeTimers();
  const post = vi
    .spyOn(window, "fetch")
    .mockResolvedValueOnce(limited("10"))
    .mockResolvedValueOnce(limited("50"))
    .mockResolvedValueOnce(Response.json(order));
  const pending = sendCollection(basket);
  await vi.advanceTimersByTimeAsync(9999);
  expect(post).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(50000);
  expect(post).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1);
  expect(await pending).toEqual(order);
  expect(new Set(post.mock.calls.map(([, init]) => init!.body)).size).toBe(1);
});

it.each(["61", "0", "1.5", "Wed, 23 Dec 2026 22:00:00 GMT", null, "50"])(
  "stops automatic retries for %s beyond the wait budget or outside whole seconds",
  async (header) => {
    vi.useFakeTimers();
    const post = vi.spyOn(window, "fetch");
    if (header === "50") post.mockResolvedValueOnce(limited("50"));
    post.mockResolvedValueOnce(limited(header)).mockResolvedValueOnce(Response.json(order));
    const failed = expect(sendCollection(basket)).rejects.toThrow();
    await vi.runAllTimersAsync();
    await failed;
    expect(await sendCollection(basket)).toEqual(order);
    expect(post.mock.calls.at(-1)![1]!.body).toBe(post.mock.calls[0]![1]!.body);
  },
);

it("keeps an uncertain order through an outage or incomplete reply until a definite refusal", async () => {
  const refusal = Response.json({ error: { code: "order.changed" } }, { status: 409 });
  const post = vi
    .spyOn(window, "fetch")
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ workingOrderId: "one" }))
    .mockResolvedValueOnce(refusal)
    .mockResolvedValueOnce(Response.json(order));
  await expect(sendCollection(basket)).rejects.toThrow();
  await expect(sendCollection()).rejects.toThrow();
  await expect(sendCollection()).rejects.toBe(refusal);
  expect(new Set(post.mock.calls.map(([, init]) => init!.body)).size).toBe(1);
  expect(await sendCollection()).toBeNull();
  expect(await sendCollection(basket)).toEqual(order);
  expect(post.mock.calls.at(-1)![1]!.body).not.toBe(post.mock.calls[0]![1]!.body);
});

it("keeps only the private key for checkout return and retries an unusable key", async () => {
  const post = vi
    .spyOn(window, "fetch")
    .mockResolvedValueOnce(Response.json({ orderKey: true }))
    .mockResolvedValueOnce(Response.json({ ...order, ...basket }));
  await expect(sendCollection(basket)).rejects.toThrow();
  expect(sessionStorage.getItem("collection-order-key")).toBeNull();
  await sendCollection();
  expect(post.mock.calls[1]![1]!.body).toBe(post.mock.calls[0]![1]!.body);
  expect(sessionStorage.getItem("collection-order-key")).toBe(order.orderKey);
  expect(sessionStorage.getItem("collection-pending")).toBeNull();
});

it.each([401, 403, 404])("keeps the same order after a lost reply and a %i retry", async (code) => {
  const post = vi
    .spyOn(window, "fetch")
    .mockRejectedValueOnce(new TypeError("lost"))
    .mockResolvedValueOnce(new Response(null, { status: code }))
    .mockResolvedValueOnce(Response.json(order));
  await expect(sendCollection(basket)).rejects.toThrow();
  await expect(sendCollection()).rejects.toBeInstanceOf(Response);
  expect(await sendCollection()).toEqual(order);
  expect(new Set(post.mock.calls.map(([, init]) => init!.body)).size).toBe(1);
});

it.each([401, 403, 404, 413])("ends retries on a definite %i refusal", async (statusCode) => {
  const refusal = new Response(null, { status: statusCode });
  const post = vi.spyOn(window, "fetch").mockResolvedValue(refusal);
  await expect(sendCollection(basket)).rejects.toBe(refusal);
  expect(await sendCollection()).toBeNull();
  expect(post).toHaveBeenCalledTimes(1);
});

it("stops a delayed retry five minutes after the first press", async () => {
  vi.useFakeTimers();
  const post = vi
    .spyOn(window, "fetch")
    .mockResolvedValueOnce(limited("10"))
    .mockResolvedValue(Response.json(order));
  const pending = expect(sendCollection(basket)).rejects.toThrow();
  await vi.advanceTimersByTimeAsync(0);
  vi.setSystemTime(Date.now() + 290000);
  await vi.advanceTimersByTimeAsync(10000);
  await pending;
  expect(post).toHaveBeenCalledTimes(1);
});
