import { expect, it, vi } from "vitest";
import { createRequest, type DashboardRequest } from "@waitron/dashboard-kit";
import { createFreshSignInGate } from "./fresh-sign-in.js";

const refusal = { code: "management_session.proof_required", status: 400 };
const pending = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

it("shares one prompt and retries each original request once with its original body", async () => {
  const answer = pending<boolean>();
  const prompt = vi.fn(() => answer.promise);
  const calls: unknown[] = [];
  const seen = new Set<string>();
  const late = pending<void>();
  const request: DashboardRequest = async <T>(path: string, method: string, body?: unknown) => {
    calls.push([path, method, structuredClone(body)]);
    if (path === "/late" && !seen.has(path)) await late.promise;
    if (!seen.has(path)) {
      seen.add(path);
      throw refusal;
    }
    return path as T;
  };
  const gate = createFreshSignInGate({ sessionGeneration: () => 0, prompt });
  const wrapped = gate.wrap(request);
  const body = { selection: [1] };
  const a = wrapped("/a", "POST", body);
  const b = wrapped("/b", "GET");
  const c = wrapped("/late", "GET");
  void c.catch(() => {});
  void a.catch(() => {});
  void b.catch(() => {});
  await vi.waitFor(() => expect(prompt).toHaveBeenCalledTimes(1));
  expect(prompt).toHaveBeenCalledWith(expect.any(AbortSignal), { allowRecoveryCode: true });
  body.selection.push(2);
  answer.resolve(true);
  expect(await Promise.all([a, b])).toEqual(["/a", "/b"]);
  late.resolve();
  expect(await c).toBe("/late");
  expect(prompt).toHaveBeenCalledTimes(1);
  expect(calls).toEqual([
    ["/a", "POST", { selection: [1] }],
    ["/b", "GET", undefined],
    ["/late", "GET", undefined],
    ["/a", "POST", { selection: [1] }],
    ["/b", "GET", undefined],
    ["/late", "GET", undefined],
  ]);
});

it.each(["cancel", "abort", "sign-out", "late-refusal", "passive"])(
  "does not replay after %s",
  async (kind) => {
    let generation = 0;
    const answer = pending<boolean>();
    const first = pending<void>();
    const prompt = vi.fn(() => answer.promise);
    const raw = vi.fn(async () => {
      if (kind === "late-refusal") await first.promise;
      throw refusal;
    });
    const gate = createFreshSignInGate({ sessionGeneration: () => generation, prompt });
    const signal = new AbortController();
    const result = gate
      .wrap(raw as DashboardRequest)("/a", "GET", undefined, {
        signal: signal.signal,
        passive: kind === "passive",
      })
      .catch((e: unknown) => e);
    if (kind === "late-refusal") {
      generation++;
      first.resolve();
    } else if (kind !== "passive") {
      await vi.waitFor(() => expect(prompt).toHaveBeenCalledTimes(1));
      if (kind === "abort") signal.abort();
      else if (kind === "sign-out") {
        generation++;
        gate.cancel();
      } else answer.resolve(false);
    }
    expect(await result).toBe(refusal);
    expect(raw).toHaveBeenCalledTimes(1);
    expect(prompt).toHaveBeenCalledTimes(kind === "late-refusal" || kind === "passive" ? 0 : 1);
  },
);

it("a second proof refusal is returned without another prompt", async () => {
  const prompt = vi.fn(async () => true);
  const raw = vi.fn(async () => {
    throw refusal;
  });
  const gate = createFreshSignInGate({ sessionGeneration: () => 0, prompt });
  await expect(gate.wrap(raw as DashboardRequest)("/a", "POST")).rejects.toBe(refusal);
  expect(prompt).toHaveBeenCalledTimes(1);
  expect(raw).toHaveBeenCalledTimes(2);
});

