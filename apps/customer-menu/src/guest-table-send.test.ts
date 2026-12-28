import { awaitingChoice, billKey, chooseOwn, clearChoice } from "./guest-first-order.js";
import * as orders from "./guest-table-send.js";
import { afterEach, expect, it, vi } from "vitest";
import { postCollection } from "./collection-checkout.js";

afterEach(() => {
  clearChoice();
  sessionStorage.removeItem(billKey());
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("does not send again when a rate limit wait reaches the five-minute boundary", async () => {
  vi.useFakeTimers();
  const post = vi
    .spyOn(window, "fetch")
    .mockResolvedValueOnce(new Response(null, { status: 429, headers: { "Retry-After": "10" } }))
    .mockResolvedValueOnce(Response.json({}));
  const request = postCollection("/_order/api/orders", "{}", "pass", {
    language: "gl",
    retryUntil: Date.now() + 10000,
  });
  const result = request.catch(() => null);
  await vi.advanceTimersByTimeAsync(10000);
  expect(post).toHaveBeenCalledTimes(1);
  expect(await result).toBeNull();
  expect(new Headers(post.mock.calls[0]![1]?.headers).get("Accept-Language")).toBe("gl");
});

const input = {
  pass: "original",
  language: "ca",
  basket: {
    table: { bill: { billId: "one" }, party: { guests: 2, allergies: [] } },
    dishes: [{ key: "1" }],
  },
};
const accepted = { table: { name: "Patio" }, lineIds: ["one"] };
afterEach(() => sessionStorage.removeItem("guest-send:" + location.pathname));

it("retains the first tap across a lost reply, reload and explicit retry after five minutes", async () => {
  vi.useFakeTimers();
  const post = vi
    .spyOn(window, "fetch")
    .mockRejectedValueOnce(new TypeError("lost"))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json(accepted));
  const first = orders.sendTableOrder(input);
  const second = orders.sendTableOrder(input);
  expect(post).toHaveBeenCalledTimes(1);
  const body = String(post.mock.calls[0]![1]?.body);
  expect(JSON.parse(body)).toEqual({
    ...input.basket,
    submissionId: expect.stringMatching(/^[a-f0-9-]{36}$/),
  });
  await vi.advanceTimersByTimeAsync(1000);
  expect(post).toHaveBeenCalledTimes(2);
  vi.setSystemTime(Date.now() + 299000);
  await vi.advanceTimersByTimeAsync(2000);
  expect(await first).toBeNull();
  expect(await second).toBeNull();
  expect(await orders.sendTableOrder()).toBeNull();
  expect(post).toHaveBeenCalledTimes(2);
  expect(orders.pendingTableOrder()?.body).toBe(body);
  expect(await orders.sendTableOrder({ ...input, pass: "new" })).toEqual(accepted);
  for (const [url, init] of post.mock.calls) {
    expect(url).toBe("/_order/api/orders");
    expect(init?.body).toBe(body);
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer original");
  }
  expect(orders.pendingTableOrder()).toBeNull();
});

it.each([
  [401, "pass.invalid"],
  [409, "order.changed"],
  [410, "visit.ended"],
  [400, "request.invalid"],
] as const)("releases the submission on %s with a definite refusal", async (statusCode, code) => {
  const refusal = Response.json(
    { error: { code, params: { field: "table" } } },
    { status: statusCode },
  );
  vi.spyOn(window, "fetch").mockResolvedValueOnce(refusal);
  await expect(orders.sendTableOrder(input)).rejects.toBe(refusal);
  expect(orders.pendingTableOrder()).toBeNull();
});

it.each(["headers", "body"])(
  "backs off after a silent request (%s) and a fieldless 400 before accepting the same order",
  async (stall) => {
    vi.useFakeTimers();
    vi.spyOn(AbortSignal, "timeout").mockImplementationOnce((ms) => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(), ms);
      return controller.signal;
    });
    const post = vi
      .spyOn(window, "fetch")
      .mockImplementationOnce(async (_url, init) => {
        const signal = init!.signal!;
        if (stall === "body")
          return new Response(
            new ReadableStream({
              start(controller) {
                signal.addEventListener("abort", () => controller.error(signal.reason));
              },
            }),
          );
        return new Promise<Response>((_, reject) =>
          signal.addEventListener("abort", () => reject(signal.reason)),
        );
      })
      .mockResolvedValueOnce(Response.json({ error: { code: "request.invalid" } }, { status: 400 }))
      .mockResolvedValueOnce(Response.json(accepted));
    const request = orders.sendTableOrder(input);
    await vi.advanceTimersByTimeAsync(10000);
    await vi.waitFor(() => expect(vi.getTimerCount()).toBe(1));
    await vi.advanceTimersByTimeAsync(1000);
    await vi.waitFor(() => expect(vi.getTimerCount()).toBe(1));
    expect(post).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(2000);
    expect(await request).toEqual(accepted);
    expect(post.mock.calls[2]![1]?.body).toBe(post.mock.calls[0]![1]?.body);
  },
);

