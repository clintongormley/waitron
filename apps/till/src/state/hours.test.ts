import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { HoursSelection, PersonHours } from "../api/client.js";
import { ownTotals } from "../../test/hours-fixtures.js";
import type { MyShift } from "../api/attendance-api.js";
import type { ReadOptions } from "../api/till-request.js";
import type { HoursController, HoursSnapshot } from "./hours.js";
const modules = import.meta.glob<typeof import("./hours.js")>("./hours.ts");
const selection: HoursSelection = { kind: "week", date: "2026-01-05" };
function view(personId = "ana", selected = selection): PersonHours {
  return {
    personId,
    selection: { ...selected },
    totals: ownTotals(personId),
    period: { start: "2026-01-05", end: "2026-01-12" },
    businessDay: "2026-01-06",
    clock: { timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] },
    asOf: "2026-01-06T09:00:00Z",
    days: [],
    workedMinutes: 480,
    record: { sessions: [], entries: [], closures: [], closedPeriodImpacts: [] },
    openShifts: [],
    pending: { prompts: [], items: [], automaticEntryIds: [] },
    closures: [],
  };
}
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (value: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
const controllers: HoursController[] = [];
beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] }));
afterEach(() => {
  for (const controller of controllers.splice(0)) controller?.stop();
  vi.useRealTimers();
});
async function fixture() {
  const load = modules["./hours.ts"];
  expect(load, "hours read controller").toBeTypeOf("function");
  const { HoursController } = await load!();
  const getHours = vi
    .fn<(selected: HoursSelection, options?: ReadOptions) => Promise<PersonHours>>()
    .mockResolvedValue(view());
  const listMyShifts = vi
    .fn<(from: string, to: string, options?: ReadOptions) => Promise<MyShift[]>>()
    .mockRejectedValue(new Error("Rota unavailable"));
  const api = { getHours, listMyShifts };
  const changed = vi.fn<(snapshot: HoursSnapshot) => void>();
  const controller = new HoursController(api, changed);
  controllers.push(controller);
  return {
    controller,
    getHours,
    listMyShifts,
    changed,
    snapshot: () => changed.mock.calls.at(-1)![0],
  };
}
it("reads only on entry, selection or explicit refresh and supplies an abort signal", async () => {
  const f = await fixture();
  await f.controller.refresh();
  expect(f.getHours).not.toHaveBeenCalled();
  await f.controller.start("ana", selection);
  expect(f.snapshot()).toEqual({ view: view(), reading: false, readError: null });
  expect(f.getHours.mock.calls[0]).toEqual([selection, { signal: expect.any(AbortSignal) }]);
  await vi.advanceTimersByTimeAsync(120_000);
  expect(f.getHours).toHaveBeenCalledTimes(1);
  await f.controller.refresh();
  expect(f.getHours).toHaveBeenCalledTimes(2);
});
it("an old selection cannot replace a newer date or clear its reading state", async () => {
  const f = await fixture();
  await f.controller.start("ana", selection);
  const a = deferred<PersonHours>(),
    b = deferred<PersonHours>();
  f.getHours.mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise);
  const old = f.controller.refresh();
  const oldSignal = f.getHours.mock.calls.at(-1)![1]!.signal!;
  const selected = { kind: "month" as const, date: "2026-02-01" };
  const current = f.controller.select(selected);
  expect(oldSignal.aborted).toBe(true);
  expect(f.snapshot()).toEqual({ view: null, reading: true, readError: null });
  a.resolve(view());
  await old;
  expect(f.snapshot()).toEqual({ view: null, reading: true, readError: null });
  b.resolve(view("ana", selected));
  await current;
  expect(f.snapshot().view).toEqual(view("ana", selected));
});
it("a late refresh cannot replace a newer response or its refusal", async () => {
  const f = await fixture();
  await f.controller.start("ana", selection);
  const old = deferred<PersonHours>();
  f.getHours.mockReturnValueOnce(old.promise);
  const pending = f.controller.refresh();
  f.getHours.mockRejectedValueOnce({
    personId: "ana",
    code: "attendance.not_permitted",
    status: 403,
  });
  await f.controller.refresh();
  old.resolve({ ...view(), workedMinutes: 999 });
  await pending;
  expect(f.snapshot()).toEqual({
    view: view(),
    reading: false,
    readError: { code: "attendance.not_permitted", params: { personId: "ana" } },
  });
  await f.controller.refresh();
  expect(f.snapshot().readError).toBeNull();
});
it.each(["person", "same-person-session", "server-profile", "stop"] as const)(
  "%s teardown aborts and forgets every old read",
  async (kind) => {
    const f = await fixture();
    await f.controller.start("ana", selection);
    const pending = deferred<PersonHours>();
    f.getHours.mockReturnValueOnce(pending.promise);
    const old = f.controller.refresh();
    const signal = f.getHours.mock.calls.at(-1)![1]!.signal!;
    if (kind === "stop" || kind === "server-profile") f.controller.stop();
    else {
      const person = kind === "person" ? "bea" : "ana";
      f.getHours.mockResolvedValueOnce(view(person));
      await f.controller.start(person, selection);
    }
    expect(signal.aborted).toBe(true);
    const current = f.snapshot();
    pending.resolve({ ...view(), workedMinutes: 999 });
    await old;
    expect(f.snapshot()).toEqual(current);
    if (kind === "stop" || kind === "server-profile")
      expect(current).toEqual({ view: null, reading: false, readError: null });
  },
);
it.each(["person", "selection"] as const)("rejects a view for the wrong %s", async (kind) => {
  const f = await fixture();
  f.getHours.mockResolvedValueOnce(
    view(kind === "person" ? "bea" : "ana", kind === "selection" ? { kind: "month" } : selection),
  );
  await f.controller.start("ana", selection);
  expect(f.snapshot()).toEqual({
    view: null,
    reading: false,
    readError: { code: "attendance.read_failed" },
  });
});
it.each(["person", "month"])("rejects totals for another %s", async (kind) => {
  const f = await fixture();
  const data = view();
  if (kind === "person") data.totals.personId = "bea";
  else data.totals.month.month = "2025-12";
  f.getHours.mockResolvedValueOnce(data);
  await f.controller.start("ana", selection);
  expect(f.snapshot()).toMatchObject({ view: null, readError: { code: "attendance.read_failed" } });
});
it("a refusal of null reads as a failed read", async () => {
  const f = await fixture();
  f.getHours.mockRejectedValueOnce(null);
  await f.controller.start("ana", selection);
  expect(f.snapshot()).toEqual({
    view: null,
    reading: false,
    readError: { code: "attendance.read_failed" },
  });
});
it("times out a transport that ignores abort at25 seconds and permits retry", async () => {
  const f = await fixture();
  const held = deferred<PersonHours>();
  f.getHours.mockReturnValueOnce(held.promise);
  const reading = f.controller.start("ana", selection);
  const signal = f.getHours.mock.calls.at(-1)![1]!.signal!;
  await vi.advanceTimersByTimeAsync(24_999);
  expect(f.snapshot().reading).toBe(true);
  await vi.advanceTimersByTimeAsync(1);
  await reading;
  expect(signal.aborted).toBe(true);
  expect(f.snapshot()).toEqual({
    view: null,
    reading: false,
    readError: { code: "attendance.read_failed" },
  });
  await f.controller.refresh();
  expect(f.snapshot().view).toEqual(view());
});
it("a selection is captured by value and a stopped changed callback prevents the transport", async () => {
  const f = await fixture();
  const selected = { ...selection };
  await f.controller.start("ana", selected);
  selected.date = "2026-02-01";
  await f.controller.refresh();
  expect(f.getHours.mock.calls.at(-1)![0]).toEqual(selection);
  f.changed.mockImplementation((value) => {
    if (value.reading) f.controller.stop();
  });
  await f.controller.refresh();
  expect(f.getHours).toHaveBeenCalledTimes(2);
  expect(f.snapshot()).toEqual({ view: null, reading: false, readError: null });
});

