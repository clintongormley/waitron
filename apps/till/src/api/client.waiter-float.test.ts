import { describe, expect, it, vi } from "vitest";
import { TillApi } from "./client.js";

const target = { printerId: "bar", floatId: "float" };

function apiAnswering(answer: unknown) {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(answer)));
  return { api: new TillApi("https://box.test", fetcher), fetcher };
}

function posted(path: string, body: unknown) {
  return [
    `https://box.test${path}`,
    {
      method: "POST",
      signal: expect.any(AbortSignal),
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
  ];
}

describe("waiter float client", () => {
  it("reads the signed-in waiter's float with its abort signal", async () => {
    const answer = { float: null };
    const { api, fetcher } = apiAnswering(answer);
    const stop = new AbortController();
    const { signal } = stop;
    await expect(api.readWaiterFloat({ signal })).resolves.toEqual(answer);
    expect(fetcher.mock.calls).toEqual([
      ["https://box.test/api/waiter-float", { method: "GET", credentials: "include", signal }],
    ]);
    stop.abort();
    expect(fetcher.mock.calls[0]![1]!.signal?.reason).toBe(signal.reason);
  });

  it("sends a withdrawal with its submission id and amount", async () => {
    const { api, fetcher } = apiAnswering(target);
    const body = { printerId: "bar", floatId: null, submissionId: "sub", amount: "100.00" };
    await expect(api.withdrawWaiterFloat(body)).resolves.toEqual(target);
    expect(fetcher.mock.calls).toEqual([posted("/api/waiter-float/take", body)]);
  });

  it("starts a count with its submission id", async () => {
    const answer = { count: null, printerId: "bar" };
    const { api, fetcher } = apiAnswering(answer);
    await expect(api.startWaiterFloatCount({ ...target, submissionId: "start" })).resolves.toEqual(
      answer,
    );
    expect(fetcher.mock.calls).toEqual([
      posted("/api/waiter-float/start", { ...target, submissionId: "start" }),
    ]);
  });

  it.each(["count", "recount"] as const)(
    "saves a %s on its own path with the counted amount in the body",
    async (kind) => {
      const answer = {
        count: { counted: "200.00", expected: "203.40", difference: "-3.40", recounted: false },
        summary: null,
        printerId: "bar",
        timeZone: "UTC",
      };
      const { api, fetcher } = apiAnswering(answer);
      await expect(api.saveWaiterFloatCount(target, kind, "200.00")).resolves.toEqual(answer);
      expect(fetcher.mock.calls).toEqual([
        posted(`/api/waiter-float/${kind}`, { ...target, counted: "200.00" }),
      ]);
    },
  );

  it("finishes the float", async () => {
    const answer = {
      counted: "200.00",
      expected: "203.40",
      difference: "-3.40",
      recounted: false,
      printerId: "bar",
    };
    const { api, fetcher } = apiAnswering(answer);
    await expect(api.finishWaiterFloat(target)).resolves.toEqual(answer);
    expect(fetcher.mock.calls).toEqual([posted("/api/waiter-float/finish", target)]);
  });
});