it("requires another press even after reload for a wait above one minute", async () => {
  const post = vi
    .spyOn(window, "fetch")
    .mockResolvedValueOnce(new Response(null, { status: 429, headers: { "Retry-After": "61" } }))
    .mockResolvedValueOnce(Response.json(accepted));
  expect(await orders.sendTableOrder(input)).toBeNull();
  expect(post).toHaveBeenCalledTimes(1);
  expect(await orders.sendTableOrder()).toBeNull();
  expect(await orders.sendTableOrder(input)).toEqual(accepted);
  expect(post.mock.calls[1]![1]?.body).toBe(post.mock.calls[0]![1]?.body);
});

it("returns control within thirty seconds but can still recover the same order on reload", async () => {
  vi.useFakeTimers();
  const post = vi.spyOn(window, "fetch").mockRejectedValue(new TypeError("offline"));
  let waiting = false;
  const first = orders.sendTableOrder(input).then((reply) => {
    waiting = reply === null;
  });
  await vi.advanceTimersByTimeAsync(30000);
  expect(waiting).toBe(true);
  await first;
  post.mockResolvedValue(Response.json(accepted));
  expect(await orders.sendTableOrder()).toEqual(accepted);
  expect(post.mock.calls.at(-1)![1]!.body).toBe(post.mock.calls[0]![1]!.body);
});

it("sends nothing on a retry with no order waiting", async () => {
  const post = vi.spyOn(window, "fetch").mockResolvedValue(Response.json(accepted));
  expect(await orders.sendTableOrder("retry")).toBeNull();
  expect(post).not.toHaveBeenCalled();
});

it("keeps a waiting order and checks its saved decision after the retry window instead of sending again", async () => {
  vi.useFakeTimers();
  const submissionId = crypto.randomUUID();
  vi.spyOn(crypto, "randomUUID").mockReturnValue(submissionId);
  const request = vi
    .spyOn(window, "fetch")
    .mockResolvedValueOnce(Response.json({ state: "waiting", submissionId }))
    .mockResolvedValueOnce(Response.json({ state: "sent", submissionId, billId: "placed" }));
  const first = orders.sendTableOrder(input);
  await vi.advanceTimersByTimeAsync(31000);
  expect(await first).toBeNull();
  expect(request).toHaveBeenCalledTimes(1);
  const saved = orders.pendingTableOrder();
  expect(saved?.waiting).toBe(submissionId);
  expect(JSON.parse(saved!.body)).toEqual({ ...input.basket, submissionId });
  await vi.advanceTimersByTimeAsync(300000);
  expect(await orders.sendTableOrder("retry")).toBeNull();
  expect(request).toHaveBeenCalledTimes(1);
  expect(await orders.tableDecision()).toEqual({ state: "sent", submissionId, billId: "placed" });
  expect(sessionStorage.getItem(billKey())).toBe("original:placed");
  const [url, init] = request.mock.calls[1]!;
  expect(url).toBe("/_order/api/orders/" + submissionId);
  expect(init?.method ?? "GET").toBe("GET");
  expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer original");
  expect(orders.pendingTableOrder()).toBeNull();
});