it.each([
  ["/api/box/shutdown", { allowRecoveryCode: false, passwordOnly: true }],
  ["/api/box/go-live", { allowRecoveryCode: false, goLive: true }],
  ["/api/box/go-live/clock/challenge", { allowRecoveryCode: false, goLive: true }],
  ["/api/box/go-live/clock/confirm", { allowRecoveryCode: false, goLive: true }],
  ["/api/box/go-live/clock/set", { allowRecoveryCode: false, goLive: true }],
])("asks again for %s over an easier prompt, and then shares it", async (strict, context) => {
  const genericAnswer = pending<boolean>();
  const passwordAnswer = pending<boolean>();
  const prompt = vi
    .fn()
    .mockReturnValueOnce(genericAnswer.promise)
    .mockReturnValueOnce(passwordAnswer.promise);
  let usedPassword = false;
  const raw: DashboardRequest = async <T>(path: string) => {
    if (path === "/other" || !usedPassword) throw refusal;
    return "started" as T;
  };
  const request = createFreshSignInGate({ sessionGeneration: () => 0, prompt }).wrap(raw);
  const other = request("/other", "POST").catch((error: unknown) => error);
  await vi.waitFor(() => expect(prompt).toHaveBeenCalledTimes(1));
  const shutdown = request(strict, "POST").catch((error: unknown) => error);
  try {
    await expect.poll(() => prompt.mock.calls[1]?.[1]).toEqual(context);
    const easier = request("/easier", "POST").catch((error: unknown) => error);
    await new Promise((asked) => setTimeout(asked));
    usedPassword = true;
    passwordAnswer.resolve(true);
    expect(await Promise.all([shutdown, easier])).toEqual(["started", "started"]);
    expect(prompt).toHaveBeenCalledTimes(2);
  } finally {
    genericAnswer.resolve(false);
    passwordAnswer.resolve(false);
  }
  expect(await other).toBe(refusal);
});

it.each([
  ["/other", "/api/box/go-live", 2],
  ["/management-api/handover", "/api/box/shutdown", 2],
  ["/management-api/handover", "/api/box/go-live", 1],
  ["/api/box/go-live", "/other", 1],
  ["/api/box/shutdown", "/api/box/go-live", 1],
])(
  "a proof given for %s, before %s was refused: %s prompts in all",
  async (first, late, prompts) => {
    const prompt = vi.fn(async () => true);
    const refuseLate = pending<void>();
    const refused = new Set<string>();
    const request = createFreshSignInGate({ sessionGeneration: () => 0, prompt }).wrap(
      async <T>(path: string) => {
        if (path === late) await refuseLate.promise;
        if (refused.size === refused.add(path).size) return path as T;
        throw refusal;
      },
    );
    const second = request(late, "POST");
    expect(await request(first, "POST")).toBe(first);
    refuseLate.resolve();
    expect(await second).toBe(late);
    expect(prompt).toHaveBeenCalledTimes(prompts);
  },
);

it("each GET attempt owns its deadline; waiting for a person has none", async () => {
  vi.useFakeTimers();
  try {
    const answer = pending<boolean>();
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: refusal }), { status: 400 }))
      .mockResolvedValueOnce(new Response('"done"'));
    const prompt = vi.fn(() => answer.promise);
    const gate = createFreshSignInGate({ sessionGeneration: () => 0, prompt });
    const result = gate.wrap(createRequest({ fetchImpl }))("/key", "GET");
    await vi.waitFor(() => expect(prompt).toHaveBeenCalledTimes(1));
    await vi.advanceTimersByTimeAsync(60_000);
    answer.resolve(true);
    expect(await result).toBe("done");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

it.each([
  ["/management-api/handover", false],
  ["/management-api/box-joins/66666666-6666-4666-8666-666666666666/check", false],
  ["/management-api/box-joins/66666666-6666-4666-8666-666666666666/approve", false],
  ["/management-api/box-joins/66666666-6666-4666-8666-666666666666/check/x", true],
  ["/management-api/servers/66666666-6666-4666-8666-666666666666/remove", true],
])("asks for a fresh sign-in on %s with a recovery code allowed: %s", async (path, allowed) => {
  const prompt = vi.fn(async () => false);
  const request: DashboardRequest = async () => {
    throw refusal;
  };
  const gate = createFreshSignInGate({ sessionGeneration: () => 0, prompt });
  await expect(gate.wrap(request)(path, "POST")).rejects.toBe(refusal);
  expect(prompt).toHaveBeenCalledWith(expect.any(AbortSignal), { allowRecoveryCode: allowed });
});

it("sends an uploaded file again after the sign-in, unchanged by later edits to the form", async () => {
  const sent: unknown[] = [];
  const request = async (_path: string, _method: string, body?: unknown) => {
    const { name, file } = Object.fromEntries(body as FormData) as { name: string; file: File };
    sent.push([name, file.name, await file.text()]);
    if (sent.length === 1) throw refusal;
    return "saved";
  };
  const gate = createFreshSignInGate({ sessionGeneration: () => 0, prompt: async () => true });
  const form = new FormData();
  form.append("name", "Logo");
  form.append("file", new File(["picture"], "logo.png"));
  const saved = gate.wrap(request as DashboardRequest)("/logo", "POST", form);
  form.set("name", "Later");
  form.set("file", new File(["other"], "later.png"));
  expect(await saved).toBe("saved");
  expect(sent).toEqual([
    ["Logo", "logo.png", "picture"],
    ["Logo", "logo.png", "picture"],
  ]);
});
