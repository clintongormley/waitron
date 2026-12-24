import { expect, it, onTestFinished, vi } from "vitest";
import { followTable } from "./guest-table.js";

it("retries a lost cancellation only for its visit, then reads the live bill after replay", async () => {
  const pass = crypto.randomUUID();
  const dish = { lineId: "line", billId: "bill", change: { kind: "cancel" } } as const;
  const signal = new AbortController().signal;
  const show = vi.fn();
  const open = (token = pass) =>
    followTable(Promise.resolve(token), "en", show, () => false).refresh;
  const live = { bills: [], table: { name: "Window" } };
  const writes: RequestInit[] = [];
  const fetcher = vi.spyOn(window, "fetch").mockImplementation(async (url, init) => {
    if (url !== "/_order/api/dishes/line") return Response.json(live);
    writes.push(init!);
    if (writes.length === 1) throw new TypeError("lost reply");
    if (writes.length === 2) return Response.json({ error: { code: "limited" } }, { status: 429 });
    return Response.json({ table: { ...live, table: { name: "Old" } } });
  });
  onTestFinished(() => {
    fetcher.mockRestore();
    sessionStorage.removeItem("guest-dish:" + pass);
  });
  const refresh = open();
  await refresh(signal);
  await refresh(signal, undefined, undefined, dish);
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({ method: "POST", headers: { Authorization: "Bearer " + pass } });
  expect(JSON.parse(String(writes[0]!.body))).toEqual({
    submissionId: expect.stringMatching(/^[a-f0-9-]{36}$/),
    billId: "bill",
    change: dish.change,
  });
  await refresh(signal);
  await open(crypto.randomUUID())(signal);
  expect(writes).toHaveLength(1);
  await open()(signal);
  expect(sessionStorage.getItem("guest-dish:" + pass)).toBeTruthy();
  await open()(signal);
  expect(writes).toEqual([writes[0], writes[0], writes[0]]);
  expect(show).toHaveBeenLastCalledWith(live, false);
  await open()(signal);
  expect(writes).toHaveLength(3);
});

it("reports a refused edit once and does not retry it on the next bill read", async () => {
  const pass = crypto.randomUUID();
  const result = vi.fn();
  const refresh = followTable(Promise.resolve(pass), "en", vi.fn(), () => false, result).refresh;
  const signal = new AbortController().signal;
  let answer!: (response: Response) => void;
  const reply = new Promise<Response>((resolve) => {
    answer = resolve;
  });
  const fetcher = vi.spyOn(window, "fetch").mockImplementation(async (url) => {
    if (url === "/_order/api/dishes/line") return reply;
    if (url === "/_order/api/call") return Response.json({ table: { bills: [], call: "calling" } });
    return Response.json({ bills: [] });
  });
  onTestFinished(() => {
    fetcher.mockRestore();
    sessionStorage.removeItem("guest-dish:" + pass);
  });
  await refresh(signal);
  const editing = refresh(signal, undefined, undefined, {
    lineId: "line",
    billId: "bill",
    change: {
      kind: "edit",
      quantity: 1,
      options: [],
      extras: [],
      expectedPrice: "2.00",
      courseId: null,
    },
  });
  await expect.poll(() => fetcher.mock.calls.at(-1)?.[0]).toBe("/_order/api/dishes/line");
  await refresh(signal, undefined, "waiter");
  answer(Response.json({ error: { code: "dish.started" } }, { status: 409 }));
  await editing;
  await refresh(signal);
  expect(result.mock.calls).toEqual([["dish.started"]]);
  expect(
    fetcher.mock.calls.map(([url]) => url).filter((url) => url !== "/_order/api/table"),
  ).toEqual(["/_order/api/dishes/line", "/_order/api/call"]);
});