const shift: MyShift = {
  id: "shift",
  startsAt: "2026-01-05T22:30:00Z",
  startsOffsetMinutes: 60,
  endsAt: "2026-01-06T02:00:00Z",
  endsOffsetMinutes: 60,
  description: null,
  rosterVersionId: "published",
  plannedMinutes: 210,
};

it("shows recorded hours while reading rota shifts for the returned period", async () => {
  const f = await fixture();
  const rota = deferred<MyShift[]>();
  f.listMyShifts.mockReturnValueOnce(rota.promise);
  await f.controller.start("ana", selection);
  expect(f.snapshot()).toMatchObject({ view: view(), reading: false, readError: null });
  expect(f.listMyShifts).toHaveBeenCalledWith("2026-01-05", "2026-01-12", {
    signal: expect.any(AbortSignal),
  });
  rota.resolve([shift]);
  await rota.promise;
  expect(f.snapshot()).toMatchObject({ shifts: [shift] });
});

it("cancels the old rota read and keeps recorded hours when the new rota read fails", async () => {
  const f = await fixture();
  const old = deferred<MyShift[]>();
  f.listMyShifts.mockReturnValueOnce(old.promise);
  await f.controller.start("ana", selection);
  expect(f.listMyShifts).toHaveBeenCalledTimes(1);
  const signal = f.listMyShifts.mock.calls[0]![2]!.signal!;
  const next = { kind: "week", date: "2026-01-12" } as const;
  f.getHours.mockResolvedValueOnce(view("ana", next));
  await f.controller.select(next);
  expect(signal.aborted).toBe(true);
  old.resolve([shift]);
  await old.promise;
  expect(f.snapshot()).toEqual({ view: view("ana", next), reading: false, readError: null });
});