it.each(["withdrawn", "declined", "refused", "sent"])(
  "takes back only the saved order and honours the box's %s answer",
  async (state) => {
    const submissionId = crypto.randomUUID();
    sessionStorage.setItem(
      "guest-send:" + location.pathname,
      JSON.stringify({
        waiting: submissionId,
        pass: input.pass,
        language: input.language,
        body: JSON.stringify({ ...input.basket, submissionId }),
      }),
    );
    const answer = {
      state,
      submissionId,
      ...(state === "sent" ? { billId: "placed" } : {}),
      ...(state === "refused" ? { reason: "order.changed" } : {}),
    };
    const request = vi
      .spyOn(window, "fetch")
      .mockResolvedValueOnce(Response.json({ ...answer, submissionId: "other" }))
      .mockResolvedValueOnce(Response.json(answer));
    await expect(orders.tableDecision()).rejects.toThrow();
    expect(orders.pendingTableOrder()?.waiting).toBe(submissionId);
    expect(sessionStorage.getItem(billKey())).toBeNull();
    expect(await orders.tableDecision("withdraw")).toEqual(answer);
    expect(sessionStorage.getItem(billKey())).toBe(state === "sent" ? "original:placed" : null);
    const [url, init] = request.mock.calls[1]!;
    expect(url).toBe("/_order/api/orders/" + submissionId + "/withdraw");
    expect(init).toMatchObject({ method: "POST", body: "{}" });
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer original");
    expect(orders.pendingTableOrder()).toBeNull();
  },
);

it("ignores an earlier check when a new order is waiting", async () => {
  const key = "guest-send:" + location.pathname;
  sessionStorage.setItem(key, JSON.stringify({ waiting: "first" }));
  vi.spyOn(window, "fetch").mockResolvedValue(
    Response.json({ state: "sent", submissionId: "first", billId: "old" }),
  );
  const late = orders.tableDecision();
  sessionStorage.setItem(key, JSON.stringify({ waiting: "second" }));
  await expect(late).rejects.toThrow();
  expect(sessionStorage.getItem(billKey())).toBeNull();
  expect(orders.pendingTableOrder()?.waiting).toBe("second");
});

it("shows a newer waiter reply even when the previous read saved the bill", async () => {
  const { followTable } = await import("./guest-table.js");
  const show = vi.fn();
  const table = followTable(Promise.resolve("signed"), "en", show, () => false);
  const signal = new AbortController().signal;
  const bill = { billId: "first" };
  const latest = { bill, bills: [bill], call: "coming" };
  vi.spyOn(window, "fetch")
    .mockResolvedValueOnce(Response.json({ ...latest, call: "none" }))
    .mockImplementationOnce(async () => {
      await first;
      return Response.json(latest);
    });
  const first = table.refresh(signal);
  const second = table.refresh(signal);
  await first;
  expect(sessionStorage.getItem(billKey())).toBe("signed:first");
  await second;
  expect(show).toHaveBeenLastCalledWith(latest, false);
});

it.each([true, false])("clears the choice after acceptance (switched: %s)", async (switchBill) => {
  const submissionId = crypto.randomUUID();
  vi.spyOn(crypto, "randomUUID").mockReturnValue(submissionId);
  vi.spyOn(window, "fetch")
    .mockResolvedValueOnce(Response.json({ state: "waiting", submissionId }))
    .mockResolvedValueOnce(Response.json({ state: "sent", submissionId, billId: "placed" }));
  const name = switchBill ? "Sam" : null;
  if (name) chooseOwn(input.pass, name);
  else sessionStorage.setItem(billKey(), "original:paid");
  const table = { bill: { newBill: { name, knownSeated: true } } };
  await orders.sendTableOrder({ ...input, basket: { ...input.basket, table } });
  if (switchBill) {
    chooseOwn(input.pass);
    sessionStorage.setItem(billKey(), "original:other");
  }
  await orders.tableDecision();
  expect(awaitingChoice(input.pass)).toBeUndefined();
  expect(sessionStorage.getItem(billKey())).toBe(switchBill ? "original:other" : "original:placed");
});

