import { expect, it, vi } from "vitest";
import { DashboardApi } from "./client.js";

const draft = {
  kind: "variant" as const,
  parent: "Soup",
  staffName: "Large",
  category: null,
  names: { en: "Large", es: "" },
};

it("posts an unsaved variant and returns its private names", async () => {
  const calls: unknown[] = [];
  const reply = { names: { es: "Large ES" } };
  const api = new DashboardApi("", async (url, init) => {
    calls.push([url, init?.method, init?.body]);
    return Response.json(reply);
  });
  expect(await api.suggestDraftNames(draft, new AbortController().signal)).toEqual(reply);
  expect(calls).toEqual([
    ["/management-api/content-suggestions/item", "POST", JSON.stringify(draft)],
  ]);
});

it.each(["close", "timeout"])("stops a waiting draft on %s", async (end) => {
  vi.useFakeTimers();
  try {
    let transport: AbortSignal | null | undefined;
    const api = new DashboardApi("", async (_, init) => {
      transport = init?.signal;
      return new Promise<Response>(() => {});
    });
    const window = new AbortController();
    const result = api.suggestDraftNames(draft, window.signal).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(599_999);
    expect(transport?.aborted).toBe(false);
    if (end === "close") window.abort();
    else await vi.advanceTimersByTimeAsync(1);
    expect(transport?.aborted).toBe(true);
    expect(await result).toMatchObject({
      code: end === "close" ? "connection.cancelled" : "connection.timed_out",
    });
  } finally {
    vi.useRealTimers();
  }
});