it("shows the shared loading stages only while the selected read is outstanding", async () => {
  const f = await fixture();
  const held = deferred<PersonHours>();
  f.getHours.mockReturnValueOnce(held.promise);
  const reading = f.controller.start("ana", selection);
  expect(f.snapshot().firstRead).toBeUndefined();
  await vi.advanceTimersByTimeAsync(300);
  expect(f.snapshot().firstRead).toBe("placeholder");
  await vi.advanceTimersByTimeAsync(4700);
  expect(f.snapshot().firstRead).toBe("waiting");
  await vi.advanceTimersByTimeAsync(10_000);
  expect(f.snapshot().firstRead).toBe("unreachable");
  held.resolve(view());
  await reading;
  expect(f.snapshot().firstRead).toBeUndefined();
});

it("keeps the same period's rota visible while refreshing the recorded hours", async () => {
  const f = await fixture();
  f.listMyShifts.mockResolvedValueOnce([shift]);
  await f.controller.start("ana", selection);
  expect(f.snapshot().shifts).toEqual([shift]);
  const rota = deferred<MyShift[]>();
  f.listMyShifts.mockReturnValueOnce(rota.promise);
  f.getHours.mockResolvedValueOnce({ ...view(), workedMinutes: 540 });
  await f.controller.refresh();
  expect(f.snapshot()).toMatchObject({ view: { workedMinutes: 540 }, shifts: [shift] });
  rota.resolve([]);
  await rota.promise;
  expect(f.snapshot().shifts).toEqual([]);
});

it("keeps recorded hours when a previously shown rota cannot be refreshed", async () => {
  const f = await fixture();
  f.listMyShifts.mockResolvedValueOnce([shift]);
  await f.controller.start("ana", selection);
  expect(f.snapshot().shifts).toEqual([shift]);
  await f.controller.refresh();
  expect(f.snapshot()).toEqual({ view: view(), reading: false, readError: null });
});

it("keeps recorded hours and clears the old rota if the box replies after the rota deadline", async () => {
  const f = await fixture();
  f.listMyShifts.mockResolvedValueOnce([shift]);
  await f.controller.start("ana", selection);
  expect(f.snapshot().shifts).toEqual([shift]);

  const timeout = new AbortController();
  const deadline = vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(timeout.signal);
  const rota = deferred<MyShift[]>();
  f.listMyShifts.mockReturnValueOnce(rota.promise);
  try {
    const updated = { ...view(), workedMinutes: 540 };
    f.getHours.mockResolvedValueOnce(updated);
    await f.controller.refresh();
    expect(deadline).toHaveBeenCalledWith(25_000);
    expect(f.snapshot().shifts).toEqual([shift]);
    timeout.abort();
    rota.resolve([{ ...shift, id: "late-shift" }]);
    await rota.promise;
    expect(f.snapshot()).toEqual({ view: updated, reading: false, readError: null });
  } finally {
    deadline.mockRestore();
  }
});
