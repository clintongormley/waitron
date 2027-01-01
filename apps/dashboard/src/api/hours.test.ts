import { afterEach, expect, it } from "vitest";
import { createRequest, LiveData, type FetchLike } from "@waitron/dashboard-kit";
import type { PersonHours, HoursSelection } from "@waitron/dashboard-modules";
const modules = import.meta.glob<typeof import("./hours.js")>("./hours.ts");
const caches: LiveData[] = [];
afterEach(() => {
  for (const cache of caches.splice(0)) cache.clear();
});
const selection: HoursSelection = { kind: "week", date: "2026-01-05" };
const hours: PersonHours = {
  personId: "worker",
  selection,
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
async function client(respond: (path: string) => unknown = () => hours, cache?: LiveData) {
  const load = modules["./hours.ts"];
  expect(load, "hours client").toBeTypeOf("function");
  const { HoursApi } = await load!();
  const calls: { path: string; init: RequestInit }[] = [],
    activity: string[] = [];
  const fetchImpl: FetchLike = async (path, init) => {
    calls.push({ path, init });
    const result = respond(path);
    return result instanceof Response ? result : new Response(JSON.stringify(result));
  };
  return {
    api: new HoursApi(
      createRequest({ baseUrl: "/box", fetchImpl, onSuccess: (path) => activity.push(path) }),
      cache,
    ),
    calls,
    activity,
  };
}
it("own, inbox and manager GETs are passive and carry cookies, an abort signal and no person selector", async () => {
  const { api, calls, activity } = await client();
  expect(await api.own(selection)).toEqual(hours);
  await api.ownInbox();
  await api.manager({ kind: "pay-period" });
  expect(calls.map((c) => c.path)).toEqual([
    "/box/management-api/me/attendance/hours?kind=week&date=2026-01-05",
    "/box/management-api/me/attendance/inbox",
    "/box/management-api/attendance/hours?kind=pay-period",
  ]);
  for (const { init } of calls) {
    expect(init.method).toBe("GET");
    expect(init.credentials).toBe("include");
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(new Headers(init.headers).get("x-waitron-live")).toBe("1");
    expect(init.body).toBeUndefined();
  }
  expect(activity).toEqual([]);
});
it("omits an absent date", async () => {
  const { api, calls } = await client();
  await api.own({ kind: "month" });
  expect(calls[0]!.path).toBe("/box/management-api/me/attendance/hours?kind=month");
});
const dependencies = [
  "time_entries",
  "pay_period_closures",
  "pay_period_settings",
  "attendance_questions",
  "attendance_answers",
  "persons",
  "settings.business_day",
  "settings.venue",
  "day_cutover_changes",
];
it("query keys distinguish each selected scope and every hours source is declared", async () => {
  const { api, calls, activity } = await client();
  const own = api.ownQuery(selection),
    inbox = api.ownInboxQuery(),
    manager = api.managerQuery({ kind: "pay-period" });
  for (const query of [own, inbox, manager]) {
    const expected =
      query === inbox ? dependencies : [...dependencies, "settings.workforce", "taxpayer"];
    if (query === manager) expected.push("shifts", "roster_versions", "absences");
    expect(query.dependencies.map((d) => d.type).sort()).toEqual([...expected].sort());
    await query.read();
  }
  const keys = [
    own.key,
    inbox.key,
    manager.key,
    api.ownQuery({ kind: "month" }).key,
    api.ownQuery({ kind: "week", date: "2026-01-12" }).key,
  ];
  expect(new Set(keys).size).toBe(keys.length);
  expect(calls).toHaveLength(3);
  expect(activity).toEqual([]);
});
it.each(dependencies)(
  "a %s event refreshes a mounted own hours read without activity",
  async (type) => {
    const cache = new LiveData();
    caches.push(cache);
    let total = 480;
    const { api, activity } = await client(() => ({ ...hours, workedMinutes: total }), cache);
    const watch = cache.observe(api.ownQuery(selection), () => {});
    try {
      await expect.poll(() => watch.snapshot.value?.workedMinutes).toBe(480);
      total = 540;
      cache.invalidate([{ type }]);
      await expect.poll(() => watch.snapshot.value?.workedMinutes).toBe(540);
      expect(activity).toEqual([]);
    } finally {
      watch.unsubscribe();
    }
  },
);
it("explicit invalidation refreshes a mounted summary when the change feed is silent", async () => {
  const cache = new LiveData();
  caches.push(cache);
  let total = 480;
  const { api } = await client(() => ({ ...hours, workedMinutes: total }), cache);
  const watch = cache.observe(api.ownQuery(selection), () => {});
  try {
    await expect.poll(() => watch.snapshot.value?.workedMinutes).toBe(480);
    total = 540;
    api.invalidate();
    await expect.poll(() => watch.snapshot.value?.workedMinutes).toBe(540);
  } finally {
    watch.unsubscribe();
  }
});
it("preserves structured refusal details", async () => {
  const { api } = await client(
    () =>
      new Response(
        JSON.stringify({
          error: { code: "attendance.not_permitted", params: { personId: "worker" } },
        }),
        { status: 403 },
      ),
  );
  await expect(api.own(selection)).rejects.toEqual({
    code: "attendance.not_permitted",
    params: { personId: "worker" },
    status: 403,
  });
});
it("a cached query retains the selection represented by its key", async () => {
  const { api, calls } = await client();
  const selected = { ...selection };
  const query = api.ownQuery(selected);
  selected.date = "2026-02-01";
  await query.read();
  expect(calls[0]!.path).toBe("/box/management-api/me/attendance/hours?kind=week&date=2026-01-05");
});

it("renders each shift difference through the shared Hours and Approvals wording", async () => {
  const { hoursDifferenceText } = await import("@waitron/dashboard-modules/hours-ui");
  expect(hoursDifferenceText("en-GB", { kind: "early", minutes: 75 })).toBe(
    "Left 1 h 15 min early",
  );
});

it("keeps each month of Totals live without extending the session", async () => {
  const cache = new LiveData();
  caches.push(cache);
  let name = "Anna";
  const { api, calls, activity } = await client(() => ({ people: [{ name }] }), cache);
  const query = api.totalsQuery("2026-12");
  expect(query.key).not.toBe(api.totalsQuery("2026-11").key);
  expect(query.dependencies.map(({ type }) => type)).toEqual(
    expect.arrayContaining([
      "time_entries",
      "pay_period_closures",
      "settings.workforce",
      "settings.venue",
      "taxpayer",
      "employments",
      "employment_terms",
      "rule_profiles",
      "rule_profile_versions",
      "before_waitron",
      "balance_corrections",
      "payroll_additions",
      "time_off_choices",
      "absences",
      "shifts",
      "roster_versions",
      "tip_rules",
      "tip_members",
      "tip_openings",
      "bill_payments",
      "bill_kept_tips",
      "refunds",
      "working_order_lines",
      "opening_hours",
    ]),
  );
  const watch = cache.observe(query, () => {});
  try {
    await expect.poll(() => watch.snapshot.value?.people[0]?.name).toBe("Anna");
    expect(calls[0]?.path).toBe("/box/management-api/attendance/totals?month=2026-12");
    name = "Ann";
    cache.invalidate([{ type: "persons" }]);
    await expect.poll(() => watch.snapshot.value?.people[0]?.name).toBe("Ann");
    expect(activity).toEqual([]);
  } finally {
    watch.unsubscribe();
  }
});

it("keeps My hours separate from each person's monthly totals without extending the session", async () => {
  const { api, calls, activity } = await client();
  const mine = api.personTotalsQuery("2026-12", null);
  const other = api.personTotalsQuery("2026-12", "staff/a");
  const keys = [
    mine.key,
    other.key,
    api.personTotalsQuery("2026-12", "staff/b").key,
    api.personTotalsQuery("2026-11", "staff/a").key,
    api.totalsQuery("2026-12").key,
  ];
  expect(new Set(keys).size).toBe(5);
  expect(other.dependencies).toEqual(api.totalsQuery("2026-12").dependencies);
  expect(mine.dependencies).toEqual(other.dependencies);
  await mine.read();
  await other.read();
  expect(calls.map((call) => call.path)).toEqual([
    "/box/management-api/me/attendance/totals?month=2026-12&tips=1",
    "/box/management-api/attendance/totals/staff%2Fa?month=2026-12",
  ]);
  expect(activity).toEqual([]);
});

it("retries the same payroll addition after a lost reply and refreshes Totals on save", async () => {
  const cache = new LiveData();
  caches.push(cache);
  let attempts = 0;
  const { api, calls } = await client((path) => {
    if (path.endsWith("/payroll")) {
      if (++attempts === 1) throw new TypeError("disconnected");
      return new Response(null, { status: 204 });
    }
    return { people: [] };
  }, cache);
  const watch = cache.observe(api.totalsQuery("2026-12"), () => {});
  try {
    await expect.poll(() => watch.snapshot.value?.people).toEqual([]);
    const addition = {
      id: crypto.randomUUID(),
      employmentId: crypto.randomUUID(),
      month: "2026-12",
      workedMinutes: 150,
      holidayDays: 3,
      answersQuestion: false,
      seen: { totalMinutes: 150, holidaysLeft: 3 },
    };
    await expect(api.addToPayroll("staff/a", addition)).rejects.toMatchObject({
      code: "connection.failed",
    });
    await api.addToPayroll("staff/a", addition);
    await expect.poll(() => calls.length).toBe(4);
    for (const call of calls.slice(1, 3)) {
      expect(call.path).toBe("/box/management-api/attendance/totals/staff%2Fa/payroll");
      expect(call.init.method).toBe("POST");
      expect(JSON.parse(String(call.init.body))).toEqual(addition);
    }
    expect(calls[3]?.path).toBe(calls[0]?.path);
  } finally {
    watch.unsubscribe();
  }
});

it("keeps the selected contract months and removes only the named payroll entry", async () => {
  const { api, calls } = await client(() => new Response(null, { status: 204 }));
  const choice = { employmentId: crypto.randomUUID(), months: ["2026-10", "2026-11"] };
  await api.keepAsTimeOff("staff/a", choice);
  await api.removeFromPayroll("staff/a", "entry/b");
  expect(calls.map(({ path, init }) => [path, init.method])).toEqual([
    ["/box/management-api/attendance/totals/staff%2Fa/keep", "POST"],
    ["/box/management-api/attendance/totals/staff%2Fa/payroll/entry%2Fb", "DELETE"],
  ]);
  expect(JSON.parse(String(calls[0]?.init.body))).toEqual(choice);
  expect(calls[1]?.init.body).toBeUndefined();
});

it("sends only changed or unknown years together and refreshes Totals after correcting", async () => {
  const cache = new LiveData();
  caches.push(cache);
  const { api, calls } = await client(
    (path) =>
      path.endsWith("/corrections") ? new Response(null, { status: 204 }) : { people: [] },
    cache,
  );
  const watch = cache.observe(api.totalsQuery("2027-01"), () => {});
  try {
    await expect.poll(() => watch.snapshot.value?.people).toEqual([]);
    const edit = {
      employmentId: crypto.randomUUID(),
      reason: "Checked leave",
      seen: { totalMinutes: 0, holidaysLeft: 33 },
    };
    const year = (holidayYear: number, to: number) => ({
      id: crypto.randomUUID(),
      side: "holidays" as const,
      holidayYear,
      to,
    });
    const unknown = year(2025, 2);
    const changed = year(2027, 35);
    await api.correctBalance("staff/a", {
      ...edit,
      corrections: [
        { ...unknown, from: null },
        { ...year(2026, 3), from: 3 },
        { ...changed, from: 30 },
      ],
    });
    expect(calls[1]?.path).toBe("/box/management-api/attendance/totals/staff%2Fa/corrections");
    expect(calls[1]?.init.method).toBe("POST");
    expect(JSON.parse(String(calls[1]?.init.body))).toEqual({
      ...edit,
      corrections: [unknown, changed],
    });
    await expect.poll(() => calls[2]?.path).toBe(calls[0]?.path);
  } finally {
    watch.unsubscribe();
  }
});

it("distinguishes opening leave from previewing an earlier last day or cancellation", async () => {
  const { api, calls } = await client();
  await api.readLeave("a/b");
  await api.readLeave("a/b", "2026-08-08");
  await api.readLeave("a/b", null);
  const route = "/box/management-api/absences/a%2Fb/change";
  expect(calls.map(({ path, init }) => [path, init.method])).toEqual([
    [route, "GET"],
    [route + "?lastDay=2026-08-08", "GET"],
    [route + "?cancel=true", "GET"],
  ]);
});

it("sends the dates seen and retry id when cancelling leave and refreshes Totals", async () => {
  const cache = new LiveData();
  caches.push(cache);
  const { api, calls } = await client(
    (path) => (path.endsWith("/change") ? new Response(null, { status: 204 }) : { people: [] }),
    cache,
  );
  const watch = cache.observe(api.totalsQuery("2026-08"), () => {});
  try {
    await expect.poll(() => watch.snapshot.value?.people).toEqual([]);
    const edit = {
      changeId: crypto.randomUUID(),
      startsOn: "2026-08-05",
      endsOn: "2026-08-10",
      lastDay: null,
    };
    await api.changeLeave("a/b", edit);
    expect(calls[1]?.path).toBe("/box/management-api/absences/a%2Fb/change");
    expect(calls[1]?.init.method).toBe("POST");
    expect(JSON.parse(String(calls[1]?.init.body))).toEqual(edit);
    await expect.poll(() => calls[2]?.path).toBe(calls[0]?.path);
  } finally {
    watch.unsubscribe();
  }
});