it.each(["pay", "waiting"])(
  "keeps the same order through %s until the guest withdraws it",
  async (state) => {
    vi.useFakeTimers();
    const submissionId = crypto.randomUUID();
    vi.spyOn(crypto, "randomUUID").mockReturnValue(submissionId);
    const pay = { state: "pay", submissionId };
    const request = vi
      .spyOn(window, "fetch")
      .mockResolvedValueOnce(Response.json(state === "pay" ? pay : { state, submissionId }))
      .mockResolvedValueOnce(Response.json(pay))
      .mockResolvedValueOnce(Response.json({ state: "withdrawn", submissionId }));
    const first = orders.sendTableOrder(input);
    await vi.advanceTimersByTimeAsync(31000);
    expect(await first).toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
    expect(orders.pendingTableOrder()?.waiting).toBe(submissionId);
    expect(await orders.tableDecision("withdraw")).toEqual(pay);
    expect(request.mock.calls[1]![0]).toBe("/_order/api/orders/" + submissionId + "/withdraw");
    expect(orders.pendingTableOrder()?.waiting).toBe(submissionId);
    expect(await orders.tableDecision("withdraw", true)).toEqual({
      state: "withdrawn",
      submissionId,
    });
    expect(request.mock.calls[2]![0]).toBe("/_order/api/orders/" + submissionId + "/withdraw");
    expect(JSON.parse(String(request.mock.calls[2]![1]?.body))).toEqual({ approved: true });
    expect(orders.pendingTableOrder()).toBeNull();
  },
);

it.each(["pay", "expired"])(
  "discards a late %s reply for the same order during review",
  async (old) => {
    const key = "guest-send:" + location.pathname;
    const submissionId = "first";
    sessionStorage.setItem(key, JSON.stringify({ waiting: submissionId, payable: true }));
    let release!: (response: Response) => void;
    const delayed = new Promise<Response>((resolve) => {
      release = resolve;
    });
    vi.spyOn(window, "fetch")
      .mockReturnValueOnce(delayed)
      .mockResolvedValueOnce(Response.json({ submissionId, state: "waiting" }));
    const late = orders.tableDecision();
    await orders.tableDecision();
    release(
      old === "pay"
        ? Response.json({ submissionId, state: "pay" })
        : new Response(null, { status: 410 }),
    );
    await expect(late).rejects.toBeInstanceOf(Error);
    expect(orders.pendingTableOrder()?.payable).toBe(false);
    sessionStorage.removeItem(key);
  },
);

it("uses the first answer while another check of the same order is still in flight", async () => {
  const key = "guest-send:" + location.pathname;
  const submissionId = "first";
  sessionStorage.setItem(key, JSON.stringify({ waiting: submissionId }));
  vi.spyOn(window, "fetch")
    .mockResolvedValueOnce(Response.json({ submissionId, state: "pay" }))
    .mockResolvedValueOnce(Response.json({ submissionId, state: "withdrawn" }));
  const first = orders.tableDecision();
  const next = orders.tableDecision();
  await expect(first).resolves.toMatchObject({ state: "pay" });
  await expect(next).resolves.toMatchObject({ state: "withdrawn" });
});

it.each([true, false])(
  "updates rows quietly at the same total (free dish removed: %s)",
  async (free) => {
    const key = "guest-send:" + location.pathname;
    const prices = free ? ["14.00"] : ["6.00", "8.00"];
    const lines = prices.map((price, i) => ({ key: String(i), price }));
    const rows = free
      ? [{ price: "14.00" }, { price: "0.00", name: "Bread", count: 1 }]
      : [{ price: "7.00" }, { price: "7.00" }];
    const summary = { needsWaiter: true, total: "14.00", rows };
    const body = JSON.stringify({ dishes: [{ key: "0" }, { key: "1" }] });
    sessionStorage.setItem(key, JSON.stringify({ waiting: "id", payable: true, summary, body }));
    vi.spyOn(window, "fetch").mockResolvedValue(
      Response.json({
        submissionId: "id",
        state: "pay",
        revision: { total: summary.total, lines },
      }),
    );
    const { updated } = await orders.tableDecision();
    expect(updated?.rows).toMatchObject(lines);
    expect(orders.orderChanges(updated, { priceChanged: "Changed" }, "en").price).toBeUndefined();
    sessionStorage.removeItem(key);
  },
);
